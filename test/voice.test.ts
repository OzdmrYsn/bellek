import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixMojibake, parsePastPosts, voiceStats } from '../shared/voice.ts';

test('Instagram dışa aktarımındaki bozuk Türkçe karakterler düzelir', () => {
  // "Günaydın ☕" UTF-8 baytlarının \u00XX olarak yazılmış hâli.
  const broken = 'GÃ¼naydÄ±n â\u0098\u0095';
  assert.equal(fixMojibake(broken), 'Günaydın ☕');
  assert.equal(fixMojibake('Günaydın'), 'Günaydın', 'düzgün metne dokunulmaz');
});

test('Instagram JSON dosyasından gönderi metinleri çıkar', () => {
  const json = JSON.stringify([
    { media: [{ uri: 'a.jpg', title: 'Yeni sezon geldi â\u0098\u0095 #kahve #yenisezon', creation_timestamp: 1 }] },
    { media: [{ uri: 'b.jpg', title: 'Hafta sonu tadım günü! #kahve', creation_timestamp: 2 }] },
    { media: [{ uri: 'c.jpg', title: '' }] },
    { media: [{ uri: 'd.jpg', title: 'Hafta sonu tadım günü! #kahve' }] },
  ]);
  const posts = parsePastPosts(json, 'posts_1.json');
  assert.deepEqual(posts, ['Yeni sezon geldi ☕ #kahve #yenisezon', 'Hafta sonu tadım günü! #kahve']);
});

test('LinkedIn CSV ve yapıştırılan metin', () => {
  const csv = 'Date,ShareLink,ShareCommentary\n2024-01-01,x,"Ekibimize yeni bir isim katıldı, hoş geldin!"\n2024-02-01,y,Yeni ofisimizden ilk kare.';
  assert.deepEqual(parsePastPosts(csv, 'Shares.csv'), ['Ekibimize yeni bir isim katıldı, hoş geldin!', 'Yeni ofisimizden ilk kare.']);
  const pasted = 'Birinci gönderinin metni burada.\n\nİkinci paragraf aynı gönderide.\n---\nİkinci gönderi metni de burada.';
  assert.deepEqual(parsePastPosts(pasted), ['Birinci gönderinin metni burada.\n\nİkinci paragraf aynı gönderide.', 'İkinci gönderi metni de burada.']);
});

test('sayım: etiket sıklığı, ortalama uzunluk, emoji alışkanlığı', () => {
  const stats = voiceStats([
    'Sabah kahvesi hazır ☕ #kahve #sabah',
    'Yeni çekirdekler geldi #Kahve #yenisezon',
    'Tadım günü cumartesi #kahve',
    'Kapalıyız, bayramınız kutlu olsun',
  ]);
  assert.equal(stats.postCount, 4);
  assert.deepEqual(stats.hashtags, [{ tag: '#kahve', count: 3 }], 'büyük/küçük harf fark etmez; tek geçenler sayılmaz');
  assert.equal(stats.emoji, 'light');
  assert.ok(stats.averageLength > 15 && stats.averageLength < 40);
});
