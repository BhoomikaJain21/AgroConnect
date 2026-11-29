const mongoose = require('mongoose');

const VERIFICATION = ['PENDING_DOC_REVIEW', 'APPROVED', 'REJECTED'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['farmer', 'buyer', 'admin'], required: true, index: true },

    address: {
      addressLine1: { type: String, trim: true, default: '' },
      state: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
      country: { type: String, trim: true, default: 'India' },
    },

    // Farmer profile
    village: { type: String, trim: true, default: '' },
    district: { type: String, trim: true, default: '' },
    landSizeAcres: { type: Number, default: 0, min: 0 },
    primaryCrops: { type: [String], default: [] },

    // Buyer profile
    companyName: { type: String, trim: true, default: '' },
    businessType: { type: String, trim: true, default: '' },
    gstin: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },

    // KYC / verification (the documents themselves live in KycSubmission + FileAsset)
    verificationStatus: { type: String, enum: VERIFICATION, default: 'PENDING_DOC_REVIEW', index: true },
    verificationNote: { type: String, default: '' },

    // Denormalised review summary (recomputed whenever a review is written)
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },

    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.statics.VERIFICATION = VERIFICATION;

module.exports = mongoose.model('User', userSchema);
