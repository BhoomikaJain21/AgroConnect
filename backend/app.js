const express = require('express');
const cors = require('cors');
const path = require('path');
const config = require('./config');
const { notFoundApi, errorHandler } = require('./middleware/errors');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(cors());
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '200kb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/files', require('./routes/files'));
app.use('/api/public', require('./routes/public'));
app.use('/api/users', require('./routes/users'));
app.use('/api/produce', require('./routes/produce'));
app.use('/api/requirements', require('./routes/requirements'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/quotes', require('./routes/quotes'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/cart', require('./routes/cart'));
app.use('/api/wishlist', require('./routes/wishlist'));
app.use('/api/reviews', require('./routes/reviews'));

// ONLY the frontend folder is public - backend source, .env etc. are never served.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'";
app.use(express.static(config.frontendDir, {
  extensions: ['html'],
  setHeaders(res, file) {
    res.setHeader('Cache-Control', 'no-cache');
    if (path.extname(file) === '.html') res.setHeader('Content-Security-Policy', CSP);
  },
}));

app.use(notFoundApi);
app.use(errorHandler);

module.exports = app;
