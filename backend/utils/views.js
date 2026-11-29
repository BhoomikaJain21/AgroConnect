// Converts database documents into the JSON shapes the frontend consumes.
const Review = require('../models/Review');
const KycSubmission = require('../models/KycSubmission');
const { fileUrl } = require('./files');
const { idOf, round2 } = require('./validate');

const plain = (d) => (d && typeof d.toObject === 'function' ? d.toObject() : d ? { ...d } : d);
const sid = (x) => (x === undefined || x === null ? '' : idOf(x));

function kycView(k) {
  if (!k) return null;
  const o = plain(k);
  return {
    id: sid(o._id),
    docType: o.docType,
    docNumber: o.docNumber,
    fileName: o.fileName,
    fileId: sid(o.file),
    status: o.status,
    reviewNote: o.reviewNote || '',
    submittedAt: o.createdAt,
    reviewedAt: o.reviewedAt || null,
  };
}

function userView(u, kyc) {
  const o = plain(u);
  delete o.passwordHash;
  delete o.__v;
  return { ...o, _id: sid(o._id), id: sid(o._id), kyc: kycView(kyc) };
}

// What other users are allowed to see about a farmer or buyer
function partyView(u) {
  if (!u || !u._id) return u ? { id: sid(u) } : null;
  const o = plain(u);
  return {
    id: sid(o._id),
    role: o.role,
    name: o.name,
    companyName: o.companyName || '',
    businessType: o.businessType || '',
    village: o.village || '',
    district: o.district || '',
    city: o.city || '',
    state: (o.address && o.address.state) || '',
    landSizeAcres: o.landSizeAcres || 0,
    primaryCrops: o.primaryCrops || [],
    description: o.description || '',
    ratingAvg: o.ratingAvg || 0,
    ratingCount: o.ratingCount || 0,
    verified: o.verificationStatus === 'APPROVED',
    memberSince: o.createdAt,
  };
}

function produceView(p) {
  const o = plain(p);
  return {
    id: sid(o._id),
    farmerId: sid(o.farmer),
    farmer: o.farmer && o.farmer._id ? partyView(o.farmer) : null,
    cropName: o.cropName,
    category: o.category,
    grade: o.grade,
    stock: o.stock,
    unit: o.unit,
    pricePerUnit: o.pricePerUnit,
    availableDate: o.availableDate || null,
    minOrder: o.minOrder,
    maxOrder: o.maxOrder,
    qualityNote: o.qualityNote || '',
    images: (o.images || []).map((i) => ({ id: sid(i), url: fileUrl(i) })),
    status: o.status,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

function orderView(o, myReview) {
  const x = plain(o);
  return {
    id: sid(x._id),
    buyerId: sid(x.buyer),
    farmerId: sid(x.farmer),
    produceId: sid(x.produce),
    cropName: x.cropName,
    category: x.category,
    grade: x.grade,
    unit: x.unit,
    buyerName: x.buyerName,
    farmerName: x.farmerName,
    quantity: x.quantity,
    rate: x.rate,
    total: x.total,
    source: x.source,
    scheduledDate: x.scheduledDate || null,
    notes: x.notes || '',
    status: x.status,
    cancelledBy: x.cancelledBy || '',
    cancelReason: x.cancelReason || '',
    deliveredAt: x.deliveredAt || null,
    history: x.history || [],
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
    myReview: myReview || null,
  };
}

function quoteView(q) {
  const x = plain(q);
  return {
    id: sid(x._id),
    buyerId: sid(x.buyer),
    farmerId: sid(x.farmer),
    produceId: sid(x.produce),
    cropName: x.cropName,
    unit: x.unit,
    buyerName: x.buyerName,
    farmerName: x.farmerName,
    type: x.type,
    quantity: x.quantity,
    listedRate: x.listedRate,
    offeredRate: x.offeredRate,
    deliveryDate: x.deliveryDate || null,
    notes: x.notes || '',
    status: x.status,
    responseNote: x.responseNote || '',
    respondedAt: x.respondedAt || null,
    orderId: sid(x.order),
    createdAt: x.createdAt,
  };
}

function requirementView(r, extra = {}) {
  const x = plain(r);
  return {
    id: sid(x._id),
    buyerId: sid(x.buyer),
    companyName: x.companyName,
    cropName: x.cropName,
    gradeSpecs: x.gradeSpecs,
    unit: x.unit,
    quantity: x.quantity,
    pricePerUnit: x.pricePerUnit,
    mandiPrice: x.mandiPrice || 0,
    deliveryDate: x.deliveryDate || null,
    status: x.status,
    createdAt: x.createdAt,
    offerCount: 0,
    acceptedQty: 0,
    ...extra,
  };
}

function applicationView(a, myReview) {
  const x = plain(a);
  return {
    id: sid(x._id),
    requirementId: sid(x.requirement),
    buyerId: sid(x.buyer),
    farmerId: sid(x.farmer),
    cropName: x.cropName,
    unit: x.unit,
    companyName: x.companyName,
    farmerName: x.farmerName,
    farmerLocation: x.farmerLocation,
    offeredQty: x.offeredQty,
    expectedPrice: x.expectedPrice,
    harvestDate: x.harvestDate || null,
    category: x.category,
    grade: x.grade,
    qualityNotes: x.qualityNotes,
    status: x.status,
    fulfilment: x.fulfilment,
    completedAt: x.completedAt || null,
    createdAt: x.createdAt,
    myReview: myReview || null,
  };
}

function reviewView(r) {
  const x = plain(r);
  return {
    id: sid(x._id),
    reviewerId: sid(x.reviewer),
    revieweeId: sid(x.reviewee),
    reviewerName: x.reviewerName,
    reviewerRole: x.reviewerRole,
    dealType: x.dealType,
    dealId: sid(x.deal),
    cropName: x.cropName,
    rating: x.rating,
    comment: x.comment || '',
    createdAt: x.createdAt,
  };
}

async function latestKyc(userId) {
  const list = await KycSubmission.find({ user: userId }).sort({ createdAt: -1 }).limit(1).lean();
  return list[0] || null;
}

// Maps dealId -> {rating, comment} for reviews written by `userId`
async function myReviewMap(dealType, userId, dealIds) {
  if (!dealIds.length) return {};
  const mine = await Review.find({ reviewer: userId, dealType, deal: { $in: dealIds } }).lean();
  const map = {};
  mine.forEach((r) => { map[sid(r.deal)] = { id: sid(r._id), rating: r.rating, comment: r.comment || '' }; });
  return map;
}

async function recomputeRating(userId) {
  const list = await Review.find({ reviewee: userId }).select('rating').lean();
  const count = list.length;
  const avg = count ? round2(list.reduce((s, r) => s + r.rating, 0) / count) : 0;
  const User = require('../models/User');
  await User.updateOne({ _id: userId }, { $set: { ratingAvg: avg, ratingCount: count } });
  return { ratingAvg: avg, ratingCount: count };
}

module.exports = {
  plain, sid, kycView, userView, partyView, produceView, orderView, quoteView,
  requirementView, applicationView, reviewView, latestKyc, myReviewMap, recomputeRating,
};
