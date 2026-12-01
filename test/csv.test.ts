import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectDelimiter, parseCsv, toCsv } from '../shared/csv.ts';

test('tırnaklı alanlar, kaçışlı tırnak ve alan içi satır sonu', () => {
  const rows = parseCsv('başlık,metin\r\n"Bir, iki","Satır 1\nSatır 2 ""alıntı"""\r\nSade,metin\n\n');
  assert.deepEqual(rows, [['başlık', 'metin'], ['Bir, iki', 'Satır 1\nSatır 2 "alıntı"'], ['Sade', 'metin']]);
});

test('Türkçe Excel noktalı virgül ve BOM', () => {
  const text = '﻿Tarih;Platform;Metin\n2027-01-02;instagram;"a;b"\n';
  assert.equal(detectDelimiter(text), ';');
  assert.deepEqual(parseCsv(text), [['Tarih', 'Platform', 'Metin'], ['2027-01-02', 'instagram', 'a;b']]);
});

test('yazılan CSV geri okununca aynı kalır', () => {
  const rows = [['a', 'b,c', 'satır\nsonu', 'tırnak "x"', ' boşluk'], ['', '1', null, undefined, 'ğüşiöç']];
  const text = toCsv(rows);
  assert.ok(text.startsWith('﻿'));
  assert.deepEqual(parseCsv(text), [['a', 'b,c', 'satır\nsonu', 'tırnak "x"', ' boşluk'], ['', '1', '', '', 'ğüşiöç']]);
});

test('formül gibi başlayan metin hücreleri korunur, sayılar olduğu gibi kalır', async () => {
  const { toCsv, parseCsv, unguard } = await import('../shared/csv.ts');
  const csv = toCsv([['başlık', 'sayı'], ['=HYPERLINK("http://x")', -5], ['+90 555', 3], ['- madde', 0]]);
  const rows = parseCsv(csv.replace(/^﻿/, ''));
  assert.equal(rows[1][0], `'=HYPERLINK("http://x")`);
  assert.equal(rows[1][1], '-5');
  assert.equal(unguard(rows[1][0]), '=HYPERLINK("http://x")');
  assert.equal(unguard(rows[3][0]), '- madde');
  assert.equal(unguard("'merhaba"), "'merhaba", 'yalnızca formül işaretinden önceki kesme kaldırılır');
  // Hangi ayırıcıyla açılırsa açılsın hücrenin ortası yeni hücre başlatmasın.
  assert.match(toCsv([['a;=cmd|calc', 'b,=x']]), /"a;=cmd\|calc","b,=x"/);
  assert.match(toCsv([['a,b']], ';'), /"a,b"/);
  // Gerçekten kesme işaretiyle başlayan metinler gidiş-dönüşte aynen kalır.
  for (const original of ["'=SUM(A1)", "'-- alıntı", "''çift", "'tek"]) {
    const back = parseCsv(toCsv([['x'], [original]]).replace(/^\uFEFF/, ''))[1][0];
    assert.equal(unguard(back), original);
  }
});
