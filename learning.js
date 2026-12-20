// Learning engine: spaced-repetition deck of missed hands, adaptive spot choice, dealing.
// Pure functions; randomness and time are passed in so the logic is testable.
import { R, combos } from "./range.js";
import { mixedness } from "./scoring.js";

const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
/** Wait before an item in box n is due again. Box 0 = just missed. */
export const INTERVALS = [1 * MIN, 10 * MIN, 1 * DAY, 3 * DAY, 7 * DAY];
export const GRADUATED = INTERVALS.length; // box value meaning "learned"; leaves the review deck

export const itemKey = (spotId, cls) => spotId + "|" + cls;
export const splitKey = (k) => { const i = k.lastIndexOf("|"); return [k.slice(0, i), k.slice(i + 1)]; };

/**
 * Update one deck entry after an answer. Hands enter the deck only when missed;
 * each later correct answer moves them up a box, a miss sends them back to box 0.
 * Returns the new entry, or null when the hand is not (and should not be) in the deck.
 */
export function updateItem(item, correct, now) {
  if (!item) {
    if (correct) return null;
    return { box: 0, due: now + INTERVALS[0], lapses: 1, last: now };
  }
  if (correct) {
    const box = Math.min(GRADUATED, item.box + 1);
    return { ...item, box, due: box >= GRADUATED ? Infinity : now + INTERVALS[box], last: now };
  }
  return { ...item, box: 0, due: now + INTERVALS[0], lapses: item.lapses + 1, last: now };
}

export const isActive = (item) => item && item.box < GRADUATED;

/** Deck keys that are due now, oldest first. `exclude` skips the hand just shown. */
export function dueKeys(deck, now, exclude) {
  return Object.keys(deck)
    .filter((k) => k !== exclude && isActive(deck[k]) && deck[k].due <= now)
    .sort((a, b) => deck[a].due - deck[b].due);
}

export function activeKeys(deck) { return Object.keys(deck).filter((k) => isActive(deck[k])); }

export function nextDue(deck) {
  const ds = activeKeys(deck).map((k) => deck[k].due);
  return ds.length ? Math.min(...ds) : null;
}

/** Mean score of the last `n` answers per spot id. */
export function spotSkill(log, n = 30) {
  const by = {};
  for (let i = log.length - 1; i >= 0; i--) {
    const x = log[i];
    const a = (by[x.id] = by[x.id] || []);
    if (a.length < n) a.push(x.s);
  }
  const out = {};
  for (const id in by) out[id] = { avg: by[id].reduce((p, q) => p + q, 0) / by[id].length, n: by[id].length };
  return out;
}

/** Spots you score worse on (or have rarely seen) are drawn more often. */
export function spotWeight(skill) {
  if (!skill) return 2; // never practised
  const confidence = Math.min(1, skill.n / 10);
  const weakness = 1 - skill.avg;
  return 0.6 + weakness * 4 * confidence + (1 - confidence) * 1.2;
}

export function weightedPick(items, weights, rng) {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = rng() * total;
  for (let i = 0; i < items.length; i++) { x -= weights[i]; if (x < 0) return items[i]; }
  return items[items.length - 1];
}

/** Two concrete cards for a random deal. Card = { r: rankIndex, s: suitIndex }. */
export function randomCards(rng) {
  const a = Math.floor(rng() * 52);
  let b = Math.floor(rng() * 51); if (b >= a) b++;
  const c1 = { r: a % 13, s: Math.floor(a / 13) }, c2 = { r: b % 13, s: Math.floor(b / 13) };
  return c1.r <= c2.r ? [c1, c2] : [c2, c1];
}

export function classOf([hi, lo]) {
  if (hi.r === lo.r) return R[hi.r] + R[lo.r];
  return R[hi.r] + R[lo.r] + (hi.s === lo.s ? "s" : "o");
}

