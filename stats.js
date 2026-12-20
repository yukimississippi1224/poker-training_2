// Progress, weak spots, review deck status, and the data/import screen.
import { KINDS } from "./spot.js";
import { spotSkill, activeKeys, GRADUATED } from "./learning.js";
import { esc, pc } from "./dom.js";
import { spotSummary } from "./quiz.js";

const ACT = { f: "フォールド", c: "コール", r: "レイズ", a: "オールイン" };
const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };

function streakDays(log, now) {
  const days = new Set(log.map((x) => dayKey(x.t)));
  let n = 0;
  const d = new Date(now);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // today not practised yet: count up to yesterday
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function activity(log, now) {
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const a = log.filter((x) => dayKey(x.t) === k);
    out.push({ label: d.getMonth() + 1 + "/" + d.getDate(), n: a.length, ok: a.length ? a.filter((x) => x.p >= 0.15).length / a.length : 0 });
  }
  return out;
}

export function statsView(state, ctx) {
  const log = state.log;
  if (!log.length) return '<div class="felt empty"><p>まだ回答がありません。練習タブで数問解くと、ここに成績が出ます。</p></div>';
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y.s, 0) / a.length : 0);
  const okRate = (a) => (a.length ? a.filter((x) => x.p >= 0.15).length / a.length : 0);

  let h = '<div class="session"><div class="stat"><b>' + log.length + '</b><span>総回答</span></div><div class="stat"><b>' + pc(avg(log)) +
    '</b><span>スコア</span></div><div class="stat"><b>' + pc(okRate(log)) + '</b><span>正解率</span></div><div class="stat"><b>' + streakDays(log, state.now) + "</b><span>連続日数</span></div></div>";

  const act = activity(log, state.now);
  const maxN = Math.max(1, ...act.map((d) => d.n));
  h += '<div class="sec"><h2>この2週間</h2><div class="spark" role="img" aria-label="日別の回答数">';
  act.forEach((d) => { h += '<div class="sp-col" title="' + d.label + " " + d.n + "問 正解率" + pc(d.ok) + '"><i style="height:' + (d.n / maxN) * 100 + "%;opacity:" + (d.n ? 0.35 + d.ok * 0.65 : 0) + '"></i></div>'; });
  h += '</div><div class="spark-l"><span>' + act[0].label + "</span><span>今日</span></div><p class=\"fine\">高さ＝回答数、濃さ＝正解率</p></div>";

  const deck = state.deck;
  const boxes = [0, 0, 0, 0, 0, 0];
  Object.values(deck).forEach((it) => { boxes[Math.min(GRADUATED, it.box)]++; });
  h += '<div class="sec"><h2>復習デッキ</h2><div class="boxes">';
  ["0", "1", "2", "3", "4", "卒業"].forEach((l, i) => { h += '<div class="box"><b>' + boxes[i] + "</b><span>" + (i < GRADUATED ? "段階" + l : l) + "</span></div>"; });
  h += '</div><p class="fine">復習中 ' + activeKeys(deck).length + " ハンド。段階が上がるほど次の出題までの間隔が長くなります。</p></div>";

  h += '<div class="sec"><h2>カテゴリ別</h2>';
  KINDS.forEach(([k, l]) => {
    const a = log.filter((x) => x.kind === k);
    h += '<div class="row"><span>' + l + '</span><span class="r">' + (a.length ? "スコア " + pc(avg(a)) + " · " + a.length + "問" : "未回答") + "</span></div>";
  });
  h += "</div>";

  const skill = spotSkill(log);
  const rows = ctx.spots.map((s) => ({ s, k: skill[s.id] })).sort((x, y) => (x.k ? x.k.avg : 2) - (y.k ? y.k.avg : 2));
  h += '<div class="sec"><h2>局面ごとの習熟度（直近30問）</h2>';
  rows.forEach(({ s, k }) => {
    h += '<button class="mrow" data-cmd="drill" data-v="' + esc(s.id) + '"><span class="ml">' + esc(s.label) + '</span><span class="mbar"><i style="width:' + (k ? k.avg * 100 : 0) +
      '%"></i></span><span class="r">' + (k ? pc(k.avg) + " · " + k.n : "未") + "</span></button>";
  });
  h += '<p class="fine">タップでその局面だけを練習します。</p></div>';

  const miss = log.filter((x) => x.p < 0.15).slice(-10).reverse();
  h += '<div class="sec"><h2>最近の間違い</h2>';
  h += miss.length ? miss.map((x) => '<div class="row"><span>' + x.h + " · " + esc(x.label) + '</span><span class="r">' + esc(x.an || ACT[x.a]) + " → " + esc(x.bn || ACT[x.b]) + "</span></div>").join("") : '<p class="fine">最近の間違いはありません。</p>';
  h += "</div>";
  h += '<div class="btns"><button class="ghost" data-cmd="reset">' + (state.confirmReset ? "本当に消す（もう一度押す）" : "成績と復習デッキをリセット") + "</button></div>";
  return h;
}

