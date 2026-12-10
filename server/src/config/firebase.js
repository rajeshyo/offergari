/**
 * Firebase Admin SDK bootstrap. Without credentials the server still runs;
 * push notifications are skipped and Socket.IO keeps working.
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

let messaging = null;

function initFirebase() {
  try {
    let creds = null;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      creds = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      const p = path.resolve(process.cwd(), process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
      if (fs.existsSync(p)) creds = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    if (!creds) {
      console.warn('[fcm] no Firebase credentials found - push notifications disabled');
      return;
    }
    admin.initializeApp({ credential: admin.credential.cert(creds) });
    messaging = admin.messaging();
    console.log('[fcm] Firebase Admin initialised');
  } catch (err) {
    console.error('[fcm] init failed:', err.message);
  }
}

const getMessaging = () => messaging;

module.exports = { initFirebase, getMessaging };
