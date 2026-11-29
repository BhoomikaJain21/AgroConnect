const User = require('../models/User');
const config = require('../config');
const { verifyToken } = require('../utils/security');
const { HttpError, isId } = require('../utils/validate');

function readToken(req) {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

async function loadUser(req) {
  const payload = verifyToken(readToken(req));
  if (!payload || !isId(String(payload.sub || ''))) return null;
  return User.findById(payload.sub);
}

// Identity comes ONLY from a signed token, never from a client-supplied id.
async function authenticate(req, _res, next) {
  const user = await loadUser(req);
  if (!user) throw new HttpError(401, 'Please log in to continue.');
  req.user = user;
  next();
}

async function optionalAuth(req, _res, next) {
  req.user = (await loadUser(req)) || null;
  next();
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) throw new HttpError(401, 'Please log in to continue.');
  if (!roles.includes(req.user.role)) {
    throw new HttpError(403, `Access denied. This action is only for: ${roles.join(', ')}.`);
  }
  next();
};

// Trading actions need an APPROVED (KYC-verified) account unless disabled in .env
function requireApproved(action = 'perform this action') {
  return (req, _res, next) => {
    if (config.enforceApproval && req.user.verificationStatus !== 'APPROVED') {
      throw new HttpError(
        403,
        `Your account must be approved by the admin before you can ${action}. Upload/check your verification document in Profile.`
      );
    }
    next();
  };
}

module.exports = { authenticate, optionalAuth, requireRole, requireApproved };
