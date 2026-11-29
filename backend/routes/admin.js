const express = require('express');
const User = require('../models/User');
const KycSubmission = require('../models/KycSubmission');
const Produce = require('../models/Produce');
const Requirement = require('../models/Requirement');
const Order = require('../models/Order');
const Review = require('../models/Review');
const { authenticate, requireRole } = require('../middleware/auth');
const { userView, kycView, sid } = require('../utils/views');
const { HttpError, needId, str, oneOf, escapeRegex, round2 } = require('../utils/validate');

const router = express.Router();
router.use(authenticate, requireRole('admin'));

router.get('/accounts', async (req, res) => {
  const filter = { role: { $in: ['farmer', 'buyer'] } };
  if (req.query.role) filter.role = oneOf(req.query.role, ['farmer', 'buyer'], 'Role');
  if (req.query.status) filter.verificationStatus = oneOf(req.query.status, User.VERIFICATION, 'Status');
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { companyName: rx }];
  }
  const users = await User.find(filter).sort({ createdAt: -1 }).lean();
  const subs = await KycSubmission.find({ user: { $in: users.map((u) => u._id) } }).sort({ createdAt: -1 }).lean();
  const latest = {};
  subs.forEach((s) => { if (!latest[sid(s.user)]) latest[sid(s.user)] = s; });
  res.json({ ok: true, accounts: users.map((u) => userView(u, latest[sid(u._id)])) });
});

router.get('/accounts/:id', async (req, res) => {
  const user = await User.findById(needId(req.params.id, 'account id')).lean();
  if (!user) throw new HttpError(404, 'Account not found.');
  const subs = await KycSubmission.find({ user: user._id }).sort({ createdAt: -1 }).lean();
  res.json({ ok: true, account: userView(user, subs[0]), submissions: subs.map(kycView) });
});

router.patch('/accounts/:id/verify', async (req, res) => {
  const status = oneOf(req.body.status || req.body.verificationStatus, User.VERIFICATION, 'Status');
  const note = str(req.body.note, { label: 'Reason', max: 300 });
  if (status === 'REJECTED' && note.length < 3) throw new HttpError(400, 'Please give a short reason for rejecting this account.');

  const user = await User.findById(needId(req.params.id, 'account id'));
  if (!user || user.role === 'admin') throw new HttpError(404, 'Account not found.');

  const subs = await KycSubmission.find({ user: user._id }).sort({ createdAt: -1 }).limit(1);
  if (subs[0]) {
    subs[0].status = status;
    subs[0].reviewNote = status === 'APPROVED' ? '' : note;
    subs[0].reviewedBy = req.user._id;
    subs[0].reviewedAt = new Date();
    await subs[0].save();
  }
  user.verificationStatus = status;
  user.verificationNote = status === 'REJECTED' ? note : '';
  await user.save();
  res.json({ ok: true, account: userView(user, subs[0]) });
});

router.get('/stats', async (_req, res) => {
  const users = await User.find({ role: { $in: ['farmer', 'buyer'] } }).select('role verificationStatus').lean();
  const orders = await Order.find({}).select('status total').lean();
  const delivered = orders.filter((o) => o.status === 'DELIVERED');
  res.json({
    ok: true,
    stats: {
      farmers: users.filter((u) => u.role === 'farmer').length,
      buyers: users.filter((u) => u.role === 'buyer').length,
      pending: users.filter((u) => u.verificationStatus === 'PENDING_DOC_REVIEW').length,
      approved: users.filter((u) => u.verificationStatus === 'APPROVED').length,
      rejected: users.filter((u) => u.verificationStatus === 'REJECTED').length,
      activeListings: await Produce.countDocuments({ status: 'ACTIVE' }),
      openRequirements: await Requirement.countDocuments({ status: 'OPEN' }),
      orders: orders.length,
      deliveredOrders: delivered.length,
      tradeValue: round2(delivered.reduce((s, o) => s + (o.total || 0), 0)),
      reviews: await Review.countDocuments({}),
    },
  });
});

module.exports = router;
