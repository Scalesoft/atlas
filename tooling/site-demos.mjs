// Records the release demos of the promo page: each live demo of the app's What's new splash
// (src/Atlas.Web/src/components/release/demos/<name>.vue) as one seamless round, a VP9 loop site/assets/demos/<name>.webm, and its
// finished picture, site/assets/demos/<name>.jpg (the poster, and all that shows under reduced motion). Run from the repository
// root, with the web dependencies (pnpm install in src/Atlas.Web) and Playwright (npm install in tests/browser, then
// npx playwright install chromium) in place:
//   node tooling/site-demos.mjs                 every demo a `demos:` line of the notes names that has no recording yet
//   node tooling/site-demos.mjs kanban people   these demos, recorded again
// Then run tooling/site-releases.mjs. It serves a small page from the Vite dev server for the time of the recording (written into
// src/Atlas.Web and removed again) that shows one demo in English, in the promo page's colours, at the size of the splash's demo cards and twice the pixels.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = process.cwd(), web = resolve(root, 'src/Atlas.Web'), out = resolve(root, 'site/assets/demos');
const port = 5199, FPS = 30, SCALE = 2;
/** The sizes of the splash's demo cards (ReleaseSplash): every demo as a card; the first of a release's `demos:` also twice as wide. */
const SIZES = { '': [360, 160], '-wide': [730, 160] };

const harnessHtml = `<!doctype html>
<html lang="en" data-mode="dark"><head><meta charset="UTF-8"><title>demo</title></head>
<body><div id="app"></div><script type="module" src="/src/siteDemoHarness.ts"></script></body></html>
`;
const harnessTs = `// Written by tooling/site-demos.mjs for the time of a recording: one release demo, full window, in the promo page's colours.
import { createApp, h } from "vue";
import "@fontsource-variable/dm-sans";
import "./styles/tailwind.css";
import "./shell.css";
import "./styles/palettes.css";
import "./styles/appearance.css";
import "./motion.css";
import "./styles/ai.css";
import "./styles/refresh.css";
import "./styles/refresh-theme.css";
import { releaseDemos } from "./whatsNew/releaseDemos";
import { textsLoaded } from "./i18n";

const q = new URLSearchParams(location.search);
const still = q.has("still");
const style = document.createElement("style");
style.textContent = \`html,body{margin:0;height:100%;overflow:hidden;background:#0b1533}#app{position:fixed;inset:0}
.cap{width:100vw;height:100vh;font-family:'DM Sans Variable',system-ui,sans-serif;color:var(--text);
--surface:#16224a;--line:rgba(160,175,255,.2);--text:#eef2ff;--muted:#a7b1d6;--accent:#89b5ff;--on-accent:#0b1030;background:#0d1736}
:where(.cap,.cap *){box-sizing:border-box;border:0 solid var(--line)}\`;
// the box model the application gives everything inside .atlas (shell.css, tailwind.css), as inside the splash
document.head.append(style);
// The round: useDemoLoop schedules a round's steps and, last in the same tick, the next round.
const calls: { t: number; d: number }[] = [];
const plain = window.setTimeout.bind(window);
window.setTimeout = ((fn: TimerHandler, d?: number, ...rest: unknown[]) => { calls.push({ t: performance.now(), d: d ?? 0 }); return plain(fn, d, ...rest); }) as typeof setTimeout;
plain(() => {
  const first = calls.find((c) => calls.filter((o) => Math.abs(o.t - c.t) < 4).length >= 3)!;
  // the round's length is the longest delay it schedules (its next round); the tick can take a while when a step measures layout
  const batch = calls.filter((c) => c.t >= first.t && c.t - first.t < 40);
  Object.assign(window, { roundStart: first.t, roundMs: Math.max(...batch.map((c) => c.d)) });
}, 1500);
const Demo = await releaseDemos[q.get("demo")!]!();
await textsLoaded();
createApp({ render: () => h("div", { class: "cap", "data-still": still ? "" : undefined }, [h(Demo)]) }).mount("#app");
Object.assign(window, { ready: true });
`;

