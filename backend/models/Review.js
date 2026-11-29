const mongoose = require('mongoose');

// One review per party per completed deal (an Order or an Application).
const reviewSchema = new mongoose.Schema(
  {
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reviewee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reviewerName: { type: String, default: '' },
    reviewerRole: { type: String, enum: ['farmer', 'buyer'], required: true },
    dealType: { type: String, enum: ['ORDER', 'APPLICATION'], required: true },
    deal: { type: mongoose.Schema.Types.ObjectId, required: true },
    cropName: { type: String, default: '' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: '', maxlength: 600 },
  },
  { timestamps: true }
);

reviewSchema.index({ reviewer: 1, dealType: 1, deal: 1 }, { unique: true });

module.exports = mongoose.model('Review', reviewSchema);
