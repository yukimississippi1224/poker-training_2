// Quiz screens: practice, review and retry share one layout.
import { CATS, KINDS, actionNames, fmtBB, usedActions, optionsOf } from "./spot.js";
import { neighbors, conceptNotes, suitednessNote, rangeLogic } from "./insights.js";
import { THEMES, THEME_PREFIX, themeOf, inTheme } from "./themes.js";
import { activeKeys, dueKeys, nextDue } from "./learning.js";
import { esc, pc, pc1, COL, mixBar, relTime } from "./dom.js";
import { tableHTML } from "./table.js";
import { band as bandOf, oneLine, toolButton, moreButton, rangePanel } from "./answer.js";

const VERDICT = { good: ["◎", "最適"], ok: ["○", "許容（ミックス）"], rare: ["△", "頻度が低い"], bad: ["×", "ミス"] };

function promptOf(sp) {
  if (sp.kind === "rfi") return "全員フォールドで回ってきました。";
  if (sp.kind === "vs_open") {
    const posted = sp.hero === "BB" ? 1 : sp.hero === "SB" ? 0.5 : 0;
    return esc(sp.opener) + " が <em>" + fmtBB(sp.open) + "</em> でオープン。コール額は <em>" + fmtBB(sp.open - posted) + "</em>。";
  }
  return "あなたの <em>" + fmtBB(sp.open) + "</em> オープンに " + esc(sp.villain) + " が <em>" + fmtBB(sp.three) + "</em> へ3bet。コール額は <em>" + fmtBB(sp.three - sp.open) + "</em>。";
}

function lineHTML(sp) {
  if (!sp.fixed) return '<p class="line">' + promptOf(sp) + "</p>";
  return '<ol class="actlog">' + sp.line.map((l, i) => '<li' + (i === sp.line.length - 1 ? ' class="now"' : "") + ">" + esc(l) + "</li>").join("") + "</ol>";
}

/** Strategy bar with one colour per option; same-tone options are told apart by opacity. */
function optBar(opts, fr) {
  const seen = {};
  return '<div class="bar">' + opts.map((o) => {
    const n = (seen[o.t] = (seen[o.t] || 0) + 1);
    return fr[o.k] > 0.001 ? '<i style="width:' + fr[o.k] * 100 + "%;background:" + COL[o.t] + ";opacity:" + (n > 1 ? 0.6 : 1) + '"></i>' : "";
  }).join("") + "</div>";
}
// Hand-authored data is only accurate to a band, so show the band instead of a falsely precise %.
// Imported (solver) data keeps exact percentages.
let exact = false;
const fq = (f) => (exact ? pc(f) : bandOf(f));

const nameOf = (opts, k) => { const o = opts.find((x) => x.k === k); return o.name + (o.sub && opts.filter((x) => x.name === o.name).length > 1 ? " " + o.sub : ""); };

function controls(state, ctx) {
  const st = state.settings;
  let h = '<div class="chips" role="group" aria-label="出題範囲">';
  CATS.forEach(([k, l]) => { h += '<button class="chip" data-cmd="filter" data-v="' + k + '" aria-pressed="' + (st.filter === k && !st.focus) + '">' + l + "</button>"; });
  h += "</div>";
  h += '<div class="ctl-row"><label class="sel"><span>局面</span><select id="focus" aria-label="局面を絞る"><option value="">ランダム（上の範囲から）</option>';
  KINDS.forEach(([k, l]) => {
    const list = ctx.spots.filter((s) => s.kind === k);
    if (!list.length) return;
    h += '<optgroup label="' + l + '">' + list.map((s) => '<option value="' + esc(s.id) + '"' + (st.focus === s.id ? " selected" : "") + ">" + esc(s.label) + "</option>").join("") + "</optgroup>";
  });
  h += "</select></label></div>";
  h += '<div class="themes" role="group" aria-label="特化モード">' + THEMES.map((th) => {
    const on = st.filter === THEME_PREFIX + th.id && !st.focus;
    const n = ctx.spots.filter((s) => inTheme(s, th.id)).length;
    return '<button class="theme" data-cmd="filter" data-v="' + (on ? "all" : THEME_PREFIX + th.id) + '" aria-pressed="' + on + '"><span class="th-tag">特化</span><b>' + esc(th.name) +
      '</b><span class="th-sub">' + esc(th.short) + " · " + n + "問</span></button>";
  }).join("") + "</div>";
  if (st.filter === "hard" && !st.focus) h += '<p class="fine hard-note">難問：正解が割れて迷いやすいハンドと、間違えやすいシチュエーションだけを出します。</p>';
  h += '<div class="chips small">' +
    '<button class="chip" data-cmd="toggle" data-v="hard" aria-pressed="' + st.hard + '">迷う手を優先</button>' +
    '<button class="chip" data-cmd="toggle" data-v="adaptive" aria-pressed="' + st.adaptive + '">苦手を多めに</button>' +
    '<span class="chip-sep"></span>' +
    [10, 20, 0].map((n) => '<button class="chip" data-cmd="sesslen" data-v="' + n + '" aria-pressed="' + (st.sessionLen === n) + '">' + (n ? n + "問" : "∞") + "</button>").join("") +
    "</div>";
  return h;
}

