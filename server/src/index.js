/**
 * OfferGari API server entry point.
 *   npm run dev   -> http://localhost:4000  (REST at /api, Socket.IO at /, admin at /admin)
 */
const http = require('http');
const config = require('./config');
const { connectDB } = require('./config/db');
const { initFirebase } = require('./config/firebase');
const { createApp, corsOrigin } = require('./app');
const { initSockets } = require('./sockets');
const rides = require('./services/rideService');

async function start() {
  await connectDB(config.mongoUri);
  initFirebase();
  // Admin-edited pass prices / fares (falls back to the built-in chart).
  await require('./services/pricingConfig').load();
  // One-time: free trials longer than 15 days from today are cut to 15 days (paid passes untouched).
  await require('./services/trialCap').capFreeTrialsOnce().catch((e) => console.warn('[trial] cap', e.message));
  // Add bundled landmark lists (only when they changed; never overwrites admin edits).
  require('./services/landmarkImport').importBundled().catch((e) => console.warn('[landmarks] import', e.message));
  // Add the bundled OfferGari demo banners once (an admin can edit or delete them afterwards).
  require('./services/bannerSeed').seedBanners().catch((e) => console.warn('[banners] seed', e.message));
  // Fill the trip ledger for rides finished before it existed (idempotent, runs in the background).
  require('./services/tripLog').backfill().catch((e) => console.warn('[triplog] backfill', e.message));

  const app = createApp();
  const server = http.createServer(app);
  initSockets(server, corsOrigin);

  // Expire ride searches whose 5-minute window ran out.
  const sweeper = setInterval(() => rides.expireStaleSearches().catch((e) => console.error('[sweeper]', e)), 5000);
  // Start searching for scheduled rides ~10 minutes before their time; re-alert long searches.
  const scheduler = setInterval(() => {
    rides.dispatchDueScheduled().catch((e) => console.error('[scheduler]', e));
  }, 30000);
  // Move live searches to the next wave (0.5 -> 1.2 -> 2.5 -> 3 km) and re-show missed requests to drivers.
  // Waves are 12-35 s long, so check every 3 s.
  let redispatching = false;
  const redispatcher = setInterval(() => {
    if (redispatching) return;
    redispatching = true;
    rides
      .redispatchOpenSearches()
      .catch((e) => console.error('[redispatch]', e))
      .finally(() => (redispatching = false));
  }, 3000);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `\n[http] Port ${config.port} is already in use: the OfferGari server is probably already running` +
          ` in another terminal.\n       Use that one, or close it first (Ctrl+C there), then start again.` +
          `\n       To find what holds the port on Windows:  netstat -ano | findstr :${config.port}` +
          `   then   taskkill /PID <pid> /F\n`
      );
      process.exit(1);
    }
    throw err;
  });
  server.listen(config.port, () => console.log(`[http] OfferGari API listening on :${config.port}`));

  const shutdown = () => {
    clearInterval(sweeper);
    clearInterval(scheduler);
    clearInterval(redispatcher);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
