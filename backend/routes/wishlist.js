const express = require('express');
const Wishlist = require('../models/Wishlist');
const Produce = require('../models/Produce');
const { authenticate, requireRole } = require('../middleware/auth');
const { produceView } = require('../utils/views');
const { HttpError, needId, idOf } = require('../utils/validate');

const router = express.Router();
router.use(authenticate, requireRole('buyer'));

async function listView(buyerId) {
  const w = await Wishlist.findOne({ buyer: buyerId }).lean();
  const ids = (w && w.items) || [];
  const produce = await Produce.find({ _id: { $in: ids } })
    .populate('farmer', 'name role village district address ratingAvg ratingCount verificationStatus').lean();
  return { ids: ids.map(idOf), items: produce.filter((p) => p.status === 'ACTIVE').map(produceView) };
}

router.get('/', async (req, res) => res.json({ ok: true, wishlist: await listView(req.user._id) }));

router.put('/:produceId', async (req, res) => {
  const id = needId(req.params.produceId, 'produce id');
  if (!(await Produce.findById(id))) throw new HttpError(404, 'Produce listing not found.');
  const w = (await Wishlist.findOne({ buyer: req.user._id })) || new Wishlist({ buyer: req.user._id, items: [] });
  if (!w.items.map(idOf).includes(id)) w.items.push(id);
  await w.save();
  res.json({ ok: true, wishlist: await listView(req.user._id) });
});

router.delete('/:produceId', async (req, res) => {
  const id = needId(req.params.produceId, 'produce id');
  const w = await Wishlist.findOne({ buyer: req.user._id });
  if (w) { w.items = w.items.filter((i) => idOf(i) !== id); await w.save(); }
  res.json({ ok: true, wishlist: await listView(req.user._id) });
});

module.exports = router;
