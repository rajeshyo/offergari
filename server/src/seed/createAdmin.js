/** Creates (or resets the password of) the admin account from ADMIN_* env vars.  `npm run create-admin` */
const mongoose = require('mongoose');
const config = require('../config');
const { User } = require('../models');

/** Uses the current mongoose connection. */
async function createAdmin({ phone, password, name = 'Admin' }) {
  if (!phone || !password) throw new Error('Set ADMIN_PHONE and ADMIN_PASSWORD in .env');
  let admin = await User.findOne({ phone });
  if (admin && admin.role !== 'ADMIN') throw new Error(`${phone} is already registered as ${admin.role}`);
  if (!admin) admin = new User({ phone, role: 'ADMIN', name });
  admin.password = password;
  await admin.save();
  console.log(`Admin ready: ${phone}`);
}

module.exports = { createAdmin };

if (require.main === module) {
  mongoose
    .connect(config.mongoUri)
    .then(() =>
      createAdmin({ phone: process.env.ADMIN_PHONE, password: process.env.ADMIN_PASSWORD, name: process.env.ADMIN_NAME })
    )
    .then(() => mongoose.disconnect())
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
