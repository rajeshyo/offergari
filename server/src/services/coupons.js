/** Partner coupons for riders (see models/Coupon.js). */
const { Coupon, User } = require('../models');
const { notifyUser } = require('./notify');

const live = () => ({ isActive: true, $or: [{ validUntil: null }, { validUntil: { $gt: new Date() } }] });

/** Rider's progress numbers used to unlock coupons. */
async function progressOf(riderId) {
  const [me, friends] = await Promise.all([
    User.findById(riderId).select('totalRides').lean(),
    User.countDocuments({ referredBy: riderId, role: 'RIDER', referralState: 'REWARDED' }),
  ]);
  return { RIDES: me?.totalRides || 0, REFERRALS: friends, FREE: 0 };
}

/** Coupons for the rider screen: code only when unlocked. */
async function listForRider(riderId) {
  const [items, prog] = await Promise.all([Coupon.find(live()).sort({ sortOrder: 1, createdAt: -1 }).lean(), progressOf(riderId)]);
  return items.map((c) => {
    const have = prog[c.unlockType] || 0;
    const unlocked = c.unlockType === 'FREE' || have >= c.unlockCount;
    return {
      _id: c._id,
      partner: c.partner,
      title: c.title,
      details: c.details,
      unlockType: c.unlockType,
      unlockCount: c.unlockCount,
      progress: Math.min(have, c.unlockCount),
      validUntil: c.validUntil,
      unlocked,
      code: unlocked ? c.code : null,
    };
  });
}

/** The rider just reached `count` rides / friends: tell them about coupons unlocked exactly now. */
async function notifyUnlocked(riderId, type, count) {
  const items = await Coupon.find({ ...live(), unlockType: type, unlockCount: count }).lean();
  for (const c of items) {
    await notifyUser(riderId, {
      type: 'COUPON_UNLOCKED',
      en: [`🎁 Coupon unlocked: ${c.partner}`, `${c.title}. Open Refer & Rewards to see the code.`],
      bn: [`🎁 কুপন আনলক: ${c.partner}`, `${c.title}। কোড দেখতে "রেফার ও পুরস্কার" খুলুন।`],
    });
  }
}

module.exports = { listForRider, notifyUnlocked };
