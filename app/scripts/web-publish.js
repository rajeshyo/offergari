/**
 * Builds the production web app and copies it to ../web, which the API server serves at
 * https://offergari.onrender.com/ (commit + push ../web, Render redeploys).
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
execSync('node scripts/firebase-flag.js', { cwd: root, stdio: 'inherit' });
execSync('npx ng build --configuration production', { cwd: root, stdio: 'inherit' });
const out = path.join(root, '..', 'web');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'www'), out, { recursive: true });
console.log(`\nWeb app copied to ${out}`);
