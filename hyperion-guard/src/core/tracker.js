const { loadData } = require('./storage');

const actionHistory = new Map();

function getBucketKey(guildId, userId, actionType) {
  return `${guildId}:${userId}:${actionType}`;
}

function isWhitelisted(guildId, userId, ownerId) {
  if (!userId) return false;
  if (ownerId && userId === ownerId) return true;

  const db = loadData();
  const list = db.whitelists?.[guildId] || [];
  return list.includes(userId);
}

function recordAndCheck(guildId, userId, actionType, maxCount, windowMs) {
  const now = Date.now();
  const key = getBucketKey(guildId, userId, actionType);
  const existing = actionHistory.get(key) || [];
  const validTimestamps = existing.filter((ts) => now - ts <= windowMs);

  validTimestamps.push(now);
  actionHistory.set(key, validTimestamps);

  return validTimestamps.length >= maxCount;
}

function clearUserHistory(guildId, userId, actionType) {
  if (actionType) {
    actionHistory.delete(getBucketKey(guildId, userId, actionType));
    return;
  }

  for (const key of actionHistory.keys()) {
    if (key.startsWith(`${guildId}:${userId}:`)) {
      actionHistory.delete(key);
    }
  }
}

module.exports = {
  isWhitelisted,
  recordAndCheck,
  clearUserHistory,
};