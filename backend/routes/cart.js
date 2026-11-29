const express = require('express');
const Cart = require('../models/Cart');
const Produce = require('../models/Produce');
const { authenticate, requireRole } = require('../middleware/auth');
const { produceView } = require('../utils/views');
const { HttpError, needId, num, oneOf, idOf, round2 } = require('../utils/validate');

const router = express.Router();
router.use(authenticate, requireRole('buyer'));

async function cartView(buyerId) {
  const cart = await Cart.findOne({ buyer: buyerId }).lean();
  const items = (cart && cart.items) || [];
  const produce = await Produce.find({ _id: { $in: items.map((i) => i.produce) } })
    .populate('farmer', 'name role village district address ratingAvg ratingCount verificationStatus').lean();
  const byId = {};
  produce.forEach((p) => { byId[idOf(p._id)] = p; });
  const rows = items.map((i) => {
    const p = byId[idOf(i.produce)];
    const available = Boolean(p && p.status === 'ACTIVE' && p.stock >= i.quantity);
    return {
      produceId: idOf(i.produce),
      quantity: i.quantity,
      available,
      produce: p ? produceView(p) : null,
      lineTotal: p ? round2(p.pricePerUnit * i.quantity) : 0,
    };
  });
  return { items: rows, total: round2(rows.reduce((s, r) => s + r.lineTotal, 0)) };
}

router.get('/', async (req, res) => {
  res.json({ ok: true, cart: await cartView(req.user._id) });
});

// mode "add" increases the quantity, mode "set" replaces it
router.put('/items', async (req, res) => {
  const produce = await Produce.findById(needId(req.body.produceId, 'produce id'));
  if (!produce || produce.status !== 'ACTIVE') throw new HttpError(404, 'This produce listing is no longer available.');
  const qty = num(req.body.quantity, { label: 'Quantity', gt: 0, max: 1e9 });
  const mode = oneOf(req.body.mode || 'add', ['add', 'set'], 'Mode');

  const cart = (await Cart.findOne({ buyer: req.user._id })) || new Cart({ buyer: req.user._id, items: [] });
  const line = cart.items.find((i) => idOf(i.produce) === idOf(produce._id));
  const nextQty = round2(mode === 'add' && line ? line.quantity + qty : qty);
  if (nextQty > produce.stock) throw new HttpError(400, `Only ${produce.stock} ${produce.unit} of ${produce.cropName} is in stock.`);
  if (line) line.quantity = nextQty; else cart.items.push({ produce: produce._id, quantity: nextQty });
  await cart.save();
  res.json({ ok: true, cart: await cartView(req.user._id) });
});

router.delete('/items/:produceId', async (req, res) => {
  const id = needId(req.params.produceId, 'produce id');
  const cart = await Cart.findOne({ buyer: req.user._id });
  if (cart) { cart.items = cart.items.filter((i) => idOf(i.produce) !== id); await cart.save(); }
  res.json({ ok: true, cart: await cartView(req.user._id) });
});

router.delete('/', async (req, res) => {
  await Cart.deleteMany({ buyer: req.user._id });
  res.json({ ok: true, cart: await cartView(req.user._id) });
});

module.exports = router;
