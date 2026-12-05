import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRelativeImageSrc,
  documentDirectoryUrl,
  resolveLocalImageUrl,
  relativeImagePathSegments,
  markdownHasRelativeImages,
} from '../../src/shared/local-image-url.js';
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

test('relativeImagePathSegments walks nested paths and blocks traversal', () => {
  assert.deepEqual(relativeImagePathSegments('images/foo.png'), ['images', 'foo.png']);
  assert.deepEqual(relativeImagePathSegments('./subdir/img.png'), ['subdir', 'img.png']);
  assert.deepEqual(relativeImagePathSegments('a/b/c/x.png'), ['a', 'b', 'c', 'x.png']);
  assert.deepEqual(relativeImagePathSegments('sibling.png'), ['sibling.png']);
  assert.throws(() => relativeImagePathSegments('../secret.png'), /document folder/);
  assert.throws(() => relativeImagePathSegments('images/../secret.png'), /document folder/);
  assert.throws(() => relativeImagePathSegments('https://x/a.png'), /relative/);
});

test('markdownHasRelativeImages detects nested local refs', () => {
  assert.equal(markdownHasRelativeImages('# t\n\n![x](images/foo.png)\n'), true);
  assert.equal(markdownHasRelativeImages('![x](./subdir/img.png)'), true);
  assert.equal(markdownHasRelativeImages('![x](https://cdn.example/a.png)'), false);
  assert.equal(markdownHasRelativeImages('no images'), false);
});

test('resolveLocalImageUrl joins nested relative paths and blocks traversal', () => {
  const doc = 'file:///tmp/notes/guide.md';
  assert.equal(resolveLocalImageUrl('./img/foo.png', doc), 'file:///tmp/notes/img/foo.png');
  assert.equal(resolveLocalImageUrl('images/bar.jpg', doc), 'file:///tmp/notes/images/bar.jpg');
  assert.equal(resolveLocalImageUrl('a/b/c.png', doc), 'file:///tmp/notes/a/b/c.png');
  assert.equal(resolveLocalImageUrl('https://cdn.example/x.png', doc), 'https://cdn.example/x.png');
  assert.equal(resolveLocalImageUrl('data:image/png;base64,AA', doc), 'data:image/png;base64,AA');
  assert.throws(() => resolveLocalImageUrl('../secret.png', doc), /document folder/);
  assert.throws(() => resolveLocalImageUrl('/etc/passwd', doc), /relative/);
  assert.throws(() => resolveLocalImageUrl('file:///tmp/notes/x.png', doc), /relative/);
  assert.throws(() => resolveLocalImageUrl('img/x.png', null), /Open the Markdown file/);
});

test('createLocalImageResolver fetches nested file:// images as blob URLs', async () => {
  const hits = [];
  const fetchImpl = async (url) => {
    hits.push(String(url));
    if (String(url) === 'file:///tmp/demo/images/foo.png' || String(url) === 'file:///tmp/demo/img/dot.png') {
      return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    return new Response('missing', { status: 404 });
  };
  let ctx = { sourceUrl: 'file:///tmp/demo/note.md', dirHandle: null };
  const { resolve, revokeAll } = createLocalImageResolver(() => ctx);

  assert.equal(await resolve('https://example.com/a.png', { fetchImpl }), 'https://example.com/a.png');
  assert.equal(hits.length, 0);

  const nested = await resolve('images/foo.png', { fetchImpl });
  assert.match(nested, /^blob:/);
  assert.deepEqual(hits, ['file:///tmp/demo/images/foo.png']);

  const blobUrl = await resolve('./img/dot.png', { fetchImpl });
  assert.match(blobUrl, /^blob:/);
  assert.equal(hits.length, 2);

  await assert.rejects(resolve('../escape.png', { fetchImpl }), /document folder/);
  ctx = { sourceUrl: null, dirHandle: null };
  await assert.rejects(resolve('img/dot.png', { fetchImpl }), /Open the Markdown file/);
  revokeAll();
});

test('createLocalImageResolver walks nested paths on a directory handle', async () => {
  function mockDir(tree) {
    return {
      async getDirectoryHandle(name) {
        if (!tree[name] || tree[name].__file) throw new Error('NotFoundError');
        return mockDir(tree[name]);
      },
      async getFileHandle(name) {
        const entry = tree[name];
        if (!entry || !entry.__file) throw new Error('NotFoundError');
        return {
          async getFile() {
            return new File([entry.__file], name, { type: 'image/png' });
          },
        };
      },
    };
  }
  const dir = mockDir({
    images: {
      'foo.png': { __file: PNG },
      nested: { 'deep.png': { __file: PNG } },
    },
    subdir: { 'img.png': { __file: PNG } },
  });

  const { resolve, revokeAll } = createLocalImageResolver(() => ({ sourceUrl: null, dirHandle: dir }));
  const a = await resolve('images/foo.png');
  const b = await resolve('./subdir/img.png');
  const c = await resolve('images/nested/deep.png');
  assert.match(a, /^blob:/);
  assert.match(b, /^blob:/);
  assert.match(c, /^blob:/);
  await assert.rejects(resolve('../x.png'), /document folder/);
  await assert.rejects(resolve('missing/x.png'), /NotFoundError/);
  revokeAll();
});
