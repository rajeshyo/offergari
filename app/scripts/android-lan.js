/**
 * Builds a debug APK for testing on a real phone over Wi-Fi.
 * The app talks to http://<PC-IP>:4000 (see src/environments/environment.lan.ts).
 * Output: android/app/build/outputs/apk/debug/app-debug.apk
 */
const { execSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const run = (cmd, cwd = root, env = {}) =>
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

run('node scripts/firebase-flag.js');
run('npx ng build --configuration lan');
run('npx cap sync android', root, { OG_LAN: '1' });
const androidDir = path.join(root, 'android');
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(`"${gradlew}" assembleDebug`, androidDir);
console.log('\nAPK ready: android/app/build/outputs/apk/debug/app-debug.apk');
