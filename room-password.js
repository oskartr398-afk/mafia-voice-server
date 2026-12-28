const { randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");

const normalize = value => typeof value === "string" && value.length === 4 && /^[A-Za-z0-9]{4}$/.test(value) ? value.toUpperCase() : null;
function seal(value) {
  const password = normalize(value);
  if (!password) throw new TypeError("Invalid room password");
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(password, salt, 32).toString("hex") };
}
function matches(guard, value) {
  const password = normalize(value);
  if (!password || !guard || !/^[a-f0-9]{32}$/.test(guard.salt) || !/^[a-f0-9]{64}$/.test(guard.hash)) return false;
  return timingSafeEqual(scryptSync(password, guard.salt, 32), Buffer.from(guard.hash, "hex"));
}

// Limits are shared across sockets and accounts cannot reset them by reconnecting.
// Room-wide throttling also reduces distributed guess attempts.
function createLimiter({ now = Date.now, windowMs = 60000, accountLimit = 5, roomLimit = 40 } = {}) {
  const accounts = new Map(), rooms = new Map();
  let nextSweep = 0;
  function sweep(time) {
    if (time < nextSweep) return;
    nextSweep = time + windowMs;
    for (const map of [accounts, rooms]) for (const [k, v] of map) if (v.expires <= time) map.delete(k);
  }
  function active(map, key, time) {
    const row = map.get(key);
    return row && row.expires > time ? row : null;
  }
  function increment(map, key, time) {
    const row = active(map, key, time);
    if (row) row.count++;
    else map.set(key, { count: 1, expires: time + windowMs });
  }
  return {
    blocked(account, room) {
      const time = now(); sweep(time);
      return (active(accounts, account, time)?.count || 0) >= accountLimit || (active(rooms, room, time)?.count || 0) >= roomLimit;
    },
    fail(account, room) {
      const time = now(); sweep(time);
      increment(accounts, account, time); increment(rooms, room, time);
    }
  };
}

module.exports = { normalize, seal, matches, createLimiter };
