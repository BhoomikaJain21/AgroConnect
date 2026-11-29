(function () {
  'use strict';
  const { api, esc, num, money, fmtDate, $, badge, toast, flash, busy, onAction, openFile, dialog, confirmDialog, Session } = AC;
  const filters = { role: '', status: '' };
  let accounts = [];

  $('logoutBtn').addEventListener('click', AC.logout);

  function statusBadge(s) { return badge(s, s.replace(/_/g, ' ')); }

  function accountCard(a) {
    const isBuyer = a.role === 'buyer';
    const title = isBuyer ? a.companyName || a.name : a.name;
    const k = a.kyc;
    const loc = isBuyer ? [a.city, a.address && a.address.state].filter(Boolean).join(', ') : [a.village, a.district, a.address && a.address.state].filter(Boolean).join(', ');
    const tone = a.verificationStatus === 'APPROVED' ? '' : a.verificationStatus === 'REJECTED' ? 'red' : 'amber';
    return `
      <div class="row-card ${tone}">
        <div class="main">
          <div><span class="badge b-blue">${esc(a.role.toUpperCase())}</span>${statusBadge(a.verificationStatus)}</div>
          <h3>${esc(title)}</h3>
          <div class="small muted">${isBuyer ? `${esc(a.name)} • ` : ''}${esc(a.email)}${a.ratingCount ? ` • ★ ${a.ratingAvg} (${a.ratingCount})` : ''}</div>
          <div class="small muted mt4">${esc(loc) || 'No location'} • joined ${fmtDate(a.createdAt)}${isBuyer ? ` • GSTIN <code>${esc(a.gstin)}</code> • ${esc(a.businessType)}` : ` • ${num(a.landSizeAcres)} acres • ${esc((a.primaryCrops || []).join(', '))}`}</div>
          <div class="doc-meta">${k ? `<strong>${esc(k.docType)}</strong> • No. <code>${esc(k.docNumber)}</code><br>${esc(k.fileName)} • uploaded ${fmtDate(k.submittedAt)}${k.reviewNote ? `<br>Last decision note: ${esc(k.reviewNote)}` : ''}` : 'No document uploaded.'}</div>
        </div>
        <div class="row-actions" style="flex-direction:column; align-items:stretch; min-width:150px;">
          ${k ? `<button class="btn btn-outline btn-sm" data-action="pdf" data-file="${esc(k.fileId)}">📄 View PDF</button>` : ''}
          ${a.verificationStatus !== 'APPROVED' ? `<button class="btn btn-primary btn-sm" data-action="approve" data-id="${esc(a.id)}">Approve</button>` : ''}
          ${a.verificationStatus !== 'REJECTED' ? `<button class="btn-reject" data-action="reject" data-id="${esc(a.id)}">Reject…</button>` : ''}
        </div>
      </div>`;
  }

  async function loadAccounts() {
    const list = $('accountList');
    list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    try {
      const q = $('searchBox').value.trim();
      ({ accounts } = await api('/admin/accounts', { query: { role: filters.role, status: filters.status, q } }));
      list.innerHTML = accounts.length ? accounts.map(accountCard).join('') : '<div class="empty"><strong>No accounts match</strong>Try changing the filters.</div>';
    } catch (e) { list.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  async function loadStats() {
    try {
      const { stats: s } = await api('/admin/stats');
      $('bPending').textContent = s.pending; $('bApproved').textContent = s.approved; $('bRejected').textContent = s.rejected;
      $('navPending').textContent = s.pending;
      $('navPending').classList.toggle('hot', s.pending > 0);
      $('bannerSub').textContent = `${s.farmers} farmers • ${s.buyers} buyers registered`;
      const k = (label, v) => `<div class="metric-card"><span>${label}</span><strong>${v}</strong></div>`;
      $('kpis').innerHTML = [
        k('Farmers', s.farmers), k('Buyers', s.buyers), k('Pending reviews', s.pending), k('Approved', s.approved),
        k('Active listings', s.activeListings), k('Open demands', s.openRequirements), k('Orders', s.orders), k('Delivered', s.deliveredOrders),
        k('Trade value', money(s.tradeValue)), k('Reviews', s.reviews),
      ].join('');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function decide(id, status, note) {
    try {
      await api(`/admin/accounts/${id}/verify`, { method: 'PATCH', json: { status, note } });
      toast(status === 'APPROVED' ? 'Account approved.' : 'Account rejected.');
      await Promise.all([loadAccounts(), loadStats()]);
    } catch (e) { toast(e.message, 'error'); }
  }

  onAction($('accountList'), {
    pdf: (d) => openFile(d.file),
    approve: async (d) => { if (await confirmDialog({ title: 'Approve this account?', message: 'The user will be able to trade immediately.', confirmText: 'Approve' })) decide(d.id, 'APPROVED'); },
    reject: async (d) => {
      const r = await dialog({ title: 'Reject account', message: 'Tell the user what to fix. They will see this reason and can upload a new document.', input: true, label: 'Reason', required: true, confirmText: 'Reject', danger: true, placeholder: 'e.g. Document is blurry / GSTIN does not match' });
      if (r) decide(d.id, 'REJECTED', r.value);
    },
  });

  document.querySelectorAll('.filter-btn').forEach((b) => b.addEventListener('click', () => {
    filters[b.dataset.f] = b.dataset.v;
    document.querySelectorAll(`.filter-btn[data-f="${b.dataset.f}"]`).forEach((x) => x.classList.toggle('active', x === b));
    loadAccounts();
  }));
  $('searchBox').addEventListener('input', AC.debounce(loadAccounts, 300));

  function fillProfile(u) { $('profName').value = u.name; $('profEmail').value = u.email; $('profNewPwd').value = ''; $('profOtp').value = ''; }
  AC.wirePasswordOtp('profAlert');
  $('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    let pw;
    try { pw = AC.readPasswordChange(); } catch (err) { return flash('profAlert', err.message, 'error'); }
    await busy($('profSaveBtn'), async () => {
      try {
        const { user } = await api('/auth/me', { method: 'PATCH', json: { name: $('profName').value.trim(), ...pw } });
        Session.setUser(user); fillProfile(user);
        flash('profAlert', 'Profile updated.', 'success', 4000);
      } catch (err) { flash('profAlert', err.message, 'error'); }
    }, 'Saving…');
  });

  (async function init() {
    const user = await AC.boot('admin');
    if (!user) return;
    fillProfile(user);
    AC.initTabs((tab) => { if (tab === 'approvals') loadAccounts(); if (tab === 'overview') loadStats(); });
    loadStats();
  }());
}());
