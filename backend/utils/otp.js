const OtpCode = require('../models/OtpCode');
const config = require('./../config');
const { hashOtp, randomOtp } = require('./security');
const { HttpError } = require('./validate');
const { sendMail, smtpConfigured } = require('./mailer');

const TTL_MS = 10 * 60 * 1000;
const RESEND_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

const LABEL = { register: 'Registration', reset: 'Password Reset' };

async function issueOtp(email, purpose) {
  const existing = await OtpCode.findOne({ email, purpose });
  if (existing && Date.now() - new Date(existing.lastSentAt).getTime() < RESEND_MS) {
    const wait = Math.ceil((RESEND_MS - (Date.now() - new Date(existing.lastSentAt).getTime())) / 1000);
    throw new HttpError(429, `Please wait ${wait}s before requesting another code.`);
  }
  const code = randomOtp();
  await OtpCode.deleteMany({ email, purpose });
  await OtpCode.create({
    email,
    purpose,
    codeHash: hashOtp(email, purpose, code),
    expiresAt: new Date(Date.now() + TTL_MS),
  });
  const mail = await sendMail({
    to: email,
    subject: `AgroConnect ${LABEL[purpose]} Code`,
    text: `Your AgroConnect ${LABEL[purpose].toLowerCase()} code is ${code}. It expires in 10 minutes. If you did not request it, ignore this e-mail.`,
  });
  // Dev convenience only: when SMTP is not configured (and not in production) hand the code back
  const devCode = !mail.sent && !config.isProd && !smtpConfigured() ? code : undefined;
  return { devCode };
}

// Validates a code; throws HttpError on failure. Call consumeOtp() after the protected action succeeds.
async function checkOtp(email, purpose, code) {
  const rec = await OtpCode.findOne({ email, purpose });
  if (!rec) throw new HttpError(400, 'No active verification code. Please request a new code.');
  if (new Date(rec.expiresAt).getTime() < Date.now()) {
    await OtpCode.deleteMany({ email, purpose });
    throw new HttpError(400, 'Verification code has expired. Request a new code.');
  }
  if (rec.attempts >= MAX_ATTEMPTS) {
    await OtpCode.deleteMany({ email, purpose });
    throw new HttpError(400, 'Too many wrong attempts. Request a new code.');
  }
  if (rec.codeHash !== hashOtp(email, purpose, String(code || '').trim())) {
    rec.attempts += 1;
    await rec.save();
    throw new HttpError(400, 'Invalid verification code.');
  }
}

const consumeOtp = (email, purpose) => OtpCode.deleteMany({ email, purpose });

module.exports = { issueOtp, checkOtp, consumeOtp };
