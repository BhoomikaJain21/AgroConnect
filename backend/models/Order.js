const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    produce: { type: mongoose.Schema.Types.ObjectId, ref: 'Produce', required: true },

    cropName: { type: String, required: true },
    category: { type: String, default: '' },
    grade: { type: String, default: '' },
    unit: { type: String, required: true },
    buyerName: { type: String, default: 'Buyer' },
    farmerName: { type: String, default: 'Farmer' },

    quantity: { type: Number, required: true, min: 0.01 },
    rate: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },

    source: {
      type: String,
      enum: ['DIRECT', 'CART', 'REORDER', 'NEGOTIATED', 'BULK', 'SCHEDULED'],
      default: 'DIRECT',
    },
    quote: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote' },
    scheduledDate: { type: Date },
    notes: { type: String, default: '', maxlength: 500 },

    status: { type: String, enum: ['PLACED', 'CONFIRMED', 'DELIVERED', 'CANCELLED'], default: 'PLACED', index: true },
    cancelledBy: { type: String, enum: ['buyer', 'farmer', ''], default: '' },
    cancelReason: { type: String, default: '' },
    deliveredAt: { type: Date },
    history: [
      {
        _id: false,
        status: String,
        at: { type: Date, default: Date.now },
        by: String,
        note: { type: String, default: '' },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
