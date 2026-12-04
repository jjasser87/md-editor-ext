// Print / PDF page dimensions, margins, and scale.
// Model mirrors the article-extractor PDF options (named sizes + custom WIDTHxHEIGHT in inches,
// inch-based margins, 25–200% scale). Applied via a document <style> (@page size/margin) and a
// CSS variable for content scale so Chromium / Electron Save-as-PDF honor the choice.

export const PRINT_PAGE_STORAGE_KEY = 'mdwe.printPage';

/** Named sizes in inches (portrait). Same names as reportlab / extract_articles.py PAGE_SIZES. */
export const PAGE_SIZES = Object.freeze({
  LETTER: { widthIn: 8.5, heightIn: 11, label: 'Letter' },
  HALF_LETTER: { widthIn: 5.5, heightIn: 8.5, label: 'Half Letter' },
  LEGAL: { widthIn: 8.5, heightIn: 14, label: 'Legal' },
  GOV_LETTER: { widthIn: 8, heightIn: 10.5, label: 'Government Letter' },
  GOV_LEGAL: { widthIn: 8.5, heightIn: 13, label: 'Government Legal' },
  JUNIOR_LEGAL: { widthIn: 5, heightIn: 8, label: 'Junior Legal' },
  TABLOID: { widthIn: 11, heightIn: 17, label: 'Tabloid' },
  LEDGER: { widthIn: 17, heightIn: 11, label: 'Ledger' },
  EXECUTIVE: { widthIn: 7.25, heightIn: 10.5, label: 'Executive' },
  A3: { widthIn: 297 / 25.4, heightIn: 420 / 25.4, label: 'A3' },
  A4: { widthIn: 210 / 25.4, heightIn: 297 / 25.4, label: 'A4' },
  A5: { widthIn: 148 / 25.4, heightIn: 210 / 25.4, label: 'A5' },
  A6: { widthIn: 105 / 25.4, heightIn: 148 / 25.4, label: 'A6' },
  B4: { widthIn: 250 / 25.4, heightIn: 353 / 25.4, label: 'B4' },
  B5: { widthIn: 176 / 25.4, heightIn: 250 / 25.4, label: 'B5' },
});

/** Presets shown in the print dialog (full PAGE_SIZES remains available for resolve). */
export const PRINT_PAGE_PRESET_ORDER = Object.freeze([
  'LETTER', 'LEGAL', 'TABLOID', 'LEDGER', 'HALF_LETTER', 'EXECUTIVE', 'A3', 'A4', 'A5', 'A6', 'B5',
]);

export const CUSTOM_PAGE_SIZE_RE = /^\s*(\d+(?:\.\d+)?)\s*(?:in(?:ches?)?\.?)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:in(?:ches?)?\.?)?\s*$/i;

export const MIN_CUSTOM_PAGE_INCHES = 2;
export const MAX_CUSTOM_PAGE_INCHES = 200;
export const MIN_USABLE_PAGE_INCHES = 0.5;
export const DEFAULT_MARGIN_TOP_INCHES = 0.7;
export const DEFAULT_MARGIN_OTHER_INCHES = 0.72;
export const MIN_SCALE_PERCENT = 25;
export const MAX_SCALE_PERCENT = 200;

const STYLE_ID = 'mdx-print-page-style';
const INCH_MM = 25.4;

const DEFAULT_PAGE = Object.freeze({
  size: 'LETTER',
  orientation: 'portrait',
  widthIn: 8.5,
  heightIn: 11,
  scale: 100,
  margins: Object.freeze({
    top: DEFAULT_MARGIN_TOP_INCHES,
    right: DEFAULT_MARGIN_OTHER_INCHES,
    bottom: DEFAULT_MARGIN_OTHER_INCHES,
    left: DEFAULT_MARGIN_OTHER_INCHES,
  }),
});

const round3 = (n) => Math.round(n * 1000) / 1000;

function clampCustomInches(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  if (v < MIN_CUSTOM_PAGE_INCHES || v > MAX_CUSTOM_PAGE_INCHES) return null;
  return round3(v);
}

function clampMarginInches(n, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0 || v > MAX_CUSTOM_PAGE_INCHES) return fallback;
  return round3(v);
}

function clampScale(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 100;
  return Math.min(MAX_SCALE_PERCENT, Math.max(MIN_SCALE_PERCENT, Math.round(v)));
}

/** Parse a named size or custom "WIDTHxHEIGHT" (inches). Returns null if invalid. */
export function parsePageSizeValue(value) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const name = raw.toUpperCase().replace(/\s+/g, '_');
  if (Object.prototype.hasOwnProperty.call(PAGE_SIZES, name)) return name;

  const match = CUSTOM_PAGE_SIZE_RE.exec(raw);
  if (!match) return null;
  const widthIn = clampCustomInches(match[1]);
  const heightIn = clampCustomInches(match[2]);
  if (widthIn == null || heightIn == null) return null;
  return `${widthIn}x${heightIn}`;
}

