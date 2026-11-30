const config = require('../config');

const smtpConfigured = () => Boolean(process.env.EMAIL_API_KEY || (config.smtp && config.smtp.pass));

async function sendMail({ to, subject, text }) {
  const apiKey = String(process.env.EMAIL_API_KEY || '').trim();
  if (!apiKey) {
    console.log(`[MAIL not configured] To: ${to} | ${subject} | ${text}`);
    return { sent: false };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'AgroConnect <onboarding@resend.dev>',
        to: [to],
        subject,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.log(`[MAIL failed] To: ${to} | HTTP ${res.status}: ${errBody} | ${text}`);
      return { sent: false };
    }

    return { sent: true };
  } catch (err) {
    console.log(`[MAIL failed] To: ${to} | ${err.message} | ${text}`);
    return { sent: false };
  }
}

module.exports = { sendMail, smtpConfigured };
