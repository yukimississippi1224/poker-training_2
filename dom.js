// Small HTML helpers shared by the views.
import { R, KEYS, gridName } from "./range.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const pc = (x) => Math.round(x * 100) + "%";
export const pc1 = (x) => (x * 100).toFixed(1) + "%";

export const COL = { f: "var(--fold)", c: "var(--call)", r: "var(--raise)", a: "var(--allin)" };
const SUITS = [{ g: "♠", red: false }, { g: "♥", red: true }, { g: "♦", red: true }, { g: "♣", red: false }];

export function cardHTML(c) {
  const su = SUITS[c.s];
  return '<div class="card' + (su.red ? " red" : "") + '"><span class="rk">' + (R[c.r] === "T" ? "10" : R[c.r]) +
    '</span><span class="st">' + su.g + "</span></div>";
}

/** Horizontal stacked bar of a hand's strategy. */
export function mixBar(fr, cls = "bar") {
  return '<div class="' + cls + '">' + KEYS.map((k) => (fr[k] > 0.001 ? '<i style="width:' + fr[k] * 100 + "%;background:" + COL[k] + '"></i>' : "")).join("") + "</div>";
}

export function legend(names, fr, keys = KEYS) {
  return '<div class="legend">' + keys.map((k) => '<span><s style="background:' + COL[k] + '"></s>' + names[k] + (fr ? " <b>" + pc(fr[k]) + "</b>" : "") + "</span>").join("") + "</div>";
}

function cellBg(f) {
  const a = f.a * 100, r = (f.a + f.r) * 100, c = (f.a + f.r + f.c) * 100;
  return "linear-gradient(90deg,var(--allin) 0 " + a + "%,var(--raise) " + a + "% " + r + "%,var(--call) " + r + "% " + c + "%,var(--fold) " + c + "% 100%)";
}

/**
 * 13x13 range chart.
 * opts: { mark: handClass to outline, picked: a second hand to outline (tapped), paint: {hand: action}
 *         to show instead of the strategy, wrong: Set of hands to flag, id, interactive }
 */
export function gridHTML(sp, opts = {}) {
  const { mark, picked, paint, wrong, id, interactive } = opts;
  let h = '<div class="grid' + (interactive ? " interactive" : "") + '"' + (id ? ' id="' + id + '"' : "") + ' role="img" aria-label="レンジ表">';
  for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    const name = gridName(i, j);
    const f = paint ? { f: 0, c: 0, r: 0, a: 0, [paint[name] || "f"]: 1 } : sp.hands[name];
    const cls = ["cell"];
    if (f.f > 0.5) cls.push("mostlyfold");
    if (name === mark) cls.push("me");
    if (name === picked) cls.push("picked");
    if (wrong && wrong.has(name)) cls.push("wrong");
    h += '<div class="' + cls.join(" ") + '" data-h="' + name + '" style="background:' + cellBg(f) + '">' + name + "</div>";
  }
  return h + "</div>";
}

export function relTime(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "まもなく";
  if (m < 60) return m + "分後";
  const h = Math.round(m / 60);
  if (h < 24) return h + "時間後";
  return Math.round(h / 24) + "日後";
}
