const mongoose = require('mongoose');

// Buyer -> farmer requests on a produce listing that need the farmer's decision:
// price negotiation, bulk quotation, or a scheduled future purchase.
const quoteSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    produce: { type: mongoose.Schema.Types.ObjectId, ref: 'Produce', required: true, index: true },

    cropName: { type: String, required: true },
    unit: { type: String, required: true },
    buyerName: { type: String, default: 'Buyer' },
    farmerName: { type: String, default: 'Farmer' },

    type: { type: String, enum: ['NEGOTIATE', 'BULK', 'SCHEDULE'], required: true },
    quantity: { type: Number, required: true, min: 0.01 },
    listedRate: { type: Number, required: true },
    offeredRate: { type: Number, required: true, min: 0.01 },
    deliveryDate: { type: Date },
    notes: { type: String, default: '', maxlength: 500 },

    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'], default: 'PENDING', index: true },
    responseNote: { type: String, default: '', maxlength: 300 },
    respondedAt: { type: Date },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Quote', quoteSchema);
