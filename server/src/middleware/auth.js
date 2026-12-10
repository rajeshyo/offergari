const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { User } = require('../models');
const { HttpError } = require('../utils/errors');

/** Riders and drivers may only be logged in on one device at a time. Admins may use several browsers. */
const SINGLE_DEVICE_ROLES = ['RIDER', 'DRIVER'];

const signToken = (user, sid) =>
  jwt.sign({ sub: user._id.toString(), role: user.role, ...(sid ? { sid } : {}) }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });

/**
 * Start a new login session: this device becomes the only one allowed for the account.
 * Any other device is signed out (its next request gets 401 SESSION_REPLACED and its
 * socket receives `session_replaced` and is disconnected).
 * @returns {Promise<string>} JWT for this device
 */
async function startSession(user) {
  if (!SINGLE_DEVICE_ROLES.includes(user.role)) return signToken(user);
  const sid = crypto.randomUUID();
  await User.updateOne({ _id: user._id }, { $set: { activeSessionId: sid } });
  await kickOtherDevices(user._id, sid);
  return signToken(user, sid);
}

/** Sign out every device of this account except `keepSid` (or all of them when omitted). */
async function kickOtherDevices(userId, keepSid = null) {
  const { getIO } = require('../sockets/io');
  const io = getIO();
  if (!io) return;
  const sockets = await io.in(`user:${userId}`).fetchSockets();
  for (const s of sockets) {
    if (keepSid && s.data.sid === keepSid) continue;
    s.emit('session_replaced', { message: 'You logged in on another device' });
    s.disconnect(true);
  }
}

/** Sign the account out everywhere (e.g. after a password reset). */
async function endAllSessions(userId) {
  await User.updateOne({ _id: userId }, { $set: { activeSessionId: null } });
  await kickOtherDevices(userId);
}

/** Resolves a JWT to a non-blocked user document, or throws HttpError(401/403). */
async function userFromToken(token) {
  if (!token) throw new HttpError(401, 'Login required');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Session expired, please login again');
  }
  const user = await User.findById(payload.sub).select('+activeSessionId');
  if (!user) throw new HttpError(401, 'Account not found');
  if (user.isBlocked) throw new HttpError(403, 'Your account is blocked. Contact support.');
  if (SINGLE_DEVICE_ROLES.includes(user.role) && (!payload.sid || payload.sid !== user.activeSessionId)) {
    throw new HttpError(401, 'You have logged in on another device. Please login again here to continue.', 'SESSION_REPLACED');
  }
  user.$locals.sid = payload.sid || null;
  return user;
}

async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  req.user = await userFromToken(token);
  next();
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'Not allowed for your account type');
  next();
};

module.exports = { signToken, startSession, endAllSessions, userFromToken, requireAuth, requireRole, SINGLE_DEVICE_ROLES };
