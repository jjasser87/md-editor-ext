import { createEditor } from '../editor/index.js';
import '../page/page.css';
import './style.css';
import { imageReferences, rewriteImages } from './image-markdown.js';
import { openPrintDialog } from '../editor/print-dialog.js';
import { readStoredPrintPage, writeStoredPrintPage, formatPrintPage, printPageElectronOptions } from '../editor/print-page.js';

const api = window.folio;
const $ = (id) => document.getElementById(id);
const DRAFT = 'folio.recovery';
const THEME = 'folio.theme';
let token = null;
let name = 'Untitled.md';
let baseline = '';
let busy = false;
let suppress = false;
let theme = localStorage.getItem(THEME) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const status = (text) => { $('status').textContent = text; };
const pendingImages = new Set();
function resolveImage(src) {
  if (src.startsWith('data:')) return src;
  const pending = api.image(token, src);
  pendingImages.add(pending);
  pending.finally(() => pendingImages.delete(pending)).catch(() => {});
  return pending;
}
const editor = createEditor($('editor-host'), { markdown: '', theme, onChange: changed,
  imageResolver: resolveImage,
});
editor.setPrintPage?.(readStoredPrintPage(localStorage));
const dirty = () => editor.getMarkdown() !== baseline;

function changed() {
  if (suppress) return;
  const modified = dirty();
  $('filename').textContent = name;
  $('filename').classList.toggle('dirty', modified);
  document.title = `${modified ? '• ' : ''}${name} — Folio`;
  try {
    if (modified) localStorage.setItem(DRAFT, JSON.stringify({ name, text: editor.getMarkdown() }));
    else localStorage.removeItem(DRAFT);
  } catch { status('Draft recovery could not be saved. Save your file to keep your changes.'); }
}
function load(doc) {
  token = doc.token || null;
  suppress = true;
  editor.setMarkdown(doc.text);
  suppress = false;
  name = doc.name;
  baseline = editor.getMarkdown();
  changed();
  editor.focus();
}
async function save(as = false) {
  const text = editor.getMarkdown();
  status('Saving document and images…');
  const prepared = await api.prepareSave(token, name, imageReferences(text).map((ref) => ref.src), as);
  if (!prepared) { status('Save cancelled'); return false; }
  const saved = rewriteImages(text, prepared.replacements);
  const result = await api.save(prepared.token, saved);
  token = result.token; name = result.name; baseline = saved;
  // Apply URL changes to the latest editor text, preserving edits made while downloading.
  const latest = editor.getMarkdown();
  const updated = rewriteImages(latest, prepared.replacements);
  if (updated !== latest) { suppress = true; editor.setMarkdown(updated); suppress = false; }
  if (editor.getMarkdown() === saved) editor.markSaved?.();
  changed(); status(prepared.warnings.length ? `Saved locally. ${prepared.warnings.length} image(s) could not be copied; original links kept. ${prepared.warnings[0]}` : 'Saved locally');
  return true;
}
async function canReplace() {
  if (!dirty()) return true;
  const choice = await api.confirm();
  if (choice === 'save') return (await save()) && !dirty();
  return choice === 'discard';
}
async function run(action) {
  if (busy) return;
  busy = true;
  document.querySelectorAll('#filebar button').forEach((button) => { button.disabled = true; });
  try { await action(); }
  catch (error) { status(error.message); }
  finally {
    busy = false;
    document.querySelectorAll('#filebar button').forEach((button) => { button.disabled = false; });
  }
}
const actions = {
  new: async () => { if (await canReplace()) { load({ name: 'Untitled.md', text: '' }); status('New document'); } },
  open: async () => {
    if (!(await canReplace())) return;
    const doc = await api.open();
    if (doc) { load(doc); status('Opened locally'); }
  },
  save: () => save(),
  saveas: () => save(true),
  print: async () => {
    const chosen = await openPrintDialog({
      initial: editor.getPrintPage?.() || readStoredPrintPage(localStorage),
      theme,
    });
    if (!chosen) return;
    writeStoredPrintPage(localStorage, chosen);
    editor.setPrintPage?.(chosen);
    await Promise.allSettled([...pendingImages]);
    await Promise.allSettled([...document.querySelectorAll('#editor-host img')].map((image) => image.decode()));
    await editor.prepareForPrint?.();
    const opts = editor.getPrintElectronOptions?.() || printPageElectronOptions(chosen);
    await api.print(opts);
    status('Print layout: ' + formatPrintPage(chosen));
  },
};
for (const [key, action] of Object.entries(actions)) $('btn-' + key).onclick = () => run(action);
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  editor.setTheme(theme);
  localStorage.setItem(THEME, theme);
}
$('btn-theme').onclick = () => { theme = theme === 'dark' ? 'light' : 'dark'; applyTheme(); };
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  const action = key === 's' ? (event.shiftKey ? actions.saveas : actions.save) : { n: actions.new, o: actions.open, p: actions.print }[key];
  if (action) { event.preventDefault(); run(action); }
});
// Prevent dropped files or links from navigating away from unsaved work.
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => { event.preventDefault(); status('Use Open to edit a local Markdown file.'); });
api.onClose(() => run(async () => {
  if (!(await canReplace())) return;
  localStorage.removeItem(DRAFT);
  api.close();
}));
document.addEventListener('visibilitychange', () => { if (document.hidden) changed(); });
applyTheme();
try {
  const draft = JSON.parse(localStorage.getItem(DRAFT) || 'null');
  if (draft && typeof draft.text === 'string' && typeof draft.name === 'string') {
    load(draft); baseline = ''; changed();
    status('Recovered unsaved draft. Save as to choose where to keep it.');
  } else changed();
} catch { status('The recovery draft could not be read. Your saved files are unaffected.'); }
