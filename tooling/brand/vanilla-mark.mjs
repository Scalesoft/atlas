// The mark of Atlas 5.3 „Vivid Vanilla“ (prototype): a vanilla pod in the line style of Bloom that starts plain vanilla and is mixed
// into a rainbow, then one sheen runs along it. Not a body of revolution: a slender, slightly curved pod with longitudinal ridges and a
// curled stem, so it has a generator of its own. The line style (round ends), the `wm-*` classes, the namespacing by the mark's id and
// reduced motion follow wireframe-mark.mjs. Regenerate with
//   node tooling/brand/vanilla-mark.mjs        (assets/brand/vanilla.svg and the gallery variants in components/dev/assets/vanilla-mark)
//
// The rainbow is Bloom's own gradient (violet → blue → teal, from the stem) carried on through green, gold and coral to rose at the end.
// Colour never animates (tooling/release-notes.test.mjs allows only transform, opacity and stroke-dashoffset): the plain pod and the
// rainbow pod are two layers, and the mixing is done by what reveals the rainbow one. Every rule's resting state is the final rainbow
// pod, so `prefers-reduced-motion` or a `[data-still]` ancestor stops every animation and only fades the finished mark in (160 ms).
// Variants (s); `blossom` is the chosen one and the default (an orchid that fades into a bunch of three pods, see its branch), `bloom` its
// predecessor and the other three the first proposals, kept for comparison:
//   bloom    0 the plain pod draws itself · 0.45 a vanilla orchid opens at its end · 0.9 its petals take the colours one by one ·
//            1.05 drops of colour leave the flower and swirl up the pod to their places, the seeds grow behind them · 2.0 the colour
//            settles, the pod pops out (a short scale, shade, highlight and a soft halo) · 2.75 sheen; the flower stays;
//   strands  0 the plain pod draws itself · 1.0 colour runs down each ridge from the stem, a white point at its head · 1.7 the plain
//            pod gives way to the colour · 2.2 sheen;
//   swirl    0 the plain pod draws itself · 0.7 seven drops of colour fall into it, swirl past each other like ink stirred into milk
//            and settle into their place along the pod · 1.9 the drops melt into the clean rainbow, the ridges take the colour · 2.3 sheen;
//   orchid   0 the plain pod draws itself · 0.5 a vanilla orchid opens at its end · 1.1 the flower takes the colour and pours it up the
//            pod to the stem · 2.0 the flower withers away, the pod keeps the colour · 2.3 sheen.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const f = (n) => Number(n.toFixed(2));
const path = (pts) => "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L");
const add = ([a, b], [c, d], k = 1) => [a + c * k, b + d * k];

// A pod: a quadratic centre line from the stem to the end and a width profile [s, half width] (Catmull-Rom between the points).
const RIDGES = [-48, 0, 48].map((d) => Math.sin(d * Math.PI / 180));
const N = 72;
const range = (from, to, n = N) => Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
function podOf(stem, bow, end, profile, seedCount = 21) {
  const centre = (s) => [0, 1].map((k) => (1 - s) ** 2 * stem[k] + 2 * s * (1 - s) * bow[k] + s * s * end[k]);
  const normal = (s) => { const t = [0, 1].map((k) => 2 * (1 - s) * (bow[k] - stem[k]) + 2 * s * (end[k] - bow[k])), l = Math.hypot(...t); return [-t[1] / l, t[0] / l]; };
  const width = (s) => {
    const i = profile.findIndex(([x]) => x >= s);
    if (i <= 0) return profile[0][1];
    const p = (k) => profile[Math.max(0, Math.min(profile.length - 1, k))], [x1, y1] = p(i - 1), [x2, y2] = p(i), y0 = p(i - 2)[1], y3 = p(i + 1)[1], u = (s - x1) / (x2 - x1);
    return Math.max(0, 0.5 * (2 * y1 + (-y0 + y2) * u + (2 * y0 - 5 * y1 + 4 * y2 - y3) * u * u + (-y0 + 3 * y1 - 3 * y2 + y3) * u ** 3));
  };
  const at = (s, u) => add(centre(s), normal(s), width(s) * u);
  // The sign of u that faces the upper right, where the light comes from: shade on the other half, a highlight on this one.
  const lit = Math.sign(normal(0.5)[0] - normal(0.5)[1]) || 1;
  return {
    centre, at,
    // Both sides run from the stem to the end, so colour can run down them together; the fill is the closed outline.
    sideA: path(range(0, 1).map((s) => at(s, 1))), sideB: path(range(0, 1).map((s) => at(s, -1))),
    outline: path([...range(0, 1).map((s) => at(s, 1)), ...range(1, 0).map((s) => at(s, -1))]) + "Z",
    ridges: RIDGES.map((u) => path(range(0.04, 0.975).map((s) => at(s, u)))),
    shade: path([...range(0.02, 0.985).map((s) => at(s, -0.12 * lit)), ...range(0.985, 0.02).map((s) => at(s, -lit))]) + "Z",
    highlight: path(range(0.1, 0.62, 30).map((s) => at(s, 0.5 * lit))),
    // The seeds sit in two loose rows between the ridges.
    seeds: range(0.15, 0.9, seedCount).map((s, i) => { const h = (Math.imul(i + 7, 2654435761) >>> 0) / 2 ** 32, [x, y] = at(s, (i % 2 ? 0.3 : -0.26) + (h - 0.5) * 0.12); return { x, y, s, r: 0.42 + 0.18 * h }; }),
  };
}

// The single pod of the first variants: from the stem (top left) to the end, sagging a little.
const STEM = [14, 13], BOW = [25, 41], END = [52, 50];
const POD = podOf(STEM, BOW, END, [[0, 0.5], [0.04, 1], [0.12, 2], [0.25, 2.7], [0.45, 3], [0.65, 3], [0.82, 2.8], [0.92, 2.3], [0.97, 1.6], [0.995, 0.8], [1, 0]]);
const { centre, at, sideA, sideB, outline, ridges } = POD;
const STEM_D = "M14 13C12.9 10.8 12.8 8.5 14.1 6.9C15.1 5.7 16.9 5.5 18.1 6.3";
// The scar the flower leaves at the end of the pod.
const SCAR = at(1, 0);

