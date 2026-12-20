// Spot presentation helpers: action names, sizes, table seats, pot odds. Pure functions.
import { POS, KEYS } from "./range.js";

/** Quiz categories shown as filter chips. */
export const CATS = [["all", "すべて"], ["pre", "プリフロップ"], ["flop", "フロップ"], ["turn", "ターン"], ["river", "リバー"], ["hard", "難問"]];
/** Finer kinds, used for grouping and stats. */
export const KINDS = [["rfi", "オープン"], ["vs_open", "vs オープン"], ["vs_3bet", "vs 3bet"], ["pre", "特殊プリフロップ"], ["flop", "フロップ"], ["turn", "ターン"], ["river", "リバー"]];
export const KIND_LABEL = Object.fromEntries(KINDS);
export const catOf = (kind) => (["rfi", "vs_open", "vs_3bet", "pre"].includes(kind) ? "pre" : kind);

/** Answer options for a spot: [{ k, t: tone f/c/r/a, name, sub }]. */
export function optionsOf(sp) {
  if (sp.fixed) return sp.opts;
  const nm = actionNames(sp), sz = actionSizes(sp);
  return KEYS.map((k) => ({ k, t: k, name: nm[k], sub: sz[k] }));
}

/**
 * Everything the table needs: seats (with stack, bet in front, action tag, state),
 * dead money in the middle, and the board.
 * state: "hero" | "in" (still in the hand) | "fold"
 */
export function tableOf(sp) {
  if (sp.fixed) {
    const seats = POS.map((p) => {
      const bet = (sp.bets && sp.bets[p]) || 0;
      const inHand = p === sp.hero || sp.opp.includes(p);
      return { pos: p, state: p === sp.hero ? "hero" : inHand ? "in" : "fold", bet: inHand ? bet : 0, stack: inHand ? sp.stack - bet : null, tag: (sp.acts && sp.acts[p]) || (inHand ? "" : "FOLD") };
    });
    return { seats, mid: sp.pot, board: sp.boardCards };
  }
  const hi = POS.indexOf(sp.hero);
  let mid = 0;
  const seats = POS.map((p) => ({ pos: p, state: "in", bet: 0, stack: 100, tag: "" }));
  const fold = (i) => { mid += blindOf(POS[i]); Object.assign(seats[i], { state: "fold", bet: 0, stack: null, tag: "FOLD" }); };
  const put = (i, amt, tag) => { Object.assign(seats[i], { bet: amt, stack: 100 - amt, tag: tag || "" }); };
  POS.forEach((p, i) => { if (blindOf(p)) put(i, blindOf(p)); });
  if (sp.kind === "rfi") {
    for (let i = 0; i < hi; i++) fold(i);
  } else if (sp.kind === "vs_open") {
    const op = POS.indexOf(sp.opener);
    for (let i = 0; i < hi; i++) if (i !== op) fold(i);
    put(op, sp.open, "RAISE");
  } else {
    const v = POS.indexOf(sp.villain);
    for (let i = 0; i < 6; i++) if (i !== hi && i !== v) fold(i);
    put(hi, sp.open, "RAISE");
    put(v, sp.three, "3BET");
  }
  seats[hi].state = "hero";
  return { seats, mid, board: [] };
}

export const fmtBB = (x) => Math.round(x * 10) / 10 + "bb";

export function actionNames(sp) {
  return {
    f: "フォールド",
    c: sp.kind === "rfi" ? "リンプ" : "コール",
    r: sp.kind === "rfi" ? "オープン" : sp.kind === "vs_open" ? "3bet" : "4bet",
    a: "オールイン",
  };
}

export function actionSizes(sp) {
  const r = sp.kind === "rfi" ? sp.open : sp.kind === "vs_open" ? sp.three : sp.four;
  return { f: "", c: sp.kind === "rfi" ? "1bb" : "", r: fmtBB(r), a: "100bb" };
}

/** Actions that appear anywhere in the spot (fold always included). */
export function usedActions(sp) {
  return KEYS.filter((k) => k === "f" || sp.pct[k] > 0.001);
}

const blindOf = (p) => (p === "SB" ? 0.5 : p === "BB" ? 1 : 0);

/**
 * Pot before hero acts, amount hero must add to call, and the equity a call needs
 * (ignoring rake and future streets).
 */
export function potOdds(sp) {
  if (sp.kind === "rfi") return null;
  if (sp.kind === "vs_open") {
    const pot = 1.5 - blindOf(sp.opener) + sp.open;
    const call = sp.open - blindOf(sp.hero);
    return { pot, call, need: call / (pot + call) };
  }
  const pot = 1.5 - blindOf(sp.hero) - blindOf(sp.villain) + sp.open + sp.three;
  const call = sp.three - sp.open;
  return { pot, call, need: call / (pot + call) };
}

