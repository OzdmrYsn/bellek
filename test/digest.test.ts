import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digestDue, emptyDays, weekKey } from '../server/notifications.ts';

test('hafta anahtarı haftanın pazartesisidir', () => {
  assert.equal(weekKey(new Date(2027, 0, 4, 12)), '2027-01-04'); // pazartesi
  assert.equal(weekKey(new Date(2027, 0, 10, 23)), '2027-01-04'); // pazar
  assert.equal(weekKey(new Date(2027, 0, 11, 0, 5)), '2027-01-11');
});

test('özet pazartesi 09:00’dan önce gitmez, hafta içinde bir kez gider', () => {
  assert.equal(digestDue(new Date(2027, 0, 4, 8, 59), null), false);
  assert.equal(digestDue(new Date(2027, 0, 4, 9, 0), null), true);
  assert.equal(digestDue(new Date(2027, 0, 6, 15), null), true, 'pazartesi kapalıysa çarşamba gider');
  assert.equal(digestDue(new Date(2027, 0, 6, 15), '2027-01-04'), false);
  assert.equal(digestDue(new Date(2027, 0, 11, 9, 30), '2027-01-04'), true);
});

test('boş günler bugünden pazara kadar, yerel güne göre sayılır', () => {
  const wednesday = new Date(2027, 0, 6, 9, 30);
  const sunday = new Date(2027, 0, 11);
  const scheduled = [new Date(2027, 0, 6, 23, 30), new Date(2027, 0, 8, 10), new Date(2027, 0, 4, 10)].map((date) => date.toISOString());
  const days = emptyDays(scheduled, wednesday, sunday).map((day) => day.getDate());
  assert.deepEqual(days, [7, 9, 10], 'çarşamba gece 23:30 o güne sayılır; pazartesi geçmişte kaldığı için sayılmaz');
  assert.deepEqual(emptyDays([], new Date(2027, 0, 10, 20), sunday).map((day) => day.getDate()), [10]);
});
