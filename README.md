# OfferGari — Your Route • Your Fare

Hyper-local, inDrive-style ride bidding app for **Kolkata**. Riders name their fare, nearby drivers accept or counter, and the ride starts with a 4-digit PIN. There are no paid map APIs: landmarks are stored in MongoDB, distances use the Haversine formula, and drivers navigate with the free Google Maps app intent.

| Part | Stack | Folder |
|---|---|---|
| Mobile app (Rider + Driver in one APK) | Ionic 8 + Angular 21 (standalone) + Capacitor 8, native Android | [app/](app/) |
| API + realtime | Node.js, Express 5, Socket.IO 4, Mongoose 8, Firebase Admin (FCM) | [server/](server/) |
| Admin panel | Responsive vanilla HTML/JS (no build step) | [admin/](admin/) |

- Package ID: `in.offergadi.app`
- Domains: `api.offergadi.in` (API), `admin.offergadi.in` (admin)

---

## 1. Folder structure

```
OfferGari/
├── server/
│   ├── .env.example
│   ├── scripts/dev-memory.js          # zero-setup backend (in-memory MongoDB + seed data)
│   ├── src/
│   │   ├── index.js                   # HTTP + Socket.IO bootstrap, 90 s search-expiry sweeper
│   │   ├── app.js                     # Express app, CORS, helmet, routes, /admin static
│   │   ├── config/                    # env config, MongoDB, Firebase Admin
│   │   ├── models/                    # User, Landmark, Route, Ride, PassRequest
│   │   ├── utils/                     # geo (Haversine), pricing engine, CSV parser, errors
│   │   ├── services/
│   │   │   ├── rideService.js         # ride state machine: bid → accept → PIN → complete / cancel + penalty
│   │   │   ├── dispatch.js            # 3 km driver matching, Toto route matching, alert fan-out
│   │   │   └── notify.js              # FCM high-priority push (ride_alerts_channel)
│   │   ├── sockets/                   # Socket.IO gateway (JWT auth, all realtime events)
│   │   ├── routes/                    # auth, public lookups, rides, drivers, riders, admin
│   │   └── seed/                      # landmarks.csv, seed.js, createAdmin.js
│   └── test/                          # pricing unit tests + full end-to-end socket flow test
├── app/
│   ├── capacitor.config.ts            # appId in.offergadi.app, bundled www (no server.url)
│   ├── scripts/make-alert-sound.js    # generates ride_alert.wav (in-app + Android channel sound)
│   └── src/
│       ├── theme/variables.scss       # #111827 / #FACC15 / #FFFFFF theme
│       └── app/
│           ├── core/                  # api, auth, socket, push, location, i18n (EN/বাংলা), presence, alerts
│           ├── shared/                # logo, language toggle, countdown bar, landmark picker, UPI QR modal
│           └── pages/
│               ├── login/             # splash + role switcher + login/register + WhatsApp forgot password
│               ├── rider/home/        # pickup auto-detect, drop search, chips, vehicles, ₹5 offer, cash/UPI
│               ├── rider/bidding/     # 90 s search bar, +₹10 boost, live driver offers with 20 s timers
│               ├── rider/active/      # PIN banner, driver card, call/WhatsApp/SOS, tracker, UPI QR on finish
│               ├── driver/dashboard/  # online toggle, pass banner + UPI recharge, stats, Toto route, fees owed
│               ├── driver/incoming-alert/  # full-screen 25 s alert, sound, ACCEPT, +₹10/+₹20/+₹30
│               └── driver/trip/       # rider info, Google Maps nav, PIN keypad, complete + UPI QR
└── admin/                             # index.html, admin.js, admin.css, config.js
```

---

## 2. Run the backend

Requirements: Node.js 22.12+ (or 20.19+).

```bash
cd server
npm install
```

**Option A: no MongoDB installed (quick test).** This starts an in-memory MongoDB, seeds 128 landmarks across Kolkata, Howrah & Newtown, 5 Toto routes, a demo rider, a demo driver and an admin. All data is lost when you stop it.

```bash
npm run dev:memory
```



**Option B: real MongoDB (local or Atlas).**

```bash
cp .env.example .env            # set MONGODB_URI, JWT_SECRET, ADMIN_*  (UPI + WhatsApp can also be set later in Admin → Payment Settings)
npm run seed                     # landmarks + routes   (add  -- --demo  for demo users)
npm run create-admin             # admin from ADMIN_PHONE / ADMIN_PASSWORD
npm run dev                      # http://localhost:4000
```

**Tests:**

```bash
npm test
```

This runs the pricing unit tests and a full end-to-end flow over real HTTP and Socket.IO: register, verify, go online, nearest landmark, bid floor, dispatch to 2 drivers, counter bid, accept, `ride_taken`, PIN, complete, rating, late-cancel penalty lock and unlock, and search expiry.

