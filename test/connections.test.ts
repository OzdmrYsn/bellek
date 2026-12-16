// Google Drive ve Instagram bağlantıları: Google ve Meta yerine bu dosyadaki sahte sunucu
// konuşur. Gerçek bir hesaba ya da internete hiç çıkılmaz.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import type { Asset, Bootstrap, ConnectionsStatus, DriveUpload, Entity, InstagramImport, Post, TeamMember } from '../shared/types.ts';
import { Client, startServer, type TestServer } from './helpers/server.ts';

const PASSWORD = 'deneme-sifresi-123';

let server: TestServer;
let owner: Client;
let fake: http.Server;
let fakeBase = '';
let png: Buffer;

// Sahte Google Drive'ın durumu.
const folders: { id: string; name: string; parent: string }[] = [];
const uploads = new Map<string, { name: string; parents: string[]; mime: string; size: number; received: number }>();
const finished: { name: string; parents: string[]; size: number }[] = [];
let likes = 41;

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
}

function graphError(res: http.ServerResponse, code: number, message: string, subcode?: number): void {
  json(res, 400, { error: { code, message, error_subcode: subcode } });
}

function handleGraph(url: URL, res: http.ServerResponse): void {
  const token = url.searchParams.get('access_token');
  if (url.pathname === '/graph/oauth/access_token') return json(res, 200, { access_token: 'uzun-anahtar', token_type: 'bearer' });
  if (token === 'kotu') return graphError(res, 190, 'Invalid OAuth access token.');
  if (url.pathname === '/graph/me/accounts') {
    if (token === 'sayfasiz') return json(res, 200, { data: [{ name: 'Boş sayfa', access_token: 'x' }] });
    return json(res, 200, { data: [{ name: 'Ajans Sayfası', access_token: 'sayfa-anahtari', instagram_business_account: { id: '1784', username: 'ajans' } }] });
  }
  if (url.pathname === '/graph/1784') {
    // Kullanıcı anahtarının süresi dolmuş: sayfa anahtarıyla yeniden denenmeli.
    if (token === 'uzun-anahtar') return graphError(res, 190, 'Session has expired.');
    const fields = url.searchParams.get('fields') ?? '';
    const username = fields.match(/business_discovery\.username\(([^)]+)\)/)?.[1];
    if (username !== 'acmekahve') return graphError(res, 110, 'Invalid user id', 2207013);
    const cdn = `${fakeBase}/cdn`;
    return json(res, 200, {
      business_discovery: {
        username: 'acmekahve',
        name: 'Acme Kahve',
        biography: 'Küçük partiler, taze kavrum. Kadıköy’de.',
        website: 'https://acmekahve.test/',
        followers_count: 1200,
        media_count: 87,
        profile_picture_url: `${cdn}/profil.png`,
        media: {
          data: [
            {
              id: 'm1', media_type: 'IMAGE', media_url: `${cdn}/1.png`, permalink: 'https://www.instagram.com/p/m1/',
              caption: 'Yeni sezon Etiyopya geldi. Çiçeksi, hafif, berrak.\n\n#kahve #specialty', timestamp: '2026-11-03T09:00:00+0000',
              like_count: likes, comments_count: 3,
            },
            {
              id: 'm2', media_type: 'CAROUSEL_ALBUM', media_url: `${cdn}/2.png`, permalink: 'https://www.instagram.com/p/m2/',
              caption: 'Demleme rehberi: V60 ile dört adım.\n.\n.\n#demleme #v60 #kahve', timestamp: '2026-11-10T09:00:00+0000',
              like_count: 88, comments_count: 9,
              children: { data: [{ media_type: 'IMAGE', media_url: `${cdn}/2a.png` }, { media_type: 'IMAGE', media_url: `${cdn}/2b.png` }] },
            },
            {
              id: 'm3', media_type: 'VIDEO', media_product_type: 'REELS', media_url: `${cdn}/3.mp4`, thumbnail_url: `${cdn}/3.png`,
              permalink: 'https://www.instagram.com/reel/m3/', caption: 'Kavurma günü, perde arkası.', timestamp: '2026-11-20T09:00:00+0000',
              like_count: 130, comments_count: 12,
            },
          ],
        },
      },
    });
  }
  graphError(res, 100, `Unknown path ${url.pathname}`);
}

