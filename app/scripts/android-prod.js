/**
 * Builds the APK that talks to the live API (https://offergari.onrender.com, see environment.prod.ts).
 * Works on any network (mobile data / any Wi-Fi). HTTPS only — no cleartext.
 * Output: android/app/build/outputs/apk/debug/app-debug.apk, copied to ../OfferGari.apk
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const env = { ...process.env };
delete env.OG_LAN; // make sure the https-only Capacitor config is used
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', env });

run('node scripts/firebase-flag.js');
run('npx ng build --configuration production');
run('npx cap sync android');
const androidDir = path.join(root, 'android');
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(`"${gradlew}" assembleDebug`, androidDir);
const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const out = path.join(root, '..', 'OfferGari.apk');
fs.copyFileSync(apk, out);
console.log(`\nAPK ready: ${out}`);
