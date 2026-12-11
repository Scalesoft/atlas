// The mark of Atlas 5.4 „Woven Wolfberry“ (prototype): the growth of a wolfberry (goji) drawn as a blueprint, as if an engine designer drew
// a diagram for a biology textbook. Two steps of the chart are in view at a time: an arrow grows to a new box, the box shows its editing
// handles and the state of the box before it moves on in place (bud → flower → green berry → ripe berry in section); then the chart
// moves on and the older box leaves. Hairlines in one blue, construction axes, balloons with the step numbers, ports on the arrows,
// dimensions; the ripe berry is told by its hatching and seeds, not by colour. At the end a sheen and a few glints. Not a body of
// revolution, so it has a generator of its own like vanilla-mark.mjs; the `wm-*` classes, the namespacing by the mark's id and
// reduced motion follow wireframe-mark.mjs. Regenerate with
//   node tooling/brand/wolfberry-mark.mjs     (assets/brand/wolfberry.svg, wolfberry-icon.svg and the gallery variants in
//                                             components/dev/assets/wolfberry-mark)
// The drawing (`steps`) is the hero on the splash; the small places show the product, the twig of `diagram` (wolfberry-icon.svg).
//
// Colour never animates (tooling/release-notes.test.mjs allows only transform, opacity and stroke-dashoffset): every stage is a layer of
// its own that comes and goes, and the chart moves by transform. Every rule's resting state is the finished mark (the last two steps), so
// `prefers-reduced-motion` or a `[data-still]` ancestor stops every animation and only fades the finished mark in (160 ms).
// Variants (s); `steps` is the default:
//   steps    0 box 1 with a bud · 0.45 arrow, box 2: the bud opens into a flower · 1.8 the chart moves on, box 1 leaves · 2.35 box 3:
//            the flower sets a green berry · 3.7 moves on · 4.25 box 4: the berry ripens, shown in section · 5.45 sheen, 5.7–6.4 glints;
//   cycle    the previous round: three coloured boxes in a loop (violet flower, green and red berry), arrows with leaves;
//   diagram  the first proposal: a top-down flowchart that turns into a twig of four berries.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const f = (n) => Number(n.toFixed(2));
const path = (pts) => "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L");
const add = ([a, b], [c, d], k = 1) => [a + c * k, b + d * k];
const range = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);

// The main shoot: a quadratic from the cut end (left) to the tip, sagging under the berries.
const SHOOT = [[7, 22], [30, 30], [54, 17]];
const shoot = (s) => [0, 1].map((k) => (1 - s) ** 2 * SHOOT[0][k] + 2 * s * (1 - s) * SHOOT[1][k] + s * s * SHOOT[2][k]);
const shootPts = (from, to) => range(from, to, Math.max(2, Math.round((to - from) * 48))).map(shoot);
const ROOT = SHOOT[0];

// A berry: an oval a little pointed at the bottom, hanging from `top`, turned `tilt` degrees. Wolfberries are longer than wide.
function berryOf(top, tilt, rx = 3.3, ry = 5.6) {
  const a = tilt * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const turn = ([x, y]) => [top[0] + x * c - y * s, top[1] + x * s + y * c];
  const outline = path(range(0, Math.PI * 2, 48).map((t) => { const y = -Math.cos(t) * ry; return turn([Math.sin(t) * rx, ry + (y > 0 ? y * 1.1 : y)]); })) + "Z";
  // One meridian, as the wireframe marks have, and a highlight on the upper left.
  const meridian = path(range(0.12, Math.PI - 0.1, 20).map((t) => { const y = -Math.cos(t) * ry; return turn([Math.sin(t) * rx * 0.38, ry + (y > 0 ? y * 1.1 : y)]); }));
  const highlight = path(range(-2.45, -1.75, 10).map((t) => turn([Math.cos(t) * rx * 0.62, ry + Math.sin(t) * ry * 0.62])));
  // The calyx: two small sepals over the top, where the arrowhead of the edge pointed.
  const calyx = `M${f(turn([-2, -0.6])[0])} ${f(turn([-2, -0.6])[1])}Q${f(turn([-0.6, 0.9])[0])} ${f(turn([-0.6, 0.9])[1])} ${f(top[0])} ${f(top[1])}Q${f(turn([0.6, 0.9])[0])} ${f(turn([0.6, 0.9])[1])} ${f(turn([2, -0.6])[0])} ${f(turn([2, -0.6])[1])}`;
  const centre = turn([0, ry]);
  return { top, centre, outline, meridian, highlight, calyx, bottom: turn([0, ry * 2.1]) };
}

// The tree: three attachments on the shoot, the middle one forks (the decision) into two berries.
const A1 = shoot(0.2), A2 = shoot(0.46), A3 = shoot(0.77), FORK = [29.4, 30.2];
const BERRIES = [
  { ...berryOf([15.6, 33.5], 6), pedicel: [A1, [15.4, 27.6], [15.6, 33.5]], via: [] },
  { ...berryOf([24.6, 39.4], 9), pedicel: [FORK, [25.6, 34.2], [24.6, 39.4]], via: [A2] },
  { ...berryOf([35, 36.4], -10), pedicel: [FORK, [34.2, 32.2], [35, 36.4]], via: [A2] },
  { ...berryOf([46.2, 31], -12), pedicel: [A3, [46, 25.6], [46.2, 31]], via: [] },
];
const curve = ([p0, p1, p2]) => `M${f(p0[0])} ${f(p0[1])}Q${f(p1[0])} ${f(p1[1])} ${f(p2[0])} ${f(p2[1])}`;
const STALK = curve([A2, [29.6, 26.6], FORK]);
const SHOOT_D = curve(SHOOT);
// Each berry's way from the root, for the ripening light: along the shoot to its attachment, (down the stalk,) down its pedicel.
const quadPts = ([p0, p1, p2]) => range(0, 1, 16).map((t) => [0, 1].map((k) => (1 - t) ** 2 * p0[k] + 2 * t * (1 - t) * p1[k] + t * t * p2[k]));
BERRIES.forEach((b, i) => { b.route = path([...shootPts(0, [0.2, 0.46, 0.46, 0.77][i]), ...(b.via.length ? quadPts([A2, [29.6, 26.6], FORK]) : []), ...quadPts(b.pedicel)]); });