/** Resolve a named size or custom "WxH" string to portrait width/height in inches. */
export function resolvePageSize(value) {
  const normalized = parsePageSizeValue(value);
  if (!normalized) return { widthIn: DEFAULT_PAGE.widthIn, heightIn: DEFAULT_PAGE.heightIn, size: 'LETTER' };
  if (Object.prototype.hasOwnProperty.call(PAGE_SIZES, normalized)) {
    const p = PAGE_SIZES[normalized];
    return { widthIn: p.widthIn, heightIn: p.heightIn, size: normalized };
  }
  const match = CUSTOM_PAGE_SIZE_RE.exec(normalized);
  return {
    widthIn: Number(match[1]),
    heightIn: Number(match[2]),
    size: 'CUSTOM',
  };
}

export function resolveMargins(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const uniform = raw.uniform != null ? Number(raw.uniform) : null;
  const fallbackTop = Number.isFinite(uniform) ? uniform : DEFAULT_MARGIN_TOP_INCHES;
  const fallbackOther = Number.isFinite(uniform) ? uniform : DEFAULT_MARGIN_OTHER_INCHES;
  return {
    top: clampMarginInches(raw.top, fallbackTop),
    right: clampMarginInches(raw.right, fallbackOther),
    bottom: clampMarginInches(raw.bottom, fallbackOther),
    left: clampMarginInches(raw.left, fallbackOther),
  };
}

/**
 * Return an error string if margins leave less than 0.5" usable area; otherwise null.
 * Does not soft-fix values — used by the dialog before confirm.
 */
export function validatePrintLayout(page) {
  const raw = page && typeof page === 'object' ? page : {};
  const orientation = raw.orientation === 'landscape' ? 'landscape' : 'portrait';
  let widthIn = Number(raw.widthIn);
  let heightIn = Number(raw.heightIn);
  const sizeKey = typeof raw.size === 'string' ? raw.size.toUpperCase().replace(/\s+/g, '_') : '';
  if (sizeKey && sizeKey !== 'CUSTOM' && Object.prototype.hasOwnProperty.call(PAGE_SIZES, sizeKey)) {
    widthIn = PAGE_SIZES[sizeKey].widthIn;
    heightIn = PAGE_SIZES[sizeKey].heightIn;
  }
  if (!Number.isFinite(widthIn) || !Number.isFinite(heightIn)) return 'Page size is invalid';
  if (orientation === 'landscape') {
    const t = widthIn; widthIn = heightIn; heightIn = t;
  }
  const m = resolveMargins(raw.margins || raw);
  if (widthIn - m.left - m.right < MIN_USABLE_PAGE_INCHES) {
    return `Margins must leave at least ${MIN_USABLE_PAGE_INCHES} inches of usable page width`;
  }
  if (heightIn - m.top - m.bottom < MIN_USABLE_PAGE_INCHES) {
    return `Margins must leave at least ${MIN_USABLE_PAGE_INCHES} inches of usable page height`;
  }
  return null;
}

/** Normalize stored / dialog / API input into a stable print-page object. */
export function normalizePrintPage(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const orientation = raw.orientation === 'landscape' ? 'landscape' : 'portrait';
  const scale = clampScale(raw.scale != null ? raw.scale : 100);

  let sizeKey = typeof raw.size === 'string' ? raw.size.trim() : '';
  if (!sizeKey && typeof raw.preset === 'string') sizeKey = raw.preset; // legacy field
  sizeKey = sizeKey.toUpperCase().replace(/\s+/g, '_');

  let widthIn;
  let heightIn;
  let size;

  if (sizeKey === 'CUSTOM' || raw.preset === 'custom') {
    widthIn = clampCustomInches(raw.widthIn ?? (raw.widthMm != null ? Number(raw.widthMm) / INCH_MM : null));
    heightIn = clampCustomInches(raw.heightIn ?? (raw.heightMm != null ? Number(raw.heightMm) / INCH_MM : null));
    if (widthIn == null || heightIn == null) {
      widthIn = DEFAULT_PAGE.widthIn;
      heightIn = DEFAULT_PAGE.heightIn;
      size = 'LETTER';
    } else {
      size = 'CUSTOM';
    }
  } else if (sizeKey && Object.prototype.hasOwnProperty.call(PAGE_SIZES, sizeKey)) {
    const known = PAGE_SIZES[sizeKey];
    widthIn = known.widthIn;
    heightIn = known.heightIn;
    size = sizeKey;
  } else if (sizeKey && CUSTOM_PAGE_SIZE_RE.test(sizeKey)) {
    const resolved = resolvePageSize(sizeKey);
    widthIn = resolved.widthIn;
    heightIn = resolved.heightIn;
    size = 'CUSTOM';
  } else {
    widthIn = DEFAULT_PAGE.widthIn;
    heightIn = DEFAULT_PAGE.heightIn;
    size = 'LETTER';
  }

  const margins = resolveMargins(raw.margins || raw);
  const page = { size, orientation, widthIn, heightIn, scale, margins };
  // If margins are impossible, fall back to defaults rather than blocking print.
  if (validatePrintLayout(page)) {
    page.margins = { ...DEFAULT_PAGE.margins };
  }
  return page;
}

