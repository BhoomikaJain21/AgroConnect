const Produce = require('../models/Produce');
const Order = require('../models/Order');
const User = require('../models/User');
const config = require('../config');
const { HttpError, round2, idOf } = require('./validate');

const labelOf = (u) => (u.role === 'buyer' ? u.companyName || u.name : u.name);

// Atomically take stock (never oversell, even with concurrent buyers)
async function reserveStock(produceId, quantity) {
  return Produce.findOneAndUpdate(
    { _id: produceId, status: 'ACTIVE', stock: { $gte: quantity } },
    { $inc: { stock: -quantity } },
    { returnDocument: 'after' }
  );
}

const releaseStock = (produceId, quantity) =>
  Produce.updateOne({ _id: produceId }, { $inc: { stock: quantity } });

function checkOrderLimits(produce, quantity, { bulk = false } = {}) {
  if (!(quantity > 0)) throw new HttpError(400, 'Quantity must be greater than 0.');
  if (produce.minOrder > 0 && quantity < produce.minOrder) {
    throw new HttpError(400, `Minimum order for ${produce.cropName} is ${produce.minOrder} ${produce.unit}.`);
  }
  if (!bulk && produce.maxOrder > 0 && quantity > produce.maxOrder) {
    throw new HttpError(400, `Maximum order for ${produce.cropName} is ${produce.maxOrder} ${produce.unit}. Use "Bulk Quote" for larger quantities.`);
  }
  if (quantity > produce.stock) {
    throw new HttpError(400, `Only ${produce.stock} ${produce.unit} of ${produce.cropName} is in stock.`);
  }
}

// A produce listing a buyer is allowed to trade on (active + farmer approved)
async function loadTradableProduce(produceId) {
  const produce = await Produce.findById(produceId);
  if (!produce || produce.status !== 'ACTIVE') throw new HttpError(404, 'This produce listing is no longer available.');
  const farmer = await User.findById(produce.farmer);
  if (!farmer) throw new HttpError(404, 'Farmer account not found.');
  if (config.enforceApproval && farmer.verificationStatus !== 'APPROVED') {
    throw new HttpError(404, 'This produce listing is not available yet.');
  }
  return { produce, farmer };
}

// Reserve stock then create the order; releases the stock again if creation fails.
async function createOrder({ buyer, produce, farmer, quantity, rate, source, notes = '', scheduledDate = null, quote = null, status = 'PLACED', by = 'buyer' }) {
  const reserved = await reserveStock(produce._id, quantity);
  if (!reserved) throw new HttpError(409, `Not enough stock of ${produce.cropName} available right now.`);
  try {
    return await Order.create({
      buyer: buyer._id,
      farmer: farmer._id,
      produce: produce._id,
      cropName: produce.cropName,
      category: produce.category,
      grade: produce.grade,
      unit: produce.unit,
      buyerName: labelOf(buyer),
      farmerName: farmer.name,
      quantity,
      rate,
      total: round2(quantity * rate),
      source,
      quote: quote ? quote._id : undefined,
      scheduledDate: scheduledDate || undefined,
      notes,
      status,
      history: [{ status, at: new Date(), by, note: source === 'DIRECT' || source === 'CART' ? '' : `Created from ${source.toLowerCase()} request` }],
    });
  } catch (err) {
    await releaseStock(produce._id, quantity);
    throw err;
  }
}

module.exports = { reserveStock, releaseStock, checkOrderLimits, loadTradableProduce, createOrder, labelOf, idOf };
