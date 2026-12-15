/**
 * Browser push notifications for the website (/web): the standard Web Push protocol
 * (no Firebase needed). VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY if set,
 * otherwise they are generated once and kept in the database (Setting key "web-push"),
 * so the keys survive restarts and redeploys.
 * The Android app keeps using Firebase (services/notify.js).
 */
const webpush = require('web-push');
const { Setting, User } = require('../models');

const SUBJECT = 'https://offergari.onrender.com';
const MAX_SUBS = 5; // devices / browsers per user
let keysPromise = null;

function keys() {
  if (!keysPromise) {
    keysPromise = (async () => {
      let pub = process.env.VAPID_PUBLIC_KEY;
      let priv = process.env.VAPID_PRIVATE_KEY;
      if (!pub || !priv) {
        const s = await Setting.findOne({ key: 'web-push' }).lean();
        if (s?.webPush?.publicKey && s.webPush.privateKey) {
          ({ publicKey: pub, privateKey: priv } = s.webPush);
        } else {
          const k = webpush.generateVAPIDKeys();
          // Two servers starting together: keep whichever was saved first.
          await Setting.updateOne(
            { key: 'web-push', 'webPush.publicKey': { $exists: false } },
            { $set: { key: 'web-push', webPush: { publicKey: k.publicKey, privateKey: k.privateKey } } },
            { upsert: true }
          ).catch(() => null);
          const saved = await Setting.findOne({ key: 'web-push' }).lean();
          ({ publicKey: pub, privateKey: priv } = saved.webPush);
        }
      }
      webpush.setVapidDetails(SUBJECT, pub, priv);
      return { publicKey: pub };
    })();
    keysPromise.catch(() => (keysPromise = null));
  }
  return keysPromise;
}

async function publicKey() {
  return (await keys()).publicKey;
}

/** Save a browser's subscription for this user (newest first, max 5). */
async function subscribe(userId, sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) {
    return false;
  }
  const entry = { endpoint: sub.endpoint.slice(0, 1000), keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, at: new Date() };
  // The same browser may belong to only one account at a time.
  await User.updateMany({ _id: { $ne: userId }, 'webPushSubs.endpoint': entry.endpoint }, { $pull: { webPushSubs: { endpoint: entry.endpoint } } });
  await User.updateOne({ _id: userId }, { $pull: { webPushSubs: { endpoint: entry.endpoint } } });
  await User.updateOne({ _id: userId }, { $push: { webPushSubs: { $each: [entry], $position: 0, $slice: MAX_SUBS } } });
  return true;
}

async function unsubscribe(userId, endpoint) {
  await User.updateOne({ _id: userId }, { $pull: { webPushSubs: { endpoint: String(endpoint || '') } } });
}

/** Drop every browser subscription of a user (logout / logged in elsewhere). */
async function clearAll(userId) {
  await User.updateOne({ _id: userId }, { $unset: { webPushSubs: 1 } });
}

/**
 * Send { title, body, url?, tag?, data? } to every browser of the user. Never throws.
 * @returns number of browsers it was delivered to
 */
async function send(userOrId, payload) {
  try {
    const id = userOrId?._id || userOrId;
    if (!id) return 0;
    const u = await User.findById(id).select('+webPushSubs').lean();
    const subs = u?.webPushSubs || [];
    if (!subs.length) return 0;
    await keys();
    const body = JSON.stringify(payload);
    let ok = 0;
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: payload.ttlSec || 3600, urgency: 'high' });
          ok++;
        } catch (err) {
          // Gone / expired / unsubscribed in the browser: forget it.
          if ([401, 403, 404, 410].includes(err?.statusCode)) await unsubscribe(id, s.endpoint);
          else console.warn('[web-push] send failed:', err?.statusCode || err?.message);
        }
      })
    );
    return ok;
  } catch (err) {
    console.warn('[web-push]', err?.message);
    return 0;
  }
}

module.exports = { publicKey, subscribe, unsubscribe, clearAll, send };