function reviewHeader(state) {
  const due = dueKeys(state.deck, state.reviewAhead ? Infinity : state.now).length;
  const active = activeKeys(state.deck).length;
  return '<div class="rv-head"><div><b>' + due + '</b><span>今解く</span></div><div><b>' + active +
    '</b><span>復習中の問題</span></div><p class="fine">間違えた問題が入ります。1分後 → 10分後 → 1日後 → 3日後 → 7日後と間隔をあけて出題し、5回続けて正解で卒業。間違えると最初に戻ります。</p></div>';
}

function emptyReview(state) {
  const nd = nextDue(state.deck);
  let h = reviewHeader(state) + '<div class="felt empty">';
  if (nd === null) h += "<p>復習する問題はありません。練習で間違えた問題がここに溜まります。</p>";
  else {
    h += "<p>今すぐ解く復習はありません。次は <b>" + relTime(nd - state.now) + "</b>。</p>";
    h += '<button class="ghost" data-cmd="review-ahead">期限前のものも今解く</button>';
  }
  return h + "</div>";
}

/** One line per option: how often, and why (or why not). Best first. */
function optReasons(opts, fr, ans, reasons) {
  const seen = {};
  const tone = Object.fromEntries(opts.map((o) => { const n = (seen[o.t] = (seen[o.t] || 0) + 1); return [o.k, n > 1 ? 0.6 : 1]; }));
  const list = opts.slice().sort((x, y) => fr[y.k] - fr[x.k]);
  return '<ul class="why-opts">' + list.map((o) => {
    const c = ["wo", "b-" + { 主力: "main", 混ぜる: "mix", まれ: "rare", なし: "none" }[bandOf(fr[o.k])]];
    if (o.k === ans.best) c.push("is-best");
    if (o.k === ans.a) c.push("is-you");
    return '<li class="' + c.join(" ") + '"><div class="wo-top"><s style="background:' + COL[o.t] + ";opacity:" + tone[o.k] + '"></s><b>' + esc(nameOf(opts, o.k)) + '</b><span class="wo-band">' + fq(fr[o.k]) + "</span>" +
      (o.k === ans.a ? '<span class="wo-you">あなた</span>' : "") + "</div>" + (reasons[o.k] ? "<p>" + esc(reasons[o.k]) + "</p>" : "") + "</li>";
  }).join("") + "</ul>";
}

