const mongoose = require('mongoose');

const CATEGORIES = ['Grains & Cereals', 'Pulses & Oilseeds', 'Vegetables', 'Fruits', 'Spices', 'Other'];
const GRADES = ['Grade A', 'Grade B', 'FAQ / Standard', 'Organic Certified'];
const UNITS = ['Kg', 'Quintals', 'Tonnes'];

const produceSchema = new mongoose.Schema(
  {
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    cropName: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, enum: CATEGORIES, required: true },
    grade: { type: String, enum: GRADES, required: true },
    stock: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: UNITS, default: 'Kg' },
    pricePerUnit: { type: Number, required: true, min: 0.01 },
    availableDate: { type: Date },
    minOrder: { type: Number, default: 1, min: 0 },
    maxOrder: { type: Number, default: 0, min: 0 }, // 0 = no upper limit
    qualityNote: { type: String, default: '', maxlength: 300 },
    images: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset' }],
    status: { type: String, enum: ['ACTIVE', 'COMPLETED'], default: 'ACTIVE', index: true },
  },
  { timestamps: true }
);

produceSchema.index({ cropName: 1 });

const Produce = mongoose.model('Produce', produceSchema);
Produce.CATEGORIES = CATEGORIES;
Produce.GRADES = GRADES;
Produce.UNITS = UNITS;
module.exports = Produce;
