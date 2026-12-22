const test = require('node:test');
const assert = require('node:assert/strict');
const { corsOrigin } = require('../src/app');

test('CORS allows production website and requested native/local origins', async () => {
  const allowedOrigins = [
    'https://offergari.com',
    'https://www.offergari.com',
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
