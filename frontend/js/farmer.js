(function () {
  'use strict';
  const {
    api, esc, num, money, fmtDate, fmtDateTime, dateInput, todayISO, plusDaysISO, toKg, fromKg, badge, stars, coverOf, imgUrl,
    toast, flash, hideFlash, busy, onAction, $, val, openModal, closeModal, dialog, confirmDialog, Session,
  } = AC;

  const CATEGORIES = ['Grains & Cereals', 'Pulses & Oilseeds', 'Vegetables', 'Fruits', 'Spices', 'Other'];
  const GRADES = ['Grade A', 'Grade B', 'FAQ / Standard', 'Organic Certified'];
  const TYPE_LABEL = { NEGOTIATE: 'Price negotiation', BULK: 'Bulk quotation', SCHEDULE: 'Scheduled purchase' };

  const S = { user: null, requirements: [], applications: [], produce: [], orders: [], quotes: [], reviews: [], sub: 'orders' };
  let showTab = () => {};

  const options = (list, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') + list.map((x) => `<option>${esc(x)}</option>`).join('');
  const pricePerKg = (r) => r.pricePerUnit / (AC.UNIT_KG[r.unit] || 1);
  const pctVsMandi = (r) => (r.mandiPrice ? (((r.pricePerUnit - r.mandiPrice) / r.mandiPrice) * 100).toFixed(1) : null);
  const empty = (title, msg) => `<div class="empty"><strong>${esc(title)}</strong>${esc(msg || '')}</div>`;
  const canTrade = () => AC.canTrade(S.user);
  const activeApp = (reqId) => S.applications.find((a) => a.requirementId === reqId && ['SUBMITTED', 'ACCEPTED'].includes(a.status));

  /* ---------------- Data ---------------- */
  async function loadAll() {
    const guard = (p, fallback) => p.catch((e) => { toast(e.message, 'error'); return fallback; });
    const [rq, ap, pr, od, qt, rv, me] = await Promise.all([
      guard(api('/requirements'), { requirements: [] }),
      guard(api('/applications'), { applications: [] }),
      guard(api('/produce', { query: { mine: 1 } }), { produce: [] }),
      guard(api('/orders'), { orders: [] }),
      guard(api('/quotes'), { quotes: [] }),
      guard(api('/reviews', { query: { revieweeId: S.user.id } }), { reviews: [] }),
      api('/auth/me').catch(() => null),
    ]);
    if (me) { S.user = me.user; Session.setUser(me.user); }
    Object.assign(S, { requirements: rq.requirements, applications: ap.applications, produce: pr.produce, orders: od.orders, quotes: qt.quotes, reviews: rv.reviews });
    renderAll();
  }

  /* ---------------- Derived numbers ---------------- */
  const doneApps = () => S.applications.filter((a) => a.status === 'ACCEPTED' && a.fulfilment === 'COMPLETED');
  const earnings = () => S.orders.filter((o) => o.status === 'DELIVERED').reduce((s, o) => s + o.total, 0)
    + doneApps().reduce((s, a) => s + a.offeredQty * a.expectedPrice, 0);

  /* ---------------- Rendering ---------------- */
  function renderBanner() {
    const u = S.user;
    $('bName').textContent = u.name;
    $('bSub').textContent = `${[u.village, u.district, u.address && u.address.state].filter(Boolean).join(', ')} • ${num(u.landSizeAcres)} acres • ${(u.primaryCrops || []).join(', ')}`;
    AC.renderStatus(u);
    $('sRating').innerHTML = u.ratingCount ? `★ ${u.ratingAvg.toFixed(1)}` : '—';
  }

  function renderCounts() {
    const pendingOrders = S.orders.filter((o) => o.status === 'PLACED').length;
    const pendingQuotes = S.quotes.filter((q) => q.status === 'PENDING').length;
    const action = pendingOrders + pendingQuotes;
    $('sListings').textContent = S.produce.filter((p) => p.status === 'ACTIVE' && p.stock > 0).length;
    $('sAction').textContent = action;
    $('sEarn').textContent = money(earnings());
    $('cDemands').textContent = S.requirements.length;
    $('cProduce').textContent = S.produce.length;
    $('cOrders').textContent = action;
    $('cOrders').classList.toggle('hot', action > 0);
    $('cApplied').textContent = S.applications.length;
    $('subOrders').textContent = `(${S.orders.length})`;
    $('subQuotes').textContent = `(${S.quotes.length}${pendingQuotes ? `, ${pendingQuotes} pending` : ''})`;
  }

  function renderDemands() {
    const q = $('demandSearch').value.trim().toLowerCase();
    const list = S.requirements.filter((r) => !q || `${r.cropName} ${r.companyName} ${r.gradeSpecs}`.toLowerCase().includes(q));
    $('demandCount').textContent = `${list.length} open demand${list.length === 1 ? '' : 's'}`;
    $('demandList').innerHTML = list.length ? list.map((r) => {
      const mine = activeApp(r.id);
      const d = pctVsMandi(r);
      const pct = Math.min(100, Math.round((r.acceptedQty / r.quantity) * 100));
      let action;
      if (mine) {
        action = `<div class="already-pill">Your offer: ${esc(mine.status)}</div>${mine.status === 'SUBMITTED' ? `<button class="btn-danger-sm" data-action="withdraw" data-id="${esc(mine.id)}">Withdraw offer</button>` : ''}`;
      } else if (!canTrade()) action = '<span class="lock-note">🔒 Unlocks after admin approval</span>';
      else action = `<button class="btn btn-primary btn-sm" data-action="apply" data-id="${esc(r.id)}">Apply yield</button>`;
      return `
        <div class="row-card">
          <div class="main">
            <div class="xs muted strong">${esc(r.companyName.toUpperCase())}</div>
            <h3>${esc(r.cropName)}</h3>
            <div class="small muted">${esc(r.gradeSpecs)}</div>
            <div class="small mt4">Needs <strong>${num(r.quantity)} ${esc(r.unit)}</strong>${r.deliveryDate ? ` by ${fmtDate(r.deliveryDate)}` : ''} • ${r.offerCount} offer${r.offerCount === 1 ? '' : 's'}</div>
            <div class="progress" title="${pct}% of target accepted"><span style="width:${pct}%"></span></div>
            <div class="xs muted mt4">${num(r.acceptedQty)} of ${num(r.quantity)} ${esc(r.unit)} already accepted</div>
          </div>
          <div class="row-right">
            <div class="money">${money(r.pricePerUnit)}<span class="small muted"> / ${esc(r.unit)}</span></div>
            ${r.mandiPrice ? `<div class="xs muted">Mandi ${money(r.mandiPrice)} • <strong style="color:${d >= 0 ? 'var(--agri-700)' : '#b91c1c'}">${d >= 0 ? '+' : ''}${d}%</strong></div>` : ''}
            <div class="mt8">${action}</div>
          </div>
        </div>`;
    }).join('') : empty('No open demands', q ? 'Nothing matches your search.' : 'New buyer demands will appear here.');
  }

  function renderProduce() {
    const hint = $('produceHint');
    if (!canTrade()) { hint.style.display = 'block'; hint.textContent = 'Your listings are saved, but buyers cannot see them until the admin approves your account.'; } else hint.style.display = 'none';
    const pendingQ = {};
    S.quotes.filter((q) => q.status === 'PENDING').forEach((q) => { pendingQ[q.produceId] = (pendingQ[q.produceId] || 0) + 1; });
    $('produceList').innerHTML = S.produce.length ? S.produce.map((p) => `
      <div class="produce-card ${p.status === 'COMPLETED' ? 'is-completed' : ''}">
        <img class="produce-thumb" src="${esc(coverOf(p))}" alt="${esc(p.cropName)}" loading="lazy" />
        <div>
          <div class="flex between"><h3 style="font-size:1.05rem;">${esc(p.cropName)}</h3>${badge(p.status)}</div>
          <div class="mt4"><span class="chip">${esc(p.category)}</span><span class="chip">${esc(p.grade)}</span></div>
          <div class="small mt8"><strong>${money(p.pricePerUnit)}</strong> / ${esc(p.unit)} • <span class="stock-tag ${p.stock <= 0 ? 'low' : ''}">${p.stock <= 0 ? 'Out of stock' : `${num(p.stock)} ${esc(p.unit)} left`}</span></div>
          <div class="xs muted mt4">Order limits: ${num(p.minOrder)}${p.maxOrder ? ` – ${num(p.maxOrder)}` : '+'} ${esc(p.unit)} • from ${fmtDate(p.availableDate)}</div>
          ${p.qualityNote ? `<div class="xs muted mt4">${esc(p.qualityNote)}</div>` : ''}
          ${pendingQ[p.id] ? `<div class="mt8"><button class="link-btn small" data-action="gotoQuotes">${pendingQ[p.id]} pending buyer request${pendingQ[p.id] > 1 ? 's' : ''} →</button></div>` : ''}
          <div class="stock-inline"><input type="number" min="0" step="0.01" value="${p.stock}" data-stock="${esc(p.id)}" aria-label="Stock" /><button class="btn-xs btn-outline-xs" data-action="updateStock" data-id="${esc(p.id)}">Update stock</button></div>
        </div>
        <div class="flex flex-wrap">
          <button class="btn-xs btn-solid-xs" data-action="editProduce" data-id="${esc(p.id)}">Edit</button>
          <button class="btn-xs btn-outline-xs" data-action="toggleProduce" data-id="${esc(p.id)}">${p.status === 'ACTIVE' ? 'Mark completed' : 'Re-activate'}</button>
          <button class="btn-danger-sm btn-xs" data-action="deleteProduce" data-id="${esc(p.id)}">Delete</button>
        </div>
      </div>`).join('') : empty('No produce listed yet', 'Click "List new produce" to add your first crop with photos.');
  }

  function historyHtml(o) {
    return `<details class="mt8"><summary class="xs muted" style="cursor:pointer;">Order history</summary><ul class="timeline">${(o.history || []).map((h) =>
      `<li class="${h.status === 'CANCELLED' ? 'cancelled' : ''}">${esc(h.status)} — ${esc(h.by)} • ${fmtDateTime(h.at)}${h.note ? ` • ${esc(h.note)}` : ''}</li>`).join('')}</ul></details>`;
  }

  function orderCard(o) {
    let actions = '';
    if (o.status === 'PLACED') actions = `<button class="btn btn-primary btn-sm" data-action="orderStatus" data-id="${esc(o.id)}" data-status="CONFIRMED">Confirm order</button><button class="btn-reject" data-action="orderCancel" data-id="${esc(o.id)}">Reject</button>`;
    else if (o.status === 'CONFIRMED') actions = `<button class="btn btn-primary btn-sm" data-action="orderStatus" data-id="${esc(o.id)}" data-status="DELIVERED">Mark delivered</button><button class="btn-reject" data-action="orderCancel" data-id="${esc(o.id)}">Cancel</button>`;
    else if (o.status === 'DELIVERED') actions = o.myReview
      ? `<span class="already-pill">You rated this buyer ${o.myReview.rating}★</span>`
      : `<button class="btn btn-outline btn-sm" data-action="rateOrder" data-id="${esc(o.id)}">⭐ Rate buyer</button>`;
    const tone = o.status === 'CANCELLED' ? 'red' : o.status === 'PLACED' ? 'amber' : o.status === 'DELIVERED' ? 'slate' : '';
    return `
      <div class="row-card ${tone}">
        <div class="main">
          <div>${badge(o.status)}<span class="badge">${esc(o.source.toLowerCase())}</span></div>
          <h3>${esc(o.cropName)} — ${num(o.quantity)} ${esc(o.unit)}</h3>
          <div class="small muted">Buyer: <strong>${esc(o.buyerName)}</strong> • ${esc(o.grade)} • placed ${fmtDateTime(o.createdAt)}</div>
          ${o.scheduledDate ? `<div class="small mt4">📅 Delivery date: <strong>${fmtDate(o.scheduledDate)}</strong></div>` : ''}
          ${o.notes ? `<div class="small muted mt4">Note: ${esc(o.notes)}</div>` : ''}
          ${o.status === 'CANCELLED' ? `<div class="small mt4" style="color:#991b1b;">Cancelled by ${esc(o.cancelledBy)}${o.cancelReason ? `: ${esc(o.cancelReason)}` : ''}</div>` : ''}
          ${historyHtml(o)}
        </div>
        <div class="row-right"><div class="money">${money(o.total)}</div><div class="xs muted">${money(o.rate)} / ${esc(o.unit)}</div><div class="row-actions mt8">${actions}</div></div>
      </div>`;
  }

  function quoteCard(q) {
    const diff = q.listedRate ? (((q.offeredRate - q.listedRate) / q.listedRate) * 100).toFixed(1) : 0;
    const actions = q.status === 'PENDING'
      ? `<button class="btn btn-primary btn-sm" data-action="quoteAccept" data-id="${esc(q.id)}">Accept</button><button class="btn-reject" data-action="quoteDecline" data-id="${esc(q.id)}">Decline</button>` : '';
    return `
      <div class="row-card ${q.status === 'PENDING' ? 'amber' : q.status === 'ACCEPTED' ? '' : 'slate'}">
        <div class="main">
          <div>${badge(q.status)}<span class="badge b-blue">${esc(TYPE_LABEL[q.type])}</span></div>
          <h3>${esc(q.cropName)} — ${num(q.quantity)} ${esc(q.unit)}</h3>
          <div class="small muted">From <strong>${esc(q.buyerName)}</strong> • ${fmtDateTime(q.createdAt)}</div>
          <div class="small mt4">Proposed rate <strong>${money(q.offeredRate)}</strong> vs your ${money(q.listedRate)} (${diff >= 0 ? '+' : ''}${diff}%)${q.deliveryDate ? ` • deliver by <strong>${fmtDate(q.deliveryDate)}</strong>` : ''}</div>
          ${q.notes ? `<div class="small muted mt4">Buyer note: ${esc(q.notes)}</div>` : ''}
          ${q.responseNote ? `<div class="small muted mt4">Your reply: ${esc(q.responseNote)}</div>` : ''}
          ${q.status === 'ACCEPTED' ? '<div class="small mt4">✔ A confirmed order was created — see the Orders list.</div>' : ''}
        </div>
        <div class="row-right"><div class="money">${money(q.offeredRate * q.quantity)}</div><div class="row-actions mt8">${actions}</div></div>
      </div>`;
  }

  function renderOrders() {
    document.querySelectorAll('#orderSubtabs .subtab-btn').forEach((b) => b.classList.toggle('active', b.dataset.sub === S.sub));
    const list = S.sub === 'orders' ? S.orders : S.quotes;
    $('orderList').innerHTML = list.length
      ? list.map(S.sub === 'orders' ? orderCard : quoteCard).join('')
      : (S.sub === 'orders' ? empty('No orders yet', 'When buyers order your produce, it shows up here.') : empty('No buyer requests yet', 'Negotiation, bulk and scheduled requests appear here.'));
  }

  const APP_STATE_LABEL = (a) => (a.status === 'ACCEPTED' ? (a.fulfilment === 'COMPLETED' ? 'COMPLETED' : 'ACCEPTED — ACTIVE') : a.status);
  function renderApplications() {
    $('appList').innerHTML = S.applications.length ? S.applications.map((a) => {
      let actions = '';
      if (a.status === 'SUBMITTED') actions = `<button class="btn-danger-sm" data-action="withdraw" data-id="${esc(a.id)}">Withdraw</button>`;
      else if (a.status === 'ACCEPTED' && a.fulfilment === 'ACTIVE') actions = `<button class="btn btn-primary btn-sm" data-action="completeApp" data-id="${esc(a.id)}">Mark delivered / completed</button>`;
      else if (a.status === 'ACCEPTED' && a.fulfilment === 'COMPLETED') actions = a.myReview
        ? `<span class="already-pill">You rated ${a.myReview.rating}★</span>`
        : `<button class="btn btn-outline btn-sm" data-action="rateApp" data-id="${esc(a.id)}">⭐ Rate buyer</button>`;
      const tone = a.status === 'REJECTED' ? 'red' : a.status === 'SUBMITTED' ? 'amber' : a.status === 'WITHDRAWN' ? 'slate' : '';
      return `
        <div class="row-card ${tone}">
          <div class="main">
            <div>${badge(a.status, APP_STATE_LABEL(a))}</div>
            <h3>${esc(a.cropName)} — ${num(a.offeredQty)} ${esc(a.unit)}</h3>
            <div class="small muted">Buyer: <strong>${esc(a.companyName)}</strong> • offered ${fmtDate(a.createdAt)} • harvest ${fmtDate(a.harvestDate)}</div>
            ${a.grade || a.category ? `<div class="mt4"><span class="chip">${esc(a.category || '')}</span><span class="chip">${esc(a.grade || '')}</span></div>` : ''}
            ${a.qualityNotes ? `<div class="small muted mt4">${esc(a.qualityNotes)}</div>` : ''}
          </div>
          <div class="row-right"><div class="money">${money(a.offeredQty * a.expectedPrice)}</div><div class="xs muted">${money(a.expectedPrice)} / ${esc(a.unit)}</div><div class="row-actions mt8">${actions}</div></div>
        </div>`;
    }).join('') : empty('No offers yet', 'Open "Buyer Demands" and apply with your yield.');
  }

  function salesRows() {
    const rows = [];
    S.orders.filter((o) => o.status === 'DELIVERED').forEach((o) => rows.push({ type: 'Order', date: o.deliveredAt || o.updatedAt, crop: o.cropName, buyer: o.buyerName, qty: `${num(o.quantity)} ${o.unit}`, rate: `${money(o.rate)}/${o.unit}`, amount: o.total, status: 'DELIVERED' }));
    doneApps().forEach((a) => rows.push({ type: 'Demand offer', date: a.completedAt || a.createdAt, crop: a.cropName, buyer: a.companyName, qty: `${num(a.offeredQty)} ${a.unit}`, rate: `${money(a.expectedPrice)}/${a.unit}`, amount: a.offeredQty * a.expectedPrice, status: 'COMPLETED' }));
    return rows.sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  function renderSales() {
    const rows = salesRows();
    const pending = S.orders.filter((o) => o.status === 'CONFIRMED').reduce((s, o) => s + o.total, 0)
      + S.applications.filter((a) => a.status === 'ACCEPTED' && a.fulfilment === 'ACTIVE').reduce((s, a) => s + a.offeredQty * a.expectedPrice, 0);
    const m = (label, v) => `<div class="metric-card"><span>${label}</span><strong>${v}</strong></div>`;
    $('salesMetrics').innerHTML = m('Total earnings', money(earnings())) + m('Completed deals', rows.length) + m('Awaiting delivery', money(pending)) + m('Average rating', S.user.ratingCount ? `★ ${S.user.ratingAvg.toFixed(1)} (${S.user.ratingCount})` : '—');
    $('salesList').innerHTML = rows.length ? rows.map((r) => `
      <div class="row-card slate"><div class="main"><div class="strong">${esc(r.crop)} • ${esc(r.qty)}</div><div class="small muted">${esc(r.type)} • ${esc(r.buyer)} • ${fmtDate(r.date)} • ${esc(r.rate)}</div></div><div class="money">${money(r.amount)}</div></div>`).join('') : empty('No completed sales yet', 'Delivered orders and completed deals are listed here.');
    $('reviewList').innerHTML = S.reviews.length ? S.reviews.map((r) => `
      <div class="review-item"><div class="flex between"><strong>${esc(r.reviewerName)}</strong><span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
      <div class="xs muted">${esc(r.cropName)} • ${fmtDate(r.createdAt)}</div>${r.comment ? `<p>${esc(r.comment)}</p>` : ''}</div>`).join('') : '<p class="muted small">No reviews yet. They appear after buyers rate your delivered orders.</p>';
  }

  function renderAll() { renderBanner(); renderCounts(); renderDemands(); renderProduce(); renderOrders(); renderApplications(); renderSales(); }

  /* ---------------- Actions ---------------- */
  async function run(fn, okMsg) {
    try { await fn(); if (okMsg) toast(okMsg); } catch (e) { toast(e.message, 'error'); await loadAll(); }
  }

  function openApply(req, qty) {
    hideFlash('applyAlert');
    $('applyReqId').value = req.id;
    $('applySummary').innerHTML = `<strong>${esc(req.companyName)}</strong> needs ${num(req.quantity)} ${esc(req.unit)} of ${esc(req.cropName)} at ${money(req.pricePerUnit)}/${esc(req.unit)} (${esc(req.gradeSpecs)}).`;
    $('applyUnitHint').textContent = `Quantity in ${req.unit}`;
    $('applyQty').value = qty || '';
    $('applyPrice').value = req.pricePerUnit;
    $('applyDate').value = dateInput(req.deliveryDate) || plusDaysISO(7);
    $('applyDate').min = todayISO();
    $('applyNotes').value = '';
    $('applyCategory').value = ''; $('applyGrade').value = '';
    openModal('applyModal');
  }

  $('applyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy($('applySubmit'), async () => {
      try {
        await api('/applications', { method: 'POST', json: {
          requirementId: $('applyReqId').value, offeredQty: $('applyQty').value, expectedPrice: $('applyPrice').value,
          harvestDate: $('applyDate').value, category: $('applyCategory').value, grade: $('applyGrade').value, qualityNotes: $('applyNotes').value.trim(),
        } });
        closeModal('applyModal'); toast('Yield offer submitted to the buyer.');
        await loadAll();
      } catch (err) { flash('applyAlert', err.message, 'error'); }
    }, 'Submitting…');
  });

  /* ---- Produce modal ---- */
  let editing = null; // produce object being edited
  const removed = new Set();

  function renderGallery() {
    const existing = editing ? editing.images : [];
    $('pGallery').innerHTML = existing.map((i) => `
      <div class="thumb ${removed.has(i.id) ? 'removed' : ''}"><img src="${esc(imgUrl(i))}" alt="photo" />
      <button type="button" data-action="toggleImg" data-id="${esc(i.id)}" title="${removed.has(i.id) ? 'Keep' : 'Remove'}">${removed.has(i.id) ? '↺' : '×'}</button></div>`).join('');
  }

  function openProduce(p) {
    editing = p || null; removed.clear(); hideFlash('produceAlert');
    $('produceModalTitle').textContent = p ? `Edit ${p.cropName}` : 'List new produce';
    $('pId').value = p ? p.id : '';
    $('pCrop').value = p ? p.cropName : '';
    $('pCategory').value = p ? p.category : CATEGORIES[0];
    $('pGrade').value = p ? p.grade : GRADES[0];
    $('pStock').value = p ? p.stock : '';
    $('pUnit').value = p ? p.unit : 'Quintals';
    $('pPrice').value = p ? p.pricePerUnit : '';
    $('pDate').value = p ? dateInput(p.availableDate) : todayISO();
    $('pMin').value = p ? p.minOrder : 1;
    $('pMax').value = p ? p.maxOrder : 0;
    $('pNote').value = p ? p.qualityNote : '';
    $('pImages').value = '';
    renderGallery();
    openModal('produceModal');
  }

  $('produceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const files = [...$('pImages').files];
    const kept = (editing ? editing.images.filter((i) => !removed.has(i.id)).length : 0);
    if (kept + files.length > 4) return flash('produceAlert', 'A listing can have at most 4 photos.', 'error');
    if (files.some((f) => f.size > 5 * 1024 * 1024)) return flash('produceAlert', 'Each photo must be under 5 MB.', 'error');
    const min = Number($('pMin').value); const max = Number($('pMax').value || 0);
    if (max > 0 && max < min) return flash('produceAlert', 'Max order must be greater than or equal to min order.', 'error');

    const fd = new FormData();
    fd.append('cropName', val('pCrop')); fd.append('category', $('pCategory').value); fd.append('grade', $('pGrade').value);
    fd.append('stock', $('pStock').value); fd.append('unit', $('pUnit').value); fd.append('pricePerUnit', $('pPrice').value);
    fd.append('availableDate', $('pDate').value); fd.append('minOrder', $('pMin').value); fd.append('maxOrder', $('pMax').value || 0);
    fd.append('qualityNote', val('pNote'));
    files.forEach((f) => fd.append('images', f));
    if (editing && removed.size) fd.append('removeImageIds', JSON.stringify([...removed]));

    await busy($('produceSubmit'), async () => {
      try {
        await api(editing ? `/produce/${editing.id}` : '/produce', { method: editing ? 'PATCH' : 'POST', form: fd });
        closeModal('produceModal'); toast(editing ? 'Listing updated.' : 'Produce listed successfully.');
        await loadAll();
      } catch (err) { flash('produceAlert', err.message, 'error'); }
    }, 'Saving…');
  });

  /* ---- Reviews ---- */
  async function rate(dealType, dealId, label) {
    const r = await dialog({ title: 'Rate buyer', message: label, rating: true, input: true, label: 'Comment (optional)', placeholder: 'How was the payment and pickup?', confirmText: 'Submit review' });
    if (!r) return;
    await run(async () => {
      await api('/reviews', { method: 'POST', json: { dealType, dealId, rating: r.rating, comment: r.value } });
      await loadAll();
    }, 'Thanks! Your review was saved.');
  }

  /* ---- Click delegation ---- */
  onAction(document.body, {
    apply: (d) => { const r = S.requirements.find((x) => x.id === d.id); if (r) openApply(r, d.qty); },
    withdraw: async (d) => { if (await confirmDialog({ title: 'Withdraw this offer?', message: 'The buyer will no longer see it.' })) run(async () => { await api(`/applications/${d.id}/withdraw`, { method: 'PATCH' }); await loadAll(); }, 'Offer withdrawn.'); },
    completeApp: async (d) => { if (await confirmDialog({ title: 'Mark as delivered?', message: 'Confirm that you have delivered this produce to the buyer. It will count towards your earnings.' })) run(async () => { await api(`/applications/${d.id}/complete`, { method: 'PATCH', json: { completed: true } }); await loadAll(); }, 'Deal marked as completed.'); },
    rateApp: (d) => { const a = S.applications.find((x) => x.id === d.id); if (a) rate('APPLICATION', a.id, `${a.cropName} • ${a.companyName}`); },
    rateOrder: (d) => { const o = S.orders.find((x) => x.id === d.id); if (o) rate('ORDER', o.id, `${o.cropName} • ${o.buyerName}`); },
    newProduce: () => openProduce(null),
    editProduce: (d) => openProduce(S.produce.find((p) => p.id === d.id)),
    toggleImg: (d) => { removed.has(d.id) ? removed.delete(d.id) : removed.add(d.id); renderGallery(); },
    updateStock: (d) => run(async () => {
      const input = document.querySelector(`[data-stock="${d.id}"]`);
      const fd = new FormData(); fd.append('stock', input.value);
      await api(`/produce/${d.id}`, { method: 'PATCH', form: fd }); await loadAll();
    }, 'Stock updated.'),
    toggleProduce: (d) => run(async () => {
      const p = S.produce.find((x) => x.id === d.id);
      const fd = new FormData(); fd.append('status', p.status === 'ACTIVE' ? 'COMPLETED' : 'ACTIVE');
      await api(`/produce/${d.id}`, { method: 'PATCH', form: fd }); await loadAll();
    }),
    deleteProduce: async (d) => { if (await confirmDialog({ title: 'Delete this listing?', message: 'Photos are removed too. Listings with open orders cannot be deleted.', danger: true, confirmText: 'Delete' })) run(async () => { await api(`/produce/${d.id}`, { method: 'DELETE' }); await loadAll(); }, 'Listing deleted.'); },
    gotoQuotes: () => { S.sub = 'quotes'; showTab('orders'); renderOrders(); },
    orderStatus: (d) => run(async () => { await api(`/orders/${d.id}/status`, { method: 'PATCH', json: { status: d.status } }); await loadAll(); }, d.status === 'CONFIRMED' ? 'Order confirmed.' : 'Order marked as delivered.'),
    orderCancel: async (d) => {
      const r = await dialog({ title: 'Cancel this order?', message: 'The reserved stock goes back to your listing.', input: true, label: 'Reason (shown to buyer)', required: true, confirmText: 'Cancel order', danger: true });
      if (r) run(async () => { await api(`/orders/${d.id}/status`, { method: 'PATCH', json: { status: 'CANCELLED', reason: r.value } }); await loadAll(); }, 'Order cancelled.');
    },
    quoteAccept: async (d) => { if (await confirmDialog({ title: 'Accept this request?', message: 'A confirmed order is created and the stock is reserved for the buyer.', confirmText: 'Accept' })) run(async () => { await api(`/quotes/${d.id}/respond`, { method: 'PATCH', json: { decision: 'ACCEPTED' } }); await loadAll(); }, 'Accepted — order created.'); },
    quoteDecline: async (d) => {
      const r = await dialog({ title: 'Decline request', message: 'Optionally tell the buyer why.', input: true, label: 'Reply (optional)', confirmText: 'Decline', danger: true });
      if (r) run(async () => { await api(`/quotes/${d.id}/respond`, { method: 'PATCH', json: { decision: 'REJECTED', note: r.value } }); await loadAll(); }, 'Request declined.');
    },
    allocApply: (d) => { const r = S.requirements.find((x) => x.id === d.id); if (r) openApply(r, d.qty); },
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  document.querySelectorAll('#orderSubtabs .subtab-btn').forEach((b) => b.addEventListener('click', () => { S.sub = b.dataset.sub; renderOrders(); }));
  $('demandSearch').addEventListener('input', AC.debounce(renderDemands, 150));
  $('logoutBtn').addEventListener('click', AC.logout);

  /* ---------------- Calculator ---------------- */
  $('allocationForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const crop = val('calcCrop').toLowerCase();
    const qty = parseFloat($('calcQty').value);
    const unit = $('calcUnit').value;
    const box = $('calcResultBox');
    box.style.display = 'block';
    if (!crop || !(qty > 0)) { box.innerHTML = '<strong>Please enter a crop name and a quantity greater than 0.</strong>'; return; }

    const totalKg = toKg(qty, unit);
    const chips = [$('calcCategory').value, $('calcGrade').value].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
    const notes = val('calcQualityNotes');
    const head = `${chips || notes ? `<div class="mb8">${chips}${notes ? `<span class="small muted">• ${esc(notes)}</span>` : ''}</div>` : ''}
      <div>Equivalent to <strong>${num(totalKg)} Kg</strong> • <strong>${fromKg(totalKg, 'Quintals')} Quintals</strong> • <strong>${fromKg(totalKg, 'Tonnes')} Tonnes</strong></div>`;
    const matching = S.requirements.filter((r) => r.cropName.toLowerCase().includes(crop)).sort((a, b) => pricePerKg(b) - pricePerKg(a));
    if (!matching.length) { box.innerHTML = `${head}<p class="muted mt8">No open buyer demands match "<strong>${esc(val('calcCrop'))}</strong>" right now.</p>`; return; }

    let remaining = totalKg; let total = 0;
    const plan = matching.map((r) => {
      const alloc = Math.min(remaining, toKg(r.quantity, r.unit));
      remaining = Math.max(0, remaining - alloc);
      total += alloc * pricePerKg(r);
      return { r, alloc, inUnit: fromKg(alloc, r.unit), payout: alloc * pricePerKg(r), pct: pctVsMandi(r) };
    });
    box.innerHTML = `${head}
      <div class="mt8">Estimated revenue: <strong style="font-size:1.1rem;">${money(Math.round(total))}</strong>${remaining > 0 ? ` • Unallocated: <strong>${fromKg(remaining, unit)} ${esc(unit)}</strong>` : ' • <strong>Full quantity matched</strong>'}</div>
      <div class="alloc-list">${plan.map(({ r, alloc, inUnit, payout, pct }) => {
        const mine = activeApp(r.id);
        const btn = alloc <= 0 ? '' : mine ? `<span class="already-pill">Offer ${esc(mine.status)}</span>` : canTrade() ? `<button class="btn btn-primary btn-sm" data-action="allocApply" data-id="${esc(r.id)}" data-qty="${inUnit}">Apply ${inUnit} ${esc(r.unit)}</button>` : '<span class="lock-note">🔒 Needs approval</span>';
        return `<div class="alloc-item"><div><strong>${esc(r.companyName)}</strong> — ${esc(r.cropName)}<div class="small muted">${alloc <= 0
          ? '0 allocated (harvest already assigned to higher-paying buyers)'
          : `Sell <strong>${inUnit} ${esc(r.unit)}</strong> (${num(alloc)} Kg) at ${money(r.pricePerUnit)}/${esc(r.unit)}${pct !== null ? ` (${pct >= 0 ? '+' : ''}${pct}% vs mandi)` : ''} • Est. <strong>${money(Math.round(payout))}</strong>`}</div></div>${btn}</div>`;
      }).join('')}</div>`;
  });

  /* ---------------- CSV ---------------- */
  $('csvBtn').addEventListener('click', () => {
    const q = (v) => `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
    const rows = [['Type', 'Date', 'Crop', 'Buyer', 'Quantity', 'Rate', 'Amount (INR)', 'Status / Comment']];
    salesRows().forEach((r) => rows.push(['Sale', fmtDate(r.date), r.crop, r.buyer, r.qty, r.rate, Math.round(r.amount), r.status]));
    S.orders.filter((o) => o.status !== 'DELIVERED').forEach((o) => rows.push(['Order', fmtDate(o.createdAt), o.cropName, o.buyerName, `${o.quantity} ${o.unit}`, `${o.rate}/${o.unit}`, Math.round(o.total), o.status]));
    S.applications.forEach((a) => rows.push(['Offer', fmtDate(a.createdAt), a.cropName, a.companyName, `${a.offeredQty} ${a.unit}`, `${a.expectedPrice}/${a.unit}`, Math.round(a.offeredQty * a.expectedPrice), APP_STATE_LABEL(a)]));
    S.reviews.forEach((r) => rows.push(['Review', fmtDate(r.createdAt), r.cropName, r.reviewerName, '', '', `${r.rating} stars`, r.comment]));
    const blob = new Blob([`\uFEFF${rows.map((r) => r.map(q).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `farmer-report-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  /* ---------------- Profile ---------------- */
  function fillProfile(u) {
    $('profName').value = u.name; $('profEmail').value = u.email;
    $('profVillage').value = u.village || ''; $('profDistrict').value = u.district || '';
    $('profLand').value = u.landSizeAcres || ''; $('profCrops').value = (u.primaryCrops || []).join(', ');
    AC.fillAddress(u);
    $('profNewPwd').value = ''; $('profOtp').value = '';
  }
  AC.wirePasswordOtp('profAlert');
  $('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    let pw;
    try { pw = AC.readPasswordChange(); } catch (err) { return flash('profAlert', err.message, 'error'); }
    const pin = val('profPincode');
    if (pin && !/^\d{6}$/.test(pin)) return flash('profAlert', 'Pincode must be exactly 6 digits.', 'error');
    await busy($('profSaveBtn'), async () => {
      try {
        const { user } = await api('/auth/me', { method: 'PATCH', json: {
          name: val('profName'), village: val('profVillage'), district: val('profDistrict'), landSizeAcres: val('profLand') || 0,
          primaryCrops: val('profCrops'), address: AC.addressPayload(), ...pw,
        } });
        Session.setUser(user); S.user = user; fillProfile(user); renderBanner();
        flash('profAlert', 'Profile updated successfully.', 'success', 4000);
      } catch (err) { flash('profAlert', err.message, 'error'); }
    }, 'Saving…');
  });

  /* ---------------- Init ---------------- */
  (async function init() {
    const user = await AC.boot('farmer');
    if (!user) return;
    S.user = user;
    ['pCategory', 'applyCategory', 'calcCategory'].forEach((id) => { $(id).innerHTML = options(CATEGORIES, id === 'pCategory' ? '' : 'Not specified'); });
    ['pGrade', 'applyGrade', 'calcGrade'].forEach((id) => { $(id).innerHTML = options(GRADES, id === 'pGrade' ? '' : 'Not specified'); });
    fillProfile(user);
    showTab = AC.initTabs();
    renderBanner();
    $('demandList').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    AC.mountKyc($('kycMount'), user, async (fresh) => { S.user = fresh; renderBanner(); renderProduce(); renderDemands(); });
    await loadAll();
    setInterval(() => { if (!document.hidden) loadAll(); }, 60000); // light auto-refresh of orders / requests
  }());
}());
