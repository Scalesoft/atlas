import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { blocks, inline, parseDate, parseNotes, readReleases } from './site-releases.mjs';

test('inline Markdown escapes HTML and keeps code literal', () => {
  assert.equal(inline('**Kanban** `Alt <-`: *now* a < b'), '<b>Kanban</b> <code>Alt &lt;-</code>: <i>now</i> a &lt; b');
  assert.equal(inline('`**not bold**`'), '<code>**not bold**</code>');
});

test('blocks: headings, lists with continuation lines, paragraphs', () => {
  assert.equal(blocks('### New\nA line.\n- **One:** a\n  more\n- Two\n\nAfter.', 3),
    '<h3>New</h3>\n<p>A line.</p>\n<ul><li><b>One:</b> a more</li><li>Two</li></ul>\n<p>After.</p>');
});

test('notes: header lines, date, highlights with keys and demos, the rest as body', () => {
  const note = parseNotes('5.3.0', 'codename: Vivid Vanilla\nmark: vanilla\ndemos: kanban - people\n\n*1 December 2026*\n\n### Highlights\nA lead.\n'
    + '- **Kanban** `Alt ←/→`: cards.\n- **Header:** image.\n- **People:** who.\n\n### New\n- **X:** y.\n', 'en');
  assert.equal(note.codename, 'Vivid Vanilla');
  assert.deepEqual(note.date, { long: '1 December 2026', short: '1 Dec 2026' });
  assert.equal(note.lead, 'A lead.');
  assert.deepEqual(note.highlights.map((item) => [item.title, item.key, item.text, item.demo]),
    [['Kanban', 'Alt ←/→', 'Cards.', 'kanban'], ['Header', undefined, 'Image.', undefined], ['People', undefined, 'Who.', 'people']]);
  assert.match(note.body, /^### New/);
  assert.deepEqual(parseDate('2. 11. 2026'), { long: '2 November 2026', short: '2 Nov 2026' });
});

test('the repository notes: every named release has a mark and highlights, patches sit under their release', () => {
  const releases = readReleases(process.cwd());
  assert.ok(releases.length >= 7);
  for (const release of releases) {
    assert.ok(release.mark && release.highlights.length, `${release.version} has a mark and highlights`);
    for (const patch of release.patches) assert.equal(patch.version.split('.').slice(0, 2).join('.'), release.line);
  }
});

test('the visitor wording: every entry has its texts and names only recorded demos', () => {
  const wording = JSON.parse(readFileSync('tooling/site-releases.json', 'utf8'));
  const lines = new Set(readReleases(process.cwd()).map((release) => release.line));
  for (const [line, visitor] of Object.entries(wording).filter(([key]) => !key.startsWith('$'))) {
    assert.ok(lines.has(line), `${line} is a named release`);
    assert.ok(visitor.lead && visitor.highlights?.length, `${line} has a lead and highlights`);
    for (const item of visitor.highlights) {
      assert.ok(item.title && item.text, `${line}: every highlight has a title and a text`);
      if (item.demo) assert.ok(existsSync(`site/assets/demos/${item.demo}.webm`), `${line}: ${item.demo} is recorded (node tooling/site-demos.mjs)`);
    }
  }
});
