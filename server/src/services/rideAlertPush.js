/**
 * Builds the data-only FCM message for a driver's incoming ride request.
 * The Android app (RideAlertMessagingService) turns it into a full-screen, ringing
 * notification with every detail, in the driver's chosen language (en / bn).
 * All values are strings (FCM rule).
 */

const VEHICLES = {
  BIKE: ['Bike', 'বাইক', '🏍️'],
  E_BIKE: ['E-Bike', 'ইলেকট্রিক বাইক', '🛵'],
  TOTO_SHARING: ['Toto Sharing', 'টোটো শেয়ার', '🛺'],
  TOTO_PERSONAL: ['Toto Reserve', 'টোটো রিজার্ভ', '🛺'],
  AUTO: ['Auto', 'অটো', '🛺'],
  CAB: ['Cab Non AC', 'ক্যাব নন-এসি', '🚕'],
  CAB_AC: ['Cab AC', 'ক্যাব এসি', '🚖'],
  CAB_XL: ['Cab XL', 'ক্যাব XL', '🚙'],
  TOTO_GOODS: ['Toto Goods', 'মাল টোটো', '📦'],
  MARUTI_FULL: ['Maruti Van', 'মারুতি ভ্যান', '🚐'],
  MOTORVAN_FULL: ['Motor Van', 'মোটর ভ্যান', '🚚'],
};

const ZONES_BN = {
  Airport: 'এয়ারপোর্ট', Baguiati: 'বাগুইআটি', Behala: 'বেহালা', 'Central Kolkata': 'মধ্য কলকাতা',
  'Chinar Park': 'চিনার পার্ক', 'Dum Dum': 'দমদম', 'EM Bypass': 'ইএম বাইপাস', 'East Kolkata': 'পূর্ব কলকাতা',
  Garia: 'গড়িয়া', Ghuni: 'ঘুনি', Howrah: 'হাওড়া', Jadavpur: 'যাদবপুর', 'Lake Town': 'লেক টাউন',
  'Newtown Action Area I': 'নিউটাউন অ্যাকশন এরিয়া ১', 'Newtown Action Area II': 'নিউটাউন অ্যাকশন এরিয়া ২',
  'Newtown Action Area III': 'নিউটাউন অ্যাকশন এরিয়া ৩', 'Newtown CBD': 'নিউটাউন সিবিডি',
  'North 24 Parganas': 'উত্তর ২৪ পরগনা', 'North Kolkata': 'উত্তর কলকাতা', Rajarhat: 'রাজারহাট',
  'Salt Lake': 'সল্টলেক', Sealdah: 'শিয়ালদহ', 'South Kolkata': 'দক্ষিণ কলকাতা', Tollygunge: 'টালিগঞ্জ',
};

const ITEMS = {
  DOCUMENTS: ['Documents', 'কাগজপত্র'], FOOD: ['Food', 'খাবার'], CLOTHES: ['Clothes', 'জামাকাপড়'],
  ELECTRONICS: ['Electronics', 'ইলেকট্রনিক্স'], MEDICINE: ['Medicine', 'ওষুধ'], OTHER: ['Other', 'অন্যান্য'],
};

const PAY = { CASH: ['Cash', 'নগদ'], UPI: ['UPI', 'UPI'], UPI_DIRECT: ['Direct UPI', 'সরাসরি UPI'] };

const s = (v) => (v === null || v === undefined ? '' : String(v));