// Goji leaves: narrow lances from the shoot, with a rib; Bloom's lens shape.
const lens = ([cx, cy], deg, length, w) => {
  const a = deg * Math.PI / 180, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], tip = add([cx, cy], d, length);
  const c1 = add(add([cx, cy], d, length * 0.42), n, w), c2 = add(add([cx, cy], d, length * 0.42), n, -w);
  return { d: `M${f(cx)} ${f(cy)}Q${f(c1[0])} ${f(c1[1])} ${f(tip[0])} ${f(tip[1])}Q${f(c2[0])} ${f(c2[1])} ${f(cx)} ${f(cy)}Z`,
    rib: `M${f(cx + d[0] * 1.2)} ${f(cy + d[1] * 1.2)}L${f(cx + d[0] * length * 0.78)} ${f(cy + d[1] * length * 0.78)}`, origin: [cx, cy] };
};
const LEAVES = [lens(shoot(0.33), -118, 13, 2.7), lens(shoot(0.6), -74, 15, 3), lens(shoot(0.98), -38, 9.5, 2.2)];

// The diagram the twig is woven from: the root node at the cut end, a bus along the shoot, a diamond where the shoot forks, and a
// rounded node with an arrowhead where each berry hangs. Orthogonal edges, as a flowchart draws them.
const NODE = { w: 7.4, h: 10.4, r: 2 };
const nodeRect = ({ centre: [x, y] }) => `M${f(x - NODE.w / 2 + NODE.r)} ${f(y - NODE.h / 2)}H${f(x + NODE.w / 2 - NODE.r)}Q${f(x + NODE.w / 2)} ${f(y - NODE.h / 2)} ${f(x + NODE.w / 2)} ${f(y - NODE.h / 2 + NODE.r)}V${f(y + NODE.h / 2 - NODE.r)}Q${f(x + NODE.w / 2)} ${f(y + NODE.h / 2)} ${f(x + NODE.w / 2 - NODE.r)} ${f(y + NODE.h / 2)}H${f(x - NODE.w / 2 + NODE.r)}Q${f(x - NODE.w / 2)} ${f(y + NODE.h / 2)} ${f(x - NODE.w / 2)} ${f(y + NODE.h / 2 - NODE.r)}V${f(y - NODE.h / 2 + NODE.r)}Q${f(x - NODE.w / 2)} ${f(y - NODE.h / 2)} ${f(x - NODE.w / 2 + NODE.r)} ${f(y - NODE.h / 2)}Z`;
const ROOT_NODE = `M${ROOT[0] - 3.4} ${ROOT[1] - 3}h6.8v6h-6.8Z`;
const BUS_Y = 22;
const DIAMOND = [FORK[0], 27.4];
const diamond = ([x, y], r = 2.6) => `M${f(x)} ${f(y - r)}L${f(x + r)} ${f(y)}L${f(x)} ${f(y + r)}L${f(x - r)} ${f(y)}Z`;
const arrow = ([x, y]) => `M${f(x - 1.5)} ${f(y - 1.9)}L${f(x)} ${f(y)}L${f(x + 1.5)} ${f(y - 1.9)}`;
const nodeTop = (b) => b.centre[1] - NODE.h / 2;
const EDGES = [
  `M${ROOT[0] + 3.4} ${BUS_Y}H${f(A3[0])}`,
  ...BERRIES.map((b, i) => i === 1 || i === 2
    ? `M${f(DIAMOND[0])} ${f(DIAMOND[1] + 2.6)}V${f(DIAMOND[1] + 4.4)}H${f(b.centre[0])}V${f(nodeTop(b) - 0.4)}`
    : `M${f(b.centre[0])} ${BUS_Y}V${f(nodeTop(b) - 0.4)}`),
  `M${f(DIAMOND[0])} ${BUS_Y}V${f(DIAMOND[1] - 2.6)}`,
];

const RAINBOW = ["#7058de", "#4c78e5", "#159daa"];
const BERRY = ["#f07a3c", "#e2483f", "#c42a4a"];
const E_OUT = "var(--atlas-ease-out,cubic-bezier(.22,1,.36,1))", E_INOUT = "var(--atlas-ease-inout,cubic-bezier(.65,0,.35,1))";
const E_TRAVEL = "var(--atlas-ease-travel,cubic-bezier(.3,.2,.1,1))", E_POP = "cubic-bezier(.34,1.56,.64,1)";
const GREEN = ["#6fd39a", "#2a9a62"], VIOLET = "#7d5ce6", GOLD = "#e9b23a";
const VARIANTS = ["steps", "cycle", "diagram"];

const line = (cls, d, extra = "") => `<path class="wm-line ${cls}" pathLength="100" d="${d}"${extra}/>`;
// Gradients are referenced from attributes, never from the stylesheet (see vanilla-mark.mjs: every copy of a mark on a page shares one stylesheet).
const BL = ' stroke="url(#wm-bloom)"';

