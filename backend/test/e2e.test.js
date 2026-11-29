// Run with: npm test   (no MongoDB needed - uses the in-memory driver from fakeDriver.js)
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

const app = require('../app');
const { install } = require('./fakeDriver');
const User = require('../models/User');
const Produce = require('../models/Produce');
const { hashPassword } = require('../utils/security');

const cols = install(mongoose);
let base;
let passed = 0;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

async function call(method, path, { token, json, form, headers = {} } = {}) {
  const opts = { method, headers: { ...headers } };
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (json) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(json); }
  if (form) opts.body = form;
  const res = await fetch(base + path, opts);
  const type = res.headers.get('content-type') || '';
  const body = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, body, headers: res.headers };
}

async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) {
    console.error(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 4).join('\n       ')}`);
    process.exitCode = 1;
  }
}

const ok = (r, status = 200) => assert.strictEqual(r.status, status, `expected ${status} got ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`);

function regForm(fields, file = PDF, fname = 'doc.pdf', type = 'application/pdf') {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, typeof v === 'object' ? JSON.stringify(v) : v));
  if (file) f.append('docFile', new Blob([file], { type }), fname);
  return f;
}

async function register(role, email, extra = {}) {
  const code = await call('POST', '/api/auth/send-code', { json: { email } });
  if (code.status !== 200) return code; // e.g. 409 duplicate e-mail
  assert.ok(code.body.devCode, 'dev code should be returned when SMTP is not configured');
  const common = {
    name: extra.name || (role === 'farmer' ? 'Test Farmer' : 'Test Buyer'), email, password: 'Passw0rd1', role,
    verificationCode: code.body.devCode, docNumber: 'DOC-1',
    address: { addressLine1: 'Main Road', state: 'Madhya Pradesh', pincode: '452001' },
  };
  const specific = role === 'farmer'
    ? { docType: 'Land Record / Khatauni', village: 'Hatod', district: 'Indore', landSizeAcres: '5', primaryCrops: 'Wheat, Soybean' }
    : { docType: 'GST Registration Certificate', companyName: 'Malwa Foods', gstin: '23AABCM1234F1Z5', city: 'Indore', businessType: 'Food Processor' };
  return call('POST', '/api/auth/register', { form: regForm({ ...common, ...specific, ...extra.fields }) });
}

async function main() {
  const server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  console.log(`Testing against ${base}\n`);

  let admin, farmer, farmer2, buyer, buyer2, produceId, orderId;
  const S = {};

  await User.create({ name: 'Admin', email: 'admin@agroconnect.in', role: 'admin', passwordHash: await hashPassword('Admin@12345'), verificationStatus: 'APPROVED' });

  await test('health + unknown api route returns JSON 404', async () => {
    ok(await call('GET', '/api/health'));
    const r = await call('GET', '/api/nothing');
    ok(r, 404); assert.strictEqual(r.body.ok, false);
  });

  await test('registration validations', async () => {
    const c = (await call('POST', '/api/auth/send-code', { json: { email: 'v@x.in' } })).body.devCode;
    const base = { name: 'V', email: 'v@x.in', password: 'Passw0rd1', role: 'farmer', verificationCode: c, docType: 'Land Record / Khatauni', docNumber: '1', village: 'A', district: 'B', landSizeAcres: '2', primaryCrops: 'Wheat', address: { state: 'MP', pincode: '452001' } };
    ok(await call('POST', '/api/auth/register', { form: regForm({ ...base, password: 'short' }) }), 400);
    ok(await call('POST', '/api/auth/register', { form: regForm(base, null) }), 400);
    ok(await call('POST', '/api/auth/register', { form: regForm(base, Buffer.from('not a pdf at all, just text')) }), 400);
    ok(await call('POST', '/api/auth/register', { form: regForm({ ...base, address: { state: 'MP', pincode: '12' } }) }), 400);
    ok(await call('POST', '/api/auth/register', { form: regForm({ ...base, verificationCode: '000000' }) }), 400);
    assert.strictEqual(await User.countDocuments({ email: 'v@x.in' }), 0, 'failed registrations must not create users');
  });

  await test('register farmer + buyers; OTP is single use; duplicate email rejected', async () => {
    const f = await register('farmer', 'farmer@x.in');
    ok(f, 201);
    assert.ok(f.body.token);
    assert.strictEqual(f.body.user.verificationStatus, 'PENDING_DOC_REVIEW');
    assert.ok(!('passwordHash' in f.body.user) && !('password' in f.body.user), 'password must never be returned');
    assert.strictEqual(f.body.user.kyc.docType, 'Land Record / Khatauni');
    farmer = { token: f.body.token, id: f.body.user.id };
    ok(await register('farmer', 'farmer@x.in'), 409);
    const f2 = await register('farmer', 'farmer2@x.in', { name: 'Second Farmer' });
    farmer2 = { token: f2.body.token, id: f2.body.user.id };
    const b = await register('buyer', 'buyer@x.in');
    ok(b, 201);
    buyer = { token: b.body.token, id: b.body.user.id };
    const b2 = await register('buyer', 'buyer2@x.in', { name: 'Other Buyer', fields: { companyName: 'Other Co' } });
    buyer2 = { token: b2.body.token, id: b2.body.user.id };
    ok(await register('buyer', 'bad@x.in', { fields: { gstin: 'BADGSTIN' } }), 400);
  });

  await test('password hashed (never plaintext) + login rules', async () => {
    const u = await User.findOne({ email: 'farmer@x.in' }).select('+passwordHash');
    assert.ok(u.passwordHash.startsWith('scrypt$') && !u.passwordHash.includes('Passw0rd1'));
    ok(await call('POST', '/api/auth/login', { json: { email: 'farmer@x.in', password: 'wrongpass1', role: 'farmer' } }), 401);
    ok(await call('POST', '/api/auth/login', { json: { email: 'farmer@x.in', password: 'Passw0rd1', role: 'buyer' } }), 401);
    const r = await call('POST', '/api/auth/login', { json: { email: 'admin@agroconnect.in', password: 'Admin@12345', role: 'admin' } });
    ok(r); admin = { token: r.body.token, id: r.body.user.id };
  });

  await test('auth: spoofed x-user-id and forged/garbage tokens are rejected', async () => {
    ok(await call('GET', '/api/auth/me', { headers: { 'x-user-id': farmer.id } }), 401);
    ok(await call('GET', '/api/auth/me', { token: 'abc.def.ghi' }), 401);
    const forged = farmer.token.split('.').slice(0, 2).join('.') + '.AAAA';
    ok(await call('GET', '/api/auth/me', { token: forged }), 401);
    ok(await call('GET', '/api/auth/me', { token: farmer.token }));
    ok(await call('GET', '/api/admin/accounts', { token: farmer.token }), 403);
    ok(await call('GET', '/api/orders'), 401);
  });

  await test('unapproved accounts cannot trade', async () => {
    ok(await call('POST', '/api/requirements', { token: buyer.token, json: { cropName: 'Wheat', gradeSpecs: 'A', quantity: 5, pricePerUnit: 2500, mandiPrice: 2200 } }), 403);
    ok(await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: '0'.repeat(24), offeredQty: 1, expectedPrice: 1 } }), 403);
  });

  await test('KYC documents are private; short-lived signed link works', async () => {
    const mine = await call('GET', '/api/auth/kyc', { token: farmer.token });
    ok(mine); const fileId = mine.body.submissions[0].fileId;
    ok(await call('GET', `/api/files/${fileId}`), 403);
    ok(await call('GET', `/api/files/${fileId}`, { token: buyer.token }), 403);
    ok(await call('POST', `/api/files/${fileId}/link`, { token: buyer.token }), 403);
    const link = await call('POST', `/api/files/${fileId}/link`, { token: farmer.token });
    ok(link);
    const pdf = await call('GET', link.body.url);
    ok(pdf); assert.ok(pdf.headers.get('content-type').includes('application/pdf'));
    assert.ok(pdf.body.slice(0, 4).toString() === '%PDF');
    const adm = await call('POST', `/api/files/${fileId}/link`, { token: admin.token });
    ok(adm);
    const other = (await call('GET', '/api/auth/kyc', { token: buyer.token })).body.submissions[0].fileId;
    ok(await call('GET', `/api/files/${other}?t=${link.body.url.split('t=')[1]}`), 403); // token is bound to one file
  });

  await test('admin: list, reject needs reason, approve; rejected user sees reason and can re-upload', async () => {
    const list = await call('GET', '/api/admin/accounts?status=PENDING_DOC_REVIEW', { token: admin.token });
    ok(list); assert.strictEqual(list.body.accounts.length, 4);
    assert.ok(list.body.accounts[0].kyc.fileId);
    ok(await call('PATCH', `/api/admin/accounts/${farmer2.id}/verify`, { token: admin.token, json: { status: 'REJECTED' } }), 400);
    ok(await call('PATCH', `/api/admin/accounts/${farmer2.id}/verify`, { token: admin.token, json: { status: 'REJECTED', note: 'Blurry scan' } }));
    const me = await call('GET', '/api/auth/me', { token: farmer2.token });
    assert.strictEqual(me.body.user.verificationStatus, 'REJECTED');
    assert.strictEqual(me.body.user.verificationNote, 'Blurry scan');
    const form = new FormData();
    form.append('docType', 'Land Record / Khatauni'); form.append('docNumber', 'DOC-2');
    form.append('docFile', new Blob([PDF], { type: 'application/pdf' }), 'again.pdf');
    const re = await call('POST', '/api/auth/kyc', { token: farmer2.token, form });
    ok(re, 201); assert.strictEqual(re.body.user.verificationStatus, 'PENDING_DOC_REVIEW');
    assert.strictEqual((await call('GET', '/api/auth/kyc', { token: farmer2.token })).body.submissions.length, 2);
    for (const id of [farmer.id, buyer.id, buyer2.id]) ok(await call('PATCH', `/api/admin/accounts/${id}/verify`, { token: admin.token, json: { status: 'APPROVED' } }));
  });

  await test('farmer creates produce with images; validation; hidden from buyers until approved', async () => {
    const mk = (over = {}) => {
      const f = new FormData();
      Object.entries({ cropName: 'Sharbati Wheat', category: 'Grains & Cereals', grade: 'Grade A', stock: '100', unit: 'Quintals', pricePerUnit: '2750', minOrder: '5', maxOrder: '50', availableDate: '2026-12-01', qualityNote: 'Moisture 10%', ...over }).forEach(([k, v]) => f.append(k, v));
      f.append('images', new Blob([PNG], { type: 'image/png' }), 'a.png');
      return f;
    };
    ok(await call('POST', '/api/produce', { token: buyer.token, form: mk() }), 403);
    ok(await call('POST', '/api/produce', { token: farmer.token, form: mk({ category: 'Nope' }) }), 400);
    ok(await call('POST', '/api/produce', { token: farmer.token, form: mk({ minOrder: '60' }) }), 400);
    const bad = new FormData(); bad.append('cropName', 'X'); bad.append('category', 'Fruits'); bad.append('grade', 'Grade A'); bad.append('stock', '5'); bad.append('pricePerUnit', '5'); bad.append('minOrder', '1');
    bad.append('images', new Blob(['<svg onload=alert(1)>'], { type: 'image/png' }), 'x.png');
    ok(await call('POST', '/api/produce', { token: farmer.token, form: bad }), 400);
    const r = await call('POST', '/api/produce', { token: farmer.token, form: mk() });
    ok(r, 201);
    produceId = r.body.produce.id;
    assert.strictEqual(r.body.produce.images.length, 1);
    const img = await call('GET', r.body.produce.images[0].url);
    ok(img); assert.strictEqual(img.headers.get('content-type'), 'image/png');
    // farmer2 (pending) lists too, but buyers must not see it
    const hidden = await call('POST', '/api/produce', { token: farmer2.token, form: mk({ cropName: 'Hidden Crop' }) });
    ok(hidden, 201);
    const market = await call('GET', '/api/produce', { token: buyer.token });
    ok(market);
    assert.deepStrictEqual(market.body.produce.map((p) => p.cropName), ['Sharbati Wheat']);
    assert.strictEqual(market.body.produce[0].farmer.name, 'Test Farmer');
    assert.ok(!('email' in market.body.produce[0].farmer));
    const mine = await call('GET', '/api/produce?mine=1', { token: farmer2.token });
    assert.strictEqual(mine.body.produce.length, 1);
  });

  await test('marketplace filters', async () => {
    const q = async (qs) => (await call('GET', `/api/produce?${qs}`, { token: buyer.token })).body.produce.length;
    assert.strictEqual(await q('q=wheat'), 1);
    assert.strictEqual(await q('q=rice'), 0);
    assert.strictEqual(await q('category=Fruits'), 0);
    assert.strictEqual(await q('minPrice=3000'), 0);
    assert.strictEqual(await q('maxPrice=3000'), 1);
    assert.strictEqual(await q('location=indore'), 1);
    assert.strictEqual(await q('location=pune'), 0);
    assert.strictEqual(await q('minStockKg=9999'), 1); // 100 quintals = 10000 kg
    assert.strictEqual(await q('minStockKg=10001'), 0);
    assert.strictEqual(await q('scope=state'), 1); // buyer and farmer both in Madhya Pradesh
    ok(await call('GET', '/api/produce?category=bad', { token: buyer.token }), 400);
  });

  await test('direct order: limits, stock deduction, no overselling under concurrency', async () => {
    ok(await call('POST', '/api/orders', { token: farmer.token, json: { produceId, quantity: 5 } }), 403);
    ok(await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 1 } }), 400); // < min 5
    ok(await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 60 } }), 400); // > max 50
    const r = await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 10, notes: 'Gate 2' } });
    ok(r, 201);
    orderId = r.body.order.id;
    assert.strictEqual(r.body.order.total, 27500);
    assert.strictEqual(r.body.order.status, 'PLACED');
    assert.strictEqual((await Produce.findById(produceId)).stock, 90);
    // 100 qty stock -> now 90. Fire 6 x 20 in parallel: only 4 fit (80), then 10 left.
    const results = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/orders', { token: buyer2.token, json: { produceId, quantity: 20 } })));
    const created = results.filter((x) => x.status === 201).length;
    assert.strictEqual(created, 4, `expected exactly 4 successes, got ${created}`);
    assert.strictEqual((await Produce.findById(produceId)).stock, 10);
    assert.ok(results.filter((x) => x.status !== 201).every((x) => [400, 409].includes(x.status)));
  });

  await test('order lifecycle, permissions, and stock restoration on cancel', async () => {
    ok(await call('PATCH', `/api/orders/${orderId}/status`, { token: buyer2.token, json: { status: 'CANCELLED' } }), 404); // someone else's order
    ok(await call('PATCH', `/api/orders/${orderId}/status`, { token: farmer.token, json: { status: 'DELIVERED' } }), 409); // must confirm first
    ok(await call('PATCH', `/api/orders/${orderId}/status`, { token: buyer.token, json: { status: 'CONFIRMED' } }), 409);
    // buyer cancels a PLACED order -> stock back, second cancel rejected (no double release)
    const extra = await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 5 } });
    ok(extra, 201);
    assert.strictEqual((await Produce.findById(produceId)).stock, 5);
    ok(await call('PATCH', `/api/orders/${extra.body.order.id}/status`, { token: buyer.token, json: { status: 'CANCELLED', reason: 'changed mind' } }));
    ok(await call('PATCH', `/api/orders/${extra.body.order.id}/status`, { token: buyer.token, json: { status: 'CANCELLED' } }), 409);
    assert.strictEqual((await Produce.findById(produceId)).stock, 10);
    // farmer confirms -> buyer can no longer cancel -> farmer delivers
    ok(await call('PATCH', `/api/orders/${orderId}/status`, { token: farmer.token, json: { status: 'CONFIRMED' } }));
    ok(await call('PATCH', `/api/orders/${orderId}/status`, { token: buyer.token, json: { status: 'CANCELLED' } }), 409);
    const d = await call('PATCH', `/api/orders/${orderId}/status`, { token: farmer.token, json: { status: 'DELIVERED' } });
    ok(d); assert.strictEqual(d.body.order.history.length, 3);
    const fo = await call('GET', '/api/orders', { token: farmer.token });
    assert.ok(fo.body.orders.length >= 5, 'farmer must see incoming orders');
    const bo = await call('GET', '/api/orders', { token: buyer2.token });
    assert.ok(bo.body.orders.every((o) => o.buyerId === buyer2.id), 'buyers only see their own orders');
  });

  await test('reviews: only after delivery, only parties, once each; ratings recomputed', async () => {
    const pending = (await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 5 } })).body.order.id;
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'ORDER', dealId: pending, rating: 5 } }), 409); // not delivered
    ok(await call('POST', '/api/reviews', { token: buyer2.token, json: { dealType: 'ORDER', dealId: orderId, rating: 5 } }), 403); // not a party
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'ORDER', dealId: orderId, rating: 9 } }), 400);
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'ORDER', dealId: orderId, rating: 4.5 } }), 400);
    const r = await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'ORDER', dealId: orderId, rating: 5, comment: 'Great wheat' } });
    ok(r, 201); assert.strictEqual(r.body.summary.ratingAvg, 5);
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'ORDER', dealId: orderId, rating: 1 } }), 409);
    const back = await call('POST', '/api/reviews', { token: farmer.token, json: { dealType: 'ORDER', dealId: orderId, rating: 4, comment: 'Paid on time' } });
    ok(back, 201);
    const f = (await call('GET', '/api/auth/me', { token: farmer.token })).body.user;
    assert.strictEqual(f.ratingAvg, 5); assert.strictEqual(f.ratingCount, 1);
    const b = (await call('GET', '/api/auth/me', { token: buyer.token })).body.user;
    assert.strictEqual(b.ratingAvg, 4);
    const orders = (await call('GET', '/api/orders', { token: buyer.token })).body.orders;
    assert.strictEqual(orders.find((o) => o.id === orderId).myReview.rating, 5);
    const pub = await call('GET', `/api/users/${farmer.id}/public`, { token: buyer.token });
    ok(pub); assert.strictEqual(pub.body.reviews[0].comment, 'Great wheat');
    assert.ok(!('email' in pub.body.profile));
    await call('PATCH', `/api/orders/${pending}/status`, { token: buyer.token, json: { status: 'CANCELLED' } });
  });

  await test('quotes: negotiate -> accept creates confirmed order & reserves stock; reject; cancel', async () => {
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 100 } });
    const stockBefore = (await Produce.findById(produceId)).stock;
    ok(await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'NEGOTIATE', quantity: 5 } }), 400); // needs rate
    const q = await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'NEGOTIATE', quantity: 5, offeredRate: 2600, notes: 'repeat buyer' } });
    ok(q, 201);
    ok(await call('PATCH', `/api/quotes/${q.body.quote.id}/respond`, { token: farmer2.token, json: { decision: 'ACCEPTED' } }), 404);
    const acc = await call('PATCH', `/api/quotes/${q.body.quote.id}/respond`, { token: farmer.token, json: { decision: 'ACCEPTED', note: 'Deal' } });
    ok(acc); assert.ok(acc.body.orderId);
    ok(await call('PATCH', `/api/quotes/${q.body.quote.id}/respond`, { token: farmer.token, json: { decision: 'ACCEPTED' } }), 409);
    const orders = (await call('GET', '/api/orders', { token: buyer.token })).body.orders;
    const o = orders.find((x) => x.id === acc.body.orderId);
    assert.strictEqual(o.status, 'CONFIRMED'); assert.strictEqual(o.rate, 2600); assert.strictEqual(o.total, 13000); assert.strictEqual(o.source, 'NEGOTIATED');
    assert.strictEqual((await Produce.findById(produceId)).stock, stockBefore - 5);
    // schedule needs future date
    ok(await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'SCHEDULE', quantity: 5 } }), 400);
    ok(await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'SCHEDULE', quantity: 5, deliveryDate: '2020-01-01' } }), 400);
    const s = await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'SCHEDULE', quantity: 5, deliveryDate: '2099-01-01' } });
    ok(s, 201);
    const rej = await call('PATCH', `/api/quotes/${s.body.quote.id}/respond`, { token: farmer.token, json: { decision: 'REJECTED', note: 'No stock then' } });
    ok(rej); assert.strictEqual(rej.body.quote.status, 'REJECTED');
    const c = await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'BULK', quantity: 8 } });
    ok(c, 201);
    ok(await call('PATCH', `/api/quotes/${c.body.quote.id}/cancel`, { token: buyer.token }));
    ok(await call('PATCH', `/api/quotes/${c.body.quote.id}/cancel`, { token: buyer.token }), 409);
    const fq = await call('GET', '/api/quotes', { token: farmer.token });
    assert.strictEqual(fq.body.quotes.length, 3);
    // accepting a quote that exceeds remaining stock fails cleanly
    const big = await call('POST', '/api/quotes', { token: buyer.token, json: { produceId, type: 'BULK', quantity: 5 } });
    ok(big, 201);
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 2 } });
    ok(await call('PATCH', `/api/quotes/${big.body.quote.id}/respond`, { token: farmer.token, json: { decision: 'ACCEPTED' } }), 409);
    assert.strictEqual((await Produce.findById(produceId)).stock, 2);
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 30 } });
  });

  await test('cart, wishlist, checkout (partial failures stay in cart), reorder', async () => {
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 100 } });
    ok(await call('PUT', '/api/cart/items', { token: farmer.token, json: { produceId, quantity: 5 } }), 403);
    ok(await call('PUT', '/api/cart/items', { token: buyer.token, json: { produceId, quantity: 999 } }), 400);
    let r = await call('PUT', '/api/cart/items', { token: buyer.token, json: { produceId, quantity: 5 } });
    ok(r); r = await call('PUT', '/api/cart/items', { token: buyer.token, json: { produceId, quantity: 5, mode: 'add' } });
    assert.strictEqual(r.body.cart.items[0].quantity, 10); assert.strictEqual(r.body.cart.total, 27500);
    r = await call('PUT', '/api/cart/items', { token: buyer.token, json: { produceId, quantity: 6, mode: 'set' } });
    assert.strictEqual(r.body.cart.items[0].quantity, 6);
    const w = await call('PUT', `/api/wishlist/${produceId}`, { token: buyer.token });
    assert.deepStrictEqual(w.body.wishlist.ids, [produceId]);
    await call('PUT', `/api/wishlist/${produceId}`, { token: buyer.token });
    assert.strictEqual((await call('GET', '/api/wishlist', { token: buyer.token })).body.wishlist.ids.length, 1);
    ok(await call('DELETE', `/api/wishlist/${produceId}`, { token: buyer.token }));
    assert.strictEqual((await call('GET', '/api/wishlist', { token: buyer.token })).body.wishlist.ids.length, 0);
    const co = await call('POST', '/api/orders/checkout', { token: buyer.token, json: {} });
    ok(co, 201); assert.strictEqual(co.body.placed.length, 1); assert.strictEqual(co.body.placed[0].source, 'CART');
    assert.strictEqual((await call('GET', '/api/cart', { token: buyer.token })).body.cart.items.length, 0);
    ok(await call('POST', '/api/orders/checkout', { token: buyer.token, json: {} }), 400);
    const re = await call('POST', `/api/orders/${orderId}/reorder`, { token: buyer.token });
    ok(re, 201); assert.strictEqual(re.body.order.source, 'REORDER');
    ok(await call('POST', `/api/orders/${orderId}/reorder`, { token: buyer2.token }), 404);
    // out-of-stock item: fails but is kept in cart
    await call('PUT', '/api/cart/items', { token: buyer.token, json: { produceId, quantity: 5 } });
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 1 } });
    const fail = await call('POST', '/api/orders/checkout', { token: buyer.token, json: {} });
    ok(fail, 409); assert.strictEqual(fail.body.failed.length, 1);
    assert.strictEqual((await call('GET', '/api/cart', { token: buyer.token })).body.cart.items.length, 1);
    await call('DELETE', '/api/cart', { token: buyer.token });
    await Produce.updateOne({ _id: produceId }, { $set: { stock: 200 } });
  });

  let reqId, appId;
  await test('requirements + applications flow (apply, duplicate, accept, complete, review)', async () => {
    const body = { cropName: 'Basmati Rice', gradeSpecs: 'Extra long', unit: 'Tonnes', quantity: 10, pricePerUnit: 4200, mandiPrice: 3850 };
    ok(await call('POST', '/api/requirements', { token: buyer.token, json: { ...body, quantity: -1 } }), 400);
    ok(await call('POST', '/api/requirements', { token: buyer.token, json: { ...body, deliveryDate: '2020-01-01' } }), 400);
    const r = await call('POST', '/api/requirements', { token: buyer.token, json: { ...body, deliveryDate: '2099-06-01' } });
    ok(r, 201); reqId = r.body.requirement.id;
    const list = await call('GET', '/api/requirements', { token: farmer.token });
    assert.strictEqual(list.body.requirements.length, 1);
    ok(await call('POST', '/api/applications', { token: farmer2.token, json: { requirementId: reqId, offeredQty: 2, expectedPrice: 4100 } }), 403); // farmer2 not approved
    ok(await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: reqId, offeredQty: 0, expectedPrice: 4100 } }), 400);
    const a = await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: reqId, offeredQty: 4, expectedPrice: 4100, category: 'Grains & Cereals', grade: 'Grade A', qualityNotes: 'clean' } });
    ok(a, 201); appId = a.body.application.id;
    assert.strictEqual(a.body.application.grade, 'Grade A');
    ok(await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: reqId, offeredQty: 1, expectedPrice: 4100 } }), 409);
    ok(await call('PATCH', `/api/applications/${appId}/status`, { token: buyer2.token, json: { status: 'ACCEPTED' } }), 403);
    ok(await call('PATCH', `/api/applications/${appId}/status`, { token: farmer.token, json: { status: 'ACCEPTED' } }), 403);
    ok(await call('PATCH', `/api/applications/${appId}/complete`, { token: farmer.token, json: {} }), 409); // not accepted yet
    ok(await call('PATCH', `/api/applications/${appId}/status`, { token: buyer.token, json: { status: 'ACCEPTED' } }));
    ok(await call('PATCH', `/api/applications/${appId}/status`, { token: buyer.token, json: { status: 'REJECTED' } }), 409);
    const stats = (await call('GET', '/api/requirements?mine=1', { token: buyer.token })).body.requirements[0];
    assert.strictEqual(stats.offerCount, 1); assert.strictEqual(stats.acceptedQty, 4);
    ok(await call('PATCH', `/api/applications/${appId}/withdraw`, { token: farmer.token }), 409);
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'APPLICATION', dealId: appId, rating: 5 } }), 409);
    const done = await call('PATCH', `/api/applications/${appId}/complete`, { token: farmer.token, json: { completed: true } });
    ok(done); assert.strictEqual(done.body.application.fulfilment, 'COMPLETED');
    ok(await call('POST', '/api/reviews', { token: farmer.token, json: { dealType: 'APPLICATION', dealId: appId, rating: 3, comment: 'Slow payment' } }), 201);
    ok(await call('POST', '/api/reviews', { token: buyer.token, json: { dealType: 'APPLICATION', dealId: appId, rating: 5 } }), 201);
    ok(await call('PATCH', `/api/applications/${appId}/complete`, { token: farmer.token, json: { completed: false } }), 409); // has reviews
    const mine = await call('GET', '/api/applications', { token: farmer.token });
    assert.strictEqual(mine.body.applications[0].myReview.rating, 3);
    // withdraw + re-apply path
    const r2 = (await call('POST', '/api/requirements', { token: buyer.token, json: body })).body.requirement.id;
    const a2 = (await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: r2, offeredQty: 1, expectedPrice: 4000 } })).body.application.id;
    ok(await call('PATCH', `/api/applications/${a2}/withdraw`, { token: farmer.token }));
    ok(await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: r2, offeredQty: 1, expectedPrice: 4000 } }), 201);
    // closing a demand stops new offers
    ok(await call('PATCH', `/api/requirements/${r2}`, { token: buyer2.token, json: { status: 'CLOSED' } }), 403);
    ok(await call('PATCH', `/api/requirements/${r2}`, { token: buyer.token, json: { status: 'CLOSED' } }));
    ok(await call('POST', '/api/applications', { token: farmer.token, json: { requirementId: r2, offeredQty: 1, expectedPrice: 1 } }), 404);
  });

  await test('profile update, password change by OTP, reset flow', async () => {
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { email: 'new@x.in' } }), 400);
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { address: { pincode: 'abc' } } }), 400);
    const p = await call('PATCH', '/api/auth/me', { token: farmer.token, json: { name: 'Renamed Farmer', village: 'Depalpur', landSizeAcres: 8, primaryCrops: 'Wheat, Gram', address: { state: 'MP', pincode: '453001' } } });
    ok(p); assert.strictEqual(p.body.user.village, 'Depalpur'); assert.deepStrictEqual(p.body.user.primaryCrops, ['Wheat', 'Gram']);
    assert.strictEqual(p.body.user.address.pincode, '453001');
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { newPassword: 'NewPass123', resetCode: '123456' } }), 400);
    const code = (await call('POST', '/api/auth/password-code', { token: farmer.token })).body.devCode;
    ok(await call('POST', '/api/auth/password-code', { token: farmer.token }), 429); // resend cooldown
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { newPassword: 'weak', resetCode: code } }), 400);
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { newPassword: 'NewPass123', resetCode: code } }));
    ok(await call('PATCH', '/api/auth/me', { token: farmer.token, json: { newPassword: 'Another123', resetCode: code } }), 400); // code consumed
    ok(await call('POST', '/api/auth/login', { json: { email: 'farmer@x.in', password: 'Passw0rd1', role: 'farmer' } }), 401);
    ok(await call('POST', '/api/auth/login', { json: { email: 'farmer@x.in', password: 'NewPass123', role: 'farmer' } }));
    // forgot password does not reveal whether the account exists
    const ghost = await call('POST', '/api/auth/forgot-password', { json: { email: 'ghost@x.in' } });
    ok(ghost); assert.ok(!ghost.body.devCode);
    const fp = await call('POST', '/api/auth/forgot-password', { json: { email: 'buyer@x.in' } });
    ok(fp);
    ok(await call('POST', '/api/auth/reset-password', { json: { email: 'buyer@x.in', code: '000000', newPassword: 'Reset1234' } }), 400);
    ok(await call('POST', '/api/auth/reset-password', { json: { email: 'buyer@x.in', code: fp.body.devCode, newPassword: 'Reset1234' } }));
    ok(await call('POST', '/api/auth/login', { json: { email: 'buyer@x.in', password: 'Reset1234', role: 'buyer' } }));
  });

  await test('produce edit: stock/images/status; ownership enforced', async () => {
    const f = new FormData(); f.append('stock', '55'); f.append('status', 'COMPLETED');
    ok(await call('PATCH', `/api/produce/${produceId}`, { token: farmer2.token, form: f }), 403);
    const f1 = new FormData(); f1.append('stock', '55'); f1.append('images', new Blob([PNG], { type: 'image/png' }), 'b.png');
    const r = await call('PATCH', `/api/produce/${produceId}`, { token: farmer.token, form: f1 });
    ok(r); assert.strictEqual(r.body.produce.stock, 55); assert.strictEqual(r.body.produce.images.length, 2);
    const removeId = r.body.produce.images[0].id;
    const f2 = new FormData(); f2.append('removeImageIds', JSON.stringify([removeId]));
    const r2 = await call('PATCH', `/api/produce/${produceId}`, { token: farmer.token, form: f2 });
    assert.strictEqual(r2.body.produce.images.length, 1);
    ok(await call('GET', `/api/files/${removeId}`), 404);
    const f3 = new FormData(); f3.append('status', 'COMPLETED');
    ok(await call('PATCH', `/api/produce/${produceId}`, { token: farmer.token, form: f3 }));
    assert.strictEqual((await call('GET', '/api/produce', { token: buyer.token })).body.produce.length, 0, 'completed listings leave the marketplace');
    ok(await call('POST', '/api/orders', { token: buyer.token, json: { produceId, quantity: 5 } }), 404);
    const f4 = new FormData(); f4.append('status', 'ACTIVE');
    ok(await call('PATCH', `/api/produce/${produceId}`, { token: farmer.token, form: f4 }));
  });

  await test('public overview exposes no private data; admin stats', async () => {
    const o = await call('GET', '/api/public/overview');
    ok(o);
    assert.strictEqual(o.body.buyers.length, 2);
    assert.ok(!JSON.stringify(o.body).includes('@x.in'), 'no e-mail addresses on public endpoint');
    const s = await call('GET', '/api/admin/stats', { token: admin.token });
    ok(s); assert.strictEqual(s.body.stats.farmers, 2); assert.ok(s.body.stats.tradeValue > 0);
    ok(await call('GET', '/api/admin/stats', { token: buyer.token }), 403);
  });

  await test('backend source and .env are not served statically', async () => {
    for (const p of ['/backend/.env', '/.env', '/server.js', '/package.json', '/../backend/.env']) {
      const r = await call('GET', p);
      assert.ok(r.status === 404 || r.status === 400, `${p} -> ${r.status}`);
      if (r.body && r.body.toString) assert.ok(!/MONGODB_URI|JWT_SECRET/.test(r.body.toString()));
    }
  });

  server.close();
  console.log(`\n${passed} test groups passed${process.exitCode ? ' (with failures above)' : ''}.`);
  process.exit(process.exitCode || 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
