const { HttpError } = require('./errors');

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

/** Magic-byte check so a renamed non-image can't be stored. */
function looksLikeImage(buf, mime) {
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}

/**
 * Parse a `data:image/...;base64,...` string sent by the app.
 * @returns {{ buffer: Buffer, mime: string }}
 */
function parseDataUrl(dataUrl, maxBytes) {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m || !ALLOWED.includes(m[1])) throw new HttpError(400, 'Please choose a JPG or PNG photo');
  const buffer = Buffer.from(m[2], 'base64');
  if (!buffer.length || !looksLikeImage(buffer, m[1])) throw new HttpError(400, 'That file is not a valid photo');
  if (buffer.length > maxBytes) throw new HttpError(413, `Photo is too large (max ${Math.round(maxBytes / 1024)} KB)`);
  return { buffer, mime: m[1] };
}

module.exports = { parseDataUrl };
