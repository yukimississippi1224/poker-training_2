// Computer opponents, four strength levels. Pure: randomness comes in through ctx.rng.
import { PCT, classOf, equity, evalHand, catOf } from "./cards.js";
import { legal } from "./holdem.js";
import { raiseSizes, preStrategy, rangeWeight, decisionFacts } from "./reads.js";

export const LEVELS = [
  { id: 1, name: "初心者", desc: "何でも参加してコールしがち。ブラフはほとんどしない。" },
  { id: 2, name: "中級", desc: "強い手で素直に打ち、弱い手は降りる。読みやすい。" },
  { id: 3, name: "上級", desc: "プリフロップはレンジ表どおり。勝率とポットオッズで判断し、Cベットやセミブラフも打つ。" },
  { id: 4, name: "エキスパート", desc: "ブラフとサイズを混ぜてくる。あなたの降りすぎ・打ちすぎにも合わせて調整する。" },
];

const OPEN_W = { UTG: 0.15, HJ: 0.19, CO: 0.26, BTN: 0.42, SB: 0.36, BB: 0 };

function sample(fr, rng) {
  let x = rng() * Object.values(fr).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(fr)) { if ((x -= v) < 0) return k; }
  return "f";
}

/** Turn an f/c/r/a choice into a concrete action. */
function toAction(h, k, sizeTo) {
  const L = legal(h);
  if (k === "a") return L.canRaise ? { type: "allin" } : { type: L.canCheck ? "check" : "call" };
  if (k === "r") {
    if (!L.canRaise) return { type: L.canCheck ? "check" : "call" };
    const to = sizeTo ?? raiseSizes(h)[0]?.to;
    return to && to < L.maxTo * 0.9 ? { type: "raise", to } : { type: "allin" };
  }
  if (k === "c") return { type: L.canCheck ? "check" : "call" };
  return { type: L.canCheck ? "check" : "fold" };
}

// ---- preflop ----------------------------------------------------------------------
function preflop(h, i, lv, ctx) {
  const rng = ctx.rng;
  if (lv >= 3) {
    const st = preStrategy(ctx.spots, h, i);
    return toAction(h, sample(st.fr, rng), null);
  }
  const p = h.players[i], L = legal(h);
  const pct = PCT[classOf(p.cards)] + (rng() - 0.5) * (lv === 1 ? 0.2 : 0.06);
  const raises = h.log.filter((e) => e.street === 0 && (e.type === "raise" || e.type === "allin")).length;
  let k = "f";
  if (lv === 1) {
    if (raises === 0) k = pct < 0.06 ? "r" : pct < 0.55 ? "c" : "f";
    else if (raises === 1) k = pct < 0.03 ? "r" : pct < 0.45 && L.toCall <= 12 ? "c" : "f";
    else k = pct < 0.02 ? "a" : pct < 0.15 && L.toCall <= 30 ? "c" : "f";
  } else {
    if (raises === 0) k = pct < OPEN_W[p.pos] * 0.85 ? "r" : p.pos === "SB" && pct < 0.35 ? "c" : "f";
    else if (raises === 1) k = pct < 0.03 ? "r" : pct < (p.pos === "BB" ? 0.3 : 0.13) ? "c" : "f";
    else if (raises === 2) k = pct < 0.02 ? "r" : pct < 0.06 ? "c" : "f";
    else k = pct < 0.015 ? "a" : "f";
  }
  return toAction(h, k, null);
}

// ---- postflop ---------------------------------------------------------------------
const bet = (h, frac) => {
  const L = legal(h);
  const to = Math.max(L.minTo, Math.round(L.pot * frac * 2) / 2);
  return to >= L.maxTo * 0.85 ? { type: "allin" } : { type: "raise", to };
};

/** Rough made-hand level without simulation: 0 nothing, 1 weak pair, 2 good pair, 3 two pair or better. */
function madeLevel(cards, board) {
  const sc = evalHand(cards.concat(board)), cat = catOf(sc);
  if (cat <= catOf(evalHand(board))) return 0;
  if (cat >= 2) return 3;
  const pv = Math.floor(sc / 13 ** 4) % 13;
  const top = Math.max(...board.map((c) => 12 - c.r));
  return pv >= top ? 2 : 1;
}

