import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffStats, diffWords, type DiffPart } from '../shared/textdiff.ts';

function rebuild(parts: DiffPart[], side: 'before' | 'after'): string {
  return parts.filter((p) => p.type === 'same' || p.type === (side === 'before' ? 'del' : 'add')).map((p) => p.text).join('');
}

test('aynı metinde tek parça, fark yok', () => {
  assert.deepEqual(diffWords('Merhaba dünya', 'Merhaba dünya'), [{ type: 'same', text: 'Merhaba dünya' }]);
  assert.deepEqual(diffWords('', ''), []);
});

test('ortadaki kelime değişimi', () => {
  const parts = diffWords('Sabah kahvesi çok güzel', 'Sabah kahvesi gerçekten güzel');
  assert.deepEqual(parts, [
    { type: 'same', text: 'Sabah kahvesi ' },
    { type: 'del', text: 'çok' },
    { type: 'add', text: 'gerçekten' },
    { type: 'same', text: ' güzel' },
  ]);
  assert.deepEqual(diffStats(parts), { added: 1, removed: 1 });
});

test('iki taraf da farktan aynen yeniden kurulur (satır sonları dahil)', () => {
  const before = 'Yeni sezon ☕\n\nBu hafta sonu bütün çekirdekler %20 indirimli.\n#tablokahve';
  const after = 'Yeni sezon başladı ☕\n\nHafta sonu bütün çekirdekler indirimli!\n\n#tablokahve #kahve';
  const parts = diffWords(before, after);
  assert.equal(rebuild(parts, 'before'), before);
  assert.equal(rebuild(parts, 'after'), after);
});

test('boştan dolu metne ve tersi', () => {
  assert.deepEqual(diffWords('', 'Merhaba'), [{ type: 'add', text: 'Merhaba' }]);
  assert.deepEqual(diffWords('Merhaba', ''), [{ type: 'del', text: 'Merhaba' }]);
});

test('çok uzun metinlerde bütün orta kısım değişmiş sayılır ama yeniden kurulur', () => {
  const before = Array.from({ length: 1500 }, (_, i) => `a${i}`).join(' ');
  const after = Array.from({ length: 1500 }, (_, i) => `b${i}`).join(' ');
  const parts = diffWords(before, after);
  assert.equal(rebuild(parts, 'before'), before);
  assert.equal(rebuild(parts, 'after'), after);
});

test('baştan yeniden yazılan metinde tek kelimelik ortaklar farkı parçalamaz', () => {
  const before = 'Bu hafta sonu bütün çekirdekler indirimli. Gelin bir fincan için.';
  const after = 'Hafta sonu çekirdeklerde %20 indirim ☕ Bir fincan kahve, uzun bir sohbet: sizi bekliyoruz.';
  const parts = diffWords(before, after);
  assert.equal(rebuild(parts, 'before'), before);
  assert.equal(rebuild(parts, 'after'), after);
  assert.ok(parts.length <= 5, JSON.stringify(parts));
  assert.ok(!parts.some((p) => p.type === 'same' && ['bir', 'sonu', ''].includes(p.text.trim())), JSON.stringify(parts));
});

test('anlamlı ortak parçalar korunur', () => {
  const parts = diffWords('Sabah kahvesi ve taze kruvasan bizde', 'Akşam kahvesi ve taze kruvasan sizde');
  assert.ok(parts.some((p) => p.type === 'same' && p.text.includes('kahvesi ve taze kruvasan')), JSON.stringify(parts));
});
