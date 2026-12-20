// Play screen: full hands against computer opponents, with feedback on each decision.
import { STREET, legal, potTotal } from "./holdem.js";
import { describe, CAT, catOf } from "./cards.js";
import { raiseSizes } from "./reads.js";
import { LEVELS } from "./bot.js";
import { STAGES, BONUS, LV_NAME, lineup, avgOf, totalStars, maxStars } from "./stages.js";
import { esc, cardHTML } from "./dom.js";
import { SEAT, BET, DEALER, chips } from "./table.js";
import { oneLine, toolButton, moreButton, rangePanel } from "./answer.js";

const VERDICT = { good: ["◎", "最適"], ok: ["○", "許容"], rare: ["△", "頻度が低い"], bad: ["×", "ミス"] };
const fmt = (x) => String(Math.round(x * 10) / 10);
const at = ([x, y]) => "left:" + x + "%;top:" + y + "%";
const signed = (x) => (x > 0 ? "+" : x < 0 ? "−" : "±") + fmt(Math.abs(x));

const TAG = { fold: "FOLD", check: "CHECK", call: "CALL", bet: "BET", raise: "RAISE", allin: "ALL-IN" };
const WORD = { fold: "フォールド", check: "チェック", call: "コール", bet: "ベット", raise: "レイズ", allin: "オールイン" };
const tagClass = (t) => (t === "bet" || t === "raise" || t === "allin" ? "t-raise" : t === "call" || t === "check" ? "t-call" : "");

function lastActs(h) {
  const m = {};
  h.log.forEach((e) => { if (e.street === h.street || e.type === "fold") m[e.seat] = e; });
  return m;
}

function tableHTML(P) {
  const h = P.hand, hero = P.heroSeat, n = h.players.length;
  const acts = lastActs(h);
  const show = (p) => h.done && (P.reveal || (!p.folded && h.result.showdown));
  let s = '<div class="ptable play" role="img" aria-label="テーブル">';
  s += '<div class="rail"><div class="cloth"><span class="cloth-mark">6-MAX · 100BB</span></div></div>';
  s += '<div class="pot" style="' + at([50, h.board.length ? 29 : 37]) + '">' + (h.pot > 0 ? chips(h.pot) : "") + "<span>ポット <b>" + fmt(potTotal(h)) + "</b>bb</span></div>";
  s += '<div class="board" style="' + at([50, 42]) + '">';
  for (let i = 0; i < 5; i++) s += h.board[i] ? '<div class="bcard">' + cardHTML(h.board[i]) + "</div>" : '<div class="bslot"></div>';
  s += "</div>";
  h.players.forEach((p) => {
    const slot = (p.seat - hero + n) % n;
    const e = acts[p.seat];
    if (slot !== 0) {
      const st = p.folded ? "fold" : "in";
      s += '<div class="seat2 ' + st + (h.toAct === p.seat ? " turn" : "") + '" style="' + at(SEAT[slot]) + '">';
      if (show(p)) s += '<div class="faceup">' + p.cards.map(cardHTML).join("") + "</div>";
      else if (!p.folded) s += '<div class="backs"><i></i><i></i></div>';
      if (e && !(p.folded && e.type !== "fold")) s += '<span class="atag ' + tagClass(e.type) + '">' + TAG[e.type] + "</span>";
      s += '<div class="plate"><b>' + p.pos + "</b><span>" + (p.allin ? "ALL-IN" : fmt(p.stack)) + "</span></div>";
      const lv = P.seatLv && P.seatLv[p.seat];
      if (lv) s += '<span class="lvb l' + lv + '" title="' + LV_NAME[lv] + '">Lv' + lv + "</span>";
      s += "</div>";
    }
    if (p.bet > 0) s += '<div class="bet" style="' + at(BET[slot]) + '">' + chips(p.bet) + "<span>" + fmt(p.bet) + "</span></div>";
    if (p.pos === "BTN") s += '<div class="dealer" style="' + at(DEALER[slot]) + '">D</div>';
  });
  const me = h.players[hero];
  s += '<div class="hero-cards' + (me.folded ? " folded" : "") + '">' + me.cards.map(cardHTML).join("") + "</div>";
  const note = h.board.length && !me.folded ? describe(me.cards, h.board) : "";
  s += '<div class="hero-plate' + (h.toAct === hero ? " turn" : "") + '"><b>' + me.pos + "</b><span>" + (me.allin ? "ALL-IN" : fmt(me.stack) + "bb") + "</span>" + (note ? "<em>" + esc(note) + "</em>" : "") + "</div>";
  return s + "</div>";
}

