import assert from 'node:assert/strict';
import { test } from 'node:test';
import { driveBackupDue } from '../server/driveBackup.ts';

test('Drive yedeği günde bir; başarısız denemeden sonra en erken bir saat sonra', () => {
  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * 3600000).toISOString();
  const state = { enabled: true, at: null, attemptAt: null, error: null };
  assert.equal(driveBackupDue(state, now), true);
  assert.equal(driveBackupDue({ ...state, enabled: false }, now), false);
  assert.equal(driveBackupDue({ ...state, attemptAt: ago(0.5) }, now), false);
  assert.equal(driveBackupDue({ ...state, attemptAt: ago(1.1) }, now), true);
  assert.equal(driveBackupDue({ ...state, at: ago(23), attemptAt: ago(23) }, now), false);
  assert.equal(driveBackupDue({ ...state, at: ago(25), attemptAt: ago(25) }, now), true);
});
