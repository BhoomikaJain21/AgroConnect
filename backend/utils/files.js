const FileAsset = require('../models/FileAsset');
const { bad } = require('./validate');

// Verify the real file signature instead of trusting the client-supplied mimetype
function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.slice(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(1, 4).toString('latin1') === 'PNG' && buf[0] === 0x89) return 'image/png';
  if (buf.slice(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

async function storeUpload(file, { kind, owner, allowed }) {
  const real = sniff(file.buffer);
  if (!real || !allowed.includes(real)) {
    throw bad(kind === 'kyc' ? 'The uploaded file is not a valid PDF.' : 'The uploaded file is not a valid image.');
  }
  const safeName = String(file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return FileAsset.create({
    kind, owner, filename: safeName, mimeType: real, size: file.size, data: file.buffer,
  });
}

const fileUrl = (id) => (id ? `/api/files/${String((id && id._id) || id)}` : '');

module.exports = { sniff, storeUpload, fileUrl };