> ⚠️ The 128 landmark coordinates in `server/src/seed/landmarks.csv` are **approximate**. Before launch, check each one: in Google Maps, long-press the exact gate, copy the `lat, lng`, then fix it in Admin → Zones & Landmarks (the form accepts a pasted `lat, lng`). You can also edit the CSV and re-import it.

### Firebase (push notifications)

1. In the Firebase Console, create a project and add an **Android app** with package `in.offergadi.app`.
2. Download **`google-services.json`** and save it to `app/android/app/google-services.json`.
3. Go to Project settings → Service accounts → **Generate new private key**. Save the file as `server/serviceAccountKey.json`, or paste the JSON into `FIREBASE_SERVICE_ACCOUNT_JSON`.
4. Restart the server. You should see `[fcm] Firebase Admin initialised`.

Without Firebase everything still works over Socket.IO while the app is open. FCM is what wakes a locked phone.

### Production deploy (sketch)

- Run `node src/index.js` behind Nginx or Caddy with TLS on `api.offergadi.in`. Enable WebSocket upgrade (`proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`).
- Set `NODE_ENV=production`, a long random `JWT_SECRET`, and `CORS_ORIGINS=https://admin.offergadi.in`.
- Admin panel: either use `https://api.offergadi.in/admin`, or upload the `admin/` folder to `admin.offergadi.in` and set `window.OG_API = 'https://api.offergadi.in'` in `admin/config.js`.
- The search-expiry sweeper runs in-process. To run more than one API instance, add the Socket.IO Redis adapter and move the sweeper to a single worker.

---

## 3. Run the app in a browser (dev)

```bash
cd app
npm install
npm start                        # http://localhost:8100 → API http://localhost:4000
```

Open it in Chrome DevTools mobile view. GPS uses the browser's location. Push notifications only work on a device.

---

## 4. Build the Android APK

Requirements: **Android Studio** (SDK 35+, JDK 21).

The native project `app/android/` is already generated and configured:

- `res/raw/ride_alert.wav` is the custom sound for the `ride_alerts_channel` notification channel.
- `AndroidManifest.xml` has the location, `POST_NOTIFICATIONS` (Android 13+) and vibrate permissions.
- It sets the default FCM channel to `ride_alerts_channel`, so pushes ring loudly even when the app is killed.
- It declares `<queries>` so the app can open UPI apps, WhatsApp, Google Maps and the dialer on Android 11+.

```bash
cd app
npm install
# Point the app at your API: src/environments/environment.prod.ts  →  apiUrl: 'https://api.offergadi.in'
npm run build:prod               # Angular → www/
npx cap sync android             # copy www/ + plugins into android/
```

(If you ever delete `android/`, run `npx cap add android`, then `node scripts/make-alert-sound.js`, then re-apply the manifest additions. Use git history or the list above.)

### Before the first real build

1. **Firebase:** copy `google-services.json` to `app/android/app/`. Capacitor's Gradle file applies the Google Services plugin automatically when this file is present. Without it the APK still builds, but push notifications are off.
2. **App icon & splash:** already generated from `app/resources/logo-mark.svg`. After editing the SVG, regenerate the launcher icons and native splash images with `npm i --no-save puppeteer-core` and then `node scripts/make-brand-assets.js` (this uses your installed Chrome). The 5-second animated launch screen is `src/app/shared/splash.component.ts`. Its length is `SPLASH_MS` in `app.component.ts`.
3. **Release signing:** create a keystore and configure it in Android Studio (Build → Generate Signed Bundle / APK).

### Build

```bash
npx cap open android             # Android Studio → Build → Generate Signed Bundle / APK
# or from the command line:
cd android && ./gradlew assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
```

### Testing a debug build against a local API

To test on a real phone on the same Wi-Fi as your PC:

1. Put your PC's IPv4 address (from `ipconfig`) in `src/environments/environment.lan.ts`.
2. Run `npm run android:lan`. The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.
3. Allow inbound TCP port 4000 in Windows Firewall.

This build allows plain http only because `npm run android:lan` sets `OG_LAN=1`. Normal builds stay https-only.

---

## 5. How it works

### Pricing (server/src/utils/pricing.js)

`distance = Haversine(pickup, drop) × 1.25`, then `fare = max(min, base + perKm × distance)`, rounded to the nearest ₹5. Between 18:00 and 06:00 IST, +20% is added. Riders can offer down to 85% of this fare, in −₹5 / +₹5 steps.

| Vehicle | Base | /km | Min |
|---|---|---|---|
| BIKE | ₹15 | ₹7 | ₹25 |
| E_BIKE (electric) | ₹12 | ₹6 | ₹20 |
| TOTO_SHARING | ₹10 | ₹4 | ₹15 |
| TOTO_PERSONAL | ₹25 | ₹9 | ₹35 |
| AUTO | ₹25 | ₹11 | ₹35 |
| CAB (Non AC) | ₹50 | ₹14 | ₹80 |
| CAB_AC | ₹60 | ₹16 | ₹100 |
| CAB_XL (6 seats, AC) | ₹80 | ₹20 | ₹130 |
| TOTO_GOODS | ₹35 | ₹11 | ₹45 |
| MARUTI_FULL | ₹50 | ₹13 | ₹60 |
| MOTORVAN_FULL | ₹60 | ₹15 | ₹75 |

