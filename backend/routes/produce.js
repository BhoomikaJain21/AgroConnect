const express = require('express');
const Produce = require('../models/Produce');
const User = require('../models/User');
const FileAsset = require('../models/FileAsset');
const Order = require('../models/Order');
const config = require('../config');
const { authenticate, requireRole } = require('../middleware/auth');
const { uploadImages } = require('../middleware/upload');
const { storeUpload } = require('../utils/files');
const { produceView } = require('../utils/views');
const { HttpError, bad, needId, str, num, oneOf, date, escapeRegex, idOf } = require('../utils/validate');

const router = express.Router();
const IMG = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const UNIT_KG = { Kg: 1, Quintals: 100, Tonnes: 1000 };

const populateFarmer = (q) => q.populate('farmer', 'name role village district city address landSizeAcres primaryCrops ratingAvg ratingCount verificationStatus createdAt');

function parseJsonArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch (_e) { return []; }
}

function readFields(b, { partial = false } = {}) {
  const out = {};
  const has = (k) => b[k] !== undefined;
  if (!partial || has('cropName')) out.cropName = str(b.cropName, { label: 'Crop name', required: true, max: 80 });
  if (!partial || has('category')) out.category = oneOf(b.category, Produce.CATEGORIES, 'Category');
  if (!partial || has('grade')) out.grade = oneOf(b.grade, Produce.GRADES, 'Grade');
  if (!partial || has('unit')) out.unit = oneOf(b.unit || 'Kg', Produce.UNITS, 'Unit');
  if (!partial || has('stock')) out.stock = num(b.stock, { label: 'Stock', min: partial ? 0 : 0.01, max: 1e9 });
  if (!partial || has('pricePerUnit')) out.pricePerUnit = num(b.pricePerUnit, { label: 'Rate', gt: 0, max: 1e8 });
  if (!partial || has('minOrder')) out.minOrder = num(b.minOrder, { label: 'Minimum order', min: 0, max: 1e9, required: !partial });
  if (!partial || has('maxOrder')) out.maxOrder = num(b.maxOrder, { label: 'Maximum order', min: 0, max: 1e9, required: false }) || 0;
  if (!partial || has('availableDate')) out.availableDate = date(b.availableDate, { label: 'Available date' }) || new Date();
  if (!partial || has('qualityNote')) out.qualityNote = str(b.qualityNote, { label: 'Quality note', max: 300 });
  if (partial && has('status')) out.status = oneOf(b.status, ['ACTIVE', 'COMPLETED'], 'Status');
  return out;
}

// ---------- Browse ----------
router.get('/', authenticate, async (req, res) => {
  const q = req.query;
  const me = idOf(req.user._id);
  const ownView = req.user.role === 'farmer' && (q.mine === '1' || q.farmerId === me);
  const filter = {};

  if (ownView) {
    filter.farmer = req.user._id;
    if (q.status) filter.status = oneOf(q.status, ['ACTIVE', 'COMPLETED'], 'Status');
  } else {
    filter.status = 'ACTIVE';
    filter.stock = { $gt: 0 };
    if (q.farmerId) filter.farmer = needId(q.farmerId, 'farmer id');
    if (config.enforceApproval) {
      const approved = await User.find({ role: 'farmer', verificationStatus: 'APPROVED' }).select('_id').lean();
      const ids = approved.map((u) => String(u._id));
      if (filter.farmer && !ids.includes(String(filter.farmer))) return res.json({ ok: true, produce: [], count: 0 });
      if (!filter.farmer) filter.farmer = { $in: ids };
    }
  }

  if (q.q) {
    const rx = new RegExp(escapeRegex(String(q.q).trim()), 'i');
    filter.$or = [{ cropName: rx }, { qualityNote: rx }];
  }
  if (q.crop) filter.cropName = new RegExp(`^${escapeRegex(String(q.crop).trim())}$`, 'i');
  if (q.category) filter.category = oneOf(q.category, Produce.CATEGORIES, 'Category');
  if (q.grade) filter.grade = oneOf(q.grade, Produce.GRADES, 'Grade');
  const minP = num(q.minPrice, { label: 'Min price', required: false, min: 0 });
  const maxP = num(q.maxPrice, { label: 'Max price', required: false, min: 0 });
  if (minP !== undefined || maxP !== undefined) {
    filter.pricePerUnit = {};
    if (minP !== undefined) filter.pricePerUnit.$gte = minP;
    if (maxP !== undefined) filter.pricePerUnit.$lte = maxP;
  }

  const sortKey = q.sort === 'priceAsc' ? { pricePerUnit: 1 } : q.sort === 'priceDesc' ? { pricePerUnit: -1 } : { createdAt: -1 };
  let list = await populateFarmer(Produce.find(filter).sort(sortKey).limit(300)).lean();

  // Filters that depend on the farmer's profile are applied after loading
  if (!ownView) {
    const loc = String(q.location || '').trim().toLowerCase();
    if (loc) {
      list = list.filter((p) => {
        const f = p.farmer || {};
        return `${f.village || ''} ${f.district || ''} ${(f.address && f.address.state) || ''}`.toLowerCase().includes(loc);
      });
    }
    const scope = String(q.scope || '');
    if (scope === 'district' || scope === 'state') {
      const mineDistrict = String(req.user.district || req.user.city || '').trim().toLowerCase();
      const mineState = String((req.user.address && req.user.address.state) || '').trim().toLowerCase();
      list = list.filter((p) => {
        const f = p.farmer || {};
        const fd = String(f.district || '').toLowerCase();
        const fs = String((f.address && f.address.state) || '').toLowerCase();
        if (scope === 'district') return Boolean(mineDistrict) && Boolean(fd) && (fd === mineDistrict || mineDistrict.includes(fd));
        return Boolean(mineState) && fs === mineState;
      });
    }
    const minKg = num(q.minStockKg, { label: 'Minimum stock', required: false, min: 0 });
    if (minKg !== undefined) list = list.filter((p) => p.stock * (UNIT_KG[p.unit] || 1) >= minKg);
  }

  res.json({ ok: true, produce: list.map(produceView), count: list.length });
});

