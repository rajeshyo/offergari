/**
 * Pickup / drop of a ride: either a saved place (landmark id) or an exact map pin {lat, lng}.
 * A pin keeps its exact coordinates and borrows zone + a readable name ("Near Axis Mall Gate 1")
 * from the closest saved place, so dispatch, fares, toto routes and the driver screens keep working.
 */
const mongoose = require('mongoose');
const { Landmark } = require('../models');
const landmarkSearch = require('./landmarkSearch');
const places = require('./places');
const { HttpError } = require('../utils/errors');

const PIN_MAX_FROM_PLACE_KM = 3; // service area: a pin must be within 3 km of a known place
const PIN_AT_PLACE_KM = 0.04; // closer than 40 m: it IS that place

const snapshot = (lm) => ({ _id: lm._id, zone: lm.zone, name: lm.name, bnName: lm.bnName, lat: lm.lat, lng: lm.lng });

function parsePoint(p) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat);
  const lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Exact pin -> stop snapshot. */
async function fromPoint(point, what) {
  const [near] = await landmarkSearch.nearest(point.lat, point.lng, 1);
  if (!near || near.distanceKm > PIN_MAX_FROM_PLACE_KM) {
    throw new HttpError(400, `This ${what} is outside the OfferGari area`, 'OUT_OF_AREA');
  }
  const at = near.distanceKm <= PIN_AT_PLACE_KM;
  return {
    _id: near._id,
    zone: near.zone,
    name: at ? near.name : `Near ${near.name}`,
    bnName: near.bnName ? (at ? near.bnName : `${near.bnName}-এর কাছে`) : undefined,
    lat: point.lat,
    lng: point.lng,
    pin: true,
  };
}

/**
 * Resolve one stop from a request. `id` = landmark id (older apps, list picks); `point` = {lat,lng} (map pin).
 * Returns a ride snapshot { _id, zone, name, bnName, lat, lng, pin? }.
 */
async function resolveStop({ id, point }, what) {
  const p = parsePoint(point);
  if (p) return fromPoint(p, what);
  if (id && mongoose.isValidObjectId(id)) {
    const lm = await Landmark.findById(id).lean();
    if (lm) return snapshot(lm);
  }
  if (id) throw new HttpError(400, 'Unknown landmark');
  throw new HttpError(400, 'Pickup and drop are required');
}

/**
 * Stops in between (city trips): [{ id } | { lat, lng }], at most `max`.
 * Accepts an array or a JSON string (query string). Returns snapshots in order.
 */
async function resolveVia(list, max = 2) {
  let arr = list;
  if (typeof arr === 'string') {
    try {
      arr = JSON.parse(arr);
    } catch {
      throw new HttpError(400, 'Invalid stops');
    }
  }
  if (!arr) return [];
  if (!Array.isArray(arr)) throw new HttpError(400, 'Invalid stops');
  if (arr.length > max) throw new HttpError(400, `You can add at most ${max} stops`, 'TOO_MANY_STOPS');
  return Promise.all(arr.map((s) => resolveStop({ id: s?.id || s?._id, point: s?.lat !== undefined ? s : null }, 'stop')));
}

/** India, roughly: outstation drops must be inside it. */
const inIndia = (p) => p.lat > 6 && p.lat < 37.5 && p.lng > 68 && p.lng < 97.5;

/**
 * Outstation drop: any point on the map (Burdwan, Bolpur ...). Named from OpenStreetMap; if that
 * is unavailable, from our nearest saved place when it is close, else 'Pinned location'.
 */
async function resolveOutstationDrop({ id, point }) {
  const p = parsePoint(point);
  if (!p) {
    if (id) return resolveStop({ id }, 'drop');
    throw new HttpError(400, 'Choose where you are going');
  }
  if (!inIndia(p)) throw new HttpError(400, 'This destination is outside India', 'OUT_OF_AREA');
  const [near] = await landmarkSearch.nearest(p.lat, p.lng, 1);
  if (near && near.distanceKm <= PIN_MAX_FROM_PLACE_KM) return fromPoint(p, 'drop');
  const geo = await places.reverse(p.lat, p.lng);
  return { zone: geo?.area || 'Outstation', name: geo?.name || 'Pinned location', lat: p.lat, lng: p.lng, pin: true };
}

module.exports = { resolveVia, resolveStop, resolveOutstationDrop, parsePoint, snapshot, PIN_MAX_FROM_PLACE_KM };
