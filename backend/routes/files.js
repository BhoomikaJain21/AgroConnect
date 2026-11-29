const express = require('express');
const FileAsset = require('../models/FileAsset');
const User = require('../models/User');
const { optionalAuth, authenticate } = require('../middleware/auth');
const { signToken, verifyToken } = require('../utils/security');
const { HttpError, isId, idOf } = require('../utils/validate');

const router = express.Router();

// Produce photos are public. KYC documents are private: owner or admin only.
// Because a browser tab cannot send an Authorization header, an authenticated client first asks
// for a short-lived signed link (POST /:id/link) and opens that.
router.post('/:id/link', authenticate, async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, 'Invalid file id.');
  const file = await FileAsset.findById(req.params.id);
  if (!file) throw new HttpError(404, 'File not found.');
  if (file.kind === 'kyc' && req.user.role !== 'admin' && idOf(file.owner) !== idOf(req.user._id)) {
    throw new HttpError(403, 'You are not allowed to view this document.');
  }
  const t = signToken({ typ: 'file', fid: String(file._id) }, 120);
  res.json({ ok: true, url: `/api/files/${file._id}?t=${t}` });
});

router.get('/:id', optionalAuth, async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, 'Invalid file id.');
  const file = await FileAsset.findById(req.params.id).select('+data');
  if (!file) throw new HttpError(404, 'File not found.');

  if (file.kind === 'kyc') {
    const link = req.query.t ? verifyToken(String(req.query.t)) : null;
    const linkOk = link && link.typ === 'file' && link.fid === String(file._id);
    const userOk = req.user && (req.user.role === 'admin' || idOf(file.owner) === idOf(req.user._id));
    if (!linkOk && !userOk) throw new HttpError(403, 'You are not allowed to view this document.');
    res.setHeader('Cache-Control', 'private, no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }

  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', file.data.length);
  res.setHeader('Content-Disposition', `inline; filename="${file.filename.replace(/"/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(file.data));
});

module.exports = router;
