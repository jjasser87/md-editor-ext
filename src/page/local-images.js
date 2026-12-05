// Extension host: resolve relative Markdown images against the opened document.
// Supports (1) file:// document URLs from ?src= and (2) a File System Access directory
// handle from Open/drag-drop, including nested paths like images/foo.png or a/b/c.png.
import {
  isRelativeImageSrc,
  resolveLocalImageUrl,
  relativeImagePathSegments,
} from '../shared/local-image-url.js';

const MAX_BYTES = 20 * 1024 * 1024;

export function createLocalImageResolver(getContext) {
  const cache = new Map(); // cache key -> object URL
  const pending = new Map();

  function context() {
    const value = typeof getContext === 'function' ? getContext() : getContext;
    if (value && typeof value === 'object' && ('sourceUrl' in value || 'dirHandle' in value)) return value;
    // Back-compat: getter returned a document URL string / null.
    return { sourceUrl: value || null, dirHandle: null };
  }

  function revokeAll() {
    for (const url of cache.values()) URL.revokeObjectURL(url);
    cache.clear();
    pending.clear();
  }

  async function cached(key, loader) {
    if (cache.has(key)) return cache.get(key);
    if (pending.has(key)) return pending.get(key);
    const work = (async () => {
      const objectUrl = await loader();
      cache.set(key, objectUrl);
      return objectUrl;
    })();
    pending.set(key, work);
    try {
      return await work;
    } finally {
      pending.delete(key);
    }
  }

  async function fetchAsObjectUrl(absoluteUrl, fetchImpl) {
    return cached('url:' + absoluteUrl, async () => {
      const res = await fetchImpl(absoluteUrl);
      if (!res.ok) throw new Error('Image not found (HTTP ' + res.status + ').');
      const len = Number(res.headers.get('content-length'));
      if (len > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
      const blob = await res.blob();
      if (blob.size > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
      return URL.createObjectURL(blob);
    });
  }

  /** Walk nested segments on a directory handle: images/sub/foo.png → getDirectoryHandle×2 + getFileHandle. */
  async function readFromDirectoryHandle(dirHandle, src) {
    const parts = relativeImagePathSegments(src);
    const key = 'dir:' + parts.join('/');
    return cached(key, async () => {
      let dir = dirHandle;
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i]);
      }
      const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
      const file = await fileHandle.getFile();
      if (file.size > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
      return URL.createObjectURL(file);
    });
  }

  async function resolve(src, { fetchImpl = fetch } = {}) {
    if (typeof src !== 'string' || !src) return '';
    if (/^(data:|blob:)/i.test(src)) return src;
    if (/^https?:\/\//i.test(src)) return src;
    if (!isRelativeImageSrc(src)) {
      throw new Error('Use an image path relative to the Markdown file.');
    }
    const { sourceUrl, dirHandle } = context();
    // Prefer an explicit directory handle (Open / drag-drop): walks nested relative segments.
    if (dirHandle) return readFromDirectoryHandle(dirHandle, src);
    if (sourceUrl) {
      const absolute = resolveLocalImageUrl(src, sourceUrl);
      if (/^https?:\/\//i.test(absolute)) return absolute;
      return fetchAsObjectUrl(absolute, fetchImpl);
    }
    throw new Error('Open the Markdown file to resolve its relative images.');
  }

  return { resolve, revokeAll };
}
