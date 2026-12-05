import test from 'node:test';
import assert from 'node:assert/strict';
import { isRelativeImageSrc, documentDirectoryUrl, resolveLocalImageUrl } from '../../src/shared/local-image-url.js';
import { createLocalImageResolver } from '../../src/page/local-images.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

test('isRelativeImageSrc distinguishes relative paths from schemes and absolutes', () => {
  assert.equal(isRelativeImageSrc('img/local.png'), true);
  assert.equal(isRelativeImageSrc('./images/bar.jpg'), true);
  assert.equal(isRelativeImageSrc('My Note.assets/a.png'), true);
  assert.equal(isRelativeImageSrc('https://x/a.png'), false);
  assert.equal(isRelativeImageSrc('data:image/png;base64,AA'), false);
  assert.equal(isRelativeImageSrc('blob:https://x/1'), false);
  assert.equal(isRelativeImageSrc('file:///tmp/a.png'), false);
  assert.equal(isRelativeImageSrc('/tmp/a.png'), false);
  assert.equal(isRelativeImageSrc('C:\\img\\a.png'), false);
});

test('documentDirectoryUrl strips the markdown filename', () => {
  assert.equal(documentDirectoryUrl('file:///tmp/notes/guide.md'), 'file:///tmp/notes/');
  assert.equal(documentDirectoryUrl('file:///C:/Users/a/doc.md'), 'file:///C:/Users/a/');
  assert.equal(documentDirectoryUrl(null), null);
});

test('resolveLocalImageUrl joins relative paths and blocks traversal', () => {
  const doc = 'file:///tmp/notes/guide.md';
  assert.equal(resolveLocalImageUrl('./img/foo.png', doc), 'file:///tmp/notes/img/foo.png');
  assert.equal(resolveLocalImageUrl('images/bar.jpg', doc), 'file:///tmp/notes/images/bar.jpg');
  assert.equal(resolveLocalImageUrl('https://cdn.example/x.png', doc), 'https://cdn.example/x.png');
  assert.equal(resolveLocalImageUrl('data:image/png;base64,AA', doc), 'data:image/png;base64,AA');
  assert.throws(() => resolveLocalImageUrl('../secret.png', doc), /document folder/);
  assert.throws(() => resolveLocalImageUrl('/etc/passwd', doc), /relative/);
  assert.throws(() => resolveLocalImageUrl('file:///tmp/notes/x.png', doc), /relative/);
  assert.throws(() => resolveLocalImageUrl('img/x.png', null), /Open the Markdown file/);
});

test('createLocalImageResolver fetches relative images as blob URLs against the document directory', async () => {
  const hits = [];
  const fetchImpl = async (url) => {
    hits.push(String(url));
    if (String(url) === 'file:///tmp/demo/img/dot.png') {
      return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    return new Response('missing', { status: 404 });
  };
  let docUrl = 'file:///tmp/demo/note.md';
  const { resolve, revokeAll } = createLocalImageResolver(() => docUrl);

  assert.equal(await resolve('https://example.com/a.png', { fetchImpl }), 'https://example.com/a.png');
  assert.equal(hits.length, 0);

  const blobUrl = await resolve('./img/dot.png', { fetchImpl });
  assert.match(blobUrl, /^blob:/);
  assert.deepEqual(hits, ['file:///tmp/demo/img/dot.png']);
  // Cache: second resolve does not re-fetch.
  assert.equal(await resolve('img/dot.png', { fetchImpl }), blobUrl);
  assert.equal(hits.length, 1);

  await assert.rejects(resolve('../escape.png', { fetchImpl }), /document folder/);
  docUrl = null;
  await assert.rejects(resolve('img/dot.png', { fetchImpl }), /Open the Markdown file/);
  revokeAll();
});
