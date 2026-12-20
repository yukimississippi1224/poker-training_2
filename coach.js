// Feedback on the hero's decisions during play. Pure: call it BEFORE applying the action.
// Preflop uses the range data when a spot matches; postflop compares simulated equity
// (against the opponents' estimated ranges) with pot odds. Both are guides, not solver output.
import { grade } from "./scoring.js";
import { equityDetail, outsOf, describe, CAT } from "./cards.js";
import { STREET } from "./holdem.js";
import { preStrategy, rangeWeight, rangeText, decisionFacts } from "./reads.js";
import { rangeLogic } from "./insights.js";

const pc = (x) => Math.round(x * 100) + "%";
const bb = (x) => Math.round(x * 10) / 10 + "bb";
const band = (f) => (f >= 0.5 ? "主力" : f >= 0.15 ? "混ぜる" : f >= 0.03 ? "まれ" : "なし");

/** Words for an action the hero took. */
export function actionLabel(h, a) {
  if (a.type === "fold") return "フォールド";
  if (a.type === "check") return "チェック";
  if (a.type === "call") return "コール";
  if (a.type === "allin") return "オールイン";
  return (h.currentBet === 0 ? "ベット " : "レイズ ") + bb(a.to);
}

function preNames(sit) {
  const r = { rfi: "オープン", vs_open: "3bet", vs_3bet: "4bet", cold_3bet: "4bet", vs_4bet: "5bet", limped: "レイズ", bb_option: "レイズ" }[sit.type];
  return { f: "フォールド", c: sit.type === "rfi" ? "リンプ" : sit.type === "bb_option" ? "チェック" : "コール", r, a: "オールイン" };
}

const SIT = {
  rfi: (s) => "全員フォールドで回ってきた " + s.pos,
  vs_open: (s) => s.opener + " のオープンに対する " + s.pos + (s.callers ? "（コール " + s.callers + " 人あり）" : ""),
  vs_3bet: (s) => s.pos + " のオープンに " + s.threeBettor + " が3bet",
  cold_3bet: () => "オープンと3betが入った後",
  vs_4bet: () => "4bet以上が入った局面",
  limped: (s) => "リンプ " + s.limpers + " 人の後",
  bb_option: () => "リンプされた BB",
};

function preflop(h, i, a, ctx) {
  const st = preStrategy(ctx.spots, h, i);
  const fr = { ...st.fr };
  const nm = preNames(st.sit);
  let key = a.type === "fold" ? "f" : a.type === "check" || a.type === "call" ? "c" : a.type === "allin" ? "a" : "r";
  // Shoving over a 3bet or more plays like a raise; as an open it does not.
  if (key === "a" && fr.a < 0.03 && st.sit.n >= 2) key = "r";
  const g = grade(fr, key);
  const order = ["r", "a", "c", "f"].filter((k) => fr[k] >= 0.03).sort((x, y) => fr[y] - fr[x]);
  const lines = [];
  lines.push("局面: " + SIT[st.sit.type](st.sit) + "。手札は <b>" + st.cls + "</b>。");
  lines.push(st.cls + " の戦略: " + order.map((k) => nm[k] + " " + band(fr[k])).join(" / ") + "。");
  if (st.src === "range") lines.push("判定: レンジ表「" + st.spot.label + "」" + (st.exact ? "" : "（近い局面のデータで代用）") + "。");
  else lines.push("判定: ハンドの強さ（上位 " + Math.max(1, Math.round(st.p * 100)) + "% 前後）による目安。レンジ表にない局面です。");
  // One-line answer shown first (the details stay behind "解説を見る").
  let goal, short;
  if (st.src === "range") ({ goal, logic: short } = rangeLogic(st.spot, st.cls, fr));
  else {
    const top = "上位 約" + Math.max(1, Math.round(st.p * 100)) + "% の手。";
    goal = { f: "フォールド", c: "安く続行", r: "バリュー", a: "オールイン" }[g.best];
    short = st.cls + " は" + top + (g.best === "f" ? "この局面で参加するには弱いため。" : g.best === "c" ? "降りるには強いが、大きくするほどではないため。" : "この局面では強いので、大きくして価値を取るため。");
  }
  return { ...g, street: 0, src: st.src, spotId: st.src === "range" && st.exact ? st.spot.id : null, rangeId: st.src === "range" ? st.spot.id : null, cls: st.cls, chosen: nm[key] || nm.r, bestName: nm[g.best], fr, lines, goal, short };
}

