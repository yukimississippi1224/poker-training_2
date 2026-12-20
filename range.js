// Range notation parsing and spot construction. Pure functions, no DOM.

export const R = "AKQJT98765432";
export const POS = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
export const KEYS = ["f", "c", "r", "a"];
const ri = (c) => R.indexOf(c);

/** All 169 hand classes, e.g. "AA", "AKs", "AKo". */
export const ALL = [];
for (let i = 0; i < 13; i++) {
  for (let j = i; j < 13; j++) {
    if (i === j) ALL.push(R[i] + R[i]);
    else { ALL.push(R[i] + R[j] + "s"); ALL.push(R[i] + R[j] + "o"); }
  }
}

export const combos = (h) => (h[0] === h[1] ? 6 : h[2] === "s" ? 4 : 12);

/** Hand class at grid row i, column j (pairs on the diagonal, suited above, offsuit below). */
export function gridName(i, j) {
  if (i === j) return R[i] + R[i];
  return i < j ? R[i] + R[j] + "s" : R[j] + R[i] + "o";
}

/** Inverse of gridName: [row, col]. */
export function gridPos(h) {
  const a = ri(h[0]), b = ri(h[1]);
  if (a === b) return [a, a];
  return h[2] === "s" ? [a, b] : [b, a];
}

function plus(h) {
  const out = [];
  if (h[0] === h[1]) { for (let i = ri(h[0]); i >= 0; i--) out.push(R[i] + R[i]); return out; }
  const hi = h[0], s = h[2];
  for (let i = ri(h[1]); i > ri(hi); i--) out.push(hi + R[i] + s);
  return out;
}

function dash(a, b) {
  const out = [];
  if (a[0] === a[1]) { for (let i = ri(a[0]); i <= ri(b[0]); i++) out.push(R[i] + R[i]); return out; }
  const s = a[2];
  if (a[0] === b[0]) { for (let i = ri(a[1]); i <= ri(b[1]); i++) out.push(a[0] + R[i] + s); return out; }
  const gap = ri(a[1]) - ri(a[0]);
  for (let i = ri(a[0]); i <= ri(b[0]); i++) out.push(R[i] + R[i + gap] + s);
  return out;
}

/** "66+,A5s-A2s:0.5,KQo" → { "66": 1, ..., "A5s": 0.5, ... }. Later tokens override earlier ones. */
export function expand(spec) {
  const m = {};
  if (!spec) return m;
  spec.split(",").map((s) => s.trim()).filter(Boolean).forEach((tok) => {
    const [h, fs] = tok.split(":");
    const f = fs === undefined ? 1 : parseFloat(fs);
    let list;
    if (h.endsWith("+")) list = plus(h.slice(0, -1));
    else if (h.includes("-")) { const [a, b] = h.split("-"); list = dash(a, b); }
    else list = [h];
    list.forEach((x) => { m[x] = f; });
  });
  return m;
}

function fromStrings(s) {
  const r = expand(s.r || ""), c = expand(s.c || "");
  const hands = {};
  ALL.forEach((h) => {
    const rr = Math.min(1, r[h] || 0);
    const cc = Math.min(c[h] || 0, 1 - rr);
    hands[h] = { f: Math.max(0, 1 - rr - cc), c: cc, r: rr, a: 0 };
  });
  return hands;
}

/** Normalise a {hand: {f,c,r,a}} map so every class exists and sums to 1. Missing hands fold. */
export function normalize(src) {
  const out = {};
  ALL.forEach((k) => {
    const x = (src && src[k]) || {};
    const r = Math.max(0, +x.r || 0), c = Math.max(0, +x.c || 0), a = Math.max(0, +x.a || 0);
    const f = x.f === undefined ? Math.max(0, 1 - r - c - a) : Math.max(0, +x.f || 0);
    const sum = f + c + r + a || 1;
    out[k] = { f: f / sum, c: c / sum, r: r / sum, a: a / sum };
  });
  return out;
}

export function labelOf(s) {
  if (s.kind === "rfi") return s.hero + " オープン";
  if (s.kind === "vs_open") return s.hero + " vs " + s.opener + " オープン";
  return s.hero + " オープン → " + s.villain + " 3bet";
}

/** Combo-weighted share of each action across the whole range. */
export function pctOf(hands) {
  const p = { f: 0, c: 0, r: 0, a: 0 };
  ALL.forEach((h) => { const w = combos(h) / 1326; KEYS.forEach((k) => { p[k] += hands[h][k] * w; }); });
  return p;
}

export function finalize(raw, imported = false) {
  const s = { ...raw };
  s.hands = raw.hands ? normalize(raw.hands) : fromStrings(raw);
  s.label = raw.label || labelOf(s);
  s.imported = !!imported;
  s.pct = pctOf(s.hands);
  return s;
}

/** Validate user-supplied JSON. Returns { spots, errors }. */
export function importSpots(text) {
  const errors = [], spots = [];
  let data;
  try { data = JSON.parse(text); } catch (e) { return { spots, errors: ["JSONとして読めません: " + e.message] }; }
  const list = Array.isArray(data) ? data : data && data.spots;
  if (!Array.isArray(list)) return { spots, errors: ['"spots" の配列が必要です'] };
  list.forEach((s, i) => {
    const tag = "spots[" + i + "]";
    if (!s || typeof s !== "object") { errors.push(tag + ": オブジェクトではありません"); return; }
    if (!["rfi", "vs_open", "vs_3bet"].includes(s.kind)) { errors.push(tag + ': kind は "rfi" / "vs_open" / "vs_3bet"'); return; }
    if (!POS.includes(s.hero)) { errors.push(tag + ": hero は " + POS.join("/")); return; }
    if (s.kind === "vs_open" && !POS.includes(s.opener)) { errors.push(tag + ": opener が必要です"); return; }
    if (s.kind === "vs_3bet" && !POS.includes(s.villain)) { errors.push(tag + ": villain が必要です"); return; }
    if ((!s.hands || typeof s.hands !== "object") && typeof s.r !== "string") { errors.push(tag + ": hands か r/c が必要です"); return; }
    const o = {
      id: String(s.id || "import-" + (i + 1)), kind: s.kind, hero: s.hero, opener: s.opener, villain: s.villain,
      open: +s.open || (s.hero === "SB" && s.kind === "rfi" ? 3 : 2.5), three: +s.three || 8, four: +s.four || 24,
      hands: s.hands, r: s.r, c: s.c, label: s.label,
    };
    spots.push(finalize(o, true));
  });
  return { spots, errors };
}
