/** Express application (HTTP only — Socket.IO is attached in index.js). */
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const config = require('./config');
const { errorHandler } = require('./utils/errors');

/** Production website and native Capacitor origins are always allowed alongside CORS_ORIGINS. */
const ALWAYS_ALLOWED_ORIGINS = [
  'https://offergari.com',
  'https://www.offergari.com',
  'https://offergari.onrender.com',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
];

function corsOrigin(origin, cb) {
  if (!origin) return cb(null, true); // curl, server-to-server, same-origin
  if (ALWAYS_ALLOWED_ORIGINS.includes(origin) || config.corsOrigins.includes(origin) || config.corsOrigins.includes('*')) {
    return cb(null, true);
  }
  // Local dev (ng serve on any port) and the Netlify website (incl. deploy previews). The API uses
  // bearer tokens, not cookies, so these origins cannot act for a user without their token.
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
  if (/^https:\/\/([a-z0-9-]+--)?[a-z0-9-]+\.netlify\.app$/.test(origin)) return cb(null, true);
  return cb(null, false);
}

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          // tiles.openfreemap.org: the free OpenStreetMap map (style, tiles, fonts, icons) in the web app
          // router.project-osrm.org: free road route used to draw the pickup -> drop line on the map
          'connect-src': [
            "'self'",
            'ws:',
            'wss:',
            'https://offergari.com',
            'https://www.offergari.com',
            'https://tiles.openfreemap.org',
            'https://router.project-osrm.org',
          ],
          'img-src': [
            "'self'",
            'data:',
            'blob:',
            'https://offergari.com',
            'https://www.offergari.com',
            'https://tiles.openfreemap.org',
          ],
          // the map draws in a background worker created from a blob: URL
          'worker-src': ["'self'", 'blob:'],
          'child-src': ["'self'", 'blob:'],
          // TLS is terminated by the reverse proxy; don't force-upgrade on plain-http dev.
          'upgrade-insecure-requests': null,
        },
      },
    })
  );
  // maxAge: the phone remembers the CORS pre-check for 2 h instead of sending an extra OPTIONS request before every call
  app.use(cors({ origin: corsOrigin, credentials: true, maxAge: 7200 }));
  app.use(express.json({ limit: '6mb' })); // driver document photos (base64)
  if (config.env !== 'test') app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));

  app.get('/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

  app.use('/api/auth', require('./routes/auth'));
  app.use('/api', require('./routes/public'));
  app.use('/api/rides', require('./routes/rides'));
  app.use('/api/places', require('./routes/places'));
  app.use('/api/app', require('./routes/appDownload'));
  app.use('/api/banners', require('./routes/banners').router);
  app.get('/download', (_req, res) => res.redirect('/api/app/download'));
  app.use('/api/drivers', require('./routes/drivers'));
  app.use('/api/riders', require('./routes/riders'));
  app.use('/api/dual', require('./routes/dual'));
  app.use('/api/support', require('./routes/support'));
  app.use('/api/admin', require('./routes/admin'));
  const rewards = require('./routes/rewards');
  app.use('/api/push', rewards.push);
  app.use('/api/referrals', rewards.refs);
  app.use('/api/coupons', rewards.coup);

  // Admin panel static files (also deployable separately at admin.offergadi.in).
  app.use('/admin', express.static(path.join(__dirname, '..', '..', 'admin')));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Rider / driver web app (prebuilt into /web by `npm run web:publish` in app/). Keep web/** in
  // Render's build filter so publishing a bundle triggers a deploy. Any other GET path returns
  // index.html so deep links like /rider or /driver work.
  const webDir = path.join(__dirname, '..', '..', 'web');
  if (fs.existsSync(path.join(webDir, 'index.html'))) {
    // Build files have a content hash in their name (main-AB12CD34.js), so browsers may keep them
    // for a year; index.html is always re-checked so a new deploy shows up straight away.
    const HASHED = /-[A-Z0-9]{8}\.(js|css)$/;
    app.use(
      express.static(webDir, {
        index: 'index.html',
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (HASHED.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      })
    );
    app.get(/^\/(?!api\/|admin|socket\.io).*/, (_req, res) =>
      res.setHeader('Cache-Control', 'no-cache').sendFile(path.join(webDir, 'index.html'))
    );
  }
  app.use(errorHandler);
  return app;
}

module.exports = { createApp, corsOrigin };