export function defaultPrintPage() {
  return normalizePrintPage(DEFAULT_PAGE);
}

/** Physical width × height in inches after orientation. */
export function printPageDimensions(page) {
  const p = normalizePrintPage(page);
  if (p.orientation === 'landscape') return { widthIn: p.heightIn, heightIn: p.widthIn };
  return { widthIn: p.widthIn, heightIn: p.heightIn };
}

export function printPageCssSize(page) {
  const { widthIn, heightIn } = printPageDimensions(page);
  return `${round3(widthIn)}in ${round3(heightIn)}in`;
}

export function printPageCssMargin(page) {
  const m = normalizePrintPage(page).margins;
  return `${m.top}in ${m.right}in ${m.bottom}in ${m.left}in`;
}

/**
 * Electron webContents.print options.
 * Named pageSize when available; custom sizes as microns. Landscape flag for named sizes.
 */
export function printPageElectronOptions(page) {
  const p = normalizePrintPage(page);
  const landscape = p.orientation === 'landscape';
  const electronNames = {
    LETTER: 'Letter', LEGAL: 'Legal', TABLOID: 'Tabloid', LEDGER: 'Ledger',
    A3: 'A3', A4: 'A4', A5: 'A5',
  };
  if (p.size !== 'CUSTOM' && electronNames[p.size]) {
    return {
      pageSize: electronNames[p.size],
      landscape,
      margins: {
        marginType: 'custom',
        top: p.margins.top,
        bottom: p.margins.bottom,
        left: p.margins.left,
        right: p.margins.right,
      },
      scaleFactor: p.scale,
    };
  }
  const { widthIn, heightIn } = printPageDimensions(p);
  return {
    pageSize: {
      width: Math.round(widthIn * INCH_MM * 1000),
      height: Math.round(heightIn * INCH_MM * 1000),
    },
    landscape: false,
    margins: {
      marginType: 'custom',
      top: p.margins.top,
      bottom: p.margins.bottom,
      left: p.margins.left,
      right: p.margins.right,
    },
    scaleFactor: p.scale,
  };
}

export function formatPrintPage(page) {
  const p = normalizePrintPage(page);
  const orient = p.orientation === 'landscape' ? 'landscape' : 'portrait';
  const scale = p.scale === 100 ? '' : `, ${p.scale}%`;
  if (p.size === 'CUSTOM') {
    const { widthIn, heightIn } = printPageDimensions(p);
    return `Custom ${round3(widthIn)}×${round3(heightIn)} in (${orient})${scale}`;
  }
  const label = PAGE_SIZES[p.size]?.label || p.size;
  return `${label}, ${orient}${scale}`;
}

/**
 * Install/update <style id="mdx-print-page-style"> for @page size + margins,
 * and set --mdx-print-scale on <html> for content zoom in print.css.
 */
export function applyPrintPageStyle(page, doc = document) {
  const normalized = normalizePrintPage(page);
  const size = printPageCssSize(normalized);
  const margin = printPageCssMargin(normalized);
  let el = doc.getElementById(STYLE_ID);
  if (!el) {
    el = doc.createElement('style');
    el.id = STYLE_ID;
    (doc.head || doc.documentElement).appendChild(el);
  }
  el.textContent = `@page { size: ${size}; margin: ${margin}; }`;
  const root = doc.documentElement;
  if (root) {
    root.style.setProperty('--mdx-print-scale', String(normalized.scale / 100));
    root.dataset.printPage = normalized.size;
    root.dataset.printOrientation = normalized.orientation;
  }
  return normalized;
}

export function readStoredPrintPage(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return defaultPrintPage();
    const raw = storage.getItem(PRINT_PAGE_STORAGE_KEY);
    return normalizePrintPage(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultPrintPage();
  }
}

export function writeStoredPrintPage(storage, page) {
  const normalized = normalizePrintPage(page);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(PRINT_PAGE_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch { /* quota / private mode */ }
  return normalized;
}