// The rotated frame along a chord: bands and drops move along its x axis.
const frameOf = (from, to) => { const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], angle = Math.atan2(to[1] - from[1], to[0] - from[0]); return { mid, angle, reach: Math.hypot(to[0] - mid[0], to[1] - mid[1]), transform: `translate(${f(mid[0])} ${f(mid[1])}) rotate(${f(angle * 180 / Math.PI)})` }; };
const { mid: MID, angle: ANGLE, reach, transform: frame } = frameOf(STEM, END);
const local = ([x, y]) => { const dx = x - MID[0], dy = y - MID[1], c = Math.cos(-ANGLE), s = Math.sin(-ANGLE); return [dx * c - dy * s, dx * s + dy * c]; };

// Bloom's gradient carried on into a spectrum; the stops run from the stem to the end.
const RAINBOW = ["#7058de", "#4c78e5", "#159daa", "#2fae6f", "#d9a21f", "#ec6f3f", "#e0457f"];
const VANILLA = { light: ["#7a5634", "#b08552", "#f3e4c0"], dark: ["#ecd8b2", "#c9a676", "#ecd8b2"] };

// The orchid at the end of the pod: three sepals and two petals as Bloom's lenses, and a lip.
const lens = (cx, cy, deg, length, w) => {
  const a = deg * Math.PI / 180, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], tip = add([cx, cy], d, length);
  const c1 = add(add([cx, cy], d, length * 0.45), n, w), c2 = add(add([cx, cy], d, length * 0.45), n, -w);
  return `M${f(cx)} ${f(cy)}Q${f(c1[0])} ${f(c1[1])} ${f(tip[0])} ${f(tip[1])}Q${f(c2[0])} ${f(c2[1])} ${f(cx)} ${f(cy)}Z`;
};
const flowerAt = add(SCAR, [Math.cos(ANGLE), Math.sin(ANGLE)], 0.6);
const PETALS = [[-80, 7, 2], [40, 7, 2], [160, 7, 2], [-20, 5.4, 1.4], [100, 5.4, 1.4]]
  .map(([deg, length, w]) => lens(flowerAt[0], flowerAt[1], deg + ANGLE * 180 / Math.PI - 45, length, w));
// Each petal holds one colour of the spectrum: the flower is the palette the pod is mixed from.
const PETAL_COLORS = [RAINBOW[0], RAINBOW[2], RAINBOW[5], RAINBOW[1], RAINBOW[6]];
const LIP = `M${f(flowerAt[0])} ${f(flowerAt[1])}m-1.15 0a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0`;

// The blossom: a vanilla orchid on a curled stem, and the bunch of pods that grows from it once it has faded. Three slender pods hang
// side by side from a short twig, nearly parallel and of unequal length, the way vanilla grows: a bunch of beans, not one shape and
// not two shapes meeting in a point.
const FLOWER = [22, 19], FLOWER_TURN = -35;
const SLIM = [[0, 0.35], [0.05, 0.8], [0.14, 1.45], [0.3, 1.95], [0.5, 2.1], [0.7, 2.05], [0.85, 1.8], [0.94, 1.3], [0.985, 0.7], [1, 0]];
// A pod hanging from `top` at `angle` degrees (0 = right, 90 = down), `length` long, its middle bent `bend` to the left of its way.
const hang = (top, angle, length, bend, k, seedCount) => {
  const a = angle * Math.PI / 180, d = [Math.cos(a), Math.sin(a)], end = add(top, d, length), bow = add(add(top, d, length / 2), [d[1], -d[0]], bend);
  return podOf(top, bow, end, SLIM.map(([t, w]) => [t, w * k]), seedCount);
};
const TWIG = [[21.4, 20.6], [27, 21.9], [32.6, 21.6]];
const PODS = [hang(TWIG[0], 80, 32, -2, 1, 9), hang(TWIG[1], 67, 36, -2.4, 1.04, 10), hang(TWIG[2], 54, 29, -2.2, 0.94, 8)];
const VINE = "M32.6 21.6C29.4 22.6 24.6 22.4 22 19C21.4 14.6 18.6 10.4 14.4 8.6C12.2 7.7 10.4 8.6 10.6 10.4";
// The orchid in its own frame (y down, the lip pointing down): a dorsal sepal up, two petals up the sides, two lateral sepals down the
// sides, the trumpet-shaped lip between them with a frilled edge, two veins in its throat and the column. Each part has one colour.
const ORCHID = [
  [-90, 15.5, 3.3, RAINBOW[0]], [-28, 14, 4, RAINBOW[1]], [38, 15, 3.2, RAINBOW[2]], [142, 15, 3.2, RAINBOW[5]], [-152, 14, 4, RAINBOW[6]],
].map(([angle, length, w, color]) => { const a = angle * Math.PI / 180;
  return { d: lens(0, 0, angle, length, w), rib: `M${f(Math.cos(a) * 1.5)} ${f(Math.sin(a) * 1.5)}L${f(Math.cos(a) * length * 0.72)} ${f(Math.sin(a) * length * 0.72)}`, angle, color }; });
const grow = (d, k) => d.replace(/-?\d*\.?\d+/g, (n) => String(f(Number(n) * k)));
const LABELLUM = grow("M-1.7 .6C-2.6 2.6-3.9 4.8-4 7.2Q-3.3 8.5-2.4 7.6Q-1.6 8.9-.6 7.9Q.3 9.1 1.2 7.9Q2.2 8.8 2.9 7.5Q3.9 8.2 4 7C3.8 4.6 2.6 2.5 1.7 .6Z", 1.4);
const THROAT = ["M-.9 2.2C-1.4 3.8-1.8 5-2 6.3", "M.9 2.2C1.4 3.8 1.8 5 2 6.3", "M0 .6V4.4"].map((d) => grow(d, 1.4));