function logHTML(h, hero) {
  const rows = [];
  for (let st = 0; st <= h.street; st++) {
    const es = h.log.filter((e) => e.street === st);
    if (!es.length) continue;
    rows.push("<li><span class=\"st\">" + STREET[st] + "</span> " + es.map((e) => {
      const who = e.seat === hero ? "<b>あなた</b>" : h.players[e.seat].pos;
      return who + " " + WORD[e.type] + (e.type === "bet" || e.type === "raise" || e.type === "allin" ? " " + fmt(e.to) : e.type === "call" ? " " + fmt(e.add) : "");
    }).join("、") + "</li>");
  }
  return rows.length ? '<ol class="actlog playlog">' + rows.join("") + "</ol>" : "";
}

function buttons(P) {
  const h = P.hand, L = legal(h);
  const b = (cls, v, nm, sub) => '<button class="act ' + cls + '" data-cmd="pact" data-v="' + v + '"><span class="nm">' + nm + '</span><span class="sub">' + (sub || "&nbsp;") + "</span></button>";
  let s = '<div class="acts n2">';
  if (!L.canCheck) s += b("a-f", "fold", "フォールド");
  const limp = h.street === 0 && h.currentBet === 1 && h.players[h.toAct].pos !== "BB";
  s += L.canCheck ? b("a-c", "check", "チェック") : b("a-c", "call", limp ? "リンプ" : "コール", fmt(L.toCall) + "bb");
  if (L.canCheck) s += '<span class="act-gap"></span>';
  s += "</div>";
  if (L.canRaise) {
    const sizes = raiseSizes(h);
    s += '<div class="acts n' + (sizes.length + 1) + '">';
    sizes.forEach((o) => { s += b("a-r", "raise:" + o.to, esc(o.label), fmt(o.to) + "bb"); });
    s += b("a-a", "allin", "オールイン", fmt(L.maxTo) + "bb");
    s += "</div>";
  }
  return s;
}

/** Where the estimated equity came from (postflop decisions only). */
function basisHTML(d) {
  if (!d.basis || !d.basis.length) return "";
  return '<details class="basis"><summary>推定勝率の根拠</summary>' + d.basis.map((l) => (l.startsWith("<b>") && l.endsWith("</b>") ? "<h4>" + l.slice(3, -4) + "</h4>" : "<p>" + l + "</p>")).join("") + "</details>";
}

/** Range chart for a preflop decision that matched a range spot. */
function decRange(d, ctx, sel) {
  const sp = d.rangeId && ctx.byId[d.rangeId];
  return sp ? rangePanel(sp, d.cls, sel, { exact: sp.imported }) : "";
}

/** The answer right after a decision: verdict and one line; range and details on request. */
function fbCard(P, d, ctx, rangeOn) {
  const V = VERDICT[d.v];
  let s = '<div class="fb pfb gto" id="fb"><div class="ans-head"><div class="verdict v-' + d.v + '"><span class="mark">' + V[0] + '</span><span class="word">' + V[1] + "</span></div>";
  s += '<span class="ans-best">' + (d.v === "good" ? esc(d.chosen) : (d.v === "ok" ? "最頻は" : "正解は") + " <b>" + esc(d.bestName) + "</b>") + "</span>";
  if (d.rangeId) s += toolButton("fb-range", rangeOn, '<span aria-hidden="true">▦</span> レンジ');
  else s += '<span class="st-pill">' + esc(STREET[d.street]) + "</span>";
  s += "</div>";
  s += oneLine(d.goal, d.short);
  if (d.deckMsg) s += '<p class="deckline">↻ ' + esc(d.deckMsg) + "</p>";
  if (rangeOn && d.rangeId) s += decRange(d, ctx, P.sel);
  s += moreButton("fb-why", P.why);
  if (P.why) s += '<div class="explain"><ul class="notes">' + d.lines.map((l) => "<li>" + l + "</li>").join("") + "</ul>" + basisHTML(d) + "</div>";
  return s + "</div>";
}

