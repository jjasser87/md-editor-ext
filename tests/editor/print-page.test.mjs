import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE_SIZES,
  parsePageSizeValue,
  resolvePageSize,
  normalizePrintPage,
  validatePrintLayout,
  printPageCssSize,
  printPageCssMargin,
  printPageElectronOptions,
  formatPrintPage,
  applyPrintPageStyle,
  MIN_CUSTOM_PAGE_INCHES,
  MAX_CUSTOM_PAGE_INCHES,
} from '../../src/editor/print-page.js';

test('named sizes match extract_articles-style catalog', () => {
  assert.equal(PAGE_SIZES.LETTER.widthIn, 8.5);
  assert.equal(PAGE_SIZES.LETTER.heightIn, 11);
  assert.equal(PAGE_SIZES.A4.widthIn, 210 / 25.4);
  assert.equal(PAGE_SIZES.EXECUTIVE.widthIn, 7.25);
  assert.equal(parsePageSizeValue('letter'), 'LETTER');
  assert.equal(parsePageSizeValue('A4'), 'A4');
  assert.equal(parsePageSizeValue('6.5x9'), '6.5x9');
  assert.equal(parsePageSizeValue('6.5 × 9 in'), '6.5x9');
  assert.equal(parsePageSizeValue('1x1'), null); // below min
  assert.equal(parsePageSizeValue('201x10'), null);
});

test('resolvePageSize returns inches for names and custom', () => {
  assert.deepEqual(resolvePageSize('LETTER'), { widthIn: 8.5, heightIn: 11, size: 'LETTER' });
  assert.deepEqual(resolvePageSize('6.5x9'), { widthIn: 6.5, heightIn: 9, size: 'CUSTOM' });
});

test('normalizePrintPage defaults to Letter portrait 100% with ~0.7" margins', () => {
  const p = normalizePrintPage(null);
  assert.equal(p.size, 'LETTER');
  assert.equal(p.orientation, 'portrait');
  assert.equal(p.scale, 100);
  assert.equal(p.margins.top, 0.7);
  assert.equal(p.margins.left, 0.72);
});

test('validatePrintLayout rejects margins that leave < 0.5" usable', () => {
  assert.equal(validatePrintLayout({
    size: 'LETTER', widthIn: 8.5, heightIn: 11,
    margins: { top: 0.7, right: 4.1, bottom: 0.7, left: 4.1 },
  }), 'Margins must leave at least 0.5 inches of usable page width');
  assert.equal(validatePrintLayout({
    size: 'LETTER', widthIn: 8.5, heightIn: 11,
    margins: { top: 0.7, right: 0.72, bottom: 0.72, left: 0.72 },
  }), null);
});

test('CSS @page size and margins are inch-based', () => {
  const p = normalizePrintPage({ size: 'A4', orientation: 'landscape', scale: 125, margins: { uniform: 0.5 } });
  const round3 = (n) => Math.round(n * 1000) / 1000;
  assert.equal(printPageCssSize(p), `${round3(297 / 25.4)}in ${round3(210 / 25.4)}in`);
  assert.equal(printPageCssMargin(p), '0.5in 0.5in 0.5in 0.5in');
  assert.match(formatPrintPage(p), /A4, landscape, 125%/);
});

test('custom 6.5x9 and Electron options', () => {
  const p = normalizePrintPage({ size: 'CUSTOM', widthIn: 6.5, heightIn: 9, orientation: 'portrait', scale: 100 });
  assert.equal(printPageCssSize(p), '6.5in 9in');
  const el = printPageElectronOptions(p);
  assert.equal(el.pageSize.width, Math.round(6.5 * 25.4 * 1000));
  assert.equal(el.pageSize.height, Math.round(9 * 25.4 * 1000));
  assert.equal(el.landscape, false);
  assert.equal(el.scaleFactor, 100);
});

test('applyPrintPageStyle writes @page rule and scale var', () => {
  // Minimal document stub for node:test without jsdom dependency for style application.
  const styles = [];
  const root = {
    style: { setProperty(k, v) { this[k] = v; }, getPropertyValue(k) { return this[k]; } },
    dataset: {},
  };
  const doc = {
    documentElement: root,
    getElementById: (id) => styles.find((s) => s.id === id) || null,
    createElement: (tag) => {
      const el = { tagName: tag.toUpperCase(), id: '', textContent: '' };
      return el;
    },
    head: { appendChild(el) { styles.push(el); } },
  };
  applyPrintPageStyle({ size: 'LETTER', orientation: 'landscape', scale: 90, margins: { uniform: 0.6 } }, doc);
  assert.equal(styles.length, 1);
  assert.match(styles[0].textContent, /size:\s*11in 8\.5in/);
  assert.match(styles[0].textContent, /margin:\s*0\.6in 0\.6in 0\.6in 0\.6in/);
  assert.equal(root.style['--mdx-print-scale'], '0.9');
  assert.equal(root.dataset.printPage, 'LETTER');
  assert.equal(root.dataset.printOrientation, 'landscape');
  assert.ok(MIN_CUSTOM_PAGE_INCHES === 2 && MAX_CUSTOM_PAGE_INCHES === 200);
});