function postflop(h, i, a, ctx) {
  const p = h.players[i];
  const f = decisionFacts(h, i);
  const facing = f.L.toCall > 0;
  const n = f.opps.length;
  const D = equityDetail(p.cards, h.board, f.opps.map((q) => rangeWeight(h, q.seat)), ctx.iters || 600, ctx.rng);
  const E = D.eq;
  const river = h.street === 3;
  const valueTh = n === 1 ? 0.6 : n === 2 ? 0.5 : 0.42, medTh = n === 1 ? 0.38 : 0.28;
  const raiseTh = (n === 1 ? 0.72 : 0.62);
  let fr, why, goal;
  if (facing) {
    if (E >= raiseTh) { fr = { b: 0.55, c: 0.45, f: 0 }; why = "勝率が十分に高いので、レイズで価値を取りに行けます（コールでも可）。"; goal = "バリュー"; }
    else if (E >= f.need + 0.05) { fr = { c: 0.85, b: 0.1, f: 0.05 }; why = "勝率が必要勝率を上回っているのでコールが基本です。"; goal = "コールで続行"; }
    else if (E >= f.need - 0.03) { fr = { c: 0.5, f: 0.45, b: f.draw && !river ? 0.15 : 0.05 }; why = "勝率と必要勝率がほぼ同じで、コールもフォールドもありの際どい場面です。"; goal = "際どい"; }
    else if (f.draw && !river && E >= f.need - 0.1) { fr = { c: 0.45, f: 0.4, b: 0.15 }; why = "今の勝率は少し足りませんが、ドローが完成したときに追加で稼げる（インプライドオッズ）ので続行もありです。"; goal = "ドローで続行"; }
    else { fr = { f: 0.9, c: 0.02, b: f.draw && !river ? 0.1 : 0.02 }; why = "必要な勝率に届いていないので、フォールドが基本です。"; goal = "フォールド"; }
  } else {
    if (E >= valueTh) { fr = { b: E > 0.9 && !river ? 0.65 : 0.8, c: E > 0.9 && !river ? 0.35 : 0.2 }; why = "相手より強いことが多いので、ベットして弱い手からお金を取りましょう（バリューベット）。"; goal = "バリュー"; }
    else if (E >= medTh) { fr = { c: 0.65, b: 0.35 }; why = "中くらいの強さ。チェックでポットを小さく保つのが基本で、薄いベットも混ぜられます。"; goal = "ポットコントロール"; }
    else if (f.draw && !river) { fr = { c: 0.55, b: 0.45 }; why = "まだ弱いがドローがあるので、セミブラフのベットもチェックもありです。"; goal = "セミブラフ"; }
    else if (river) { fr = { c: 0.85, b: 0.15 }; why = "リバーで勝ち目が薄い手。基本はチェックで、ときどきブラフを混ぜる程度です。"; goal = "チェック"; }
    else { fr = { c: 0.75, b: 0.25 }; why = "勝ち目が薄く、続けて打つ理由も少ないのでチェックが基本です。"; goal = "チェック"; }
  }
  // All-in is a raise when stacks are short or the hand is very strong; otherwise an oversized bet.
  fr.a = f.spr <= 1.5 || (E >= valueTh + 0.15 && f.spr <= 3) ? fr.b : Math.min(0.02, fr.b);
  if (!facing) delete fr.f;
  const key = a.type === "fold" ? "f" : a.type === "check" || a.type === "call" ? "c" : a.type === "allin" ? "a" : "b";
  const g = grade(fr, key);
  const nm = { f: "フォールド", c: facing ? "コール" : "チェック", b: facing ? "レイズ" : "ベット", a: "オールイン" };
  const lines = [];
  lines.push(STREET[h.street] + ": あなたの手は <b>" + describe(p.cards, h.board) + "</b>。");
  lines.push("推定勝率 <b>約 " + pc(E) + "</b>（残り " + n + " 人の、ここまでのアクションから想定したレンジに対して）。");
  if (facing) lines.push("コールに必要な勝率 <b>" + pc(f.need) + "</b>（ポット " + bb(f.pot) + " に " + bb(f.L.toCall) + " 払う）。");
  lines.push(why);
  if (key === "a" && fr.a < 0.03) lines.push("オールインはスタックに対して大きすぎます。弱い手は降りて、強い手だけが残る打ち方になります。");
  const basis = equityBasis(h, i, f, D, river, n);
  const short = "推定勝率 約" + pc(E) + (facing ? "・必要勝率 " + pc(f.need) : "") + "。" + why;
  return { ...g, street: h.street, src: "equity", eq: E, need: f.need, chosen: nm[key], bestName: nm[g.best], fr, lines, basis, goal, short };
}

