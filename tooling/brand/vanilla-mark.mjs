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
// Variants (s); `bloom` is the chosen one and the default, the other three are the first proposals kept for comparison:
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

// The pod: a quadratic centre line from the stem (top left) to the end, sagging a little, and a width profile [s, half width].
const STEM = [14, 13], BOW = [25, 41], END = [52, 50];
const PROFILE = [[0, 0.5], [0.04, 1], [0.12, 2], [0.25, 2.7], [0.45, 3], [0.65, 3], [0.82, 2.8], [0.92, 2.3], [0.97, 1.6], [0.995, 0.8], [1, 0]];
const RIDGES = [-48, 0, 48].map((d) => Math.sin(d * Math.PI / 180));
const N = 72;
const centre = (s) => [0, 1].map((k) => (1 - s) ** 2 * STEM[k] + 2 * s * (1 - s) * BOW[k] + s * s * END[k]);
const normal = (s) => { const t = [0, 1].map((k) => 2 * (1 - s) * (BOW[k] - STEM[k]) + 2 * s * (END[k] - BOW[k])), l = Math.hypot(...t); return [-t[1] / l, t[0] / l]; };
const width = (s) => {
  const i = PROFILE.findIndex(([x]) => x >= s);
  if (i <= 0) return PROFILE[0][1];
  const p = (k) => PROFILE[Math.max(0, Math.min(PROFILE.length - 1, k))], [x1, y1] = p(i - 1), [x2, y2] = p(i), y0 = p(i - 2)[1], y3 = p(i + 1)[1], u = (s - x1) / (x2 - x1);
  return Math.max(0, 0.5 * (2 * y1 + (-y0 + y2) * u + (2 * y0 - 5 * y1 + 4 * y2 - y3) * u * u + (-y0 + 3 * y1 - 3 * y2 + y3) * u ** 3));
};
const at = (s, u) => add(centre(s), normal(s), width(s) * u);
const range = (from, to, n = N) => Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
// Both sides run from the stem to the end, so colour can run down them together; the fill is the closed outline.
const sideA = path(range(0, 1).map((s) => at(s, 1))), sideB = path(range(0, 1).map((s) => at(s, -1)));
const outline = path([...range(0, 1).map((s) => at(s, 1)), ...range(1, 0).map((s) => at(s, -1))]) + "Z";
const ridges = RIDGES.map((u) => path(range(0.04, 0.975).map((s) => at(s, u))));
const STEM_D = "M14 13C12.9 10.8 12.8 8.5 14.1 6.9C15.1 5.7 16.9 5.5 18.1 6.3";
// The scar the flower leaves at the end of the pod.
const SCAR = at(1, 0);
// Volume (bloom): the light comes from the upper right, so the lower-left half of the pod is in shade and a highlight runs along the
// upper side; the seeds sit in two loose rows between the ridges.
const SHADE = path([...range(0.02, 0.985).map((s) => at(s, 0.12)), ...range(0.985, 0.02).map((s) => at(s, 1))]) + "Z";
const HIGHLIGHT = path(range(0.1, 0.62, 30).map((s) => at(s, -0.5)));
const SEEDS = range(0.15, 0.9, 21).map((s, i) => { const h = (Math.imul(i + 7, 2654435761) >>> 0) / 2 ** 32, [x, y] = at(s, (i % 2 ? 0.3 : -0.26) + (h - 0.5) * 0.12); return { x, y, s, r: 0.42 + 0.18 * h }; });

// The rotated frame along the chord (stem → end): bands and drops move along its x axis.
const MID = [(STEM[0] + END[0]) / 2, (STEM[1] + END[1]) / 2], ANGLE = Math.atan2(END[1] - STEM[1], END[0] - STEM[0]);
const local = ([x, y]) => { const dx = x - MID[0], dy = y - MID[1], c = Math.cos(-ANGLE), s = Math.sin(-ANGLE); return [dx * c - dy * s, dx * s + dy * c]; };
const frame = `translate(${f(MID[0])} ${f(MID[1])}) rotate(${f(ANGLE * 180 / Math.PI)})`;
const reach = Math.hypot(END[0] - MID[0], END[1] - MID[1]);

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

const E_OUT = "var(--atlas-ease-out,cubic-bezier(.22,1,.36,1))", E_INOUT = "var(--atlas-ease-inout,cubic-bezier(.65,0,.35,1))";
const E_TRAVEL = "var(--atlas-ease-travel,cubic-bezier(.3,.2,.1,1))", E_POP = "cubic-bezier(.34,1.56,.64,1)";

/**
 * @param {{ id?: string, variant?: "bloom" | "strands" | "swirl" | "orchid" }} [options] `id` namespaces classes, keyframes and ids (two marks
 *   inline on one page keep their own); `variant` is the way the colour gets in.
 * @returns {string} the SVG
 */
