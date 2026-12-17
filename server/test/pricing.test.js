const test = require('node:test');
const assert = require('node:assert');
const { haversineKm } = require('../src/utils/geo');
const { calculateFare, isNightSurge, istHour, minAllowedOffer, roadDistanceKm, estimateAll } = require('../src/utils/pricing');
const { parseCsv } = require('../src/utils/csv');

// 10:00 IST = 04:30 UTC (day), 20:00 IST = 14:30 UTC (night)
const DAY = new Date('2026-01-10T04:30:00Z');
const NIGHT = new Date('2026-01-10T14:30:00Z');

test('haversine: Axis Mall -> City Centre 2 is ~4.8 km straight line', () => {
  const d = haversineKm(22.5793, 88.4634, 22.6217, 88.4502);
  assert.ok(d > 4.5 && d < 5.1, `got ${d}`);
});

test('road distance applies the 1.25 detour factor', () => {
  const a = { lat: 22.5793, lng: 88.4634 };
  const b = { lat: 22.6217, lng: 88.4502 };
  const straight = haversineKm(a.lat, a.lng, b.lat, b.lng);
  assert.ok(Math.abs(roadDistanceKm(a, b) - straight * 1.25) < 0.01);
});

test('IST hour is timezone independent', () => {
  assert.strictEqual(istHour(new Date('2026-01-10T00:30:00Z')), 6);
  assert.strictEqual(istHour(new Date('2026-01-10T12:29:00Z')), 17);
  assert.strictEqual(istHour(new Date('2026-01-10T12:30:00Z')), 18);
});

test('night surge window is 18:00-06:00 IST', () => {
  assert.strictEqual(isNightSurge(DAY), false);
  assert.strictEqual(isNightSurge(NIGHT), true);
  assert.strictEqual(isNightSurge(new Date('2026-01-10T00:29:00Z')), true); // 05:59 IST
  assert.strictEqual(isNightSurge(new Date('2026-01-10T00:30:00Z')), false); // 06:00 IST
});

test('BIKE 5 km by day = 15 + 7*5 = 50', () => {
  const f = calculateFare('BIKE', 5, DAY);
  assert.strictEqual(f.recommendedFare, 50);
  assert.strictEqual(f.isNightSurge, false);
});

test('minimum fare applies for short trips', () => {
  assert.strictEqual(calculateFare('BIKE', 0.5, DAY).recommendedFare, 25);
  assert.strictEqual(calculateFare('MOTORVAN_FULL', 0.2, DAY).recommendedFare, 75);
  assert.strictEqual(calculateFare('TOTO_SHARING', 0.5, DAY).recommendedFare, 15);
});

test('night surge adds 20%', () => {
  // BIKE 5 km = 50 by day -> 60 at night
  assert.strictEqual(calculateFare('BIKE', 5, NIGHT).recommendedFare, 60);
  // minimum also surges: 25 -> 30
  assert.strictEqual(calculateFare('BIKE', 0.5, NIGHT).recommendedFare, 30);
});

test('AUTO is priced', () => {
  assert.strictEqual(calculateFare('AUTO', 3, DAY).recommendedFare, 60); // 25 + 33 = 58 -> 60
});

test('E_BIKE and CAB are priced', () => {
  assert.strictEqual(calculateFare('E_BIKE', 5, DAY).recommendedFare, 40); // 12 + 30 = 42 -> 40
  assert.strictEqual(calculateFare('E_BIKE', 0.5, DAY).recommendedFare, 20); // minimum
  assert.strictEqual(calculateFare('CAB', 5, DAY).recommendedFare, 120); // 50 + 70
  assert.strictEqual(calculateFare('CAB', 1, DAY).recommendedFare, 80); // minimum
  assert.strictEqual(calculateFare('CAB', 5, NIGHT).recommendedFare, 145); // 120 * 1.2 = 144 -> 145
});

test('Cab AC and Cab XL are priced above Cab Non AC', () => {
  assert.strictEqual(calculateFare('CAB_AC', 5, DAY).recommendedFare, 140); // 60 + 80
  assert.strictEqual(calculateFare('CAB_AC', 1, DAY).recommendedFare, 100); // minimum
  assert.strictEqual(calculateFare('CAB_XL', 5, DAY).recommendedFare, 180); // 80 + 100
  assert.strictEqual(calculateFare('CAB_XL', 1, DAY).recommendedFare, 130); // minimum
  const all = estimateAll({ lat: 22.5798, lng: 88.4638 }, { lat: 22.6207, lng: 88.4539 }, DAY);
  const fare = (t) => all.find((e) => e.vehicleType === t).recommendedFare;
  assert.ok(fare('CAB') < fare('CAB_AC') && fare('CAB_AC') < fare('CAB_XL'));
});

test('bid floor is 85% rounded up', () => {
  assert.strictEqual(minAllowedOffer(100), 85);
  assert.strictEqual(minAllowedOffer(50), 43);
});

test('unknown vehicle type throws', () => {
  assert.throws(() => calculateFare('HELICOPTER', 2));
});

test('csv parser handles quotes, commas and Bengali', () => {
  const rows = parseCsv('zone,name,bnName,lat,lng\r\n"Area, I","Gate ""A""",গেট,22.5,88.4\n');
  assert.deepStrictEqual(rows, [{ zone: 'Area, I', name: 'Gate "A"', bnname: 'গেট', lat: '22.5', lng: '88.4' }]);
});

test('outstation fares: per km, 50 km minimum, 250 km/day on round trips, 11 PM - 5 AM nights', () => {
  const { calculateOutstationFare, outstationNights } = require('../src/utils/pricing');
  assert.strictEqual(calculateOutstationFare('CAB', 100).recommendedFare, 1200); // 100 x 12
  assert.strictEqual(calculateOutstationFare('CAB_AC', 100).recommendedFare, 1400);
  assert.strictEqual(calculateOutstationFare('CAB_XL', 100).recommendedFare, 1800);
  assert.strictEqual(calculateOutstationFare('CAB', 30).recommendedFare, 600); // billed 50 km
  assert.strictEqual(calculateOutstationFare('CAB_AC', 100, { roundTrip: true, nights: 1 }).recommendedFare, 3800); // 250 km/day min x 14 + 300
  assert.strictEqual(calculateOutstationFare('CAB_AC', 200, { roundTrip: true, nights: 0, days: 1 }).recommendedFare, 5600); // 400 km x 14
  assert.strictEqual(calculateOutstationFare('CAB', 100, { roundTrip: true, nights: 1, days: 2 }).recommendedFare, 6300); // 500 km x 12 + 300
  assert.strictEqual(calculateOutstationFare('CAB', 100, { perKm: 13 }).recommendedFare, 1300, 'driver own rate');
  // a same-day round trip that ends after 11 PM IST counts one night
  assert.strictEqual(require('../src/utils/pricing').outstationNights(new Date('2026-12-20T10:00:00Z'), new Date('2026-12-20T18:00:00Z')), 1);
  assert.throws(() => calculateOutstationFare('BIKE', 100));
  const d = (s) => new Date(s);
  assert.strictEqual(outstationNights(d('2026-12-20T04:00:00Z'), d('2026-12-20T14:00:00Z')), 0); // same day
  assert.strictEqual(outstationNights(d('2026-12-20T04:00:00Z'), d('2026-12-22T10:00:00Z')), 2);
});
