const express = require('express');
const config = require('../config');
const User = require('../models/User');
const KycSubmission = require('../models/KycSubmission');
const FileAsset = require('../models/FileAsset');
const { authenticate, requireRole } = require('../middleware/auth');
const { uploadDoc } = require('../middleware/upload');
const { rateLimit } = require('../middleware/rateLimit');
const { hashPassword, verifyPassword, signToken } = require('../utils/security');
const { issueOtp, checkOtp, consumeOtp } = require('../utils/otp');
const { storeUpload } = require('../utils/files');
const { userView, kycView, latestKyc } = require('../utils/views');
const { HttpError, bad, str, num, oneOf, isEmail, strongPassword } = require('../utils/validate');

const router = express.Router();

const FARMER_DOCS = ['Land Record / Khatauni', 'Kisan Credit Card (KCC) Passbook', 'FPO Membership Certificate'];
const BUYER_DOCS = ['GST Registration Certificate', 'FSSAI / APMC Trading License', 'Certificate of Incorporation / IEC'];
const BUSINESS_TYPES = ['Food Processor', 'Retail Chain', 'Exporter', 'Wholesaler'];
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyFn: (req) => `${req.ip}|${String((req.body && req.body.email) || '').toLowerCase()}`,
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
});
const otpLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many code requests. Try again later.' });

const cleanEmail = (v) => String(v || '').trim().toLowerCase();

function parseCrops(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const c = String(item || '').trim().slice(0, 60);
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push(c); }
  }
  return out.slice(0, 20);
}

function parseObject(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : {}; } catch (_e) { return {}; }
}

function readAddress(body, existing = {}) {
  const a = parseObject(body.address);
  const pick = (key) => (a[key] !== undefined ? a[key] : body[key] !== undefined ? body[key] : existing[key]);
  const addr = {
    addressLine1: str(pick('addressLine1'), { label: 'Address line', max: 200 }),
    state: str(pick('state'), { label: 'State', max: 60 }),
    pincode: str(pick('pincode'), { label: 'Pincode', max: 6 }),
    country: str(pick('country'), { label: 'Country', max: 60 }) || 'India',
  };
  if (addr.pincode && !/^\d{6}$/.test(addr.pincode)) throw bad('Pincode must be a valid 6-digit number.');
  return addr;
}

const sessionPayload = async (user) => ({
  token: signToken({ sub: String(user._id), role: user.role }),
  user: userView(user, await latestKyc(user._id)),
});

// ---------- OTP ----------
router.post('/send-code', otpLimiter, async (req, res) => {
  const email = cleanEmail(req.body.email);
  if (!isEmail(email)) throw bad('Please enter a valid email address.');
  if (await User.findOne({ email })) throw new HttpError(409, 'An account with this email already exists.');
  const { devCode } = await issueOtp(email, 'register');
  res.json({ ok: true, message: 'Verification code sent to your email.', devCode });
});

router.post('/forgot-password', otpLimiter, async (req, res) => {
  const email = cleanEmail(req.body.email);
  if (!isEmail(email)) throw bad('Please enter a valid email address.');
  let devCode;
  if (await User.findOne({ email })) ({ devCode } = await issueOtp(email, 'reset'));
  // Same answer whether or not the account exists (prevents e-mail enumeration)
  res.json({ ok: true, message: 'If an account exists for this email, a reset code has been sent.', devCode });
});

// Logged-in user asks for a code to change their password from Profile
router.post('/password-code', authenticate, otpLimiter, async (req, res) => {
  const { devCode } = await issueOtp(req.user.email, 'reset');
  res.json({ ok: true, message: 'Verification code sent to your registered email.', devCode });
});

router.post('/reset-password', otpLimiter, async (req, res) => {
  const email = cleanEmail(req.body.email);
  if (!isEmail(email)) throw bad('Please enter a valid email address.');
  if (!strongPassword(req.body.newPassword)) throw bad('Password must be at least 8 characters and include both letters and numbers.');
  await checkOtp(email, 'reset', req.body.code);
  const user = await User.findOne({ email });
  if (!user) throw bad('Account not found.');
  user.passwordHash = await hashPassword(req.body.newPassword);
  await user.save();
  await consumeOtp(email, 'reset');
  res.json({ ok: true, message: 'Password updated. You can now log in.' });
});

