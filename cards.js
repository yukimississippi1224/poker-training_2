// Cards, hand evaluation, hand descriptions and Monte Carlo equity. Pure functions, no DOM.
// A card is { r, s }: r is an index into R ("AKQJT98765432", 0 = ace), s is the suit 0..3.
import { R, ALL, combos } from "./range.js";

export function newDeck() {
  const d = [];
  for (let r = 0; r < 13; r++) for (let s = 0; s < 4; s++) d.push({ r, s });
  return d;
}

export function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const id = (c) => c.r * 4 + c.s;
export const cardName = (c) => R[c.r] + "shdc"[c.s];
export function parseCards(str) {
  const out = [];
  for (let i = 0; i < str.length; i += 2) out.push({ r: R.indexOf(str[i]), s: "shdc".indexOf(str[i + 1]) });
  return out;
}

/** Hand class ("AKs", "77") of two hole cards. */
export function classOf(cards) {
  const [a, b] = cards[0].r <= cards[1].r ? cards : [cards[1], cards[0]];
  if (a.r === b.r) return R[a.r] + R[b.r];
  return R[a.r] + R[b.r] + (a.s === b.s ? "s" : "o");
}

// ---- evaluation -------------------------------------------------------------
// Internally ranks are values 0 (deuce) .. 12 (ace). Scores compare as plain numbers.
export const CAT = ["ハイカード", "ワンペア", "ツーペア", "スリーカード", "ストレート", "フラッシュ", "フルハウス", "フォーカード", "ストレートフラッシュ"];
const B = 13;
const score = (cat, k) => cat * B ** 5 + (k[0] || 0) * B ** 4 + (k[1] || 0) * B ** 3 + (k[2] || 0) * B ** 2 + (k[3] || 0) * B + (k[4] || 0);
export const catOf = (sc) => Math.floor(sc / B ** 5);

/** Highest card of a straight inside rank mask m, or -1. The wheel counts with 5 high. */
function straightHigh(m) {
  const m2 = (m << 1) | ((m >> 12) & 1); // bit 0 = ace as one
  for (let top = 13; top >= 4; top--) if (((m2 >> (top - 4)) & 31) === 31) return top - 1;
  return -1;
}
const topBits = (m, n, skip = -1) => {
  const out = [];
  for (let v = 12; v >= 0 && out.length < n; v--) if (v !== skip && (m >> v) & 1) out.push(v);
  return out;
};

/** Best 5-card score of 5 to 7 cards. */
export function evalHand(cards) {
  const cnt = new Array(13).fill(0), sc = [0, 0, 0, 0], sm = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) { const v = 12 - c.r; cnt[v]++; sc[c.s]++; sm[c.s] |= 1 << v; mask |= 1 << v; }
  const fs = sc.findIndex((n) => n >= 5);
  if (fs >= 0) { const h = straightHigh(sm[fs]); if (h >= 0) return score(8, [h]); }
  const quads = [], trips = [], pairs = [];
  for (let v = 12; v >= 0; v--) { if (cnt[v] === 4) quads.push(v); else if (cnt[v] === 3) trips.push(v); else if (cnt[v] === 2) pairs.push(v); }
  if (quads.length) return score(7, [quads[0], topBits(mask, 1, quads[0])[0]]);
  if (trips.length && (trips.length > 1 || pairs.length)) return score(6, [trips[0], trips.length > 1 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0]]);
  if (fs >= 0) return score(5, topBits(sm[fs], 5));
  const st = straightHigh(mask);
  if (st >= 0) return score(4, [st]);
  if (trips.length) { const k = topBits(mask & ~(1 << trips[0]), 2); return score(3, [trips[0], ...k]); }
  if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], topBits(mask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1)[0]]);
  if (pairs.length) return score(1, [pairs[0], ...topBits(mask & ~(1 << pairs[0]), 3)]);
  return score(0, topBits(mask, 5));
}

// ---- what the hand is, in words ----------------------------------------------
const RN = (v) => { const ch = R[12 - v]; return ch === "T" ? "10" : ch; };

