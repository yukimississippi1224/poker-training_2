// Hand-authored situations: a fixed hand, board and action line with a 2–4 option answer.
// They behave like a range spot with a single "hand" ("*") so the learning engine can treat both alike.
import { R, POS } from "./range.js";

export const SCENARIO_HAND = "*";
const SUIT = { s: 0, h: 1, d: 2, c: 3 };
const TONES = ["f", "c", "r", "a"];

/** "AhKd" → [{r,s},{r,s}] (rank index into R, suit index ♠♥♦♣). */
export function parseCards(str) {
  const out = [];
  for (let i = 0; i + 1 < (str || "").length; i += 2) {
    const r = R.indexOf(str[i].toUpperCase()), s = SUIT[str[i + 1].toLowerCase()];
    if (r < 0 || s === undefined) throw new Error("bad card: " + str.slice(i, i + 2));
    out.push({ r, s });
  }
  return out;
}

/** Validate and shape one scenario. Throws on malformed data. */
export function finalizeScenario(raw) {
  const id = raw.id;
  if (!id) throw new Error("scenario without id");
  if (!["pre", "flop", "turn", "river"].includes(raw.kind)) throw new Error(id + ": bad kind");
  if (!POS.includes(raw.hero)) throw new Error(id + ": bad hero");
  if (!Array.isArray(raw.opts) || raw.opts.length < 2 || raw.opts.length > 4) throw new Error(id + ": 2–4 options");
  if (!Array.isArray(raw.freq) || raw.freq.length !== raw.opts.length) throw new Error(id + ": freq/opts length");
  const sum = raw.freq.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 0.011) throw new Error(id + ": freq sums to " + sum);
  const level = raw.level === undefined ? 2 : raw.level;
  if (![1, 2, 3].includes(level)) throw new Error(id + ": level must be 1, 2 or 3");
  const cards = parseCards(raw.hand);
  const board = parseCards(raw.board);
  if (cards.length !== 2) throw new Error(id + ": hand needs 2 cards");
  const want = { pre: 0, flop: 3, turn: 4, river: 5 }[raw.kind];
  if (board.length !== want) throw new Error(id + ": board has " + board.length + " cards");
  const seen = new Set();
  [...cards, ...board].forEach((c) => { const k = c.r + "-" + c.s; if (seen.has(k)) throw new Error(id + ": duplicate card"); seen.add(k); });

  const opts = raw.opts.map(([t, name, sub], i) => {
    if (!TONES.includes(t)) throw new Error(id + ": bad tone " + t);
    return { k: String(i), t, name, sub: sub || "", why: raw.reasons ? raw.reasons[i] : "" };
  });
  if (raw.reasons !== undefined && (!Array.isArray(raw.reasons) || raw.reasons.length !== raw.opts.length)) throw new Error(id + ": reasons must match opts");
  if (raw.theme !== undefined && !Array.isArray(raw.theme)) throw new Error(id + ": theme must be a list");
  const fr = {};
  opts.forEach((o, i) => { fr[o.k] = raw.freq[i]; });
  return {
    ...raw, level, fixed: true, label: raw.title, cards, boardCards: board, opts,
    hands: { [SCENARIO_HAND]: fr },
  };
}

export function loadScenarios(list) {
  const ok = [], errors = [];
  (list || []).forEach((r) => { try { ok.push(finalizeScenario(r)); } catch (e) { errors.push(e.message); } });
  return { scenarios: ok, errors };
}
