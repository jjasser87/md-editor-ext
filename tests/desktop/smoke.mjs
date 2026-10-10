import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'folio-smoke-'));
const file = join(dir, 'sample.md');
const copy = join(dir, 'copy.md');
await writeFile(file, '# Original\r\n\r\nHello 🌿\r\n');
const env = { ...process.env };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const server = createServer((_req, res) => { res.setHeader('Content-Type', 'image/png'); res.end(png); });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
delete env.ELECTRON_RUN_AS_NODE;
const executablePath = process.env.FOLIO_EXECUTABLE;
const app = await electron.launch({
  ...(executablePath ? { executablePath } : {}),
  args: [...(executablePath ? [] : [resolve('desktop')]), `--user-data-dir=${join(dir, 'profile')}`], env,
});
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('.mdx-toolbar').waitFor();
  assert.equal(await page.title(), 'Untitled.md — Folio');
  assert.equal(await page.getByText('Open from Drive', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  await app.evaluate(({ dialog }, filename) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filename] });
    dialog.showMessageBox = async () => ({ response: 2 });
  }, file);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByText('Opened locally', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Saved locally', { exact: true }).waitFor();
  assert.equal(await readFile(file, 'utf8'), '# Original\r\n\r\nHello 🌿\r\n');
  await page.locator('[data-cmd="source"]').click();
  await page.locator('.mdx-source').fill('# Changed\n\nLocal text');
  await page.waitForFunction(() => document.title.startsWith('•'));
  await page.getByRole('button', { name: 'New', exact: true }).click();
  assert.equal(await page.locator('.mdx-source').inputValue(), '# Changed\n\nLocal text');
  await writeFile(file, 'External change');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('#status').filter({ hasText: 'changed outside Folio' }).waitFor();
  assert.equal(await readFile(file, 'utf8'), 'External change');
  await app.evaluate(({ dialog }, filename) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename }); }, copy);
  await page.getByRole('button', { name: 'Save as', exact: true }).click();
  await page.getByText('Saved locally', { exact: true }).waitFor();
  assert.equal(await readFile(copy, 'utf8'), '# Changed\n\nLocal text');
  await page.locator('.mdx-source').fill('# Recovery draft');
  await page.waitForFunction(() => localStorage.getItem('folio.recovery')?.includes('Recovery draft'));
  await page.reload();
  await page.locator('#status').filter({ hasText: 'Recovered unsaved draft' }).waitFor();
  await page.locator('[data-cmd="source"]').click();
  assert.equal(await page.locator('.mdx-source').inputValue(), '# Recovery draft');
  await page.getByRole('button', { name: 'Theme', exact: true }).click();
  assert.ok(await page.evaluate(() => ['dark', 'light'].includes(document.documentElement.dataset.theme)));
  const imageFile = join(dir, 'Image Note.md');
  await writeFile(imageFile, `# Images\n\n![Remote](http://127.0.0.1:${server.address().port}/picture.png)\n`);
  await app.evaluate(({ dialog }, filename) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filename] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, imageFile);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByText('Opened locally', { exact: true }).waitFor();
  if (await page.locator('[data-cmd="source"]').getAttribute('aria-pressed') === 'true') await page.locator('[data-cmd="source"]').click();
  await page.waitForFunction(() => document.querySelector('.tiptap img')?.naturalWidth > 0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Saved locally', { exact: true }).waitFor();
  const imageMarkdown = await readFile(imageFile, 'utf8');
  assert.match(imageMarkdown, /Image%20Note\.assets\/[a-f0-9]+\.png/);
  assert.ok(!imageMarkdown.includes('http://'));
  await new Promise((done) => server.close(done));
  await mkdir(join(dir, 'moved'));
  const movedFile = join(dir, 'moved', 'Copy.md');
  await app.evaluate(({ dialog }, filename) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename }); }, movedFile);
  await page.getByRole('button', { name: 'Save as', exact: true }).click();
  await page.getByText('Saved locally', { exact: true }).waitFor();
  const movedMarkdown = await readFile(movedFile, 'utf8');
  assert.match(movedMarkdown, /Copy\.assets\/[a-f0-9]+\.png/);
  // Reopen from the new location, with the server offline.
  await app.evaluate(({ dialog }, filename) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filename] }); }, movedFile);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByText('Opened locally', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.tiptap img')?.naturalWidth > 0);
  assert.deepEqual(errors, []);
  if (process.env.FOLIO_SCREENSHOT) await page.screenshot({ path: process.env.FOLIO_SCREENSHOT });
  console.log('Folio Electron smoke passed: open, exact save, edit, cancel, conflict, save-as, recovery, theme, isolation, remote images, portable assets, offline images.');
} finally {
  server.close();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => {});
  await app.close();
  await rm(dir, { recursive: true, force: true });
}
