// Oval poker table: six seats around a felt, bets in front of players, board and pot in the middle.
import { POS } from "./range.js";
import { tableOf } from "./spot.js";
import { esc, cardHTML } from "./dom.js";

// Clockwise from the hero (bottom centre), in % of the table box.
export const SEAT = [[50, 92], [11, 70], [11, 25], [50, 6], [89, 25], [89, 70]];
export const BET = [[50, 58], [27, 62], [27, 26], [50, 19], [73, 26], [73, 62]];
export const DEALER = [[31, 79], [22, 56], [15, 39], [63, 13], [85, 39], [78, 56]];
export const CENTER = [50, 42];

const fmt = (x) => String(Math.round(x * 10) / 10);
const at = ([x, y]) => "left:" + x + "%;top:" + y + "%";

export function chips(amount) {
  // A few stacked chips; colour by size so big bets read differently from blinds.
  const col = amount >= 20 ? "var(--chip-big)" : amount >= 5 ? "var(--chip-mid)" : amount >= 2 ? "var(--chip-sm)" : "var(--chip-xs)";
  const n = amount >= 20 ? 4 : amount >= 5 ? 3 : amount >= 2 ? 2 : 1;
  let h = '<span class="chips-stack" style="--chip:' + col + '">';
  for (let i = 0; i < n; i++) h += '<i style="bottom:' + i * 3 + 'px"></i>';
  return h + "</span>";
}

function tagClass(tag) {
  if (/RAISE|3BET|4BET|BET/.test(tag)) return "t-raise";
  if (/CALL|LIMP|CHECK/.test(tag)) return "t-call";
  return "";
}

/** Render the table for a spot and the hero's two cards. `note` is shown under the hero's cards. */
export function tableHTML(sp, cards, note) {
  const t = tableOf(sp);
  const hi = POS.indexOf(sp.hero);
  const total = t.mid + t.seats.reduce((a, s) => a + s.bet, 0);
  let h = '<div class="ptable" role="img" aria-label="' + esc(sp.label) + '">';
  h += '<div class="rail"><div class="cloth"><span class="cloth-mark">6-MAX · 100BB</span></div></div>';

  // Pot and board
  h += '<div class="pot" style="' + at([CENTER[0], sp.fixed && t.board.length ? 29 : 37]) + '">' + (t.mid > 0 ? chips(t.mid) : "") + "<span>ポット <b>" + fmt(total) + "</b>bb</span></div>";
  if (t.board.length) {
    h += '<div class="board" style="' + at([CENTER[0], 42]) + '">';
    for (let i = 0; i < 5; i++) h += t.board[i] ? '<div class="bcard">' + cardHTML(t.board[i]) + "</div>" : '<div class="bslot"></div>';
    h += "</div>";
  }

  t.seats.forEach((s, i) => {
    const slot = (i - hi + 6) % 6;
    const [sx, sy] = SEAT[slot];
    if (slot !== 0) {
      h += '<div class="seat2 ' + s.state + '" style="' + at([sx, sy]) + '">';
      if (s.state === "in") h += '<div class="backs"><i></i><i></i></div>';
      if (s.tag && s.state !== "fold") h += '<span class="atag ' + tagClass(s.tag) + '">' + esc(s.tag) + "</span>";
      h += '<div class="plate"><b>' + s.pos + "</b><span>" + (s.state === "fold" ? "FOLD" : fmt(s.stack)) + "</span></div></div>";
    }
    if (s.bet > 0) h += '<div class="bet" style="' + at(BET[slot]) + '">' + chips(s.bet) + "<span>" + fmt(s.bet) + "</span></div>";
    if (s.pos === "BTN") h += '<div class="dealer" style="' + at(DEALER[slot]) + '">D</div>';
  });

  // Hero
  const me = t.seats[hi];
  h += '<div class="hero-cards">' + cards.map(cardHTML).join("") + "</div>";
  h += '<div class="hero-plate"><b>' + me.pos + "</b><span>" + fmt(me.stack) + "bb</span>" + (note ? "<em>" + esc(note) + "</em>" : "") + "</div>";
  return h + "</div>";
}
