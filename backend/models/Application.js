const mongoose = require('mongoose');

// A farmer's yield offer on a buyer's published requirement
const applicationSchema = new mongoose.Schema(
  {
    requirement: { type: mongoose.Schema.Types.ObjectId, ref: 'Requirement', required: true, index: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Snapshots so history stays readable even if the source changes later
    cropName: { type: String, required: true },
    unit: { type: String, required: true },
    companyName: { type: String, required: true },
    farmerName: { type: String, required: true },
    farmerLocation: { type: String, default: '' },

    offeredQty: { type: Number, required: true, min: 0.01 },
    expectedPrice: { type: Number, required: true, min: 0.01 },
    harvestDate: { type: Date },
    category: { type: String, default: '' },
    grade: { type: String, default: '' },
    qualityNotes: { type: String, default: '', maxlength: 500 },

    status: { type: String, enum: ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN'], default: 'SUBMITTED' },
    decidedAt: { type: Date },
    fulfilment: { type: String, enum: ['ACTIVE', 'COMPLETED'], default: 'ACTIVE' },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Application', applicationSchema);