export function vanillaMark({ id = "vanilla", variant = "bloom" } = {}) {
  const line = (cls, d, extra = "") => `<path class="wm-line ${cls}" pathLength="100" d="${d}"${extra}/>`;
  // Gradients are referenced from attributes, never from the stylesheet: the rules of every copy of a mark on a page are one stylesheet,
  // so a url() in a rule would point every copy at the last copy's gradient (ReleaseMark gives each copy its own ids).
  const RB = "url(#wm-rainbow)", VN = "url(#wm-vanilla)";
  const shape = (paint) => { const ink = ` stroke="${paint === "c" ? RB : VN}"`; return `<path class="wm-fill wm-${paint}-f" d="${outline}"${paint === "c" ? ` fill="${RB}"` : ""}/>
${line(`wm-side wm-${paint}-s wm-a`, sideA, ink)}${line(`wm-side wm-${paint}-s wm-b`, sideB, ink)}
${ridges.map((d, i) => line(`wm-ridge wm-${paint}-s wm-r${i}`, d, ink)).join("")}
${line(`wm-stem wm-${paint}-s`, STEM_D, ink)}${paint === "c" && variant === "orchid" ? `<circle class="wm-line wm-scar" cx="${f(SCAR[0])}" cy="${f(SCAR[1])}" r=".7" stroke="${RB}"/>` : ""}`; };

  // The sheen: a wide soft band saturates the colour, a narrow one in its middle whitens the lines; both cross the pod once.
  const band = (cls, w) => `<rect class="wm-band ${cls}" x="${f(-w / 2)}" y="-30" width="${f(w)}" height="60" fill="url(#wm-band)"/>`;
  const sheen = `<mask id="wm-sheen-wide" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${frame}">${band("", 22)}</g></mask>
<mask id="wm-sheen-narrow" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><g transform="${frame}">${band("", 7)}</g></mask>`;
  const sheenLayer = `<g mask="url(#wm-sheen-wide)"><path class="wm-glow" d="${outline}" fill="${RB}"/></g>
<g mask="url(#wm-sheen-narrow)" class="wm-gloss"><path class="wm-gloss-f" d="${outline}"/>${line("wm-gloss-s", sideA)}${line("wm-gloss-s", sideB)}${ridges.map((d) => line("wm-gloss-s", d)).join("")}</g>`;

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
    const seeds = SEEDS.map(({ x, y, r, s }) => `<circle class="wm-seed" cx="${f(x)}" cy="${f(y)}" r="${f(r)}" style="animation-delay:${f(1.45 + (1 - s) * 0.8)}s"/>`).join("");
    const flower = `<g class="wm-flower">${PETALS.map((d, i) => `<g class="wm-petal wm-p${i}">${line("wm-petal-v", d, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c", d, ` style="stroke:${PETAL_COLORS[i]};fill:${PETAL_COLORS[i]}"`)}</g>`).join("")}${line("wm-petal-v wm-lip", LIP, ` style="stroke:${VN};fill:${VN}"`)}${line("wm-petal-c wm-lip", LIP, ` style="stroke:${RAINBOW[4]};fill:${RAINBOW[4]}"`)}</g>`;
    body = `<g class="wm-pop">
<path class="wm-halo" d="${outline}" fill="${RB}" filter="url(#wm-blur)"/>
<g class="wm-plain">${shape("v")}</g>
<g clip-path="url(#wm-clip)"><g transform="${frame}">${drops.map((_, i) => `<g class="wm-drop wm-d${i}"><ellipse rx="7.5" ry="4.4" fill="url(#wm-drop${i})"/></g>`).join("")}</g></g>
<g class="wm-color">${shape("c")}<path class="wm-shade" d="${SHADE}"/>${line("wm-light", HIGHLIGHT)}</g>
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

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" class="wm" role="img" aria-label="Atlas 5.3 Vivid Vanilla">
<title>Atlas 5.3 Vivid Vanilla</title><desc>Drátěný vanilkový lusk ve stylu loga Atlasu: vykreslí se ve vanilkové barvě, promíchá se do duhy, která navazuje na barvy loga, a nakonec po něm jednou přejede odlesk.</desc>
<defs>
<linearGradient id="wm-rainbow" x1="${STEM[0] - 2}" y1="${STEM[1] - 6}" x2="${END[0] + 2}" y2="${END[1] + 2}" gradientUnits="userSpaceOnUse">${RAINBOW.map((c, i) => `<stop offset="${f(i / 6)}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="wm-vanilla" x1="${STEM[0]}" y1="${STEM[1]}" x2="${END[0]}" y2="${END[1]}" gradientUnits="userSpaceOnUse"><stop class="wm-v0"/><stop offset="1" class="wm-v1"/></linearGradient>
<linearGradient id="wm-band"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="wm-clip"><path d="${outline}"/></clipPath>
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
.wm .wm-band{transform:translateX(${f(reach + 16)}px);animation:kf-sheen 1s ${E_INOUT} ${sheenAt}s both}
${css}
@keyframes kf-ink{0%{stroke-dashoffset:100;opacity:0}12%{opacity:1}100%{stroke-dashoffset:0;opacity:1}}
@keyframes kf-in{from{opacity:0}to{opacity:1}}
@keyframes kf-out{from{opacity:1}to{opacity:0}}
@keyframes kf-sheen{from{transform:translateX(${f(-reach - 16)}px)}to{transform:translateX(${f(reach + 16)}px)}}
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
for (const variant of ["bloom", "strands", "swirl", "orchid"]) {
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
  for (const variant of ["bloom", "strands", "swirl", "orchid"]) write(new URL(`components/dev/assets/vanilla-mark/${variant}.svg`, web), vanillaMark({ id: `vanilla-${variant}`, variant }));
}