function timeText(d, lang) {
  const t = new Date(d);
  const ist = new Date(t.getTime() + 330 * 60000); // Kolkata time, independent of server TZ
  const h = ist.getUTCHours();
  const m = String(ist.getUTCMinutes()).padStart(2, '0');
  const day = ist.getUTCDate();
  const mon = ist.getUTCMonth();
  const en = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const bn = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
  if (lang === 'bn') {
    const part = h >= 4 && h < 12 ? 'সকাল' : h >= 12 && h < 16 ? 'দুপুর' : h >= 16 && h < 19 ? 'বিকেল' : 'রাত';
    return `${day} ${bn[mon]}, ${part} ${h % 12 || 12}:${m}`;
  }
  return `${day} ${en[mon]}, ${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

/** @param p alertPayload() from dispatch.js */
function rideAlertData(p) {
  const v = VEHICLES[p.vehicleType] || [p.vehicleType, p.vehicleType, '🚖'];
  const parcel = p.serviceType === 'PARCEL';
  const zoneBn = (z) => ZONES_BN[z] || z || '';
  const pay = PAY[p.paymentMode] || [s(p.paymentMode), s(p.paymentMode)];
  const item = p.parcel ? ITEMS[p.parcel.itemType] || ITEMS.OTHER : null;

  const build = (lang) => {
    const en = lang === 'en';
    const L = (a, b) => (en ? a : b);
    const pickup = en ? p.pickup?.name : p.pickup?.bnName || p.pickup?.name;
    const drop = en ? p.drop?.name : p.drop?.bnName || p.drop?.name;
    const pz = en ? p.pickup?.zone : zoneBn(p.pickup?.zone);
    const dz = en ? p.drop?.zone : zoneBn(p.drop?.zone);
    const vehicle = en ? v[0] : v[1];
    const out = p.tripType === 'OUTSTATION';
    const kind = parcel ? L('New parcel', 'নতুন পার্সেল') : out ? L('Outstation trip', 'আউটস্টেশন ট্রিপ') : L('New ride', 'নতুন রাইড');
    const lines = [
      `🟢 ${L('Pickup', 'পিকআপ')}: ${pickup}${pz ? ` (${pz})` : ''}`,
      `🔴 ${L('Drop', 'ড্রপ')}: ${drop}${dz ? ` (${dz})` : ''}`,
      p.distanceToPickupKm != null ? `📍 ${L('Pickup is', 'পিকআপ')} ${p.distanceToPickupKm} ${L('km away', 'কিমি দূরে')}` : '',
      p.distanceKm ? `🛣️ ${L('Trip', 'যাত্রা')}: ${p.distanceKm} ${L('km', 'কিমি')}` : '',
      `${v[2]} ${vehicle} • 💳 ${en ? pay[0] : pay[1]}`,
      `👤 ${p.riderName} • ⭐ ${Number(p.riderRating || 5).toFixed(1)}${p.riderVip ? ' • 👑 VIP' : ''}`,
      item ? `📦 ${en ? item[0] : item[1]}${p.parcel.description ? `: ${p.parcel.description}` : ''}` : '',
      out
        ? `🛣️ ${p.outstation?.roundTrip ? L('Round trip', 'যাওয়া-আসা') + (p.outstation.returnAt ? ` • ${L('return', 'ফেরা')} ${timeText(p.outstation.returnAt, lang)}` : '') : L('One way', 'এক দিকে')}`
        : '',
      p.scheduledAt ? `🗓️ ${L('Scheduled', 'নির্ধারিত সময়')}: ${timeText(p.scheduledAt, lang)}` : '',
      p.landmarkNote ? `📝 ${p.landmarkNote}` : '',
      p.isNightSurge ? L('🌙 Night fare', '🌙 রাতের ভাড়া') : '',
    ].filter(Boolean);
    return {
      title: `${p.riderVip ? '👑 VIP • ' : ''}${v[2]} ${kind} • ₹${p.offeredFare}`,
      body: `${pickup} → ${drop}`,
      big: lines.join('\n'),
      kind,
      pickup: s(pickup),
      pickupZone: s(pz),
      drop: s(drop),
      dropZone: s(dz),
      vehicle: `${v[2]} ${vehicle}`,
      pay: en ? pay[0] : pay[1],
      extra: lines.slice(2).join('\n'),
    };
  };

  const en = build('en');
  const bn = build('bn');
  const out = { type: 'RIDE_ALERT', rideId: s(p.rideId), fare: s(p.offeredFare), expiresAt: s(new Date(p.alertExpiresAt).getTime()) };
  for (const [k, val] of Object.entries(en)) out[`${k}_en`] = s(val);
  for (const [k, val] of Object.entries(bn)) out[`${k}_bn`] = s(val);
  return out;
}

module.exports = { rideAlertData };
