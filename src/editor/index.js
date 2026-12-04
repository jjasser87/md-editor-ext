// Public API: createEditor(containerEl, { markdown, onChange, theme }) -> editor handle.
import { Editor } from '@tiptap/core';
import { getExtensions, normalizeMarkdownOutput } from './extensions.js';
import { detectWarnings } from './markdown-fixes.js';
import { createToolbar } from './toolbar.js';
import { flushEdits, refreshTheme, prepareNodesForPrint, swapNodesForPrint, restoreNodesAfterPrint } from './mermaid-math.js';
import { applyPrintPageStyle, normalizePrintPage, defaultPrintPage, printPageElectronOptions } from './print-page.js';
import 'katex/dist/katex.min.css'; // bundled locally by Vite (fonts emitted next to the CSS, relative url())
import './editor.css';
import './print.css'; // @media print only (plus one display:none helper); must come after editor.css

const DEBOUNCE_MS = 250;

export function createEditor(containerEl, { markdown = '', onChange, onWarnings, theme = 'light', imageResolver } = {}) {
  if (!containerEl) throw new Error('createEditor: container element required');

  const root = document.createElement('div');
  root.className = 'mdx-root';
  root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  const body = document.createElement('div'); body.className = 'mdx-body';
  const wys = document.createElement('div'); wys.className = 'mdx-wysiwyg';
  const src = document.createElement('textarea');
  src.className = 'mdx-source'; src.hidden = true; src.spellcheck = false;
  src.setAttribute('aria-label', 'Markdown source');
  // Print-only mirror of the whole-document source view (a <textarea> prints clipped): filled on beforeprint / prepareForPrint.
  const printSrc = document.createElement('pre'); printSrc.className = 'mdx-print-source'; printSrc.setAttribute('aria-hidden', 'true');
  body.append(wys, src, printSrc);
  containerEl.appendChild(root);

  let sourceMode = false;
  let silent = false;       // true while applying programmatic content
  let timer = null;
  let destroyed = false;

  // Byte-exact baseline: the markdown text last loaded (setMarkdown / initial / source->WYSIWYG re-parse / markSaved)
  // and the ProseMirror doc it produced. While the doc is unchanged, getMarkdown() returns the text verbatim, so an
  // unedited open+save never rewrites the user's file. Once edited, the whole doc is serialized (normalized).
  let baseMd = markdown == null ? '' : String(markdown);
  let baseDoc = null;
  // Text considered "saved" by the host (last setMarkdown / markSaved); isModified() compares against it.
  let savedMd = baseMd;

  // Node views (mermaid/math) commit their debounced source edits before we look at the doc.
  const serialize = () => { flushEdits(editor); return normalizeMarkdownOutput(editor.getMarkdown()); };
  const docUnchanged = () => { flushEdits(editor); return baseDoc !== null && editor.state.doc.eq(baseDoc); };
  const wysMarkdown = () => (docUnchanged() ? baseMd : serialize());
  // Whole-document Source view (BUG-28): a <textarea> cannot hold CR, so an unedited CRLF file would come back as LF.
  // Remember the exact text shown and its textarea-normalized form; while the textarea still equals the latter,
  // getMarkdown() returns the exact original bytes.
  let srcExact = '', srcNorm = '';
  const setSrc = (text) => { srcExact = text; src.value = text; srcNorm = src.value; };
  const srcText = () => (src.value === srcNorm ? srcExact : src.value);
  const getMarkdown = () => (sourceMode ? srcText() : wysMarkdown());

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; if (!destroyed && onChange) onChange(getMarkdown()); }, DEBOUNCE_MS);
  }
  let warnings = [];
  function loadIntoEditor(md) {
    silent = true;
    // addToHistory:false -> loading is not an undo step (Ctrl+Z can't blank the freshly opened file)
    try { editor.chain().setMeta('addToHistory', false).setContent(md || '', { contentType: 'markdown', emitUpdate: false }).run(); }
    finally { silent = false; }
    baseMd = md || ''; baseDoc = editor.state.doc;
    try { warnings = detectWarnings(editor.markdown, md || ''); } catch { warnings = []; }
    if (onWarnings) { try { onWarnings(warnings.slice()); } catch { /* host callback errors must not break loading */ } }
  }

  const editor = new Editor({
    element: wys,
    extensions: getExtensions({ imageResolver }),
    content: '',
    contentType: 'markdown',
    onUpdate: () => { if (!silent) schedule(); },
  });

  const toolbar = createToolbar(editor, { onToggleSource: () => setSourceMode(!sourceMode), isSourceMode: () => sourceMode });
  root.append(toolbar.el, body);
  loadIntoEditor(markdown);

  src.addEventListener('input', () => schedule());
  src.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) { // insert 2 spaces instead of leaving the textarea
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en } = src;
      src.setRangeText('  ', s, en, 'end');
      schedule();
    }
  });
  const onKey = (e) => {
    if (e.target && e.target.closest && e.target.closest('.mdx-node')) return; // per-block source fields own their keys
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k' && !sourceMode) {
      e.preventDefault(); toolbar.openLink();
    }
  };
  wys.addEventListener('keydown', onKey);

  function setMarkdown(md) {
    md = md == null ? '' : String(md);
    if (sourceMode) setSrc(md); // WYSIWYG reloaded when leaving source mode
    else loadIntoEditor(md);
    if (sourceMode) loadIntoEditor(md); // keep both in sync
    savedMd = md;
    clearTimeout(timer); timer = null; // programmatic change: no onChange
  }
  /** True when the current content differs from the last loaded/saved text (setMarkdown / markSaved). */
  function isModified() {
    return getMarkdown() !== savedMd;
  }
  /** Reset the baseline to the current content: afterwards an unedited getMarkdown() is byte-exact w.r.t. what was saved. */
  function markSaved() {
    const md = getMarkdown();
    savedMd = md;
    // In source mode the text is re-parsed (and the doc baseline set) when leaving source mode.
    if (!sourceMode) { baseMd = md; baseDoc = editor.state.doc; }
    return md;
  }
  // ---- printing: see EDITOR_NOTES.md "Print". Nothing here touches the ProseMirror doc, so getMarkdown()/isModified()/onChange are unaffected. ----
  let printing = false;
  const fillPrintSource = () => { printSrc.textContent = sourceMode ? srcText() : ''; };
  function enterPrint() {
    if (destroyed) return;
    printing = true;
    try { fillPrintSource(); swapNodesForPrint(editor); } catch { /* printing must never throw */ }
  }
  function leavePrint() {
    printing = false;
    try { restoreNodesAfterPrint(editor); printSrc.textContent = ''; } catch { /* ignore */ }
  }
  const onBeforePrint = () => enterPrint();
  const onAfterPrint = () => leavePrint();
  const printMq = typeof matchMedia === 'function' ? matchMedia('print') : null;
  const onPrintMq = (e) => { if (e.matches) enterPrint(); else leavePrint(); };
  window.addEventListener('beforeprint', onBeforePrint);
  window.addEventListener('afterprint', onAfterPrint);
  if (printMq && printMq.addEventListener) printMq.addEventListener('change', onPrintMq);
  let prepP = null;
  /** Resolves when all mermaid/math nodes are rendered and (dark theme) the light diagram variants are cached. Never rejects; 30 s cap. */
  function prepareForPrint() {
    if (prepP) return prepP;
    const work = (async () => {
      try {
        flushEdits(editor);
        fillPrintSource();
        await prepareNodesForPrint(editor);
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        fillPrintSource();
      } catch { /* best effort */ }
    })();
    const cap = new Promise((res) => setTimeout(res, 30000));
    prepP = Promise.race([work, cap]).finally(() => { prepP = null; });
    return prepP;
  }
  /** Optional cleanup (the afterprint event does the same): restores the on-screen diagrams. */
  function afterPrint() { leavePrint(); }
  /** Append " (url)" after http(s)/mailto links in print output. */
  function setPrintLinks(on) { if (on) root.setAttribute('data-print-links', ''); else root.removeAttribute('data-print-links'); }
  // Page size / margins / scale for print & Save as PDF (see print-page.js). Defaults to Letter.
  let printPage = defaultPrintPage();
  applyPrintPageStyle(printPage);
  function setPrintPage(page) {
    printPage = applyPrintPageStyle(normalizePrintPage(page));
    return printPage;
  }
  function getPrintPage() { return { ...printPage, margins: { ...printPage.margins } }; }
  /** Electron webContents.print options derived from the current page setup. */
  function getPrintElectronOptions() { return printPageElectronOptions(printPage); }

  function setSourceMode(on) {
    on = !!on;
    if (on === sourceMode) return;
    if (on) {
      setSrc(wysMarkdown());
      sourceMode = true;
      wys.hidden = true; src.hidden = false;
      root.classList.add('mdx-source-mode');
      src.focus();
    } else {
      const text = srcText();
      // Only rebuild the doc if the text was actually edited, to avoid gratuitous normalization.
      if (text !== wysMarkdown()) loadIntoEditor(text);
      sourceMode = false;
      src.hidden = true; wys.hidden = false;
      root.classList.remove('mdx-source-mode');
      editor.commands.focus();
    }
    toolbar.refresh();
  }

  return {
    getMarkdown,
    setMarkdown,
    isModified,
    markSaved,
    /** Non-blocking notices about constructs of the last loaded document that are NOT preserved verbatim: [{code, message}]. */
    getWarnings: () => warnings.slice(),
    setTheme(t) { root.dataset.theme = t === 'dark' ? 'dark' : 'light'; refreshTheme(editor); }, // diagrams re-render with the matching mermaid theme
    focus() { sourceMode ? src.focus() : editor.commands.focus(); },
    setSourceMode,
    prepareForPrint,
    afterPrint,
    setPrintLinks,
    setPrintPage,
    getPrintPage,
    getPrintElectronOptions,
    isPrinting: () => printing,
    isSourceMode: () => sourceMode,
    destroy() {
      destroyed = true; clearTimeout(timer);
      window.removeEventListener('beforeprint', onBeforePrint); window.removeEventListener('afterprint', onAfterPrint);
      if (printMq && printMq.removeEventListener) printMq.removeEventListener('change', onPrintMq);
      toolbar.destroy(); editor.destroy(); root.remove();
    },
    // escape hatch (tests/debugging)
    get tiptap() { return editor; },
  };
}
