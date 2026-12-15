/**
 * Referral codes (a code, not a link). A driver's code works for new drivers, a rider's code for
 * new riders. Rewards are given once per friend, when the friend is real:
 *
 *  Drivers: friend's documents approved by admin AND friend completed 3 trips
 *           -> referrer +3 free pass days; 7 such friends in one month (IST) -> +7 bonus days.
 *  Riders:  friend completed their first trip
 *           -> every 2 friends: 1 free late-cancellation (no ₹30 fee)
 *           -> every 3 friends: VIP Rider for 30 days (highlighted on driver screens)
 *           -> partner coupons unlock by number of friends (services/coupons.js)
 */
const crypto = require('crypto');
const { User } = require('../models');
const { HttpError } = require('../utils/errors');
const passes = require('./passes');
const { notifyUser } = require('./notify');

const DRIVER_DAYS_PER_FRIEND = 3;
const DRIVER_TRIPS_NEEDED = 3;
const DRIVER_MONTH_TARGET = 7;
const DRIVER_MONTH_BONUS_DAYS = 7;
const RIDER_TRIPS_NEEDED = 1;
const RIDER_WAIVER_EVERY = 2;
const RIDER_VIP_EVERY = 3;
const RIDER_VIP_DAYS = 30;

const RULES = {
  DRIVER: { daysPerFriend: DRIVER_DAYS_PER_FRIEND, tripsNeeded: DRIVER_TRIPS_NEEDED, monthTarget: DRIVER_MONTH_TARGET, monthBonusDays: DRIVER_MONTH_BONUS_DAYS },
  RIDER: { tripsNeeded: RIDER_TRIPS_NEEDED, waiverEvery: RIDER_WAIVER_EVERY, vipEvery: RIDER_VIP_EVERY, vipDays: RIDER_VIP_DAYS },
};

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
function randomCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return s;
}

/** The user's code, created the first time it is needed. */
async function ensureCode(user) {
  if (user.referralCode) return user.referralCode;
  for (let i = 0; i < 8; i++) {
    const code = randomCode();
    try {
      const r = await User.updateOne({ _id: user._id, referralCode: { $exists: false } }, { $set: { referralCode: code } });
      if (r.modifiedCount) {
        user.referralCode = code;
        return code;
      }
      const fresh = await User.findById(user._id).select('referralCode');
      if (fresh?.referralCode) return (user.referralCode = fresh.referralCode);
    } catch (e) {
      if (e?.code !== 11000) throw e; // duplicate code: try another
    }
  }
  throw new HttpError(500, 'Could not create a referral code, try again');
}

/** Sign-up: validate an optional code. Returns the referrer or null. */
async function findReferrer(code, role) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  const ref = await User.findOne({ referralCode: c }).select('name role isBlocked fcmToken lang');
  if (!ref || ref.isBlocked) throw new HttpError(400, 'Referral code not found', 'BAD_REFERRAL');
  if (ref.role !== role) {
    throw new HttpError(400, role === 'DRIVER' ? 'Use a driver\'s referral code' : 'Use a passenger\'s referral code', 'BAD_REFERRAL');
  }
  return ref;
}

const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'A friend';

/** A friend just signed up with the code. */
function onJoined(referrer, friend) {
  const n = firstName(friend.name);
  if (friend.role === 'DRIVER') {
    return notifyUser(referrer, {
      type: 'REFERRAL_JOINED',
      en: [`🎉 ${n} joined with your code`, `You get +${DRIVER_DAYS_PER_FRIEND} free days when ${n} is approved and completes ${DRIVER_TRIPS_NEEDED} trips.`],
      bn: [`🎉 ${n} আপনার কোডে যোগ দিয়েছেন`, `${n} অনুমোদিত হয়ে ${DRIVER_TRIPS_NEEDED}টি ট্রিপ করলেই আপনি +${DRIVER_DAYS_PER_FRIEND} দিন ফ্রি পাবেন।`],
    });
  }
  return notifyUser(referrer, {
    type: 'REFERRAL_JOINED',
    en: [`🎉 ${n} joined with your code`, `It counts for your rewards after ${n}'s first ride.`],
    bn: [`🎉 ${n} আপনার কোডে যোগ দিয়েছেন`, `${n}-এর প্রথম রাইডের পর এটি আপনার পুরস্কারে গোনা হবে।`],
  });
}

