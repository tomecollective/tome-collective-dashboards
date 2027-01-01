/* ---------- The secret cards: one stained glass window a season, five cities in one picture. Drawn in the same 250 x 350 card space. ----------
   Every shape is cut into panes: pane() is one piece of glass, cutGlass() trims a set of panes to a shape and runs the lead around it. */
const LEAD = "#0E161D";
const pane = (d, c, w = 3) => `<path d="${d}" fill="${c}"/><path d="${d}" fill="url(#sheen)" stroke="${LEAD}" stroke-width="${w}" stroke-linejoin="round"/>`;
const cutGlass = (shape, panes, w = 3) => { const u = "gl" + ++uid; return `<clipPath id="${u}"><path d="${shape}"/></clipPath><g clip-path="url(#${u})">${panes.map(([d, c]) => pane(d, c, w)).join("")}</g><path d="${shape}" fill="none" stroke="${LEAD}" stroke-width="${w * 1.5}" stroke-linejoin="round"/>`; };
const came = (d, c, w, lead = 6) => L(d, LEAD, w + lead) + L(d, c, w); // a narrow piece of glass with lead on both sides
const setGlass = (x, y, k, s, a = 0) => T(`translate(${x} ${y}) rotate(${a} ${100 * k} ${100 * k}) scale(${k})`, s);

/* The light: panes fanning out from the ball, gold at the middle and deep blue at the edge, with green ground below. */
function fanGlass(seed, cx, cy, y1, ground) {
  const r = seeded(seed), N = 16, R = [0, 38, 62, 86, 112, 146, 300], sky = [["#FFF3B0", "#FFE88A"], ["#FFD45C", "#FFC23D"], ["#FF9D4D", "#FF7F5C", "#FFB04A"], ["#F0568C", "#D9479B", "#F2708F"], ["#8E4FD6", "#6E49D9", "#A653CC"], ["#3567DE", "#2A50C4", "#3E86E8"]], land = ["#1FA37A", "#168A7C", "#35B76B", "#127567", "#5CC46A"];
  const pt = R.map((q, i) => Array.from({ length: N }, (_, j) => { const a = (j + (i % 2) * .5 + (r() - .5) * .36) / N * 6.2832, m = q * (1 + (r() - .5) * .12); return [cx + m * Math.cos(a), cy + m * Math.sin(a)]; })), p = ([x, y]) => x.toFixed(1) + " " + y.toFixed(1);
  let s = "";
  for (let i = 0; i < 6; i++) for (let j = 0; j < N; j++) { const k = (j + 1) % N, q = i % 2 ? [pt[i][j], pt[i + 1][k], pt[i][k]] : [pt[i][j], pt[i + 1][j], pt[i][k]], t = i % 2 ? [pt[i][j], pt[i + 1][j], pt[i + 1][k]] : [pt[i][k], pt[i + 1][j], pt[i + 1][k]];
    for (const v of i ? [q, t] : [t]) { const y = (v[0][1] + v[1][1] + v[2][1]) / 3, set = y > ground ? land : sky[i]; if (v.every(z => z[1] > y1) || v.every(z => z[0] < 15) || v.every(z => z[0] > 235)) { r(); continue; } s += pane(`M${v.map(p).join("L")}Z`, set[Math.floor(r() * set.length)], 2.2); } }
  return s;
}
/* The border of small panes, and the dark plate the title sits on. */
const edgeGlass = (y1, cols) => { let s = ""; const w = 202 / 11, h = (y1 - 33) / 12, bit = (x, y, a, b, n) => pane(`M${x.toFixed(1)} ${y.toFixed(1)}h${a.toFixed(1)}v${b.toFixed(1)}h-${a.toFixed(1)}Z`, cols[n % cols.length], 2.2);
  for (let i = 0; i < 11; i++) s += bit(24 + i * w, 15, w, 9, i + 1) + bit(24 + i * w, y1 - 9, w, 9, i + 1); for (let i = 0; i < 12; i++) s += bit(15, 24 + i * h, 9, h, i) + bit(226, 24 + i * h, 9, h, i);
  return s + [[15, 15], [226, 15], [15, y1 - 9], [226, y1 - 9]].map(([x, y]) => pane(`M${x} ${y}h9v9h-9Z`, "#FFE9A8", 2.2)).join(""); };
