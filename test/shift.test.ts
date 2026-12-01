import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

// Toplu tarih kaydırma takvim günüyle yapılır; yaz saati geçişinde saat korunmalı.
// Sunucunun saat dilimine bağlı olduğu için ayrı bir süreçte, yaz saati uygulanan bir dilimle denenir.
test('gün kaydırma yaz saati geçişinde saati korur', () => {
  const script = `
    const d = new Date(2027, 2, 27, 10, 0); // 27 Mart 2027 10:00, Berlin'de yaz saatinden bir gün önce
    d.setDate(d.getDate() + 2);
    const naive = new Date(new Date(2027, 2, 27, 10, 0).getTime() + 2 * 86400000);
    process.stdout.write(JSON.stringify([d.getHours(), naive.getHours()]));
  `;
  const out = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'Europe/Berlin' }, encoding: 'utf8' });
  const [kept, naive] = JSON.parse(out.stdout) as [number, number];
  assert.equal(kept, 10);
  assert.equal(naive, 11, 'milisaniyeyle kaydırma saati bir kaydırırdı');
});