/** Start of the current month in IST, and its 'YYYY-MM' key. */
function istMonth(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  const key = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
  const start = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60000);
  return { key, start };
}

/** Mark the friend rewarded exactly once (two triggers at the same time can't both win). */
async function claim(friendId) {
  return User.findOneAndUpdate(
    { _id: friendId, referralState: 'PENDING', referredBy: { $ne: null } },
    { $set: { referralState: 'REWARDED', referralRewardedAt: new Date() } },
    { new: true }
  );
}

/** Call after a driver is approved or completes a trip. */
async function checkDriver(driverId) {
  try {
    const d = await User.findById(driverId).select('name role partTime referredBy referralState isVerified totalRides');
    // Part-timers joined with a rider code: their reward comes from checkRider (first ride), not here.
    if (!d || d.role !== 'DRIVER' || d.partTime || d.referralState !== 'PENDING' || !d.referredBy) return false;
    if (!d.isVerified || (d.totalRides || 0) < DRIVER_TRIPS_NEEDED) return false;
    const friend = await claim(d._id);
    if (!friend) return false;
    const refId = friend.referredBy;
    await passes.extendDays(refId, DRIVER_DAYS_PER_FRIEND);
    const n = firstName(friend.name);
    await notifyUser(refId, {
      type: 'REFERRAL_REWARD',
      en: [`🎁 +${DRIVER_DAYS_PER_FRIEND} free days added`, `${n} is approved and completed ${DRIVER_TRIPS_NEEDED} trips. Thank you for referring!`],
      bn: [`🎁 +${DRIVER_DAYS_PER_FRIEND} দিন ফ্রি যোগ হয়েছে`, `${n} অনুমোদিত হয়ে ${DRIVER_TRIPS_NEEDED}টি ট্রিপ করেছেন। রেফার করার জন্য ধন্যবাদ!`],
    });
    // Monthly jackpot: 7 rewarded friends this month -> +7 days, once per month.
    const { key, start } = istMonth();
    const count = await User.countDocuments({ referredBy: refId, role: 'DRIVER', referralState: 'REWARDED', referralRewardedAt: { $gte: start } });
    if (count >= DRIVER_MONTH_TARGET) {
      const got = await User.updateOne({ _id: refId, referralBonusMonths: { $ne: key } }, { $push: { referralBonusMonths: key } });
      if (got.modifiedCount) {
        await passes.extendDays(refId, DRIVER_MONTH_BONUS_DAYS);
        await notifyUser(refId, {
          type: 'REFERRAL_BONUS',
          en: [`🏆 Monthly bonus: +${DRIVER_MONTH_BONUS_DAYS} days!`, `${DRIVER_MONTH_TARGET} friends joined and drove this month.`],
          bn: [`🏆 মাসিক বোনাস: +${DRIVER_MONTH_BONUS_DAYS} দিন!`, `এই মাসে ${DRIVER_MONTH_TARGET} জন বন্ধু যোগ দিয়ে গাড়ি চালিয়েছেন।`],
        });
      }
    }
    return true;
  } catch (err) {
    console.warn('[referral] driver', err?.message);
    return false;
  }
}