/** The long explanation, shown only when asked for. */
function explainPanel(sp, cls, fr, opts, ans, logic) {
  let h = '<div class="explain"><h3 class="ex-h">各選択肢の理由</h3>' + optReasons(opts, fr, ans, logic.reasons);
  if (sp.fixed) {
    h += '<h3 class="ex-h">詳しい解説</h3><p class="note">' + esc(sp.why) + "</p>";
    if (sp.points && sp.points.length) h += '<ul class="notes">' + sp.points.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ul>";
    h += '<p class="fine">頻度は手作業の目安で、ソルバーの計算結果ではありません。「主力（半分以上）・混ぜる（15〜50%）・まれ（15%未満）・なし」で表示し、主力か混ぜるを選べば正解です。</p>';
    return h + "</div>";
  }
  const notes = conceptNotes(sp, cls, fr);
  const sn = suitednessNote(sp, cls);
  if (sn) notes.push(sn);
  if (notes.length) h += '<h3 class="ex-h">考え方</h3><ul class="notes">' + notes.map((n) => "<li>" + n + "</li>").join("") + "</ul>";
  const nm = actionNames(sp), used = usedActions(sp);
  h += '<h3 class="ex-h">近いハンドとの比較</h3><div class="nb">';
  [cls, ...neighbors(cls)].forEach((c, i) => {
    const f = sp.hands[c];
    const b = used.reduce((x, y) => (f[y] > f[x] ? y : x), "f");
    h += '<div class="nb-row' + (i === 0 ? " me" : "") + '"><span class="nb-h">' + c + "</span>" + mixBar(f, "bar sm") + '<span class="nb-b">' + nm[b] + " " + fq(f[b]) + "</span></div>";
  });
  return h + "</div></div>";
}

/**
 * Answer, GTO-trainer style: the verdict and the one-line reason at once.
 * The range chart and the long explanation open only when asked for.
 */
function feedback(state) {
  const { q, ans } = state;
  const sp = q.spot, fr = sp.hands[q.cls], opts = optionsOf(sp);
  const V = VERDICT[ans.v];
  exact = !!sp.imported;
  const logic = sp.fixed
    ? { goal: sp.goal || "", logic: sp.logic || String(sp.why || "").split("。")[0] + "。", reasons: Object.fromEntries(opts.map((o) => [o.k, o.why])) }
    : rangeLogic(sp, q.cls, fr);
  const rangeOn = !sp.fixed && !!state.settings.fbRange;
  let h = '<div class="fb gto" id="fb"><div class="ans-head"><div class="verdict v-' + ans.v + '"><span class="mark">' + V[0] + '</span><span class="word">' + V[1] + "</span></div>";
  if (ans.v !== "good") h += '<span class="ans-best">' + (ans.v === "ok" ? "最頻は" : "正解は") + " <b>" + esc(nameOf(opts, ans.best)) + "</b></span>";
  if (!sp.fixed) h += toolButton("fb-range", rangeOn, '<span aria-hidden="true">▦</span> レンジ');
  h += "</div>";
  h += optBar(opts, fr);
  h += oneLine(logic.goal, logic.logic);
  if (ans.deckMsg) h += '<p class="deckline">↻ ' + esc(ans.deckMsg) + "</p>";
  if (rangeOn) h += rangePanel(sp, q.cls, state.sel, { exact });
  h += moreButton("fb-why", state.why);
  if (state.why) h += explainPanel(sp, q.cls, fr, opts, ans, logic);
  const last = state.sess.len && state.sess.n >= state.sess.len;
  h += '<button class="next" data-cmd="next">' + (last ? "結果を見る →" : "次の問題 →") + "</button></div>";
  return h;
}

export function spotSummary(sp) {
  if (sp.fixed) return "";
  const nm = actionNames(sp), p = sp.pct;
  if (sp.kind === "rfi") return nm.r + " " + pc1(p.r + p.a);
  return nm.r + " " + pc1(p.r + p.a) + " / コール " + pc1(p.c);
}

function sessionBar(state) {
  const s = state.sess;
  let h = "";
  if (s.len) h += '<div class="prog" aria-label="進捗"><i style="width:' + Math.min(100, (s.n / s.len) * 100) + '%"></i><span>' + s.n + " / " + s.len + "</span></div>";
  h += '<div class="session"><div class="stat"><b>' + s.n + '</b><span>回答</span></div><div class="stat"><b>' + (s.n ? Math.round((s.sum / s.n) * 100) + "%" : "–") +
    '</b><span>スコア</span></div><div class="stat"><b>' + (s.n ? Math.round((s.ok / s.n) * 100) + "%" : "–") + '</b><span>正解率</span></div><div class="stat"><b>' + s.streak + "</b><span>連続</span></div></div>";
  return h;
}

