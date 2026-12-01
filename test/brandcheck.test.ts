import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bannedPhrases, countEmoji, localChecks, localScore } from '../shared/brandcheck.ts';

const brand = { name: 'Acme', data: { emoji: 'none' as const, hashtags: ['#AcmeKahve'], donts: 'Asla “ucuz” ya da "bedava" deme.' } };

test('yasaklı ifadeler tırnak içinden okunur', () => {
  assert.deepEqual(bannedPhrases(brand.data.donts), ['ucuz', 'bedava']);
  assert.deepEqual(bannedPhrases(undefined), []);
});

test('emoji sayılır, rakam ve # sayılmaz', () => {
  assert.equal(countEmoji('Merhaba ☕️🔥 #1 🇹🇷'), 4);
  assert.equal(countEmoji('#123 düz metin'), 0);
});

test('marka kuralları çiğnenince yerel denetim uyarır ve puan düşer', () => {
  const checks = localChecks({ caption: 'Yeni sezon çok UCUZ ☕️ #indirim', hashtags: ['#kahve'], platform: 'instagram', brand });
  const failed = checks.filter((check) => !check.ok);
  assert.ok(failed.some((check) => check.id === 'emoji'));
  assert.ok(failed.some((check) => check.id === 'banned:ucuz'), 'Türkçe büyük harf de yakalanmalı');
  assert.ok(failed.some((check) => check.id === 'signature' && check.tip));
  assert.ok(failed.some((check) => check.id === 'inline-tags' && check.tip));
  assert.equal(localScore(checks), 60);
});

test('kurallara uyan metin tam puan alır', () => {
  const checks = localChecks({ caption: 'Yeni sezon geldi. Demlemeye hazır mısınız?', hashtags: ['#acmekahve'], platform: 'linkedin', brand });
  assert.ok(checks.every((check) => check.ok), JSON.stringify(checks));
  assert.equal(localScore(checks), 100);
});

test('platform sınırları ve boş metin', () => {
  assert.deepEqual(localChecks({ caption: '  ', hashtags: [], platform: 'x' }).map((c) => c.id), ['empty']);
  const long = localChecks({ caption: 'a'.repeat(400), hashtags: ['#a', '#b', '#c', '#d'], platform: 'x' });
  assert.equal(long.find((c) => c.id === 'length')?.ok, false);
  assert.equal(long.find((c) => c.id === 'tags')?.ok, false);
});

test('kesme işareti tırnak sayılmaz', () => {
  assert.deepEqual(bannedPhrases(`Acme'nin rakiplerini anma, "ucuz" deme.`), ['ucuz']);
  assert.deepEqual(bannedPhrases('Türkiye’nin adını kullanma; “bedava” ve «son fırsat» deme.'), ['bedava', 'son fırsat']);
});
