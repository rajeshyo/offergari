/**
 * Refer & Earn, partner coupons and browser push subscriptions.
 *   GET  /api/push/web-key          (public)  VAPID public key for the website
 *   POST /api/push/web-subscribe    (auth)    save this browser's push subscription
 *   POST /api/push/web-unsubscribe  (auth)
 *   POST /api/push/web-test         (auth)    send a test notification to my browsers
 *   GET  /api/referrals/me          (auth)    my code, rules, progress and friends
 *   GET  /api/coupons               (rider)   partner coupons with unlock progress
 */
const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const webPush = require('../services/webPush');
const referrals = require('../services/referrals');
const coupons = require('../services/coupons');

const push = express.Router();
push.get('/web-key', async (_req, res) => {
  res.json({ publicKey: await webPush.publicKey() });
});
push.post('/web-subscribe', requireAuth, async (req, res) => {
  const ok = await webPush.subscribe(req.user._id, req.body?.subscription || req.body);
  if (!ok) throw new HttpError(400, 'Invalid push subscription');
  res.json({ ok: true });
});
push.post('/web-unsubscribe', requireAuth, async (req, res) => {
  await webPush.unsubscribe(req.user._id, req.body?.endpoint);
  res.json({ ok: true });
});
push.post('/web-test', requireAuth, async (req, res) => {
  const bn = req.user.lang === 'bn';
  const sent = await webPush.send(req.user, {
    title: bn ? '🔔 নোটিফিকেশন চালু আছে' : '🔔 Notifications are on',
    body: bn ? 'রাইড ও অফারের খবর এখানে পাবেন।' : 'You will get ride and offer updates here.',
    tag: 'test',
  });
  res.json({ sent });
});

const refs = express.Router();
refs.get('/me', requireAuth, async (req, res) => {
  res.json(await referrals.summary(req.user));
});

const coup = express.Router();
coup.get('/', requireAuth, requireRole('RIDER'), async (req, res) => {
  res.json({ coupons: await coupons.listForRider(req.user._id) });
});
/** POST /api/coupons/:id/use — show a 5-ride-streak voucher at the shop (uses one). */
coup.post('/:id/use', requireAuth, requireRole('RIDER'), async (req, res) => {
  if (!require('mongoose').isValidObjectId(req.params.id)) throw new HttpError(404, 'Voucher not found');
  res.json(await coupons.useVoucher(req.user._id, req.params.id));
});

module.exports = { push, refs, coup };
