// Writes the releases of the promo page (site/, GitHub Pages, no build step) from the user-facing notes in
// src/Atlas.Web/release-notes: the Releases section of site/index.html (the newest named release open with its demos, then a
// shortcut to every named release with its patches) and a page per named release, site/releases/<major.minor>/index.html, with
// its fruit, highlights and demos, the full notes, its patch releases and the way to the previous and next one. Run from the
// repository root after a release adds or changes notes, and commit what it writes:
//   node tooling/site-releases.mjs
// English notes (<version>.en.md) are used where they exist, otherwise the Czech ones. A highlight shows a demo when the notes'
// `demos:` line names one and site/assets/demos/<demo>.webm exists (recorded by tooling/site-demos.mjs).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const notesDirectory = 'src/Atlas.Web/release-notes';
const github = 'https://github.com/Scalesoft/atlas/releases';
/** Releases before Atlas went open source have no GitHub release. */
const firstPublic = '5.0.0';
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const compare = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
/** „at level K …“ after a colon reads as a sentence of its own on the page. */
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline Markdown of the notes: `code`, **bold**, *italic*; everything else is text. */
export function inline(text) {
  return esc(text).split(/(`[^`]+`)/).map((part) => part.startsWith('`') && part.endsWith('`') && part.length > 1
    ? `<code>${part.slice(1, -1)}</code>`
    : part.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>')).join('');
}

/** The block Markdown of the notes (### headings, - lists, paragraphs) as HTML; headings become `level`. */
export function blocks(markdown, level = 3) {
  const out = []; let list = null, para = null;
  const flush = () => {
    if (para) out.push(`<p>${inline(para.join(' '))}</p>`);
    if (list) out.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`);
    para = list = null;
  };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^#{2,4} +(.+)$/.exec(line), item = /^[-*] +(.+)$/.exec(line);
    if (heading) { flush(); out.push(`<h${level}>${inline(heading[1])}</h${level}>`); }
    else if (item) { if (para) flush(); (list ??= []).push(item[1]); }
    else if (!line.trim()) flush();
    else if (list && /^\s/.test(line)) list[list.length - 1] += ` ${line.trim()}`;   // an item's continuation line
    else { if (list) flush(); (para ??= []).push(line.trim()); }
  }
  flush();
  return out.join('\n');
}

