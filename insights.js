// Explanations shown after an answer: neighbouring hands and short concept notes.
import { R, POS } from "./range.js";
import { PCT } from "./cards.js";
import { potOdds, fmtBB, actionNames } from "./spot.js";

const ri = (c) => R.indexOf(c);
const pc = (x) => Math.round(x * 100) + "%";

/** Hands next to `cls` on the chart: kicker one up / one down, and the other suitedness. */
export function neighbors(cls) {
  const a = ri(cls[0]), b = ri(cls[1]);
  const out = [];
  if (a === b) {
    if (a > 0) out.push(R[a - 1] + R[a - 1]);
    if (a < 12) out.push(R[a + 1] + R[a + 1]);
    return out;
  }
  const s = cls[2];
  if (b - 1 > a) out.push(R[a] + R[b - 1] + s);
  if (b < 12) out.push(R[a] + R[b + 1] + s);
  out.push(R[a] + R[b] + (s === "s" ? "o" : "s"));
  return out;
}

const BROADWAY = (c) => ri(c) <= ri("T");

/**
 * Short, rule-based notes about why this hand plays the way it does.
 * They describe general principles, not solver output.
 */
export function conceptNotes(sp, cls, fr) {
  const notes = [];
  const pair = cls[0] === cls[1];
  const suited = cls[2] === "s";
  const hi = cls[0], lo = cls[1];
  const play = fr.c + fr.r + fr.a;

  const po = potOdds(sp);
  if (po) notes.push("コールに必要な勝率は約 " + pc(po.need) + "（ポット " + fmtBB(po.pot) + " に " + fmtBB(po.call) + " を払う）。");

  if (sp.kind === "vs_open" && sp.hero === "BB")
    notes.push("BBは1bbを払い済みでオッズが良く、最後に行動できるため、他の席より広く守ります。");
  if (sp.kind === "vs_open" && sp.hero === "SB" && sp.pct.c < sp.pct.r)
    notes.push("SBはフロップ以降ずっとポジションが悪いので、コールより「3betかフォールド」に寄せるのが基本です。");
  if (sp.kind === "rfi" && sp.hero === "UTG")
    notes.push("後ろに5人残っているので、UTGのオープンは最もタイトです。");
  if (sp.kind === "rfi" && sp.hero === "BTN")
    notes.push("BTNはフロップ以降ほぼ必ずポジションを取れるので、最も広くオープンできます。");

  if (hi === "A" && suited && ri(lo) >= ri("5") && fr.r + fr.a >= 0.3 && sp.kind !== "rfi")
    notes.push("A5s〜A2sはAを持つことで相手のAA・AKを減らし（ブロッカー）、ホイールやナッツフラッシュも狙えるため、ブラフのレイズ役に向きます。");
  if (pair && ri(hi) >= ri("6") && fr.c >= 0.3 && sp.kind !== "rfi")
    notes.push("小さいポケットペアはフロップでセットになる約12%で大きく勝つことを狙うコールです。");
  if (pair && ri(hi) <= ri("Q") && fr.r + fr.a >= 0.6)
    notes.push("最上位のハンドなので、レイズしてポットを大きくする（バリュー）のが基本です。");
  if (cls === "AKs" || cls === "AKo") {
    if (fr.r + fr.a >= 0.6) notes.push("AKはAA・KKを減らすブロッカーとエクイティを両立する、レイズの中心ハンドです。");
  }
  if (suited && !pair && Math.abs(ri(hi) - ri(lo)) <= 2 && ri(hi) >= ri("T") && play >= 0.4)
    notes.push("スーテッドコネクターはストレートやフラッシュを作りやすく、100bbの深さで価値が出ます。");
  if (!suited && !pair && BROADWAY(hi) && BROADWAY(lo) && sp.kind === "vs_open" && ["UTG", "HJ"].includes(sp.opener) && fr.f >= 0.6)
    notes.push(cls + " のようなオフスートの絵札は、前の席の強いレンジ（AK・AQ・KQなど）に支配されやすく、トップペアでも負けやすいです。");

  return notes.slice(0, 4);
}

