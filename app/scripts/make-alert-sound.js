/**
 * Generates the loud, loopable ride-alert tone (no third-party audio needed):
 *   src/assets/sounds/ride_alert.wav                (in-app looping alert)
 *   android/app/src/main/res/raw/ride_alert.wav     (FCM notification channel sound, if android/ exists)
 * Run: node scripts/make-alert-sound.js
 */
const fs = require('fs');
const path = require('path');

const RATE = 22050;
const pattern = [
  [988, 0.14], [0, 0.04], [1319, 0.14], [0, 0.04], [988, 0.14], [0, 0.04], [1319, 0.22], [0, 0.34],
];
const samples = [];
for (const [freq, dur] of pattern) {
  const n = Math.round(RATE * dur);
  for (let i = 0; i < n; i++) {
    if (!freq) { samples.push(0); continue; }
    const t = i / RATE;
    const env = Math.min(1, i / 200, (n - i) / 200); // click-free edges
    // square-ish tone (fundamental + odd harmonics) cuts through traffic noise
    const s = Math.sin(2 * Math.PI * freq * t) + Math.sin(6 * Math.PI * freq * t) / 3 + Math.sin(10 * Math.PI * freq * t) / 5;
    samples.push(Math.max(-1, Math.min(1, s * 0.75)) * env);
  }
}
// 2 repetitions -> ~2.3 s file
const all = [...samples, ...samples];
const data = Buffer.alloc(all.length * 2);
all.forEach((s, i) => data.writeInt16LE(Math.round(s * 32767), i * 2));
const header = Buffer.alloc(44);
header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
header.write('data', 36); header.writeUInt32LE(data.length, 40);
const wav = Buffer.concat([header, data]);

const root = path.join(__dirname, '..');
const targets = [path.join(root, 'src/assets/sounds/ride_alert.wav')];
if (fs.existsSync(path.join(root, 'android/app/src/main/res'))) targets.push(path.join(root, 'android/app/src/main/res/raw/ride_alert.wav'));
for (const t of targets) {
  fs.mkdirSync(path.dirname(t), { recursive: true });
  fs.writeFileSync(t, wav);
  console.log('wrote', path.relative(root, t), wav.length, 'bytes');
}
