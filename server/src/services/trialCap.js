/**
 * One-time change (Dec 2026): free trials are 15 days. Drivers whose free trial still runs
 * past 15 days from today are cut to end 15 days from today. Drivers who ever paid for a pass
 * (an approved recharge) keep their date. Runs once per database (flag in Settings).
 */
const { User, PassRequest, Setting } = require('../models');

const KEY = 'trial-cap-15';
const DAYS = 15;

async function capFreeTrialsOnce(now = new Date()) {
  if (await Setting.exists({ key: KEY })) return null;
  const cap = new Date(now.getTime() + DAYS * 86400000);
  const paid = await PassRequest.distinct('driverId', { status: 'APPROVED' });
  const r = await User.updateMany(
    { ...User.DRIVER_Q(), passExpiryDate: { $gt: cap }, _id: { $nin: paid } },
    { $set: { passExpiryDate: cap } }
  );
  await Setting.create({ key: KEY, trialCap: `${now.toISOString()} capped ${r.modifiedCount}` });
  console.log(`[trial] free trials cut to ${DAYS} days (until ${cap.toISOString()}): ${r.modifiedCount} driver(s)`);
  return r.modifiedCount;
}

module.exports = { capFreeTrialsOnce, DAYS };
