// No-limit hold'em hand engine for one 6-max table. Pure state + functions, no DOM.
// Amounts are in big blinds. Every hand starts with full stacks (cash game, auto top-up).
import { newDeck, shuffle, evalHand } from "./cards.js";

export const FROM_BTN = ["BTN", "SB", "BB", "UTG", "HJ", "CO"];
export const STREET = ["プリフロップ", "フロップ", "ターン", "リバー"];
const r2 = (x) => Math.round(x * 100) / 100;

export function newTable({ seats = 6, stack = 100, button = 0 } = {}) {
  return { n: seats, stack, button, handNo: 0 };
}

function put(h, p, amt) {
  const a = r2(Math.min(amt, p.stack));
  p.stack = r2(p.stack - a); p.bet = r2(p.bet + a); p.total = r2(p.total + a);
  if (p.stack <= 0) p.allin = true;
  return a;
}

/** Deal a new hand. The button moves one seat each hand. */
export function startHand(table, rng) {
  const n = table.n, b = table.button;
  const deck = shuffle(newDeck(), rng);
  const players = Array.from({ length: n }, (_, s) => ({
    seat: s, pos: FROM_BTN[(s - b + n) % n], stack: table.stack, cards: [deck.pop(), deck.pop()],
    bet: 0, total: 0, folded: false, allin: false, acted: false,
  }));
  const h = { players, deck, board: [], street: 0, button: b, pot: 0, currentBet: 1, minRaise: 1, toAct: -1, log: [], done: false, result: null, aggr: [-1, -1, -1, -1] };
  put(h, players[(b + 1) % n], 0.5);
  put(h, players[(b + 2) % n], 1);
  h.toAct = nextToAct(h, (b + 2) % n);
  table.handNo++;
  return h;
}

export const potTotal = (h) => r2(h.pot + h.players.reduce((a, p) => a + p.bet, 0));
const needsToAct = (h, p) => !p.folded && !p.allin && (!p.acted || p.bet < h.currentBet);

function nextToAct(h, from) {
  const n = h.players.length;
  for (let k = 1; k <= n; k++) { const p = h.players[(from + k) % n]; if (needsToAct(h, p)) return p.seat; }
  return -1;
}

/** What the player to act may do. Amounts are "raise to" totals for this street. */
export function legal(h) {
  const p = h.players[h.toAct];
  const toCall = r2(Math.min(h.currentBet - p.bet, p.stack));
  const maxTo = r2(p.bet + p.stack);
  const others = h.players.filter((q) => q !== p && !q.folded && !q.allin);
  const canRaise = maxTo > h.currentBet && others.length > 0;
  return { toCall, canCheck: toCall <= 0, minTo: r2(Math.min(h.currentBet + h.minRaise, maxTo)), maxTo, canRaise, pot: potTotal(h) };
}

/**
 * Apply an action for the player to act: { type: fold|check|call|raise|allin, to }.
 * Out-of-range sizes are clamped; a raise that is not allowed becomes a call.
 */
export function act(h, a) {
  if (h.done) return h;
  const i = h.toAct, p = h.players[i], L = legal(h);
  let type = a.type;
  if (type === "fold" && L.canCheck) type = "check";
  if (type === "check" && !L.canCheck) type = "call";
  if ((type === "raise" || type === "allin") && !L.canRaise) type = L.canCheck ? "check" : "call";
  const e = { street: h.street, seat: i, pos: p.pos, type, add: 0, to: 0 };
  if (type === "fold") p.folded = true;
  else if (type === "call") e.add = put(h, p, L.toCall);
  else if (type === "raise" || type === "allin") {
    let to = type === "allin" ? L.maxTo : r2(Math.max(L.minTo, Math.min(L.maxTo, a.to || 0)));
    if (to >= L.maxTo) type = "allin";
    const inc = r2(to - h.currentBet);
    e.type = h.currentBet === 0 && type === "raise" ? "bet" : type;
    e.add = put(h, p, to - p.bet);
    if (inc >= h.minRaise) h.minRaise = inc;
    if (p.bet > h.currentBet) {
      h.currentBet = p.bet;
      h.players.forEach((q) => { if (q !== p) q.acted = false; });
      h.aggr[h.street] = i;
    }
  }
  e.to = p.bet;
  e.allin = p.allin;
  p.acted = true;
  h.log.push(e);
  proceed(h);
  return h;
}

