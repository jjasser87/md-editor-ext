// Sanitize untrusted markdown HTML before it is inserted into the live editor DOM.
// Source markdown is still stored verbatim on rawBlock/rawInline attrs; only the *display*
// path uses this. DOMPurify is already a project dependency (Mermaid).
import createDOMPurify from 'dompurify';

/** Tags that are useful in README / guide HTML and have markdown or CSS equivalents. */
const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'col', 'colgroup',
  'dd', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'kbd', 'li', 'mark',
  'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strong',
  'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead',
  'tr', 'u', 'ul', 'var', 'wbr',
];

const ALLOWED_ATTR = [
  'align', 'alt', 'border', 'class', 'colspan', 'headers', 'height', 'href',
  'id', 'rowspan', 'scope', 'src', 'start', 'title', 'type', 'width', 'open',
  'valign', 'cellpadding', 'cellspacing', 'rel', 'target',
];

// Strip resource-loading attrs that are not http(s)/data/relative.
const LOAD_ATTRS = new Set(['src', 'srcset', 'href', 'xlink:href', 'poster', 'background', 'data', 'action', 'formaction', 'ping']);
const SAFE_HREF = /^(?:#|\/(?!\/)|https?:|mailto:)/i;
const SAFE_SRC = /^(?:\/(?!\/)|\.?\.?\/|https?:|data:image\/(?:png|gif|jpe?g|webp|svg\+xml);)/i;

let purify = null;
let hooked = false;

function getPurify() {
  if (purify) return purify;
  const root = typeof window !== 'undefined' ? window : globalThis;
  purify = typeof createDOMPurify === 'function' ? createDOMPurify(root) : createDOMPurify;
  if (!hooked && purify && typeof purify.addHook === 'function') {
    hooked = true;
    purify.addHook('afterSanitizeAttributes', (node) => {
      if (!node || node.nodeType !== 1) return;
      const tag = (node.localName || '').toLowerCase();
      for (const name of [...node.getAttributeNames()]) {
        const lname = name.toLowerCase();
        const v = node.getAttribute(name) || '';
        if (/^on/i.test(lname) || lname === 'style') { node.removeAttribute(name); continue; }
        if (!LOAD_ATTRS.has(lname)) continue;
        if (tag === 'a' && (lname === 'href' || lname === 'xlink:href')) {
          if (!SAFE_HREF.test(v) || /^\s*javascript:/i.test(v) || /^\s*vbscript:/i.test(v) || /^\s*data:text\/html/i.test(v)) {
            node.removeAttribute(name);
          }
          continue;
        }
        if (lname === 'src' || lname === 'srcset') {
          if (!SAFE_SRC.test(v.trim())) node.removeAttribute(name);
          continue;
        }
        node.removeAttribute(name);
      }
      if (tag === 'a' && node.hasAttribute('href')) {
        node.setAttribute('rel', 'noopener noreferrer nofollow');
        node.setAttribute('target', '_blank');
      }
    });
  }
  return purify;
}

/**
 * Return safe HTML for display. Empty string when nothing allowed remains
 * (caller may fall back to an escaped chip so the source is still visible).
 * Note: do not set KEEP_CONTENT:false — in DOMPurify 3.x that empties allowed tags too.
 */
export function sanitizeTrustedHtml(dirty) {
  const input = String(dirty ?? '');
  if (!input) return '';
  const DOMPurify = getPurify();
  return DOMPurify.sanitize(input, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'option', 'base', 'link', 'meta', 'svg', 'math', 'video', 'audio', 'source', 'track', 'picture'],
  });
}

/** True when sanitized markup has visible text or a useful void/media tag (not an empty wrapper). */
export function hasRenderableHtml(clean) {
  if (!clean || !/\S/.test(clean)) return false;
  if (/<(?:img|br|hr)\b/i.test(clean)) return true;
  const text = clean.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ');
  return /\S/.test(text);
}
