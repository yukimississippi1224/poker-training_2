// Range study: browse a chart, or paint it from memory and get graded.
import { actionNames, usedActions } from "./spot.js";
import { esc, pc, COL, gridHTML, mixBar, legend } from "./dom.js";
import { spotSummary } from "./quiz.js";

export function rangesView(state, ctx) {
  const rg = state.rg;
  const sp = ctx.rangeSpots.find((s) => s.id === rg.id) || ctx.rangeSpots[0];
  if (!sp) return '<div class="felt empty"><p>局面がありません。</p></div>';
  const nm = actionNames(sp);
  const best = state.paintBest[sp.id];

  let h = '<div class="ctl-row"><label class="sel"><span>局面</span><select id="rg-spot" aria-label="局面">';
  ctx.rangeSpots.forEach((s) => {
    const b = state.paintBest[s.id];
    h += '<option value="' + esc(s.id) + '"' + (s.id === sp.id ? " selected" : "") + ">" + esc(s.label) + (b !== undefined ? "（暗記 " + pc(b) + "）" : "") + "</option>";
  });
  h += "</select></label></div>";
  h += '<div class="seg" role="tablist"><button data-cmd="rg-mode" data-v="view" aria-pressed="' + (rg.mode === "view") + '">見て覚える</button><button data-cmd="rg-mode" data-v="test" aria-pressed="' + (rg.mode === "test") + '">暗記テスト</button></div>';

  if (rg.mode === "view") {
    h += '<div class="felt"><div class="spot-name"><span>' + esc(sp.label) + "</span><span>" + spotSummary(sp) + "</span></div>";
    h += gridHTML(sp, { mark: rg.sel, id: "rg-grid", interactive: true });
    h += legend(nm, null, usedActions(sp));
    if (rg.sel) {
      const fr = sp.hands[rg.sel];
      h += '<div class="sel-hand"><b>' + rg.sel + "</b>" + mixBar(fr) + legend(nm, fr, usedActions(sp)) + "</div>";
    } else h += '<p class="fine">マスをタップすると頻度が出ます。</p>';
    h += "</div>";
    h += '<p class="fine">' + (best !== undefined ? "この局面の暗記テスト最高: " + pc(best) + "。" : "") + "覚えたら「暗記テスト」で、白紙のチャートに塗って確かめましょう。</p>";
    return h;
  }

  // Test mode
  const acts = usedActions(sp);
  if (!rg.result) {
    h += '<div class="felt"><div class="spot-name"><span>' + esc(sp.label) + '</span><span>塗って採点</span></div>';
    h += '<div class="brushes">' + acts.map((k) => '<button class="brush" data-cmd="brush" data-v="' + k + '" aria-pressed="' + (rg.brush === k) + '" style="--c:' + COL[k] + '">' + nm[k] + "</button>").join("") + "</div>";
    h += gridHTML(sp, { paint: rg.paint, id: "paint-grid", interactive: true });
    h += '<p class="fine">色を選んでマスをタップ、またはなぞって塗ります。塗っていないマスはフォールド扱い。混合のハンドは、頻度15%以上のアクションならどれでも正解。採点は「実際に参加するハンド」と「あなたが塗ったハンド」だけが対象です。</p>';
    h += '<div class="btns"><button class="next" data-cmd="paint-grade">採点する</button></div>';
    h += '<div class="btns"><button class="ghost" data-cmd="paint-clear">全部消す</button></div></div>';
    return h;
  }
  const r = rg.result;
  h += '<div class="felt"><div class="spot-name"><span>' + esc(sp.label) + "</span><span>" + (r.best ? "自己ベスト！" : best !== undefined ? "最高 " + pc(best) : "") + "</span></div>";
  h += '<div class="big">' + Math.round(r.acc * 100) + '<small>%</small></div><p class="cls">参加ハンドの正解率（コンボ数で重み付け） · 違うマス ' + r.wrong.size + "</p>";
  h += '<div class="seg"><button data-cmd="rg-show" data-v="mine" aria-pressed="' + !rg.showAnswer + '">自分の塗り</button><button data-cmd="rg-show" data-v="answer" aria-pressed="' + !!rg.showAnswer + '">正解</button></div>';
  h += rg.showAnswer ? gridHTML(sp, { wrong: r.wrong, id: "rg-grid", interactive: true }) : gridHTML(sp, { paint: rg.paint, wrong: r.wrong, id: "rg-grid", interactive: true });
  h += legend(nm, null, acts) + '<p class="fine">赤枠のマスが間違い。タップでそのハンドの正解頻度を確認できます。</p>';
  if (rg.sel) {
    const fr = sp.hands[rg.sel];
    h += '<div class="sel-hand"><b>' + rg.sel + "</b>" + mixBar(fr) + legend(nm, fr, acts) + "</div>";
  }
  h += '<div class="btns"><button class="next" data-cmd="paint-again">もう一度塗る</button></div></div>';
  return h;
}
