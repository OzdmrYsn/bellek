import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { CHANGELOG } from '../shared/changelog.ts';
import { TARGET, renderChangelog } from '../scripts/guncellemeler.ts';

test('Yenilikler kayıtlarının kimlikleri benzersiz, en yenisi en üstte', () => {
  const ids = CHANGELOG.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  const dates = CHANGELOG.map((entry) => entry.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  for (const entry of CHANGELOG) assert.ok(entry.items.length > 0, `${entry.id} boş`);
});

test('GUNCELLEMELER.md, Yenilikler ekranıyla aynı içeriği taşır', () => {
  assert.equal(fs.readFileSync(TARGET, 'utf8'), renderChangelog(), 'npm run guncellemeler çalıştırın');
});
