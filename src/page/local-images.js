// Extension host: resolve relative Markdown images against the opened file:// document, then
// display them via blob: URLs (reliable from chrome-extension:// pages when file-URL access is on).
import { isRelativeImageSrc, resolveLocalImageUrl } from '../shared/local-image-url.js';

const MAX_BYTES = 20 * 1024 * 1024;

export function createLocalImageResolver(getDocumentUrl) {
  const cache = new Map(); // absolute file URL -> object URL
  const pending = new Map();

  function revokeAll() {
    for (const url of cache.values()) URL.revokeObjectURL(url);
    cache.clear();
    pending.clear();
  }

  async function fetchAsObjectUrl(absoluteUrl, fetchImpl) {
    if (cache.has(absoluteUrl)) return cache.get(absoluteUrl);
    if (pending.has(absoluteUrl)) return pending.get(absoluteUrl);
    const work = (async () => {
      const res = await fetchImpl(absoluteUrl);
      if (!res.ok) throw new Error('Image not found (HTTP ' + res.status + ').');
      const len = Number(res.headers.get('content-length'));
      if (len > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
      const blob = await res.blob();
      if (blob.size > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
      const objectUrl = URL.createObjectURL(blob);
      cache.set(absoluteUrl, objectUrl);
      return objectUrl;
    })();
    pending.set(absoluteUrl, work);
    try {
      return await work;
    } finally {
      pending.delete(absoluteUrl);
    }
  }

  async function resolve(src, { fetchImpl = fetch } = {}) {
    if (typeof src !== 'string' || !src) return '';
    if (/^(data:|blob:)/i.test(src)) return src;
    if (/^https?:\/\//i.test(src)) return src;
    if (!isRelativeImageSrc(src)) {
      throw new Error('Use an image path relative to the Markdown file.');
    }
    const documentUrl = typeof getDocumentUrl === 'function' ? getDocumentUrl() : getDocumentUrl;
    const absolute = resolveLocalImageUrl(src, documentUrl);
    if (/^https?:\/\//i.test(absolute)) return absolute;
    return fetchAsObjectUrl(absolute, fetchImpl);
  }

  return { resolve, revokeAll };
}
