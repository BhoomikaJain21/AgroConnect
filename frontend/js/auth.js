(function () {
  'use strict';
  const { api, Session, HOME, $, val, esc, flash, hideFlash, busy, isEmail, strongPassword } = AC;

  const params = new URLSearchParams(location.search);
  let role = ['farmer', 'buyer', 'admin'].includes(params.get('role')) ? params.get('role') : 'farmer';
  let mode = role === 'admin' ? 'login' : params.get('mode') === 'register' ? 'register' : 'login';

  const existing = Session.get();
  if (existing && !params.get('expired') && !params.get('switch')) location.replace(HOME[existing.user.role] || 'index.html');

  const PERKS = {
    farmer: ['🌾|Compare direct buyer offers against mandi benchmarks before committing yield.', '📄|Upload your land or trade proof (PDF) for quick admin verification.', '⭐|Build a public rating from every completed order.'],
    buyer: ['🏢|Publish bulk demands and receive offers from verified farmers.', '🛒|Order, negotiate or request bulk quotes straight from farm listings.', '⭐|Rate farmers after delivery to keep quality high.'],
    admin: ['🔒|Review KYC documents and approve or reject accounts.', '📊|Monitor platform activity at a glance.'],
  };
  const DOC_TYPES = { farmer: [], buyer: [] };
  let resendTimer = null;
  let codeSent = false;

  function setCompact() { $('authShell').classList.toggle('is-compact', mode === 'login'); }

  function render() {
    const isReg = mode === 'register';
    document.querySelectorAll('.role-tab').forEach((b) => b.classList.toggle('active', b.dataset.role === role));
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    $('publicRoleTabs').style.display = role === 'admin' ? 'none' : 'flex';
    $('modeSwitch').style.display = role === 'admin' ? 'none' : 'flex';
    const label = role === 'admin' ? 'Admin' : role === 'farmer' ? 'Farmer' : 'Buyer';
    $('authTitle').textContent = role === 'admin' ? 'Platform Admin Login' : `${label} ${isReg ? 'Registration' : 'Login'}`;
    $('authSubtitle').textContent = isReg ? 'Create your verified account' : role === 'admin' ? 'Restricted area for administrators' : 'Access your portal';
    $('submitBtn').textContent = isReg ? 'Create account' : 'Login';
    $('nameGroup').style.display = isReg ? 'block' : 'none';
    $('buyerFields').style.display = isReg && role === 'buyer' ? 'block' : 'none';
    $('farmerFields').style.display = isReg && role === 'farmer' ? 'block' : 'none';
    $('addressFields').style.display = isReg ? 'block' : 'none';
    $('docVerificationBox').style.display = isReg ? 'block' : 'none';
    $('sendCodeBtn').style.display = isReg ? 'inline-block' : 'none';
    $('codeGroup').style.display = isReg ? 'block' : 'none';
    $('forgotRow').style.display = isReg ? 'none' : 'flex';
    $('pwdHint').style.display = isReg ? 'block' : 'none';
    $('password').autocomplete = isReg ? 'new-password' : 'current-password';
    $('asidePerks').innerHTML = (PERKS[role] || []).map((p) => { const [i, t] = p.split('|'); return `<li class="auth-perk-item"><span class="auth-perk-icon">${i}</span><span>${esc(t)}</span></li>`; }).join('');
    const types = DOC_TYPES[role] || [];
    $('docType').innerHTML = types.map((t) => `<option>${esc(t)}</option>`).join('');
    const hint = $('demoHint');
    if (['localhost', '127.0.0.1'].includes(location.hostname) && !isReg) {
      hint.style.display = 'block';
      hint.innerHTML = role === 'admin'
        ? 'Default admin (from your .env): <strong>admin@agroconnect.in</strong>'
        : `After <code>npm run seed</code> you can try <strong>${role === 'farmer' ? 'bhoomika.farmer' : 'rohan.malwa'}@agroconnect.in</strong> / <strong>pass123#</strong>`;
    } else hint.style.display = 'none';
    hideFlash('alertBox');
    setCompact();
  }

  document.querySelectorAll('.role-tab').forEach((b) => b.addEventListener('click', () => { role = b.dataset.role; render(); }));
  document.querySelectorAll('.mode-btn').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; render(); }));

  $('pwdToggle').addEventListener('click', () => {
    const p = $('password'); const show = p.type === 'password';
    p.type = show ? 'text' : 'password'; $('pwdToggle').textContent = show ? 'Hide' : 'Show';
  });
  $('password').addEventListener('input', () => {
    if (mode !== 'register') return;
    const v = $('password').value;
    let score = 0;
    if (v.length >= 8) score++; if (/[A-Za-z]/.test(v) && /[0-9]/.test(v)) score++; if (v.length >= 12 || /[^A-Za-z0-9]/.test(v)) score++;
    const m = $('pwdMeter'); m.style.display = v ? 'block' : 'none';
    m.firstElementChild.style.width = `${(score / 3) * 100}%`;
    m.firstElementChild.style.background = ['#dc2626', '#d97706', '#65a30d', '#16a34a'][score];
  });

  function startCooldown(btn, secs = 30) {
    clearInterval(resendTimer);
    let left = secs;
    btn.disabled = true;
    const tick = () => { btn.textContent = left > 0 ? `Resend in ${left}s` : 'Resend Code'; if (left-- <= 0) { clearInterval(resendTimer); btn.disabled = false; } };
    tick();
    resendTimer = setInterval(tick, 1000);
  }

  function showDev(id, code) {
    const el = $(id);
    el.style.display = code ? 'block' : 'none';
    el.textContent = code ? `Dev mode (e-mail not configured): your code is ${code}` : '';
  }

  $('sendCodeBtn').addEventListener('click', async () => {
    const email = val('email').toLowerCase();
    if (!isEmail(email)) return flash('alertBox', 'Enter a valid email address first.', 'error');
    await busy($('sendCodeBtn'), async () => {
      try {
        const r = await api('/auth/send-code', { method: 'POST', json: { email }, auth: false });
        codeSent = true;
        $('codeStatus').textContent = 'Code sent. It expires in 10 minutes.';
        showDev('devCode', r.devCode);
        flash('alertBox', r.message, 'success', 4000);
        startCooldown($('sendCodeBtn'));
      } catch (e) { flash('alertBox', e.message, 'error'); }
    }, 'Sending…');
  });

  function validateRegister() {
    const need = [['fullName', 'Full name'], ['email', 'Email'], ['password', 'Password'], ['state', 'State'], ['pincode', 'Pincode'], ['docNumber', 'Document number']];
    if (role === 'buyer') need.push(['companyName', 'Company name'], ['gstin', 'GSTIN'], ['buyerCity', 'City']);
    else need.push(['village', 'Village'], ['district', 'District'], ['landSize', 'Land size'], ['primaryCrops', 'Primary crops']);
    for (const [id, label] of need) if (!val(id)) throw new Error(`${label} is required.`);
    if (!isEmail(val('email'))) throw new Error('Enter a valid email address.');
    if (!strongPassword($('password').value)) throw new Error('Password must be at least 8 characters with letters and numbers.');
    if (!/^\d{6}$/.test(val('pincode'))) throw new Error('Pincode must be exactly 6 digits.');
    if (role === 'buyer' && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(val('gstin').toUpperCase())) throw new Error('Enter a valid 15-character GSTIN, e.g. 23AABCM1234F1Z5.');
    if (role === 'farmer' && !(Number(val('landSize')) > 0)) throw new Error('Land size must be greater than 0.');
    if (!/^\d{6}$/.test(val('verificationCode'))) throw new Error('Enter the 6-digit e-mail verification code (click "Send Code").');
    const file = $('docFile').files[0];
    if (!file) throw new Error('Please upload your verification document (PDF).');
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Only PDF files are allowed.');
    if (file.size > 5 * 1024 * 1024) throw new Error('The PDF is too large (maximum 5 MB).');
    return file;
  }

  async function doRegister() {
    const file = validateRegister();
    const fd = new FormData();
    const f = {
      role, name: val('fullName'), email: val('email').toLowerCase(), password: $('password').value, verificationCode: val('verificationCode'),
      docType: val('docType'), docNumber: val('docNumber'), addressLine1: val('addressLine1'), state: val('state'), pincode: val('pincode'),
    };
    if (role === 'buyer') Object.assign(f, { companyName: val('companyName'), businessType: val('businessType'), gstin: val('gstin').toUpperCase(), city: val('buyerCity'), description: val('buyerDescription') });
    else Object.assign(f, { village: val('village'), district: val('district'), landSizeAcres: val('landSize'), primaryCrops: val('primaryCrops') });
    Object.entries(f).forEach(([k, v]) => fd.append(k, v));
    fd.append('docFile', file);
    const r = await api('/auth/register', { method: 'POST', form: fd, auth: false });
    Session.save(r.token, r.user);
    flash('alertBox', 'Registration successful! Redirecting to your dashboard…', 'success');
    setTimeout(() => { location.href = HOME[role]; }, 700);
  }

  async function doLogin() {
    if (!isEmail(val('email')) || !$('password').value) throw new Error('Enter your email and password.');
    const r = await api('/auth/login', { method: 'POST', auth: false, json: { email: val('email').toLowerCase(), password: $('password').value, role } });
    Session.save(r.token, r.user);
    location.href = HOME[r.user.role];
  }

  $('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    hideFlash('alertBox');
    await busy($('submitBtn'), async () => {
      try { await (mode === 'register' ? doRegister() : doLogin()); }
      catch (err) { flash('alertBox', err.message, 'error'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    }, mode === 'register' ? 'Creating account…' : 'Signing in…');
  });

  /* ---- Forgot password ---- */
  const fm = $('forgotModal');
  $('forgotBtn').addEventListener('click', () => { $('forgotEmail').value = val('email'); fm.classList.add('open'); });
  $('forgotClose').addEventListener('click', () => fm.classList.remove('open'));
  fm.addEventListener('mousedown', (e) => { if (e.target === fm) fm.classList.remove('open'); });
  $('forgotSendBtn').addEventListener('click', async () => {
    const email = val('forgotEmail').toLowerCase();
    if (!isEmail(email)) return flash('forgotAlert', 'Enter a valid email address.', 'error');
    await busy($('forgotSendBtn'), async () => {
      try {
        const r = await api('/auth/forgot-password', { method: 'POST', json: { email }, auth: false });
        flash('forgotAlert', r.message, 'success');
        showDev('forgotDevCode', r.devCode);
        startCooldown($('forgotSendBtn'));
      } catch (e) { flash('forgotAlert', e.message, 'error'); }
    }, 'Sending…');
  });
  $('forgotSubmit').addEventListener('click', async () => {
    const email = val('forgotEmail').toLowerCase();
    if (!isEmail(email)) return flash('forgotAlert', 'Enter your registered email.', 'error');
    if (!/^\d{6}$/.test(val('forgotCode'))) return flash('forgotAlert', 'Enter the 6-digit code.', 'error');
    if (!strongPassword($('forgotPwd').value)) return flash('forgotAlert', 'Password must be at least 8 characters with letters and numbers.', 'error');
    await busy($('forgotSubmit'), async () => {
      try {
        await api('/auth/reset-password', { method: 'POST', auth: false, json: { email, code: val('forgotCode'), newPassword: $('forgotPwd').value } });
        fm.classList.remove('open');
        $('email').value = email; $('password').value = '';
        flash('alertBox', 'Password updated. Please log in with your new password.', 'success');
      } catch (e) { flash('forgotAlert', e.message, 'error'); }
    }, 'Updating…');
  });

  if (params.get('expired')) setTimeout(() => flash('alertBox', 'Your session expired. Please log in again.', 'warning'), 0);

  api('/auth/doc-types', { auth: false }).then((d) => { DOC_TYPES.farmer = d.farmer; DOC_TYPES.buyer = d.buyer; $('docType').innerHTML = (DOC_TYPES[role] || []).map((t) => `<option>${esc(t)}</option>`).join(''); }).catch(() => {});
  render();
}());
