const crypto = require('crypto');
const ScratchCard = require('../models/ScratchCard');

const SCRATCH_LIFETIME_MS = 48 * 60 * 60 * 1000;
const roundTo5 = (amount) => Math.ceil(amount / 5) * 5;

/** Display-only discount anchor; the member fare remains the driver's full agreed fare. */
function standardMeterFare(memberFare, percent) {
  if (!percent || percent <= 0 || percent >= 100) return memberFare;
  return Math.max(memberFare, roundTo5(memberFare / (1 - percent / 100)));
}

function welcomePercent(distanceKm) {
  return distanceKm <= 5 ? 15 : 20;
}

async function availableForRider(riderId, completedTrips, distanceKm) {
  if (completedTrips < 3) {
    return { code: 'WELCOME20', percent: welcomePercent(distanceKm), expiresAt: null, cardId: null };
  }
  const card = await ScratchCard.findOne({
    riderId,
    status: 'REVEALED',
    expiresAt: { $gt: new Date() },
  }).sort({ revealedAt: -1 });
  return card
    ? { code: card.code, percent: card.percent, expiresAt: card.expiresAt, cardId: card._id }
    : null;
}

async function attachToRide(riderId, completedTrips, ride) {
  let promo;
  if (completedTrips < 3) {
    promo = { code: 'WELCOME20', percent: welcomePercent(ride.distanceKm), expiresAt: null };
  } else {
    const card = await ScratchCard.findOneAndUpdate(
      { riderId, status: 'REVEALED', expiresAt: { $gt: new Date() } },
      { $set: { status: 'USED', usedAt: new Date(), usedRideId: ride._id } },
      { new: true, sort: { revealedAt: -1 } }
    );
    if (card) promo = { code: card.code, percent: card.percent, expiresAt: card.expiresAt };
  }
  if (!promo) return null;

  Object.assign(ride, {
    promoCode: promo.code,
    promoPercent: promo.percent,
    promoExpiresAt: promo.expiresAt,
    memberPromoFare: ride.offeredFare,
    standardMeterFare: standardMeterFare(ride.offeredFare, promo.percent),
  });
  await ride.save();
  return promo;
}

async function issueScratchCard(ride) {
  return ScratchCard.findOneAndUpdate(
    { rideId: ride._id },
    {
      $setOnInsert: {
        riderId: ride.riderId,
        rideId: ride._id,
        code: `OG${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
        percent: 20 + crypto.randomInt(0, 11),
        status: 'READY',
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

async function scratchForRide(riderId, rideId) {
  return ScratchCard.findOne({ riderId, rideId });
}

async function revealScratchCard(riderId, rideId) {
  const card = await ScratchCard.findOne({ riderId, rideId });
  if (!card) return null;
  const now = new Date();
  if (card.status === 'READY') {
    card.status = 'REVEALED';
    card.revealedAt = now;
    card.expiresAt = new Date(now.getTime() + SCRATCH_LIFETIME_MS);
    await card.save();
  }
  if (card.status === 'REVEALED' && card.expiresAt <= now) return { expired: true };
  if (card.status === 'USED') return { used: true };
  return card;
}

function publicScratchCard(card) {
  if (!card) return null;
  return {
    percent: card.percent,
    revealed: card.status !== 'READY',
    code: card.status === 'READY' ? null : card.code,
    expiresAt: card.expiresAt,
    status: card.status,
  };
}

module.exports = {
  availableForRider,
  attachToRide,
  issueScratchCard,
  scratchForRide,
  revealScratchCard,
  publicScratchCard,
  standardMeterFare,
  welcomePercent,
  SCRATCH_LIFETIME_MS,
};