/** How the estimated equity was reached, line by line (HTML). */
function equityBasis(h, i, f, D, river, n) {
  const p = h.players[i], out = [];
  out.push("<b>想定した相手の手</b>");
  f.opps.forEach((q) => out.push(rangeText(h, q.seat)));
  out.push("<b>計算のしかた</b>");
  out.push("この想定に合う相手の手と、" + (river ? "（リバーなので残りのカードはなし）" : "まだ出ていない" + (5 - h.board.length) + "枚のボード") + "をランダムに " + D.iters +
    " 回配り、ショーダウンで勝った割合を数えました（引き分けは人数で割る）。回数が有限なので ±2〜3% ほどぶれます。");
  out.push("<b>内訳</b>");
  out.push("勝ち " + pc(D.win) + " / 引き分け " + pc(D.tie) + " / 負け " + pc(D.lose) + "（" + (n > 1 ? n + " 人全員に勝つ必要があるので、相手が多いほど下がります" : "相手は 1 人") + "）。");
  if (D.ahead !== null && !river) out.push("今のボードの時点でリードしている割合は約 " + pc(D.ahead) + "。差の " + (D.eq >= D.ahead ? "+" : "−") + pc(Math.abs(D.eq - D.ahead)) + " は、この先のカードで逆転する・される分です。");
  const lose = Object.entries(D.beatBy).sort((a, b) => b[1] - a[1]).filter(([, c]) => c / D.iters >= 0.02).slice(0, 4);
  if (lose.length) out.push("負けるときの相手の役: " + lose.map(([k, c]) => CAT[k] + " " + pc(c / D.iters)).join("、") + "。");
  const outs = outsOf(p.cards, h.board);
  if (outs) {
    const left = 52 - 2 - h.board.length;
    const hit = h.board.length === 3 ? 1 - ((left - outs.length) / left) * ((left - 1 - outs.length) / (left - 1)) : outs.length / left;
    out.push("アウツ（ストレート以上になるカード）: " + outs.length + " 枚。" + (h.board.length === 3 ? "リバーまでに" : "リバーで") + "完成する確率は約 " + pc(hit) +
      "（目安: アウツ × " + (h.board.length === 3 ? "4" : "2") + " ≒ " + outs.length * (h.board.length === 3 ? 4 : 2) + "%）。ただし完成しても相手がもっと強い役のことがあります。");
  }
  if (f.L.toCall > 0) out.push("<b>必要勝率</b>: コール額 " + bb(f.L.toCall) + " ÷（ポット " + bb(f.pot) + " ＋ コール額 " + bb(f.L.toCall) + "）＝ " + pc(f.need) + "。推定勝率がこれを上回ればコールで得をします。");
  return out;
}

/**
 * Judge the action `a` the hero is about to take in hand h (hero = player to act).
 * ctx: { spots, rng, iters }. Returns { v, score, chosen, bestName, lines, ... }.
 */
export function coach(h, a, ctx) {
  const i = h.toAct;
  return h.street === 0 ? preflop(h, i, a, ctx) : postflop(h, i, a, ctx);
}