/** Flush draw / straight draw flags for hole cards on a 3- or 4-card board. */
export function drawsOf(hole, board) {
  if (board.length < 3 || board.length > 4) return { fd: false, oe: false, gut: false };
  const all = hole.concat(board);
  const fd = [0, 1, 2, 3].some((s) => all.filter((c) => c.s === s).length === 4 && hole.some((c) => c.s === s));
  let mask = 0, bmask = 0;
  all.forEach((c) => { mask |= 1 << (12 - c.r); });
  board.forEach((c) => { bmask |= 1 << (12 - c.r); });
  if (straightHigh(mask) >= 0) return { fd, oe: false, gut: false };
  let outs = 0;
  for (let v = 0; v < 13; v++) {
    if ((mask >> v) & 1) continue;
    const h = straightHigh(mask | (1 << v));
    if (h >= 0 && straightHigh(bmask | (1 << v)) < 0) outs++;
  }
  return { fd, oe: outs >= 2, gut: outs === 1 };
}

/** Short Japanese description: "トップペア（Kキッカー）", "フラッシュドロー" etc. */
export function describe(hole, board) {
  if (!board.length) {
    const cls = classOf(hole);
    return cls.length === 2 ? "ポケット" + RN(12 - hole[0].r) : cls;
  }
  const sc = evalHand(hole.concat(board));
  const cat = catOf(sc);
  const bvals = board.map((c) => 12 - c.r).sort((a, b) => b - a);
  const hv = hole.map((c) => 12 - c.r).sort((a, b) => b - a);
  let made = CAT[cat];
  if (cat === 1) {
    const pv = Math.floor(sc / B ** 4) % B;
    const onBoard = bvals.includes(pv);
    if (!hv.includes(pv)) made = "ボードのペア（" + RN(pv) + "）";
    else if (hv[0] === hv[1] && pv > bvals[0]) made = "オーバーペア（" + RN(pv) + "）";
    else if (hv[0] === hv[1]) made = "ポケットペア（" + RN(pv) + "）";
    else if (onBoard && pv === bvals[0]) { const k = hv.find((v) => v !== pv); made = "トップペア（" + RN(k) + "キッカー）"; }
    else if (onBoard && pv === [...new Set(bvals)][1]) made = "セカンドペア";
    else made = "ボトムペア";
  } else if (cat === 0) made = "ハイカード（" + RN(hv[0]) + "）";
  else if (cat >= 2 && board.length === 5 && evalHand(board) >= sc) made = CAT[cat] + "（ボードで完成）";
  const d = drawsOf(hole, board);
  const extra = [];
  if (cat < 5 && d.fd) extra.push("フラッシュドロー");
  if (cat < 4 && d.oe) extra.push("両面ストレートドロー");
  if (cat < 4 && d.gut) extra.push("ガットショット");
  return made + (extra.length ? " ＋ " + extra.join("・") : "");
}

// ---- preflop hand strength ------------------------------------------------------
// Chen formula score per class, turned into a combo-weighted percentile (0 = best hand).
function chen(cls) {
  const val = (ch) => ({ A: 10, K: 8, Q: 7, J: 6 })[ch] ?? (13 - R.indexOf(ch) + 1) / 2;
  const a = R.indexOf(cls[0]), b = R.indexOf(cls[1]);
  if (a === b) return Math.max(5, val(cls[0]) * 2);
  let s = val(cls[0]);
  if (cls[2] === "s") s += 2;
  const gap = b - a - 1;
  s -= [0, 1, 2, 4][gap] ?? 5;
  if (gap <= 1 && a >= R.indexOf("J")) s += 1;
  return Math.ceil(s);
}
export const PCT = {};
{
  const sorted = ALL.slice().sort((x, y) => chen(y) - chen(x) || combos(x) - combos(y));
  let acc = 0;
  sorted.forEach((h) => { PCT[h] = (acc + combos(h) / 2) / 1326; acc += combos(h); });
}
/** 0 = the best starting hand, 1 = the worst. */
export const pctOf = (cards) => PCT[classOf(cards)];

