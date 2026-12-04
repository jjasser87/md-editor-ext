// Print / PDF options dialog: page size (named + custom inches), orientation, margins, scale.
// CSP-safe (createElement only). Resolves with a normalized page object, or null on cancel.
import './print-dialog.css';
import {
  PAGE_SIZES,
  PRINT_PAGE_PRESET_ORDER,
  MIN_CUSTOM_PAGE_INCHES,
  MAX_CUSTOM_PAGE_INCHES,
  MIN_SCALE_PERCENT,
  MAX_SCALE_PERCENT,
  normalizePrintPage,
  defaultPrintPage,
  validatePrintLayout,
  formatPrintPage,
} from './print-page.js';

const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'checked') node.checked = !!v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid != null && kid !== false) node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return node;
};

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * openPrintDialog({ initial, theme }) -> Promise<normalizedPage | null>
 * Cancel / Esc / backdrop -> null. Confirm -> normalized page (caller applies + prints).
 */
export function openPrintDialog({ initial, theme } = {}) {
  const start = normalizePrintPage(initial || defaultPrintPage());
  const overlay = el('div', { className: 'mdx-print-overlay', 'data-no-print': '' });
  if (theme === 'dark' || theme === 'light') overlay.dataset.theme = theme;

  const dialog = el('div', {
    className: 'mdx-print-dialog',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'mdx-print-title',
    tabindex: '-1',
  });

  const title = el('h2', { id: 'mdx-print-title', textContent: 'Print / PDF options' });
  const hint = el('p', {
    className: 'mdx-print-hint',
    textContent: 'Choose page size before printing or saving as PDF. Custom sizes use inches (for example 6.5×9).',
  });

  const sizeSelect = el('select', { id: 'mdx-print-size', 'aria-label': 'Page size' });
  for (const id of PRINT_PAGE_PRESET_ORDER) {
    const p = PAGE_SIZES[id];
    sizeSelect.append(el('option', { value: id, textContent: `${p.label} (${roundSize(p.widthIn)}×${roundSize(p.heightIn)} in)` }));
  }
  sizeSelect.append(el('option', { value: 'CUSTOM', textContent: 'Custom…' }));

  const portrait = el('input', { type: 'radio', name: 'mdx-print-orient', value: 'portrait', id: 'mdx-print-orient-portrait' });
  const landscape = el('input', { type: 'radio', name: 'mdx-print-orient', value: 'landscape', id: 'mdx-print-orient-landscape' });

  const widthIn = el('input', {
    type: 'number', id: 'mdx-print-width', min: String(MIN_CUSTOM_PAGE_INCHES), max: String(MAX_CUSTOM_PAGE_INCHES),
    step: '0.01', 'aria-label': 'Custom width in inches',
  });
  const heightIn = el('input', {
    type: 'number', id: 'mdx-print-height', min: String(MIN_CUSTOM_PAGE_INCHES), max: String(MAX_CUSTOM_PAGE_INCHES),
    step: '0.01', 'aria-label': 'Custom height in inches',
  });
  const customRow = el('div', { className: 'mdx-print-custom', hidden: true },
    widthIn, el('span', { textContent: '×' }), heightIn, el('span', { textContent: 'inches' }),
  );

  const marginTop = numInput('mdx-print-margin-top', 'Top');
  const marginRight = numInput('mdx-print-margin-right', 'Right');
  const marginBottom = numInput('mdx-print-margin-bottom', 'Bottom');
  const marginLeft = numInput('mdx-print-margin-left', 'Left');

  const scaleInput = el('input', {
    type: 'number', id: 'mdx-print-scale', min: String(MIN_SCALE_PERCENT), max: String(MAX_SCALE_PERCENT),
    step: '1', 'aria-label': 'Content scale percent',
  });

  const errorEl = el('p', { className: 'mdx-print-error', id: 'mdx-print-error', role: 'alert' });
  const cancelBtn = el('button', { type: 'button', id: 'mdx-print-cancel', textContent: 'Cancel' });
  const printBtn = el('button', { type: 'button', id: 'mdx-print-confirm', className: 'mdx-print-primary', textContent: 'Print' });

  const form = el('form', { className: 'mdx-print-form' },
    el('div', { className: 'mdx-print-row' }, el('label', { for: 'mdx-print-size', textContent: 'Page size' }), sizeSelect, customRow),
    el('div', { className: 'mdx-print-row' },
      el('span', { textContent: 'Orientation' }),
      el('div', { className: 'mdx-print-orient' },
        el('label', { for: 'mdx-print-orient-portrait' }, portrait, ' Portrait'),
        el('label', { for: 'mdx-print-orient-landscape' }, landscape, ' Landscape'),
      ),
    ),
    el('fieldset', { className: 'mdx-print-fieldset' },
      el('legend', { textContent: 'Margins (inches)' }),
      el('div', { className: 'mdx-print-margins' }, marginTop.wrap, marginRight.wrap, marginBottom.wrap, marginLeft.wrap),
    ),
    el('div', { className: 'mdx-print-row' },
      el('label', { for: 'mdx-print-scale', textContent: 'Scale (%)' }),
      scaleInput,
    ),
    errorEl,
    el('div', { className: 'mdx-print-actions' }, cancelBtn, printBtn),
  );

  dialog.append(title, hint, form);
  overlay.append(dialog);

  function fill(page) {
    const p = normalizePrintPage(page);
    sizeSelect.value = p.size === 'CUSTOM' || !PRINT_PAGE_PRESET_ORDER.includes(p.size) ? 'CUSTOM' : p.size;
    if (sizeSelect.value === 'CUSTOM' && p.size !== 'CUSTOM' && PAGE_SIZES[p.size]) {
      // Named size outside the short list → show as custom inches
      widthIn.value = String(roundSize(p.widthIn));
      heightIn.value = String(roundSize(p.heightIn));
    } else {
      widthIn.value = String(roundSize(p.widthIn));
      heightIn.value = String(roundSize(p.heightIn));
    }
    customRow.hidden = sizeSelect.value !== 'CUSTOM';
    portrait.checked = p.orientation !== 'landscape';
    landscape.checked = p.orientation === 'landscape';
    marginTop.input.value = String(p.margins.top);
    marginRight.input.value = String(p.margins.right);
    marginBottom.input.value = String(p.margins.bottom);
    marginLeft.input.value = String(p.margins.left);
    scaleInput.value = String(p.scale);
    syncError();
  }

  function read() {
    const size = sizeSelect.value;
    return normalizePrintPage({
      size,
      orientation: landscape.checked ? 'landscape' : 'portrait',
      widthIn: Number(widthIn.value),
      heightIn: Number(heightIn.value),
      scale: Number(scaleInput.value),
      margins: {
        top: Number(marginTop.input.value),
        right: Number(marginRight.input.value),
        bottom: Number(marginBottom.input.value),
        left: Number(marginLeft.input.value),
      },
    });
  }

  function syncError() {
    // Validate against the raw form (before normalize soft-fixes margins).
    const candidate = {
      size: sizeSelect.value,
      orientation: landscape.checked ? 'landscape' : 'portrait',
      widthIn: Number(widthIn.value),
      heightIn: Number(heightIn.value),
      scale: Number(scaleInput.value),
      margins: {
        top: Number(marginTop.input.value),
        right: Number(marginRight.input.value),
        bottom: Number(marginBottom.input.value),
        left: Number(marginLeft.input.value),
      },
    };
    if (sizeSelect.value === 'CUSTOM') {
      const w = Number(widthIn.value);
      const h = Number(heightIn.value);
      if (!Number.isFinite(w) || !Number.isFinite(h)
        || w < MIN_CUSTOM_PAGE_INCHES || w > MAX_CUSTOM_PAGE_INCHES
        || h < MIN_CUSTOM_PAGE_INCHES || h > MAX_CUSTOM_PAGE_INCHES) {
        errorEl.textContent = `Custom width and height must each be between ${MIN_CUSTOM_PAGE_INCHES} and ${MAX_CUSTOM_PAGE_INCHES} inches`;
        printBtn.disabled = true;
        return;
      }
    }
    const err = validatePrintLayout(candidate);
    errorEl.textContent = err || '';
    printBtn.disabled = !!err;
  }

  sizeSelect.addEventListener('change', () => {
    customRow.hidden = sizeSelect.value !== 'CUSTOM';
    if (sizeSelect.value !== 'CUSTOM' && PAGE_SIZES[sizeSelect.value]) {
      const p = PAGE_SIZES[sizeSelect.value];
      widthIn.value = String(roundSize(p.widthIn));
      heightIn.value = String(roundSize(p.heightIn));
    }
    syncError();
  });
  for (const input of [widthIn, heightIn, scaleInput, marginTop.input, marginRight.input, marginBottom.input, marginLeft.input, portrait, landscape]) {
    input.addEventListener('input', syncError);
    input.addEventListener('change', syncError);
  }

  fill(start);

  const prevFocus = document.activeElement;
  let settled = false;
  let resolve;
  const promise = new Promise((r) => { resolve = r; });

  function close(value) {
    if (settled) return;
    settled = true;
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (prevFocus && typeof prevFocus.focus === 'function') {
      try { prevFocus.focus(); } catch { /* ignore */ }
    }
    resolve(value);
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
    if (e.key !== 'Tab') return;
    const nodes = [...dialog.querySelectorAll(FOCUSABLE)].filter((n) => !n.disabled && !n.hidden && n.getClientRects().length);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  cancelBtn.addEventListener('click', () => close(null));
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(null); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    syncError();
    if (printBtn.disabled) return;
    close(read());
  });
  printBtn.addEventListener('click', () => {
    syncError();
    if (printBtn.disabled) return;
    close(read());
  });
  document.addEventListener('keydown', onKey, true);

  document.body.append(overlay);
  queueMicrotask(() => sizeSelect.focus());

  return promise;
}

function numInput(id, label) {
  const input = el('input', {
    type: 'number', id, min: '0', max: String(MAX_CUSTOM_PAGE_INCHES), step: '0.01', 'aria-label': `${label} margin in inches`,
  });
  const wrap = el('label', { for: id }, label, input);
  return { input, wrap };
}

function roundSize(n) {
  const r = Math.round(n * 1000) / 1000;
  return Number.isInteger(r) ? String(r) : String(r);
}

export { formatPrintPage, normalizePrintPage, defaultPrintPage };
