// localStorage wrapper. Every access is guarded: storage can be missing or full.
// Each key also records when it last changed (used to merge with the account copy).
const PREFIX = "pf2-";
const MT = PREFIX + "mtimes";
const listeners = [];

function readMt() { try { return JSON.parse(localStorage.getItem(MT) || "{}"); } catch { return {}; } }
function writeMt(k, t) {
  try { const m = readMt(); m[k] = t; localStorage.setItem(MT, JSON.stringify(m)); } catch { /* ignore */ }
}

export const store = {
  get(k, d) {
    try { const v = localStorage.getItem(PREFIX + k); return v ? JSON.parse(v) : d; } catch { return d; }
  },
  /** A change made by the user: saved locally and reported to listeners (account sync). */
  set(k, v) {
    store.put(k, v, Date.now());
    listeners.forEach((fn) => fn(k));
  },
  /** Save without reporting a change (used when applying the account copy). */
  put(k, v, t) {
    try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* storage unavailable or full */ }
    if (t) writeMt(k, t);
  },
  del(k) {
    try { localStorage.removeItem(PREFIX + k); } catch { /* ignore */ }
    writeMt(k, Date.now());
    listeners.forEach((fn) => fn(k));
  },
  mtime(k) { return readMt()[k] || 0; },
  onChange(fn) { listeners.push(fn); },
};
