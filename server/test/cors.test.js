const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, corsOrigin } = require('../src/app');

test('CORS allows production website and requested native/local origins', async () => {
  const allowedOrigins = [
    'https://offergari.com',
    'https://www.offergari.com',
    'https://offergari.onrender.com',
    'capacitor://localhost',
    'http://localhost',
  ];

  for (const origin of allowedOrigins) {
    const allowed = await new Promise((resolve, reject) => {
      corsOrigin(origin, (error, result) => (error ? reject(error) : resolve(result)));
    });
    assert.strictEqual(allowed, true, `${origin} should be allowed`);
  }

  const denied = await new Promise((resolve, reject) => {
    corsOrigin('https://unexpected.example', (error, result) => (error ? reject(error) : resolve(result)));
  });
  assert.strictEqual(denied, false);
});

test('CSP connect-src permits the production API from both website domains', async () => {
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
    const policy = response.headers.get('content-security-policy') || '';
    assert.match(policy, /connect-src[^;]*https:\/\/offergari\.com/);
    assert.match(policy, /connect-src[^;]*https:\/\/www\.offergari\.com/);
    assert.match(policy, /img-src[^;]*https:\/\/offergari\.com/);
    assert.match(policy, /img-src[^;]*https:\/\/www\.offergari\.com/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