// ---- The cells: a flowchart whose boxes keep their place while what is in them grows from flower to fruit.
const CELL = 17, CELL_R = 4;
const LAYOUTS = {
  // A loop of three: the flower at the top, the young berry bottom right, the ripe one bottom left; the third arrow closes the loop.
  cycle: { cells: [[32, 14], [49, 45], [15, 45]], arrows: [[[40.5, 14], [49.5, 14], [49, 36.5]], [[40.5, 45.5], [32, 53.5], [23.5, 45.5]], [[15, 36.5], [14.5, 14], [23.5, 14]]] },
};
const cellRect = ([x, y]) => { const h = CELL / 2, r = CELL_R; return `M${x - h + r} ${y - h}H${x + h - r}Q${x + h} ${y - h} ${x + h} ${y - h + r}V${y + h - r}Q${x + h} ${y + h} ${x + h - r} ${y + h}H${x - h + r}Q${x - h} ${y + h} ${x - h} ${y + h - r}V${y - h + r}Q${x - h} ${y - h} ${x - h + r} ${y - h}Z`; };
// What a box can hold, drawn around its centre (0, 0). The gradients of the berries are in these local coordinates.
const FLOWER = range(0, 4, 4).map((k) => lens([0, 0], -90 + 72 * k, 7.2, 2.7));
const GREEN_BERRY = berryOf([0, -4.6], 0, 2.5, 4.1), RIPE_BERRY = berryOf([0, -6], 0, 3.25, 5.3);
const CONTENT = {
  bud: `<path class="wm-bud" d="M0 -4.4C2.7 -1.8 2.5 1.8 0 3C-2.5 1.8 -2.7 -1.8 0 -4.4Z" fill="${VIOLET}" stroke="${VIOLET}"/>${line("wm-sepal", "M-2.4 1.6Q-1 4.2 0 4.6Q1 4.2 2.4 1.6", BL)}`,
  flower: `${FLOWER.map((p) => `<path class="wm-petal" d="${p.d}" fill="${VIOLET}" stroke="${VIOLET}"/>${line("wm-vein", p.rib)}`).join("")}<circle class="wm-heart" r="1.6" fill="${GOLD}"/>`,
  green: `<path class="wm-flesh" d="${GREEN_BERRY.outline}" fill="url(#wm-green)" stroke="url(#wm-green)"/>${line("wm-mer-r", GREEN_BERRY.meridian)}${line("wm-calyx", GREEN_BERRY.calyx, BL)}`,
  ripe: `<path class="wm-flesh" d="${RIPE_BERRY.outline}" fill="url(#wm-berry-l)" stroke="url(#wm-berry-l)"/>${line("wm-mer-r", RIPE_BERRY.meridian)}${line("wm-light", RIPE_BERRY.highlight)}${line("wm-calyx", RIPE_BERRY.calyx, BL)}`,
};
// Each box moves the state of the one before on, in place: [what, appears at, goes at (none: stays)].
const STAGES = [[["bud", 0.25, 0.7], ["flower", 0.65]], [["flower", 1.65, 2.05], ["green", 2.05]], [["green", 2.95, 3.3], ["ripe", 3.25]]];
const CELL_AT = [0, 1.45, 2.7], ARROW_AT = [1.05, 2.3, 3.5];
// An arrow: the curve trimmed at both ends, a chevron at its tip, and a leaf on its outer side.
function arrowOf([p0, p1, p2], centre) {
  const unit = ([x, y]) => { const l = Math.hypot(x, y); return [x / l, y / l]; };
  const t0 = unit([p1[0] - p0[0], p1[1] - p0[1]]), t2 = unit([p2[0] - p1[0], p2[1] - p1[1]]);
  const a = add(p0, t0, 1), tip = add(p2, t2, -1.1), mid = [0, 1].map((k) => 0.25 * a[k] + 0.5 * p1[k] + 0.25 * tip[k]);
  const n = [-t2[1], t2[0]], back = add(tip, t2, -2.1);
  const out = unit([mid[0] - centre[0], mid[1] - centre[1]]);
  return { d: curve([a, p1, tip]), head: path([add(back, n, 1.7), tip, add(back, n, -1.7)]), tip,
    leaf: lens(mid, Math.atan2(out[1], out[0]) * 180 / Math.PI - 25, 6.8, 1.8) };
}

function cellsOf(layoutName) {
  const { cells, arrows: routes } = LAYOUTS[layoutName];
  const centre = [0, 1].map((k) => cells.reduce((sum, c) => sum + c[k], 0) / cells.length);
  const arrows = routes.map((r) => arrowOf(r, centre));
  const at = ([x, y]) => `translate(${x} ${y})`;
  const stage = ([kind, appear, gone], i, j) => `<g class="wm-in wm-in-${kind}" style="animation-delay:${appear}s"><g class="wm-out wm-out-${kind}${gone == null ? " wm-stays" : ""}"${gone == null ? "" : ` style="animation-delay:${gone}s"`}>${CONTENT[kind]}</g></g>`;
  const finals = STAGES.map((list) => list.at(-1)[0]);
  const ripe = cells[2], flower = cells[0];
  const stars = [[ripe[0] - 1.6, ripe[1] - 2.4, 2.6, 4.05], [ripe[0] + 8, ripe[1] - 8.2, 2, 4.3], [flower[0] + 4.6, flower[1] - 4.4, 2.2, 4.5], [cells[1][0] - 1.2, cells[1][1] - 1.4, 1.7, 4.7]];
  const star = ([x, y, r, t]) => `<path class="wm-star" d="M${f(x)} ${f(y - r)}Q${f(x + r * 0.16)} ${f(y - r * 0.16)} ${f(x + r)} ${f(y)}Q${f(x + r * 0.16)} ${f(y + r * 0.16)} ${f(x)} ${f(y + r)}Q${f(x - r * 0.16)} ${f(y + r * 0.16)} ${f(x - r)} ${f(y)}Q${f(x - r * 0.16)} ${f(y - r * 0.16)} ${f(x)} ${f(y - r)}Z" style="animation-delay:${t}s"/>`;
  const sheenAt = 3.85;
  const body = `${cells.map((c, i) => line("wm-cell wm-draw", cellRect(c), `${BL} fill="url(#wm-bloom)" style="animation-delay:${CELL_AT[i]}s"`)).join("\n")}
${arrows.map((a, i) => `${line("wm-edge wm-draw", a.d, `${BL} style="animation-delay:${ARROW_AT[i]}s"`)}${line("wm-run", a.d, ` style="animation-delay:${ARROW_AT[i]}s"`)}
${line("wm-tip", a.head, `${BL} style="animation-delay:${f(ARROW_AT[i] + 0.42)}s"`)}
<g class="wm-leaf" style="transform-origin:${f(a.leaf.origin[0])}px ${f(a.leaf.origin[1])}px;animation-delay:${f(ARROW_AT[i] + 0.25)}s">${line("wm-blade", a.leaf.d, `${BL} fill="${RAINBOW[2]}"`)}${line("wm-rib", a.leaf.rib, BL)}</g>`).join("\n")}
${cells.map((c, i) => `<g transform="${at(c)}">${STAGES[i].map((s, j) => stage(s, i, j)).join("")}</g>`).join("\n")}
<g mask="url(#wm-sheen-wide)" class="wm-glow">${cells.map((c, i) => `<g transform="${at(c)}">${CONTENT[finals[i]]}</g>`).join("")}</g>
<g mask="url(#wm-sheen-narrow)">${cells.map((c, i) => `<g transform="${at(c)}" class="wm-gloss-f">${CONTENT[finals[i]]}</g>`).join("")}${cells.map((c) => line("wm-gloss-s", cellRect(c))).join("")}${arrows.map((a) => line("wm-gloss-s", a.d)).join("")}</g>
${stars.map(star).join("\n")}`;
  const css = `.wm .wm-draw{stroke-dasharray:100;animation:kf-ink .55s ${E_OUT} both}
.wm .wm-cell{stroke-width:1.35;fill-opacity:.06}[data-mode="dark"] .wm .wm-cell{fill-opacity:.1}
.wm .wm-edge{stroke-width:1.5;animation-timing-function:${E_TRAVEL}}
.wm .wm-tip{stroke-width:1.5;transform-box:fill-box;transform-origin:center;animation:kf-pop .4s ${E_POP} both}
.wm .wm-run{stroke:#fff;stroke-width:1.6;stroke-dasharray:3 200;stroke-dashoffset:-103;opacity:0;filter:drop-shadow(0 0 .7px #fff);animation:kf-run .55s ${E_TRAVEL} both}
@keyframes kf-run{0%{stroke-dashoffset:3;opacity:0}15%,80%{opacity:1}100%{stroke-dashoffset:-97;opacity:0}}
.wm .wm-leaf{animation:kf-leaf .8s ${E_POP} both}
@keyframes kf-leaf{from{transform:rotate(-30deg) scale(.1);opacity:0}}
.wm .wm-in{transform-box:fill-box;transform-origin:center;animation:kf-pop .55s ${E_POP} both}
.wm .wm-in-flower{animation:kf-bloom .8s ${E_POP} both}
.wm .wm-in-green,.wm .wm-in-ripe{transform-origin:50% 0}
.wm .wm-in-ripe{animation-duration:.65s}
.wm .wm-out{opacity:0;transform-box:fill-box;transform-origin:center;animation:kf-gone .3s ${E_INOUT} both}
.wm .wm-out.wm-stays{opacity:1;animation:none}
.wm .wm-out-flower{animation-name:kf-fall;animation-duration:.55s}
.wm .wm-out-bud{animation-name:kf-burst}
@keyframes kf-pop{0%{opacity:0;transform:scale(.3)}60%{opacity:1;transform:scale(1.12)}100%{opacity:1;transform:none}}
@keyframes kf-bloom{from{opacity:0;transform:rotate(-80deg) scale(.15)}}
@keyframes kf-gone{from{opacity:1}to{opacity:0}}
@keyframes kf-fall{from{opacity:1}to{opacity:0;transform:translateY(3px) rotate(36deg) scale(.55)}}
@keyframes kf-burst{from{opacity:1}to{opacity:0;transform:scale(1.5)}}
.wm .wm-bud{stroke-width:1;fill-opacity:.4}
.wm .wm-sepal{stroke-width:.9}
.wm .wm-petal{stroke-width:1;stroke-linejoin:round;fill-opacity:.42}[data-mode="dark"] .wm .wm-petal{fill-opacity:.55}
.wm .wm-vein{stroke:#fff;stroke-width:.5;stroke-opacity:.7}
.wm .wm-glow .wm-flesh,.wm .wm-glow .wm-petal{fill-opacity:1}
.wm .wm-gloss-f .wm-flesh,.wm .wm-gloss-f .wm-petal,.wm .wm-gloss-f .wm-heart{fill:#fff;fill-opacity:.55;stroke:none}.wm .wm-gloss-f .wm-line{display:none}
.wm .wm-star{fill:${GOLD};opacity:0;transform-box:fill-box;transform-origin:center;filter:drop-shadow(0 0 .8px #fff);animation:kf-twinkle .9s ${E_INOUT} both}
[data-mode="dark"] .wm .wm-star{fill:#fff;filter:drop-shadow(0 0 .9px ${GOLD})}
@keyframes kf-twinkle{0%{opacity:0;transform:scale(0) rotate(0)}45%{opacity:1;transform:scale(1) rotate(45deg)}100%{opacity:0;transform:scale(0) rotate(90deg)}}`;
  return { body, css, sheenAt, sheenFrame: "translate(32 32) rotate(-35)", reach: 40 };
}

