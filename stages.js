// Stage mode: a ladder of tables. Each stage is a run of hands against a fixed line-up of
// computer opponents. Clearing it (average decision score at or above the target) unlocks the
// next stage, where the opponents are stronger. Pure functions, no DOM.
//
// The clear condition is the decision score, not chips: over 15-30 hands the chip result is
// mostly luck, while the score measures what the player controls. Chips still earn a star.

export const STAGES = [
  { name: "ホームゲーム", lv: [1, 1, 1, 1, 1], hands: 15, target: 0.65,
    tip: "相手は何でもコールしがち。ブラフは控えめに、強い手では大きく打ってバリューを取ろう。" },
  { name: "ポーカーバー", lv: [1, 2, 1, 2, 1], hands: 15, target: 0.7,
    tip: "素直な中級者が混ざる。中級者の大きなベットは、ほとんど強い手。" },
  { name: "アミューズメント大会", lv: [2, 2, 2, 2, 2], hands: 20, target: 0.73,
    tip: "全員が素直な中級者。弱い手は降りてくれるので、ポジションのあるCベットが通りやすい。" },
  { name: "ローステークス", lv: [2, 3, 2, 3, 2], hands: 20, target: 0.76,
    tip: "上級者が混ざり始める。プリフロップはレンジ表どおりに、参加する手を広げすぎないこと。" },
  { name: "ミドルステークス", lv: [3, 3, 3, 3, 3], hands: 20, target: 0.78,
    tip: "全員がレンジ表どおりの上級者。勝率と必要勝率を比べて、丁寧に判断しよう。" },
  { name: "ハイステークス", lv: [3, 4, 3, 4, 3], hands: 25, target: 0.8,
    tip: "エキスパートはブラフとサイズを混ぜてくる。リバーの大きいベットにもブラフがある。" },
  { name: "ハイローラー", lv: [4, 4, 3, 4, 4], hands: 25, target: 0.82,
    tip: "エキスパートはあなたの降りすぎ・打ちすぎを読んで調整してくる。どちらにも偏らないこと。" },
  { name: "ファイナルテーブル", lv: [4, 4, 4, 4, 4], hands: 30, target: 0.84,
    tip: "最強の卓。全員エキスパート。最後まで基本に忠実な判断を続けよう。" },
];

/** ★3 needs the target plus this much. */
export const BONUS = 0.08;
export const LV_NAME = { 1: "初心者", 2: "中級", 3: "上級", 4: "エキスパート" };

export const newRun = () => ({ hands: 0, n: 0, sum: 0, ok: 0, net: 0 });
export const newProgress = () => ({ cur: 0, unlocked: 0, stars: {}, best: {}, run: newRun() });

/** Fill in anything missing from a stored copy (older or partial data). */
export function normalizeProgress(p) {
  const out = { ...newProgress(), ...(p || {}) };
  out.stars = { ...(out.stars || {}) };
  out.best = { ...(out.best || {}) };
  out.run = { ...newRun(), ...(out.run || {}) };
  const last = STAGES.length - 1;
  out.unlocked = Math.max(0, Math.min(last, out.unlocked | 0));
  out.cur = Math.max(0, Math.min(out.unlocked, out.cur | 0));
  return out;
}

/** Computer level for each seat; the hero's seat gets 0. */
export function seatLevels(stage, heroSeat, n = 6) {
  const out = new Array(n).fill(0);
  for (let k = 1; k < n; k++) out[(heroSeat + k) % n] = stage.lv[(k - 1) % stage.lv.length];
  return out;
}

/** "初心者 ×3 · 中級 ×2" */
export function lineup(stage) {
  const c = {};
  stage.lv.forEach((l) => { c[l] = (c[l] || 0) + 1; });
  return Object.keys(c).sort().map((l) => LV_NAME[l] + " ×" + c[l]).join(" · ");
}

/** Add one finished hand: its chip result and the hero's decisions in it ({ score, correct }). */
export function addHand(run, net, decisions) {
  const r = { ...run };
  r.hands++;
  r.net = Math.round((r.net + net) * 100) / 100;
  decisions.forEach((d) => { r.n++; r.sum += d.score; if (d.correct) r.ok++; });
  return r;
}

export const avgOf = (run) => (run.n ? run.sum / run.n : 0);

/**
 * Result of a run against its stage. Stars (only when cleared):
 * 1 for clearing, 1 for finishing with chips up, 1 for an average of target + BONUS or more.
 */
export function evaluate(run, stage) {
  const avg = avgOf(run);
  const done = run.hands >= stage.hands;
  const cleared = done && run.n > 0 && avg >= stage.target - 1e-9;
  const checks = [cleared, run.net > 0, avg >= stage.target + BONUS - 1e-9];
  return {
    done, cleared, avg, checks,
    stars: cleared ? checks.filter(Boolean).length : 0,
    net: run.net, hands: run.hands, n: run.n, okRate: run.n ? run.ok / run.n : 0,
  };
}

/** Record a finished run. Returns a new progress object; the run is reset. */
export function settle(prog, idx, res) {
  const out = normalizeProgress(prog);
  out.run = newRun();
  const wasUnlocked = out.unlocked;
  if (res.cleared) {
    out.stars[idx] = Math.max(out.stars[idx] || 0, res.stars);
    out.unlocked = Math.max(out.unlocked, Math.min(STAGES.length - 1, idx + 1));
  }
  const b = out.best[idx];
  if (!b || res.avg > b.avg) out.best[idx] = { avg: Math.round(res.avg * 1000) / 1000, net: res.net };
  out.last = { idx, newUnlock: out.unlocked > wasUnlocked ? out.unlocked : null, allClear: res.cleared && idx === STAGES.length - 1 };
  return out;
}

export const totalStars = (prog) => Object.values(prog.stars || {}).reduce((a, b) => a + b, 0);
export const maxStars = () => STAGES.length * 3;