function decisionsHTML(P, ctx) {
  if (!P.decisions.length) return '<p class="fine">このハンドではあなたの判断はありませんでした。</p>';
  return P.decisions.map((d, i) => {
    const V = VERDICT[d.v];
    const open = P.openDec[i] ?? (P.fb === "end" && d.v !== "good");
    const rOn = P.decRange === i;
    return '<details class="dec" data-i="' + i + '"' + (open ? " open" : "") + '><summary><span class="v-' + d.v + ' mk">' + V[0] + "</span>" + esc(STREET[d.street]) + "：" + esc(d.chosen) +
      (d.v === "good" ? "" : ' <span class="dim">→ ' + esc(d.bestName) + "</span>") + "</summary>" +
      oneLine(d.goal, d.short) +
      (d.rangeId ? '<div class="dec-tools">' + toolButton("dec-range", rOn, '<span aria-hidden="true">▦</span> レンジ表', i) + "</div>" : "") +
      (rOn ? decRange(d, ctx, P.sel) : "") +
      '<details class="dec-more"><summary>くわしい解説</summary><ul class="notes">' + d.lines.map((l) => "<li>" + l + "</li>").join("") + "</ul>" + basisHTML(d) + "</details></details>";
  }).join("");
}

function resultHTML(P, ctx, stageRes) {
  const h = P.hand, hero = P.heroSeat, r = h.result, net = r.net[hero];
  let s = '<div class="fb result"><div class="verdict ' + (net > 0 ? "v-good" : net < 0 ? "v-bad" : "v-ok") + '"><span class="mark">' + signed(net) + '</span><span class="word">bb</span>';
  s += '<span class="deckmsg">' + (r.showdown ? "ショーダウン" : "相手が降りて決着") + "</span></div>";
  const winners = h.players.filter((p) => r.pay[p.seat] > 0);
  s += '<p class="note">' + winners.map((p) => (p.seat === hero ? "あなた" : p.pos) + " が " + fmt(r.pay[p.seat]) + "bb 獲得" + (r.showdown ? "（" + CAT[catOf(r.scores[p.seat])] + "）" : "")).join("、") + "</p>";
  if (r.showdown) {
    s += '<div class="sd">' + h.players.filter((p) => !p.folded).map((p) =>
      '<div class="sd-row"><span class="who">' + (p.seat === hero ? "あなた" : p.pos) + '</span><span class="mini">' + p.cards.map(cardHTML).join("") + "</span><span>" + esc(describe(p.cards, h.board)) + "</span></div>").join("") + "</div>";
  }
  s += '<div class="sec tight"><h2>あなたの判断</h2>' + decisionsHTML(P, ctx) + "</div>";
  if (!stageRes) s += '<div class="btns"><button class="next" data-cmd="next-hand">次のハンド →</button></div>';
  s += '<button class="link reveal" data-cmd="reveal">' + (P.reveal ? "手札を隠す" : "全員の手札を見る") + "</button>";
  return s + "</div>";
}

function sessionStats(P, stats) {
  const S = P.sess;
  let s = '<div class="session"><div class="stat"><b>' + S.hands + '</b><span>ハンド</span></div><div class="stat"><b>' + signed(S.net) + '</b><span>収支 bb</span></div>' +
    '<div class="stat"><b>' + (S.hands ? signed((S.net / S.hands) * 100) : "–") + '</b><span>bb/100</span></div><div class="stat"><b>' + (S.n ? Math.round((S.sum / S.n) * 100) + "%" : "–") + "</b><span>判断スコア</span></div></div>";
  if (stats && stats.hands) s += '<p class="fine">通算 ' + stats.hands + " ハンド · 収支 " + signed(stats.net) + "bb · 判断スコア " + (stats.n ? Math.round((stats.sum / stats.n) * 100) + "%" : "–") + '　<button class="link inline" data-cmd="psess-reset">今回の集計をリセット</button></p>';
  return s;
}

function fbChips(P) {
  return '<div class="chips small"><span class="chip-label">解説</span>' +
    '<button class="chip" data-cmd="pfb" data-v="now" aria-pressed="' + (P.fb === "now") + '">毎回すぐ</button>' +
    '<button class="chip" data-cmd="pfb" data-v="end" aria-pressed="' + (P.fb === "end") + '">ハンド後にまとめて</button></div>';
}

function modeSeg(mode) {
  return '<div class="seg modeseg" role="group" aria-label="対戦モード">' +
    '<button data-cmd="pmode" data-v="stage" aria-pressed="' + (mode === "stage") + '">ステージ</button>' +
    '<button data-cmd="pmode" data-v="free" aria-pressed="' + (mode === "free") + '">フリー対戦</button></div>';
}

function freeControls(P) {
  let s = '<div class="seg lvseg" role="group" aria-label="相手の強さ">';
  LEVELS.forEach((l) => { s += '<button data-cmd="plevel" data-v="' + l.id + '" aria-pressed="' + (P.level === l.id) + '"><small>Lv' + l.id + "</small>" + l.name + "</button>"; });
  s += "</div>";
  return s + '<p class="fine lvdesc">相手: ' + esc(LEVELS[P.level - 1].desc) + "</p>";
}

