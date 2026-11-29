const mongoose = require('mongoose');

const requirementSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyName: { type: String, required: true, trim: true },
    cropName: { type: String, required: true, trim: true, maxlength: 80 },
    gradeSpecs: { type: String, required: true, trim: true, maxlength: 200 },
    unit: { type: String, enum: ['Tonnes', 'Quintals', 'Kg'], default: 'Tonnes' },
    quantity: { type: Number, required: true, min: 0.01 },
    pricePerUnit: { type: Number, required: true, min: 0.01 },
    mandiPrice: { type: Number, default: 0, min: 0 },
    deliveryDate: { type: Date, default: null },
    status: { type: String, enum: ['OPEN', 'CLOSED', 'CANCELLED'], default: 'OPEN', index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Requirement', requirementSchema);