/** Concrete cards for a given hand class, with random suits. */
export function cardsFor(cls, rng) {
  const a = R.indexOf(cls[0]), b = R.indexOf(cls[1]);
  const s1 = Math.floor(rng() * 4);
  let s2;
  if (cls.length === 3 && cls[2] === "s") s2 = s1;
  else { s2 = Math.floor(rng() * 3); if (s2 >= s1) s2++; }
  return [{ r: a, s: s1 }, { r: b, s: s2 }];
}

/** Deal for a spot. With `hard`, usually keeps the most mixed of several deals (boundary hands). */
export const HARD_MIX = 0.2;

/** Hands of a range spot whose strategy is a real mix (no action above 80%). */
export function closeCalls(sp) {
  return Object.keys(sp.hands).filter((h) => mixedness(sp.hands[h]) >= HARD_MIX);
}

/** hard: true leans toward mixed hands; hard: "max" deals only close calls (when the spot has any). */
export function dealFor(sp, rng, hard) {
  if (sp.fixed) return { cards: sp.cards, cls: Object.keys(sp.hands)[0] };
  if (hard === "max") {
    const list = closeCalls(sp);
    if (list.length) {
      const w = list.map(combos), tot = w.reduce((a, b) => a + b, 0);
      let x = rng() * tot, i = 0;
      while (i < list.length - 1 && (x -= w[i]) > 0) i++;
      return { cls: list[i], cards: cardsFor(list[i], rng) };
    }
  }
  const tries = hard && rng() < 0.75 ? 6 : 1;
  let best = null, bestScore = -1;
  for (let i = 0; i < tries; i++) {
    const cards = randomCards(rng);
    const cls = classOf(cards);
    const sc = mixedness(sp.hands[cls]) + rng() * 0.05;
    if (sc > bestScore) { bestScore = sc; best = { cards, cls }; }
  }
  return best;
}

/**
 * Choose the next question.
 * opts: { spots, deck, log, rng, now, hard, adaptive, reviewShare, reviewOnly, exclude }
 * Returns { spot, cls, cards, review } or null when nothing is available.
 */
export function nextQuestion(opts) {
  const { spots, deck, log, rng, now, hard, adaptive, reviewShare = 0.25, reviewOnly, exclude } = opts;
  if (!spots.length) return null;
  const byId = Object.fromEntries(spots.map((s) => [s.id, s]));
  const due = dueKeys(deck, now, exclude).filter((k) => byId[splitKey(k)[0]]);

  if (due.length && (reviewOnly || rng() < reviewShare)) {
    const [id, cls] = splitKey(due[0]);
    const spot = byId[id];
    return { spot, cls, cards: spot.fixed ? spot.cards : cardsFor(cls, rng), review: true };
  }
  if (reviewOnly) return null;

  // Avoid asking the same fixed situation twice in a row when there is a choice.
  const lastId = exclude ? splitKey(exclude)[0] : null;
  const pool = spots.length > 1 ? spots.filter((s) => !(s.fixed && s.id === lastId)) : spots;
  let spot;
  if (adaptive && pool.length > 1) {
    const skill = spotSkill(log);
    spot = weightedPick(pool, pool.map((s) => spotWeight(skill[s.id])), rng);
  } else {
    spot = pool[Math.floor(rng() * pool.length)];
  }
  const d = dealFor(spot, rng, hard);
  return { spot, cls: d.cls, cards: d.cards, review: false };
}

/**
 * Combo-weighted accuracy of a painted range against the strategy.
 * Only hands that are played in the real strategy or painted by the user count, so a mostly
 * fold chart cannot be aced by painting nothing. Returns { acc, wrong: Set }.
 */
export function gradePaint(sp, paint, okFreq = 0.15) {
  let got = 0, total = 0;
  const wrong = new Set();
  for (const h in sp.hands) {
    const fr = sp.hands[h];
    const chosen = paint[h] || "f";
    if (chosen === "f" && 1 - fr.f < okFreq) continue; // folded by both: not part of the test
    const w = combos(h);
    total += w;
    if (fr[chosen] >= okFreq) got += w; else wrong.add(h);
  }
  return { acc: total ? got / total : 1, wrong };
}