// ---------- Stage mode ----------
const starStr = (n, of = 3) => "★".repeat(n) + "☆".repeat(of - n);
const pct = (x) => Math.round(x * 100) + "%";

function stageStrip(prog) {
  let s = '<div class="stage-strip" role="group" aria-label="ステージ選択">';
  STAGES.forEach((st, i) => {
    const locked = i > prog.unlocked, on = i === prog.cur;
    s += '<button class="stg' + (locked ? " locked" : "") + '" data-cmd="stage-pick" data-v="' + i + '" aria-pressed="' + on + '"' + (locked ? ' aria-disabled="true"' : "") +
      ' aria-label="ステージ' + (i + 1) + (locked ? "（未解放）" : "") + '"><b>' + (i + 1) + "</b><span>" + (locked ? "LOCK" : starStr(prog.stars[i] || 0)) + "</span></button>";
  });
  return s + '</div><p class="fine stars-total">獲得スター <b>★ ' + totalStars(prog) + "</b> / " + maxStars() + "</p>";
}

function goalsList(st) {
  return '<ul class="st-goals"><li><span>★</span>クリア：' + st.hands + " ハンドで平均スコア <b>" + pct(st.target) + "</b> 以上</li>" +
    "<li><span>★</span>収支プラスで終える</li><li><span>★</span>平均スコア <b>" + pct(st.target + BONUS) + "</b> 以上</li></ul>";
}

function opponentsHTML(st) {
  return '<div class="st-opps">' + st.lv.map((l) => '<span class="lvb l' + l + '">Lv' + l + "</span>").join("") + '<span class="st-lineup">' + esc(lineup(st)) + "</span></div>";
}

function stageIntro(prog) {
  const i = prog.cur, st = STAGES[i], run = prog.run, best = prog.best[i];
  let s = '<div class="stage-card intro"><div class="st-no">STAGE ' + (i + 1) + " / " + STAGES.length + (prog.stars[i] ? '<span class="st-got">' + starStr(prog.stars[i]) + "</span>" : "") + "</div>";
  s += '<h2 class="st-name">' + esc(st.name) + "</h2>" + opponentsHTML(st);
  s += '<p class="st-tip"><b>攻略</b>' + esc(st.tip) + "</p>" + goalsList(st);
  if (best) s += '<p class="fine">自己ベスト: 平均スコア ' + pct(best.avg) + " · 収支 " + signed(best.net) + "bb</p>";
  s += '<button class="next" data-cmd="next-hand">' + (run.hands ? "続きから（" + run.hands + " / " + st.hands + " ハンド）→" : "スタート →") + "</button>";
  s += '<p class="fine">平均スコアは、あなたの判断がレンジ表・勝率から見てどれだけ正しかったか（0〜100%）。チップの勝ち負けは運に左右されやすいので、クリア条件は判断の質で決まります。</p>';
  return s + "</div>";
}

function stageBar(prog) {
  const st = STAGES[prog.cur], run = prog.run, avg = avgOf(run);
  const fill = Math.min(100, (run.hands / st.hands) * 100);
  const pace = !run.n ? "" : avg >= st.target ? '<span class="pace ok">クリアペース</span>' : '<span class="pace">あと ' + Math.ceil((st.target - avg) * 100) + "%</span>";
  let s = '<div class="stage-bar"><div class="sb-top"><span class="sb-no">STAGE ' + (prog.cur + 1) + "</span><b>" + esc(st.name) + '</b><span class="sb-h">' + run.hands + " / " + st.hands + "</span></div>";
  s += '<div class="sb-prog"><i style="width:' + fill + '%"></i></div>';
  s += '<div class="sb-meter" aria-label="平均スコア"><i style="width:' + (run.n ? avg * 100 : 0) + '%" class="' + (run.n && avg >= st.target ? "ok" : "") + '"></i><u style="left:' + st.target * 100 + '%"></u></div>';
  s += '<div class="sb-stats"><span>平均スコア <b>' + (run.n ? pct(avg) : "–") + "</b> / 目標 " + pct(st.target) + "</span>" + pace + '<span class="sb-net">収支 <b>' + signed(run.net) + "</b>bb</span></div>";
  return s + "</div>";
}

