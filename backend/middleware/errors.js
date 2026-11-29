const multer = require('multer');
const { HttpError } = require('../utils/validate');

const notFoundApi = (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, message: `API route not found: ${req.method} ${req.path}` });
  }
  next();
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ ok: false, message: err.message });
  }
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (maximum 5 MB).'
      : err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT' ? 'Too many files uploaded (maximum 4 images).'
      : err.message;
    return res.status(400).json({ ok: false, message: msg });
  }
  if (err && err.name === 'ValidationError') {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({ ok: false, message: (first && first.message) || 'Validation failed.' });
  }
  if (err && err.name === 'CastError') {
    return res.status(400).json({ ok: false, message: 'Invalid identifier or value supplied.' });
  }
  if (err && err.code === 11000) {
    return res.status(409).json({ ok: false, message: 'That record already exists.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, message: 'Malformed JSON body.' });
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  return res.status(500).json({ ok: false, message: 'Something went wrong on the server.' });
};

module.exports = { notFoundApi, errorHandler };
