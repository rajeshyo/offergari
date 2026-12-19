/**
 * Builds a production web bundle and a release-signed APK with the configured release keystore.
 * The APK is written to android/app/build/outputs/apk/release/app-release.apk.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const androidDir = path.join(root, 'android');
const env = { ...process.env };
delete env.OG_LAN;

function properties(file) {
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([^#!][^=]*)=(.*)$/);
    if (match) values[match[1].trim()] = match[2].trim();
  }
  return values;
}

const propsFile = path.join(androidDir, 'keystore.properties');
if (!fs.existsSync(propsFile)) {
  throw new Error('Release signing is not configured. Create android/keystore.properties first.');
}
const signing = properties(propsFile);
for (const key of ['storeFile', 'storePassword', 'keyAlias', 'keyPassword']) {
  if (!signing[key]) throw new Error(`Release signing is missing ${key} in android/keystore.properties.`);
}
const keyPath = path.resolve(androidDir, signing.storeFile.replace(/^\.\.[\\/]/, ''));
if (!fs.existsSync(keyPath)) throw new Error('The configured release keystore file was not found.');
if (!fs.existsSync(path.join(androidDir, 'app', 'google-services.json'))) {
  throw new Error('Firebase Android configuration is missing; refusing to build an APK with push disabled.');
}

const gradleFile = path.join(androidDir, 'app', 'build.gradle');
const gradle = fs.readFileSync(gradleFile, 'utf8');
const versionCode = gradle.match(/versionCode\s+(\d+)/)?.[1];
const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
if (!versionCode || !versionName) throw new Error('Set versionCode and versionName in android/app/build.gradle.');
console.log(`Building release APK ${versionName} (versionCode ${versionCode}).`);

const run = (command, cwd = root) => execSync(command, { cwd, stdio: 'inherit', env });
run('node scripts/firebase-flag.js');
run('npx ng build --configuration production');
run('npx cap sync android');
run(process.platform === 'win32' ? 'gradlew.bat assembleRelease' : './gradlew assembleRelease', androidDir);

const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!fs.existsSync(apk) || fs.statSync(apk).size < 1000) throw new Error('Gradle did not produce the release APK.');
console.log(`\nRelease APK ready: ${apk}`);
console.log('Keep the release keystore and keystore.properties backed up securely; never commit them.');
