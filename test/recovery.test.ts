import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { AuthState } from '../shared/types.ts';
import { Client, startServer } from './helpers/server.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);
const PASSWORD = 'deneme-sifresi-123';

async function recover(dataDir: string, email?: string): Promise<{ code: number; out: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, ['--import', 'tsx', 'scripts/sifre-sifirla.ts', ...(email ? [email] : [])], {
      cwd: ROOT,
      env: { ...process.env, BELLEK_DATA_DIR: dataDir },
    });
    return { code: 0, out: stdout + stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, out: failed.stdout + failed.stderr };
  }
}

test('şifresini unutan sahip, bilgisayardaki kurtarma komutuyla geçici şifre alır ve yenisini belirler', async () => {
  const server = await startServer();
  try {
    const owner = new Client(server.base);
    assert.ok((await owner.post('/api/auth/setup', { name: 'Sahip', email: 'sahip@ornek.test', password: PASSWORD })).status < 300);
    assert.equal((await owner.get('/api/auth/sessions')).status, 200);

    const unknown = await recover(server.dataDir, 'yok@ornek.test');
    assert.equal(unknown.code, 1);
    assert.match(unknown.out, /sahip@ornek\.test \(sahip\)/, 'bilinmeyen adreste hesaplar listelenir');

    const done = await recover(server.dataDir);
    assert.equal(done.code, 0, done.out);
    const temporary = /Geçici şifre: (\S+)/.exec(done.out)?.[1];
    assert.ok(temporary && temporary.length >= 12, done.out);

    // Açık oturum kapandı; eski şifre artık geçmez.
    assert.equal((await owner.get('/api/auth/sessions')).status, 401);
    assert.equal((await new Client(server.base).post('/api/auth/login', { email: 'sahip@ornek.test', password: PASSWORD })).status, 400);

    // Geçici şifreyle girilir ama önce yeni şifre belirlenmeli.
    const again = new Client(server.base);
    assert.equal((await again.post('/api/auth/login', { email: 'sahip@ornek.test', password: temporary })).status, 200);
    const state = await again.get<AuthState>('/api/auth');
    assert.equal(state.data.user?.mustChangePassword, true);
    assert.equal((await again.get('/api/posts')).status, 403, 'yeni şifre belirlenmeden stüdyoya girilmez');
    assert.equal((await again.post('/api/auth/me/complete', { password: temporary })).status, 400, 'geçici şifre kalıcı yapılamaz');
    assert.equal((await again.post('/api/auth/me/complete', { password: `${PASSWORD}-yeni` })).status, 200);
    assert.equal((await again.get('/api/posts')).status, 200);
    assert.equal((await new Client(server.base).post('/api/auth/login', { email: 'sahip@ornek.test', password: temporary })).status, 400, 'geçici şifre bir daha işe yaramaz');
  } finally {
    await server.stop();
  }
});