const E_OUT = "var(--atlas-ease-out,cubic-bezier(.22,1,.36,1))", E_INOUT = "var(--atlas-ease-inout,cubic-bezier(.65,0,.35,1))";
const E_TRAVEL = "var(--atlas-ease-travel,cubic-bezier(.3,.2,.1,1))", E_POP = "cubic-bezier(.34,1.56,.64,1)";

/**
 * @param {{ id?: string, variant?: "blossom" | "bloom" | "strands" | "swirl" | "orchid" }} [options] `id` namespaces classes, keyframes and ids (two marks
 *   inline on one page keep their own); `variant` is the way the colour gets in.
 * @returns {string} the SVG
 */
export function vanillaMark({ id = "vanilla", variant = "blossom" } = {}) {
  const line = (cls, d, extra = "") => `<path class="wm-line ${cls}" pathLength="100" d="${d}"${extra}/>`;
  // Gradients are referenced from attributes, never from the stylesheet: the rules of every copy of a mark on a page are one stylesheet,
  // so a url() in a rule would point every copy at the last copy's gradient (ReleaseMark gives each copy its own ids).
  const RB = "url(#wm-rainbow)", VN = "url(#wm-vanilla)";
  const shape = (paint) => { const ink = ` stroke="${paint === "c" ? RB : VN}"`; return `<path class="wm-fill wm-${paint}-f" d="${outline}"${paint === "c" ? ` fill="${RB}"` : ""}/>
${line(`wm-side wm-${paint}-s wm-a`, sideA, ink)}${line(`wm-side wm-${paint}-s wm-b`, sideB, ink)}
${ridges.map((d, i) => line(`wm-ridge wm-${paint}-s wm-r${i}`, d, ink)).join("")}
${line(`wm-stem wm-${paint}-s`, STEM_D, ink)}${paint === "c" && variant === "orchid" ? `<circle class="wm-line wm-scar" cx="${f(SCAR[0])}" cy="${f(SCAR[1])}" r=".7" stroke="${RB}"/>` : ""}`; };

  // What the sheen crosses and the clip holds: the pod, or the pods of the variant.
  let geo = { outline, lines: [sideA, sideB, ...ridges], frame, reach, gradient: `x1="${STEM[0] - 2}" y1="${STEM[1] - 6}" x2="${END[0] + 2}" y2="${END[1] + 2}"` };
  let defs = "", body = "", css = "", sheenAt;
  if (variant === "strands") {
    // Colour runs down every ridge and both sides from the stem, the outer lines a little ahead, each with a white point at its head.
    const lines = [["wm-a", sideA, 0], ["wm-b", sideB, 0.04], ...ridges.map((d, i) => [`wm-r${i}`, d, 0.1 + 0.07 * [1, 0, 1][i]])];
    body = `<g class="wm-plain">${shape("v")}</g>
<g class="wm-color">${shape("c")}</g>
${lines.map(([cls, d]) => line(`wm-head ${cls}`, d)).join("")}`;
    css = `.wm .wm-plain .wm-line{stroke-dasharray:100;animation:kf-ink .9s ${E_OUT} both}
.wm .wm-plain .wm-ridge{animation-delay:.25s}
.wm .wm-plain .wm-fill{stroke-dasharray:none;animation:kf-in .5s ${E_OUT} .55s both}
.wm .wm-plain{opacity:0;animation:kf-out .5s ${E_INOUT} 1.75s both}
.wm .wm-color .wm-c-s{stroke-dasharray:100;animation:kf-ink 1s ${E_TRAVEL} both}
${lines.map(([cls, , d]) => `.wm .wm-color .${cls},.wm .wm-head.${cls}{animation-delay:${f(1 + d)}s}`).join("\n")}
.wm .wm-color .wm-stem{animation-delay:.95s;animation-duration:.4s}
.wm .wm-color .wm-fill{animation:kf-in .6s ${E_OUT} 1.65s both}
.wm .wm-head{stroke:#fff;stroke-width:1.2;stroke-dasharray:2.2 200;stroke-dashoffset:-100;opacity:0;filter:drop-shadow(0 0 .6px #fff);animation:kf-head 1s ${E_TRAVEL} both}
@keyframes kf-head{0%{stroke-dashoffset:2.2;opacity:0}10%,62%{opacity:.9}88%{opacity:0}100%{stroke-dashoffset:-97.8;opacity:0}}`;
    sheenAt = 2.2;
  } else if (variant === "swirl") {
    // Seven drops (one per colour) fall in at shuffled places, swirl past each other and settle where their colour lies on the pod.
    const shuffled = [3, 0, 5, 2, 6, 1, 4];
    const drops = RAINBOW.map((color, i) => {
      const end = local(centre(0.06 + 0.88 * i / 6)), start = local(centre(0.15 + 0.7 * shuffled[i] / 6)), turn = (i % 2 ? -1 : 1) * (150 + 30 * (i % 3));
      const via = [start[0] * 0.4 + end[0] * 0.6 + (i % 2 ? 3 : -3), (start[1] + end[1]) / 2 + (i % 2 ? 2.2 : -2.2)];
      return { color, end, start, via, turn, delay: 0.7 + 0.06 * shuffled[i] };
    });
    defs = drops.map(({ color }, i) => `<radialGradient id="wm-drop${i}"><stop stop-color="${color}" stop-opacity=".9"/><stop offset=".5" stop-color="${color}" stop-opacity=".5"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`).join("\n");
    body = `<g class="wm-plain">${shape("v")}</g>
<g clip-path="url(#wm-clip)"><g transform="${frame}">${drops.map((_, i) => `<g class="wm-drop wm-d${i}"><ellipse rx="7" ry="4.2" fill="url(#wm-drop${i})"/></g>`).join("")}</g></g>
<g class="wm-color">${shape("c")}</g>`;
    const t = ([x, y], r, sx, sy) => `translate(${f(x)}px,${f(y)}px) rotate(${r}deg) scale(${sx},${sy})`;
    css = `.wm .wm-plain .wm-line{stroke-dasharray:100;animation:kf-ink .9s ${E_OUT} both}
.wm .wm-plain .wm-ridge{animation-delay:.2s}
.wm .wm-plain .wm-fill{stroke-dasharray:none;animation:kf-in .5s ${E_OUT} .55s both}
.wm .wm-plain{opacity:0;animation:kf-out .6s ${E_INOUT} 1.8s both}
.wm .wm-drop{transform-origin:0 0;opacity:0}
${drops.map(({ end, start, via, turn, delay }, i) => `.wm .wm-d${i}{transform:${t(end, 0, 2.1, 1.5)};animation:kf-drop${i} ${f(2.15 - delay)}s ${E_INOUT} ${f(delay)}s both}
@keyframes kf-drop${i}{0%{transform:${t(start, 0, 0.1, 0.1)};opacity:0}14%{transform:${t(start, turn * 0.15, 0.9, 0.9)};opacity:.95}55%{transform:${t(via, turn * 0.7, 1.3, 1)};opacity:.9}82%{transform:${t(end, turn, 1.9, 1.4)};opacity:.85}100%{transform:${t(end, turn, 2.1, 1.5)};opacity:0}}`).join("\n")}
.wm .wm-color{animation:kf-in .6s ${E_OUT} 1.75s both}
.wm .wm-color .wm-c-s{stroke-dasharray:100;animation:kf-ink .7s ${E_OUT} both}
${ridges.map((_, i) => `.wm .wm-color .wm-r${i}{animation-delay:${f(1.75 + 0.06 * [1, 0, 1][i])}s}`).join("\n")}
.wm .wm-color .wm-side,.wm .wm-color .wm-stem{animation-delay:1.7s}
.wm .wm-color .wm-fill{stroke-dasharray:none}`;
    sheenAt = 2.3;
  } else if (variant === "blossom") {
    // 0 the orchid draws itself, opens and turns a little · 0.6 its parts take the colours one after another · 1.55 it fades, the parts
    // drooping · 1.6 the three pods grow from its heart, plain vanilla · 2.1 colour runs out of the heart into them (drops swirling up
    // each pod, a soft front behind them), the seeds grow · 3.05 the pods pop out with their volume · 3.4 sheen. Stem and pods stay.
    const [cx, cy] = FLOWER, end = [42, 54], g = frameOf(FLOWER, end);
    // The colour front's solid core (80 % of its radius) must cover the farthest pod tip and its stroke, or the mark rests faded there.
    const far = Math.max(...PODS.flatMap((pod) => [1, -1].flatMap((u) => range(0, 1).map((s) => Math.hypot(pod.at(s, u)[0] - cx, pod.at(s, u)[1] - cy)))));
    const front = Math.ceil((far + 1.5) / 0.8);
    // While it blooms the orchid stands large in the middle; as it fades it shrinks back to the top of the stem (its own frame is turned).
    const t = -FLOWER_TURN * Math.PI / 180, [dx, dy] = [32 - cx, 30 - cy], stage = [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)];
    geo = { outline: PODS.map((pod) => pod.outline).join(""), lines: PODS.flatMap((pod) => [pod.sideA, pod.sideB, ...pod.ridges]), frame: g.transform, reach: g.reach,
      kind: "radialGradient", gradient: `cx="${cx}" cy="${cy}" r="38"` };
    const podShape = (paint) => { const ink = ` stroke="${paint === "c" ? RB : VN}"`; return PODS.map((pod, k) => `<g class="wm-pod wm-pod${k}"><path class="wm-fill wm-${paint}-f" d="${pod.outline}"${paint === "c" ? ` fill="${RB}"` : ""}/>
${line(`wm-side wm-${paint}-s`, pod.sideA, ink)}${line(`wm-side wm-${paint}-s`, pod.sideB, ink)}${pod.ridges.map((d) => line(`wm-ridge wm-${paint}-s`, d, ink)).join("")}</g>`).join("\n"); };
    const vine = (paint) => `${line(`wm-stem wm-${paint}-s`, VINE, ` stroke="${paint === "c" ? RB : VN}"`)}<circle class="wm-knot wm-${paint}-k" cx="${cx}" cy="${cy}" r="1.3" fill="${paint === "c" ? RB : VN}"/>`;
    // Drops: three per pod leave the heart of the flower and swirl up it to where their colour lies.
    const drops = PODS.flatMap((pod, k) => [0.3, 0.6, 0.9].map((s, j) => ({ pod, k, s, j, color: RAINBOW[Math.min(6, Math.round(s * 6.4))], i: k * 3 + j })));
    defs = `${drops.map(({ color, i }) => `<radialGradient id="wm-drop${i}"><stop stop-color="${color}" stop-opacity=".95"/><stop offset=".5" stop-color="${color}" stop-opacity=".6"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`).join("\n")}
<radialGradient id="wm-front"><stop stop-color="#fff"/><stop offset=".8" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="wm-flow" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><circle class="wm-front" cx="${cx}" cy="${cy}" r="${front}" fill="url(#wm-front)"/></mask>
<filter id="wm-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>`;
    const seeds = PODS.flatMap((pod) => pod.seeds).map(({ x, y, r: radius, s: t }) => `<circle class="wm-seed" cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" style="animation-delay:${f(2.3 + t * 0.75)}s"/>`).join("");
    const orchid = `<g class="wm-orchid" transform="translate(${cx} ${cy}) rotate(${FLOWER_TURN})"><g class="wm-stage"><g class="wm-turn">
${ORCHID.map(({ d, rib, color }, i) => `<g class="wm-part wm-o${i}"><g class="wm-open">${line("wm-petal-v", d, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c", d, ` style="stroke:${color};fill:${color}"`)}${line("wm-rib", rib)}</g></g>`).join("")}
<g class="wm-part wm-o5"><g class="wm-open">${line("wm-petal-v", LABELLUM, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c", LABELLUM, ` style="stroke:${RAINBOW[4]};fill:${RAINBOW[4]}"`)}${THROAT.map((d) => line("wm-vein", d, ` style="stroke:${RAINBOW[5]}"`)).join("")}</g></g>
</g></g></g>`;
    body = `<g class="wm-pop">
<path class="wm-halo" d="${geo.outline}" fill="${RB}" filter="url(#wm-blur)"/>
<g class="wm-plain">${vine("v")}${podShape("v")}</g>
<g clip-path="url(#wm-clip)">${drops.map(({ i }) => `<g class="wm-drop wm-d${i}"><ellipse rx="6" ry="3.6" fill="url(#wm-drop${i})"/></g>`).join("")}</g>
<g mask="url(#wm-flow)"><g class="wm-color">${vine("c")}${podShape("c")}${PODS.map((pod) => `<path class="wm-shade" d="${pod.shade}"/>${line("wm-light", pod.highlight)}`).join("")}</g></g>
<g class="wm-seeds">${seeds}</g>
</g>
${orchid}`;
    // A drop's path up its pod: the heart, then along the centre line with a swirl to either side, to its place.
    const step = (pod, s, side, turn, scale, opacity) => { const [x, y] = pod.at(s, side); return `{transform:translate(${f(x)}px,${f(y)}px) rotate(${f(turn)}deg) scale(${scale});opacity:${opacity}}`; };
    const angleOf = (pod, s) => { const [x1, y1] = pod.centre(Math.max(0, s - 0.01)), [x2, y2] = pod.centre(Math.min(1, s + 0.01)); return Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI; };
    css = `.wm .wm-plain .wm-line{stroke-dasharray:100;animation:kf-ink .9s ${E_OUT} 1.65s both}
.wm .wm-plain .wm-stem{animation-delay:1.45s}.wm .wm-plain .wm-knot{animation:kf-in .4s ${E_OUT} 1.6s both}
.wm .wm-plain .wm-fill{stroke-dasharray:none;animation:kf-in .6s ${E_OUT} 2.05s both}
.wm .wm-plain{opacity:0;animation:kf-out .4s ${E_INOUT} 2.85s both}
.wm .wm-pod{transform-origin:${cx}px ${cy}px;animation:kf-grow .95s ${E_OUT} 1.6s both}${PODS.slice(1).map((_, k) => `.wm .wm-plain .wm-pod${k + 1},.wm .wm-plain .wm-pod${k + 1} .wm-line{animation-delay:${f(1.75 + 0.15 * k)}s}`).join("")}
@keyframes kf-grow{from{transform:rotate(-10deg) scale(.06)}}
.wm .wm-color .wm-pod{animation:none}
.wm .wm-front{transform-origin:${cx}px ${cy}px;animation:kf-front 1s ${E_INOUT} 2.15s both}
@keyframes kf-front{from{transform:scale(0)}}
.wm .wm-c-f{fill-opacity:.4}[data-mode="dark"] .wm .wm-c-f{fill-opacity:.42}
.wm .wm-knot{stroke:none}
.wm .wm-shade{fill:#1c1440;fill-opacity:.14}[data-mode="dark"] .wm .wm-shade{fill:#000;fill-opacity:.3}
.wm .wm-light{stroke:#fff;stroke-width:.8;stroke-opacity:.8;stroke-dasharray:100;animation:kf-ink .8s ${E_OUT} 3s both}
.wm .wm-drop{transform-origin:0 0;opacity:0}
${drops.map(({ pod, s, j, i }) => { const delay = 2.1 + 0.08 * j + 0.05 * Math.floor(i / 3), a = angleOf(pod, s), side = j % 2 ? 0.7 : -0.7;
  return `.wm .wm-d${i}{animation:kf-drop${i} ${f(3.05 - delay)}s ${E_INOUT} ${f(delay)}s both}
@keyframes kf-drop${i}{0%${step(pod, 0.02, 0, a - 60, 0.15, 0)}14%${step(pod, 0.08, 0, a - 40, 0.7, 0.95)}55%${step(pod, s * 0.6, side, a + (side > 0 ? 110 : -110), 1.1, 0.95)}85%${step(pod, s, 0, a + 180, 1.5, 0.9)}100%${step(pod, s, 0, a + 180, 1.7, 0)}}`; }).join("\n")}
.wm .wm-seed{fill:#2a1c4f;fill-opacity:.55;transform-box:fill-box;transform-origin:center;animation:kf-seed .55s ${E_POP} both}
[data-mode="dark"] .wm .wm-seed{fill:#fff;fill-opacity:.6}
@keyframes kf-seed{from{transform:scale(0)}to{transform:none}}
.wm .wm-halo{opacity:.22;animation:kf-halo .9s ${E_OUT} 3.05s both}[data-mode="dark"] .wm .wm-halo{opacity:.42}
@keyframes kf-halo{from{opacity:0}}
.wm .wm-pop{transform-origin:32px 38px;animation:kf-popout .8s ${E_INOUT} 3.05s both}
@keyframes kf-popout{0%{transform:none}40%{transform:scale(1.06)}100%{transform:none}}
.wm .wm-stage{transform-origin:0 0;animation:kf-stage 2.15s ${E_INOUT} both}
@keyframes kf-stage{0%,55%{transform:translate(${f(stage[0])}px,${f(stage[1])}px) scale(1.45)}}
.wm .wm-turn{transform-origin:0 0;animation:kf-turn 1.4s ${E_OUT} both}
@keyframes kf-turn{from{transform:rotate(-14deg)}}
.wm .wm-open{transform-origin:0 0;animation:kf-open .8s ${E_POP} both}
@keyframes kf-open{from{transform:rotate(-24deg) scale(.15);opacity:0}}
.wm .wm-part{transform-origin:0 0;opacity:0;animation:kf-wilt .6s ${E_INOUT} both}
${[...ORCHID.map((o) => o.angle), 90].map((angle, i) => { const droop = Math.abs(angle) < 90 ? 22 : angle === 90 ? 0 : -22;
  return `.wm .wm-o${i}{animation-name:kf-wilt${i};animation-delay:${f(1.55 + 0.06 * i)}s}.wm .wm-o${i} .wm-open{animation-delay:${f(0.05 + 0.07 * i)}s}.wm .wm-orchid .wm-o${i} .wm-petal-c,.wm .wm-orchid .wm-o${i} .wm-vein{animation-delay:${f(0.6 + 0.08 * i)}s}
@keyframes kf-wilt${i}{from{opacity:1;transform:none}to{opacity:0;transform:rotate(${droop}deg) scale(.55)}}`; }).join("\n")}
.wm .wm-line.wm-petal-v{stroke-width:1.1;fill-opacity:.3}
.wm .wm-line.wm-petal-c{stroke-width:1.15;fill-opacity:.45;animation:kf-in .4s ${E_OUT} both}
.wm .wm-line.wm-vein{stroke-width:.6;animation:kf-in .4s ${E_OUT} both}
.wm .wm-line.wm-rib{stroke:#fff;stroke-width:.55;stroke-opacity:.75}`;
    sheenAt = 3.4;
  } else if (variant === "bloom") {
    // The orchid opens at the end of the pod and its petals take the colours; the drops of colour leave the flower and swirl up the pod
    // to their places like ink stirred into milk, the seeds grow behind them, the colour settles and the pod pops out with its volume
    // (shade, highlight, a soft halo). The flower stays.
    const order = [6, 5, 4, 3, 2, 1, 0]; // the nearest colour leaves the flower first
    const from = local(flowerAt);
    const drops = RAINBOW.map((color, i) => {
      const k = order.indexOf(i), end = local(centre(0.06 + 0.88 * i / 6)), start = [from[0] - 5.5, from[1] + (k % 2 ? 0.8 : -0.8)];
      const via = [start[0] * 0.45 + end[0] * 0.55, (start[1] + end[1]) / 2 + (k % 2 ? 2.6 : -2.6)], turn = (k % 2 ? -1 : 1) * (170 + 25 * (k % 3));
      return { color, end, start, via, turn, delay: 1.05 + 0.075 * k };
    });
    defs = `${drops.map(({ color }, i) => `<radialGradient id="wm-drop${i}"><stop stop-color="${color}" stop-opacity=".95"/><stop offset=".5" stop-color="${color}" stop-opacity=".6"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`).join("\n")}
<filter id="wm-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>`;
    const seeds = POD.seeds.map(({ x, y, r, s }) => `<circle class="wm-seed" cx="${f(x)}" cy="${f(y)}" r="${f(r)}" style="animation-delay:${f(1.45 + (1 - s) * 0.8)}s"/>`).join("");
    const flower = `<g class="wm-flower">${PETALS.map((d, i) => `<g class="wm-petal wm-p${i}">${line("wm-petal-v", d, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c", d, ` style="stroke:${PETAL_COLORS[i]};fill:${PETAL_COLORS[i]}"`)}</g>`).join("")}${line("wm-petal-v wm-lip", LIP, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c wm-lip", LIP, ` style="stroke:${RAINBOW[4]};fill:${RAINBOW[4]}"`)}</g>`;
    body = `<g class="wm-pop">
<path class="wm-halo" d="${outline}" fill="${RB}" filter="url(#wm-blur)"/>
<g class="wm-plain">${shape("v")}</g>
<g clip-path="url(#wm-clip)"><g transform="${frame}">${drops.map((_, i) => `<g class="wm-drop wm-d${i}"><ellipse rx="7.5" ry="4.4" fill="url(#wm-drop${i})"/></g>`).join("")}</g></g>
<g class="wm-color">${shape("c")}<path class="wm-shade" d="${POD.shade}"/>${line("wm-light", POD.highlight)}</g>
<g class="wm-seeds">${seeds}</g>
${flower}
</g>`;
    const t = ([x, y], r, sx, sy) => `translate(${f(x)}px,${f(y)}px) rotate(${r}deg) scale(${sx},${sy})`;
    css = `.wm .wm-plain .wm-line{stroke-dasharray:100;animation:kf-ink .9s ${E_OUT} both}
.wm .wm-plain .wm-ridge{animation-delay:.2s}
.wm .wm-plain .wm-fill{stroke-dasharray:none;animation:kf-in .5s ${E_OUT} .55s both}
.wm .wm-plain{opacity:0;animation:kf-out .5s ${E_INOUT} 2.1s both}
.wm .wm-drop{transform-origin:0 0;opacity:0}
${drops.map(({ end, start, via, turn, delay }, i) => `.wm .wm-d${i}{transform:${t(end, 0, 2.1, 1.5)};animation:kf-drop${i} ${f(2.45 - delay)}s ${E_INOUT} ${f(delay)}s both}
@keyframes kf-drop${i}{0%{transform:${t(start, 0, 0.15, 0.15)};opacity:0}12%{transform:${t(start, turn * 0.1, 0.8, 0.7)};opacity:.95}58%{transform:${t(via, turn * 0.7, 1.4, 1)};opacity:.95}84%{transform:${t(end, turn, 1.9, 1.4)};opacity:.9}100%{transform:${t(end, turn, 2.1, 1.5)};opacity:0}}`).join("\n")}
.wm .wm-color{animation:kf-in .55s ${E_OUT} 2s both}
.wm .wm-color .wm-c-s{stroke-dasharray:100;animation:kf-ink .7s ${E_OUT} 1.95s both}
.wm .wm-c-f{fill-opacity:.4}[data-mode="dark"] .wm .wm-c-f{fill-opacity:.42}
.wm .wm-shade{fill:#1c1440;fill-opacity:.14}[data-mode="dark"] .wm .wm-shade{fill:#000;fill-opacity:.3}
.wm .wm-light{stroke:#fff;stroke-width:.85;stroke-opacity:.8;stroke-dasharray:100;animation:kf-ink .8s ${E_OUT} 2.25s both}
.wm .wm-seed{fill:#2a1c4f;fill-opacity:.55;transform-box:fill-box;transform-origin:center;animation:kf-seed .55s ${E_POP} both}
[data-mode="dark"] .wm .wm-seed{fill:#fff;fill-opacity:.6}
@keyframes kf-seed{from{transform:scale(0)}to{transform:none}}
.wm .wm-halo{opacity:.22;animation:kf-halo .9s ${E_OUT} 2.05s both}[data-mode="dark"] .wm .wm-halo{opacity:.42}
@keyframes kf-halo{from{opacity:0}}
.wm .wm-pop{transform-origin:${f(MID[0])}px ${f(MID[1])}px;animation:kf-popout .85s ${E_INOUT} 2.05s both}
@keyframes kf-popout{0%{transform:none}40%{transform:scale(1.07)}100%{transform:none}}
.wm .wm-flower,.wm .wm-petal{transform-origin:${f(flowerAt[0])}px ${f(flowerAt[1])}px}
.wm .wm-flower{animation:kf-flower .7s ${E_OUT} .4s both}
@keyframes kf-flower{from{opacity:0;transform:rotate(-30deg) scale(.4)}}
.wm .wm-petal{animation:kf-petal .8s ${E_POP} both}
${PETALS.map((_, i) => `.wm .wm-p${i}{animation-delay:${f(0.45 + 0.06 * i)}s}.wm .wm-flower .wm-p${i} .wm-petal-c{animation-delay:${f(0.9 + 0.07 * i)}s}`).join("\n")}
@keyframes kf-petal{from{transform:scale(.2)}to{transform:none}}
.wm .wm-line.wm-petal-v{stroke-width:1.1;fill-opacity:.25}
.wm .wm-line.wm-petal-c{stroke-width:1.15;fill-opacity:.45;animation:kf-in .4s ${E_OUT} both}`;
    sheenAt = 2.75;
  } else {
    // The orchid opens at the end of the pod, takes the colour and pours it up to the stem, then withers; the scar stays.
    const pour = `<mask id="wm-pour" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${frame}"><rect class="wm-pour" x="0" y="-30" width="90" height="60" fill="url(#wm-edge)"/></g></mask>`;
    defs = `${pour}
<linearGradient id="wm-edge"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".12" stop-color="#fff"/></linearGradient>`;
    body = `<g class="wm-plain">${shape("v")}</g>
<g mask="url(#wm-pour)">${shape("c")}</g>
<g class="wm-flower">${PETALS.map((d, i) => `<g class="wm-petal wm-p${i}">${line("wm-petal-v", d, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c", d, ` style="stroke:${PETAL_COLORS[i]};fill:${PETAL_COLORS[i]}"`)}</g>`).join("")}${line("wm-petal-v wm-lip", LIP, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c wm-lip", LIP, ` style="stroke:${RAINBOW[4]};fill:${RAINBOW[4]}"`)}</g>`;
    const [ex] = local(SCAR), [sx] = local(STEM);
    css = `.wm .wm-plain .wm-line{stroke-dasharray:100;animation:kf-ink .9s ${E_OUT} both}
.wm .wm-plain .wm-ridge{animation-delay:.2s}
.wm .wm-plain .wm-fill{stroke-dasharray:none;animation:kf-in .5s ${E_OUT} .55s both}
.wm .wm-plain{opacity:0;animation:kf-out .5s ${E_INOUT} 1.9s both}
.wm .wm-pour{transform:translateX(${f(sx - 26)}px);animation:kf-pour 1.1s ${E_INOUT} 1.3s both}
@keyframes kf-pour{from{transform:translateX(${f(ex + 2)}px)}to{transform:translateX(${f(sx - 26)}px)}}
.wm .wm-scar{stroke-width:.8}
.wm .wm-flower{opacity:0;transform-origin:${f(flowerAt[0])}px ${f(flowerAt[1])}px;animation:kf-wither 2.2s ${E_INOUT} .45s both}
@keyframes kf-wither{0%{opacity:0;transform:rotate(-30deg) scale(.4)}22%{opacity:1;transform:none}75%{opacity:1;transform:none}100%{opacity:0;transform:rotate(10deg) scale(.6)}}
.wm .wm-petal{transform-origin:${f(flowerAt[0])}px ${f(flowerAt[1])}px;animation:kf-petal .8s ${E_POP} both}
${PETALS.map((_, i) => `.wm .wm-p${i}{animation-delay:${f(0.5 + 0.06 * i)}s}.wm .wm-flower .wm-p${i} .wm-petal-c{animation-delay:${f(0.95 + 0.07 * i)}s}`).join("\n")}
@keyframes kf-petal{from{transform:scale(.2)}to{transform:none}}
.wm .wm-line.wm-petal-v{stroke-width:1.1;fill-opacity:.25}
.wm .wm-line.wm-petal-c{stroke-width:1.1;fill-opacity:.3;opacity:0;animation:kf-in .4s ${E_OUT} both}`;
    sheenAt = 2.45;
  }

  // The sheen: a wide soft band saturates the colour, a narrow one in its middle whitens the lines; both cross the pod once.
  const band = (cls, w) => `<rect class="wm-band ${cls}" x="${f(-w / 2)}" y="-40" width="${f(w)}" height="80" fill="url(#wm-band)"/>`;
  const sheen = `<mask id="wm-sheen-wide" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${geo.frame}">${band("", 22)}</g></mask>
<mask id="wm-sheen-narrow" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${geo.frame}">${band("", 7)}</g></mask>`;
  const sheenLayer = `<g mask="url(#wm-sheen-wide)"><path class="wm-glow" d="${geo.outline}" fill="${RB}"/></g>
<g mask="url(#wm-sheen-narrow)" class="wm-gloss"><path class="wm-gloss-f" d="${geo.outline}"/>${geo.lines.map((d) => line("wm-gloss-s", d)).join("")}</g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" class="wm" role="img" aria-label="Atlas 5.3 Vivid Vanilla">
<title>Atlas 5.3 Vivid Vanilla</title><desc>Drátěný vanilkový lusk ve stylu loga Atlasu: vykreslí se ve vanilkové barvě, promíchá se do duhy, která navazuje na barvy loga, a nakonec po něm jednou přejede odlesk.</desc>
<defs>
<${geo.kind ?? "linearGradient"} id="wm-rainbow" ${geo.gradient} gradientUnits="userSpaceOnUse">${RAINBOW.map((c, i) => `<stop offset="${f(i / 6)}" stop-color="${c}"/>`).join("")}</${geo.kind ?? "linearGradient"}>
<linearGradient id="wm-vanilla" x1="${STEM[0]}" y1="${STEM[1]}" x2="${END[0]}" y2="${END[1]}" gradientUnits="userSpaceOnUse"><stop class="wm-v0"/><stop offset="1" class="wm-v1"/></linearGradient>
<linearGradient id="wm-band"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="wm-clip"><path d="${geo.outline}"/></clipPath>
${sheen}
${defs}
</defs>
<style>
.wm .wm-line{fill:none;stroke-linecap:round;stroke-linejoin:round}
.wm .wm-side{stroke-width:1.7}.wm .wm-ridge{stroke-width:.75}.wm .wm-stem{stroke-width:1.4}
.wm .wm-v-f{fill:var(--wm-cream)}.wm .wm-c-f{fill-opacity:.24}
.wm .wm-v0{stop-color:${VANILLA.light[0]}}.wm .wm-v1{stop-color:${VANILLA.light[1]}}.wm{--wm-cream:${VANILLA.light[2]}}
[data-mode="dark"] .wm .wm-v0{stop-color:${VANILLA.dark[0]}}[data-mode="dark"] .wm .wm-v1{stop-color:${VANILLA.dark[1]}}[data-mode="dark"] .wm{--wm-cream:${VANILLA.dark[2]}}
[data-mode="dark"] .wm .wm-v-f{fill-opacity:.12}[data-mode="dark"] .wm .wm-c-f{fill-opacity:.3}
.wm .wm-glow{fill-opacity:.55}
.wm .wm-gloss-f{stroke:none;fill:#fff;fill-opacity:.55}.wm .wm-gloss-s{stroke:#fff;stroke-width:1.1}
.wm .wm-band{transform:translateX(${f(geo.reach + 16)}px);animation:kf-sheen 1s ${E_INOUT} ${sheenAt}s both}
${css}
@keyframes kf-ink{0%{stroke-dashoffset:100;opacity:0}12%{opacity:1}100%{stroke-dashoffset:0;opacity:1}}
@keyframes kf-in{from{opacity:0}to{opacity:1}}
@keyframes kf-out{from{opacity:1}to{opacity:0}}
@keyframes kf-sheen{from{transform:translateX(${f(-geo.reach - 16)}px)}to{transform:translateX(${f(geo.reach + 16)}px)}}
@keyframes kf-fade{from{opacity:0}to{opacity:1}}
@media(prefers-reduced-motion:reduce){.wm *{animation:none!important}.wm{animation:kf-fade .16s ${E_OUT} both}}
[data-still] .wm *{animation:none!important}[data-still] .wm{animation:kf-fade .16s ${E_OUT} both}
</style>
${body}
${sheenLayer}
</svg>
`;
  // One namespace per mark: classes, keyframes and ids.
  return svg.replace('class="wm"', `class="wm-${id}"`).replaceAll(".wm ", `.wm-${id} `).replaceAll(".wm{", `.wm-${id}{`)
    .replace(/(id="|url\(#)wm-/g, `$1${id}-`)
    .replaceAll("kf-", `${id}-`);
}

export const mark = () => vanillaMark();

// Only transform, opacity and stroke-dashoffset animate, and the still rules come first (tooling/release-notes.test.mjs).
for (const variant of ["blossom", "bloom", "strands", "swirl", "orchid"]) {
  const svg = vanillaMark({ variant });
  for (const [, frames] of svg.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^}]*\})*)\}/g))
    for (const [, property] of frames.matchAll(/([a-z-]+):/g)) assert.ok(["transform", "opacity", "stroke-dashoffset"].includes(property), `${variant} animates ${property}`);
  assert.match(svg, /@media\(prefers-reduced-motion:reduce\)\{[^}]*animation:none/);
  assert.match(svg, /\[data-still\] [^{]*\{animation:none/);
  assert.doesNotMatch(svg, /kf-|(id="|url\(#)wm-/, `${variant}: a name outside the namespace`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const web = new URL("../../src/Atlas.Web/src/", import.meta.url);
  const write = (url, svg) => { const out = fileURLToPath(url); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, svg); console.log(`${out}: ${svg.length} B`); };
  write(new URL("assets/brand/vanilla.svg", web), mark());
  for (const variant of ["blossom", "bloom", "strands", "swirl", "orchid"]) write(new URL(`components/dev/assets/vanilla-mark/${variant}.svg`, web), vanillaMark({ id: `vanilla-${variant}`, variant }));
}
