/**
 * Firebase Cloud Messaging helper. Ride alerts are sent as high-priority
 * notification messages on the `ride_alerts_channel` Android channel so a
 * locked phone wakes up and rings with the custom sound.
 */
const { getMessaging } = require('../config/firebase');
const { User } = require('../models');
const webPush = require('./webPush');

const ALERT_CHANNEL = 'ride_alerts_channel';
const APP_UPDATE_CHANNEL = 'app_updates_channel';
const APP_UPDATE_TOPIC = 'app_updates';
const ALERT_SOUND = 'ride_alert'; // android/app/src/main/res/raw/ride_alert.wav

/** FCM data values must be strings. */
const stringify = (data = {}) =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));

/**
 * @param {{_id:any, fcmToken?:string}} user
 * @param {{title?:string, body?:string, data?:object, urgent?:boolean, ttlSec?:number, dataOnly?:boolean, tag?:string}} msg
 *   tag: a newer notification with the same tag replaces the older one on the phone.
 */
async function sendPush(user, msg) {
  // Website users: the same message as a browser notification (no-op without a browser subscription).
  webPush.send(user, webPayload(user, msg)).catch(() => null);
  return sendFcm(user, msg);
}

/** Browser notification text: ride alerts carry their text in the data (in both languages). */
function webPayload(user, { title, body, data = {}, ttlSec = 60, tag, dataOnly }) {
  if (dataOnly && data.type === 'RIDE_ALERT') {
    const l = user?.lang === 'bn' ? 'bn' : 'en';
    return { title: data['title_' + l], body: data['body_' + l], tag: 'ride-' + data.rideId, ttlSec, type: 'RIDE_ALERT', renotify: true };
  }
  return { title, body, tag, ttlSec: Math.max(ttlSec, 60), type: data.type || '' };
}

async function sendFcm(user, { title, body, data, urgent = false, ttlSec = 60, dataOnly = false, tag }) {
  const messaging = getMessaging();
  if (!messaging) {
    console.warn('[fcm] unavailable; configure Firebase Admin credentials');
    return false;
  }
  if (!user?.fcmToken) {
    console.warn('[fcm] skipped push for a user without a registered token');
    return false;
  }
  try {
    if (dataOnly) {
      // The app draws this one itself (full-screen ringing ride request), even when it is closed.
      await messaging.send({ token: user.fcmToken, data: stringify(data), android: { priority: 'high', ttl: ttlSec * 1000 } });
      return true;
    }
    await messaging.send({
      token: user.fcmToken,
      notification: { title, body },
      data: stringify(data),
      android: {
        priority: 'high',
        ttl: ttlSec * 1000,
        notification: {
          channelId: data?.type === 'APP_UPDATE' ? APP_UPDATE_CHANNEL : ALERT_CHANNEL,
          sound: urgent ? ALERT_SOUND : 'default',
          priority: urgent ? 'max' : 'high',
          visibility: 'public',
          defaultVibrateTimings: true,
          ...(tag ? { tag } : {}),
        },
      },
    });
    return true;
  } catch (err) {
    const code = err?.errorInfo?.code || err.code;
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      await User.updateOne({ _id: user._id }, { $set: { fcmToken: '' } });
    } else {
      console.warn('[fcm] send failed:', code || err.message);
    }
    return false;
  }
}

async function subscribeAppUpdateTokens(tokens) {
  const messaging = getMessaging();
  if (!messaging) {
    console.warn('[fcm] app-update topic unavailable; configure Firebase Admin credentials');
    return false;
  }
  const unique = [...new Set((tokens || []).filter(Boolean))];
  let success = true;
  for (let i = 0; i < unique.length; i += 1000) {
    try {
      const result = await messaging.subscribeToTopic(unique.slice(i, i + 1000), APP_UPDATE_TOPIC);
      if (result.failureCount) {
        success = false;
        console.warn(`[fcm] app-update topic subscription failed for ${result.failureCount} token(s)`);
      }
    } catch (err) {
      success = false;
      console.warn('[fcm] app-update topic subscription failed:', err?.errorInfo?.code || err.message);
    }
  }
  return success;
}

async function syncAppUpdateToken(previousToken, token) {
  const messaging = getMessaging();
  if (!messaging) {
    console.warn('[fcm] token saved but app-update topic subscription is unavailable');
    return false;
  }
  if (previousToken && previousToken !== token) {
    try {
      await messaging.unsubscribeFromTopic(previousToken, APP_UPDATE_TOPIC);
    } catch (err) {
      console.warn('[fcm] old app-update token unsubscribe failed:', err?.errorInfo?.code || err.message);
    }
  }
  return subscribeAppUpdateTokens([token]);
}

async function sendAppUpdateTopic({ title, body, data, tag }) {
  const messaging = getMessaging();
  if (!messaging) return false;
  try {
    await messaging.send({
      topic: APP_UPDATE_TOPIC,
      notification: { title, body },
      data: stringify(data),
      android: {
        priority: 'high',
        notification: {
          channelId: APP_UPDATE_CHANNEL,
          sound: 'default',
          priority: 'high',
          visibility: 'public',
          ...(tag ? { tag } : {}),
        },
      },
    });
    return true;
  } catch (err) {
    console.warn('[fcm] app-update topic send failed:', err?.errorInfo?.code || err.message);
    return false;
  }
}

/**
 * A message for the user wherever they are: phone notification (Android app), browser notification
 * (website) and an in-app message if the app is open right now (socket event 'notify').
 * @param user a user document or id (fcmToken + lang are loaded if missing)
 * @param {{en:[string,string], bn:[string,string], type:string, data?:object, ttlSec?:number}} m title/body per language
 */
async function notifyUser(user, m) {
  try {
    const u = user?.fcmToken !== undefined && user?.lang ? user : await User.findById(user?._id || user).select('fcmToken lang role');
    if (!u) return;
    const [title, body] = u.lang === 'bn' && m.bn ? m.bn : m.en;
    const { emitToUser } = require('../sockets/io');
    emitToUser(u._id, 'notify', { title, body, type: m.type, data: m.data || {} });
    await sendPush(u, { title, body, data: { type: m.type, ...(m.data || {}) }, ttlSec: m.ttlSec || 86400, tag: m.type });
  } catch (err) {
    console.warn('[notify]', err?.message);
  }
}

module.exports = {
  sendPush,
  notifyUser,
  subscribeAppUpdateTokens,
  syncAppUpdateToken,
  sendAppUpdateTopic,
  ALERT_CHANNEL,
  APP_UPDATE_CHANNEL,
  ALERT_SOUND,
};
