// Per-account sync for the hosted (claude.ai Artifact) build.
// The page keeps working from localStorage; when the viewer's account store is available,
// progress is merged with it on load and written back shortly after each change.
// Everything here is best-effort: any failure leaves the local copy as the source of truth.
import { store } from "./store.js";

const KEYS = ["settings", "log", "deck", "paint-best", "import", "reset-at", "play", "stage"];
const CHUNK = 600; // log entries per document (documents are capped at 256 KiB)
const LOG_MAX = 3000;

let db = null, base = "", busy = false, timer = 0;
const dirty = new Set();
const written = {}; // doc id -> JSON last written, to skip unchanged chunks
let status = "local"; // local | syncing | synced | error
let onStatus = () => {};
store.onChange((k) => queue(k));

export const syncStatus = () => status;
const setStatus = (s) => { status = s; onStatus(s); };

// ---- merge rules ----------------------------------------------------------
const later = (a, b) => ((b && b.t) > (a && a.t) ? b : a);

/** Merge two copies of every synced key. Logs and decks are combined, not replaced. */
export function mergeAll(local, remote) {
  const resetAt = Math.max(local["reset-at"] || 0, remote["reset-at"] || 0);
  const out = { "reset-at": resetAt };

  const seen = new Set(), log = [];
  [...(local.log || []), ...(remote.log || [])].forEach((e) => {
    const k = e.t + "|" + e.id + "|" + e.h;
    if (e.t >= resetAt && !seen.has(k)) { seen.add(k); log.push(e); }
  });
  log.sort((a, b) => a.t - b.t);
  out.log = log.slice(-LOG_MAX);

  const deck = {};
  [local.deck || {}, remote.deck || {}].forEach((d) => Object.entries(d).forEach(([k, it]) => {
    if (!it || (it.last || 0) < resetAt) return;
    if (!deck[k] || (it.last || 0) > (deck[k].last || 0)) deck[k] = it;
  }));
  out.deck = deck;

  const pb = { ...(remote["paint-best"] || {}) };
  Object.entries(local["paint-best"] || {}).forEach(([k, v]) => { pb[k] = Math.max(v, pb[k] || 0); });
  out["paint-best"] = pb;

  // Whole-value keys: the most recently changed copy wins.
  ["settings", "import", "play", "stage"].forEach((k) => {
    const w = later({ t: local.mt?.[k] || 0, v: local[k] }, { t: remote.mt?.[k] || 0, v: remote[k] });
    if (w.v !== undefined) out[k] = w.v;
  });
  return out;
}

// ---- cloud I/O --------------------------------------------------------------
function docsFor(key, value) {
  if (key !== "log") return [[key, { v: value ?? null, t: store.mtime(key) }]];
  const arr = value || [], out = [];
  for (let i = 0; i * CHUNK < LOG_MAX; i++) out.push(["log-" + i, { v: arr.slice(i * CHUNK, (i + 1) * CHUNK), t: store.mtime(key) }]);
  return out;
}

async function readRemote() {
  const r = { mt: {} };
  const ids = KEYS.filter((k) => k !== "log").concat(Array.from({ length: LOG_MAX / CHUNK }, (_, i) => "log-" + i));
  const snaps = await Promise.all(ids.map((id) => db.doc(base + id).get()));
  snaps.forEach((s, i) => {
    if (!s.exists) return;
    const id = ids[i], body = s.data() || {};
    written[id] = JSON.stringify(body.v ?? null);
    if (id.startsWith("log-")) { r.log = (r.log || []).concat(body.v || []); r.mt.log = Math.max(r.mt.log || 0, body.t || 0); }
    else { r[id] = body.v; r.mt[id] = body.t || 0; }
  });
  return r;
}

async function flush() {
  if (!db || busy || !dirty.size) return;
  busy = true;
  setStatus("syncing");
  const keys = [...dirty];
  dirty.clear();
  try {
    for (const k of keys) {
      for (const [id, body] of docsFor(k, store.get(k))) {
        const js = JSON.stringify(body.v);
        if (written[id] === js) continue;
        await db.doc(base + id).set(body); // one write at a time
        written[id] = js;
      }
    }
    setStatus("synced");
  } catch (e) {
    keys.forEach((k) => dirty.add(k));
    setStatus("error");
    console.warn("sync failed", e);
  } finally {
    busy = false;
    if (dirty.size && status !== "error") schedule();
  }
}

function schedule() { clearTimeout(timer); timer = setTimeout(flush, 2500); }

/** Mark a key as changed locally; it is written to the account store after a short pause. */
export function queue(k) {
  if (!KEYS.includes(k)) return;
  dirty.add(k);
  if (db) schedule();
}

/**
 * Connect to the account store if this page runs inside claude.ai.
 * `apply(merged)` is called once with the merged data so the app can refresh its state.
 */
export async function connectCloud(apply, statusCb) {
  if (statusCb) onStatus = statusCb;
  const c = typeof window !== "undefined" && window.claude;
  if (!c || typeof c.use !== "function") return false;
  try {
    const [d, u] = await Promise.all([c.use("db"), c.use("user")]);
    const uid = u && (await u.id());
    if (!d || !uid) return false;
    db = d; base = "data/users/" + uid + "/";
    setStatus("syncing");
    const remote = await readRemote();
    const local = { mt: {} };
    KEYS.forEach((k) => { local[k] = store.get(k); local.mt[k] = store.mtime(k); });
    const merged = mergeAll(local, remote);
    KEYS.forEach((k) => { if (merged[k] !== undefined) store.put(k, merged[k], Math.max(local.mt[k] || 0, remote.mt[k] || 0)); });
    apply(merged);
    KEYS.forEach((k) => dirty.add(k)); // push the merged copy; unchanged documents are skipped
    await flush();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
    return true;
  } catch (e) {
    db = null;
    setStatus("error");
    console.warn("account sync unavailable", e);
    return false;
  }
}