/** One-sentence comparison against the other suitedness, when it plays clearly differently. */
export function suitednessNote(sp, cls) {
  if (cls[0] === cls[1]) return null;
  const other = cls.slice(0, 2) + (cls[2] === "s" ? "o" : "s");
  const a = sp.hands[cls], b = sp.hands[other];
  const pa = 1 - a.f, pb = 1 - b.f;
  if (Math.abs(pa - pb) < 0.35) return null;
  return cls[2] === "s"
    ? other + " は参加 " + pc(pb) + " だけ。スーテッドはフラッシュの可能性とプレイしやすさの分、価値が上がります。"
    : other + " なら参加 " + pc(pb) + "。オフスートはフラッシュがない分、同じランクでも一段弱くなります。";
}

// ---- "why" in words, for range spots -------------------------------------------------
// Rule-based: the goal of the main play and a one-line reason for every action.
// Thresholds are teaching approximations, like the rest of the range data.

const band = (f) => (f >= 0.5 ? "main" : f >= 0.15 ? "mix" : f >= 0.03 ? "rare" : "none");
const ORDER = ["SB", "BB", "UTG", "HJ", "CO", "BTN"]; // postflop acting order
const TIGHT = ["UTG", "HJ"];
// Hands that raise for value (not as a bluff) when they raise. Others that raise are bluffs or semi-bluffs.
const VALUE_3BET = new Set(["AA", "KK", "QQ", "JJ", "AKs", "AKo", "AQs"]);
const VALUE_4BET = new Set(["AA", "KK", "QQ", "AKs", "AKo"]);

/**
 * { goal, logic, reasons: {f,c,r,a} } for hand class `cls` in range spot `sp` with strategy `fr`.
 */