// ---- Steps: the blueprint. Two steps of the chart are in view at a time; the chart moves on, the older box leaves, and in the box that
// came in the step plays: the state of the box before it moves on in place, while the box shows its editing handles. Monochrome lines,
// construction axes, ports on the arrows; the ripe berry is told by its hatching, not by colour.
const STEP = 34, STEP_CELL = 11, STEP_Y = 32;
// A dimension under a part: two extension lines, the dimension line between them with slash ticks, as a drawing measures.
const dimension = (x1, x2, y) => `<path class="wm-dim" d="M${x1} ${y - 3}V${y + 0.8}M${x2} ${y - 3}V${y + 0.8}M${x1} ${y}H${x2}M${x1 - 0.6} ${y + 0.6}L${x1 + 0.6} ${y - 0.6}M${x2 - 0.6} ${y + 0.6}L${x2 + 0.6} ${y - 0.6}" stroke="url(#wm-bloom-l)"/>`;
const BLL = ' stroke="url(#wm-bloom-l)"';
const BLUEPRINT = {
  bud: `${line("wm-bp", "M0 -4.4C2.7 -1.8 2.5 1.8 0 3C-2.5 1.8 -2.7 -1.8 0 -4.4Z", `${BLL} fill="url(#wm-bloom-l)"`)}${line("wm-bp wm-thin", "M0 -3V1.8", BLL)}${line("wm-bp", "M-2.4 1.6Q-1 4.2 0 4.6Q1 4.2 2.4 1.6", BLL)}`,
  flower: `${FLOWER.map((p) => `${line("wm-bp", p.d, `${BLL} fill="url(#wm-bloom-l)"`)}${line("wm-bp wm-thin", p.rib, BLL)}`).join("")}${line("wm-bp", "M-1.4 0a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0", BLL)}`,
  green: `${line("wm-bp", GREEN_BERRY.outline, `${BLL} fill="url(#wm-bloom-l)"`)}${line("wm-bp wm-thin", GREEN_BERRY.meridian, BLL)}${line("wm-bp", GREEN_BERRY.calyx, BLL)}${dimension(-2.5, 2.5, 6.2)}`,
  // The ripe berry in section: hatched flesh, the seeds left white along the core.
  ripe: `<path class="wm-hatch" d="${RIPE_BERRY.outline}" fill="url(#wm-hatch)"/>${[-3.2, -1.2, 0.8, 2.8].map((y, k) => `<ellipse class="wm-seed" cx="${k % 2 ? 0.7 : -0.7}" cy="${y}" rx=".75" ry=".55"${BLL}/>`).join("")}${line("wm-bp", RIPE_BERRY.outline, BLL)}${line("wm-bp", RIPE_BERRY.calyx, BLL)}${dimension(-3.25, 3.25, 7.4)}`,
};
const KINDS = ["bud", "flower", "green", "ripe"];
// The item numbers of the balloons, drawn as strokes (no font): 1 to 4.
const DIGITS = ["M-.5 -.9L.25 -1.5V1.5", "M-.85 -.85Q-.65 -1.5 0 -1.5Q.85 -1.5 .85 -.75Q.85 -.2 -.85 1.5H.95", "M-.8 -1.2Q-.2 -1.6 .45 -1.4Q1 -1 .55 -.35Q.25 -.05 -.15 -.05Q.95 0 .9 .75Q.8 1.5 0 1.5Q-.6 1.5 -.9 1.15", "M.45 1.5V-1.5L-.95 .65H1.05"];
// When each step starts (s): its arrow grows, its box comes, the state before it appears in it and moves on; the chart moves on
// shortly before the next step, and the box that drops out of view leaves.
const STEP_AT = [0.45, 2.35, 4.25];

