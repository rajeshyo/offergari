const test = require('node:test');
const assert = require('node:assert/strict');

const config = require('../src/config');
const dispatch = require('../src/services/dispatch');
const promotions = require('../src/services/promotions');

test('dispatch uses the exact three wave radii and IST night boundary', () => {
  assert.deepStrictEqual(config.searchWaves.map(({ km, fromSec }) => [km, fromSec]), [
    [0.5, 0],
    [1.2, 13],
    [3, 26],
  ]);
  assert.equal(config.searchWaves[1].fuelBonus, 10);

  const radius = (wave, dispatchedAt) => dispatch.searchRadiusKm({ wave, dispatchedAt: new Date(dispatchedAt) });
  assert.equal(radius(0, '2026-01-01T16:31:00Z'), 0.5);
  assert.equal(radius(1, '2026-01-01T16:31:00Z'), 1.2);
  assert.equal(radius(2, '2026-01-01T16:30:00Z'), 3);
  assert.equal(radius(2, '2026-01-01T16:31:00Z'), 5);
  assert.equal(radius(2, '2026-01-01T23:29:00Z'), 5);
  assert.equal(radius(2, '2026-01-01T23:30:00Z'), 3);
});

test('promo display anchors preserve the driver fare and use realistic short/long ride buffers', () => {
  assert.equal(promotions.welcomePercent(5), 15);
  assert.equal(promotions.welcomePercent(5.1), 20);
  assert.equal(promotions.standardMeterFare(50, 15), 60);
  assert.equal(promotions.standardMeterFare(240, 20), 300);
  assert.equal(promotions.standardMeterFare(240, 25), 320);
});