function ffmpegPath() {
  const dirs = [process.env.PLAYWRIGHT_BROWSERS_PATH, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright'), join(homedir(), '.cache/ms-playwright'), join(homedir(), 'Library/Caches/ms-playwright')].filter(Boolean);
  for (const dir of dirs.filter(existsSync)) for (const sub of readdirSync(dir).filter((name) => name.startsWith('ffmpeg')).sort().reverse()) {
    const exe = readdirSync(join(dir, sub)).find((name) => name.startsWith('ffmpeg'));
    if (exe) return join(dir, sub, exe);
  }
  throw new Error('Playwright ffmpeg not found: run npx playwright install chromium in tests/browser');
}

/** [demo, suffix] pairs to record: the named ones (both sizes where they lead), or every one the notes name that has no recording. */
function wanted() {
  const notes = resolve(web, 'release-notes');
  const lines = readdirSync(notes).map((file) => /^demos: *(.+)$/m.exec(readFileSync(join(notes, file), 'utf8'))?.[1].split(/\s+/).filter((demo) => demo !== '-')).filter((line) => line?.length);
  const all = [...new Set(lines.flat())].flatMap((demo) => [[demo, ''], ...(lines.some((line) => line[0] === demo) ? [[demo, '-wide']] : [])]);
  if (process.argv.length > 2) return all.filter(([demo]) => process.argv.slice(2).includes(demo));
  return all.filter(([demo, suffix]) => !existsSync(join(out, `${demo}${suffix}.webm`)));
}

async function run(code, args, options) {
  const child = spawn(code, args, options);
  child.stderr?.on('data', (data) => process.stderr.write(data));
  return new Promise((ok, fail) => child.on('close', (status) => (status ? fail(new Error(`${code} exited ${status}`)) : ok())));
}

async function record(browser, ffmpeg, name, suffix) {
  const [W, H] = SIZES[suffix], file = `${name}${suffix}`;
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: 'dark', locale: 'en-US' });
  await context.addCookies([{ name: 'atlas-language', value: 'en', url: `http://127.0.0.1:${port}` }]);
  const page = await context.newPage(), url = `http://127.0.0.1:${port}/site-demo.html?demo=${name}`;
  await page.goto(`${url}&still`);
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `${file}.jpg`), type: 'jpeg', quality: 82 });
  // the round, frame by frame from the screencast, one exact round long so the loop is seamless
  const cdp = await context.newCDPSession(page), frames = [];
  cdp.on('Page.screencastFrame', (frame) => { frames.push({ t: frame.metadata.timestamp * 1000, data: frame.data }); cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {}); });
  await page.goto('about:blank');
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });
  await page.goto(url);
  await page.waitForFunction(() => window.roundMs > 0, null, { timeout: 60000 });
  const { start, ms } = await page.evaluate(() => ({ start: performance.timeOrigin + window.roundStart, ms: window.roundMs }));
  await page.waitForTimeout(ms + 800);
  await cdp.send('Page.stopScreencast');
  const sequence = [];
  for (let n = 0, i = 0; n < Math.round((ms / 1000) * FPS); n++) {
    const t = start + 60 + (n * 1000) / FPS;   // past the first paint; the clip still spans exactly one round
    while (i + 1 < frames.length && frames[i + 1].t <= t) i++;
    sequence.push(Buffer.from(frames[i].data, 'base64'));
  }
  const tmp = join(out, `${file}.mjpeg`);
  writeFileSync(tmp, Buffer.concat(sequence));
  try {
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', tmp,
      '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-pix_fmt', 'yuv420p', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', '-an', join(out, `${file}.webm`)]);
  } finally { unlinkSync(tmp); }
  await context.close();
  console.log(`recorded ${file} (${ms} ms)`);
}

const demos = wanted();
if (!demos.length) { console.log('every demo the notes name is recorded'); process.exit(0); }
const { chromium } = createRequire(resolve(root, 'tests/browser/package.json'))('playwright');
const ffmpeg = ffmpegPath();
mkdirSync(out, { recursive: true });
const html = resolve(web, 'site-demo.html'), ts = resolve(web, 'src/siteDemoHarness.ts');
writeFileSync(html, harnessHtml); writeFileSync(ts, harnessTs);
const vite = spawn(process.execPath, [resolve(web, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: web });
vite.stderr.on('data', (data) => process.stderr.write(data));
let browser;
try {
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('Vite did not start')), 120000);
    vite.stdout.on('data', (data) => { if (/ready in/.test(String(data))) { clearTimeout(timer); ok(); } });
    vite.on('close', (status) => fail(new Error(`Vite exited ${status}`)));
  });
  browser = await chromium.launch();
  for (const [demo, suffix] of demos) await record(browser, ffmpeg, demo, suffix);
} finally {
  await browser?.close();
  vite.kill();
  rmSync(html, { force: true }); rmSync(ts, { force: true });
}
