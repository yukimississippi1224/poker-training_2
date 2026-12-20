// Shared poker judgement used by the bots and the coach: bet sizes, preflop strategy
// (range data when a spot matches, simple rules otherwise) and opponent range estimates.
import { POS } from "./range.js";
import { classOf, PCT, evalHand, catOf, drawsOf } from "./cards.js";
import { legal, preflopSituation, potTotal } from "./holdem.js";

const half = (x) => Math.max(1, Math.round(x * 2) / 2);
const OOP = (pos) => pos === "SB" || pos === "BB";

/** Standard raise sizes for the player to act: [{ to, label }] (all-in is offered separately). */
export function raiseSizes(h) {
  const L = legal(h), p = h.players[h.toAct];
  if (!L.canRaise) return [];
  const out = [];
  if (h.street === 0) {
    const s = preflopSituation(h, h.toAct);
    let to = 0, label = "";
    if (s.n === 0) { to = (p.pos === "SB" && !s.limpers ? 3 : 2.5) + s.limpers; label = s.limpers ? "レイズ" : "オープン"; }
    else if (s.n === 1) { to = s.facing * (OOP(p.pos) ? 4 : 3) + s.callers * s.facing; label = "3bet"; }
    else if (s.n === 2) { to = s.facing * 2.3; label = "4bet"; }
    if (to) out.push({ to: half(to), label });
  } else if (h.currentBet === 0) {
    out.push({ to: half(L.pot * 0.33), label: "ベット 1/3" }, { to: half(L.pot * 0.75), label: "ベット 3/4" });
  } else {
    out.push({ to: half(h.currentBet * 3), label: "レイズ 3倍" });
  }
  return out
    .map((o) => ({ ...o, to: Math.max(o.to, L.minTo) }))
    .filter((o, i, a) => o.to < L.maxTo * 0.9 && a.findIndex((x) => x.to === o.to) === i);
}

// ---- preflop strategy ----------------------------------------------------------
const nearest = (list, key, target) => list.slice().sort((a, b) => Math.abs(POS.indexOf(a[key]) - POS.indexOf(target)) - Math.abs(POS.indexOf(b[key]) - POS.indexOf(target)))[0];

/** The range spot that fits this preflop situation, if any. exact = same positions and no extra callers. */
export function spotFor(spots, s) {
  if (s.type === "rfi") { const sp = spots.find((x) => x.kind === "rfi" && x.hero === s.pos); return sp ? { spot: sp, exact: true } : null; }
  if (s.type === "vs_open") {
    const list = spots.filter((x) => x.kind === "vs_open" && x.hero === s.pos && POS.indexOf(x.opener) < POS.indexOf(s.pos));
    const sp = list.find((x) => x.opener === s.opener) || nearest(list, "opener", s.opener);
    return sp ? { spot: sp, exact: sp.opener === s.opener && !s.callers && !s.limpers } : null;
  }
  if (s.type === "vs_3bet") {
    const list = spots.filter((x) => x.kind === "vs_3bet" && x.hero === s.pos);
    const sp = list.find((x) => x.villain === s.threeBettor) || nearest(list, "villain", s.threeBettor);
    return sp ? { spot: sp, exact: sp.villain === s.threeBettor && !s.callers } : null;
  }
  return null;
}

/** Rule-of-thumb mixed strategy from hand strength (p: 0 = best hand). */
function ruleStrategy(s, p) {
  const m = (o) => ({ f: 0, c: 0, r: 0, a: 0, ...o });
  switch (s.type) {
    case "rfi": return p <= 0.2 ? m({ r: 1 }) : m({ f: 1 });
    case "limped": return p <= 0.1 ? m({ r: 0.85, c: 0.15 }) : p <= 0.25 ? m({ c: 0.5, r: 0.2, f: 0.3 }) : m({ f: 0.85, c: 0.15 });
    case "bb_option": return p <= 0.15 ? m({ r: 0.75, c: 0.25 }) : p <= 0.3 ? m({ r: 0.2, c: 0.8 }) : m({ c: 1 });
    case "vs_open":
      if (p <= 0.035) return m({ r: 0.85, c: 0.15 });
      if (p <= 0.12) return m({ c: 0.7, r: 0.15, f: 0.15 });
      if (p <= (s.pos === "BB" ? 0.4 : 0.2)) return m({ c: 0.5, f: 0.5 });
      return m({ f: 1 });
    case "vs_3bet": return p <= 0.025 ? m({ r: 0.7, c: 0.3 }) : p <= 0.08 ? m({ c: 0.7, f: 0.3 }) : m({ f: 1 });
    case "cold_3bet": return p <= 0.02 ? m({ r: 0.6, c: 0.4 }) : p <= 0.045 ? m({ c: 0.6, f: 0.4 }) : m({ f: 1 });
    default: return p <= 0.015 ? m({ a: 0.8, c: 0.2 }) : p <= 0.03 ? m({ a: 0.3, c: 0.3, f: 0.4 }) : m({ f: 1 });
  }
}