/** Call after a rider completes a trip. */
async function checkRider(riderId) {
  try {
    const r = await User.findById(riderId).select('name role referredBy referralState totalRides');
    if (!r || r.role !== 'RIDER' || r.referralState !== 'PENDING' || !r.referredBy) return false;
    if ((r.totalRides || 0) < RIDER_TRIPS_NEEDED) return false;
    const friend = await claim(r._id);
    if (!friend) return false;
    const refId = friend.referredBy;
    const n = firstName(friend.name);
    const total = await User.countDocuments({ referredBy: refId, role: 'RIDER', referralState: 'REWARDED' });
    const lines = { en: [], bn: [] };
    if (total % RIDER_WAIVER_EVERY === 0) {
      await User.updateOne({ _id: refId }, { $inc: { cancelWaivers: 1 } });
      lines.en.push('1 free late-cancellation added');
      lines.bn.push('১টি ফ্রি দেরিতে-বাতিল যোগ হয়েছে');
    }
    if (total % RIDER_VIP_EVERY === 0) {
      const ref = await User.findById(refId).select('vipUntil');
      const from = Math.max(Date.now(), ref?.vipUntil?.getTime() || 0);
      await User.updateOne({ _id: refId }, { $set: { vipUntil: new Date(from + RIDER_VIP_DAYS * 86400000) } });
      lines.en.push(`VIP Rider for ${RIDER_VIP_DAYS} days ⭐`);
      lines.bn.push(`${RIDER_VIP_DAYS} দিনের VIP রাইডার ⭐`);
    }
    await notifyUser(refId, {
      type: 'REFERRAL_REWARD',
      en: [`🎉 ${n} took their first ride`, lines.en.length ? `You earned: ${lines.en.join(' + ')}.` : `${total} friend(s) so far. Keep sharing your code!`],
      bn: [`🎉 ${n} প্রথম রাইড করেছেন`, lines.bn.length ? `আপনি পেলেন: ${lines.bn.join(' + ')}।` : `এখন পর্যন্ত ${total} জন বন্ধু। কোড শেয়ার করতে থাকুন!`],
    });
    require('./coupons').notifyUnlocked(refId, 'REFERRALS', total).catch(() => null);
    return true;
  } catch (err) {
    console.warn('[referral] rider', err?.message);
    return false;
  }
}

const isVip = (u) => !!u?.vipUntil && new Date(u.vipUntil).getTime() > Date.now();

/** "Refer & Earn" screen data for one user. */
async function summary(user) {
  const code = await ensureCode(user);
  const friends = await User.find({ referredBy: user._id })
    .select('name role isVerified verificationStatus totalRides referralState referralRewardedAt createdAt')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const rewarded = friends.filter((f) => f.referralState === 'REWARDED');
  const { start } = istMonth();
  const me = await User.findById(user._id).select('cancelWaivers vipUntil').lean();
  return {
    code,
    role: user.role,
    rules: RULES[user.role === 'DRIVER' ? 'DRIVER' : 'RIDER'],
    joined: friends.length,
    rewarded: rewarded.length,
    thisMonth: rewarded.filter((f) => f.referralRewardedAt && new Date(f.referralRewardedAt) >= start).length,
    cancelWaivers: me?.cancelWaivers || 0,
    vipUntil: isVip(me) ? me.vipUntil : null,
    friends: friends.map((f) => ({
      name: firstName(f.name),
      joinedAt: f.createdAt,
      state: f.referralState || 'PENDING',
      approved: f.role === 'DRIVER' ? !!f.isVerified : undefined,
      docs: f.role === 'DRIVER' ? (f.isVerified ? 'APPROVED' : f.verificationStatus) : undefined,
      trips: Math.min(f.totalRides || 0, f.role === 'DRIVER' ? DRIVER_TRIPS_NEEDED : RIDER_TRIPS_NEEDED),
      tripsNeeded: f.role === 'DRIVER' ? DRIVER_TRIPS_NEEDED : RIDER_TRIPS_NEEDED,
    })),
  };
}

module.exports = { RULES, ensureCode, findReferrer, onJoined, checkDriver, checkRider, summary, isVip, istMonth };
