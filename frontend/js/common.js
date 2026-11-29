/* AgroConnect shared frontend library: API client, session, helpers, dialogs, shared portal widgets */
(function (global) {
  'use strict';

  const SESSION_KEY = 'agroconnect_session_v2';

  // Same-origin when served by the backend. If the HTML is opened through another dev server
  // (e.g. VS Code Live Server on :5500) the API is assumed to be at http://localhost:5000.
  const API_ORIGIN = (() => {
    const { hostname, port } = global.location;
    const local = hostname === 'localhost' || hostname === '127.0.0.1';
    return local && port && port !== '5000' ? 'http://localhost:5000' : '';
  })();

  /* ---------------- Session ---------------- */
  const Session = {
    get() {
      try {
        const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        return s && s.token && s.user ? s : null;
      } catch (_e) { return null; }
    },
    save(token, user) { localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user })); },
    setUser(user) { const s = Session.get(); if (s) Session.save(s.token, user); },
    clear() { localStorage.removeItem(SESSION_KEY); },
  };

  const HOME = { farmer: 'farmer-dashboard.html', buyer: 'buyer-dashboard.html', admin: 'admin.html' };

  /* ---------------- API ---------------- */
  class ApiError extends Error {
    constructor(message, status, data) { super(message); this.status = status; this.data = data; }
  }

  async function api(path, { method = 'GET', json, form, query, auth = true } = {}) {
    const headers = {};
    const session = Session.get();
    if (auth && session) headers.Authorization = `Bearer ${session.token}`;
    let body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    else if (form) body = form;

    let url = `${API_ORIGIN}/api${path}`;
    if (query) {
      const qs = new URLSearchParams();
      Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') qs.append(k, v); });
      const s = qs.toString();
      if (s) url += `?${s}`;
    }

    let res;
    try { res = await fetch(url, { method, headers, body }); }
    catch (_e) { throw new ApiError('Cannot reach the server. Please check that the backend is running.', 0); }

    let data = null;
    try { data = await res.json(); } catch (_e) { /* non-JSON */ }
    if (!res.ok) {
      if (res.status === 401 && auth && session) {
        const role = session.user && session.user.role;
        Session.clear();
        global.location.href = `auth.html?role=${role || 'farmer'}&mode=login&expired=1`;
      }
      throw new ApiError((data && data.message) || `Request failed (${res.status}).`, res.status, data);
    }
    return data;
  }

  /* ---------------- Formatting ---------------- */
  const esc = (v) => String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (n, max = 2) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: max });
  const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const dateInput = (d) => (d ? String(new Date(d).toISOString()).slice(0, 10) : '');
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const plusDaysISO = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const UNIT_KG = { Kg: 1, Quintals: 100, Tonnes: 1000 };
  const toKg = (q, u) => Number(q || 0) * (UNIT_KG[u] || 1);
  const fromKg = (kg, u) => Number((Number(kg || 0) / (UNIT_KG[u] || 1)).toFixed(2));
  const strongPassword = (p) => String(p || '').length >= 8 && /[A-Za-z]/.test(p) && /[0-9]/.test(p);
  const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const STATUS_CLASS = {
    PLACED: 'b-amber', CONFIRMED: 'b-blue', DELIVERED: 'b-green', CANCELLED: 'b-red',
    PENDING: 'b-amber', ACCEPTED: 'b-green', REJECTED: 'b-red', SUBMITTED: 'b-amber', WITHDRAWN: '',
    OPEN: 'b-green', CLOSED: '', ACTIVE: 'b-green', COMPLETED: 'b-blue',
    APPROVED: 'b-green', PENDING_DOC_REVIEW: 'b-amber',
  };
  const badge = (status, label) => `<span class="badge ${STATUS_CLASS[status] || ''}">${esc(label || status)}</span>`;

  const stars = (avg, count) => (count
    ? `<span class="stars">★ ${Number(avg).toFixed(1)}</span> <span class="muted xs">(${count})</span>`
    : '<span class="stars none xs">No ratings yet</span>');

  const cropImg = (name) => {
    const t = esc(String(name || 'Produce').slice(0, 22));
    return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="380" height="150"><rect width="100%" height="100%" fill="#ecfdf5"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#166534" font-family="sans-serif" font-size="16" font-weight="bold">${t}</text></svg>`)}`;
  };
  const coverOf = (p) => (p.images && p.images[0] ? API_ORIGIN + p.images[0].url : cropImg(p.cropName));
  const imgUrl = (i) => API_ORIGIN + i.url;

  // Broken or missing photo -> neutral placeholder (inline handlers are blocked by CSP, so listen globally)
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && !t.dataset.fallback) { t.dataset.fallback = '1'; t.src = cropImg(t.alt); }
  }, true);

  /* ---------------- UI helpers ---------------- */
  function toast(msg, type = 'success', ms = 3200) {
    let host = document.getElementById('toastHost');
    if (!host) { host = document.createElement('div'); host.id = 'toastHost'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite'); document.body.appendChild(host); }
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? '' : type}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  const alertTimers = {};
  function flash(id, msg, type = 'success', ms = 0) {
    const box = document.getElementById(id);
    if (!box) return toast(msg, type);
    box.textContent = msg;
    box.className = `alert-msg alert-${type}`;
    box.style.display = 'block';
    clearTimeout(alertTimers[id]);
    if (ms) alertTimers[id] = setTimeout(() => { box.style.display = 'none'; }, ms);
  }
  const hideFlash = (id) => { const b = document.getElementById(id); if (b) b.style.display = 'none'; };

  // Runs an async action while disabling the button (prevents double submits)
  async function busy(btn, fn, workingText) {
    if (!btn) return fn();
    const prev = btn.innerHTML;
    btn.disabled = true;
    if (workingText) btn.innerHTML = `<span class="spin"></span> ${esc(workingText)}`;
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = prev; }
  }

  function onAction(root, handlers) {
    root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el || !root.contains(el)) return;
      const fn = handlers[el.dataset.action];
      if (fn) { e.preventDefault(); fn(el.dataset, el, e); }
    });
  }

  const $ = (id) => document.getElementById(id);
  const val = (id) => { const e = $(id); return e ? e.value.trim() : ''; };

  /* ---------------- Modals ---------------- */
  function openModal(id) { const m = $(id); if (m) { m.classList.add('open'); const f = m.querySelector('input:not([type=hidden]):not(:disabled),select,textarea'); if (f) setTimeout(() => f.focus(), 30); } }
  function closeModal(id) { const m = $(id); if (m) m.classList.remove('open'); }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
  });
  document.addEventListener('mousedown', (e) => {
    if (e.target.classList && e.target.classList.contains('modal-backdrop')) e.target.classList.remove('open');
  });

  function dialog({ title, message = '', input = false, label = '', placeholder = '', required = false, confirmText = 'Confirm', danger = false, rating = false }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-backdrop open';
      back.style.zIndex = 700;
      back.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true">
          <h3>${esc(title)}</h3>
          ${message ? `<p class="small muted" style="margin-bottom:12px;">${esc(message)}</p>` : ''}
          <div class="alert-msg alert-error" data-err></div>
          ${rating ? `<div class="form-group"><label>Rating *</label><select data-rating>
            <option value="5">5 ★ — Excellent</option><option value="4">4 ★ — Good</option><option value="3">3 ★ — Average</option>
            <option value="2">2 ★ — Below expectations</option><option value="1">1 ★ — Poor</option></select></div>` : ''}
          ${input ? `<div class="form-group"><label>${esc(label)}${required ? ' *' : ''}</label><textarea rows="3" maxlength="${rating ? 600 : 300}" placeholder="${esc(placeholder)}" data-text></textarea></div>` : ''}
          <div class="modal-actions">
            <button type="button" class="btn ${danger ? 'btn-reject' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>
            <button type="button" class="btn btn-outline" data-cancel>Cancel</button>
          </div>
        </div>`;
      document.body.appendChild(back);
      const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      back.addEventListener('mousedown', (e) => { if (e.target === back) done(null); });
      back.querySelector('[data-cancel]').onclick = () => done(null);
      const text = back.querySelector('[data-text]');
      if (text) text.focus(); else back.querySelector('[data-ok]').focus();
      back.querySelector('[data-ok]').onclick = () => {
        const value = text ? text.value.trim() : '';
        if (required && value.length < 3) {
          const err = back.querySelector('[data-err]');
          err.textContent = 'Please enter at least 3 characters.'; err.style.display = 'block';
          return;
        }
        done({ value, rating: rating ? Number(back.querySelector('[data-rating]').value) : undefined });
      };
    });
  }
  const confirmDialog = (opts) => dialog({ confirmText: 'Yes, continue', ...opts });

  /* ---------------- Protected files (KYC PDFs) ---------------- */
  async function openFile(fileId) {
    const w = window.open('', '_blank'); // opened synchronously so popup blockers allow it
    try {
      const { url } = await api(`/files/${fileId}/link`, { method: 'POST' });
      if (w) w.location.href = API_ORIGIN + url; else global.location.href = API_ORIGIN + url;
    } catch (e) { if (w) w.close(); toast(e.message, 'error'); }
  }

  /* ---------------- Portal bootstrap & shared widgets ---------------- */
  async function boot(role) {
    const s = Session.get();
    if (!s) { global.location.replace(`auth.html?role=${role}&mode=login`); return null; }
    if (s.user.role !== role) { global.location.replace(HOME[s.user.role] || 'index.html'); return null; }
    try {
      const { user } = await api('/auth/me');
      Session.setUser(user);
      try { global.AC.enforceApproval = (await docTypes()).enforceApproval !== false; } catch (_e) { /* default stays true */ }
      return user;
    } catch (e) { if (e.status !== 401) toast(e.message, 'error'); return e.status === 401 ? null : s.user; }
  }

  function logout() { Session.clear(); global.location.href = 'index.html'; }

  // Left-nav tabs with #hash support. Returns switchTab(name).
  function initTabs(onChange) {
    const names = [...document.querySelectorAll('.nav-tab-btn')].map((b) => b.dataset.tab);
    function show(name, push = true) {
      if (!names.includes(name)) name = names[0];
      document.querySelectorAll('.nav-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
      if (push) history.replaceState(null, '', `#${name}`);
      if (onChange) onChange(name);
    }
    document.querySelectorAll('.nav-tab-btn').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
    global.addEventListener('hashchange', () => show(global.location.hash.slice(1), false));
    show(global.location.hash.slice(1) || names[0], false);
    return show;
  }

  function renderStatus(user) {
    const status = user.verificationStatus || 'PENDING_DOC_REVIEW';
    const pill = $('statusPill');
    if (pill) {
      pill.textContent = status.replace(/_/g, ' ');
      pill.className = `status-pill ${status === 'APPROVED' ? 'status-approved' : status === 'REJECTED' ? 'status-rejected' : 'status-pending'}`;
    }
    const n = $('verifyNotice');
    if (n) {
      if (status === 'APPROVED') n.style.display = 'none';
      else {
        n.style.display = 'block';
        n.classList.toggle('danger', status === 'REJECTED');
        n.textContent = status === 'REJECTED'
          ? `Your verification document was rejected${user.verificationNote ? `: "${user.verificationNote}"` : '.'} Open Profile → Verification Document and upload a corrected PDF.`
          : n.dataset.pending || 'Your verification document is awaiting admin review. Trading actions unlock once you are approved.';
      }
    }
  }

  let docTypesCache = null;
  async function docTypes() {
    if (!docTypesCache) docTypesCache = await api('/auth/doc-types', { auth: false });
    return docTypesCache;
  }

  // Renders the whole "Verification Document" panel (status, history, upload form) into `mount`.
  async function mountKyc(mount, user, onUpdated) {
    const types = (await docTypes())[user.role] || [];
    let history = [];
    try { history = (await api('/auth/kyc')).submissions; } catch (_e) { /* ignore */ }
    const k = history[0] || user.kyc;
    const label = (user.verificationStatus || '').replace(/_/g, ' ');
    mount.innerHTML = `
      <div class="kyc-box">
        <div class="flex between flex-wrap">
          <div><strong>Status:</strong> ${badge(user.verificationStatus, label)}</div>
          ${k ? `<button type="button" class="btn btn-outline btn-sm" data-kyc="view" data-file="${esc(k.fileId)}" style="width:auto;">📄 View current PDF</button>` : ''}
        </div>
        ${k ? `<p class="small muted mt8">${esc(k.docType)} • No. <code>${esc(k.docNumber)}</code> • ${esc(k.fileName)} • submitted ${fmtDate(k.submittedAt)}</p>` : '<p class="small muted mt8">No document uploaded yet.</p>'}
        ${user.verificationStatus === 'REJECTED' && user.verificationNote ? `<div class="alert-msg alert-error" style="display:block;margin:10px 0 0;">Admin note: ${esc(user.verificationNote)}</div>` : ''}
        ${history.length > 1 ? `<div class="kyc-hist"><strong>Earlier submissions</strong>${history.slice(1).map((h) => `<div>${esc(h.docType)} • ${esc(h.fileName)} • ${fmtDate(h.submittedAt)} • ${esc(h.status.replace(/_/g, ' '))}${h.reviewNote ? ` — ${esc(h.reviewNote)}` : ''}</div>`).join('')}</div>` : ''}
      </div>
      <div id="kycAlert" class="alert-msg"></div>
      <form id="kycForm">
        <div class="grid-2">
          <div class="form-group"><label for="kycType">Document type *</label>
            <select id="kycType">${types.map((t) => `<option ${k && k.docType === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
          <div class="form-group"><label for="kycNumber">Document / registration no. *</label>
            <input id="kycNumber" type="text" maxlength="60" value="${esc(k ? k.docNumber : '')}" required /></div>
        </div>
        <div class="form-group"><label for="kycFile">Upload new PDF (max 5 MB) *</label>
          <input id="kycFile" type="file" accept="application/pdf,.pdf" required />
          <div class="hint">Uploading a new document sends your account back to "pending review".</div></div>
        <button type="submit" class="btn btn-primary btn-sm" id="kycBtn">Submit document</button>
      </form>`;

    mount.querySelector('[data-kyc=view]')?.addEventListener('click', (e) => openFile(e.currentTarget.dataset.file));
    mount.querySelector('#kycForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = $('kycFile').files[0];
      if (!file) return flash('kycAlert', 'Please choose a PDF file.', 'error');
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return flash('kycAlert', 'Only PDF files are allowed.', 'error');
      if (file.size > 5 * 1024 * 1024) return flash('kycAlert', 'File is too large (max 5 MB).', 'error');
      const fd = new FormData();
      fd.append('docType', $('kycType').value);
      fd.append('docNumber', $('kycNumber').value.trim());
      fd.append('docFile', file);
      await busy($('kycBtn'), async () => {
        try {
          const { user: fresh } = await api('/auth/kyc', { method: 'POST', form: fd });
          Session.setUser(fresh);
          toast('Document submitted. Waiting for admin review.');
          if (onUpdated) onUpdated(fresh);
          mountKyc(mount, fresh, onUpdated);
        } catch (err) { flash('kycAlert', err.message, 'error'); }
      }, 'Uploading…');
    });
  }

  // Wires the "Send code" button + new password fields found in every profile form
  function wirePasswordOtp(alertId) {
    const btn = $('profSendOtpBtn');
    if (!btn) return;
    btn.addEventListener('click', () => busy(btn, async () => {
      try {
        const r = await api('/auth/password-code', { method: 'POST' });
        flash(alertId, r.devCode ? `Code sent. (Dev mode – e-mail not configured, your code is ${r.devCode})` : 'A 6-digit code was sent to your registered e-mail.', 'success', 8000);
      } catch (e) { flash(alertId, e.message, 'error'); }
    }, 'Sending…'));
  }

  // Returns {} or {newPassword, resetCode}; throws Error with a message when invalid
  function readPasswordChange() {
    const newPassword = $('profNewPwd').value;
    const resetCode = $('profOtp').value.trim();
    if (!newPassword && !resetCode) return {};
    if (!newPassword) throw new Error('Enter a new password before submitting a code.');
    if (!strongPassword(newPassword)) throw new Error('New password must be at least 8 characters and include letters and numbers.');
    if (!/^\d{6}$/.test(resetCode)) throw new Error('Click "Send Code" and enter the 6-digit code to change your password.');
    return { newPassword, resetCode };
  }

  const addressPayload = () => ({
    addressLine1: val('profAddressLine1'), state: val('profState'), pincode: val('profPincode'), country: val('profCountry') || 'India',
  });
  function fillAddress(user) {
    const a = user.address || {};
    $('profAddressLine1').value = a.addressLine1 || '';
    $('profState').value = a.state || '';
    $('profPincode').value = a.pincode || '';
    $('profCountry').value = a.country || 'India';
  }

  global.AC = {
    Session, api, ApiError, esc, num, money, fmtDate, fmtDateTime, dateInput, todayISO, plusDaysISO, UNIT_KG, toKg, fromKg,
    strongPassword, isEmail, debounce, badge, stars, cropImg, coverOf, imgUrl, toast, flash, hideFlash, busy, onAction, $, val,
    openModal, closeModal, dialog, confirmDialog, openFile, boot, logout, initTabs, renderStatus, mountKyc, wirePasswordOtp,
    readPasswordChange, addressPayload, fillAddress, HOME, API_ORIGIN, enforceApproval: true,
    canTrade: (u) => !global.AC.enforceApproval || (u && u.verificationStatus === 'APPROVED'),
  };
}(window));