/**
 * Preflop strategy for player i: { fr: {f,c,r,a}, src: "range"|"rule", spot, exact, sit, cls, p }.
 * Range data is used when a spot matches (closest positions if not exact); rules fill the gaps.
 */
export function preStrategy(spots, h, i) {
  const sit = preflopSituation(h, i);
  const cls = classOf(h.players[i].cards), p = PCT[cls];
  const m = spotFor(spots, sit);
  // Range data assumes a plain line; with limpers or extra callers in front, use it only when close enough.
  if (m && (m.exact || sit.callers + sit.limpers <= 1)) return { fr: m.spot.hands[cls], src: "range", spot: m.spot, exact: m.exact, sit, cls, p };
  return { fr: ruleStrategy(sit, p), src: "rule", sit, cls, p };
}

// ---- what an opponent is likely to hold -------------------------------------------
const OPEN_W = { UTG: 0.16, HJ: 0.2, CO: 0.27, BTN: 0.43, SB: 0.4, BB: 0.15 };
const taper = (p, x) => (p <= x ? 1 : Math.max(0, 1 - (p - x) / 0.06));

/** What the actions so far say about player j: preflop top-x%, and how postflop action narrows it. */
function rangeParams(h, j) {
  const pre = h.log.filter((e) => e.street === 0);
  const mine = pre.filter((e) => e.seat === j);
  const last = mine[mine.length - 1];
  const pos = h.players[j].pos;
  let x = 1, capPremium = false, why = "プリフロップの情報なし";
  if (last) {
    const raisesBefore = pre.slice(0, pre.indexOf(last)).filter((e) => e.type === "raise" || e.type === "bet" || (e.type === "allin" && e.to > 1)).length;
    if (last.type === "raise" || last.type === "allin") {
      x = raisesBefore === 0 ? OPEN_W[pos] : raisesBefore === 1 ? 0.07 : 0.03;
      why = raisesBefore === 0 ? pos + " からのオープン" : raisesBefore === 1 ? "3bet" : "4bet以上";
    } else if (last.type === "call") {
      if (raisesBefore === 0) { x = pos === "SB" ? 0.6 : 0.45; why = "リンプ・チェック"; }
      else if (raisesBefore === 1) { x = pos === "BB" ? 0.45 : 0.2; capPremium = true; why = "オープンにコール（AA・KKなどは3betするので少なめ）"; }
      else { x = raisesBefore === 2 ? 0.07 : 0.03; capPremium = raisesBefore === 2; why = "3bet以上にコール"; }
    } else if (last.type === "check") why = "BBでチェック";
  }
  const post = h.log.filter((e) => e.street > 0 && e.seat === j);
  const aggr = post.some((e) => e.type === "bet" || e.type === "raise" || e.type === "allin");
  const called = post.some((e) => e.type === "call");
  return { x, capPremium, aggr, called, why, pos };
}

/** Weight function (cards, board) => 0..1 for player j, from the actions seen so far. */
export function rangeWeight(h, j) {
  const { x, capPremium, aggr, called } = rangeParams(h, j);
  return (cards, board) => {
    const p = PCT[classOf(cards)];
    let w = taper(p, x);
    if (capPremium && p < 0.02) w *= 0.4;
    if (w <= 0 || !board.length || (!aggr && !called)) return w;
    const improved = catOf(evalHand(cards.concat(board))) > catOf(evalHand(board));
    const d = board.length < 5 ? drawsOf(cards, board) : { fd: false, oe: false };
    const strong = improved || d.fd || d.oe;
    if (aggr && !strong) w *= 0.35;
    else if (called && !strong) w *= 0.45;
    return w;
  };
}

/** The same range estimate in words, for the coach's explanation. */
export function rangeText(h, j) {
  const r = rangeParams(h, j);
  let t = "<b>" + r.pos + "</b>: " + r.why + " → 上位 約" + Math.round(Math.min(1, r.x) * 100) + "% のハンド";
  if (r.aggr) t += "。フロップ以降にベット・レイズしたので、ボードに当たった手やドローを中心に（当たっていない手は約1/3に減らす）";
  else if (r.called) t += "。フロップ以降にコールしたので、ボードに当たった手やドローを多めに（当たっていない手は約半分に減らす）";
  else t += "。フロップ以降はチェックのみなので、絞り込みなし";
  return t + "。";
}

/** Facts about the current decision used by bots and the coach. */
export function decisionFacts(h, i) {
  const L = legal(h), p = h.players[i];
  const opps = h.players.filter((q) => q.seat !== i && !q.folded);
  const need = L.toCall > 0 ? L.toCall / (L.pot + L.toCall) : 0;
  const spr = Math.min(p.stack, ...opps.map((q) => q.stack + q.bet)) / Math.max(1, L.pot);
  const d = h.board.length >= 3 && h.board.length < 5 ? drawsOf(p.cards, h.board) : { fd: false, oe: false, gut: false };
  return { L, opps, need, spr, draw: d.fd || d.oe, draws: d, pot: potTotal(h) };
}
