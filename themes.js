// Themed modes: a narrow set of hand-authored situations around one hard decision,
// with the handful of principles that decide it. Scenarios opt in with "theme": [id].

export const THEMES = [
  {
    id: "3bp-cb",
    name: "3betポットのCベット",
    short: "3bet後のc-betを打つ・受ける",
    principles: [
      "3betポットはSPR（残りスタック ÷ ポット）が約4〜5と低い。小さいベットでも、3回打てばオールインに届く。",
      "3betした側のレンジは強い（AA・KK・AK）。AやKの高いボード、乾いたボードでは、小さく高頻度で打つ。",
      "T97・875のような中くらいの連続ボードは、コールした側（スーテッドコネクター・中くらいのペア）に当たる。3betした側でもチェックを増やす。",
      "ポジションがないと、同じボードでもベットの効果は下がる。",
      "受ける側は、相手が小さく広く打ってくるぶん、ペアやドローで降りすぎない。",
    ],
  },
  {
    id: "bluffcatch",
    name: "リバーのブラフキャッチ",
    short: "ブラフにだけ勝つ手で守るか降りるか",
    principles: [
      "ブラフキャッチャー＝相手のブラフにしか勝てない手。レイズはせず、コールかフォールドで考える。",
      "必要勝率 ＝ コール額 ÷（ポット＋相手のベット＋コール額）。ベットが大きいほど高くなる。",
      "降りすぎると、相手はどんな2枚でもブラフで利益が出る。小さいベットほど広く守る。",
      "ターンでチェックした相手のリバーベットは、強い手が減ってブラフが増えやすい。",
      "ブロッカー：相手の強い手を消すカードを持っていればコール寄り、相手のブラフを消すカードを持っていればフォールド寄り。",
      "リバーのチェックレイズやオールインは、強い手に偏りやすい。",
    ],
  },
];

export const THEME_PREFIX = "theme:";
export const themeOf = (filter) => (filter && filter.startsWith(THEME_PREFIX) ? THEMES.find((t) => THEME_PREFIX + t.id === filter) || null : null);
export const inTheme = (sp, id) => !!(sp.theme && sp.theme.includes(id));
