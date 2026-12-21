import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutResume, pageFit, paginate, wrap, wrapItems } from '../src/lib/layout.ts';
import { resolveResume } from '../src/lib/resume.ts';
import { entry, library, measure, resumeOf, section, style } from './helpers.mjs';

const chars = (run) => run.text.length;
const textOf = (runs) => runs.map((r) => r.text).join('');
const block = (height, extra = {}) => ({
  type: 'text', size: 10, align: 'left', indent: 0, lineHeight: 10, height, before: 0,
  keepWithNext: false, rule: false, lines: Array.from({ length: height / 10 }, () => ({ runs: [] })), ...extra,
});

test('wrapping keeps words whole, styles separate, and all text', () => {
  const lines = wrap([{ text: 'Languages:', bold: true }, { text: ' Rust, Go and TypeScript' }], 16, chars);
  assert.deepEqual(lines.map(textOf), ['Languages: Rust,', 'Go and', 'TypeScript']);
  assert.equal(lines[0][0].bold, true);
  assert.equal(lines[0][1].text, ' Rust,');
  // A word formed by two styles is not broken where the style changes.
  assert.deepEqual(wrap([{ text: 'aa bb' }, { text: 'cc', bold: true }], 5, chars).map(textOf), ['aa', 'bbcc']);
});
test('contact details stay whole and separators never end a line', () => {
  const items = ['Toronto, ON', '416 555 0100', 'ada@example.com'].map((text) => ({ text }));
  assert.deepEqual(wrapItems(items, ' | ', 28, chars).map(textOf), ['Toronto, ON | 416 555 0100', 'ada@example.com']);
  assert.deepEqual(wrapItems(items, ' | ', 12, chars).map(textOf), ['Toronto, ON', '416 555 0100', 'ada@example.', 'com']);
});
test('a word wider than the line is split instead of clipped', () => {
  const lines = wrap([{ text: 'see https://example.com/averylongpath 👩‍💻👩‍💻' }], 10, chars);
  assert.equal(lines.map(textOf).join('').replace(/\s/g, ''), 'seehttps://example.com/averylongpath👩‍💻👩‍💻');
  assert.ok(lines.every((l) => textOf(l).length <= 10));
});
test('headings never end a page and blocks are never split', () => {
  const pages = paginate([block(80), block(10, { keepWithNext: true }), block(20)], 100);
  assert.deepEqual(pages.map((p) => p.blocks.length), [1, 2]);
  assert.equal(pages[1].blocks[0].y, 0);
});
test('content that exactly fills a page stays on one page', () => {
  assert.equal(paginate([block(50), block(50)], 100).length, 1);
  assert.equal(paginate([block(50), block(50, { before: 1 })], 100).length, 2);
});
test('space above a block is dropped at the top of a page', () => {
  const [, second] = paginate([block(90), block(50, { before: 20 })], 100);
  assert.equal(second.blocks[0].y, 0);
  assert.equal(second.used, 50);
});
test('a block taller than a page continues on the next without losing lines', () => {
  const pages = paginate([block(30), block(250)], 100);
  const total = pages.flatMap((p) => p.blocks).reduce((n, b) => n + b.lines.length, 0);
  assert.equal(total, 28);
  assert.ok(pages.every((p) => p.used <= 100));
});
test('an oversized group falls back to normal page breaks', () => {
  const pages = paginate([block(60, { keepWithNext: true }), block(60)], 100);
  assert.deepEqual(pages.map((p) => p.blocks.length), [1, 1]);
});

const long = (count) => library([section('experience', Array.from({ length: count }, (_, i) => entry(`job${i}`, {
  organization: 'Acme', startDate: '2020-01', endDate: 'present', location: 'Toronto, ON',
  bullets: Array.from({ length: 5 }, (_, n) => `Delivered result number ${n} for customers across several regions and teams, improving reliability`),
})))], { fullName: 'Ada Example', email: 'ada@example.com', links: ['https://github.com/ada'] });
const layout = (lib, changes = {}) =>
  layoutResume(resolveResume(resumeOf(lib), lib), { ...style, ...changes }, measure);

test('nothing is drawn outside the margins and every word is kept', () => {
  const lib = long(12);
  const result = layout(lib);
  assert.ok(result.pages.length > 1);
  for (const page of result.pages) {
    assert.ok(page.used <= result.contentHeight + 0.5);
    for (const b of page.blocks) {
      assert.ok(b.y + b.height <= result.contentHeight + 0.5);
      for (const line of b.lines) {
        const width = [...line.runs, ...(line.right || [])].reduce((n, r) => n + measure(r.text, { size: b.size, bold: r.bold }), 0);
        assert.ok(b.indent + width <= result.contentWidth, `${textOf(line.runs)} fits`);
      }
    }
  }
  const words = (text) => text.replace(/\s+/g, ' ').trim();
  const drawn = result.pages.flatMap((p) => p.blocks).filter((b) => b.type === 'bullet').map((b) => words(b.lines.map((l) => textOf(l.runs)).join(' ')));
  assert.deepEqual(drawn, lib.sections[0].entries.flatMap((e) => e.bullets));
});
test('fit reports lines over the limit and lines still free', () => {
  assert.equal(pageFit(layout(long(1))).status, 'fits');
  assert.ok(pageFit(layout(long(1))).lines > 20);
  const over = layout(long(12));
  const fit = pageFit(over);
  assert.equal(fit.status, 'over');
  assert.equal(over.free, 0);
  assert.equal(fit.lines, Math.ceil(over.pages.slice(1).reduce((n, p) => n + p.used, 0) / over.line));
  assert.equal(pageFit(layout(long(12), { pageLimit: 10 })).status, 'fits');
});
test('typography, margins, and page size change the layout', () => {
  const lib = long(4);
  const height = (changes) => layout(lib, { pageLimit: 10, ...changes }).pages.reduce((n, p) => n + p.used, 0);
  assert.ok(height({ fontSize: 13 }) > height({ fontSize: 9 }));
  assert.ok(height({ lineHeight: 1.6 }) > height({ lineHeight: 1 }));
  assert.ok(height({ margins: { top: 1, right: 2, bottom: 1, left: 2 } }) > height({}));
  assert.ok(layout(lib, { pageSize: 'a4' }).height > layout(lib).height);
});
test('an empty resume is one blank page', () => {
  const result = layout(library([section('projects')]));
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].blocks.length, 0);
});