const titleGlass = (y, cols) => [0, 1, 2, 3].map(i => pane(`M${15 + i * 55} ${y}h55V336h-55Z`, cols[i % cols.length], 2.2)).join("");

const GLASS = {
  bos: () => { const g = ["#2FBF5B", "#7FE07A", "#23A24E", "#98E88A"]; return [45, 135, 225, 315].map((a, i) => T(`rotate(${a} 100 88)`, cutGlass("M100 88 Q62 66 66 34 Q72 12 100 26 Q128 12 134 34 Q138 66 100 88Z", [["M50 0H100V90H50Z", g[i % 2 * 2]], ["M100 0H150V90H100Z", g[i % 2 * 2 + 1]], ["M50 50L100 26L100 62Z", g[3]]], 5))).join("") + E(100, 88, 9, 9, "#FFE27A", 5); },
  bkn: () => cutGlass("M34 14H166V106H34Z", [["M34 14H78V60H34Z", "#DDF3FF"], ["M78 14H122V40H78Z", "#FFFFFF"], ["M122 14H166V60H122Z", "#CBEAFB"], ["M34 60H78V106H34Z", "#BFE3F8"], ["M78 40H122V106H78Z", "#F4FBFF"], ["M122 60H166V106H122Z", "#E4F5FF"]], 4) + L("M70 92V42H130V92", "#E8432E", 5)
    + L("M58 112 L74 182M78 118 L88 186M100 120V188M122 118 L112 186M142 112 L126 182M60 124 L88 186M82 120 L126 176M118 120 L74 176M140 124 L112 186M64 142 H136M70 162H130", LEAD, 10) + L("M58 112 L74 182M78 118 L88 186M100 120V188M122 118 L112 186M142 112 L126 182M60 124 L88 186M82 120 L126 176M118 120 L74 176M140 124 L112 186M64 142 H136M70 162H130", "#FFFFFF", 4.500)
    + ball(100, 80, 29, "#FF9A2E", .8) + L("M52 112Q100 134 148 112", LEAD, 15) + L("M52 112Q100 134 148 112", "#FF5A36", 7),
  nyc: () => came("M100 56 Q98 34 108 20", "#8A5A2C", 6) + cutGlass("M104 46 Q112 16 158 16 Q150 54 104 46Z", [["M100 50L160 12H100Z", "#8EE06A"], ["M100 50L160 12V60H100Z", "#35B04A"]], 5)
    + cutGlass("M100 58 Q70 38 42 56 Q16 80 28 128 Q42 182 78 186 Q92 186 100 180 Q108 186 122 186 Q158 182 172 128 Q184 80 158 56 Q130 38 100 58Z", [["M0 30H64Q38 90 62 200H0Z", "#C4152F"], ["M64 30H100V122H48Q48 76 64 30Z", "#FF5A5F"], ["M48 122H100V200H62Q50 160 48 122Z", "#E62E40"], ["M100 30H138Q154 80 152 122H100Z", "#F0384A"], ["M100 122H152Q150 160 138 200H100Z", "#FF6B62"], ["M138 30H200V200H138Q166 110 138 30Z", "#A80F2C"], ["M36 92Q34 68 56 62Q54 84 50 104Z", "#FFC2B8"]], 5),
  phi: () => came("M100 168V180", "#8A5A2C", 6) + E(100, 184, 13, 11, "#F2A63B") + cutGlass("M28 16H172V42H28Z", [["M28 16H76V42H28Z", "#8A4B22"], ["M76 16H124V42H76Z", "#B0672E"], ["M124 16H172V42H124Z", "#7A3F1C"]], 5) + cutGlass("M84 40H116V58H84Z", [["M84 40H116V58H84Z", "#D9822B"]], 5)
    + cutGlass("M58 74 Q62 54 100 54 Q138 54 142 74 Q146 128 170 152 Q178 170 160 172 H40 Q22 170 30 152 Q54 128 58 74Z", [["M20 50H100V90L20 84Z", "#FFD27A"], ["M100 50H180V84L100 90Z", "#F2A63B"], ["M20 84L84 89L70 156L20 150Z", "#FFB84A"], ["M84 89H118L128 158H70Z", "#FFE09A"], ["M118 89L180 84V150L128 158Z", "#D9822B"], ["M20 150L74 156V180H20Z", "#E0882C"], ["M74 156H128V180H74Z", "#FFC765"], ["M128 158L180 150V180H128Z", "#B8651E"]], 5) + L("M110 172 L102 152 L113 138 L102 122 L111 104", LEAD, 8),
  tor: () => came("M84 130 L70 154 L82 176 H100", "#1E8E66", 13) + cutGlass("M4 78 Q30 112 66 98 Q96 84 118 96 L134 74 Q130 38 160 34 Q194 36 196 56 L194 62 L164 70 Q156 88 150 110 Q140 142 108 146 Q66 150 40 128 Q14 112 4 78Z", [["M0 60H34L30 140H0Z", "#1E9E6C"], ["M34 60H64L66 150H30Z", "#4CCB74"], ["M64 60H96L100 150H66Z", "#27AE6B"], ["M96 60H122L134 150H100Z", "#6BDB7C"], ["M118 96L134 74L164 88L154 150H134Z", "#2FB970"], ["M120 20H162V72L158 92L134 78Z", "#7BE388"], ["M162 20H200V64L162 72Z", "#3CC274"]], 5)
    + cutGlass("M160 68 L192 73 Q190 86 176 88 Q160 86 153 79Z", [["M150 60H196V92H150Z", "#2FB970"]], 4) + cutGlass("M150 108 Q138 138 108 141 Q80 144 58 132 Q92 130 118 116 Q138 104 142 84 Q152 90 150 108Z", [["M50 80H110V150H50Z", "#FFF0A0"], ["M110 80H160V150H110Z", "#FFE27A"]], 4)
    + L("M162 69 L193 65", LEAD, 6) + L("M166 70L171 76L176 69L181 76L186 68", "#FFFFFF", 3) + E(156, 51, 8, 9, "#FFE04A", 4) + E(159, 51, 2.5, 5.5, LEAD, 0) + [[22, 97], [45, 104], [70, 99], [96, 92]].map(([x, y]) => P(`M${x - 11} ${y + 1}L${x + 1} ${y - 17}L${x + 11} ${y - 1}Z`, "#FF8A3C", 4)).join("")
    + came("M138 112 L160 120 L154 134", "#6BDB7C", 7) + came("M106 132 Q124 144 112 158 L122 176 H140", "#4CCB74", 13),
};

const WINDOW = {
  x1: () => `<rect width="250" height="350" fill="${LEAD}"/>` + fanGlass("atlantic", 125, 82, 272, 205) + glow(125, 82, 90, "gw", .55) + came("M200 128Q214 176 186 226", "#23A24E", 6) + setGlass(51, 22, .74, GLASS.bkn()) + setGlass(8, 46, .47, GLASS.phi(), 7) + setGlass(148, 66, .5, GLASS.bos(), 8)
    + setGlass(13, 164, .56, GLASS.nyc(), -5) + T("translate(234 146) scale(-.66 .66)", GLASS.tor()) + edgeGlass(272, ["#D41F3F", "#FFB515", "#1670C9"]) + titleGlass(272, ["#0C4F48", "#0F6152"]),
};
