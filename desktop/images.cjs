const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const MAX_BYTES = 20 * 1024 * 1024;
const hash = (value) => createHash('sha256').update(value).digest('hex').slice(0, 24);
const assetDirectory = (filename) => path.join(path.dirname(filename), path.basename(filename, path.extname(filename)) + '.assets');

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return ['png', 'image/png'];
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ['jpg', 'image/jpeg'];
  if (/^GIF8[79]a/.test(bytes.subarray(0, 6).toString())) return ['gif', 'image/gif'];
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return ['webp', 'image/webp'];
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(bytes.toString('ascii', 8, 32))) return ['avif', 'image/avif'];
  if (bytes.toString('ascii', 0, 2) === 'BM') return ['bmp', 'image/bmp'];
  if (bytes.subarray(0, 4).equals(Buffer.from([0,0,1,0]))) return ['ico', 'image/x-icon'];
  if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(bytes.toString('utf8', 0, 4096))) return ['svg', 'image/svg+xml'];
  throw new Error('The link did not return a supported image.');
}

async function readImage(filename) {
  if ((await fs.stat(filename)).size > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
  const bytes = await fs.readFile(filename);
  imageType(bytes);
  return bytes;
}

async function localImage(filename, src) {
  if (!filename) throw new Error('Open the Markdown file to resolve its relative images.');
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || /^[\\/]/.test(src)) throw new Error('Use an image path relative to the Markdown file.');
  const root = await fs.realpath(path.dirname(filename));
  const candidate = await fs.realpath(path.resolve(root, decodeURIComponent(src)));
  const relative = path.relative(root, candidate);
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) throw new Error('Image must be inside the document folder.');
  return readImage(candidate);
}

class ImageService {
  #cache = new Map();
  #writes = new Map();
  async download(src) {
    const url = new URL(src);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP or HTTPS image URL without embedded credentials.');
    if (!this.#cache.has(src)) {
      // A small cache shares in-flight previews/saves and bounds retained data.
      if (this.#cache.size >= 8) this.#cache.delete(this.#cache.keys().next().value);
      const pending = (async () => {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
        if (!response.ok) throw new Error(`Image download failed (HTTP ${response.status}).`);
        if (Number(response.headers.get('content-length')) > MAX_BYTES) { await response.body.cancel(); throw new Error('Image exceeds the 20 MB limit.'); }
        const chunks = []; let size = 0;
        for await (const chunk of response.body) {
          size += chunk.length;
          if (size > MAX_BYTES) throw new Error('Image exceeds the 20 MB limit.');
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks); imageType(bytes); return bytes;
      })();
      this.#cache.set(src, pending);
      pending.catch(() => { if (this.#cache.get(src) === pending) this.#cache.delete(src); });
    }
    return this.#cache.get(src);
  }
  async bytes(src, filename) {
    if (typeof src !== 'string' || src.length > 8192) throw new Error('Invalid image URL.');
    if (!/^https?:\/\//i.test(src)) return localImage(filename, src);
    if (filename) {
      const dir = assetDirectory(filename);
      const cached = (await fs.readdir(dir).catch(() => [])).find((name) => name.startsWith(hash(src) + '.'));
      if (cached) return localImage(filename, path.relative(path.dirname(filename), path.join(dir, cached)).split(path.sep).map(encodeURIComponent).join('/'));
    }
    const bytes = await this.download(src);
    if (filename) await this.store(filename, src, bytes);
    return bytes;
  }
  async store(filename, src, bytes) {
    const dir = assetDirectory(filename);
    await fs.mkdir(dir, { recursive: true });
    const root = await fs.realpath(path.dirname(filename));
    if (path.dirname(await fs.realpath(dir)).toLowerCase() !== root.toLowerCase()) throw new Error('The assets folder must be inside the document folder.');
    const destination = path.join(dir, hash(/^https?:/i.test(src) ? src : bytes) + '.' + imageType(bytes)[0]);
    // Never follow or overwrite an existing symlink/file chosen outside Folio.
    if (!this.#writes.has(destination)) {
      const write = fs.writeFile(destination, bytes, { flag: 'wx' }).catch(async (error) => {
        if (error.code !== 'EEXIST') throw error;
        if (!(await fs.lstat(destination)).isFile() || !(await fs.readFile(destination)).equals(bytes)) throw new Error('An image asset already exists with different contents.');
      });
      this.#writes.set(destination, write);
      write.finally(() => this.#writes.delete(destination)).catch(() => {});
    }
    await this.#writes.get(destination);
    return path.relative(path.dirname(filename), destination).split(path.sep).map(encodeURIComponent).join('/');
  }
  async preview(src, filename) {
    const bytes = await this.bytes(src, filename);
    return `data:${imageType(bytes)[1]};base64,${bytes.toString('base64')}`;
  }
  async localize(filename, sourceFilename, sources) {
    if (!Array.isArray(sources) || sources.length > 500) throw new Error('Too many image links.');
    const replacements = [], warnings = [];
    for (const src of new Set(sources)) {
      if (typeof src !== 'string' || src.startsWith('data:')) continue;
      try {
        const bytes = await this.bytes(src, sourceFilename);
        const alreadyLocal = sourceFilename === filename && !/^https?:/i.test(src) && path.dirname(path.resolve(path.dirname(filename), decodeURIComponent(src))) === assetDirectory(filename);
        replacements.push({ src, local: alreadyLocal ? src : await this.store(filename, src, bytes) });
      } catch (error) { warnings.push(`Image not copied: ${error.message}`); }
    }
    return { replacements, warnings };
  }
}
module.exports = { ImageService, assetDirectory };