**Outstation** (Kolkata → Burdwan, Bolpur, Digha …; rider app tab "Outstation"): cabs only, drop anywhere on the map
(towns named via OpenStreetMap Nominatim, road distance via OSRM; both free, cached, rate-limited in `services/places.js`).
Fare = max(50 km, distance) × ₹12 (Non AC) / ₹14 (AC) / ₹18 (XL) per km; round trip = both ways + ₹300 per night.
Tolls, parking and state tax are paid by the rider. Trips must be 20–600 km; round trips up to 15 days.

### Realtime events (Socket.IO, JWT in `auth.token`)

| Client → server (with ack) | Server → client |
|---|---|
| `driver_status_update {lat,lng,isOnline}`: refused if the pass has expired or the driver is not verified | `incoming_ride_alert` (driver) + FCM push |
| `rider_create_bid {pickupLandmarkId, dropLandmarkId, vehicleType, offeredFare, paymentMode, landmarkNote}` | `rider_receive_counter` (rider, 20 s expiry) |
| `driver_counter_bid {rideId, increment: 10/20/30}` | `ride_confirmed` (both; the PIN goes to the rider only) |
| `accept_ride {rideId, driverId?}`: rider accepts a bid, or driver accepts the offer | `ride_taken` (all other alerted drivers) |
| `rider_boost`, `rider_decline_bid`, `driver_ignore_ride` | `ride_updated` (boosted fare), `bid_declined` |
| `driver_arrived`, `driver_start_trip {pin}`, `complete_ride`, `cancel_ride` | `ride_status`, `driver_location`, `ride_expired` |

Matching uses online, verified, unblocked drivers of the same vehicle type with an active pass, who are not on a trip and are within **3 km** (Haversine) of the pickup. For **TOTO_SHARING**, the server picks drivers whose `assignedRouteId` is a route containing both the pickup and the drop, and falls back to the radius search if no route covers the trip. Acceptance is an atomic `findOneAndUpdate` on `status: 'BIDDING'`, so only one driver can ever win a ride.

### Late cancellation

If a rider cancels more than 5 minutes after a driver accepts, `pendingPenalty = 30` and the driver's UPI ID is saved on the rider. New bookings are then refused until the driver taps **Received** on their dashboard. The rider pays the driver directly through a UPI deep link and can tap "I've paid" to nudge the driver. An admin can also clear the penalty.

### Driver subscription pass

Every new driver gets a 30-day free trial. To recharge, the driver picks **₹35/day** or **₹199/week**, pays the company UPI through a deep link, and submits the UTR. An admin checks the payment in the bank/UPI app and approves it in **Pass Requests**, which extends `passExpiryDate`. Admins can also add +1/+7/+30 days manually.

### Known limits

- Driver location updates while the app is open (every 20 s, every 10 s during a trip). Once the app is killed, the driver still gets FCM alerts based on their last known position. Tracking in the background would need a foreground-service plugin, and Play Store policy requires a declaration for that.
- The admin approves pass payments by hand. There is no payment gateway yet.
- **Forgot password** happens inside the app. The user confirms their registered full name (drivers also give their vehicle number) and sets a new password. It is rate-limited to 8 tries per hour. There is no OTP/SMS provider yet, so this is weaker than OTP: anyone who knows those details can reset the password. Add an SMS OTP before a large launch. Admins can still reset passwords from **Users**.
- **Driver verification:** a new driver uploads a Driving Licence, Vehicle RC and Aadhaar/Voter ID (a vehicle photo is optional) from the dashboard. Photos are stored in MongoDB and only the driver and admins can view them. In **Drivers → Review docs** the admin approves the driver, or rejects specific documents with a reason. Until a driver is approved they cannot go online and get no ride requests. After approval, documents are locked. A new vehicle goes through **Profile → Change vehicle**, which an admin approves in **Vehicle Changes**.
- **Payments:** set your real company UPI ID in **Admin → Payment Settings**. The default is a placeholder, so pass recharges fail until you change it. Each driver's own UPI ID (editable in their profile) is used for ride fares. Some UPI apps decline deep-link payments to personal UPI IDs; the payment sheet then lets the user copy the UPI ID or scan the QR from another phone.
- **Pickup accuracy:** when a rider books within 1.5 km of the chosen pickup landmark, their phone's GPS fix is attached to the ride. Until pickup, their live location is sent every 15 s. The assigned driver sees how far away the rider is, and **Navigate to rider** opens Google Maps on that exact spot.
