const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { ImageService, assetDirectory } = require('../../desktop/images.cjs');
const { FileService } = require('../../desktop/file-service.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-images-'));
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    if (req.url === '/missing') { res.writeHead(404).end(); return; }
    if (req.url === '/html') { res.end('<html>Login required</html>'); return; }
    res.setHeader('Content-Type', 'image/png'); res.end(png);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await new Promise((r) => server.close(r)); await fs.rm(dir, { recursive: true, force: true }); });
  return { dir, url: `http://127.0.0.1:${server.address().port}`, count: () => requests };
}
test('downloads previews, caches on disk for offline use, and copies assets on Save as', async (t) => {
  const { dir, url, count } = await setup(t);
  const filename = path.join(dir, 'My Note.md');
  const service = new ImageService();
  assert.match(await service.preview(url + '/picture', filename), /^data:image\/png;base64,/);
  const localized = await service.localize(filename, filename, [url + '/picture', url + '/picture']);
  assert.equal(localized.warnings.length, 0);
  assert.equal(localized.replacements.length, 1);
  const relative = localized.replacements[0].local;
  assert.match(relative, /^My%20Note\.assets\/[0-9a-f]{24}\.png$/);
  assert.deepEqual(await fs.readFile(path.join(dir, decodeURIComponent(relative))), png);
  const restarted = new ImageService();
  assert.equal(await restarted.preview(url + '/picture', filename), await restarted.preview(relative, filename));
  assert.equal(count(), 1, 'no network fetch after restarting with an on-disk copy');
  const unchanged = await restarted.localize(filename, filename, [relative]);
  assert.equal(unchanged.replacements[0].local, relative);
  const otherDir = path.join(dir, 'other'); await fs.mkdir(otherDir);
  const copy = await restarted.localize(path.join(otherDir, 'Copy.md'), filename, [relative]);
  assert.equal(copy.warnings.length, 0);
  assert.deepEqual(await fs.readFile(path.join(otherDir, copy.replacements[0].local)), png);
});
test('failed downloads preserve links; unsupported content and escaping local paths are rejected', async (t) => {
  const { dir, url } = await setup(t);
  const service = new ImageService();
  const filename = path.join(dir, 'note.md');
  const result = await service.localize(filename, filename, [url + '/missing', url + '/html']);
  assert.equal(result.warnings.length, 2);
  assert.deepEqual(result.replacements, []);
  await assert.rejects(service.preview('file:///secret.png', filename), /relative/);
  await assert.rejects(service.preview('../escape.png', filename));
  assert.equal(await fs.stat(assetDirectory(filename)).catch(() => null), null);
});
test('unsaved image previews are persisted on first save; document conflict protection still applies', async (t) => {
  const { dir, url } = await setup(t);
  const files = new FileService();
  await files.image(null, url + '/picture');
  const filename = path.join(dir, 'first.md');
  const prepared = await files.prepare(null, filename, [url + '/picture']);
  const text = `![picture](${prepared.replacements[0].local})`;
  await files.save(prepared.token, text);
  assert.equal(await fs.readFile(filename, 'utf8'), text);
  await fs.writeFile(filename, 'External edit');
  await assert.rejects(files.save(prepared.token, 'Overwrite'), /changed outside/);
});
test('Markdown rewriting respects code, references, escaped syntax, titles, and CRLF', async () => {
  const { imageReferences, rewriteImages } = await import('../../src/desktop/image-markdown.js');
  const text = '![a](https://example.com/a.png "title")\r\n\r\n`![code](https://example.com/a.png)`\r\n\r\n```md\r\n![code](https://example.com/a.png)\r\n```\r\n\r\n![ref][pic]\r\n[ordinary][pic]\r\n\r\n[pic]: https://example.com/a.png "Reference"\r\n';
  assert.equal(imageReferences(text).length, 2);
  const result = rewriteImages(text, [{ src: 'https://example.com/a.png', local: 'note.assets/a.png' }]);
  assert.ok(result.startsWith('![a](<note.assets/a.png> "title")\r\n'));
  assert.ok(result.includes('![ref](<note.assets/a.png> "Reference")'));
  assert.ok(result.includes('`![code](https://example.com/a.png)`'));
  assert.ok(result.includes('```md\r\n![code](https://example.com/a.png)'));
  assert.ok(result.includes('[ordinary][pic]'));
  assert.ok(result.endsWith('[pic]: https://example.com/a.png "Reference"\r\n'));
});