// ---------- Register ----------
router.post('/register', uploadDoc, async (req, res) => {
  const b = req.body;
  const email = cleanEmail(b.email);
  const role = oneOf(b.role, ['farmer', 'buyer'], 'Role');
  const name = str(b.name, { label: 'Full name', required: true, max: 100 });
  if (!isEmail(email)) throw bad('Please enter a valid email address.');
  if (!strongPassword(b.password)) throw bad('Password must be at least 8 characters and include both letters and numbers.');
  if (!req.file) throw bad('Please upload a PDF document for admin review.');

  const docType = oneOf(b.docType, role === 'farmer' ? FARMER_DOCS : BUYER_DOCS, 'Document type');
  const docNumber = str(b.docNumber, { label: 'Document number', required: true, max: 60 });
  const address = readAddress(b);
  if (!address.state) throw bad('State is required.');
  if (!address.pincode) throw bad('Pincode is required.');

  const profile = {};
  if (role === 'farmer') {
    profile.village = str(b.village, { label: 'Village', required: true, max: 80 });
    profile.district = str(b.district, { label: 'District', required: true, max: 80 });
    profile.landSizeAcres = num(b.landSizeAcres, { label: 'Land size', gt: 0, max: 100000 });
    profile.primaryCrops = parseCrops(b.primaryCrops);
    if (!profile.primaryCrops.length) throw bad('Please enter at least one valid crop name.');
  } else {
    profile.companyName = str(b.companyName, { label: 'Company name', required: true, max: 120 });
    profile.businessType = oneOf(b.businessType || 'Food Processor', BUSINESS_TYPES, 'Business type');
    profile.gstin = str(b.gstin, { label: 'GSTIN', required: true, max: 15 }).toUpperCase();
    if (!GSTIN_RE.test(profile.gstin)) throw bad('Please enter a valid 15-character GSTIN (e.g. 23AABCM1234F1Z5).');
    profile.city = str(b.city, { label: 'City', required: true, max: 80 });
    profile.description = str(b.description, { label: 'Description', max: 300 });
  }

  if (await User.findOne({ email })) throw new HttpError(409, 'An account with this email already exists.');
  await checkOtp(email, 'register', b.verificationCode);

  const user = await User.create({
    name, email, role, address, ...profile,
    passwordHash: await hashPassword(b.password),
    verificationStatus: 'PENDING_DOC_REVIEW',
  });

  try {
    const file = await storeUpload(req.file, { kind: 'kyc', owner: user._id, allowed: ['application/pdf'] });
    await KycSubmission.create({
      user: user._id, docType, docNumber, file: file._id, fileName: req.file.originalname.slice(0, 120),
    });
  } catch (err) {
    await User.deleteOne({ _id: user._id }); // do not leave an account without its document
    throw err;
  }

  await consumeOtp(email, 'register');
  res.status(201).json({ ok: true, ...(await sessionPayload(user)) });
});

// ---------- Login / session ----------
router.post('/login', loginLimiter, async (req, res) => {
  const email = cleanEmail(req.body.email);
  const role = String(req.body.role || '');
  const password = String(req.body.password || '');
  if (!isEmail(email) || !password) throw bad('Please enter a valid email and password.');

  const user = await User.findOne({ email, role }).select('+passwordHash');
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new HttpError(401, `Invalid ${role || 'account'} email or password.`);
  }
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ ok: true, ...(await sessionPayload(user)) });
});

router.get('/me', authenticate, async (req, res) => {
  res.json({ ok: true, user: userView(req.user, await latestKyc(req.user._id)) });
});

router.patch('/me', authenticate, async (req, res) => {
  const user = await User.findById(req.user._id).select('+passwordHash');
  const b = req.body || {};

  if (b.email !== undefined && cleanEmail(b.email) !== user.email) throw bad('Email address cannot be changed.');
  if (b.name !== undefined) user.name = str(b.name, { label: 'Name', required: true, max: 100 });

  if (user.role === 'farmer') {
    if (b.village !== undefined) user.village = str(b.village, { label: 'Village', max: 80 });
    if (b.district !== undefined) user.district = str(b.district, { label: 'District', max: 80 });
    if (b.landSizeAcres !== undefined) user.landSizeAcres = num(b.landSizeAcres, { label: 'Land size', min: 0, max: 100000 });
    if (b.primaryCrops !== undefined) {
      const crops = parseCrops(b.primaryCrops);
      if (!crops.length) throw bad('Please provide at least one crop.');
      user.primaryCrops = crops;
    }
  } else if (user.role === 'buyer') {
    if (b.companyName !== undefined) user.companyName = str(b.companyName, { label: 'Company name', required: true, max: 120 });
    if (b.businessType !== undefined) user.businessType = oneOf(b.businessType, BUSINESS_TYPES, 'Business type');
    if (b.city !== undefined) user.city = str(b.city, { label: 'City', max: 80 });
    if (b.description !== undefined) user.description = str(b.description, { label: 'Description', max: 300 });
  }

  if (['address', 'addressLine1', 'state', 'pincode', 'country'].some((k) => b[k] !== undefined)) {
    const existing = user.address ? user.address.toObject() : {};
    user.address = readAddress(b, existing);
  }

  if (b.newPassword) {
    if (!strongPassword(b.newPassword)) throw bad('New password must be at least 8 characters and include both letters and numbers.');
    await checkOtp(user.email, 'reset', b.resetCode);
    user.passwordHash = await hashPassword(b.newPassword);
    await consumeOtp(user.email, 'reset');
  }

  await user.save();
  res.json({ ok: true, user: userView(user, await latestKyc(user._id)) });
});

// ---------- KYC ----------
router.get('/kyc', authenticate, async (req, res) => {
  const list = await KycSubmission.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ ok: true, submissions: list.map(kycView) });
});

router.post('/kyc', authenticate, requireRole('farmer', 'buyer'), uploadDoc, async (req, res) => {
  if (!req.file) throw bad('Please upload a PDF document for admin review.');
  const docs = req.user.role === 'farmer' ? FARMER_DOCS : BUYER_DOCS;
  const docType = oneOf(req.body.docType, docs, 'Document type');
  const docNumber = str(req.body.docNumber, { label: 'Document number', required: true, max: 60 });

  const file = await storeUpload(req.file, { kind: 'kyc', owner: req.user._id, allowed: ['application/pdf'] });
  const submission = await KycSubmission.create({
    user: req.user._id, docType, docNumber, file: file._id, fileName: req.file.originalname.slice(0, 120),
  });
  await User.updateOne({ _id: req.user._id }, { $set: { verificationStatus: 'PENDING_DOC_REVIEW', verificationNote: '' } });
  const fresh = await User.findById(req.user._id);
  res.status(201).json({ ok: true, user: userView(fresh, submission), submission: kycView(submission) });
});

router.get('/doc-types', (_req, res) => {
  res.json({ ok: true, farmer: FARMER_DOCS, buyer: BUYER_DOCS, businessTypes: BUSINESS_TYPES, enforceApproval: config.enforceApproval });
});

module.exports = router;