function body(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function handleGoogle(req: http.IncomingMessage, url: URL, res: http.ServerResponse): Promise<void> {
  const raw = await body(req);
  if (url.pathname === '/token') {
    const form = new URLSearchParams(raw.toString());
    if (form.get('client_secret') !== 'gizli-istemci') return json(res, 401, { error: 'invalid_client' });
    if (form.get('grant_type') === 'authorization_code') {
      if (form.get('code') !== 'iyi-kod') return json(res, 400, { error: 'invalid_grant' });
      return json(res, 200, { access_token: 'erisim', expires_in: 3600, refresh_token: 'yenile' });
    }
    if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'yenile') return json(res, 200, { access_token: 'erisim-2', expires_in: 3600 });
    return json(res, 400, { error: 'invalid_grant' });
  }
  if (!/^Bearer erisim/.test(req.headers.authorization ?? '') && !url.pathname.startsWith('/g/oturum/')) return json(res, 401, { error: { message: 'no auth' } });
  if (url.pathname === '/g/drive/v3/about') return json(res, 200, { user: { emailAddress: 'ajans@ornek.test' } });
  if (url.pathname === '/g/drive/v3/files' && req.method === 'GET') {
    const q = url.searchParams.get('q') ?? '';
    const name = q.match(/name='((?:[^'\\]|\\.)*)'/)?.[1]?.replace(/\\(.)/g, '$1');
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    const hits = folders.filter((folder) => folder.name === name && folder.parent === parent);
    return json(res, 200, { files: hits.map((folder) => ({ id: folder.id, webViewLink: `https://drive.google.com/drive/folders/${folder.id}` })) });
  }
  if (url.pathname === '/g/drive/v3/files' && req.method === 'POST') {
    const meta = JSON.parse(raw.toString()) as { name: string; parents?: string[] };
    const folder = { id: `klasor${folders.length + 1}`, name: meta.name, parent: meta.parents?.[0] ?? 'root' };
    folders.push(folder);
    return json(res, 200, { id: folder.id, webViewLink: `https://drive.google.com/drive/folders/${folder.id}` });
  }
  if (url.pathname === '/g/upload/drive/v3/files') {
    const meta = JSON.parse(raw.toString()) as { name: string; parents: string[] };
    const session = `s${uploads.size + 1}`;
    uploads.set(session, { ...meta, mime: String(req.headers['x-upload-content-type']), size: Number(req.headers['x-upload-content-length']), received: 0 });
    return json(res, 200, {}, { Location: `${fakeBase}/g/oturum/${session}` });
  }
  if (url.pathname.startsWith('/g/oturum/')) {
    const upload = uploads.get(url.pathname.split('/').pop()!)!;
    upload.received += raw.length;
    if (upload.received < upload.size) {
      res.writeHead(308, { Range: `bytes=0-${upload.received - 1}` }).end();
      return;
    }
    finished.push({ name: upload.name, parents: upload.parents, size: upload.received });
    return json(res, 200, { id: `dosya${finished.length}` });
  }
  json(res, 404, { error: { message: `Unknown ${url.pathname}` } });
}

before(async () => {
  png = await sharp({ create: { width: 320, height: 400, channels: 3, background: '#a0522d' } }).png().toBuffer();
  fake = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', fakeBase);
    if (url.pathname.startsWith('/cdn/')) {
      // Her adres ayrı bir görsel olsun ki kütüphanede tek dosyaya inmesin.
      const [r, g, b] = crypto.createHash('md5').update(url.pathname).digest();
      void sharp({ create: { width: 300, height: 300, channels: 3, background: { r, g, b } } })
        .png().toBuffer().then((data) => res.writeHead(200, { 'Content-Type': 'image/png' }).end(data));
      return;
    }
    if (url.pathname.startsWith('/graph/')) return handleGraph(url, res);
    void handleGoogle(req, url, res);
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  fakeBase = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  server = await startServer({
    BELLEK_GRAPH_URL: `${fakeBase}/graph`,
    BELLEK_GOOGLE_AUTH_URL: `${fakeBase}/auth`,
    BELLEK_GOOGLE_TOKEN_URL: `${fakeBase}/token`,
    BELLEK_GOOGLE_API_URL: `${fakeBase}/g`,
  });
  owner = new Client(server.base);
  const setup = await owner.post('/api/auth/setup', { teamName: 'Deneme', name: 'Sahip', email: 'sahip@ornek.test', password: PASSWORD });
  assert.equal(setup.status, 201, JSON.stringify(setup.data));
});

after(async () => {
  await server?.stop();
  await new Promise((resolve) => fake?.close(resolve));
});

