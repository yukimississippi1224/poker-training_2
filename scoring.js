// Grading an answer against a mixed strategy. Pure functions.
// Strategies are { optionKey: frequency }: f/c/r/a for range spots, "0".."3" for situations.
export const OK_FREQ = 0.15; // an action taken at least this often counts as correct
export const RARE_FREQ = 0.03;

export function bestOf(fr) { const ks = Object.keys(fr); return ks.reduce((x, y) => (fr[y] > fr[x] ? y : x), ks[0]); }

export function verdictOf(p) {
  return p >= 0.5 ? "good" : p >= OK_FREQ ? "ok" : p >= RARE_FREQ ? "rare" : "bad";
}

/** 0..1, chosen frequency relative to the most frequent action. */
export function scoreOf(fr, a) { const b = fr[bestOf(fr)] || 1; return Math.min(1, fr[a] / b); }

export const isCorrect = (p) => p >= OK_FREQ;

/** How "mixed" a hand is: 0 = pure strategy, approaching 1 = evenly split. */
export const mixedness = (fr) => 1 - Math.max(...Object.values(fr));

export function grade(fr, a) {
  const p = fr[a];
  return { a, p, best: bestOf(fr), v: verdictOf(p), score: scoreOf(fr, a), correct: isCorrect(p) };
}
