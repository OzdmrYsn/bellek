import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import type { AuthState } from '../shared/types.ts';
import { startServer } from './helpers/server.ts';

test('ana sayfa: takım adı ve kurulumun yeri giriş yapmamış birine söylenmez; oturum çerezi bağlantı noktasına göre adlanır', async () => {
  const server = await startServer();
  try {
    const port = new URL(server.base).port;
    const local = (await (await fetch(`${server.base}/api/auth`)).json()) as AuthState;
    assert.equal(local.machine?.port, Number(port));
    assert.equal(local.machine?.dataDir, server.dataDir);

    // Yerel olmayan bir ana makine adıyla gelen istek kurulumun yerini görmez: yalnızca bu
    // bilgisayara açık kurulumda böyle bir istek baştan reddedilir.
    const remote = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: Number(port), path: '/api/auth', headers: { Host: `bellek.ornek.test:${port}` } }, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on('error', reject);
    });
    assert.equal(remote.status, 403);
    assert.ok(!remote.body.includes(server.dataDir));

    // İkinci bir takım başka bir bağlantı noktasında çalışınca çerezleri çakışmasın.
    const setup = await fetch(`${server.base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teamName: 'Gizli Ajans', name: 'Sahip', email: 'sahip@ornek.test', password: 'deneme-sifresi-123' }),
    });
    assert.ok(setup.status < 300);
    const cookie = (setup.headers.get('set-cookie') ?? '').split(';')[0];
    // Takımın adı giriş yapmamış birine söylenmez; oturumu olan üye görür.
    const anonymous = (await (await fetch(`${server.base}/api/auth`)).json()) as AuthState;
    assert.equal(anonymous.teamName, '');
    const member = (await (await fetch(`${server.base}/api/auth`, { headers: { Cookie: cookie } })).json()) as AuthState;
    assert.equal(member.teamName, 'Gizli Ajans');
    assert.match(setup.headers.get('set-cookie') ?? '', new RegExp(`^bellek_oturum_${port}=`));
  } finally {
    await server.stop();
  }
});
