/**
 * Pickup / drop of a ride: either a saved place (landmark id) or an exact map pin {lat, lng}.
 * A pin keeps its exact coordinates and borrows zone + a readable name ("Near Axis Mall Gate 1")
 * from the closest saved place, so dispatch, fares, toto routes and the driver screens keep working.
 */
const mongoose = require('mongoose');
const { Landmark } = require('../models');
const landmarkSearch = require('./landmarkSearch');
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

module.exports = { resolveStop, parsePoint, snapshot, PIN_MAX_FROM_PLACE_KM };
