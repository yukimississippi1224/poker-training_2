// App controller: state, persistence, events, rendering.
import { finalize, importSpots } from "./range.js";
import { optionsOf, catOf, CATS } from "./spot.js";
import { loadScenarios } from "./scenario.js";
import { themeOf, inTheme } from "./themes.js";
import { grade } from "./scoring.js";
import { closeCalls, nextQuestion, updateItem, itemKey, cardsFor, dueKeys, gradePaint, GRADUATED } from "./learning.js";
import { store } from "./store.js";
import { connectCloud } from "./cloud.js";
import { quizView } from "./quiz.js";
import { rangesView } from "./ranges.js";
import { statsView, dataView } from "./stats.js";
import { playView } from "./play.js";
import { newTable, startHand, act, nextButton } from "./holdem.js";
import { botAction } from "./bot.js";
import { coach } from "./coach.js";
import { STAGES, normalizeProgress, newRun, seatLevels, addHand, evaluate, settle, totalStars } from "./stages.js";

const TABS = [["practice", "練習", "♠"], ["play", "対戦", "♣"], ["review", "復習", "↻"], ["ranges", "レンジ", "▦"], ["stats", "成績", "◔"], ["data", "データ", "⋯"]];
const rng = Math.random;

export async function start(root) {
  const [json, scJson] = await Promise.all(["spots.json", "scenarios.json"].map((u) => fetch(u).then((r) => r.json())));
  const base = json.spots.map((s) => finalize(s, false));
  const sc = loadScenarios(scJson.scenarios);
  if (sc.errors.length) console.warn("scenario errors:", sc.errors);
  let imported = (store.get("import", []) || []).map((s) => finalize(s, true));

  // ctx.spots = range spots + situations; ctx.rangeSpots = range spots only (for the chart screens).
  const ctx = { spots: [], rangeSpots: [], byId: {} };
  function rebuildSpots() {
    const ids = new Set(imported.map((s) => s.id));
    ctx.rangeSpots = base.filter((s) => !ids.has(s.id)).concat(imported);
    ctx.spots = ctx.rangeSpots.concat(sc.scenarios);
    ctx.byId = Object.fromEntries(ctx.spots.map((s) => [s.id, s]));
  }
  rebuildSpots();

  const settings = { filter: "all", focus: "", hard: true, adaptive: true, sessionLen: 20, openGrid: false, playLevel: 2, playFb: "now", playMode: "stage", fbRange: false, ...store.get("settings", {}) };
  if (settings.playMode !== "free") settings.playMode = "stage";
  if (!CATS.some((c) => c[0] === settings.filter) && !themeOf(settings.filter)) settings.filter = "all";
  const newQuiz = (mode, len) => ({
    sess: { n: 0, sum: 0, ok: 0, streak: 0, misses: [], ended: false, mode, len, queue: [] },
    q: null, ans: null, lastKey: null, sel: null, why: false,
  });
  const state = {
    tab: store.get("tab", "practice"),
    settings,
    quiz: { practice: newQuiz("practice", settings.sessionLen), review: newQuiz("review", 0) },
    log: store.get("log", []),
    deck: store.get("deck", {}),
    paintBest: store.get("paint-best", {}),
    rg: { id: ctx.rangeSpots[0] && ctx.rangeSpots[0].id, mode: "view", sel: null, brush: "r", paint: {}, result: null, showAnswer: false },
    play: null, playStats: { hands: 0, net: 0, n: 0, sum: 0, ...store.get("play", {}) },
    stage: normalizeProgress(store.get("stage", null)), stageRes: null, stageSwitch: null,
    sync: "local", reviewAhead: false, importText: "", msg: null, confirmReset: false, now: Date.now(),
  };
  if (!TABS.some((t) => t[0] === state.tab)) state.tab = "practice";
  if (settings.focus && !ctx.byId[settings.focus]) settings.focus = "";

  const saveSettings = () => store.set("settings", state.settings);
  const HERO = 0;
  const newPlay = () => ({
    table: newTable({ button: Math.floor(rng() * 6) }), hand: null, handNo: 0, heroSeat: HERO, decisions: [], last: null, reveal: false,
    sess: { hands: 0, net: 0, n: 0, sum: 0 }, heroStats: { faced: 0, foldsToBet: 0, aggr: 0, passive: 0 },
    // Stage hands: which stage the hand was dealt for (null in free play) and each seat's computer level.
    handStage: null, seatLv: null,
    // Answer card state: explanation open, tapped chart cell, open decision rows, decision whose chart is shown.
    why: false, sel: null, openDec: {}, decRange: -1,
    get level() { return state.settings.playLevel; }, get fb() { return state.settings.playFb; },
  });
  state.play = newPlay();
  const isQuizTab = () => state.tab === "practice" || state.tab === "review";
  const qz = () => state.quiz[state.tab];

  function pool() {
    const st = state.settings;
    if (st.focus && ctx.byId[st.focus]) return [ctx.byId[st.focus]];
    const th = themeOf(st.filter);
    if (th) return ctx.spots.filter((s) => inTheme(s, th.id));
    if (st.filter === "hard") return ctx.spots.filter((s) => (s.fixed ? s.level === 3 : closeCalls(s).length > 0));
    return ctx.spots.filter((s) => st.filter === "all" || catOf(s.kind) === st.filter);
  }

  function pick() {
    const z = qz(), s = z.sess;
    state.now = Date.now();
    if (s.mode === "retry") {
      const m = s.queue.shift();
      const spot = m && ctx.byId[m.id];
      return spot ? { spot, cls: m.cls, cards: spot.fixed ? spot.cards : cardsFor(m.cls, rng), review: false } : null;
    }
    if (state.tab === "review") {
      return nextQuestion({ spots: ctx.spots, deck: state.deck, log: state.log, rng, now: state.reviewAhead ? Infinity : state.now, reviewOnly: true, exclude: z.lastKey });
    }
    const st = state.settings;
    return nextQuestion({ spots: pool(), deck: state.deck, log: state.log, rng, now: state.now, hard: st.filter === "hard" && !st.focus ? "max" : st.hard, adaptive: st.adaptive, reviewShare: 0.25, exclude: z.lastKey });
  }

  function ensureQuestion() {
    if (!isQuizTab()) return;
    const z = qz();
    if (!z.q && !z.sess.ended) z.q = pick();
  }

  function answer(a) {
    const z = qz();
    if (!z.q || z.ans) return;
    const { spot, cls } = z.q;
    const g = grade(spot.hands[cls], a);
    const now = Date.now();
    const key = itemKey(spot.id, cls);
    const before = state.deck[key];
    const after = updateItem(before, g.correct, now);
    if (after) state.deck[key] = after;
    if (!before && after) g.deckMsg = "復習デッキに追加";
    else if (before && before.box < GRADUATED && after.box >= GRADUATED) g.deckMsg = "復習卒業！";
    else if (before && before.box < GRADUATED) g.deckMsg = g.correct ? "復習 段階" + after.box + "へ" : "復習 段階0に戻る";
    z.ans = g;
    z.lastKey = key;

    const s = z.sess;
    const opts = optionsOf(spot);
    const optName = (k) => { const o = opts.find((x) => x.k === k); return o.name + (opts.filter((x) => x.name === o.name).length > 1 ? " " + o.sub : ""); };
    const hand = spot.fixed ? spot.made : cls;
    s.n++; s.sum += g.score;
    if (g.correct) { s.ok++; s.streak++; } else {
      s.streak = 0;
      if (!s.misses.some((m) => m.id === spot.id && m.cls === cls)) {
        s.misses.push({ id: spot.id, cls, hand, label: spot.label, chosen: optName(a), best: optName(g.best) });
      }
    }
    state.log.push({ t: now, id: spot.id, kind: spot.kind, label: spot.label, h: hand, a, b: g.best, an: optName(a), bn: optName(g.best), p: Math.round(g.p * 1000) / 1000, s: Math.round(g.score * 1000) / 1000, rv: z.q.review ? 1 : 0 });
    if (state.log.length > 3000) state.log = state.log.slice(-3000);
    store.set("log", state.log);
    store.set("deck", state.deck);
    render();
    const el = document.getElementById("fb");
    if (el) el.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function next() {
    const z = qz();
    z.q = null; z.ans = null; z.sel = null; z.why = false;
    if (z.sess.len && z.sess.n >= z.sess.len) z.sess.ended = true;
    render();
    window.scrollTo(0, 0);
  }

  function resetQuiz(tab, mode = tab) {
    state.quiz[tab] = newQuiz(mode, tab === "practice" ? state.settings.sessionLen : 0);
  }

  function header() {
    const pr = state.stage;
    return '<header class="top"><div class="brand">Poker training<small>6MAX · 100BB</small></div>' +
      '<button class="stage-pill" data-cmd="stage-open" aria-label="ステージ ' + (pr.unlocked + 1) + '、スター ' + totalStars(pr) + '"><b>STAGE ' + (pr.unlocked + 1) + "</b><span>★ " + totalStars(pr) + "</span></button></header>";
  }
  function nav() {
    const due = dueKeys(state.deck, state.now).filter((k) => ctx.byId[k.slice(0, k.lastIndexOf("|"))]).length;
    return '<nav class="tabbar">' + TABS.map(([v, l, ic]) =>
      '<button data-cmd="tab" data-v="' + v + '" aria-current="' + (state.tab === v) + '"><span class="ic" aria-hidden="true">' + ic + "</span><span>" + l + "</span>" +
      (v === "review" && due ? '<span class="dot">' + (due > 99 ? "99+" : due) + "</span>" : "") + "</button>").join("") + "</nav>";
  }

  function render() {
    state.now = Date.now();
    ensureQuestion();
    let main;
    if (isQuizTab()) main = quizView({ ...state, ...qz() }, ctx);
    else if (state.tab === "play") main = playView(state, ctx);
    else if (state.tab === "ranges") main = rangesView(state, ctx);
    else if (state.tab === "stats") main = statsView(state, ctx);
    else main = dataView(state, ctx);
    root.innerHTML = header() + '<main id="main">' + main + "</main>" + nav();
  }

  // ---------- Play mode ----------
  let botTimer = 0;
  const P = () => state.play;
  function runBots() {
    clearTimeout(botTimer);
    const pl = P(), h = pl.hand;
    if (!h || state.tab !== "play") return;
    if (h.done) return;
    if (h.toAct === pl.heroSeat) return;
    const heroOut = h.players[pl.heroSeat].folded;
    botTimer = setTimeout(() => {
      if (state.tab !== "play" || P().hand !== h || h.done) return;
      const lv = pl.seatLv ? pl.seatLv[h.toAct] : pl.level;
      act(h, botAction(h, lv, { spots: ctx.rangeSpots, rng, heroSeat: pl.heroSeat, heroStats: pl.heroStats }));
      if (h.done) handEnd();
      render();
      runBots();
    }, heroOut ? 140 : 650);
  }
  function handEnd() {
    const pl = P(), net = pl.hand.result.net[pl.heroSeat];
    pl.sess.hands++; pl.sess.net = Math.round((pl.sess.net + net) * 100) / 100;
    const ps = state.playStats;
    ps.hands++; ps.net = Math.round((ps.net + net) * 100) / 100;
    store.set("play", ps);
    // Stage run: the hand counts toward the stage it was dealt for.
    const pr = state.stage;
    if (pl.handStage !== null && pl.handStage === pr.cur) {
      pr.run = addHand(pr.run, net, pl.decisions);
      const res = evaluate(pr.run, STAGES[pr.cur]);
      if (res.done) {
        state.stage = settle(pr, pr.cur, res);
        state.stageRes = { idx: pr.cur, ...res };
      }
      store.set("stage", state.stage);
    }
  }
  function dealHand() {
    const pl = P();
    if (pl.hand) nextButton(pl.table);
    const stage = state.settings.playMode === "stage";
    pl.handStage = stage ? state.stage.cur : null;
    pl.seatLv = stage ? seatLevels(STAGES[state.stage.cur], pl.heroSeat, pl.table.n) : null;
    state.stageRes = null; state.stageSwitch = null;
    pl.hand = startHand(pl.table, rng);
    pl.handNo++; pl.decisions = []; pl.last = null; pl.reveal = false;
    pl.why = false; pl.sel = null; pl.openDec = {}; pl.decRange = -1;
    render(); window.scrollTo(0, 0);
    runBots();
  }
  /** Leave the current hand (switching mode or stage): back to the start screen. */
  function dropHand() {
    clearTimeout(botTimer);
    const pl = P();
    if (pl.hand) nextButton(pl.table);
    pl.hand = null; pl.decisions = []; pl.last = null;
    state.stageRes = null; state.stageSwitch = null;
  }
  function pickStage(i) {
    dropHand();
    state.stage.cur = i;
    state.stage.run = newRun();
    store.set("stage", state.stage);
    render(); window.scrollTo(0, 0);
  }
  function heroAct(v) {
    const pl = P(), h = pl.hand;
    if (!h || h.done || h.toAct !== pl.heroSeat) return;
    const [type, to] = v.split(":");
    const a = { type, to: to ? +to : undefined };
    const d = coach(h, a, { spots: ctx.rangeSpots, rng });
    if (type === "raise") d.chosen += " " + Math.round(+to * 10) / 10 + "bb";
    // Preflop decisions in a plain range spot also feed the review deck.
    if (d.spotId) {
      const key = itemKey(d.spotId, d.cls), before = state.deck[key], after = updateItem(before, d.correct, Date.now());
      if (after) { state.deck[key] = after; store.set("deck", state.deck); }
      if (!before && after) d.deckMsg = "この手は復習デッキに入りました";
    }
    if (h.street > 0) {
      const hs = pl.heroStats;
      if (h.currentBet > h.players[pl.heroSeat].bet) { hs.faced++; if (type === "fold") hs.foldsToBet++; }
      if (type === "raise" || type === "allin") hs.aggr++; else if (type !== "fold") hs.passive++;
    }
    pl.decisions.push(d); pl.last = d; pl.why = false; pl.sel = null;
    pl.sess.n++; pl.sess.sum += d.score;
    state.playStats.n++; state.playStats.sum += d.score;
    act(h, a);
    if (h.done) handEnd();
    render();
    if (pl.fb === "now") { const el = document.getElementById("fb"); if (el) el.scrollIntoView({ block: "nearest" }); }
    runBots();
  }

  // ---------- Events ----------
  const commands = {
    // Answer card: range chart (remembered), long explanation (per question), chart cells.
    "fb-range"() { state.settings.fbRange = !state.settings.fbRange; saveSettings(); if (isQuizTab()) qz().sel = null; else P().sel = null; render(); },
    "fb-why"() { if (isQuizTab()) qz().why = !qz().why; else P().why = !P().why; render(); },
    "dec-range"(v) { const pl = P(); pl.decRange = pl.decRange === +v ? -1 : +v; pl.sel = null; pl.openDec[+v] = true; render(); },
    pmode(v) {
      if (state.settings.playMode === v) return;
      state.settings.playMode = v; saveSettings();
      dropHand(); render(); window.scrollTo(0, 0);
    },
    "stage-open"() {
      state.tab = "play"; store.set("tab", "play"); state.msg = null; state.confirmReset = false;
      if (state.settings.playMode !== "stage") { state.settings.playMode = "stage"; saveSettings(); dropHand(); }
      render(); window.scrollTo(0, 0); runBots();
    },
    "stage-pick"(v) {
      const i = +v, pr = state.stage;
      if (i > pr.unlocked || i === pr.cur) return;
      if (pr.run.hands > 0) { state.stageSwitch = i; render(); return; }
      pickStage(i);
    },
    "stage-pick-ok"() { if (state.stageSwitch !== null) pickStage(state.stageSwitch); },
    "stage-pick-cancel"() { state.stageSwitch = null; render(); },
    "stage-next"() {
      const pr = state.stage, i = Math.min(pr.unlocked, (state.stageRes ? state.stageRes.idx : pr.cur) + 1);
      pickStage(i);
    },
    "stage-retry"() {
      if (state.stageRes) state.stage.cur = state.stageRes.idx;
      state.stage.run = newRun(); store.set("stage", state.stage);
      dealHand();
    },
    tab(v) {
      state.tab = v; store.set("tab", v); state.msg = null; state.confirmReset = false;
      if (v === "review") { state.reviewAhead = false; const z = state.quiz.review; if (!z.ans) z.q = null; }
      render(); window.scrollTo(0, 0);
      runBots();
    },
    "next-hand"() { dealHand(); },
    pact(v) { heroAct(v); },
    plevel(v) { state.settings.playLevel = +v; saveSettings(); render(); },
    pfb(v) { state.settings.playFb = v; saveSettings(); render(); },
    reveal() { P().reveal = !P().reveal; render(); },
    "psess-reset"() { P().sess = { hands: 0, net: 0, n: 0, sum: 0 }; render(); },
    filter(v) { state.settings.filter = v; state.settings.focus = ""; saveSettings(); if (!qz().ans) qz().q = null; render(); },
    toggle(v) { state.settings[v] = !state.settings[v]; saveSettings(); render(); },
    sesslen(v) { state.settings.sessionLen = +v; saveSettings(); const z = state.quiz.practice; if (z.sess.mode === "practice") z.sess.len = +v; render(); },
    answer(v) { answer(v); },
    next() { next(); },
    retry() {
      const misses = qz().sess.misses.slice();
      const tab = state.tab;
      resetQuiz(tab, "retry");
      const s = qz().sess; s.queue = misses; s.len = misses.length;
      render();
    },
    "new-session"() { resetQuiz(state.tab); render(); },
    "review-ahead"() { state.reviewAhead = true; render(); },
    drill(v) { state.settings.focus = v; saveSettings(); state.tab = "practice"; store.set("tab", "practice"); resetQuiz("practice"); render(); window.scrollTo(0, 0); },
    reset() {
      if (!state.confirmReset) { state.confirmReset = true; render(); return; }
      state.log = []; state.deck = {}; store.set("reset-at", Date.now()); store.del("log"); store.del("deck");
      resetQuiz("practice"); resetQuiz("review"); state.confirmReset = false; render();
    },
    import() {
      const r = importSpots(state.importText.trim());
      if (!r.spots.length) { state.msg = { k: "err", t: r.errors.slice(0, 3).join(" / ") || "局面がありません" }; render(); return; }
      const ids = new Set(r.spots.map((s) => s.id));
      imported = imported.filter((s) => !ids.has(s.id)).concat(r.spots);
      store.set("import", imported.map((s) => ({ id: s.id, kind: s.kind, hero: s.hero, opener: s.opener, villain: s.villain, open: s.open, three: s.three, four: s.four, label: s.label, hands: s.hands })));
      rebuildSpots();
      state.msg = { k: r.errors.length ? "err" : "ok", t: r.spots.length + " 局面を取り込みました" + (r.errors.length ? "（スキップ: " + r.errors.slice(0, 2).join(" / ") + "）" : "") };
      resetQuiz("practice"); render();
    },
    "clear-import"() {
      imported = []; store.del("import"); rebuildSpots();
      if (!ctx.byId[state.settings.focus]) state.settings.focus = "";
      if (!ctx.byId[state.rg.id]) state.rg.id = ctx.rangeSpots[0] && ctx.rangeSpots[0].id;
      state.msg = { k: "ok", t: "取込データを消しました" }; resetQuiz("practice"); render();
    },
    "rg-mode"(v) { Object.assign(state.rg, { mode: v, sel: null, result: null, showAnswer: false }); render(); },
    "rg-show"(v) { state.rg.showAnswer = v === "answer"; render(); },
    brush(v) { state.rg.brush = v; render(); },
    "paint-clear"() { state.rg.paint = {}; render(); },
    "paint-again"() { Object.assign(state.rg, { paint: {}, result: null, sel: null, showAnswer: false }); render(); },
    "paint-grade"() {
      const sp = ctx.byId[state.rg.id];
      const r = gradePaint(sp, state.rg.paint);
      const prev = state.paintBest[sp.id];
      r.best = prev === undefined || r.acc > prev;
      if (r.best) { state.paintBest[sp.id] = r.acc; store.set("paint-best", state.paintBest); }
      state.rg.result = r; state.rg.sel = null;
      render(); window.scrollTo(0, 0);
    },
  };

  root.addEventListener("click", (e) => {
    const cell = e.target.closest("#rg-grid .cell");
    if (cell) { state.rg.sel = state.rg.sel === cell.dataset.h ? null : cell.dataset.h; render(); return; }
    const fcell = e.target.closest("#fb-grid .cell");
    if (fcell) {
      const o = isQuizTab() ? qz() : P();
      o.sel = o.sel === fcell.dataset.h ? null : fcell.dataset.h;
      render(); return;
    }
    const b = e.target.closest("[data-cmd]");
    if (!b || !commands[b.dataset.cmd]) return;
    if (b.getAttribute("aria-disabled") === "true") return;
    commands[b.dataset.cmd](b.dataset.v);
  });

  root.addEventListener("change", (e) => {
    if (e.target.id === "focus") { state.settings.focus = e.target.value; saveSettings(); if (!qz().ans) qz().q = null; render(); }
    if (e.target.id === "rg-spot") { Object.assign(state.rg, { id: e.target.value, sel: null, paint: {}, result: null, showAnswer: false }); render(); }
  });
  root.addEventListener("input", (e) => { if (e.target.id === "imp") state.importText = e.target.value; });
  root.addEventListener("toggle", (e) => {
    if (e.target.id === "griddet") { state.settings.openGrid = e.target.open; saveSettings(); }
    if (e.target.classList && e.target.classList.contains("dec")) P().openDec[+e.target.dataset.i] = e.target.open;
  }, true);

  // Painting: tap toggles a cell, dragging paints with the current brush.
  let painting = null;
  const paintCell = (cell, toggle) => {
    const h = cell.dataset.h, rg = state.rg;
    const v = toggle && (rg.paint[h] || "f") === rg.brush ? "f" : rg.brush;
    if (v === "f") delete rg.paint[h]; else rg.paint[h] = v;
    const col = { f: "var(--fold)", c: "var(--call)", r: "var(--raise)", a: "var(--allin)" }[v];
    cell.style.background = col;
    cell.classList.toggle("mostlyfold", v === "f");
    return v;
  };
  root.addEventListener("pointerdown", (e) => {
    const cell = e.target.closest("#paint-grid .cell");
    if (!cell) return;
    e.preventDefault();
    painting = { brushTo: paintCell(cell, true), last: cell };
  });
  root.addEventListener("pointermove", (e) => {
    if (!painting) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el && el.closest && el.closest("#paint-grid .cell");
    if (cell && cell !== painting.last) {
      painting.last = cell;
      const h = cell.dataset.h, rg = state.rg, v = painting.brushTo;
      if (v === "f") delete rg.paint[h]; else rg.paint[h] = v;
      cell.style.background = { f: "var(--fold)", c: "var(--call)", r: "var(--raise)", a: "var(--allin)" }[v];
      cell.classList.toggle("mostlyfold", v === "f");
    }
  });
  const stopPaint = () => { painting = null; };
  window.addEventListener("pointerup", stopPaint);
  window.addEventListener("pointercancel", stopPaint);

  document.addEventListener("keydown", (e) => {
    if (!isQuizTab() || /TEXTAREA|SELECT|INPUT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const z = qz();
    if (z.q && !z.ans) {
      const opts = optionsOf(z.q.spot);
      const n = parseInt(e.key, 10);
      let k = n >= 1 && n <= opts.length ? opts[n - 1].k : null;
      if (!k && !z.q.spot.fixed && "fcra".includes(e.key.toLowerCase()) && e.key.length === 1) k = e.key.toLowerCase();
      if (k) { answer(k); return; }
    }
    if (z.ans && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); next(); }
  });

  // Refresh the review badge and due list now and then.
  setInterval(() => {
    const n = document.querySelector(".tabbar");
    if (n) { state.now = Date.now(); n.outerHTML = nav(); }
  }, 60000);

  render();

  // Account sync (only inside claude.ai). Merged progress replaces the local copy, then redraw.
  connectCloud((m) => {
    state.log = m.log || [];
    state.deck = m.deck || {};
    state.paintBest = m["paint-best"] || {};
    if (m.play) state.playStats = { hands: 0, net: 0, n: 0, sum: 0, ...m.play };
    if (m.stage) state.stage = normalizeProgress(m.stage);
    if (m.settings) Object.assign(state.settings, m.settings);
    if (state.settings.focus && !ctx.byId[state.settings.focus]) state.settings.focus = "";
    if (m.import) { imported = m.import.map((x) => finalize(x, true)); rebuildSpots(); }
    render();
  }, (st) => {
    state.sync = st;
    if (state.tab === "data" || state.tab === "stats") render();
  });
}