// ---- equity ---------------------------------------------------------------------
/**
 * Hero's share of the pot against `opps` unknown hands, by simulation.
 * opps: one weight function per opponent, (cards, board) => 0..1, or null for any two cards.
 */
export function equity(hole, board, opps, iters, rng) {
  const used = new Set(hole.concat(board).map(id));
  const base = newDeck().filter((c) => !used.has(id(c)));
  let won = 0;
  for (let it = 0; it < iters; it++) {
    const deck = base.slice();
    let n = deck.length;
    const draw = () => { const j = Math.floor(rng() * n); const c = deck[j]; deck[j] = deck[--n]; return c; };
    const hands = [];
    for (const w of opps) {
      let h = null;
      for (let t = 0; t < 25; t++) {
        const c1 = draw(), c2 = draw();
        if (!w || t === 24 || rng() < w([c1, c2], board)) { h = [c1, c2]; break; }
        deck[n++] = c1; deck[n++] = c2;
      }
      hands.push(h);
    }
    const full = board.slice();
    while (full.length < 5) full.push(draw());
    const me = evalHand(hole.concat(full));
    let best = true, ties = 1;
    for (const h of hands) {
      const s = evalHand(h.concat(full));
      if (s > me) { best = false; break; }
      if (s === me) ties++;
    }
    if (best) won += 1 / ties;
  }
  return won / iters;
}

/**
 * Same simulation as equity(), but also returns what the number is made of:
 * win/tie shares, how often hero is ahead on the current board, and which hands beat hero.
 */
export function equityDetail(hole, board, opps, iters, rng) {
  const used = new Set(hole.concat(board).map(id));
  const base = newDeck().filter((c) => !used.has(id(c)));
  let won = 0, wins = 0, ties = 0, ahead = 0;
  const beatBy = {};
  const nowMe = board.length >= 3 ? evalHand(hole.concat(board)) : 0;
  for (let it = 0; it < iters; it++) {
    const deck = base.slice();
    let n = deck.length;
    const draw = () => { const j = Math.floor(rng() * n); const c = deck[j]; deck[j] = deck[--n]; return c; };
    const hands = [];
    for (const w of opps) {
      let h = null;
      for (let t = 0; t < 25; t++) {
        const c1 = draw(), c2 = draw();
        if (!w || t === 24 || rng() < w([c1, c2], board)) { h = [c1, c2]; break; }
        deck[n++] = c1; deck[n++] = c2;
      }
      hands.push(h);
    }
    if (nowMe && hands.every((h) => evalHand(h.concat(board)) <= nowMe)) ahead++;
    const full = board.slice();
    while (full.length < 5) full.push(draw());
    const me = evalHand(hole.concat(full));
    let best = true, tie = 1, top = -1;
    for (const h of hands) {
      const s = evalHand(h.concat(full));
      if (s > top) top = s;
      if (s > me) best = false;
      else if (s === me) tie++;
    }
    if (best) { won += 1 / tie; if (tie > 1) ties++; else wins++; }
    else { const k = catOf(top); beatBy[k] = (beatBy[k] || 0) + 1; }
  }
  return { eq: won / iters, win: wins / iters, tie: ties / iters, lose: 1 - (wins + ties) / iters, ahead: nowMe ? ahead / iters : null, beatBy, iters };
}

/** Unseen cards that turn hero's draw into a straight or better (only when hero has less now). */
export function outsOf(hole, board) {
  if (board.length < 3 || board.length > 4) return null;
  const now = catOf(evalHand(hole.concat(board)));
  if (now >= 4) return null;
  const used = new Set(hole.concat(board).map(id));
  const outs = newDeck().filter((c) => !used.has(id(c)) && catOf(evalHand(hole.concat(board, [c]))) >= 4 && catOf(evalHand(board.concat([c]))) < 4);
  return outs.length ? outs : null;
}
