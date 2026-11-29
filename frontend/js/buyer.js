(function () {
  'use strict';
  const {
    api, esc, num, money, fmtDate, fmtDateTime, todayISO, plusDaysISO, badge, stars, coverOf, imgUrl,
    toast, flash, hideFlash, busy, onAction, $, val, openModal, closeModal, dialog, confirmDialog, Session, UNIT_KG,
  } = AC;

  const CATEGORIES = ['Grains & Cereals', 'Pulses & Oilseeds', 'Vegetables', 'Fruits', 'Spices', 'Other'];
  const GRADES = ['Grade A', 'Grade B', 'FAQ / Standard', 'Organic Certified'];
  const TYPE_LABEL = { NEGOTIATE: 'Price negotiation', BULK: 'Bulk quotation', SCHEDULE: 'Scheduled purchase' };

  const S = {
    user: null, produce: [], cart: { items: [], total: 0 }, wishIds: [], wishItems: [], orders: [], quotes: [],
    requirements: [], applications: [], sub: 'orders', offerStatus: '', offerReq: '',
  };
  let showTab = () => {};
  let marketSeq = 0;
  let trade = null;

  const options = (list, blank) => `<option value="">${esc(blank)}</option>${list.map((x) => `<option>${esc(x)}</option>`).join('')}`;
  const empty = (title, msg) => `<div class="empty"><strong>${esc(title)}</strong>${esc(msg || '')}</div>`;
  const canTrade = () => AC.canTrade(S.user);
  const lock = '<span class="lock-note">🔒 Unlocks after admin approval</span>';
  const perKg = (p) => p.pricePerUnit / (UNIT_KG[p.unit] || 1);
  const inCart = (id) => S.cart.items.find((i) => i.produceId === id);

  /* ---------------- Data ---------------- */
  async function loadMarket() {
    const seq = ++marketSeq;
    const query = {
      q: val('fQ'), category: $('fCategory').value, grade: $('fGrade').value, scope: $('fScope').value,
      minPrice: val('fMin'), maxPrice: val('fMax'), location: val('fLoc'), minStockKg: val('fStock'), sort: $('fSort').value,
    };
    try {
      const r = await api('/produce', { query });
      if (seq !== marketSeq) return; // a newer search replaced this one
      S.produce = r.produce;
    } catch (e) { if (seq === marketSeq) { S.produce = []; toast(e.message, 'error'); } }
    renderMarket();
  }

  async function loadAccount() {
    const guard = (p, fb) => p.catch((e) => { toast(e.message, 'error'); return fb; });
    const [od, qt, rq, ap, cart, wish, me] = await Promise.all([
      guard(api('/orders'), { orders: [] }),
      guard(api('/quotes'), { quotes: [] }),
      guard(api('/requirements', { query: { mine: 1 } }), { requirements: [] }),
      guard(api('/applications'), { applications: [] }),
      guard(api('/cart'), { cart: S.cart }),
      guard(api('/wishlist'), { wishlist: { ids: [], items: [] } }),
      api('/auth/me').catch(() => null),
    ]);
    Object.assign(S, { orders: od.orders, quotes: qt.quotes, requirements: rq.requirements, applications: ap.applications, cart: cart.cart, wishIds: wish.wishlist.ids, wishItems: wish.wishlist.items });
    if (me) { S.user = me.user; Session.setUser(me.user); }
    renderAccount();
  }

  /* ---------------- Rendering: banner & counts ---------------- */
  function renderBanner() {
    const u = S.user;
    $('bName').textContent = u.companyName || u.name;
    $('bSub').textContent = `${u.name} (${u.email}) • GSTIN ${u.gstin || '—'} • ${[u.city, u.address && u.address.state].filter(Boolean).join(', ')}`;
    AC.renderStatus(u);
    $('sRating').textContent = u.ratingCount ? `★ ${u.ratingAvg.toFixed(1)}` : '—';
  }

  function renderCounts() {
    const pendingOffers = S.applications.filter((a) => a.status === 'SUBMITTED').length;
    const active = S.orders.filter((o) => ['PLACED', 'CONFIRMED'].includes(o.status)).length;
    const pendingQuotes = S.quotes.filter((q) => q.status === 'PENDING').length;
    $('sDemands').textContent = S.requirements.filter((r) => r.status === 'OPEN').length;
    $('sOffers').textContent = pendingOffers;
    $('sOrders').textContent = active;
    $('cDemands').textContent = S.requirements.length;
    $('cOffers').textContent = pendingOffers;
    $('cOffers').classList.toggle('hot', pendingOffers > 0);
    $('cOrders').textContent = active + pendingQuotes;
    $('wishCount').textContent = S.wishIds.length;
    $('cartCount').textContent = S.cart.items.length;
    $('subOrders').textContent = `(${S.orders.length})`;
    $('subQuotes').textContent = `(${S.quotes.length}${pendingQuotes ? `, ${pendingQuotes} pending` : ''})`;
  }

  /* ---------------- Marketplace ---------------- */
  function farmerLine(p) {
    const f = p.farmer || {};
    return `<button class="link-btn" data-action="farmer" data-id="${esc(p.farmerId)}" style="font-size:.84rem;">${esc(f.name || 'Farmer')}${f.verified ? ' ✔' : ''}</button> ${stars(f.ratingAvg, f.ratingCount)}
      <div class="xs muted">${esc([f.village, f.district, f.state].filter(Boolean).join(', '))}${f.landSizeAcres ? ` • ${num(f.landSizeAcres)} acres` : ''}</div>`;
  }

  function renderMarket() {
    $('mktCount').textContent = `${S.produce.length} listing${S.produce.length === 1 ? '' : 's'}`;
    $('cMarket').textContent = S.produce.length;
    $('catalog').innerHTML = S.produce.length ? S.produce.map((p) => {
      const wished = S.wishIds.includes(p.id);
      const cartLine = inCart(p.id);
      const low = p.stock <= p.minOrder * 3;
      const actions = canTrade() ? `
        <div class="prod-actions">
          <button class="btn-xs btn-solid-xs" data-action="buy" data-id="${esc(p.id)}">Buy now</button>
          <button class="btn-xs btn-outline-xs" data-action="addCart" data-id="${esc(p.id)}">Add to cart</button>
          <button class="btn-xs btn-outline-xs" data-action="negotiate" data-id="${esc(p.id)}">Negotiate</button>
          <button class="btn-xs btn-outline-xs" data-action="bulk" data-id="${esc(p.id)}">Bulk quote</button>
          <button class="btn-xs btn-outline-xs" data-action="schedule" data-id="${esc(p.id)}">Schedule</button>
          <button class="btn-xs btn-outline-xs ${wished ? 'wished' : ''}" data-action="wish" data-id="${esc(p.id)}">${wished ? '♥ Wishlisted' : '♡ Wishlist'}</button>
        </div>` : `<div class="prod-actions"><button class="btn-xs btn-outline-xs ${wished ? 'wished' : ''}" data-action="wish" data-id="${esc(p.id)}">${wished ? '♥ Wishlisted' : '♡ Wishlist'}</button><button class="btn-xs btn-outline-xs" data-action="addCart" data-id="${esc(p.id)}">Add to cart</button></div><div class="mt8">${lock} <span class="xs muted">(ordering)</span></div>`;
      return `
        <div class="prod-card">
          <div>
            <img class="prod-img" src="${esc(coverOf(p))}" alt="${esc(p.cropName)}" loading="lazy" />
            <div class="flex between mt8"><h3 style="font-size:1.05rem;">${esc(p.cropName)}</h3><strong style="color:var(--agri-700); white-space:nowrap;">${money(p.pricePerUnit)}<span class="muted small">/${esc(p.unit)}</span></strong></div>
            <div class="mt4"><span class="chip">${esc(p.category)}</span><span class="chip">${esc(p.grade)}</span> <span class="stock-tag ${low ? 'low' : ''}">${num(p.stock)} ${esc(p.unit)} left</span>${cartLine ? ` <span class="in-cart-tag">In cart: ${num(cartLine.quantity)}</span>` : ''}</div>
            <div class="mt8">${farmerLine(p)}</div>
            <div class="xs muted mt8">Order ${num(p.minOrder)}${p.maxOrder ? `–${num(p.maxOrder)}` : '+'} ${esc(p.unit)} • available from ${fmtDate(p.availableDate)}</div>
            ${p.qualityNote ? `<div class="xs muted mt4">${esc(p.qualityNote)}</div>` : ''}
            ${p.images.length > 1 ? `<div class="gallery">${p.images.slice(1).map((i) => `<img src="${esc(imgUrl(i))}" alt="${esc(p.cropName)} photo" loading="lazy" />`).join('')}</div>` : ''}
          </div>
          <div>${actions}<div class="mt8"><button class="link-btn small" data-action="compare" data-crop="${esc(p.cropName)}">Compare ${esc(p.cropName)} rates</button></div></div>
        </div>`;
    }).join('') : empty('No produce matches your filters', 'Try resetting the filters. Only listings from verified farmers appear here.');
  }

  async function compare(crop) {
    const box = $('compareBox');
    box.style.display = 'block'; box.innerHTML = '<div class="skeleton" style="height:60px;"></div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const { produce } = await api('/produce', { query: { crop } });
      const rows = produce.sort((a, b) => perKg(a) - perKg(b));
      box.innerHTML = `<div class="flex between"><strong>Rate comparison — ${esc(crop)}</strong><button class="link-btn small" data-action="closeCompare">Close</button></div>
        <div class="table-scroll"><table class="table"><thead><tr><th>Farmer</th><th>Rate</th><th>₹ / Kg</th><th>Grade</th><th>Stock</th><th>Rating</th><th>Location</th></tr></thead><tbody>
        ${rows.map((p, i) => `<tr><td>${esc(p.farmer ? p.farmer.name : '')}${i === 0 ? ' <span class="badge b-green">Cheapest</span>' : ''}</td><td>${money(p.pricePerUnit)}/${esc(p.unit)}</td><td>${money(perKg(p).toFixed(2))}</td><td>${esc(p.grade)}</td><td>${num(p.stock)} ${esc(p.unit)}</td><td>${p.farmer && p.farmer.ratingCount ? `★ ${p.farmer.ratingAvg.toFixed(1)} (${p.farmer.ratingCount})` : '—'}</td><td>${esc(p.farmer ? [p.farmer.district, p.farmer.state].filter(Boolean).join(', ') : '')}</td></tr>`).join('')}
        </tbody></table></div>`;
    } catch (e) { box.innerHTML = `<span class="small">${esc(e.message)}</span>`; }
  }

  /* ---------------- Cart & wishlist drawers ---------------- */
  function renderDrawers() {
    $('wishBody').innerHTML = S.wishItems.length ? S.wishItems.map((p) => `
      <div class="drawer-row"><div><strong>${esc(p.cropName)}</strong> — ${money(p.pricePerUnit)}/${esc(p.unit)}<div class="xs muted">${esc(p.farmer ? p.farmer.name : '')} • ${num(p.stock)} ${esc(p.unit)} left</div></div>
      <div class="flex"><button class="btn-xs btn-solid-xs" data-action="addCart" data-id="${esc(p.id)}">Add to cart</button><button class="btn-xs btn-outline-xs" data-action="wish" data-id="${esc(p.id)}">Remove</button></div></div>`).join('')
      : '<p class="small muted mt8">Your wishlist is empty. Tap ♡ on any produce card.</p>';

    $('cartBody').innerHTML = S.cart.items.length ? `${S.cart.items.map((i) => {
      const p = i.produce;
      if (!p) return `<div class="drawer-row"><div>This item is no longer available.</div><button class="btn-xs btn-outline-xs" data-action="cartRemove" data-id="${esc(i.produceId)}">Remove</button></div>`;
      return `<div class="drawer-row"><div><strong>${esc(p.cropName)}</strong> • ${esc(p.farmer ? p.farmer.name : '')}<div class="xs muted">${money(p.pricePerUnit)}/${esc(p.unit)} • min ${num(p.minOrder)}${p.maxOrder ? `, max ${num(p.maxOrder)}` : ''} • stock ${num(p.stock)}</div>${i.available ? '' : '<div class="xs" style="color:#b91c1c;">Not enough stock for this quantity — adjust it.</div>'}</div>
        <div class="flex"><input class="qty-input" type="number" min="0.01" step="0.01" value="${i.quantity}" data-cartqty="${esc(i.produceId)}" aria-label="Quantity" /><span class="small">${esc(p.unit)}</span><strong>${money(i.lineTotal)}</strong><button class="btn-xs btn-outline-xs" data-action="cartRemove" data-id="${esc(i.produceId)}">✕</button></div></div>`;
    }).join('')}
      <div class="flex between mt12"><strong>Total: ${money(S.cart.total)}</strong><div class="flex"><button class="btn-xs btn-outline-xs" data-action="cartClear">Clear</button>${canTrade() ? '<button class="btn btn-primary btn-sm" data-action="checkout" id="checkoutBtn">Place orders</button>' : lock}</div></div>
      <div class="hint">One order is created per item, so each farmer can confirm separately.</div>` : '<p class="small muted mt8">Your cart is empty.</p>';
  }

  /* ---------------- Orders & quotes ---------------- */
  function orderCard(o) {
    let actions = '';
    if (o.status === 'PLACED') actions = `<button class="btn-reject" data-action="cancelOrder" data-id="${esc(o.id)}">Cancel order</button>`;
    if (['DELIVERED', 'CANCELLED'].includes(o.status) && canTrade()) actions += `<button class="btn btn-outline btn-sm" data-action="reorder" data-id="${esc(o.id)}">↻ Reorder</button>`;
    if (o.status === 'DELIVERED') actions += o.myReview ? `<span class="already-pill">You rated ${o.myReview.rating}★</span>` : `<button class="btn btn-primary btn-sm" data-action="rateOrder" data-id="${esc(o.id)}">⭐ Rate farmer</button>`;
    const tone = o.status === 'CANCELLED' ? 'red' : o.status === 'PLACED' ? 'amber' : o.status === 'DELIVERED' ? 'slate' : '';
    return `
      <div class="row-card ${tone}">
        <div class="main">
          <div>${badge(o.status)}<span class="badge">${esc(o.source.toLowerCase())}</span></div>
          <h3>${esc(o.cropName)} — ${num(o.quantity)} ${esc(o.unit)}</h3>
          <div class="small muted">Farmer: <button class="link-btn" data-action="farmer" data-id="${esc(o.farmerId)}">${esc(o.farmerName)}</button> • ${esc(o.grade)} • ${fmtDateTime(o.createdAt)}</div>
          ${o.scheduledDate ? `<div class="small mt4">📅 Delivery: <strong>${fmtDate(o.scheduledDate)}</strong></div>` : ''}
          ${o.status === 'CANCELLED' ? `<div class="small mt4" style="color:#991b1b;">Cancelled by ${esc(o.cancelledBy)}${o.cancelReason ? `: ${esc(o.cancelReason)}` : ''}</div>` : ''}
          <details class="mt8"><summary class="xs muted" style="cursor:pointer;">Order timeline</summary><ul class="timeline">${(o.history || []).map((h) => `<li class="${h.status === 'CANCELLED' ? 'cancelled' : ''}">${esc(h.status)} — ${esc(h.by)} • ${fmtDateTime(h.at)}${h.note ? ` • ${esc(h.note)}` : ''}</li>`).join('')}</ul></details>
        </div>
        <div class="row-right"><div class="money">${money(o.total)}</div><div class="xs muted">${money(o.rate)} / ${esc(o.unit)}</div><div class="row-actions mt8">${actions}</div></div>
      </div>`;
  }

  function quoteCard(q) {
    return `
      <div class="row-card ${q.status === 'PENDING' ? 'amber' : q.status === 'ACCEPTED' ? '' : 'slate'}">
        <div class="main">
          <div>${badge(q.status)}<span class="badge b-blue">${esc(TYPE_LABEL[q.type])}</span></div>
          <h3>${esc(q.cropName)} — ${num(q.quantity)} ${esc(q.unit)}</h3>
          <div class="small muted">Farmer: <button class="link-btn" data-action="farmer" data-id="${esc(q.farmerId)}">${esc(q.farmerName)}</button> • sent ${fmtDateTime(q.createdAt)}</div>
          <div class="small mt4">Your rate <strong>${money(q.offeredRate)}</strong> (listed ${money(q.listedRate)})${q.deliveryDate ? ` • delivery ${fmtDate(q.deliveryDate)}` : ''}</div>
          ${q.notes ? `<div class="small muted mt4">Your note: ${esc(q.notes)}</div>` : ''}
          ${q.responseNote ? `<div class="small mt4">Farmer replied: ${esc(q.responseNote)}</div>` : ''}
          ${q.status === 'ACCEPTED' ? '<div class="small mt4">✔ Accepted — a confirmed order was created (see Orders).</div>' : ''}
        </div>
        <div class="row-right"><div class="money">${money(q.offeredRate * q.quantity)}</div><div class="row-actions mt8">${q.status === 'PENDING' ? `<button class="btn-reject" data-action="cancelQuote" data-id="${esc(q.id)}">Withdraw</button>` : ''}</div></div>
      </div>`;
  }

  function renderOrders() {
    document.querySelectorAll('#orderSubtabs .subtab-btn').forEach((b) => b.classList.toggle('active', b.dataset.sub === S.sub));
    const list = S.sub === 'orders' ? S.orders : S.quotes;
    $('orderList').innerHTML = list.length ? list.map(S.sub === 'orders' ? orderCard : quoteCard).join('')
      : empty(S.sub === 'orders' ? 'No orders yet' : 'No negotiations or quotes yet', 'Browse the marketplace to place your first order.');
  }

  /* ---------------- Demands & offers ---------------- */
  function renderDemands() {
    $('demandList').innerHTML = S.requirements.length ? S.requirements.map((r) => {
      const pct = Math.min(100, Math.round((r.acceptedQty / r.quantity) * 100));
      const d = r.mandiPrice ? (((r.pricePerUnit - r.mandiPrice) / r.mandiPrice) * 100).toFixed(1) : null;
      const actions = r.status === 'OPEN'
        ? `<button class="btn btn-outline btn-sm" data-action="viewOffers" data-id="${esc(r.id)}">View offers (${r.offerCount})</button><button class="btn-xs btn-outline-xs" data-action="reqStatus" data-id="${esc(r.id)}" data-status="CLOSED">Close</button><button class="btn-danger-sm" data-action="reqStatus" data-id="${esc(r.id)}" data-status="CANCELLED">Cancel</button>`
        : `<button class="btn btn-outline btn-sm" data-action="reqStatus" data-id="${esc(r.id)}" data-status="OPEN">Re-open</button>`;
      return `
        <div class="row-card ${r.status === 'OPEN' ? '' : 'slate'}">
          <div class="main"><div>${badge(r.status)}</div><h3>${esc(r.cropName)}</h3><div class="small muted">${esc(r.gradeSpecs)}</div>
            <div class="small mt4">Target <strong>${num(r.quantity)} ${esc(r.unit)}</strong>${r.deliveryDate ? ` by ${fmtDate(r.deliveryDate)}` : ''} • posted ${fmtDate(r.createdAt)}</div>
            <div class="progress"><span style="width:${pct}%"></span></div><div class="xs muted mt4">${num(r.acceptedQty)} / ${num(r.quantity)} ${esc(r.unit)} accepted • ${r.offerCount} offer${r.offerCount === 1 ? '' : 's'}</div></div>
          <div class="row-right"><div class="money">${money(r.pricePerUnit)}<span class="small muted">/${esc(r.unit)}</span></div>${r.mandiPrice ? `<div class="xs muted">Mandi ${money(r.mandiPrice)} (${d >= 0 ? '+' : ''}${d}%)</div>` : ''}<div class="row-actions mt8">${actions}</div></div>
        </div>`;
    }).join('') : empty('No demands published', 'Use "Post Demand" to tell farmers what you need.');
    const sel = $('offerReq'); const cur = S.offerReq;
    sel.innerHTML = `<option value="">All demands</option>${S.requirements.map((r) => `<option value="${esc(r.id)}">${esc(r.cropName)} (${fmtDate(r.createdAt)})</option>`).join('')}`;
    sel.value = cur;
  }

  function renderOffers() {
    const reqById = Object.fromEntries(S.requirements.map((r) => [r.id, r]));
    const list = S.applications.filter((a) => (!S.offerStatus || a.status === S.offerStatus) && (!S.offerReq || a.requirementId === S.offerReq));
    $('offerList').innerHTML = list.length ? list.map((a) => {
      const r = reqById[a.requirementId];
      const diff = r ? (((a.expectedPrice - r.pricePerUnit) / r.pricePerUnit) * 100).toFixed(1) : null;
      let actions = '';
      if (a.status === 'SUBMITTED') actions = `<button class="btn btn-primary btn-sm" data-action="offerDecide" data-id="${esc(a.id)}" data-status="ACCEPTED">Accept</button><button class="btn-reject" data-action="offerDecide" data-id="${esc(a.id)}" data-status="REJECTED">Reject</button>`;
      else if (a.status === 'ACCEPTED' && a.fulfilment === 'ACTIVE') actions = `<button class="btn btn-outline btn-sm" data-action="offerComplete" data-id="${esc(a.id)}">Mark received</button>`;
      else if (a.status === 'ACCEPTED') actions = a.myReview ? `<span class="already-pill">You rated ${a.myReview.rating}★</span>` : `<button class="btn btn-primary btn-sm" data-action="rateOffer" data-id="${esc(a.id)}">⭐ Rate farmer</button>`;
      return `
        <div class="row-card ${a.status === 'SUBMITTED' ? 'amber' : a.status === 'REJECTED' ? 'red' : a.status === 'WITHDRAWN' ? 'slate' : ''}">
          <div class="main">
            <div>${badge(a.status, a.status === 'ACCEPTED' && a.fulfilment === 'COMPLETED' ? 'COMPLETED' : a.status)}</div>
            <h3>${esc(a.cropName)} — ${num(a.offeredQty)} ${esc(a.unit)}</h3>
            <div class="small muted">From <button class="link-btn" data-action="farmer" data-id="${esc(a.farmerId)}">${esc(a.farmerName)}</button>${a.farmerLocation ? ` (${esc(a.farmerLocation)})` : ''} • harvest ${fmtDate(a.harvestDate)}</div>
            ${a.category || a.grade ? `<div class="mt4"><span class="chip">${esc(a.category)}</span><span class="chip">${esc(a.grade)}</span></div>` : ''}
            ${a.qualityNotes ? `<div class="small muted mt4">${esc(a.qualityNotes)}</div>` : ''}
          </div>
          <div class="row-right"><div class="money">${money(a.offeredQty * a.expectedPrice)}</div><div class="xs muted">${money(a.expectedPrice)} / ${esc(a.unit)}${diff !== null ? ` • ${diff >= 0 ? '+' : ''}${diff}% vs your rate` : ''}</div><div class="row-actions mt8">${actions}</div></div>
        </div>`;
    }).join('') : empty('No offers to show', 'Farmers\' offers on your demands appear here.');
  }

  function renderAccount() { renderBanner(); renderCounts(); renderMarket(); renderDrawers(); renderOrders(); renderDemands(); renderOffers(); }

  /* ---------------- Trade modal ---------------- */
  function openTrade(mode, p) {
    trade = { mode, p };
    hideFlash('tradeAlert');
    const titles = { BUY: 'Buy now', NEGOTIATE: 'Negotiate price', BULK: 'Request bulk quotation', SCHEDULE: 'Schedule a purchase' };
    $('tradeTitle').textContent = `${titles[mode]} — ${p.cropName}`;
    $('tradeSummary').innerHTML = `${esc(p.farmer ? p.farmer.name : 'Farmer')} • listed at <strong>${money(p.pricePerUnit)}/${esc(p.unit)}</strong> • ${num(p.stock)} ${esc(p.unit)} in stock`;
    const defaultQty = mode === 'BULK' ? Math.min(p.stock, Math.max(p.maxOrder || p.minOrder || 1, 1) * 2) : (p.minOrder || 1);
    $('tQty').value = defaultQty;
    $('tQtyHint').textContent = `Min ${num(p.minOrder)}${mode === 'BULK' ? ' • bulk requests may exceed the normal max' : p.maxOrder ? `, max ${num(p.maxOrder)}` : ''} ${p.unit}`;
    $('tRateGroup').style.display = mode === 'BUY' || mode === 'SCHEDULE' ? 'none' : 'block';
    $('tRateLabel').textContent = mode === 'BULK' ? 'Proposed rate (₹, optional)' : 'Your proposed rate (₹) *';
    $('tRate').value = mode === 'NEGOTIATE' ? Math.round(p.pricePerUnit * 0.95 * 100) / 100 : p.pricePerUnit;
    $('tDateGroup').style.display = mode === 'SCHEDULE' ? 'block' : 'none';
    $('tDate').min = plusDaysISO(1); $('tDate').value = plusDaysISO(7);
    $('tNotes').value = '';
    $('tradeSubmit').textContent = mode === 'BUY' ? 'Place order' : 'Send request';
    updateTotal();
    openModal('tradeModal');
  }

  function updateTotal() {
    if (!trade) return;
    const qty = Number($('tQty').value) || 0;
    const rate = trade.mode === 'BUY' || trade.mode === 'SCHEDULE' ? trade.p.pricePerUnit : Number($('tRate').value) || trade.p.pricePerUnit;
    $('tTotal').innerHTML = `Estimated total: <strong>${money(qty * rate)}</strong> (${num(qty)} ${esc(trade.p.unit)} × ${money(rate)})`;
  }
  ['tQty', 'tRate'].forEach((id) => $(id).addEventListener('input', updateTotal));

  $('tradeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { mode, p } = trade;
    const quantity = Number($('tQty').value);
    await busy($('tradeSubmit'), async () => {
      try {
        if (mode === 'BUY') await api('/orders', { method: 'POST', json: { produceId: p.id, quantity, notes: val('tNotes') } });
        else await api('/quotes', { method: 'POST', json: { produceId: p.id, type: mode, quantity, offeredRate: mode === 'NEGOTIATE' || mode === 'BULK' ? $('tRate').value : undefined, deliveryDate: mode === 'SCHEDULE' ? $('tDate').value : undefined, notes: val('tNotes') } });
        closeModal('tradeModal');
        toast(mode === 'BUY' ? 'Order placed! The farmer will confirm it shortly.' : 'Request sent to the farmer.');
        await Promise.all([loadAccount(), loadMarket()]);
        S.sub = 'orders'; if (mode !== 'BUY') S.sub = 'quotes';
        showTab('orders'); renderOrders();
      } catch (err) { flash('tradeAlert', err.message, 'error'); }
    }, 'Sending…');
  });

  /* ---------------- Farmer profile modal ---------------- */
  async function openFarmer(id) {
    $('farmerBody').innerHTML = '<div class="skeleton"></div>';
    openModal('farmerModal');
    try {
      const { profile: f, reviews } = await api(`/users/${id}/public`);
      const isFarmer = f.role === 'farmer';
      $('farmerBody').innerHTML = `
        <h3>${esc(isFarmer ? f.name : f.companyName || f.name)} ${f.verified ? '<span class="badge b-green">✔ Verified</span>' : ''}</h3>
        <div class="small muted">${esc(isFarmer ? [f.village, f.district, f.state].filter(Boolean).join(', ') : [f.city, f.state].filter(Boolean).join(', '))} • member since ${fmtDate(f.memberSince)}</div>
        <div class="mt8">${stars(f.ratingAvg, f.ratingCount)}</div>
        ${isFarmer ? `<div class="small mt8">Land: <strong>${num(f.landSizeAcres)} acres</strong> • Crops: ${esc((f.primaryCrops || []).join(', ') || '—')} • Live listings: <strong>${f.activeListings}</strong></div>` : `<div class="small mt8">${esc(f.description)}</div>`}
        <h4 style="margin:16px 0 8px; font-size:.92rem;">Recent reviews</h4>
        ${reviews.length ? reviews.map((r) => `<div class="review-item"><div class="flex between"><strong>${esc(r.reviewerName)}</strong><span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div><div class="xs muted">${esc(r.cropName)} • ${fmtDate(r.createdAt)}</div>${r.comment ? `<p>${esc(r.comment)}</p>` : ''}</div>`).join('') : '<p class="small muted">No reviews yet.</p>'}`;
    } catch (e) { $('farmerBody').innerHTML = `<p>${esc(e.message)}</p>`; }
  }

  /* ---------------- Reviews ---------------- */
  async function rate(dealType, dealId, label) {
    const r = await dialog({ title: 'Rate farmer', message: label, rating: true, input: true, label: 'Review (optional)', placeholder: 'Quality, packaging, punctuality…', confirmText: 'Submit review' });
    if (!r) return;
    await run(async () => { await api('/reviews', { method: 'POST', json: { dealType, dealId, rating: r.rating, comment: r.value } }); await loadAccount(); }, 'Thanks! Your review was saved.');
  }

  async function run(fn, okMsg) {
    try { await fn(); if (okMsg) toast(okMsg); } catch (e) { toast(e.message, 'error'); await loadAccount(); }
  }

  const refreshBoth = () => Promise.all([loadAccount(), loadMarket()]);

  /* ---------------- Click delegation ---------------- */
  onAction(document.body, {
    buy: (d) => openTrade('BUY', S.produce.find((p) => p.id === d.id)),
    negotiate: (d) => openTrade('NEGOTIATE', S.produce.find((p) => p.id === d.id)),
    bulk: (d) => openTrade('BULK', S.produce.find((p) => p.id === d.id)),
    schedule: (d) => openTrade('SCHEDULE', S.produce.find((p) => p.id === d.id)),
    farmer: (d) => openFarmer(d.id),
    compare: (d) => compare(d.crop),
    closeCompare: () => { $('compareBox').style.display = 'none'; },
    closeDrawer: (d) => $(d.id).classList.remove('open'),
    wish: (d, el) => run(async () => {
      const on = S.wishIds.includes(d.id);
      const r = await api(`/wishlist/${d.id}`, { method: on ? 'DELETE' : 'PUT' });
      S.wishIds = r.wishlist.ids; S.wishItems = r.wishlist.items;
      renderCounts(); renderMarket(); renderDrawers();
      toast(on ? 'Removed from wishlist.' : 'Saved to wishlist.');
    }),
    addCart: (d, el) => run(async () => {
      const p = S.produce.find((x) => x.id === d.id) || S.wishItems.find((x) => x.id === d.id);
      const r = await api('/cart/items', { method: 'PUT', json: { produceId: d.id, quantity: p ? p.minOrder || 1 : 1, mode: 'add' } });
      S.cart = r.cart; renderCounts(); renderMarket(); renderDrawers();
      $('cartBtn').classList.add('cart-flash'); setTimeout(() => $('cartBtn').classList.remove('cart-flash'), 500);
      toast(`${p ? p.cropName : 'Item'} added to cart.`);
    }),
    cartRemove: (d) => run(async () => { S.cart = (await api(`/cart/items/${d.id}`, { method: 'DELETE' })).cart; renderCounts(); renderMarket(); renderDrawers(); }),
    cartClear: () => run(async () => { S.cart = (await api('/cart', { method: 'DELETE' })).cart; renderCounts(); renderMarket(); renderDrawers(); }),
    checkout: (d, el) => busy(el, async () => {
      try {
        const r = await api('/orders/checkout', { method: 'POST', json: {} });
        toast(`${r.placed.length} order${r.placed.length === 1 ? '' : 's'} placed.${r.failed.length ? ` ${r.failed.length} item(s) could not be ordered: ${r.failed.map((f) => f.reason).join(' ')}` : ''}`, r.failed.length ? 'warning' : 'success', r.failed.length ? 7000 : 3200);
        $('cartDrawer').classList.remove('open');
        await refreshBoth(); S.sub = 'orders'; showTab('orders'); renderOrders();
      } catch (err) { toast(err.message, 'error'); await refreshBoth(); }
    }, 'Placing…'),
    cancelOrder: async (d) => {
      const r = await dialog({ title: 'Cancel this order?', message: 'Only orders the farmer has not confirmed can be cancelled.', input: true, label: 'Reason (optional)', confirmText: 'Cancel order', danger: true });
      if (r) run(async () => { await api(`/orders/${d.id}/status`, { method: 'PATCH', json: { status: 'CANCELLED', reason: r.value } }); await refreshBoth(); }, 'Order cancelled.');
    },
    reorder: async (d) => { if (await confirmDialog({ title: 'Reorder?', message: 'A new order is placed at the farmer\'s current rate.', confirmText: 'Reorder' })) run(async () => { await api(`/orders/${d.id}/reorder`, { method: 'POST' }); await refreshBoth(); }, 'Reorder placed.'); },
    rateOrder: (d) => { const o = S.orders.find((x) => x.id === d.id); if (o) rate('ORDER', o.id, `${o.cropName} • ${o.farmerName}`); },
    cancelQuote: async (d) => { if (await confirmDialog({ title: 'Withdraw this request?', danger: true, confirmText: 'Withdraw' })) run(async () => { await api(`/quotes/${d.id}/cancel`, { method: 'PATCH' }); await loadAccount(); }, 'Request withdrawn.'); },
    reqStatus: async (d) => {
      const labels = { CLOSED: 'Close this demand?', CANCELLED: 'Cancel this demand?', OPEN: 'Re-open this demand?' };
      if (await confirmDialog({ title: labels[d.status], message: d.status === 'OPEN' ? 'Farmers can send offers again.' : 'Farmers will no longer be able to send offers.', danger: d.status === 'CANCELLED' })) run(async () => { await api(`/requirements/${d.id}`, { method: 'PATCH', json: { status: d.status } }); await loadAccount(); }, 'Demand updated.');
    },
    viewOffers: (d) => { S.offerReq = d.id; S.offerStatus = ''; showTab('offers'); renderDemands(); renderOffers(); },
    offerDecide: async (d) => {
      const accept = d.status === 'ACCEPTED';
      if (await confirmDialog({ title: accept ? 'Accept this offer?' : 'Reject this offer?', message: accept ? 'The farmer will be notified in their dashboard.' : 'This cannot be undone.', danger: !accept, confirmText: accept ? 'Accept' : 'Reject' })) run(async () => { await api(`/applications/${d.id}/status`, { method: 'PATCH', json: { status: d.status } }); await loadAccount(); }, accept ? 'Offer accepted.' : 'Offer rejected.');
    },
    offerComplete: async (d) => { if (await confirmDialog({ title: 'Mark as received?', message: 'Confirm that the produce was delivered. You can then rate the farmer.' })) run(async () => { await api(`/applications/${d.id}/complete`, { method: 'PATCH', json: { completed: true } }); await loadAccount(); }, 'Marked as received.'); },
    rateOffer: (d) => { const a = S.applications.find((x) => x.id === d.id); if (a) rate('APPLICATION', a.id, `${a.cropName} • ${a.farmerName}`); },
  });

  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.goto)));
  document.querySelectorAll('#orderSubtabs .subtab-btn').forEach((b) => b.addEventListener('click', () => { S.sub = b.dataset.sub; renderOrders(); }));
  document.querySelectorAll('[data-of]').forEach((b) => b.addEventListener('click', () => {
    S.offerStatus = b.dataset.of;
    document.querySelectorAll('[data-of]').forEach((x) => x.classList.toggle('active', x === b));
    renderOffers();
  }));
  $('offerReq').addEventListener('change', () => { S.offerReq = $('offerReq').value; renderOffers(); });
  $('logoutBtn').addEventListener('click', AC.logout);

  const toggleDrawer = (id, other) => { $(other).classList.remove('open'); $(id).classList.toggle('open'); };
  $('wishBtn').addEventListener('click', () => toggleDrawer('wishDrawer', 'cartDrawer'));
  $('cartBtn').addEventListener('click', () => toggleDrawer('cartDrawer', 'wishDrawer'));
  $('cartBody').addEventListener('change', async (e) => {
    const id = e.target.dataset.cartqty;
    if (!id) return;
    try { S.cart = (await api('/cart/items', { method: 'PUT', json: { produceId: id, quantity: e.target.value, mode: 'set' } })).cart; }
    catch (err) { toast(err.message, 'error'); S.cart = (await api('/cart')).cart; }
    renderCounts(); renderDrawers(); renderMarket();
  });

  /* ---- marketplace filters ---- */
  const debouncedMarket = AC.debounce(loadMarket, 300);
  ['fQ', 'fMin', 'fMax', 'fLoc', 'fStock'].forEach((id) => $(id).addEventListener('input', debouncedMarket));
  ['fCategory', 'fGrade', 'fScope', 'fSort'].forEach((id) => $(id).addEventListener('change', loadMarket));
  $('fReset').addEventListener('click', () => { ['fQ', 'fMin', 'fMax', 'fLoc', 'fStock', 'fCategory', 'fGrade', 'fScope', 'fSort'].forEach((id) => { $(id).value = ''; }); loadMarket(); });

  /* ---------------- Post demand ---------------- */
  function updateDiff() {
    const p = Number($('dPrice').value); const m = Number($('dMandi').value);
    $('dDiff').textContent = p > 0 && m > 0 ? `Your rate is ${(((p - m) / m) * 100).toFixed(1)}% ${p >= m ? 'above' : 'below'} the mandi reference.` : '';
  }
  ['dPrice', 'dMandi'].forEach((id) => $(id).addEventListener('input', updateDiff));
  $('dDate').min = todayISO();
  $('postForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canTrade()) return flash('postAlert', 'Your account must be approved by the admin before you can publish demands.', 'warning');
    await busy($('postBtn'), async () => {
      try {
        await api('/requirements', { method: 'POST', json: { cropName: val('dCrop'), gradeSpecs: val('dSpecs'), unit: $('dUnit').value, quantity: $('dQty').value, pricePerUnit: $('dPrice').value, mandiPrice: $('dMandi').value, deliveryDate: $('dDate').value } });
        $('postForm').reset(); updateDiff();
        toast('Demand published. Farmers can now send offers.');
        await loadAccount(); showTab('demands');
      } catch (err) { flash('postAlert', err.message, 'error'); }
    }, 'Publishing…');
  });

  /* ---------------- Profile ---------------- */
  function fillProfile(u) {
    $('profName').value = u.name; $('profEmail').value = u.email; $('profCompany').value = u.companyName || '';
    $('profType').value = u.businessType || 'Food Processor'; $('profGstin').value = u.gstin || '';
    $('profCity').value = u.city || ''; $('profDesc').value = u.description || '';
    AC.fillAddress(u); $('profNewPwd').value = ''; $('profOtp').value = '';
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
        const { user } = await api('/auth/me', { method: 'PATCH', json: { name: val('profName'), companyName: val('profCompany'), businessType: $('profType').value, city: val('profCity'), description: val('profDesc'), address: AC.addressPayload(), ...pw } });
        Session.setUser(user); S.user = user; fillProfile(user); renderBanner();
        flash('profAlert', 'Profile updated successfully.', 'success', 4000);
      } catch (err) { flash('profAlert', err.message, 'error'); }
    }, 'Saving…');
  });

  /* ---------------- Init ---------------- */
  (async function init() {
    const user = await AC.boot('buyer');
    if (!user) return;
    S.user = user;
    $('fCategory').innerHTML = options(CATEGORIES, 'All categories');
    $('fGrade').innerHTML = options(GRADES, 'All grades');
    fillProfile(user);
    showTab = AC.initTabs();
    renderBanner();
    $('catalog').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    AC.mountKyc($('kycMount'), user, (fresh) => { S.user = fresh; renderBanner(); renderMarket(); renderDrawers(); });
    await Promise.all([loadAccount(), loadMarket()]);
    setInterval(() => { if (!document.hidden) loadAccount(); }, 60000);
  }());
}());
