/**
 * Android APK releases: stored in MongoDB GridFS, newest active release is served at
 * /api/app/download, and every connected app is told about a new upload.
 */
const mongoose = require('mongoose');
const { Readable } = require('stream');
const { AppRelease, User } = require('../models');
const { HttpError } = require('../utils/errors');
const { getIO } = require('../sockets/io');
const { sendPush, subscribeAppUpdateTokens, sendAppUpdateTopic } = require('./notify');

const KEEP = 3; // older APKs are deleted to save database space

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'apks' });

const publicView = (r) =>
  r && {
    id: String(r._id),
    versionName: r.versionName,
    versionCode: r.versionCode,
    notes: r.notes,
    size: r.size,
    fileName: r.fileName,
    downloads: r.downloads,
    createdAt: r.createdAt,
    url: '/api/app/download',
  };

const latest = () => AppRelease.findOne({ isActive: true }).sort({ versionCode: -1, createdAt: -1 });

async function upload({ buffer, versionName, versionCode, notes, adminId }) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1000) throw new HttpError(400, 'Choose the APK file to upload');
  // APKs are ZIP files: they start with "PK\x03\x04".
  if (buffer.readUInt32LE(0) !== 0x04034b50) throw new HttpError(400, 'That file is not an APK');
  const code = Math.floor(Number(versionCode));
  const name = String(versionName || '').trim();
  if (!Number.isFinite(code) || code < 1) throw new HttpError(400, 'Enter the version code (a whole number, e.g. 5)');
  if (!name) throw new HttpError(400, 'Enter the version name (e.g. 1.0.5)');
  const newest = await latest();
  if (newest && code <= newest.versionCode) {
    throw new HttpError(409, `Version code must be higher than the current ${newest.versionCode}`, 'OLD_VERSION');
  }

  const fileName = `OfferGari-v${name.replace(/[^\w.-]/g, '')}.apk`;
  const fileId = await new Promise((resolve, reject) => {
    const up = bucket().openUploadStream(fileName, { contentType: 'application/vnd.android.package-archive' });
    Readable.from(buffer).pipe(up).on('error', reject).on('finish', () => resolve(up.id));
  });
  const rel = await AppRelease.create({
    versionName: name,
    versionCode: code,
    notes: String(notes || '').slice(0, 500),
    fileId,
    fileName,
    size: buffer.length,
    uploadedBy: adminId,
  });
  await prune();
  announce(rel).catch((e) => console.error('[app-release] announce', e.message));
  return rel;
}

/** Keep only the newest KEEP releases (file + record). */
async function prune() {
  const old = await AppRelease.find().sort({ versionCode: -1, createdAt: -1 }).skip(KEEP);
  for (const r of old) await remove(r._id).catch(() => undefined);
}

async function remove(id) {
  const r = await AppRelease.findById(id);
  if (!r) throw new HttpError(404, 'Release not found');
  await bucket().delete(r.fileId).catch(() => undefined);
  await r.deleteOne();
  return r;
}

/** Live apps get a popup right away; phones with push enabled get a notification. */
async function announce(rel) {
  const payload = publicView(rel);
  getIO()?.emit('app_update', payload);
  const users = await User.find({ fcmToken: { $nin: [null, ''] }, isBlocked: { $ne: true } })
    .select('fcmToken')
    .lean();
  const tokens = [...new Set(users.map((u) => u.fcmToken).filter(Boolean))];
  const message = {
    title: 'OfferGari update available • নতুন আপডেট',
    body: `Version ${rel.versionName} is ready. Please update your app for better performance.`,
    data: { type: 'APP_UPDATE', versionCode: String(rel.versionCode) },
    tag: `app-update-${rel.versionCode}`,
  };
  if (tokens.length && await subscribeAppUpdateTokens(tokens) && await sendAppUpdateTopic(message)) {
    console.info(`[app-release] update ${rel.versionCode} sent to topic (${tokens.length} token(s))`);
    return;
  }
  for (let i = 0; i < users.length; i += 100) {
    const result = await Promise.all(users.slice(i, i + 100).map((u) => sendPush(u, message)));
    const failures = result.filter((sent) => !sent).length;
    if (failures) console.warn(`[app-release] direct update fallback failed for ${failures} token(s)`);
  }
}

/** Streams the newest APK (or a given release) to the response. */
async function streamLatest(res) {
  const rel = await latest();
  if (!rel) throw new HttpError(404, 'No app uploaded yet');
  res.set({
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': String(rel.size),
    'Content-Disposition': `attachment; filename="${rel.fileName}"`,
    'Cache-Control': 'no-cache',
  });
  AppRelease.updateOne({ _id: rel._id }, { $inc: { downloads: 1 } }).catch(() => undefined);
  await new Promise((resolve, reject) => {
    bucket().openDownloadStream(rel.fileId).on('error', reject).pipe(res).on('finish', resolve);
  });
}

module.exports = { upload, remove, latest, publicView, streamLatest };