export function rangeLogic(sp, cls, fr) {
  const nm = actionNames(sp);
  const pct = PCT[cls];
  const pair = cls[0] === cls[1], suited = cls[2] === "s", ace = cls[0] === "A";
  const best = ["f", "c", "r", "a"].reduce((x, y) => (fr[y] > fr[x] ? y : x), "f");
  const b = { f: band(fr.f), c: band(fr.c), r: band(fr.r), a: band(fr.a) };
  const on = (k) => b[k] === "main" || b[k] === "mix";
  const po = potOdds(sp);
  const need = po ? pc(po.need) : "";
  const rs = {};
  let goal, logic;

  if (sp.kind === "rfi") {
    const behind = 5 - POS.indexOf(sp.hero);
    const strong = pct <= 0.1;
    if (best === "f") {
      goal = "フォールド";
      logic = sp.hero === "SB"
        ? "BBはフロップ以降ずっとポジションがあり、SBは不利な立場で戦うことになる。" + cls + " ではそれを補う強さがないため。"
        : "後ろに" + behind + "人残っていて、誰かが強い手を持っている確率が高い。" + cls + " はこの席から開くには弱く、3betされたりポジションなしで戦うことになるため。";
    } else if (best === "c") {
      goal = "安く続行";
      logic = "BBと1対1で、リンプなら安くフロップを見られる。" + cls + " は大きくするほど強くないが、降りるほど弱くもないため。";
    } else {
      goal = strong ? "バリュー" : "主導権";
      logic = strong
        ? cls + " は上位の強い手。オープンして、後ろのコールや3betからも価値を取るため。"
        : "後ろの" + behind + "人が全員降りればブラインドの1.5bbが取れ、呼ばれても" + (sp.hero === "SB" ? "主導権" : "ポジションと主導権") + "がある。" + cls + " はこの席から開くのに十分な強さだから。";
    }
    rs.f = b.f === "main" ? "この席から開くには弱い。" : on("f") ? "開くかどうかの境目。降りるのも混ざる。" : "この席なら開ける強さ。降りすぎ。";
    rs.c = on("c") ? "安くフロップを見る。SBならBBと1対1になりやすい。" : "リンプは主導権を失い、後ろに安く参加される。";
    rs.r = b.r === "main" ? (strong ? "強い手。開いてポットを育てる。" : "降ろせれば1.5bb、呼ばれても主導権が残る。") : on("r") ? "境目の手。開くのも混ざる。" : "開いても、後ろの強い手にぶつかりやすい。";
    rs.a = on("a") ? "全部入れても勝率が十分。" : "100bbのオールインは強い手にしか呼ばれない。";
    return { goal, logic, reasons: rs };
  }

  const vs = sp.kind === "vs_open" ? sp.opener : sp.villain;
  const ip = ORDER.indexOf(sp.hero) > ORDER.indexOf(vs);
  const strong = (sp.kind === "vs_open" ? VALUE_3BET : VALUE_4BET).has(cls);
  const tightVs = TIGHT.includes(vs) || sp.kind === "vs_3bet";
  const bluffWhy = ace && suited ? "Aのブロッカーで相手のAA・AKを減らし、呼ばれてもナッツフラッシュを狙える"
    : ace ? "Aのブロッカーで相手の強いAxを減らせる"
    : suited ? "スーテッドなので、呼ばれてもフラッシュやストレートで戦える" : "呼ばれてもある程度の勝率が残る";
  const raiseName = nm.r;

  if (best === "f") {
    goal = "フォールド";
    logic = vs + " の" + (sp.kind === "vs_open" ? "オープン" : "3bet") + "は" + (tightVs ? "強いレンジ" : "それなりに広いレンジ") + "。" + cls + " は" +
      (!pair && !suited ? "当たってもキッカー負けで支配されやすく" : "当たっても勝ちきれないことが多く") + "、必要勝率 " + need + " を払う価値がないため。";
  } else if (best === "c") {
    goal = "安く続行";
    logic = "必要勝率は約 " + need + "。" + cls + " は " + vs + " のレンジにそれ以上の勝率があり、" +
      (sp.hero === "BB" && sp.kind === "vs_open" ? "BBは1bb払い済みで安く参加できる" : ip ? "ポジションがあって勝率を実現しやすい" : "フロップで当たれば十分戦える") +
      "。" + raiseName + "するほど強くはないので、コールで安く見るため。";
  } else if (strong) {
    goal = "バリュー";
    logic = cls + " は " + vs + " の" + (sp.kind === "vs_open" ? "オープン" : "3bet") + "レンジより明確に強い。" + raiseName + "でポットを大きくし、弱い手からも呼ばれてバリューを取るため。";
  } else {
    goal = "ブラフ（" + raiseName + "）";
    logic = cls + " はコールで続けるには" + (ip ? "支配されやすい" : "ポジションが悪い") + "が、降りるには惜しい。" + raiseName + "で降ろせれば即勝ち、" + bluffWhy + "ため。";
  }

  rs.f = b.f === "main" ? "勝率が払う額に見合わない。" : on("f") ? "参加できる下限の手。降りるのも混ざる。" : cls + " は十分戦える。降りすぎ。";
  if (on("c")) rs.c = sp.hero === "BB" && sp.kind === "vs_open" ? "1bb払い済みで安く、最後に行動できる。当たれば勝てる。" : ip ? "ポジションを活かして、勝率を実現しやすい。" : "ポジションはないが、勝率が十分ある。";
  else if (strong) rs.c = "強い手をコールで済ませると、取れるはずの額を取り損ねる。";
  else if (sp.hero === "SB" && sp.kind === "vs_open") rs.c = "SBのコールはポジションがなく、BBにも安く参加される。" + raiseName + "かフォールドに寄せる。";
  else if (b.f === "main") rs.c = "当たっても勝ちきれないことが多く、コール代を回収しにくい。";
  else rs.c = "コールでは勝率を実現しにくい。" + raiseName + "かフォールドに寄せる手。";
  if (on("r")) rs.r = strong ? "相手のレンジより強い。大きくしてバリューを取る。" : "降ろせれば即勝ち。" + bluffWhy + "。";
  else rs.r = b.f === "main" ? "ブラフ役はブロッカーのある手に任せる。この手でのブラフは損。" : raiseName + "すると、降りるのは弱い手、呼ぶのは強い手になりやすい。";
  rs.a = on("a") ? "全部入れても勝率が十分。" : b.a === "rare" ? "ブロッカーを使ったブラフとして、ごくまれに混ぜる。" : "100bbのオールインは強い手にしか呼ばれない。";
  return { goal, logic, reasons: rs };
}
