// Shared helpers for resolving Markdown image destinations against an opened document URL.
// Used by the Chrome extension (file:// ?src= loads). Folio/Electron resolves via Node fs instead,
// but uses the same relative-vs-absolute rules conceptually (see desktop/images.cjs localImage).

const ABSOLUTE_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WINDOWS_ABS = /^[a-zA-Z]:[\\/]/;
const MAX_SRC = 8192;

/** True when src should be resolved against the Markdown file's directory. */
export function isRelativeImageSrc(src) {
  if (typeof src !== 'string' || !src) return false;
  if (/^(data:|blob:)/i.test(src)) return false;
  if (ABSOLUTE_SCHEME.test(src)) return false;
  if (/^[\\/]/.test(src) || WINDOWS_ABS.test(src)) return false;
  return true;
}

/** Directory URL of the Markdown file (trailing slash), or null if documentUrl is missing/invalid. */
export function documentDirectoryUrl(documentUrl) {
  if (typeof documentUrl !== 'string' || !documentUrl) return null;
  try {
    const u = new URL(documentUrl);
    u.hash = '';
    u.search = '';
    // URL('.', fileUrl) yields the containing directory with a trailing slash.
    return new URL('.', u).href;
  } catch {
    return null;
  }
}

/**
 * Split a relative image path into safe directory/file segments (supports nested paths like images/foo.png).
 * Rejects absolute paths, schemes, empty segments, and ".." traversal.
 */
export function relativeImagePathSegments(src) {
  if (typeof src !== 'string' || !src || src.length > MAX_SRC) throw new Error('Invalid image URL.');
  if (!isRelativeImageSrc(src)) throw new Error('Use an image path relative to the Markdown file.');
  const parts = src.replace(/\\/g, '/').split('/').filter((part) => part && part !== '.');
  if (!parts.length) throw new Error('Invalid image URL.');
  if (parts.some((part) => part === '..')) throw new Error('Image must be inside the document folder.');
  return parts.map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
}

/** True when markdown appears to reference at least one relative/local image. */
export function markdownHasRelativeImages(text) {
  if (typeof text !== 'string' || !text) return false;
  const re = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?/g;
  let m;
  while ((m = re.exec(text))) {
    if (isRelativeImageSrc(m[1])) return true;
  }
  return false;
}

/**
 * Resolve a Markdown image src against the opened document's URL.
 * Returns absolute http(s)/data/blob URLs unchanged; relative paths become absolute URLs under the doc directory.
 * Rejects scheme/absolute paths and path traversal outside the document folder (same policy as Folio).
 */
export function resolveLocalImageUrl(src, documentUrl) {
  if (typeof src !== 'string' || !src || src.length > MAX_SRC) throw new Error('Invalid image URL.');
  if (/^(data:|blob:)/i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) return src;
  if (ABSOLUTE_SCHEME.test(src) || /^[\\/]/.test(src) || WINDOWS_ABS.test(src)) {
    throw new Error('Use an image path relative to the Markdown file.');
  }
  const base = documentDirectoryUrl(documentUrl);
  if (!base) throw new Error('Open the Markdown file to resolve its relative images.');
  // Validate nested segments (including rejecting "..") before URL join.
  relativeImagePathSegments(src);
  let resolved;
  try {
    resolved = new URL(src.replace(/\\/g, '/'), base);
  } catch {
    throw new Error('Invalid image URL.');
  }
  if (resolved.protocol !== new URL(base).protocol) {
    throw new Error('Image must be inside the document folder.');
  }
  // new URL() already normalizes ".." — require the result to stay under the document directory.
  if (resolved.href !== base && !resolved.href.startsWith(base)) {
    throw new Error('Image must be inside the document folder.');
  }
  return resolved.href;
}
