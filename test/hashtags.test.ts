import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HASHTAG_LIMIT, cleanHashtags, mergeHashtags } from '../shared/hashtags.ts';

test('etiketler düzene sokulur', () => {
  assert.deepEqual(cleanHashtags('kahve, #sabah ##kahve  #ÇayVar!'), ['#kahve', '#sabah', '#ÇayVar']);
});

test('eklenen etiketler büyük/küçük harf fark etmeden tekrarlanmaz', () => {
  assert.deepEqual(mergeHashtags('#Kahve #İstanbul', ['#kahve', '#istanbul', '#sabah']), { value: '#Kahve #İstanbul #sabah', dropped: 0 });
});

test('30 etiket sınırı aşılmaz, eklenemeyenler sayılır', () => {
  const current = Array.from({ length: 28 }, (_, i) => `#e${i}`).join(' ');
  const merged = mergeHashtags(current, ['#a', '#b', '#c', '#d']);
  assert.equal(cleanHashtags(merged.value).length, HASHTAG_LIMIT);
  assert.equal(merged.dropped, 2);
});
