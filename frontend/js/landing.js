(function () {
  'use strict';
  const { esc, num, money, fmtDate, api, $, stars, coverOf, Session, HOME } = AC;

  // Login dropdown
  const toggle = $('dropdownToggle');
  const menu = $('dropdownMenu');
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('show');
    toggle.setAttribute('aria-expanded', open);
  });
  document.addEventListener('click', () => { menu.classList.remove('show'); toggle.setAttribute('aria-expanded', 'false'); });

  // Already logged in? offer a shortcut to the right dashboard
  const session = Session.get();
  if (session) {
    const link = $('dashLink');
    link.href = HOME[session.user.role] || '#';
    link.style.display = 'inline-flex';
    link.textContent = `Open ${session.user.role} dashboard`;
  }

  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const diffPct = (r) => (r.mandiPrice ? (((r.pricePerUnit - r.mandiPrice) / r.mandiPrice) * 100).toFixed(1) : null);
  const empty = (msg) => `<div class="empty-note">${msg}</div>`;

  function renderHero(data) {
    const s = data.stats;
    $('heroStats').innerHTML = `
      <div><strong>${s.buyers}</strong>verified buyers</div>
      <div><strong>${s.farmers}</strong>verified farmers</div>
      <div><strong>${s.openRequirements}</strong>open requirements</div>`;
    const r = data.requirements[0];
    $('heroCard').innerHTML = r ? `
      <div class="hero-card-header"><span>${esc(r.companyName)}</span><span class="badge-verified">VERIFIED BUYER</span></div>
      <div class="hero-stat-box">
        <div style="display:flex; justify-content:space-between; font-size:0.85rem; font-weight:700;">
          <span>${esc(r.cropName)}</span><span style="color:#fde68a;">${money(r.pricePerUnit)} / ${esc(r.unit)}</span>
        </div>
        <div style="font-size:0.75rem; color:#bbf7d0; margin-top:6px;">${esc(r.gradeSpecs)} • Target ${num(r.quantity)} ${esc(r.unit)}</div>
      </div>
      <div class="hero-stat-box" style="margin-bottom:0; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <div style="font-size:0.75rem; color:#bbf7d0;">Mandi benchmark comparison</div>
          <div style="font-weight:800; font-size:0.95rem;">${r.mandiPrice ? `${money(r.pricePerUnit)} vs mandi ${money(r.mandiPrice)} (${diffPct(r) >= 0 ? '+' : ''}${diffPct(r)}%)` : 'Transparent buyer rates'}</div>
        </div>
      </div>` : `
      <div class="hero-card-header"><span>How it works</span></div>
      <div class="hero-stat-box">1. Register &amp; upload your KYC document<br/>2. Get verified by the admin<br/>3. Trade directly — orders, quotes and reviews</div>`;
  }

  function renderBuyers(list) {
    $('buyersGrid').innerHTML = list.length ? list.map((b) => `
      <div class="card">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <div class="company-avatar">${esc(initials(b.companyName || b.name))}</div>
            <span class="badge-verified">VERIFIED BUYER</span>
          </div>
          <h3 style="font-size:1.1rem; margin-bottom:4px;">${esc(b.companyName || b.name)}</h3>
          <p style="font-size:0.78rem; color:var(--slate-600);">${esc(b.businessType)}${b.city ? ` • ${esc(b.city)}` : ''}</p>
          <p style="font-size:0.82rem; color:var(--slate-600); margin-top:6px;">${esc(b.description || 'Direct bulk buyer of agricultural produce.')}</p>
          <p style="margin-top:8px;">${stars(b.ratingAvg, b.ratingCount)}</p>
        </div>
        <div style="margin-top:14px;"><a href="auth.html?role=farmer&mode=login" class="btn btn-outline">Login to Apply Yield</a></div>
      </div>`).join('') : empty('No verified buying companies yet. <a href="auth.html?role=buyer&mode=register" style="color:var(--agri-700);font-weight:700;">Register yours</a> to be the first.');
  }

  function renderRequirements(list) {
    $('reqGrid').innerHTML = list.length ? list.map((r) => {
      const d = diffPct(r);
      return `
      <div class="card">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
            <div style="min-width:0;">
              <span style="font-size:0.72rem; font-weight:700; color:var(--slate-600);">${esc(r.companyName.toUpperCase())}</span>
              <h3 style="font-size:1.15rem;">${esc(r.cropName)}</h3>
              <p style="font-size:0.8rem; color:var(--slate-600);">${esc(r.gradeSpecs)}</p>
              <p style="font-size:0.78rem; color:var(--slate-600); margin-top:4px;">Needs ${num(r.quantity)} ${esc(r.unit)}${r.deliveryDate ? ` by ${fmtDate(r.deliveryDate)}` : ''}</p>
            </div>
            <div style="text-align:right;"><div class="price-tag">${money(r.pricePerUnit)}</div><span style="font-size:0.72rem; color:var(--slate-600);">per ${esc(r.unit)}</span></div>
          </div>
          ${r.mandiPrice ? `<div class="mandi-box"><span>Mandi Ref: <strong>${money(r.mandiPrice)}</strong></span><span style="color:${d >= 0 ? 'var(--agri-700)' : '#b91c1c'}; font-weight:800;">${d >= 0 ? '+' : ''}${d}%</span></div>` : ''}
        </div>
        <a href="auth.html?role=farmer&mode=login" class="btn btn-primary" style="width:100%;">Apply Yield</a>
      </div>`;
    }).join('') : empty('No open purchasing requirements right now. Check back soon.');
  }

  function renderListings(list) {
    $('listingGrid').innerHTML = list.length ? list.map((p) => `
      <div class="card">
        <div>
          <img class="listing-thumb" src="${esc(coverOf(p))}" alt="${esc(p.cropName)}" loading="lazy" />
          <div style="display:flex; justify-content:space-between; gap:8px; align-items:baseline;">
            <h3 style="font-size:1.05rem;">${esc(p.cropName)}</h3>
            <strong style="color:var(--agri-700); white-space:nowrap;">${money(p.pricePerUnit)}/${esc(p.unit)}</strong>
          </div>
          <p style="font-size:0.78rem; color:var(--slate-600); margin-top:4px;">${esc(p.grade)} • ${num(p.stock)} ${esc(p.unit)} in stock</p>
          <p style="font-size:0.78rem; color:var(--slate-600); margin-top:4px;">By ${esc(p.farmer ? p.farmer.name : 'Farmer')}${p.farmer && p.farmer.district ? `, ${esc(p.farmer.district)}` : ''} ${p.farmer ? stars(p.farmer.ratingAvg, p.farmer.ratingCount) : ''}</p>
        </div>
        <a href="auth.html?role=buyer&mode=login" class="btn btn-outline">Login to Order</a>
      </div>`).join('') : empty('No produce listed yet.');
  }

  api('/public/overview', { auth: false }).then((data) => {
    renderHero(data); renderBuyers(data.buyers); renderRequirements(data.requirements); renderListings(data.listings);
  }).catch((e) => {
    ['buyersGrid', 'reqGrid', 'listingGrid'].forEach((id) => { $(id).innerHTML = empty(esc(e.message)); });
    $('heroCard').innerHTML = '';
  });
}());
