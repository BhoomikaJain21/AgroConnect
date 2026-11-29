const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');
const User = require('./models/User');
const { hashPassword } = require('./utils/security');

async function ensureAdmin() {
  const { email, password, name } = config.admin;
  if (await User.findOne({ email })) return;
  await User.create({
    name, email, role: 'admin', passwordHash: await hashPassword(password), verificationStatus: 'APPROVED',
  });
  console.log(`Created default admin account: ${email}`);
}

mongoose
  .connect(config.mongoUri)
  .then(async () => {
    console.log('MongoDB connected');
    await ensureAdmin();
    app.listen(config.port, () => console.log(`AgroConnect running on http://localhost:${config.port}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  });
