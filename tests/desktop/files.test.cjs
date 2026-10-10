const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { FileService } = require('../../desktop/file-service.cjs');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, '日本語 notes.md');
}
test('open/save preserves UTF-8 and CRLF, and Save as returns a writable token', async (t) => {
  const filename = await fixture(t);
  const service = new FileService();
  const original = '# Héllo 🌿\r\n\r\nText\r\n';
  const created = await service.saveAs(filename, original);
  assert.equal(await fs.readFile(filename, 'utf8'), original);
  const opened = await service.open(filename);
  assert.equal(opened.text, original);
  assert.equal(opened.name, '日本語 notes.md');
  await service.save(created.token, 'Changed');
  assert.equal(await fs.readFile(filename, 'utf8'), 'Changed');
});
test('external changes and arbitrary path tokens cannot overwrite files', async (t) => {
  const filename = await fixture(t);
  await fs.writeFile(filename, 'Original');
  const service = new FileService();
  const doc = await service.open(filename);
  await fs.writeFile(filename, 'External edit');
  await assert.rejects(service.save(doc.token, 'Lost edit'), /changed outside/);
  await assert.rejects(service.save(filename, 'Arbitrary write'), /Reopen/);
  assert.equal(await fs.readFile(filename, 'utf8'), 'External edit');
});
test('failed saves leave no temporary files', async (t) => {
  const filename = await fixture(t);
  await fs.mkdir(filename);
  const service = new FileService();
  await assert.rejects(service.saveAs(filename, 'Text'));
  assert.deepEqual(await fs.readdir(path.dirname(filename)), [path.basename(filename)]);
});