function stepsOf() {
  const h = STEP_CELL, r = 3.2;
  const box = `M${-h + r} ${-h}H${h - r}Q${h} ${-h} ${h} ${-h + r}V${h - r}Q${h} ${h} ${h - r} ${h}H${-h + r}Q${-h} ${h} ${-h} ${h - r}V${-h + r}Q${-h} ${-h} ${-h + r} ${-h}Z`;
  const ticks = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => `M${sx * (h + 1.6)} ${sy * (h - 2.4)}V${sy * (h + 1.6)}H${sx * (h - 2.4)}`).join("");
  const handles = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => `<rect class="wm-handle" x="${sx * h - 1}" y="${sy * h - 1}" width="2" height="2" rx=".4"${BLL}/>`).join("");
  const stage = (kind, appear, gone) => `<g class="wm-in" style="animation-delay:${f(appear)}s"><g class="wm-out${gone == null ? " wm-stays" : ""}"${gone == null ? "" : ` style="animation-delay:${f(gone)}s"`}>${BLUEPRINT[kind]}</g></g>`;
  // Box i: drawn when its step comes (box 0 at once); box i > 0 first shows the state of box i - 1, then moves it on.
  const cell = (i) => {
    const S = i === 0 ? -0.3 : STEP_AT[i - 1], ink = S + 0.3, morph = S + 0.85;
    const content = i === 0 ? stage("bud", 0.25) : `${stage(KINDS[i - 1], S + 0.45, morph)}${stage(KINDS[i], morph)}`;
    return `${line("wm-box wm-draw", box, `${BLL} fill="url(#wm-bloom-l)" style="animation-delay:${f(Math.max(0, ink))}s"`)}
<path class="wm-axis" d="M${-h + 2.5} 0H${h - 2.5}M0 ${-h + 2.5}V${h - 2.5}"${BLL} style="animation-delay:${f(Math.max(0, ink) + 0.2)}s"/>
<path class="wm-ticks" d="${ticks}"${BLL} style="animation-delay:${f(Math.max(0, ink) + 0.15)}s"/>
<g transform="scale(1.25)">${content}</g>
<g class="wm-balloon" style="animation-delay:${f(Math.max(0, ink) + 0.25)}s"><path class="wm-leader" d="M${-h + 3.9} ${-h - 3.2}L-3.4 -4.6" stroke="url(#wm-bloom-l)"/><circle class="wm-lead-dot" cx="-3.4" cy="-4.6" r=".55" fill="url(#wm-bloom-l)"/><circle class="wm-ring" cx="${-h + 2}" cy="${-h - 5}" r="2.7" stroke="url(#wm-bloom-l)"/><path class="wm-digit" transform="translate(${-h + 2} ${-h - 5})" d="${DIGITS[i]}" stroke="url(#wm-bloom-l)"/></g>
${i === 0 ? "" : `<g class="wm-handles" style="animation-delay:${f(S + 0.35)}s">${handles}</g>`}`;
  };
  // Arrow i joins box i and box i + 1: two ports on the box edges, a straight line, a chevron.
  const arrow = (i) => {
    const S = STEP_AT[i], len = STEP - 2 * h;
    return `${line("wm-edge wm-draw", `M1.4 0H${len - 1.2}`, `${BLL} style="animation-delay:${f(S)}s"`)}${line("wm-run", `M1.4 0H${len - 1.2}`, ` style="animation-delay:${f(S)}s"`)}
<circle class="wm-port" r=".95"${BLL} style="animation-delay:${f(S)}s"/><circle class="wm-port" cx="${len}" r=".95"${BLL} style="animation-delay:${f(S + 0.38)}s"/>
${line("wm-tip", `M${len - 3.6} -1.9L${len - 1.3} 0L${len - 3.6} 1.9`, `${BLL} style="animation-delay:${f(S + 0.36)}s"`)}`;
  };
  // The older box and its arrow leave as the chart moves on; the last two stay.
  const leave = (i, inner) => i < 2 ? `<g class="wm-leave" style="animation-delay:${f(STEP_AT[i + 1] - 0.62)}s">${inner}</g>` : inner;
  const track = [0, 1, 2, 3].map((i) => `<g transform="translate(${15 + STEP * i} ${STEP_Y})">${leave(i, cell(i))}</g>
${i < 3 ? `<g transform="translate(${15 + STEP * i + h} ${STEP_Y})">${leave(i, arrow(i))}</g>` : ""}`).join("\n");
  const last = STEP_AT[2] + 0.85, sheenAt = last + 0.35;
  // The sheen crosses the two boxes that stay, where they end.
  const shine = [2, 3].map((i, k) => `<g transform="translate(${15 + STEP * k} ${STEP_Y})"><path d="${box}"/><g transform="scale(1.25)">${BLUEPRINT[KINDS[i]]}</g></g>`).join("");
  const star = ([x, y, s, t]) => `<path class="wm-star" d="M${f(x)} ${f(y - s)}Q${f(x + s * 0.16)} ${f(y - s * 0.16)} ${f(x + s)} ${f(y)}Q${f(x + s * 0.16)} ${f(y + s * 0.16)} ${f(x)} ${f(y + s)}Q${f(x - s * 0.16)} ${f(y + s * 0.16)} ${f(x - s)} ${f(y)}Q${f(x - s * 0.16)} ${f(y - s * 0.16)} ${f(x)} ${f(y - s)}Z" fill="url(#wm-bloom)" style="animation-delay:${f(t)}s"/>`;
  const stars = [[47, 27.5, 2.8, sheenAt + 0.25], [60.5, 21, 2.1, sheenAt + 0.5], [26.5, 20.5, 1.8, sheenAt + 0.7]];
  const body = `<defs><pattern id="wm-hatch" patternUnits="userSpaceOnUse" width="1.5" height="1.5" patternTransform="rotate(45)"><path d="M0 .75H1.5" stroke="${RAINBOW[1]}" stroke-width=".32"/></pattern></defs>
<g class="wm-pan1"><g class="wm-pan2">
${track}
</g></g>
<g mask="url(#wm-sheen-wide)" class="wm-haze">${shine}</g>
<g mask="url(#wm-sheen-narrow)" class="wm-gloss">${shine}</g>
${stars.map(star).join("\n")}`;
  const css = `.wm .wm-draw{stroke-dasharray:100;animation:kf-ink .5s ${E_OUT} both}
.wm .wm-box{stroke-width:.95;fill-opacity:.04}[data-mode="dark"] .wm .wm-box{fill-opacity:.09}
.wm .wm-axis{fill:none;stroke-width:.4;stroke-dasharray:1.2 1;opacity:.45;animation:kf-show .5s ${E_OUT} both}
.wm .wm-ticks{fill:none;stroke-width:.45;opacity:.55;animation:kf-show .5s ${E_OUT} both}
.wm .wm-bp{stroke-width:.68;fill-opacity:.06}.wm .wm-thin{stroke-width:.38;opacity:.75}
.wm .wm-dim{fill:none;stroke-width:.3;opacity:.8}
.wm .wm-seed{fill:#fff;stroke-width:.35}[data-mode="dark"] .wm .wm-seed{fill:#14161c}
.wm .wm-balloon{animation:kf-show .45s ${E_OUT} both}
.wm .wm-ring{fill:#fff;stroke-width:.6}[data-mode="dark"] .wm .wm-ring{fill:#14161c}
.wm .wm-leader{fill:none;stroke-width:.4}.wm .wm-digit{fill:none;stroke-width:.55;stroke-linecap:round;stroke-linejoin:round}
.wm .wm-shine{stroke:#fff;stroke-width:.7}
.wm .wm-hatch{opacity:.9}
.wm .wm-edge{stroke-width:.9;animation-timing-function:${E_TRAVEL}}
.wm .wm-tip{stroke-width:.9;transform-box:fill-box;transform-origin:center;animation:kf-pop .35s ${E_POP} both}
.wm .wm-port{fill:#fff;stroke-width:.7;transform-box:fill-box;transform-origin:center;animation:kf-pop .35s ${E_POP} both}[data-mode="dark"] .wm .wm-port{fill:#14161c}
.wm .wm-run{stroke:#fff;stroke-width:1.5;stroke-dasharray:3 200;stroke-dashoffset:-103;opacity:0;filter:drop-shadow(0 0 .7px ${RAINBOW[1]});animation:kf-run .45s ${E_TRAVEL} both}
@keyframes kf-run{0%{stroke-dashoffset:3;opacity:0}15%,80%{opacity:1}100%{stroke-dashoffset:-97;opacity:0}}
.wm .wm-handles{opacity:0;animation:kf-edit 1.2s ${E_INOUT} both}
.wm .wm-handle{fill:#fff;stroke-width:.6}[data-mode="dark"] .wm .wm-handle{fill:#14161c}
@keyframes kf-edit{0%{opacity:0}12%,82%{opacity:1}100%{opacity:0}}
.wm .wm-in{transform-box:fill-box;transform-origin:center;animation:kf-pop .5s ${E_POP} both}
.wm .wm-out{opacity:0;transform-box:fill-box;transform-origin:center;animation:kf-morph .35s ${E_INOUT} both}
.wm .wm-out.wm-stays{opacity:1;animation:none}
@keyframes kf-pop{0%{opacity:0;transform:scale(.3)}60%{opacity:1;transform:scale(1.1)}100%{opacity:1;transform:none}}
@keyframes kf-morph{from{opacity:1}to{opacity:0;transform:scale(1.35)}}
@keyframes kf-show{from{opacity:0}}
.wm .wm-pan1{transform:translateX(-${STEP}px);animation:kf-pan .62s ${E_INOUT} ${f(STEP_AT[1] - 0.55)}s both}
.wm .wm-pan2{transform:translateX(-${STEP}px);animation:kf-pan .62s ${E_INOUT} ${f(STEP_AT[2] - 0.55)}s both}
@keyframes kf-pan{from{transform:none}}
.wm .wm-leave{opacity:0;transform-box:fill-box;transform-origin:center;animation:kf-leave .55s ${E_INOUT} both}
@keyframes kf-leave{from{opacity:1;transform:none}to{opacity:0;transform:scale(.8)}}
.wm .wm-gloss path{fill:#fff;fill-opacity:.45;stroke:#fff;stroke-width:1.1}.wm .wm-gloss .wm-hatch,.wm .wm-haze .wm-hatch{display:none}
.wm .wm-haze path{fill:none;stroke:#7f9cff;stroke-width:2.2;opacity:.45}[data-mode="dark"] .wm .wm-haze{display:none}
[data-mode="dark"] .wm .wm-bl0{stop-color:#8f9dff}[data-mode="dark"] .wm .wm-bl1{stop-color:#5fb6e6}
.wm .wm-star{opacity:0;transform-box:fill-box;transform-origin:center;animation:kf-twinkle .9s ${E_INOUT} both}
[data-mode="dark"] .wm .wm-star{fill:#fff;filter:drop-shadow(0 0 .9px ${RAINBOW[1]})}
@keyframes kf-twinkle{0%{opacity:0;transform:scale(0) rotate(0)}45%{opacity:1;transform:scale(1) rotate(45deg)}100%{opacity:0;transform:scale(0) rotate(90deg)}}`;
  return { body, css, sheenAt, sheenFrame: "translate(32 32) rotate(-20)", reach: 40 };
}

