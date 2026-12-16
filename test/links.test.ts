import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directLink } from '../server/web/links.ts';

test('Drive paylaşım bağlantısı doğrudan indirmeye çevrilir; klasör açık bir hatayla reddedilir', () => {
  const file = directLink('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing');
  assert.equal(file.kind, 'drive');
  assert.equal(file.url, 'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t');
  assert.equal(directLink('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp').kind, 'drive');
  assert.throws(() => directLink('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp'), /klasörleri/);
});

test('Dropbox dosya ve klasör bağlantıları indirmeye zorlanır', () => {
  const file = directLink('https://www.dropbox.com/scl/fi/abc123/kahve.jpg?rlkey=xyz&dl=0');
  assert.equal(file.kind, 'dropbox');
  assert.match(file.url, /dl=1/);
  assert.match(file.url, /rlkey=xyz/);
  assert.equal(directLink('https://www.dropbox.com/scl/fo/abc123/AAAbbb?rlkey=xyz&dl=0').kind, 'dropbox-folder');
});

test('başka adresler olduğu gibi; bağlantı olmayan metin reddedilir', () => {
  assert.deepEqual(directLink('https://ornek.test/gorsel.png'), { url: 'https://ornek.test/gorsel.png', kind: 'direct' });
  assert.throws(() => directLink('gorsel.png'), /bağlantıya benzemiyor/);
});
