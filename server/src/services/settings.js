/** Admin-editable settings with .env fallbacks, cached in memory. */
const config = require('../config');
const { Setting } = require('../models');

let cache = null;

async function getSettings() {
  if (!cache) {
    const s = await Setting.findOne({ key: 'app' }).lean();
    cache = {
      companyUpiId: s?.companyUpiId || config.companyUpiId,
      companyUpiName: s?.companyUpiName || config.companyUpiName,
      supportWhatsApp: s?.supportWhatsApp || config.supportWhatsApp,
    };
  }
  return cache;
}

async function updateSettings(patch) {
  await Setting.updateOne({ key: 'app' }, { $set: { key: 'app', ...patch } }, { upsert: true });
  cache = null;
  return getSettings();
}

/** For tests. */
const clearSettingsCache = () => (cache = null);

module.exports = { getSettings, updateSettings, clearSettingsCache };
