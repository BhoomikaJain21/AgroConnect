const mongoose = require('mongoose');

const wishlistSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Produce' }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Wishlist', wishlistSchema);
