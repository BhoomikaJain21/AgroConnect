const express = require('express');
const User = require('../models/User');
const Produce = require('../models/Produce');
const Requirement = require('../models/Requirement');
const { partyView, requirementView, produceView } = require('../utils/views');

const router = express.Router();

// Everything the public landing page needs (no private data such as e-mails)
router.get('/overview', async (_req, res) => {
  const approvedBuyers = await User.find({ role: 'buyer', verificationStatus: 'APPROVED' }).sort({ createdAt: -1 }).limit(6).lean();
  const requirements = await Requirement.find({ status: 'OPEN' }).sort({ createdAt: -1 }).limit(6).lean();
  const approvedFarmerDocs = await User.find({ role: 'farmer', verificationStatus: 'APPROVED' }).select('_id').lean();
  const listings = await Produce.find({
    status: 'ACTIVE', stock: { $gt: 0 }, farmer: { $in: approvedFarmerDocs.map((f) => f._id) },
  }).sort({ createdAt: -1 }).limit(6).lean();

  res.json({
    ok: true,
    buyers: approvedBuyers.map(partyView),
    requirements: requirements.map((r) => requirementView(r)),
    listings: listings.map((p) => produceView(p)),
    stats: {
      farmers: approvedFarmerDocs.length,
      buyers: await User.countDocuments({ role: 'buyer', verificationStatus: 'APPROVED' }),
      openRequirements: await Requirement.countDocuments({ status: 'OPEN' }),
      activeListings: listings.length,
    },
  });
});

module.exports = router;