function stageResult(prog, res) {
  const i = res.idx, st = STAGES[i];
  const labels = ["クリア（平均スコア " + pct(st.target) + " 以上）", "収支プラス", "平均スコア " + pct(st.target + BONUS) + " 以上"];
  let s = '<div class="stage-card result ' + (res.cleared ? "clear" : "fail") + '" id="stage-res">';
  s += '<div class="st-no">STAGE ' + (i + 1) + " · " + esc(st.name) + "</div>";
  s += '<div class="sr-title">' + (res.cleared ? "STAGE CLEAR" : "あと一歩…") + "</div>";
  s += '<div class="sr-stars" aria-label="スター ' + res.stars + ' 個">' + starStr(res.stars) + "</div>";
  s += '<ul class="sr-checks">' + labels.map((l, k) => '<li class="' + (res.checks[k] ? "ok" : "") + '"><span>' + (res.checks[k] ? "★" : "☆") + "</span>" + l + "</li>").join("") + "</ul>";
  s += '<div class="session"><div class="stat"><b>' + pct(res.avg) + '</b><span>平均スコア</span></div><div class="stat"><b>' + signed(res.net) + '</b><span>収支 bb</span></div>' +
    '<div class="stat"><b>' + signed((res.net / Math.max(1, res.hands)) * 100) + '</b><span>bb/100</span></div><div class="stat"><b>' + pct(res.okRate) + "</b><span>正解率</span></div></div>";
  if (!res.cleared) s += '<p class="note">目標の平均スコア ' + pct(st.target) + " に " + Math.ceil((st.target - res.avg) * 100) + "% 足りませんでした。ミスした判断の解説を見直してから再挑戦しよう。</p>";
  const last = prog.last || {};
  if (last.newUnlock !== null && last.newUnlock !== undefined) s += '<p class="unlock">STAGE ' + (last.newUnlock + 1) + "「" + esc(STAGES[last.newUnlock].name) + "」が解放されました。相手が強くなります。</p>";
  if (last.allClear) s += '<p class="unlock">全ステージ制覇！ ★3 を集めにもう一度挑戦できます。</p>';
  s += '<div class="btns col">';
  if (res.cleared && i < STAGES.length - 1) s += '<button class="next" data-cmd="stage-next">次のステージへ →</button><button class="ghost wide" data-cmd="stage-retry">もう一度このステージ</button>';
  else s += '<button class="next" data-cmd="stage-retry">もう一度挑戦 →</button>';
  return s + "</div></div>";
}

export function playView(state, ctx) {
  const P = state.play, mode = state.settings.playMode, prog = state.stage;
  const stage = mode === "stage";
  let s = modeSeg(mode);
  const between = !P.hand || P.hand.done;
  if (stage) {
    if (between && !state.stageRes) s += stageStrip(prog);
    if (state.stageSwitch !== null) {
      s += '<div class="banner">STAGE ' + (prog.cur + 1) + " の途中の記録（" + prog.run.hands + " ハンド）は消えます。STAGE " + (state.stageSwitch + 1) + ' に切り替えますか？' +
        '<button class="link" data-cmd="stage-pick-ok">切り替える</button><button class="link" data-cmd="stage-pick-cancel">やめる</button></div>';
    }
  } else {
    s += freeControls(P);
  }
  if (!P.hand) {
    if (stage) return s + stageIntro(prog) + fbChips(P);
    s += fbChips(P) + sessionStats(P, state.playStats);
    s += '<div class="felt empty"><p>6人テーブルで最初から最後までプレイします。あなたの判断ごとに、レンジ表と勝率・ポットオッズから採点と解説が出ます。</p>' +
      '<p class="fine">毎ハンド全員 100bb から。ボタンは1ハンドごとに回ります。プリフロップのミスは復習デッキにも入ります。</p>' +
      '<button class="next" data-cmd="next-hand">ハンドを配る →</button></div>';
    return s;
  }
  if (stage) s += stageBar(prog);
  const h = P.hand;
  s += '<div class="spot-head playhead"><span class="kind">HAND ' + P.handNo + "</span><span>" + STREET[h.street] + (h.done ? " · 終了" : "") + "</span>" +
    (h.toAct === P.heroSeat ? '<span class="tag yourturn">あなたの番</span>' : !h.done ? '<span class="thinking">考え中…</span>' : "") + "</div>";
  s += tableHTML(P);
  s += logHTML(h, P.heroSeat);
  if (!h.done && h.toAct === P.heroSeat) s += buttons(P);
  if (P.fb === "now" && P.last && !h.done) s += fbCard(P, P.last, ctx, !!state.settings.fbRange);
  if (h.done && state.stageRes) s += stageResult(prog, state.stageRes);
  if (h.done) s += resultHTML(P, ctx, state.stageRes);
  if (!stage || between) s += fbChips(P);
  if (!stage) s += sessionStats(P, state.playStats);
  return s;
}