describe('Google Drive', () => {
  test('istemci kaydedilir, Google onayından dönülür, dosyalar klasöre parça parça yüklenir', async () => {
    assert.equal((await owner.get<ConnectionsStatus>('/api/connections')).data.drive.configured, false);
    assert.equal((await owner.put('/api/connections/drive', { clientId: 'yanlis', clientSecret: 'x' })).status, 400);
    const saved = await owner.put<ConnectionsStatus>('/api/connections/drive', { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'gizli-istemci' });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.drive.configured, true);
    assert.equal(saved.data.drive.connected, false);
    assert.equal(saved.data.drive.redirectUri, `${server.base}/api/connections/drive/callback`);
    assert.ok(!JSON.stringify(saved.data).includes('gizli-istemci'), 'gizli anahtar geri gönderilmez');

    const start = await owner.post<{ url: string }>('/api/connections/drive/connect');
    const auth = new URL(start.data.url);
    assert.equal(auth.origin + auth.pathname, `${fakeBase}/auth`);
    assert.equal(auth.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
    assert.equal(auth.searchParams.get('access_type'), 'offline');
    const state = auth.searchParams.get('state')!;

    const forged = await owner.navigate(`/api/connections/drive/callback?state=uydurma&code=iyi-kod`);
    assert.equal(forged.status, 302);
    assert.match(forged.location ?? '', /drive=hata/);
    const denied = await owner.navigate(`/api/connections/drive/callback?error=access_denied&state=${state}`);
    assert.match(decodeURIComponent(denied.location ?? ''), /İzin verilmedi/);
    const back = await owner.navigate(`/api/connections/drive/callback?state=${state}&code=iyi-kod`);
    assert.equal(back.location, '/ayarlar/entegrasyonlar?drive=bagli');
    // Aynı istek ikinci kez kullanılamaz.
    assert.match((await owner.navigate(`/api/connections/drive/callback?state=${state}&code=iyi-kod`)).location ?? '', /drive=hata/);

    const status = (await owner.get<ConnectionsStatus>('/api/connections')).data.drive;
    assert.equal(status.connected, true);
    assert.equal(status.account, 'ajans@ornek.test');
    assert.equal((await owner.get<Bootstrap>('/api/bootstrap')).data.app.drive, true);

    const form = new FormData();
    form.append('files', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'vitrin.png');
    const asset = (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets[0];
    const sent = await owner.post<DriveUpload>('/api/connections/drive/upload', { assetIds: [asset.id, 'as_yok'], folder: 'Acme / Kasım' });
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    assert.equal(sent.data.uploaded, 1);
    assert.equal(sent.data.failed.length, 1);
    assert.equal(sent.data.folderUrl, 'https://drive.google.com/drive/folders/klasor2');
    assert.deepEqual(folders, [{ id: 'klasor1', name: 'Acme', parent: 'root' }, { id: 'klasor2', name: 'Kasım', parent: 'klasor1' }]);
    assert.equal(finished[0].name, 'vitrin.png');
    assert.deepEqual(finished[0].parents, ['klasor2']);
    assert.equal(finished[0].size, asset.size);

    // Klasörler ikinci kez açılmaz; aynı adlı ama başka yerdeki klasör ayrı tutulur.
    await owner.post('/api/connections/drive/upload', { assetIds: [asset.id], folder: 'Acme/Kasım' });
    assert.equal(folders.length, 2);
    assert.equal(finished.length, 2);
    await owner.post('/api/connections/drive/upload', { assetIds: [asset.id], folder: 'Kasım' });
    assert.deepEqual(folders[2], { id: 'klasor3', name: 'Kasım', parent: 'root' });

    const gone = await owner.del<ConnectionsStatus>('/api/connections/drive');
    assert.equal(gone.data.drive.connected, false);
    assert.equal(gone.data.drive.configured, true);
    assert.equal((await owner.post('/api/connections/drive/upload', { assetIds: [asset.id] })).status, 400);
  });
});

describe('Instagram', () => {
  let brand: Entity;

  test('anahtar doğrulanır; işletme hesabı olmayan anahtar açık bir hatayla reddedilir', async () => {
    assert.equal((await owner.put('/api/connections/instagram', { token: '' })).status, 400);
    const expired = await owner.put<{ error: string }>('/api/connections/instagram', { token: 'kotu' });
    assert.equal(expired.status, 400);
    assert.match(expired.data.error, /süresi dolmuş/);
    const noAccount = await owner.put<{ error: string }>('/api/connections/instagram', { token: 'sayfasiz' });
    assert.match(noAccount.data.error, /işletme hesabına ulaşılamadı/);
    const ok = await owner.put<ConnectionsStatus>('/api/connections/instagram', { token: 'kisa', appId: '1', appSecret: 's' });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.deepEqual(ok.data.instagram, { connected: true, username: 'ajans', page: 'Ajans Sayfası' });
    assert.ok(!JSON.stringify(ok.data).includes('sayfa-anahtari'));
    assert.equal((await owner.get<Bootstrap>('/api/bootstrap')).data.app.instagram, true);
  });

  test('marka hesabı içe aktarılır: profil, görseller, yayınlanmış gönderiler, marka kimliği ve ses tonu', async () => {
    brand = (await owner.post<Entity>('/api/entities', { type: 'brand', name: 'Acme Kahve' })).data;
    const missing = await owner.post<{ error: string }>(`/api/entities/${brand.id}/instagram`, { handle: '@yokboyle' });
    assert.equal(missing.status, 400);
    assert.match(missing.data.error, /işletme veya içerik üreticisi/);
    assert.equal((await owner.post(`/api/entities/${brand.id}/instagram`, { handle: 'boşluk var' })).status, 400);

    const res = await owner.post<InstagramImport>(`/api/entities/${brand.id}/instagram`, {
      handle: 'https://www.instagram.com/acmekahve/', limit: 12, posts: true, learn: true,
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const result = res.data;
    assert.deepEqual(result.failed, []);
    assert.equal(result.media, 3);
    assert.equal(result.assets, 4, 'görsel + iki karusel karesi + video kapağı');
    assert.equal(result.logo, true);
    assert.deepEqual(result.posts, { created: 3, updated: 0 });
    assert.equal(result.analyzed, true);
    assert.ok(result.voice && result.voice.postCount === 3);
    assert.equal(result.profile.followers, 1200);

    const entity = result.entity;
    assert.equal(entity.description, 'Küçük partiler, taze kavrum. Kadıköy’de.');
    assert.equal(entity.data.socials?.instagram, '@acmekahve');
    assert.equal(entity.data.website, 'acmekahve.test');
    assert.ok(entity.avatarAssetId);
    assert.equal(entity.assets.filter((asset) => asset.role === 'logo').length, 1);
    assert.equal(entity.assets.filter((asset) => asset.role === 'example').length, 4);

    const posts = (await owner.get<Post[]>(`/api/posts?brand=${brand.id}`)).data.filter((post) => post.data.source?.kind === 'instagram');
    assert.equal(posts.length, 3);
    const first = posts.find((post) => post.data.source?.id === 'm1')!;
    assert.equal(first.status, 'published');
    assert.equal(first.caption, 'Yeni sezon Etiyopya geldi. Çiçeksi, hafif, berrak.');
    assert.deepEqual(first.hashtags, ['#kahve', '#specialty']);
    assert.equal(first.data.metrics?.likes, 41);
    assert.equal(first.assetIds.length, 1);
    const carousel = posts.find((post) => post.data.source?.id === 'm2')!;
    assert.equal(carousel.caption, 'Demleme rehberi: V60 ile dört adım.');
    assert.equal(carousel.assetIds.length, 2);
    assert.equal(posts.find((post) => post.data.source?.id === 'm3')!.format, 'story');
  });

  test('yeniden aktarım gönderileri çoğaltmaz, sonuçları günceller; elle girilmiş alanlara dokunmaz', async () => {
    await owner.patch(`/api/entities/${brand.id}`, { description: 'Elle yazılmış tanıtım' });
    likes = 77;
    const again = await owner.post<InstagramImport>(`/api/entities/${brand.id}/instagram`, { handle: 'acmekahve', posts: true });
    assert.equal(again.status, 200, JSON.stringify(again.data));
    assert.deepEqual(again.data.posts, { created: 0, updated: 3 });
    assert.equal(again.data.voice, null, 'yapay zekâ istenmedi');
    assert.equal(again.data.entity.description, 'Elle yazılmış tanıtım');
    assert.equal(again.data.entity.assets.filter((asset) => asset.role === 'example').length, 4, 'aynı görseller yeniden bağlanmaz');
    const posts = (await owner.get<Post[]>(`/api/posts?brand=${brand.id}`)).data.filter((post) => post.data.source?.kind === 'instagram');
    assert.equal(posts.length, 3);
    assert.equal(posts.find((post) => post.data.source?.id === 'm1')!.data.metrics?.likes, 77);
  });

  test('ayar yetkisi olmayan üye bağlantıları değiştiremez; içerik yetkisi yoksa gönderi kaydı açılmaz', async () => {
    const created = await owner.post<TeamMember>('/api/team/members', {
      email: 'hafiza@ornek.test', password: PASSWORD, name: 'Hafıza', permissions: ['memory.edit', 'library.edit'],
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const member = new Client(server.base);
    await member.post('/api/auth/login', { email: 'hafiza@ornek.test', password: PASSWORD });
    await member.post('/api/auth/me/complete', { name: 'Hafıza', password: `${PASSWORD}-yeni` });
    assert.equal((await member.get('/api/connections')).status, 403);
    assert.equal((await member.del('/api/connections/instagram')).status, 403);
    const other = (await owner.post<Entity>('/api/entities', { type: 'brand', name: 'Başka Marka' })).data;
    const res = await member.post<InstagramImport>(`/api/entities/${other.id}/instagram`, { handle: 'acmekahve', posts: true, learn: true });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.deepEqual(res.data.posts, { created: 0, updated: 0 });
    assert.equal(res.data.voice, null);
    assert.equal(res.data.assets, 4);
  });
});
