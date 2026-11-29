const express = require('express');
const Order = require('../models/Order');
const Cart = require('../models/Cart');
const { authenticate, requireRole, requireApproved } = require('../middleware/auth');
const { orderView, myReviewMap, sid } = require('../utils/views');
const { loadTradableProduce, checkOrderLimits, createOrder, releaseStock } = require('../utils/orders');
const { HttpError, needId, str, num, oneOf, idOf } = require('../utils/validate');

const router = express.Router();

router.get('/', authenticate, async (req, res) => {
  const filter = {};
  if (req.user.role === 'farmer') filter.farmer = req.user._id;
  else if (req.user.role === 'buyer') filter.buyer = req.user._id;
  if (req.query.status) filter.status = oneOf(req.query.status, ['PLACED', 'CONFIRMED', 'DELIVERED', 'CANCELLED'], 'Status');
  const list = await Order.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  const mine = await myReviewMap('ORDER', req.user._id, list.map((o) => o._id));
  res.json({ ok: true, orders: list.map((o) => orderView(o, mine[sid(o._id)])) });
});

router.post('/', authenticate, requireRole('buyer'), requireApproved('place orders'), async (req, res) => {
  const { produce, farmer } = await loadTradableProduce(needId(req.body.produceId, 'produce id'));
  const quantity = num(req.body.quantity, { label: 'Quantity', gt: 0, max: 1e9 });
  checkOrderLimits(produce, quantity);
  const order = await createOrder({
    buyer: req.user, produce, farmer, quantity, rate: produce.pricePerUnit,
    source: 'DIRECT', notes: str(req.body.notes, { label: 'Notes', max: 500 }),
  });
  res.status(201).json({ ok: true, order: orderView(order) });
});

// Turn the whole cart into orders; items that fail stay in the cart and are reported back
router.post('/checkout', authenticate, requireRole('buyer'), requireApproved('place orders'), async (req, res) => {
  const cart = await Cart.findOne({ buyer: req.user._id });
  if (!cart || !cart.items.length) throw new HttpError(400, 'Your cart is empty.');
  const placed = [];
  const failed = [];
  for (const item of [...cart.items]) {
    try {
      const { produce, farmer } = await loadTradableProduce(item.produce);
      checkOrderLimits(produce, item.quantity);
      const order = await createOrder({
        buyer: req.user, produce, farmer, quantity: item.quantity, rate: produce.pricePerUnit,
        source: 'CART', notes: str(req.body.notes, { label: 'Notes', max: 500 }),
      });
      placed.push(orderView(order));
      cart.items = cart.items.filter((i) => idOf(i.produce) !== idOf(item.produce));
    } catch (err) {
      failed.push({ produceId: idOf(item.produce), reason: err.message });
    }
  }
  await cart.save();
  res.status(placed.length ? 201 : 409).json({ ok: placed.length > 0, placed, failed, message: placed.length ? undefined : 'None of the cart items could be ordered.' });
});

const TRANSITIONS = {
  farmer: { PLACED: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['DELIVERED', 'CANCELLED'] },
  buyer: { PLACED: ['CANCELLED'] },
};

router.patch('/:id/status', authenticate, requireRole('farmer', 'buyer'), async (req, res) => {
  const next = oneOf(req.body.status, ['CONFIRMED', 'DELIVERED', 'CANCELLED'], 'Status');
  const reason = str(req.body.reason, { label: 'Reason', max: 300 });
  const order = await Order.findById(needId(req.params.id, 'order id'));
  const party = req.user.role;
  if (!order || idOf(order[party]) !== idOf(req.user._id)) throw new HttpError(404, 'Order not found.');

  const allowedFrom = Object.keys(TRANSITIONS[party]).filter((from) => TRANSITIONS[party][from].includes(next));
  if (!allowedFrom.includes(order.status)) {
    throw new HttpError(409, `A ${party} cannot move an order from ${order.status} to ${next}.`);
  }

  // Conditional update: guarantees stock is released at most once even with double clicks
  const set = { status: next };
  if (next === 'DELIVERED') set.deliveredAt = new Date();
  if (next === 'CANCELLED') { set.cancelledBy = party; set.cancelReason = reason; }
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { $set: set, $push: { history: { status: next, at: new Date(), by: party, note: reason } } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'This order was just updated by someone else. Refresh and try again.');
  if (next === 'CANCELLED') await releaseStock(order.produce, order.quantity);
  res.json({ ok: true, order: orderView(updated) });
});

router.post('/:id/reorder', authenticate, requireRole('buyer'), requireApproved('place orders'), async (req, res) => {
  const prev = await Order.findById(needId(req.params.id, 'order id'));
  if (!prev || idOf(prev.buyer) !== idOf(req.user._id)) throw new HttpError(404, 'Order not found.');
  const { produce, farmer } = await loadTradableProduce(prev.produce);
  checkOrderLimits(produce, prev.quantity);
  const order = await createOrder({
    buyer: req.user, produce, farmer, quantity: prev.quantity, rate: produce.pricePerUnit,
    source: 'REORDER', notes: prev.notes,
  });
  res.status(201).json({ ok: true, order: orderView(order) });
});

module.exports = router;
