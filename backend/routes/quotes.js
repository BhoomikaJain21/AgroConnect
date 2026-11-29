const express = require('express');
const Quote = require('../models/Quote');
const { authenticate, requireRole, requireApproved } = require('../middleware/auth');
const { quoteView } = require('../utils/views');
const { loadTradableProduce, checkOrderLimits, createOrder, labelOf } = require('../utils/orders');
const { HttpError, needId, str, num, oneOf, date, idOf } = require('../utils/validate');

const router = express.Router();

router.get('/', authenticate, async (req, res) => {
  const filter = {};
  if (req.user.role === 'farmer') filter.farmer = req.user._id;
  else if (req.user.role === 'buyer') filter.buyer = req.user._id;
  if (req.query.produceId) filter.produce = needId(req.query.produceId, 'produce id');
  if (req.query.status) filter.status = oneOf(req.query.status, ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'], 'Status');
  const list = await Quote.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json({ ok: true, quotes: list.map(quoteView) });
});

// Buyer sends a negotiation / bulk quotation / scheduled-purchase request
router.post('/', authenticate, requireRole('buyer'), requireApproved('negotiate or request quotes'), async (req, res) => {
  const b = req.body || {};
  const type = oneOf(b.type, ['NEGOTIATE', 'BULK', 'SCHEDULE'], 'Request type');
  const { produce, farmer } = await loadTradableProduce(needId(b.produceId, 'produce id'));

  const quantity = num(b.quantity, { label: 'Quantity', gt: 0, max: 1e9 });
  checkOrderLimits(produce, quantity, { bulk: type === 'BULK' });

  let offeredRate = produce.pricePerUnit;
  if (type === 'NEGOTIATE') offeredRate = num(b.offeredRate, { label: 'Proposed rate', gt: 0, max: 1e8 });
  else if (b.offeredRate !== undefined && b.offeredRate !== '') offeredRate = num(b.offeredRate, { label: 'Proposed rate', gt: 0, max: 1e8 });

  let deliveryDate = date(b.deliveryDate, { label: 'Delivery date' });
  if (type === 'SCHEDULE') {
    if (!deliveryDate) throw new HttpError(400, 'Please choose a delivery date for the scheduled purchase.');
    if (deliveryDate < new Date(new Date().toDateString())) throw new HttpError(400, 'Delivery date cannot be in the past.');
  }

  const quote = await Quote.create({
    buyer: req.user._id,
    farmer: farmer._id,
    produce: produce._id,
    cropName: produce.cropName,
    unit: produce.unit,
    buyerName: labelOf(req.user),
    farmerName: farmer.name,
    type, quantity,
    listedRate: produce.pricePerUnit,
    offeredRate,
    deliveryDate: deliveryDate || undefined,
    notes: str(b.notes, { label: 'Notes', max: 500 }),
  });
  res.status(201).json({ ok: true, quote: quoteView(quote) });
});

// Farmer accepts (creates a confirmed order and reserves stock) or rejects
router.patch('/:id/respond', authenticate, requireRole('farmer'), async (req, res) => {
  const decision = oneOf(req.body.decision || req.body.status, ['ACCEPTED', 'REJECTED'], 'Decision');
  const note = str(req.body.note, { label: 'Note', max: 300 });
  const quote = await Quote.findById(needId(req.params.id, 'request id'));
  if (!quote || idOf(quote.farmer) !== idOf(req.user._id)) throw new HttpError(404, 'Request not found.');
  if (quote.status !== 'PENDING') throw new HttpError(409, `This request is already ${quote.status}.`);

  let order = null;
  if (decision === 'ACCEPTED') {
    const { produce, farmer } = await loadTradableProduce(quote.produce);
    const User = require('../models/User');
    const buyer = await User.findById(quote.buyer);
    if (!buyer) throw new HttpError(404, 'Buyer account no longer exists.');
    const source = quote.type === 'NEGOTIATE' ? 'NEGOTIATED' : quote.type === 'BULK' ? 'BULK' : 'SCHEDULED';
    order = await createOrder({
      buyer, produce, farmer, quantity: quote.quantity, rate: quote.offeredRate, source,
      notes: quote.notes, scheduledDate: quote.deliveryDate, quote, status: 'CONFIRMED', by: 'farmer',
    });
    quote.order = order._id;
  }
  quote.status = decision;
  quote.responseNote = note;
  quote.respondedAt = new Date();
  await quote.save();
  res.json({ ok: true, quote: quoteView(quote), orderId: order ? String(order._id) : null });
});

router.patch('/:id/cancel', authenticate, requireRole('buyer'), async (req, res) => {
  const quote = await Quote.findById(needId(req.params.id, 'request id'));
  if (!quote || idOf(quote.buyer) !== idOf(req.user._id)) throw new HttpError(404, 'Request not found.');
  if (quote.status !== 'PENDING') throw new HttpError(409, `This request is already ${quote.status}.`);
  quote.status = 'CANCELLED';
  await quote.save();
  res.json({ ok: true, quote: quoteView(quote) });
});

module.exports = router;
