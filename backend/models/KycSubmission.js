const mongoose = require('mongoose');

// Full history of verification documents; the newest one drives User.verificationStatus.
const kycSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    docType: { type: String, trim: true, default: '' },
    docNumber: { type: String, trim: true, default: '' },
    file: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', required: true },
    fileName: { type: String, default: '' },
    status: {
      type: String,
      enum: ['PENDING_DOC_REVIEW', 'APPROVED', 'REJECTED'],
      default: 'PENDING_DOC_REVIEW',
    },
    reviewNote: { type: String, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('KycSubmission', kycSchema);
