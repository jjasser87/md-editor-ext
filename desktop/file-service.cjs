const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ImageService } = require('./images.cjs');

// Tokens grant access only to files selected in a native dialog in this session.
class FileService {
  #files = new Map();
  #images = new ImageService();
  async image(token, src) {
    if (token && !this.#files.has(token)) throw new Error('Reopen the document to load its images.');
    return this.#images.preview(src, this.#files.get(token)?.filename);
  }
  async prepare(token, destination, sources) {
    const source = this.#files.get(token);
    if (token && !source) throw new Error('Reopen the file before saving.');
    if (!destination && !source) throw new Error('Choose a destination first.');
    const filename = destination || source.filename;
    let targetToken = token;
    if (destination) {
      const baseline = await fs.readFile(filename, 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
      targetToken = randomUUID();
      this.#files.set(targetToken, { filename, baseline });
    }
    const result = await this.#images.localize(filename, source?.filename, sources);
    return { ...result, token: targetToken, name: path.basename(filename) };
  }
  async open(filename) {
    const text = await fs.readFile(filename, 'utf8');
    const token = randomUUID();
    this.#files.set(token, { filename, baseline: text });
    return { token, name: path.basename(filename), text };
  }
  async save(token, text) {
    const file = this.#files.get(token);
    if (!file) throw new Error('Reopen the file before saving.');
    if (typeof text !== 'string') throw new Error('Invalid document.');
    const current = await fs.readFile(file.filename, 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    if (current !== file.baseline) throw new Error('This file changed outside Folio. Use Save as to keep your edits in a separate file, or reopen it.');
    await atomicWrite(file.filename, text);
    file.baseline = text;
    return { token, name: path.basename(file.filename) };
  }
  async saveAs(filename, text) {
    if (typeof text !== 'string') throw new Error('Invalid document.');
    await atomicWrite(filename, text);
    const token = randomUUID();
    this.#files.set(token, { filename, baseline: text });
    return { token, name: path.basename(filename) };
  }
}

async function atomicWrite(filename, text) {
  const temp = path.join(path.dirname(filename), '.' + path.basename(filename) + '.' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temp, text, { encoding: 'utf8', flag: 'wx' });
    await fs.rename(temp, filename);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

module.exports = { FileService, atomicWrite };