export function summaryView(state) {
  const s = state.sess;
  const score = s.n ? Math.round((s.sum / s.n) * 100) : 0;
  let h = '<div class="felt summary"><p class="spot-name"><span>' + (s.mode === "retry" ? "ミスの再挑戦" : "セッション") + ' 終了</span></p>';
  h += '<div class="big">' + score + "<small>%</small></div><p class=\"cls\">スコア · 正解 " + s.ok + " / " + s.n + "</p></div>";
  h += '<div class="sec"><h2>間違えた問題（' + s.misses.length + "）</h2>";
  if (!s.misses.length) h += '<p class="fine">全問正解です。</p>';
  s.misses.forEach((m) => {
    h += '<div class="row"><span>' + esc(m.hand) + " · " + esc(m.label) + '</span><span class="r">' + esc(m.chosen) + " → " + esc(m.best) + "</span></div>";
  });
  h += '</div><p class="fine">間違えた問題は復習タブにも入っています。</p><div class="btns col">';
  if (s.misses.length) h += '<button class="next" data-cmd="retry">ミスだけもう一度（' + s.misses.length + "問）</button>";
  h += '<button class="ghost wide" data-cmd="new-session">新しいセッション</button></div>';
  return h;
}

export function quizView(state, ctx) {
  const isReview = state.tab === "review";
  let h = "";
  if (state.sess.ended) return (isReview ? reviewHeader(state) : "") + summaryView(state);
  if (isReview) {
    if (!state.q) return emptyReview(state);
    h += reviewHeader(state);
  } else if (state.sess.mode === "retry") {
    h += '<div class="banner">ミスの再挑戦 · 残り ' + (state.sess.queue.length + (state.ans ? 0 : 1)) + ' 問 <button class="link" data-cmd="new-session">やめる</button></div>';
  } else {
    h += controls(state, ctx);
  }
  if (!state.q) return h + '<div class="felt empty"><p>出題できる局面がありません。</p></div>';

  const { q, ans } = state;
  const sp = q.spot, fr = sp.hands[q.cls], opts = optionsOf(sp);
  exact = !!sp.imported;
  const th = !isReview && state.sess.mode !== "retry" && !state.settings.focus ? themeOf(state.settings.filter) : null;
  if (th) h += '<details class="theme-intro"' + (state.sess.n === 0 && !ans ? " open" : "") + "><summary><b>" + esc(th.name) + "</b> の考え方</summary><ul>" +
    th.principles.map((p) => "<li>" + esc(p) + "</li>").join("") + "</ul></details>";
  h += '<div class="spot-head"><span class="kind">' + esc(KINDS.find((k) => k[0] === sp.kind)?.[1] || "") + "</span><span>" + esc(sp.label) + "</span>" +
    (sp.fixed && sp.level === 3 ? '<span class="lv">難問</span>' : "") +
    (q.review ? '<span class="tag">復習</span>' : "") + "</div>";
  h += tableHTML(sp, q.cards, sp.fixed ? sp.made : q.cls);
  h += lineHTML(sp);
  h += '<div class="acts n' + opts.length + '">';
  opts.forEach((o, i) => {
    const c = ["act", "a-" + o.t];
    if (ans) { c.push("done"); if (ans.best === o.k) c.push("best"); if (ans.a === o.k) c.push("chosen"); }
    h += '<button class="' + c.join(" ") + '" data-cmd="answer" data-v="' + o.k + '"' + (ans ? ' aria-disabled="true"' : "") + '><span class="nm">' + esc(o.name) +
      '</span><span class="sub">' + (o.sub ? esc(o.sub) : "&nbsp;") + '</span><span class="key">' + (i + 1) + "</span>" + (ans ? '<span class="pc">' + fq(fr[o.k]) + "</span>" : "") + "</button>";
  });
  h += "</div>";
  if (ans) h += feedback(state);
  h += sessionBar(state);
  return h;
}
