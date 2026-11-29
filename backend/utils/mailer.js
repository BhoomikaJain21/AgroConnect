const nodemailer = require('nodemailer');
const config = require('../config');

let transporter = null;
const smtpConfigured = () => Boolean(config.smtp.user && config.smtp.pass);

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    });
  }
  return transporter;
}

// Returns { sent: boolean }. Never throws, so a mail outage cannot break the API.
async function sendMail({ to, subject, text }) {
  if (!smtpConfigured()) {
    console.log(`[MAIL not configured] To: ${to} | ${subject} | ${text}`);
    return { sent: false };
  }
  try {
    await getTransporter().sendMail({ from: `"AgroConnect" <${config.smtp.user}>`, to, subject, text });
    return { sent: true };
  } catch (err) {
    console.log(`[MAIL failed] To: ${to} | ${err.message} | ${text}`);
    return { sent: false };
  }
}

module.exports = { sendMail, smtpConfigured };
