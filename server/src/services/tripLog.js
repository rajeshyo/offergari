/**
 * Trip ledger: driver earnings reports and admin daily figures.
 * See models/TripLog.js for why it exists alongside Ride.
 */
const { Ride, TripLog } = require('../models');

const IST_MS = 330 * 60 * 1000;

/** 'YYYY-MM-DD' of a date in Kolkata time. */
function istDay(d = new Date()) {
  return new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
}

/** Shift a 'YYYY-MM-DD' by n days. */
function addDays(day, n) {
  const t = new Date(day + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Monday of the week containing `day`. */
function weekStart(day) {
  const dow = new Date(day + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

function rowFor(ride) {
  const at = ride.status === 'COMPLETED' ? ride.completedAt : ride.cancelledAt;
  const when = at || ride.updatedAt || new Date();
  return {
    rideId: ride._id,
    driverId: ride.driverId || null,
    riderId: ride.riderId,
    status: ride.status,
    cancelledBy: ride.cancelledBy || null,
    fare: ride.status === 'COMPLETED' ? ride.finalAgreedFare ?? ride.offeredFare ?? 0 : 0,
    paymentMode: ride.paymentMode || 'CASH',
    distanceKm: ride.distanceKm || 0,
    vehicleType: ride.vehicleType,
    serviceType: ride.serviceType,
    day: istDay(when),
    at: when,
  };
}

/** Record a finished ride. Safe to call twice for the same ride. Never throws. */
async function record(ride) {
  if (!ride || !['COMPLETED', 'CANCELLED'].includes(ride.status)) return;
  try {
    await TripLog.updateOne({ rideId: ride._id }, { $setOnInsert: rowFor(ride) }, { upsert: true });
  } catch (e) {
    if (e.code !== 11000) console.warn('[triplog] record failed', e.message);
  }
}

/** Add ledger rows for finished rides that don't have one yet (rides from before the ledger existed). */
async function backfill() {
  let added = 0;
  const cursor = Ride.find({ status: { $in: ['COMPLETED', 'CANCELLED'] } })
    .select('riderId driverId status cancelledBy finalAgreedFare offeredFare paymentMode distanceKm vehicleType serviceType completedAt cancelledAt updatedAt')
    .lean()
    .cursor();
  for await (const ride of cursor) {
    const r = await TripLog.updateOne({ rideId: ride._id }, { $setOnInsert: rowFor(ride) }, { upsert: true }).catch(() => null);
    if (r?.upsertedCount) added++;
  }
  if (added) console.log(`[triplog] backfilled ${added} finished rides`);
  return added;
}

const sumGroup = { trips: { $sum: 1 }, amount: { $sum: '$fare' }, km: { $sum: '$distanceKm' } };
const pick = (g) => ({ trips: g?.trips || 0, amount: g?.amount || 0, km: Math.round((g?.km || 0) * 10) / 10 });

/** Driver earnings: today / this week / this month / last 30 days, plus cash vs UPI this month. */
async function driverEarnings(driverId) {
  const today = istDay();
  const week = weekStart(today);
  const month = today.slice(0, 8) + '01';
  const from30 = addDays(today, -29);
  const from = [week, month, from30].sort()[0];

  const days = await TripLog.aggregate([
    { $match: { driverId, status: 'COMPLETED', day: { $gte: from } } },
    { $group: { _id: { day: '$day', pay: '$paymentMode' }, ...sumGroup } },
  ]);
  const total = (fromDay) => {
    const rows = days.filter((d) => d._id.day >= fromDay);
    return pick({ trips: rows.reduce((a, r) => a + r.trips, 0), amount: rows.reduce((a, r) => a + r.amount, 0), km: rows.reduce((a, r) => a + r.km, 0) });
  };
  const monthRows = days.filter((d) => d._id.day >= month);
  const byPay = (p) => monthRows.filter((r) => (p === 'UPI' ? r._id.pay === 'UPI' : r._id.pay !== 'UPI')).reduce((a, r) => a + r.amount, 0);

  const last30 = [];
  for (let i = 29; i >= 0; i--) {
    const day = addDays(today, -i);
    const rows = days.filter((d) => d._id.day === day);
    last30.push({ day, trips: rows.reduce((a, r) => a + r.trips, 0), amount: rows.reduce((a, r) => a + r.amount, 0) });
  }
  const [all] = await TripLog.aggregate([{ $match: { driverId, status: 'COMPLETED' } }, { $group: { _id: null, ...sumGroup } }]);

  return {
    today: total(today),
    week: total(week),
    month: { ...total(month), cash: byPay('CASH'), upi: byPay('UPI') },
    allTime: pick(all), // ledger keeps ~13 months
    last30,
    since: { week, month },
  };
}

/** Admin dashboard: today vs yesterday and the last 7 days. */
async function adminSummary() {
  const today = istDay();
  const yesterday = addDays(today, -1);
  const from7 = addDays(today, -6);
  const rows = await TripLog.aggregate([
    { $match: { day: { $gte: from7 } } },
    {
      $group: {
        _id: { day: '$day', status: '$status', by: '$cancelledBy' },
        trips: { $sum: 1 },
        amount: { $sum: '$fare' },
      },
    },
  ]);
  const dayStats = (day) => {
    const r = rows.filter((x) => x._id.day === day);
    const done = r.filter((x) => x._id.status === 'COMPLETED');
    const cancelled = r.filter((x) => x._id.status === 'CANCELLED' && x._id.by !== 'SYSTEM');
    return {
      day,
      completed: done.reduce((a, x) => a + x.trips, 0),
      revenue: done.reduce((a, x) => a + x.amount, 0),
      cancelled: cancelled.reduce((a, x) => a + x.trips, 0),
    };
  };
  const last7 = [];
  for (let i = 6; i >= 0; i--) last7.push(dayStats(addDays(today, -i)));
  return { today: dayStats(today), yesterday: dayStats(yesterday), last7 };
}

module.exports = { record, backfill, driverEarnings, adminSummary, istDay, addDays, weekStart };
