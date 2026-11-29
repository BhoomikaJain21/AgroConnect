const express = require('express');
const Requirement = require('../models/Requirement');
const Application = require('../models/Application');
const { authenticate, requireRole, requireApproved } = require('../middleware/auth');
const { requirementView } = require('../utils/views');
const { HttpError, needId, str, num, oneOf, date, escapeRegex, idOf } = require('../utils/validate');

const router = express.Router();

async function withStats(list) {
  if (!list.length) return [];
  const apps = await Application.find({ requirement: { $in: list.map((r) => r._id) } }).select('requirement status offeredQty').lean();
  return list.map((r) => {
    const mine = apps.filter((a) => idOf(a.requirement) === idOf(r._id) && a.status !== 'WITHDRAWN');
    const accepted = mine.filter((a) => a.status === 'ACCEPTED');
    return requirementView(r, {
      offerCount: mine.length,
      acceptedQty: Math.round(accepted.reduce((s, a) => s + a.offeredQty, 0) * 100) / 100,
    });
  });
}

router.get('/', authenticate, async (req, res) => {
  const q = req.query;
  const filter = {};
  const ownView = req.user.role === 'buyer' && (q.mine === '1' || q.buyerId === idOf(req.user._id));
  if (ownView) {
    filter.buyer = req.user._id;
    if (q.status) filter.status = oneOf(q.status, ['OPEN', 'CLOSED', 'CANCELLED'], 'Status');
  } else {
    filter.status = 'OPEN';
    if (q.buyerId) filter.buyer = needId(q.buyerId, 'buyer id');
  }
  if (q.crop) filter.cropName = new RegExp(escapeRegex(String(q.crop).trim()), 'i');

  const list = await Requirement.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  res.json({ ok: true, requirements: await withStats(list) });
});

router.post('/', authenticate, requireRole('buyer'), requireApproved('publish crop demands'), async (req, res) => {
  const b = req.body || {};
  const quantity = num(b.quantity, { label: 'Target quantity', gt: 0, max: 1e9 });
  const pricePerUnit = num(b.pricePerUnit, { label: 'Offered rate', gt: 0, max: 1e8 });
  const mandiPrice = num(b.mandiPrice, { label: 'Mandi reference rate', gt: 0, max: 1e8 });
  const deliveryDate = date(b.deliveryDate, { label: 'Delivery date' });
  if (deliveryDate && deliveryDate < new Date(new Date().toDateString())) throw new HttpError(400, 'Delivery date cannot be in the past.');

  const requirement = await Requirement.create({
    buyer: req.user._id,
    companyName: req.user.companyName || req.user.name,
    cropName: str(b.cropName, { label: 'Crop name', required: true, max: 80 }),
    gradeSpecs: str(b.gradeSpecs, { label: 'Grade / quality specs', required: true, max: 200 }),
    unit: oneOf(b.unit || 'Tonnes', ['Tonnes', 'Quintals', 'Kg'], 'Unit'),
    quantity, pricePerUnit, mandiPrice, deliveryDate,
    status: 'OPEN',
  });
  res.status(201).json({ ok: true, requirement: requirementView(requirement) });
});

// Buyer (owner) closes, cancels or re-opens a demand
router.patch('/:id', authenticate, requireRole('buyer', 'admin'), async (req, res) => {
  const reqDoc = await Requirement.findById(needId(req.params.id, 'requirement id'));
  if (!reqDoc) throw new HttpError(404, 'Requirement not found.');
  if (req.user.role !== 'admin' && idOf(reqDoc.buyer) !== idOf(req.user._id)) throw new HttpError(403, 'You can only manage your own demands.');
  reqDoc.status = oneOf(req.body.status, ['OPEN', 'CLOSED', 'CANCELLED'], 'Status');
  await reqDoc.save();
  const [view] = await withStats([reqDoc]);
  res.json({ ok: true, requirement: view });
});

module.exports = router;
