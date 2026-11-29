const mongoose = require('mongoose');

// Every uploaded file (KYC PDFs, produce photos) is stored inside MongoDB itself,
// so the database is the single source of truth and nothing depends on disk paths.
const fileSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['kyc', 'produce'], required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    filename: { type: String, default: 'file' },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('FileAsset', fileSchema);