// ---- The first proposal: a top-down flowchart that turns into a twig of four berries.
function twigOf() {
  const BR = "url(#wm-berry)";
  const T = { twig: 1.15, pedicel: 1.4, pop: 1.35, leaves: 1.75, ripen: 2.1, sheen: 3.3 };
  const ripeAt = BERRIES.map((_, i) => T.ripen + 0.14 * i + 0.62);
  const twig = `<g class="wm-twig">
${line("wm-shoot wm-ink", SHOOT_D, BL)}
${line("wm-stalk wm-ink", STALK, BL)}
${BERRIES.map((b, i) => line(`wm-pedicel wm-ink wm-pd${i}`, curve(b.pedicel), BL)).join("\n")}
<circle class="wm-cut" cx="${ROOT[0]}" cy="${ROOT[1]}" r="1.25" fill="url(#wm-bloom)"/>
<circle class="wm-knot" cx="${FORK[0]}" cy="${FORK[1]}" r=".95" fill="url(#wm-bloom)"/>
</g>`;
  const leaves = LEAVES.map((l, i) => `<g class="wm-leaf wm-lf${i}">${line("wm-blade", l.d, `${BL} fill="${RAINBOW[2]}"`)}${line("wm-rib", l.rib, BL)}</g>`).join("\n");
  const berries = BERRIES.map((b, i) => `<g class="wm-berry wm-b${i}">
<g class="wm-wire">${line("wm-skin", b.outline, BL)}${line("wm-mer", b.meridian, BL)}</g>
<g class="wm-ripe wm-rp${i}"><path class="wm-flesh" d="${b.outline}" fill="${BR}" stroke="${BR}"/>${line("wm-mer-r", b.meridian)}${line("wm-light", b.highlight)}</g>
${line("wm-calyx", b.calyx, BL)}
</g>`).join("\n");
  const lights = BERRIES.map((b, i) => line(`wm-run wm-ru${i}`, b.route)).join("\n");
  const nodes = BERRIES.map((b, i) => `<g class="wm-node wm-n${i}">${line("wm-box", nodeRect(b), BL)}${line("wm-arrow", arrow([b.centre[0], nodeTop(b) - 0.4]), BL)}</g>`).join("\n");
  const chart = `<g class="wm-chart">
${EDGES.map((d, i) => line(`wm-edge wm-e${i}`, d, BL)).join("\n")}
${line("wm-box wm-root", ROOT_NODE, BL)}
${line("wm-box wm-dia", diamond(DIAMOND), BL)}
${nodes}
</g>`;
  // The root, then the bus, the diamond and the drops; each node as its edge arrives.
  const edgeAt = [0.22, 0.6, 0.72, 0.84, 0.66, 0.45];
  const outline = BERRIES.map((b) => b.outline).join("");
  const body = `<g transform="translate(0 5)">
${chart}
${twig}
${leaves}
${berries}
${lights}
<g mask="url(#wm-sheen-wide)"><path class="wm-glow" d="${outline}" fill="${BR}"/></g>
<g mask="url(#wm-sheen-narrow)"><path class="wm-gloss-f" d="${outline}"/>${line("wm-gloss-s", SHOOT_D)}</g>
</g>`;
  const css = `.wm .wm-chart{opacity:0;animation:kf-out .55s ${E_INOUT} 1.2s both}
.wm .wm-chart .wm-line{stroke-dasharray:100;animation:kf-ink .55s ${E_OUT} both}
.wm .wm-root{animation-delay:0s!important}.wm .wm-dia{animation-delay:.5s!important}
${EDGES.map((_, i) => `.wm .wm-e${i}{animation-delay:${f(edgeAt[i])}s!important}`).join("\n")}
${BERRIES.map((_, i) => `.wm .wm-n${i} .wm-line{animation-delay:${f(edgeAt[i + 1] + 0.32)}s!important}`).join("\n")}
.wm .wm-chart .wm-arrow{animation-duration:.25s}
.wm .wm-box{stroke-width:1.15;fill:${RAINBOW[1]};fill-opacity:.08}
.wm .wm-edge{stroke-width:1}.wm .wm-arrow{stroke-width:1.1}
.wm .wm-shoot{stroke-width:1.8}.wm .wm-stalk,.wm .wm-pedicel{stroke-width:1.05}
.wm .wm-skin{stroke-width:1.2;fill:${RAINBOW[1]};fill-opacity:.07}.wm .wm-mer{stroke-width:.6;opacity:.7}
.wm .wm-glow{fill-opacity:.5}.wm .wm-gloss-f{stroke:none;fill:#fff;fill-opacity:.5}
.wm .wm-ink{stroke-dasharray:100;animation:kf-ink .8s ${E_OUT} ${T.twig}s both}
.wm .wm-stalk{animation-delay:${f(T.pedicel)}s;animation-duration:.35s}
${BERRIES.map((b, i) => `.wm .wm-pd${i}{animation-delay:${f(T.pedicel + (b.via.length ? 0.25 : 0) + 0.08 * i)}s;animation-duration:.4s}`).join("\n")}
.wm .wm-cut,.wm .wm-knot{transform-box:fill-box;transform-origin:center;animation:kf-dot .5s ${E_POP} ${T.twig}s both}.wm .wm-knot{animation-delay:${f(T.pedicel + 0.1)}s}
@keyframes kf-dot{from{transform:scale(0)}}
.wm .wm-berry{transform-box:fill-box;transform-origin:50% 0;animation:kf-pop .6s ${E_POP} both}
${BERRIES.map((_, i) => `.wm .wm-b${i}{animation-delay:${f(T.pop + 0.1 * i + (i === 1 || i === 2 ? 0.15 : 0))}s}`).join("\n")}
@keyframes kf-pop{from{transform:scale(.2);opacity:0}}
.wm .wm-ripe{transform-box:fill-box;transform-origin:50% 15%;animation:kf-ripen .5s ${E_POP} both}
${BERRIES.map((_, i) => `.wm .wm-rp${i}{animation-delay:${f(ripeAt[i])}s}`).join("\n")}
@keyframes kf-ripen{from{opacity:0;transform:scale(.55)}}
${BERRIES.map((_, i) => `.wm .wm-rp${i} .wm-light{animation-delay:${f(ripeAt[i] + 0.25)}s}`).join("\n")}
.wm .wm-run{stroke:#fff;stroke-width:1.5;stroke-dasharray:4 200;stroke-dashoffset:-104;opacity:0;filter:drop-shadow(0 0 .7px #fff);animation:kf-run .7s ${E_TRAVEL} both}
${BERRIES.map((_, i) => `.wm .wm-ru${i}{animation-delay:${f(ripeAt[i] - 0.66)}s}`).join("\n")}
@keyframes kf-run{0%{stroke-dashoffset:4;opacity:0}12%,80%{opacity:1}100%{stroke-dashoffset:-98;opacity:0}}
.wm .wm-leaf{animation:kf-leaf .9s ${E_POP} both}
${LEAVES.map((l, i) => `.wm .wm-lf${i}{transform-origin:${f(l.origin[0])}px ${f(l.origin[1])}px;animation-delay:${f(T.leaves + 0.12 * i)}s}`).join("\n")}
@keyframes kf-leaf{from{transform:rotate(-28deg) scale(.1);opacity:0}}`;
  return { body, css, sheenAt: T.sheen, sheenFrame: "translate(32 32) rotate(-18)", reach: 34 };
}

