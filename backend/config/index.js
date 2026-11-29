const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env;
const isProd = env.NODE_ENV === 'production';

if (isProd && !env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production.');
}

module.exports = {
  isProd,
  port: Number(env.PORT) || 5000,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/agroconnect',
  jwtSecret: env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  tokenTtlSeconds: (Number(env.TOKEN_TTL_HOURS) || 168) * 3600,
  smtp: {
    user: String(env.EMAIL_USER || '').trim(),
    pass: String(env.EMAIL_PASS || '').replace(/\s+/g, ''),
  },
  enforceApproval: String(env.ENFORCE_APPROVAL_FOR_TRADING ?? 'true').toLowerCase() !== 'false',
  admin: {
    email: String(env.ADMIN_EMAIL || 'admin@agroconnect.in').trim().toLowerCase(),
    password: env.ADMIN_PASSWORD || 'Admin@12345',
    name: env.ADMIN_NAME || 'Platform Admin',
  },
  maxUploadBytes: 5 * 1024 * 1024,
  frontendDir: path.join(__dirname, '..', '..', 'frontend'),
};
