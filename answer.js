// GTO-style answer pieces shared by the drills and play mode:
// a one-line answer first, the range chart behind a button, the long explanation behind another.
import { actionNames, usedActions } from "./spot.js";
import { rangeLogic } from "./insights.js";
import { esc, pc, pc1, COL, mixBar, gridHTML } from "./dom.js";

export const band = (f) => (f >= 0.5 ? "主力" : f >= 0.15 ? "混ぜる" : f >= 0.03 ? "まれ" : "なし");

/** "[goal] one sentence" — the answer in a single line. */
export function oneLine(goal, text) {
  if (!text) return "";
  return '<p class="ans-one">' + (goal ? '<span class="goal">' + esc(goal) + "</span>" : "") + esc(text) + "</p>";
}

/** Small toggle button for the answer header (range chart). */
export function toolButton(cmd, on, label, v = "") {
  return '<button class="tool" data-cmd="' + cmd + '"' + (v !== "" ? ' data-v="' + v + '"' : "") + ' aria-pressed="' + !!on + '">' + label + "</button>";
}

/** "解説を見たい方はこちら" toggle. */
export function moreButton(cmd, open, v = "") {
  return '<button class="more" data-cmd="' + cmd + '"' + (v !== "" ? ' data-v="' + v + '"' : "") + ' aria-expanded="' + !!open + '">' +
    (open ? "解説を閉じる" : "解説を見たい方はこちら") + '<span aria-hidden="true">' + (open ? "▴" : "▾") + "</span></button>";
}

/**
 * Range chart for a preflop spot, GTO-trainer style.
 * mark: the hero's hand (outlined). sel: a hand the user tapped, explained under the chart.
 * exact: show exact % (imported solver data) instead of bands.
 */
export function rangePanel(sp, mark, sel, { exact = false, gridId = "fb-grid" } = {}) {
  const nm = actionNames(sp), used = usedActions(sp), fq = (f) => (exact ? pc(f) : band(f));
  const order = ["a", "r", "c", "f"].filter((k) => used.includes(k));
  let h = '<div class="rpanel">';
  h += '<div class="rp-head"><b>' + esc(sp.label) + '</b><span>レンジ全体</span></div>';
  h += '<div class="rp-sum">' + order.map((k) => '<span><s style="background:' + COL[k] + '"></s>' + nm[k] + " <b>" + pc1(sp.pct[k]) + "</b></span>").join("") + "</div>";
  h += gridHTML(sp, { mark, picked: sel && sel !== mark ? sel : null, id: gridId, interactive: true });
  const hand = sel || null;
  if (hand && sp.hands[hand]) {
    const fr = sp.hands[hand];
    const L = rangeLogic(sp, hand, fr);
    const acts = order.filter((k) => fr[k] >= 0.03).sort((x, y) => fr[y] - fr[x]);
    h += '<div class="rp-hand"><div class="rp-hand-top"><b>' + esc(hand) + "</b>" + (hand === mark ? '<span class="rp-you">あなたの手</span>' : "") +
      '<span class="rp-acts">' + acts.map((k) => nm[k] + " " + fq(fr[k])).join(" / ") + "</span></div>" + mixBar(fr, "bar sm") + oneLine(L.goal, L.logic) + "</div>";
  } else {
    h += '<p class="fine rp-hint">マスをタップすると、そのハンドの戦略と理由が出ます。</p>';
  }
  if (!sp.imported) h += '<p class="fine">近似データ。頻度は「主力・混ぜる・まれ」の目安で見てください。</p>';
  return h + "</div>";
}
