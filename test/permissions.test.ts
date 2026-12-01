import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_PERMISSIONS, PRESETS, can, normalizePermissions, presetOf } from '../shared/permissions.ts';

test('bilinmeyenleri atar, yinelenenleri ayıklar, bağlı yetkileri ekler, katalog sırasına dizer', () => {
  assert.deepEqual(normalizePermissions(['providers.manage', 'studio.generate', 'uydurma', 'studio.generate']), [
    'studio.generate', 'providers.view', 'providers.manage',
  ]);
  assert.deepEqual(normalizePermissions('değil-dizi'), []);
});

test('hazır roller tanınır, diğerleri özel sayılır', () => {
  for (const preset of PRESETS) assert.equal(presetOf([...preset.permissions].reverse()), preset.id);
  assert.equal(presetOf(['studio.generate']), 'custom');
});

test('sahip her şeyi yapar, üye yalnızca kendisine verileni', () => {
  const owner = { role: 'owner', permissions: [] };
  const member = { role: 'member', permissions: ['memory.edit'] };
  for (const permission of ALL_PERMISSIONS) assert.equal(can(owner, permission), true);
  assert.equal(can(member, 'memory.edit'), true);
  assert.equal(can(member, 'memory.delete'), false);
  assert.equal(can(null, 'memory.edit'), false);
});
