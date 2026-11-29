const mongoose = require('mongoose');

const cartSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [
      {
        _id: false,
        produce: { type: mongoose.Schema.Types.ObjectId, ref: 'Produce', required: true },
        quantity: { type: Number, required: true, min: 0.01 },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Cart', cartSchema);