router.get('/:id', authenticate, async (req, res) => {
  const p = await populateFarmer(Produce.findById(needId(req.params.id, 'produce id'))).lean();
  if (!p) throw new HttpError(404, 'Produce listing not found.');
  res.json({ ok: true, produce: produceView(p) });
});

// ---------- Create ----------
router.post('/', authenticate, requireRole('farmer'), uploadImages, async (req, res) => {
  const fields = readFields(req.body);
  if (fields.maxOrder > 0 && fields.maxOrder < fields.minOrder) throw bad('Max order quantity must be greater than or equal to min order quantity.');

  const images = [];
  try {
    for (const f of req.files || []) {
      images.push((await storeUpload(f, { kind: 'produce', owner: req.user._id, allowed: IMG }))._id);
    }
    const item = await Produce.create({ ...fields, farmer: req.user._id, images, status: 'ACTIVE' });
    const full = await populateFarmer(Produce.findById(item._id)).lean();
    res.status(201).json({ ok: true, produce: produceView(full) });
  } catch (err) {
    if (images.length) await FileAsset.deleteMany({ _id: { $in: images } });
    throw err;
  }
});

// ---------- Update (owner or admin) ----------
router.patch('/:id', authenticate, requireRole('farmer', 'admin'), uploadImages, async (req, res) => {
  const item = await Produce.findById(needId(req.params.id, 'produce id'));
  if (!item) throw new HttpError(404, 'Produce listing not found.');
  if (req.user.role !== 'admin' && idOf(item.farmer) !== idOf(req.user._id)) throw new HttpError(403, 'You can only edit your own listings.');

  Object.assign(item, readFields(req.body, { partial: true }));
  if (item.maxOrder > 0 && item.maxOrder < item.minOrder) throw bad('Max order quantity must be greater than or equal to min order quantity.');

  const remove = parseJsonArray(req.body.removeImageIds).filter((id) => item.images.map(idOf).includes(id));
  const kept = item.images.filter((id) => !remove.includes(idOf(id)));
  const incoming = req.files || [];
  if (kept.length + incoming.length > 4) throw bad('A listing can have at most 4 images.');

  const added = [];
  try {
    for (const f of incoming) {
      added.push((await storeUpload(f, { kind: 'produce', owner: item.farmer, allowed: IMG }))._id);
    }
    item.images = [...kept, ...added];
    await item.save();
  } catch (err) {
    if (added.length) await FileAsset.deleteMany({ _id: { $in: added } });
    throw err;
  }
  if (remove.length) await FileAsset.deleteMany({ _id: { $in: remove } });

  const full = await populateFarmer(Produce.findById(item._id)).lean();
  res.json({ ok: true, produce: produceView(full) });
});

// Delete is only allowed when nothing is in flight for the listing
router.delete('/:id', authenticate, requireRole('farmer'), async (req, res) => {
  const item = await Produce.findById(needId(req.params.id, 'produce id'));
  if (!item || idOf(item.farmer) !== idOf(req.user._id)) throw new HttpError(404, 'Produce listing not found.');
  const open = await Order.countDocuments({ produce: item._id, status: { $in: ['PLACED', 'CONFIRMED'] } });
  if (open > 0) throw new HttpError(409, 'This listing has open orders. Complete or cancel them first, or mark the listing as Completed.');
  await FileAsset.deleteMany({ _id: { $in: item.images } });
  await Produce.deleteOne({ _id: item._id });
  res.json({ ok: true });
});

module.exports = router;