function proceed(h) {
  const live = h.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(h, false);
  const nxt = nextToAct(h, h.toAct);
  if (nxt >= 0) { h.toAct = nxt; return; }
  // Betting round over: move bets into the pot and deal on.
  h.players.forEach((p) => { h.pot = r2(h.pot + p.bet); p.bet = 0; p.acted = false; });
  h.currentBet = 0; h.minRaise = 1;
  if (h.street === 3) return finish(h, true);
  dealStreet(h);
  if (live.filter((p) => !p.allin).length <= 1) {
    while (h.street < 3) dealStreet(h);
    return finish(h, true);
  }
  h.toAct = nextToAct(h, h.button);
}

function dealStreet(h) {
  h.street++;
  const k = h.street === 1 ? 3 : 1;
  for (let i = 0; i < k; i++) h.board.push(h.deck.pop());
}

/** Pay out, with side pots when someone is all-in for less. */
function finish(h, showdown) {
  h.players.forEach((p) => { h.pot = r2(h.pot + p.bet); p.bet = 0; });
  const n = h.players.length, pay = new Array(n).fill(0);
  const live = h.players.filter((p) => !p.folded);
  const scores = {};
  if (!showdown) pay[live[0].seat] = h.pot;
  else {
    live.forEach((p) => { scores[p.seat] = evalHand(p.cards.concat(h.board)); });
    const levels = [...new Set(live.map((p) => p.total))].sort((a, b) => a - b);
    let prev = 0;
    levels.forEach((lvl) => {
      const part = h.players.reduce((a, p) => a + Math.max(0, Math.min(p.total, lvl) - prev), 0);
      const elig = live.filter((p) => p.total >= lvl);
      const best = Math.max(...elig.map((p) => scores[p.seat]));
      const win = elig.filter((p) => scores[p.seat] === best);
      win.forEach((p) => { pay[p.seat] += part / win.length; });
      prev = lvl;
    });
    const rest = h.pot - pay.reduce((a, b) => a + b, 0);
    if (rest > 0.001) { const best = live.reduce((x, y) => (scores[y.seat] > scores[x.seat] ? y : x)); pay[best.seat] += rest; }
  }
  h.done = true; h.toAct = -1;
  h.result = { showdown, scores, pay: pay.map(r2), net: h.players.map((p) => r2(pay[p.seat] - p.total)) };
}

/** Move the button for the next hand. */
export function nextButton(table) { table.button = (table.button + 1) % table.n; }

/** Preflop line so far, as seen by player i: raises, callers, limpers, what i did. */
export function preflopSituation(h, i) {
  const pre = h.log.filter((e) => e.street === 0);
  const raises = pre.filter((e) => e.type === "raise" || e.type === "bet" || (e.type === "allin" && e.to > 1));
  const me = h.players[i];
  const myRaise = raises.findIndex((e) => e.seat === i);
  const after = (k) => pre.slice(pre.indexOf(raises[k]) + 1);
  const res = { n: raises.length, opener: raises[0] && h.players[raises[0].seat].pos, limpers: 0, callers: 0, type: "", pos: me.pos };
  if (!raises.length) {
    res.limpers = pre.filter((e) => e.type === "call").length;
    res.type = res.limpers ? (me.pos === "BB" ? "bb_option" : "limped") : "rfi";
  } else if (raises.length === 1) {
    res.callers = after(0).filter((e) => e.type === "call").length;
    res.limpers = pre.slice(0, pre.indexOf(raises[0])).filter((e) => e.type === "call").length;
    res.type = "vs_open";
  } else if (raises.length === 2 && myRaise === 0) {
    res.threeBettor = h.players[raises[1].seat].pos;
    res.callers = after(1).filter((e) => e.type === "call").length + after(0).filter((e) => e.type === "call" && pre.indexOf(e) < pre.indexOf(raises[1])).length;
    res.type = "vs_3bet";
  } else if (raises.length === 2) res.type = "cold_3bet";
  else res.type = "vs_4bet";
  res.facing = raises.length ? raises[raises.length - 1].to : 1;
  return res;
}