function beginner(h, i, ctx, f) {
  const rng = ctx.rng, p = h.players[i], L = f.L;
  const s = madeLevel(p.cards, h.board);
  if (L.toCall > 0) {
    const ratio = L.toCall / Math.max(1, L.pot);
    if (s >= 3) return rng() < 0.3 && L.canRaise ? { type: "raise", to: Math.max(L.minTo, h.currentBet * 3) } : { type: "call" };
    if (s === 2) return { type: "call" };
    if (s === 1) return ratio <= 1 || rng() < 0.3 ? { type: "call" } : { type: "fold" };
    if (f.draw) return ratio <= 0.8 ? { type: "call" } : { type: "fold" };
    return ratio <= 0.4 && rng() < 0.4 ? { type: "call" } : { type: "fold" };
  }
  if (s >= 2 && rng() < 0.7) return bet(h, 0.5);
  if (s === 1 && rng() < 0.25) return bet(h, 0.4);
  if (f.draw && rng() < 0.1) return bet(h, 0.5);
  return rng() < 0.03 ? bet(h, 0.5) : { type: "check" };
}

function thinker(h, i, lv, ctx, f) {
  const rng = ctx.rng, p = h.players[i], L = f.L, n = f.opps.length;
  const weights = f.opps.map((q) => (lv === 2 ? null : rangeWeight(h, q.seat)));
  const E = equity(p.cards, h.board, weights, lv === 2 ? 150 : lv === 3 ? 250 : 400, rng);
  const river = h.street === 3;
  // Expert reads the hero: folds a lot to bets -> bluff more; bets a lot -> call lighter.
  const hs = ctx.heroStats || {};
  const heroIn = f.opps.some((q) => q.seat === ctx.heroSeat);
  const heroFolds = lv === 4 && heroIn && hs.faced >= 4 && hs.foldsToBet / hs.faced > 0.55;
  const heroAggro = lv === 4 && heroIn && hs.aggr + hs.passive >= 6 && hs.aggr / (hs.aggr + hs.passive) > 0.55;
  const raiseTh = (lv === 2 ? 0.8 : lv === 3 ? 0.7 : 0.68) + (n > 1 ? 0.1 : 0);

  if (L.toCall > 0) {
    const margin = lv === 2 ? 0.06 : lv === 3 ? 0.02 : heroAggro ? -0.05 : 0;
    if (E > raiseTh && L.canRaise && rng() < (lv === 2 ? 1 : lv === 3 ? 0.75 : 0.65)) return { type: "raise", to: Math.max(L.minTo, h.currentBet * 3) };
    if (E >= f.need + margin) return { type: "call" };
    if (f.draw && !river && E >= f.need - (lv >= 3 ? 0.08 : 0.03)) {
      if (lv >= 3 && L.canRaise && n === 1 && rng() < (lv === 4 ? 0.18 : 0.12)) return { type: "raise", to: Math.max(L.minTo, h.currentBet * 3) };
      return { type: "call" };
    }
    if (lv === 4 && n === 1 && !river && rng() < 0.04 && L.canRaise) return { type: "raise", to: Math.max(L.minTo, h.currentBet * 3) };
    return { type: "fold" };
  }

  const valueTh = (n === 1 ? 0.6 : n === 2 ? 0.5 : 0.42) + (lv === 2 ? 0.05 : 0);
  if (E > valueTh) {
    if (lv === 4 && E > 0.85 && !river && rng() < 0.12) return { type: "check" };
    if (lv === 2) return bet(h, 0.66);
    if (lv === 3) return bet(h, E > 0.75 ? 0.75 : 0.5);
    const r = rng();
    return bet(h, E > 0.8 ? (r < 0.5 ? 1 : 0.75) : r < 0.5 ? 0.33 : 0.66);
  }
  const wasAggressor = h.aggr[h.street - 1] === i;
  if (lv >= 3 && wasAggressor && n === 1 && h.street === 1 && rng() < (lv === 3 ? 0.55 : 0.5)) return bet(h, lv === 3 ? 0.4 : 0.33);
  if (f.draw && !river && rng() < (lv === 2 ? 0.15 : lv === 3 ? 0.35 : 0.45)) return bet(h, 0.6);
  if (river && n === 1 && E < 0.2 && lv >= 3 && rng() < (lv === 3 ? 0.08 : heroFolds ? 0.33 : 0.18)) return bet(h, 0.7);
  if (lv === 4 && heroFolds && n === 1 && !river && rng() < 0.25) return bet(h, 0.5);
  return { type: "check" };
}

/** Decide an action for the player to act. ctx: { spots, rng, heroSeat, heroStats }. */
export function botAction(h, level, ctx) {
  const i = h.toAct;
  if (h.street === 0) return preflop(h, i, level, ctx);
  const f = decisionFacts(h, i);
  return level === 1 ? beginner(h, i, ctx, f) : thinker(h, i, level, ctx, f);
}
