const express = require('express');
const Application = require('../models/Application');
const Requirement = require('../models/Requirement');
const Review = require('../models/Review');
const { authenticate, requireRole, requireApproved } = require('../middleware/auth');
const { applicationView, myReviewMap, sid } = require('../utils/views');
const Produce = require('../models/Produce');
const { HttpError, needId, str, num, oneOf, date, idOf } = require('../utils/validate');

const router = express.Router();

async function respond(res, apps, userId, status = 200, key = 'applications') {
  const list = Array.isArray(apps) ? apps : [apps];
  const mine = await myReviewMap('APPLICATION', userId, list.map((a) => a._id));
  const views = list.map((a) => applicationView(a, mine[sid(a._id)]));
  res.status(status).json({ ok: true, [key]: Array.isArray(apps) ? views : undefined, application: Array.isArray(apps) ? undefined : views[0] });
}

router.get('/', authenticate, async (req, res) => {
  const filter = {};
  if (req.user.role === 'farmer') filter.farmer = req.user._id;
  else if (req.user.role === 'buyer') filter.buyer = req.user._id;
  if (req.query.requirementId) filter.requirement = needId(req.query.requirementId, 'requirement id');
  const apps = await Application.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  await respond(res, apps, req.user._id);
});

// Farmer submits a yield offer on an open requirement
router.post('/', authenticate, requireRole('farmer'), requireApproved('submit yield offers'), async (req, res) => {
  const b = req.body || {};
  const requirement = await Requirement.findById(needId(b.requirementId, 'requirement id'));
  if (!requirement || requirement.status !== 'OPEN') throw new HttpError(404, 'This buyer requirement is no longer open.');

  const offeredQty = num(b.offeredQty, { label: 'Offered quantity', gt: 0, max: 1e9 });
  const expectedPrice = num(b.expectedPrice, { label: 'Expected rate', gt: 0, max: 1e8 });
  const harvestDate = date(b.harvestDate, { label: 'Harvest / delivery date' })
    || requirement.deliveryDate || new Date(Date.now() + 5 * 864e5);

  const active = await Application.findOne({ requirement: requirement._id, farmer: req.user._id, status: { $in: ['SUBMITTED', 'ACCEPTED'] } });
  if (active) throw new HttpError(409, `You already have a ${active.status} offer on this requirement.`);

  const app = await Application.create({
    requirement: requirement._id,
    buyer: requirement.buyer,
    farmer: req.user._id,
    cropName: requirement.cropName,
    unit: requirement.unit,
    companyName: requirement.companyName,
    farmerName: req.user.name,
    farmerLocation: [req.user.village, req.user.district].filter(Boolean).join(', '),
    offeredQty, expectedPrice, harvestDate,
    category: b.category ? oneOf(b.category, Produce.CATEGORIES, 'Category') : '',
    grade: b.grade ? oneOf(b.grade, Produce.GRADES, 'Grade') : '',
    qualityNotes: str(b.qualityNotes, { label: 'Quality notes', max: 500 }),
  });
  await respond(res, app, req.user._id, 201);
});

async function loadOwned(req, field) {
  const app = await Application.findById(needId(req.params.id, 'application id'));
  if (!app) throw new HttpError(404, 'Application not found.');
  if (field && idOf(app[field]) !== idOf(req.user._id) && req.user.role !== 'admin') {
    throw new HttpError(403, 'You do not have access to this application.');
  }
  return app;
}

// Buyer (owner) accepts or rejects a submitted offer
router.patch('/:id/status', authenticate, requireRole('buyer', 'admin'), async (req, res) => {
  const status = oneOf(req.body.status, ['ACCEPTED', 'REJECTED'], 'Status');
  const app = await loadOwned(req, 'buyer');
  if (app.status !== 'SUBMITTED') throw new HttpError(409, `This offer is already ${app.status}.`);
  if (status === 'ACCEPTED') {
    const requirement = await Requirement.findById(app.requirement);
    if (!requirement || requirement.status !== 'OPEN') throw new HttpError(409, 'This demand is no longer open. Re-open it first to accept offers.');
  }
  app.status = status;
  app.decidedAt = new Date();
  await app.save();
  await respond(res, app, req.user._id);
});

// Farmer retracts an offer that has not been decided yet
router.patch('/:id/withdraw', authenticate, requireRole('farmer'), async (req, res) => {
  const app = await loadOwned(req, 'farmer');
  if (app.status !== 'SUBMITTED') throw new HttpError(409, 'Only pending offers can be withdrawn.');
  app.status = 'WITHDRAWN';
  await app.save();
  await respond(res, app, req.user._id);
});

// Either party marks an accepted deal as fulfilled (or re-opens it if no review exists yet)
router.patch('/:id/complete', authenticate, requireRole('farmer', 'buyer'), async (req, res) => {
  const app = await loadOwned(req, req.user.role);
  if (app.status !== 'ACCEPTED') throw new HttpError(409, 'Only accepted offers can be marked completed.');
  const completed = req.body.completed !== false && req.body.completed !== 'false';
  if (!completed && (await Review.countDocuments({ dealType: 'APPLICATION', deal: app._id })) > 0) {
    throw new HttpError(409, 'This deal already has a review, so it cannot be re-opened.');
  }
  app.fulfilment = completed ? 'COMPLETED' : 'ACTIVE';
  app.completedAt = completed ? new Date() : undefined;
  await app.save();
  await respond(res, app, req.user._id);
});

module.exports = router;