const SYNC = {
  local: ["この端末だけ", "この端末のブラウザの中に保存しています。別の端末やブラウザとは共有されません。"],
  syncing: ["保存中…", "アカウントに保存しています。"],
  synced: ["アカウントに保存済み", "同じ claude.ai アカウントなら、別の端末で開いても続きから練習できます。"],
  error: ["アカウントに保存できません", "この端末には保存されています。共有リンクで閲覧のみの権限だと、アカウントには保存できません。"],
};

export function dataView(state, ctx) {
  const sy = SYNC[state.sync] || SYNC.local;
  let h = '<div class="sec"><h2>練習データの保存先</h2><div class="row"><span>' + sy[0] + '</span></div><p class="fine">' + sy[1] + "</p></div>";
  h += '<div class="warn">初期データは、一般的な6max 100BBキャッシュのソルバー解に近づけて手入力した<b>近似</b>です。ソルバー出力との照合はしていません。精度が必要な局面は、下の取込でソルバーのデータに差し替えてください。</div>';
  h += '<div class="sec"><h2>レンジの局面（' + ctx.rangeSpots.length + "）</h2>";
  ctx.rangeSpots.forEach((s) => { h += '<div class="row"><span>' + esc(s.label) + '<span class="badge' + (s.imported ? " imp" : "") + '">' + (s.imported ? "取込" : "近似") + '</span></span><span class="r">' + spotSummary(s) + "</span></div>"; });
  h += "</div>";
  const fixed = ctx.spots.filter((s) => s.fixed);
  h += '<div class="sec"><h2>シチュエーション問題（' + fixed.length + "）</h2>";
  KINDS.forEach(([k, l]) => {
    const n = fixed.filter((s) => s.kind === k).length;
    if (n) h += '<div class="row"><span>' + l + '</span><span class="r">' + n + " 問</span></div>";
  });
  h += '<p class="fine">ハンド・ボード・アクションを固定した手作りの問題です。頻度は学習用の目安で、ソルバー出力ではありません。追加は data/scenarios.json に書きます。</p></div>';
  h += '<div class="sec"><h2>ソルバーデータを取り込む（JSON）</h2><textarea id="imp" spellcheck="false" aria-label="取り込むJSON" placeholder=\'{"spots":[{"id":"my-btn-rfi","kind":"rfi","hero":"BTN","open":2.5,"hands":{"AA":{"r":1},"A5s":{"r":0.6},"72o":{"f":1}}}]}\'>' + esc(state.importText) + "</textarea>";
  h += '<p class="fine">kind は rfi / vs_open / vs_3bet。vs_open は opener、vs_3bet は villain を指定。hands の各ハンド（例 AKs, 77, T9o）に f, c, r, a の頻度を入れます。省略したハンドはフォールドです。同じ id の局面は置き換わります（初期データの id を使うと差し替え）。</p>';
  h += '<div class="btns"><button class="ghost" data-cmd="import">取り込む</button><button class="ghost" data-cmd="clear-import">取込データを消す</button></div>';
  if (state.msg) h += '<p class="msg ' + state.msg.k + '">' + esc(state.msg.t) + "</p>";
  return h + "</div>";
}