/**
 * @param {{ id?: string, variant?: "steps" | "cycle" | "diagram" }} [options] `id` namespaces classes, keyframes and ids (two marks
 *   inline on one page keep their own); `variant` is the layout and the story.
 * @returns {string} the SVG
 */
export function wolfberryMark({ id = "wolfberry", variant = "steps" } = {}) {
  const { body, css, sheenAt, sheenFrame, reach } = variant === "diagram" ? twigOf() : variant === "steps" ? stepsOf() : cellsOf(variant);
  const band = (w) => `<rect class="wm-band" x="${f(-w / 2)}" y="-45" width="${f(w)}" height="90" fill="url(#wm-band)"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" class="wm" role="img" aria-label="Atlas 5.4 Woven Wolfberry">
<title>Atlas 5.4 Woven Wolfberry</title><desc>Kustovnice ve stylu loga Atlasu vyprávěná diagramem: políčka propojená šipkami zůstávají na místě a obsah v nich roste z poupěte přes fialový květ a zelenou bobuli do zralé červené bobule, která se nakonec zablýskne.</desc>
<defs>
<linearGradient id="wm-bloom" x1="6" y1="8" x2="58" y2="56" gradientUnits="userSpaceOnUse">${RAINBOW.map((c, i) => `<stop offset="${f(i / 2)}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="wm-bloom-l" x1="-11" y1="-11" x2="11" y2="11" gradientUnits="userSpaceOnUse"><stop class="wm-bl0" stop-color="#5a6be0"/><stop class="wm-bl1" offset="1" stop-color="#2f86c4"/></linearGradient>
<linearGradient id="wm-berry" x1="0" y1="26" x2="0" y2="52" gradientUnits="userSpaceOnUse">${BERRY.map((c, i) => `<stop offset="${f(i / 2)}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="wm-berry-l" x1="0" y1="-6" x2="0" y2="6" gradientUnits="userSpaceOnUse">${BERRY.map((c, i) => `<stop offset="${f(i / 2)}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="wm-green" x1="0" y1="-5" x2="0" y2="4" gradientUnits="userSpaceOnUse">${GREEN.map((c, i) => `<stop offset="${i}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="wm-band"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="wm-sheen-wide" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${sheenFrame}">${band(20)}</g></mask>
<mask id="wm-sheen-narrow" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${sheenFrame}">${band(6)}</g></mask>
</defs>
<style>
.wm .wm-line{fill:none;stroke-linecap:round;stroke-linejoin:round}
.wm .wm-flesh{fill-opacity:.86;stroke-width:1.2;stroke-linejoin:round}[data-mode="dark"] .wm .wm-flesh{fill-opacity:.9}
.wm .wm-mer-r{stroke:#fff;stroke-width:.6;stroke-opacity:.35}
.wm .wm-light{stroke:#fff;stroke-width:.85;stroke-opacity:.85}
.wm .wm-calyx{stroke-width:1}
.wm .wm-blade{stroke-width:1.1;fill-opacity:.16}[data-mode="dark"] .wm .wm-blade{fill-opacity:.24}.wm .wm-rib{stroke-width:.55}
.wm .wm-glow{opacity:.5}
.wm .wm-gloss-s{stroke:#fff;stroke-width:1.1}
.wm .wm-band{transform:translateX(${reach + 12}px);animation:kf-sheen 1s ${E_INOUT} ${sheenAt}s both}
${css}
@keyframes kf-ink{0%{stroke-dashoffset:100;opacity:0}12%{opacity:1}100%{stroke-dashoffset:0;opacity:1}}
@keyframes kf-out{from{opacity:1}to{opacity:0}}
@keyframes kf-sheen{from{transform:translateX(${-reach - 12}px)}to{transform:translateX(${reach + 12}px)}}
@keyframes kf-fade{from{opacity:0}to{opacity:1}}
@media(prefers-reduced-motion:reduce){.wm *{animation:none!important}.wm{animation:kf-fade .16s ${E_OUT} both}}
[data-still] .wm *{animation:none!important}[data-still] .wm{animation:kf-fade .16s ${E_OUT} both}
</style>
${body}
</svg>
`;
  // One namespace per mark: classes, keyframes and ids.
  return svg.replace('class="wm"', `class="wm-${id}"`).replaceAll(".wm ", `.wm-${id} `).replaceAll(".wm{", `.wm-${id}{`)
    .replace(/(id="|url\(#)wm-/g, `$1${id}-`)
    .replaceAll("kf-", `${id}-`);
}

export const mark = () => wolfberryMark();
// The small places (the 20 px icon, the changelog watermark) show the finished product instead of the drawing: the twig of the first
// proposal, which reads at a glance (ReleaseMark takes `<mark>-icon.svg` for them when it exists).
export const icon = () => wolfberryMark({ id: "wolfberry-icon", variant: "diagram" });

// Only transform, opacity and stroke-dashoffset animate, and the still rules come first (tooling/release-notes.test.mjs).
for (const variant of VARIANTS) {
  const svg = wolfberryMark({ variant });
  for (const [, frames] of svg.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^}]*\})*)\}/g))
    for (const [, property] of frames.matchAll(/([a-z-]+):/g)) assert.ok(["transform", "opacity", "stroke-dashoffset"].includes(property), `${variant} animates ${property}`);
  assert.match(svg, /@media\(prefers-reduced-motion:reduce\)\{[^}]*animation:none/);
  assert.match(svg, /\[data-still\] [^{]*\{animation:none/);
  assert.doesNotMatch(svg, /kf-|(id="|url\(#)wm-/, `${variant}: a name outside the namespace`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const web = new URL("../../src/Atlas.Web/src/", import.meta.url);
  const write = (url, svg) => { const out = fileURLToPath(url); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, svg); console.log(`${out}: ${svg.length} B`); };
  write(new URL("assets/brand/wolfberry.svg", web), mark());
  write(new URL("assets/brand/wolfberry-icon.svg", web), icon());
  for (const variant of VARIANTS) write(new URL(`components/dev/assets/wolfberry-mark/${variant}.svg`, web), wolfberryMark({ id: `wolfberry-${variant}`, variant }));
}
