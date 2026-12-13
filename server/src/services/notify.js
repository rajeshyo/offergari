/**
 * Firebase Cloud Messaging helper. Ride alerts are sent as high-priority
 * notification messages on the `ride_alerts_channel` Android channel so a
 * locked phone wakes up and rings with the custom sound.
 */
const { getMessaging } = require('../config/firebase');
const { User } = require('../models');

const ALERT_CHANNEL = 'ride_alerts_channel';
const ALERT_SOUND = 'ride_alert'; // android/app/src/main/res/raw/ride_alert.wav

/** FCM data values must be strings. */
const stringify = (data = {}) =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));

/**
 * @param {{_id:any, fcmToken?:string}} user
 * @param {{title?:string, body?:string, data?:object, urgent?:boolean, ttlSec?:number, dataOnly?:boolean, tag?:string}} msg
 *   tag: a newer notification with the same tag replaces the older one on the phone.
 */
async function sendPush(user, { title, body, data, urgent = false, ttlSec = 60, dataOnly = false, tag }) {
  const messaging = getMessaging();
  if (!messaging || !user?.fcmToken) return false;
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
          channelId: ALERT_CHANNEL,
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

module.exports = { sendPush, ALERT_CHANNEL, ALERT_SOUND };
