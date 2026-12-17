/** Partner coupons for riders (see models/Coupon.js). */
const { Coupon, CouponUse, User } = require('../models');
const { HttpError } = require('../utils/errors');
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
  const [items, prog, uses] = await Promise.all([
    Coupon.find(live()).sort({ sortOrder: 1, createdAt: -1 }).lean(),
    progressOf(riderId),
    CouponUse.find({ riderId }).sort({ createdAt: -1 }).lean(),
  ]);
  return items.map((c) => {
    const have = prog[c.unlockType] || 0;
    if (isRepeat(c)) {
      // 5-ride streak: one voucher for every N rides, each used once.
      const n = Math.max(1, c.unlockCount);
      const mine = uses.filter((u) => String(u.couponId) === String(c._id));
      const available = Math.max(0, Math.floor(have / n) - mine.length);
      return {
        _id: c._id,
        partner: c.partner,
        title: c.title,
        details: c.details,
        unlockType: c.unlockType,
        unlockCount: n,
        repeat: true,
        progress: have % n,
        available,
        usedCount: mine.length,
        lastUsedAt: mine[0]?.createdAt || null,
        validUntil: c.validUntil,
        unlocked: available > 0,
        code: available > 0 || mine.length ? c.code : null,
      };
    }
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
const isRepeat = (c) => c.repeat && c.unlockType === 'RIDES';

async function notifyUnlocked(riderId, type, count) {
  const all = await Coupon.find({ ...live(), unlockType: type }).lean();
  const items = all.filter((c) => (isRepeat(c) ? count > 0 && count % Math.max(1, c.unlockCount) === 0 : c.unlockCount === count));
  for (const c of items) {
    await notifyUser(riderId, {
      type: 'COUPON_UNLOCKED',
      en: [`🎁 Coupon unlocked: ${c.partner}`, `${c.title}. Open Refer & Rewards to see the code.`],
      bn: [`🎁 কুপন আনলক: ${c.partner}`, `${c.title}। কোড দেখতে "রেফার ও পুরস্কার" খুলুন।`],
    });
  }
}

/** Rider shows a repeating voucher at the shop: uses one of the vouchers earned. */
async function useVoucher(riderId, couponId) {
  const c = await Coupon.findOne({ _id: couponId, ...live() }).lean();
  if (!c || !isRepeat(c)) throw new HttpError(404, 'Voucher not found');
  const prog = await progressOf(riderId);
  const used = await CouponUse.countDocuments({ couponId: c._id, riderId });
  if (Math.floor(prog.RIDES / Math.max(1, c.unlockCount)) - used <= 0) {
    throw new HttpError(409, `Complete ${c.unlockCount - (prog.RIDES % Math.max(1, c.unlockCount))} more rides to unlock the next voucher`, 'NOT_UNLOCKED');
  }
  const u = await CouponUse.create({ couponId: c._id, riderId });
  return { code: c.code, usedAt: u.createdAt };
}

module.exports = { listForRider, notifyUnlocked, useVoucher };
