const express = require('express');
const User = require('../models/User');
const Review = require('../models/Review');
const Produce = require('../models/Produce');
const { authenticate } = require('../middleware/auth');
const { partyView, reviewView } = require('../utils/views');
const { HttpError, needId } = require('../utils/validate');

const router = express.Router();

// Public-facing profile of a farmer or buyer incl. their latest reviews
router.get('/:id/public', authenticate, async (req, res) => {
  const user = await User.findById(needId(req.params.id, 'user id')).lean();
  if (!user || user.role === 'admin') throw new HttpError(404, 'User not found.');
  const reviews = await Review.find({ reviewee: user._id }).sort({ createdAt: -1 }).limit(10).lean();
  const activeListings = user.role === 'farmer' ? await Produce.countDocuments({ farmer: user._id, status: 'ACTIVE' }) : 0;
  res.json({ ok: true, profile: { ...partyView(user), activeListings }, reviews: reviews.map(reviewView) });
});

module.exports = router;