/** A release's notes: the header lines, the date, the highlights (`### Highlights` / `### Hlavně`) and the rest. */
export function parseNotes(version, raw, lang) {
  const note = { version, lang, highlights: [] };
  let text = raw.replace(/^﻿/, '');
  for (let m; (m = /^(codename|mark|cover|demos): *(.+?) *\r?\n/.exec(text)); text = text.slice(m[0].length)) note[m[1]] = m[2];
  note.demos = note.demos ? note.demos.split(/\s+/) : [];
  const date = /^\s*\*([^*\n]+)\*\s*$/m.exec(text);
  note.date = parseDate(date?.[1] ?? '');
  if (date) text = text.replace(date[0], '');
  const parts = text.split(/^(?=### )/m);
  const top = /^### +(Highlights|Hlavně) *\r?\n/;
  const highlights = parts.find((part) => top.test(part));
  if (highlights) {
    const lines = highlights.replace(top, '').split(/\r?\n/).filter((line) => line.trim());
    note.lead = lines.filter((line) => !/^- /.test(line)).join(' ');
    note.highlights = lines.filter((line) => /^- /.test(line)).map((line, index) => {
      const m = /^- \*\*(.+?)\*\*\s*(?:`([^`]+)`)?\s*:?\s*(.*)$/.exec(line);
      const demo = note.demos[index] && note.demos[index] !== '-' ? note.demos[index] : undefined;
      return m ? { title: m[1].replace(/:$/, ''), key: m[2], text: capital(m[3]), demo } : { title: '', text: line.slice(2), demo };
    });
  }
  note.body = parts.filter((part) => part !== highlights).join('').trim();
  return note;
}

/** „1 December 2026“ or the Czech „2. 11. 2026“ → { long: '1 December 2026', short: '1 Dec 2026' }. */
export function parseDate(text) {
  const cs = /^(\d{1,2})\. *(\d{1,2})\. *(\d{4})$/.exec(text.trim());
  const [day, month, year] = cs ? [+cs[1], +cs[2] - 1, cs[3]] : (() => { const m = /^(\d{1,2}) (\w+) (\d{4})$/.exec(text.trim()); return m ? [+m[1], months.indexOf(m[2]), m[3]] : [0, -1, '']; })();
  return month < 0 ? { long: text.trim(), short: text.trim() } : { long: `${day} ${months[month]} ${year}`, short: `${day} ${months[month].slice(0, 3)} ${year}` };
}

/** Every named release (one with a codename) with its patch releases, newest first. */
export function readReleases(root) {
  const directory = resolve(root, notesDirectory);
  const versions = [...new Set(readdirSync(directory).map((name) => /^(\d+\.\d+\.\d+)(\.en)?\.md$/.exec(name)?.[1]).filter(Boolean))].sort(compare);
  const read = (version) => {
    const english = resolve(directory, `${version}.en.md`);
    return existsSync(english) ? parseNotes(version, readFileSync(english, 'utf8'), 'en') : parseNotes(version, readFileSync(resolve(directory, `${version}.md`), 'utf8'), 'cs');
  };
  const notes = versions.map(read);
  const line = (version) => version.split('.').slice(0, 2).join('.');
  return notes.filter((note) => note.codename).map((note) => ({
    ...note, line: line(note.version),
    patches: notes.filter((patch) => !patch.codename && line(patch.version) === line(note.version) && compare(patch.version, note.version) > 0).reverse(),
  })).reverse();
}

// ---------- HTML ----------

const releaseUrl = (version) => `${github}/tag/v${version}`;
const isPublic = (version) => compare(version, firstPublic) >= 0;

/** The highlights of a release as cards, as on the app's What's new splash: a recorded demo on top where there is one, the first such
 *  card twice as wide (its wide recording; the narrow one on a phone). Keyboard shortcuts stay in the full notes. */
function highlights(release, assets, demoExists) {
  const video = (file, title, extra = '') => `<video${extra} muted loop playsinline preload="none" width="${file.endsWith('-wide') ? 730 : 360}" height="160" poster="${assets}demos/${file}.jpg" aria-label="${esc(title)}: a short demo"><source src="${assets}demos/${file}.webm" type="video/webm"></video>`;
  const cards = release.highlights.map((item, index) => {
    const demo = item.demo && demoExists(item.demo) ? item.demo : undefined;
    const wide = demo && index === 0 && demoExists(`${demo}-wide`);
    const media = !demo ? '' : wide
      ? `<div class="hcard-demo">${video(`${demo}-wide`, item.title, ' class="v-wide"')}${video(demo, item.title, ' class="v-narrow"')}</div>`
      : `<div class="hcard-demo">${video(demo, item.title)}</div>`;
    return `<li class="hcard${wide ? ' wide' : ''}">${media}<b>${inline(item.title)}</b><span>${inline(item.text)}</span></li>`;
  });
  return `<ul class="hcards"${release.lang === 'cs' && !release.visitor ? ' lang="cs"' : ''}>
          ${cards.join('\n          ')}
        </ul>`;
}

/** One shortcut per named release, its patches small beneath; `current` marks the release of the page. */
function shortcuts(releases, href, current) {
  return `<nav class="shortcuts" aria-label="All named releases">
        ${releases.map((release) => `<div class="cut${release.version === current ? ' is-current' : ''}">
          <a class="cut-main" href="${href(release)}"${release.version === current ? ' aria-current="page"' : ''}><span class="mark" data-mark="${release.mark}" data-still aria-hidden="true"></span><span><b>${release.line}</b><em>${esc(release.codename)}</em><small>${release.date.short}</small></span></a>
          ${release.patches.length ? `<span class="cut-patches">${release.patches.map((patch) => `<a href="${href(release)}#v${patch.version}">${patch.version}</a>`).join('')}</span>` : ''}
        </div>`).join('\n        ')}
      </nav>`;
}

/** The Releases section of the home page. */
export function homeSection(releases, demoExists) {
  const latest = releases[0];
  const page = (release) => `releases/${release.line}/`;
  return `<!-- releases:start (written by tooling/site-releases.mjs) -->
<section class="sec" id="releases">
  <div class="wrap">
    <div class="eyebrow">Releases</div>
    <h2>A new fruit <span class="grad">every few days.</span></h2>
    <p class="intro">Every named release gets a codename, a fruit and the next letter of the alphabet. Here is what the latest one brought; every release has a page of its own.</p>

    <div class="releases">
      <article class="latest glass rv" aria-labelledby="r-latest">
        <header class="rel-head">
          <span class="mark" data-mark="${latest.mark}" aria-hidden="true"></span>
          <div>
            <div class="ver"><span class="badge">Latest</span><span>${latest.date.long}</span></div>
            <h3 class="vnum" id="r-latest"><a href="${page(latest)}"><span>Atlas</span> ${latest.line}</a></h3>
            <p class="codename">${esc(latest.codename)}</p>
            ${latest.lead ? `<p class="say">${inline(latest.lead)}</p>` : ''}
          </div>
        </header>
        ${highlights(latest, 'assets/', demoExists)}
        <p class="rel-more"><a href="${page(latest)}">Everything in ${latest.line}${latest.patches.length ? ` and ${latest.patches.map((patch) => patch.version).join(', ')}` : ''} <span aria-hidden="true">→</span></a></p>
      </article>

      <div class="also">All named releases</div>
      ${shortcuts(releases, page)}
      <div class="more rv"><a class="btn ghost" href="${github}">All releases on GitHub <span aria-hidden="true">→</span></a></div>
    </div>
  </div>
</section>

<!-- releases:end -->`;
}

/** The page of one named release. */
export function releasePage(releases, index, demoExists, home) {
  const release = releases[index], newer = releases[index - 1], older = releases[index + 1];
  const head = home.slice(0, home.indexOf('<body>'))
    .replace(/<title>[^<]*<\/title>/, `<title>Atlas ${release.line} · ${esc(release.codename)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(`Atlas ${release.line} ${release.codename}: ${release.lead ?? 'what is new'}`.replace(/[`*]/g, ''))}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="Atlas ${release.line} · ${esc(release.codename)}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="https://scalesoft.github.io/atlas/releases/${release.line}/">`)
    .replace(/(href|src)="(assets\/|favicon\.svg)/g, '$1="../../$2');
  const nav = home.slice(home.indexOf('<header class="nav"'), home.indexOf('</header>') + '</header>'.length)
    .replace(/href="#top"/, 'href="../../"').replace(/href="#(\w+)"/g, 'href="../../#$1"').replace(/(src)="assets\//g, '$1="../../assets/');
  const footer = home.slice(home.indexOf('<footer>'), home.indexOf('</footer>') + '</footer>'.length)
    .replace(/href="#top"/, 'href="../../"').replace(/href="#(\w+)"/g, 'href="../../#$1"').replace(/(src)="assets\//g, '$1="../../assets/');
  const cs = release.lang === 'cs' ? ' lang="cs"' : '';
  const page = (other) => `../${other.line}/`;
  const patches = release.patches.map((patch) => `<details class="fold patch glass" id="v${patch.version}">
          <summary><span class="patch-name"><b>${patch.version}</b><small>${patch.date.long}</small></span><i class="chev" aria-hidden="true"></i></summary>
          <div class="fold-body"><div class="notes"${patch.lang === 'cs' ? ' lang="cs"' : ''}>
            ${blocks(patch.body, 4)}
            ${isPublic(patch.version) ? `<p class="rel-link"><a href="${releaseUrl(patch.version)}">${patch.version} on GitHub <span aria-hidden="true">↗</span></a></p>` : ''}
          </div></div>
        </details>`).join('\n        ');
  return `${head}<body>

${nav}

<main class="release-page">
  <div class="wrap">
    <p class="crumbs rv"><a href="../../#releases">Releases</a><span aria-hidden="true">/</span>Atlas ${release.line}</p>
    <header class="page-hero rv">
      <span class="mark" data-mark="${release.mark}" aria-hidden="true"></span>
      <div>
        <div class="ver">${index === 0 ? '<span class="badge">Latest</span>' : ''}<span>${release.date.long}</span></div>
        <h1 class="vnum"><span>Atlas</span> ${release.line}</h1>
        <p class="codename">${esc(release.codename)}</p>
        ${release.lead ? `<p class="say"${release.visitor ? '' : cs}>${inline(release.lead)}</p>` : ''}
      </div>
    </header>

    <section class="page-block rv">
      ${highlights(release, '../../assets/', demoExists)}
    </section>

    ${release.body ? `<section class="page-block rv">
      <h2 class="block-title">What is new in ${release.line}</h2>
      <div class="notes glass"${cs}>
        ${blocks(release.body, 3)}
        ${isPublic(release.version) ? `<p class="rel-link"><a href="${releaseUrl(release.version)}">Atlas ${release.version} on GitHub <span aria-hidden="true">↗</span></a></p>` : `<p class="rel-link">Released before Atlas went open source, so it has no GitHub release.</p>`}
      </div>
    </section>` : ''}

    ${release.patches.length ? `<section class="page-block rv">
      <h2 class="block-title">Patch releases</h2>
      <div class="patch-list">
        ${patches}
      </div>
    </section>` : ''}

    <nav class="pager rv" aria-label="Previous and next release">
      ${older ? `<a class="glass" rel="prev" href="${page(older)}"><small>← Before</small><b>${older.line}</b><span>${esc(older.codename)}</span></a>` : '<span></span>'}
      ${newer ? `<a class="glass next" rel="next" href="${page(newer)}"><small>After →</small><b>${newer.line}</b><span>${esc(newer.codename)}</span></a>` : '<span></span>'}
    </nav>

    <section class="page-block rv">
      <h2 class="block-title">All named releases</h2>
      ${shortcuts(releases, page, release.version)}
    </section>
  </div>
</main>

${footer}

<script src="../../assets/site.js"></script>
</body>
</html>
`;
}

/** Writes the home page's section and every release page; returns the paths written. */
/** The visitor wording of tooling/site-releases.json in place of the notes' lead and highlights, where a release has it. */
export function withVisitorWording(releases, wording) {
  return releases.map((release) => {
    const visitor = wording[release.line];
    return visitor ? { ...release, lead: visitor.lead ?? release.lead, highlights: visitor.highlights ?? release.highlights, visitor: true } : release;
  });
}

export function writeSite(root) {
  const wordingPath = resolve(root, 'tooling/site-releases.json');
  const releases = withVisitorWording(readReleases(root), existsSync(wordingPath) ? JSON.parse(readFileSync(wordingPath, 'utf8')) : {});
  for (const release of releases.filter((item) => !item.visitor)) console.warn(`${release.line} ${release.codename}: no visitor wording in tooling/site-releases.json, the notes' highlights are shown`);
  const demoExists = (demo) => existsSync(resolve(root, 'site/assets/demos', `${demo}.webm`));
  const homePath = resolve(root, 'site/index.html');
  const home = readFileSync(homePath, 'utf8');
  const section = /<!-- releases:start[^>]*-->[\s\S]*?<!-- releases:end -->/;
  if (!section.test(home)) throw new Error('site/index.html has no <!-- releases:start --> … <!-- releases:end --> section');
  const updated = home.replace(section, () => homeSection(releases, demoExists));
  writeFileSync(homePath, updated);
  const written = ['site/index.html'];
  releases.forEach((release, index) => {
    const directory = resolve(root, 'site/releases', release.line);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, 'index.html'), releasePage(releases, index, demoExists, updated));
    written.push(`site/releases/${release.line}/index.html`);
  });
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const path of writeSite(process.cwd())) console.log(`wrote ${path}`);
}
