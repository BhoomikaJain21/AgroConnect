const express = require('express');
const Review = require('../models/Review');
const Order = require('../models/Order');
const Application = require('../models/Application');
const { authenticate, requireRole } = require('../middleware/auth');
const { reviewView, recomputeRating } = require('../utils/views');
const { HttpError, needId, str, num, oneOf, idOf } = require('../utils/validate');

const router = express.Router();

// ?revieweeId=<user> (reviews a user received) or ?reviewerId=<user> (reviews a user wrote)
router.get('/', authenticate, async (req, res) => {
  const filter = {};
  if (req.query.revieweeId) filter.reviewee = needId(req.query.revieweeId, 'reviewee id');
  if (req.query.reviewerId) filter.reviewer = needId(req.query.reviewerId, 'reviewer id');
  if (!filter.reviewee && !filter.reviewer) filter.reviewee = req.user._id;
  const list = await Review.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ ok: true, reviews: list.map(reviewView) });
});

// Only the two parties of a finished deal may review each other, once each.
router.post('/', authenticate, requireRole('farmer', 'buyer'), async (req, res) => {
  const dealType = oneOf(req.body.dealType, ['ORDER', 'APPLICATION'], 'Deal type');
  const dealId = needId(req.body.dealId, 'deal id');
  const rating = num(req.body.rating, { label: 'Rating', min: 1, max: 5 });
  if (!Number.isInteger(rating)) throw new HttpError(400, 'Rating must be a whole number from 1 to 5.');
  const comment = str(req.body.comment, { label: 'Comment', max: 600 });

  const me = idOf(req.user._id);
  const deal = dealType === 'ORDER' ? await Order.findById(dealId) : await Application.findById(dealId);
  if (!deal) throw new HttpError(404, 'Deal not found.');
  const isBuyer = idOf(deal.buyer) === me;
  const isFarmer = idOf(deal.farmer) === me;
  if (!isBuyer && !isFarmer) throw new HttpError(403, 'You can only review deals you took part in.');

  const finished = dealType === 'ORDER' ? deal.status === 'DELIVERED' : deal.status === 'ACCEPTED' && deal.fulfilment === 'COMPLETED';
  if (!finished) throw new HttpError(409, 'You can review a deal only after it is delivered / completed.');
  if (await Review.findOne({ reviewer: req.user._id, dealType, deal: deal._id })) {
    throw new HttpError(409, 'You have already reviewed this deal.');
  }

  const review = await Review.create({
    reviewer: req.user._id,
    reviewee: isBuyer ? deal.farmer : deal.buyer,
    reviewerName: req.user.role === 'buyer' ? req.user.companyName || req.user.name : req.user.name,
    reviewerRole: req.user.role,
    dealType, deal: deal._id,
    cropName: deal.cropName,
    rating, comment,
  });
  const summary = await recomputeRating(review.reviewee);
  res.status(201).json({ ok: true, review: reviewView(review), summary });
});

module.exports = router;
