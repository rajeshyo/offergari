/**
 * Builds the APK that talks to the live API (https://offergari.onrender.com, see environment.prod.ts).
 * Works on any network (mobile data / any Wi-Fi). HTTPS only — no cleartext.
 * Every run bumps versionCode in android/app/build.gradle (versionName 1.0.<code>) so the in-app
 * updater sees a newer build. Output: ../OfferGari-v1.0.<code>.apk (upload this in Admin -> Android App)
 * and a copy at ../OfferGari.apk.
 *
 * Release-signed with android/offergari-release.jks (see android/keystore.properties). Keep both
 * files safe: updates only install over an APK signed with the same key.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const env = { ...process.env };
delete env.OG_LAN; // make sure the https-only Capacitor config is used
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', env });

// --- bump the version ---
const gradleFile = path.join(root, 'android', 'app', 'build.gradle');
let gradle = fs.readFileSync(gradleFile, 'utf8');
const code = Number(gradle.match(/versionCode\s+(\d+)/)[1]) + 1;
const name = `1.0.${code}`;
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+"[^"]*"/, `versionName "${name}"`);
fs.writeFileSync(gradleFile, gradle);
console.log(`Building OfferGari v${name} (versionCode ${code})`);

run('node scripts/firebase-flag.js');
run('npx ng build --configuration production');
run('npx cap sync android');
const androidDir = path.join(root, 'android');
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
if (!fs.existsSync(path.join(androidDir, 'keystore.properties'))) throw new Error('android/keystore.properties missing: the release signing key is needed');
run(`"${gradlew}" assembleRelease`, androidDir);
const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const out = path.join(root, '..', `OfferGari-v${name}.apk`);
fs.copyFileSync(apk, out);
fs.copyFileSync(apk, path.join(root, '..', 'OfferGari.apk'));
console.log(`\nAPK ready: ${out}\nUpload it in Admin -> Android App (version ${name}, code ${code}).`);
