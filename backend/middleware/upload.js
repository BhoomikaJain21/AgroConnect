const multer = require('multer');
const config = require('../config');
const { HttpError } = require('../utils/validate');

const memory = multer.memoryStorage();
const limits = { fileSize: config.maxUploadBytes, files: 4 };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const pdfFilter = (_req, file, cb) => {
  const ok = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
  cb(ok ? null : new HttpError(400, 'Only PDF files are allowed for verification documents.'), ok);
};

const imageFilter = (_req, file, cb) => {
  const ok = IMAGE_TYPES.includes(file.mimetype);
  cb(ok ? null : new HttpError(400, 'Only JPG, PNG, WEBP or GIF images are allowed.'), ok);
};

module.exports = {
  uploadDoc: multer({ storage: memory, limits: { ...limits, files: 1 }, fileFilter: pdfFilter }).single('docFile'),
  uploadImages: multer({ storage: memory, limits, fileFilter: imageFilter }).array('images', 4),
};
