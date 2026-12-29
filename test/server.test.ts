// Sunucunun uçtan uca davranışı: hesaplar, yetkiler, sohbetten üretim, iş denetimi,
// bütçe ve webhook'lar. Her koşu kendi geçici veri klasöründe, deneme sağlayıcısıyla çalışır.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localStamp } from '../server/postsCsv.ts';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type {
  Asset, Campaign, EntityDetail, EntityKitImport, HashtagSet, SearchResult, UnusedReport, CampaignReviewLink, CampaignReviewView, Collection, ConversationDetail, DuplicateReport, PostTemplate, SimilarAsset, Integration, IntegrationDelivery, Job, NotificationList, Post, PostComment, PostReview, PostRevision, SavedPrompt, TeamMember, UsageReport, VoiceLearning, ClientComment, PortalInfo, PortalView, MusicTrack,
} from '../shared/types.ts';
import type { BrandCheck } from '../shared/brandcheck.ts';
import { detectDelimiter, parseCsv } from '../shared/csv.ts';
import { Client, startServer, waitFor, type TestServer } from './helpers/server.ts';

const PASSWORD = 'deneme-sifresi-123';

interface Hook {
  event: string;
  payload: Record<string, unknown>;
  signature: string | undefined;
  eventHeader: string | undefined;
  raw: string;
}

let server: TestServer;
let owner: Client;
let ownerId: string;
const hooks: Hook[] = [];
let hookServer: http.Server;
let hookUrl: string;

/** Takım sahibinin açtığı üyeyle giriş yapıp kendi şifresini belirlemiş bir istemci döndürür. */
async function member(email: string, permissions: string[]): Promise<{ client: Client; id: string }> {
  const created = await owner.post<TeamMember>('/api/team/members', { email, password: PASSWORD, name: email.split('@')[0], permissions });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const client = new Client(server.base);
  assert.equal((await client.post('/api/auth/login', { email, password: PASSWORD })).status, 200);
  const done = await client.post('/api/auth/me/complete', { name: email.split('@')[0], password: `${PASSWORD}-yeni` });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  return { client, id: created.data.id };
}

async function settled(client: Client, jobId: string): Promise<Job> {
  return waitFor(
    async () => (await client.get<Job>(`/api/jobs/${jobId}`)).data,
    (job) => job.status !== 'queued' && job.status !== 'running',
  );
}

before(async () => {
  hookServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw) as { event: string; payload: Record<string, unknown> };
      hooks.push({
        event: body.event,
        payload: body.payload,
        signature: req.headers['x-bellek-signature'] as string | undefined,
        eventHeader: req.headers['x-bellek-event'] as string | undefined,
        raw,
      });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
  hookUrl = `http://127.0.0.1:${(hookServer.address() as AddressInfo).port}/kanca`;
  server = await startServer();
  owner = new Client(server.base);
});

after(async () => {
  await server?.stop();
  await new Promise((resolve) => hookServer?.close(resolve));
});

describe('hesaplar ve yetkiler', () => {
  test('oturum olmadan uçlar kapalıdır', async () => {
    const res = await new Client(server.base).get('/api/bootstrap');
    assert.equal(res.status, 401);
  });

  test('ilk hesap takım sahibi olur', async () => {
    const res = await owner.post<{ user: { id: string; role: string } }>('/api/auth/setup', {
      teamName: 'Deneme', name: 'Sahip', email: 'sahip@ornek.test', password: PASSWORD,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.user.role, 'owner');
    ownerId = res.data.user.id;
    assert.equal((await owner.get('/api/bootstrap')).status, 200);
  });

  test('yetkisiz üye üretim yapamaz, harcamayı göremez', async () => {
    const { client } = await member('izleyici@ornek.test', []);
    assert.equal((await client.post('/api/conversations', {})).status, 403);
    assert.equal((await client.get('/api/usage')).status, 403);
    assert.equal((await client.get('/api/integrations')).status, 403);
  });
});

describe('üretim, iş denetimi ve webhook', () => {
  let conversationJob: Job;

  test('webhook entegrasyonu oluşturulur ve gizli anahtar geri okunmaz', async () => {
    const res = await owner.post<Integration>('/api/integrations', {
      type: 'webhook',
      name: 'Deneme kancası',
      config: { url: hookUrl, secret: 'gizli-anahtar', events: ['job.completed', 'job.failed', 'post.created'] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.config.secret, '••••');
  });

  test('sohbetten gönderi ve görsel üretilir; iş bitince webhook gider', async () => {
    const conversation = await owner.post<{ id: string }>('/api/conversations', {});
    assert.equal(conversation.status, 201);
    const turn = await owner.post(`/api/conversations/${conversation.data.id}/messages`, {
      content: 'Bir kahve dükkânı için instagram gönderisi hazırla', mode: 'post',
    });
    assert.equal(turn.status, 201, JSON.stringify(turn.data));

    const detail = await waitFor(
      async () => (await owner.get<ConversationDetail>(`/api/conversations/${conversation.data.id}`)).data,
      (d) => d.jobs.length > 0 && d.jobs.every((j) => j.status === 'succeeded') && d.messages.every((m) => m.status !== 'streaming'),
    );
    assert.equal(detail.posts.length, 1);
    conversationJob = detail.jobs[0];
    assert.equal(conversationJob.userId, ownerId);

    const hook = await waitFor(
      async () => hooks.find((h) => h.event === 'job.completed' && (h.payload.jobId as string) === conversationJob.id),
      (h) => !!h,
    );
    const expected = `sha256=${crypto.createHmac('sha256', 'gizli-anahtar').update(hook!.raw).digest('hex')}`;
    assert.equal(hook!.signature, expected);
    assert.equal(hook!.eventHeader, 'job.completed');
  });

  test('başkasının sohbetindeki iş, sohbeti göremeyen üyeye görünmez', async () => {
    const { client } = await member('editor@ornek.test', ['studio.generate']);
    assert.equal((await client.post(`/api/jobs/${conversationJob.id}/cancel`)).status, 404);
    assert.equal((await client.post(`/api/jobs/${conversationJob.id}/retry`)).status, 404);
  });

  test('sohbetleri görebilen üye başkasının işini durduramaz', async () => {
    const { client } = await member('gozcu@ornek.test', ['studio.generate', 'chats.viewAll']);
    assert.equal((await client.get(`/api/jobs/${conversationJob.id}`)).status, 200);
    assert.equal((await client.post(`/api/jobs/${conversationJob.id}/cancel`)).status, 403);
  });

  test('başarısız iş webhook gönderir; başkasının kütüphane işi yeniden denenemez', async () => {
    const { client, id } = await member('uretici@ornek.test', ['studio.generate']);
    const created = await client.post<Job>('/api/generate', { prompt: 'hata ver', entityIds: [] });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const failed = await settled(client, created.data.id);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.userId, id);
    await waitFor(async () => hooks.some((h) => h.event === 'job.failed' && h.payload.jobId === failed.id), Boolean);

    const other = (await member('baska@ornek.test', ['studio.generate'])).client;
    assert.equal((await other.post(`/api/jobs/${failed.id}/retry`)).status, 403);

    // Sahip yeniden denediğinde harcama artık sahibe yazılır.
    const retried = await owner.post<Job>(`/api/jobs/${failed.id}/retry`);
    assert.equal(retried.status, 200, JSON.stringify(retried.data));
    assert.equal(retried.data.userId, ownerId);
    assert.equal((await settled(owner, failed.id)).status, 'failed');
  });

  test('bütçe sınırı dolunca yeniden deneme de durur', async () => {
    const created = await owner.post<Job>('/api/generate', { prompt: 'hata ver', entityIds: [] });
    const failed = await settled(owner, created.data.id);
    assert.equal(failed.status, 'failed');

    // Önceki üretimler sınırı çoktan aştı (deneme görseli adet başına 0,04 $).
    assert.equal((await owner.patch('/api/settings', { budget: { monthlyLimit: 0.01 } })).status, 200);
    const blocked = await owner.post<{ error: string }>(`/api/jobs/${failed.id}/retry`);
    assert.equal(blocked.status, 422);
    assert.match(blocked.data.error, /sınır/);
    assert.equal((await owner.get<Job>(`/api/jobs/${failed.id}`)).data.status, 'failed');
    assert.equal((await owner.patch('/api/settings', { budget: { monthlyLimit: null } })).status, 200);
  });
});

describe('webhook yönetimi', () => {
  test('geçersiz adres ve olaylar reddedilir, bilinmeyen olaylar ayıklanır', async () => {
    const bad = await owner.post('/api/integrations', { type: 'webhook', name: 'Kötü', config: { url: 'ftp://x', events: ['post.created'] } });
    assert.equal(bad.status, 400);
    const none = await owner.post('/api/integrations', { type: 'webhook', name: 'Boş', config: { url: hookUrl, events: ['uydurma'] } });
    assert.equal(none.status, 400);
    const ok = await owner.post<Integration>('/api/integrations', {
      type: 'webhook', name: 'Karışık', config: { url: hookUrl, events: ['post.updated', 'uydurma', 'post.updated'], secret: 'abc' },
    });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.data.config.events, ['post.updated']);

    // Maskeli anahtar geri gelirse saklanan korunur; boş dize anahtarı kaldırır.
    const kept = await owner.patch<Integration>(`/api/integrations/${ok.data.id}`, { config: { secret: '••••' } });
    assert.equal(kept.data.config.secret, '••••');
    const removed = await owner.patch<Integration>(`/api/integrations/${ok.data.id}`, { config: { secret: '' } });
    assert.equal(removed.data.config.secret, undefined);
    assert.equal((await owner.patch(`/api/integrations/${ok.data.id}`, { status: 'error' })).status, 400);
  });

  test('art arda gelen gönderi güncellemeleri tek webhook olarak gider ve günlüğe yazılır', async () => {
    const before = hooks.filter((h) => h.event === 'post.updated').length;
    const post = await owner.post<Post>('/api/posts', { title: 'Taslak', caption: 'a' });
    assert.equal(post.status, 201);
    for (const caption of ['ab', 'abc', 'abcd']) {
      assert.equal((await owner.patch(`/api/posts/${post.data.id}`, { caption })).status, 200);
    }
    const updates = await waitFor(
      async () => hooks.filter((h) => h.event === 'post.updated').slice(before),
      (list) => list.length >= 1,
    );
    await new Promise((r) => setTimeout(r, 600));
    const all = hooks.filter((h) => h.event === 'post.updated').slice(before);
    assert.equal(all.length, updates.length);
    assert.equal(all.length, 1);
    assert.equal((all[0].payload.post as Post).caption, 'abcd');

    const list = (await owner.get<Integration[]>('/api/integrations')).data;
    const target = list.find((i) => i.name === 'Karışık')!;
    const log = await owner.get<IntegrationDelivery[]>(`/api/integrations/${target.id}/deliveries`);
    assert.equal(log.status, 200);
    assert.ok(log.data.some((entry) => entry.event === 'post.updated' && entry.status === 'sent'));
  });
});

describe('bildirimler', () => {
  const notes = async (client: Client) => (await client.get<NotificationList>('/api/notifications')).data;

  test('takıma katılan üye sahibe bildirilir', async () => {
    const list = await notes(owner);
    assert.ok(list.items.some((n) => n.kind === 'member.joined' && n.title.includes('izleyici')), JSON.stringify(list.items.map((n) => n.title)));
  });

  test('müşteri kararı içerik hazırlayanlara gider, izleyiciye gitmez', async () => {
    const viewer = await member('seyirci@ornek.test', []);
    const writer = await member('yazar@ornek.test', ['content.edit']);
    const post = await owner.post<Post>('/api/posts', { title: 'Onaylık', caption: 'Merhaba' });
    const review = await owner.post<Post>(`/api/posts/${post.data.id}/review`);
    const token = (review.data.review as PostReview).token;
    const decided = await new Client(server.base).post(`/api/review/${token}`, { status: 'changes', reviewer: 'Ayşe', comment: 'Rengi değiştirin' });
    assert.equal(decided.status, 200, JSON.stringify(decided.data));

    for (const client of [owner, writer.client]) {
      const found = await waitFor(() => notes(client), (list) => list.items.some((n) => n.kind === 'review'));
      const item = found.items.find((n) => n.kind === 'review')!;
      assert.match(item.title, /Ayşe düzeltme istedi/);
      assert.equal(item.body, 'Rengi değiştirin');
      assert.equal(item.link, `/icerik/${post.data.id}`);
    }
    assert.equal((await notes(viewer.client)).items.filter((n) => n.kind === 'review').length, 0);
  });

  test('yayın zamanı gelen gönderi bir kez duyurulur ve post.due webhook gider; eski tarih duyurulmaz', async () => {
    const hook = await owner.post<Integration>('/api/integrations', { type: 'webhook', name: 'Yayın', config: { url: hookUrl, events: ['post.due'] } });
    assert.equal(hook.status, 201);
    const due = await owner.post<Post>('/api/posts', { title: 'Zamanı geldi', caption: 'x', scheduledAt: new Date(Date.now() - 60000).toISOString() });
    const stale = await owner.post<Post>('/api/posts', { title: 'Çok eski', caption: 'y', scheduledAt: new Date(Date.now() - 3 * 86400000).toISOString() });
    assert.equal(due.data.status, 'scheduled');

    await waitFor(async () => hooks.filter((h) => h.event === 'post.due'), (list) => list.length >= 1);
    const list = await waitFor(() => notes(owner), (l) => l.items.some((n) => n.kind === 'post.due'));
    const dueNotes = list.items.filter((n) => n.kind === 'post.due');
    assert.equal(dueNotes.length, 1);
    assert.equal(dueNotes[0].link, `/icerik/${due.data.id}`);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(hooks.filter((h) => h.event === 'post.due').length, 1, 'aynı tarih iki kez duyurulmamalı');
    assert.equal((hooks.find((h) => h.event === 'post.due')!.payload.postId), due.data.id);
    assert.ok(!hooks.some((h) => h.event === 'post.due' && h.payload.postId === stale.data.id));
    // Görselsiz Instagram gönderisi hazır değil: bildirim ve webhook bunu söyler.
    const payload = hooks.find((h) => h.event === 'post.due')!.payload as { ready: boolean; problems: string[] };
    assert.equal(payload.ready, false);
    assert.ok(payload.problems.some((text) => /görselsiz/.test(text)), JSON.stringify(payload.problems));
    assert.match(dueNotes[0].body, /hazır değil: Instagram görselsiz gönderi kabul etmez/);

    // Tarih değişirse yeniden duyurulur.
    await owner.patch(`/api/posts/${due.data.id}`, { scheduledAt: new Date(Date.now() - 1000).toISOString() });
    await waitFor(async () => hooks.filter((h) => h.event === 'post.due').length, (n) => n === 2);
  });

  test('takım bütçesinin %80’i geçilince usage.view sahiplerine bir kez haber verilir', async () => {
    const usage = await owner.get<UsageReport>('/api/usage');
    const limit = Math.round(((usage.data.monthSpend + 0.04) / 0.9) * 100) / 100;
    assert.equal((await owner.patch('/api/settings', { budget: { monthlyLimit: limit } })).status, 200);
    const job = await owner.post<Job>('/api/generate', { prompt: 'deniz feneri', count: 1, entityIds: [] });
    assert.equal((await settled(owner, job.data.id)).status, 'succeeded');
    const list = await waitFor(() => notes(owner), (l) => l.items.some((n) => n.kind === 'budget'));
    const alerts = list.items.filter((n) => n.kind === 'budget');
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].title, /%80/);
    assert.equal((await owner.patch('/api/settings', { budget: { monthlyLimit: null } })).status, 200);
  });

  test('kişisel sınır tek adımda aşılırsa yalnızca "doldu" bildirimi gider', async () => {
    const spender = await member('butceli@ornek.test', ['studio.generate']);
    assert.equal((await owner.patch(`/api/team/members/${spender.id}`, { monthlyLimit: 0.03 })).status, 200);
    const job = await spender.client.post<Job>('/api/generate', { prompt: 'kum saati', count: 1, entityIds: [] });
    assert.equal(job.status, 201, JSON.stringify(job.data));
    assert.equal((await settled(spender.client, job.data.id)).status, 'succeeded');
    const list = await waitFor(() => notes(spender.client), (l) => l.items.some((n) => n.kind === 'budget'));
    const alerts = list.items.filter((n) => n.kind === 'budget');
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].title, /doldu/);
    // Sınır dolduğu için yeni üretim başlamaz.
    assert.equal((await spender.client.post('/api/generate', { prompt: 'bir daha', count: 1, entityIds: [] })).status, 422);

    // Yönetici sınırı yükseltirse yeni eşikler yeniden duyurulur (0,04 / 0,05 = %80).
    assert.equal((await owner.patch(`/api/team/members/${spender.id}`, { monthlyLimit: 0.05 })).status, 200);
    const next = await spender.client.post<Job>('/api/generate', { prompt: 'yeni sınır', count: 1, entityIds: [] });
    assert.equal(next.status, 201, JSON.stringify(next.data));
    await settled(spender.client, next.data.id);
    const after = await waitFor(() => notes(spender.client), (l) => l.items.filter((n) => n.kind === 'budget').length >= 2);
    assert.match(after.items.filter((n) => n.kind === 'budget')[0].title, /doldu|%80/);
  });

  test('okundu işaretleme sayacı düşürür; başkasının bildirimi görünmez', async () => {
    const before = await notes(owner);
    assert.ok(before.unread > 0);
    const first = before.items.find((n) => !n.readAt)!;
    const after = await owner.post<NotificationList>('/api/notifications/read', { ids: [first.id] });
    assert.equal(after.data.unread, before.unread - 1);
    const all = await owner.post<NotificationList>('/api/notifications/read', {});
    assert.equal(all.data.unread, 0);
    const cleared = await owner.post<NotificationList>('/api/notifications/clear', {});
    assert.equal(cleared.data.items.length, 0);

    const other = await member('meraklı@ornek.test', []);
    const theirs = await notes(other.client);
    assert.ok(theirs.items.every((n) => n.userId === other.id));
  });
});

describe('istem kütüphanesi', () => {
  test('üretebilen üye istem kaydeder; başlıksız istem ilk sözcüklerini alır', async () => {
    const writer = await member('istemci@ornek.test', ['studio.generate']);
    const created = await writer.client.post<SavedPrompt>('/api/prompts', { body: '  Ürün fotoğrafı, mermer zemin, sabah ışığı  ', mode: 'image' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.title, 'Ürün fotoğrafı, mermer zemin, sabah ışığı');
    assert.equal(created.data.mode, 'image');
    assert.equal(created.data.userId, writer.id);
    assert.equal((await writer.client.post('/api/prompts', { body: '   ' })).status, 400);

    // Başka bir üye görür ama değiştiremez; sahip değiştirebilir.
    const other = await member('istemsiz@ornek.test', ['studio.generate']);
    assert.ok((await other.client.get<SavedPrompt[]>('/api/prompts')).data.some((p) => p.id === created.data.id));
    assert.equal((await other.client.patch(`/api/prompts/${created.data.id}`, { title: 'Benim' })).status, 403);
    assert.equal((await other.client.del(`/api/prompts/${created.data.id}`)).status, 403);
    const renamed = await owner.patch<SavedPrompt>(`/api/prompts/${created.data.id}`, { title: 'Mermer ürün', mode: 'uydurma' });
    assert.equal(renamed.data.title, 'Mermer ürün');
    assert.equal(renamed.data.mode, 'auto');

    // Kullanım sayacı sık kullanılanı öne alır.
    const second = await writer.client.post<SavedPrompt>('/api/prompts', { title: 'Hikâye', body: '9:16 dikey hikâye görseli' });
    await other.client.post(`/api/prompts/${second.data.id}/use`);
    await other.client.post(`/api/prompts/${second.data.id}/use`);
    const list = (await writer.client.get<SavedPrompt[]>('/api/prompts')).data;
    assert.equal(list[0].id, second.data.id);
    assert.equal(list[0].useCount, 2);

    // Üretim yetkisi olmayan ekleyemez.
    const viewer = await member('istemgozu@ornek.test', []);
    assert.equal((await viewer.client.post('/api/prompts', { body: 'x' })).status, 403);
    assert.equal((await writer.client.del(`/api/prompts/${second.data.id}`)).status, 200);
  });
});

describe('boyut paketi', () => {
  test('tek görselden istenen ölçülerde türev kopyalar çıkar; yetkisiz üye yapamaz', async () => {
    const job = await owner.post<Job>('/api/generate', { prompt: 'deniz kıyısı', count: 1, entityIds: [] });
    const done = await settled(owner, job.data.id);
    assert.equal(done.status, 'succeeded');
    const sourceId = done.assetIds[0];

    const sizes = [
      { width: 1080, height: 1920, label: 'Hikâye' },
      { width: 1200, height: 628, label: 'LinkedIn' },
      { width: 1200, height: 628, label: 'Yinelenen' },
    ];
    for (const mode of ['crop', 'blur', 'fill'] as const) {
      const res = await owner.post<{ assets: Asset[] }>(`/api/assets/${sourceId}/resize`, { sizes, mode, background: '#112233' });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      assert.equal(res.data.assets.length, 2, 'aynı ölçü bir kez üretilmeli');
      const [story, wide] = res.data.assets;
      assert.deepEqual([story.width, story.height], [1080, 1920]);
      assert.deepEqual([wide.width, wide.height], [1200, 628]);
      assert.equal(story.parentId, sourceId);
      assert.equal(story.source, 'crop');
      assert.match(story.title ?? '', /Hikâye/);
    }

    assert.equal((await owner.post(`/api/assets/${sourceId}/resize`, { sizes: [] })).status, 400);
    const many = Array.from({ length: 17 }, (_, i) => ({ width: 100 + i, height: 100 }));
    assert.equal((await owner.post(`/api/assets/${sourceId}/resize`, { sizes: many })).status, 400);
    const viewer = await member('olcucu@ornek.test', []);
    assert.equal((await viewer.client.post(`/api/assets/${sourceId}/resize`, { sizes })).status, 403);
  });
});

describe('marka uyum denetimi', () => {
  test('yerel kurallar ve yapay zekâ görüşü birlikte döner; taslak metin denetlenir', async () => {
    const brand = await owner.post<{ id: string }>('/api/entities', {
      type: 'brand', name: 'Denetim Kahve', data: { emoji: 'none', hashtags: ['#denetimkahve'], donts: '“ucuz” deme.' },
    });
    assert.equal(brand.status, 201, JSON.stringify(brand.data));
    const post = await owner.post<Post>('/api/posts', { title: 'Denetim', caption: 'Güzel bir sabah.', brandId: brand.data.id, platform: 'instagram' });

    const clean = await owner.post<BrandCheck>(`/api/posts/${post.data.id}/brand-check`, { caption: 'Güzel bir sabah.', hashtags: ['#denetimkahve'] });
    assert.equal(clean.status, 200, JSON.stringify(clean.data));
    assert.equal(clean.data.score, 92);
    assert.equal(clean.data.suggestion, null);
    assert.equal(clean.data.model, 'Deneme metin');

    const bad = await owner.post<BrandCheck>(`/api/posts/${post.data.id}/brand-check`, { caption: 'Bugün her şey ucuz ☕️', hashtags: [] });
    assert.equal(bad.status, 200);
    assert.ok(bad.data.score <= 55);
    assert.equal(bad.data.issues[0].severity, 'high');
    assert.equal(bad.data.suggestion, 'Bugün her şey uygun fiyatlı ☕️');
    assert.ok(bad.data.checks.some((check) => check.id === 'emoji' && !check.ok));
    assert.ok(bad.data.checks.some((check) => check.id === 'banned:ucuz'));

    // Taslak gönderildiği için kayıtlı metin değişmedi.
    assert.equal((await owner.get<Post>(`/api/posts/${post.data.id}`)).data.caption, 'Güzel bir sabah.');
    const viewer = await member('denetci@ornek.test', []);
    assert.equal((await viewer.client.post(`/api/posts/${post.data.id}/brand-check`, {})).status, 403);
  });
});

describe('takvim dışa aktarımı', () => {
  test('.ics dosyası tarihli gönderileri kaçışlı ve katlanmış satırlarla içerir', async () => {
    const when = '2027-03-05T09:30:00.000Z';
    await owner.post<Post>('/api/posts', { title: 'Bahar; indirim, başlıyor', caption: 'Satır bir\nSatır iki — çok uzun '.repeat(6), scheduledAt: when, platform: 'linkedin' });
    await owner.post<Post>('/api/posts', { title: 'Tarihsiz', caption: 'görünmemeli' });
    const res = await owner.get<string>('/api/calendar/export.ics');
    assert.equal(res.status, 200);
    const ics = res.data;
    assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /DTSTART:20270305T093000Z/);
    assert.match(ics, /SUMMARY:\[LinkedIn\] Bahar\\; indirim\\, başlıyor/);
    assert.ok(!ics.includes('Tarihsiz'));
    assert.match(ics, /TRIGGER:-PT15M/);
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `uzun satır: ${line}`);
    // Katlanmış satırlar birleştirilince açıklama satır sonlarını \n olarak taşır.
    assert.match(ics.replace(/\r\n /g, ''), /DESCRIPTION:LinkedIn · Planlandı\\n\\nSatır bir\\nSatır iki/);
  });

  test('abonelik bağlantısı hesapsız açılır; yenilenince eskisi, kapatılınca hepsi çalışmaz', async () => {
    const viewer = await member('takvimci@ornek.test', []);
    assert.equal((await viewer.client.get('/api/calendar/export.ics')).status, 200);
    assert.equal((await viewer.client.post('/api/calendar/feed')).status, 403);

    const created = await owner.post<{ url: string }>('/api/calendar/feed');
    assert.equal(created.status, 200);
    const path = new URL(created.data.url).pathname;
    const anon = new Client(server.base);
    const first = await anon.get<string>(path);
    assert.equal(first.status, 200);
    assert.match(first.data, /BEGIN:VCALENDAR/);
    assert.equal((await anon.get(path.replace(/.{4}\.ics$/, 'xxxx.ics'))).status, 404);

    const rotated = await owner.post<{ url: string }>('/api/calendar/feed');
    assert.notEqual(rotated.data.url, created.data.url);
    assert.equal((await anon.get(path)).status, 404);
    assert.equal((await anon.get(new URL(rotated.data.url).pathname)).status, 200);

    assert.equal((await owner.del<{ url: null }>('/api/calendar/feed')).data.url, null);
    assert.equal((await anon.get(new URL(rotated.data.url).pathname)).status, 404);
  });
});

describe('takım yorumları', () => {
  test('izleyici de yorum yazar; anılan ve önceki yorumcular bildirim alır, yazar almaz', async () => {
    const watcher = await member('yorumcu@ornek.test', []);
    const writer = await member('yorumyazar@ornek.test', ['content.edit']);
    const moderator = await member('moderator@ornek.test', ['content.edit', 'content.delete']);
    const post = await owner.post<Post>('/api/posts', { title: 'Yorumlu gönderi', caption: 'x' });

    const first = await watcher.client.post<PostComment>(`/api/posts/${post.data.id}/comments`, { body: 'Görsel çok soğuk', mentions: [writer.id, 'uydurma', watcher.id] });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.deepEqual(first.data.mentions, [writer.id], 'bilinmeyen ve kendini anma ayıklanır');
    assert.equal((await watcher.client.post(`/api/posts/${post.data.id}/comments`, { body: '  ' })).status, 400);

    const mention = await waitFor(
      async () => (await writer.client.get<NotificationList>('/api/notifications')).data,
      (list) => list.items.some((n) => n.kind === 'comment'),
    );
    assert.match(mention.items.find((n) => n.kind === 'comment')!.title, /sizi andı/);

    await writer.client.post(`/api/posts/${post.data.id}/comments`, { body: 'Tamam, ısıtıyorum' });
    const follow = await waitFor(
      async () => (await watcher.client.get<NotificationList>('/api/notifications')).data,
      (list) => list.items.some((n) => n.kind === 'comment'),
    );
    assert.match(follow.items.find((n) => n.kind === 'comment')!.title, /yorum yazdı/);
    const writerComments = (await writer.client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'comment');
    assert.equal(writerComments.length, 1, 'kendi yorumu için bildirim almaz');

    // Düzenleme yalnızca yazara; silme yazara, sahibe ve içerik silebilene.
    assert.equal((await writer.client.patch(`/api/posts/comments/${first.data.id}`, { body: 'değiştirdim' })).status, 403);
    const edited = await watcher.client.patch<PostComment>(`/api/posts/comments/${first.data.id}`, { body: 'Görsel biraz soğuk' });
    assert.equal(edited.data.body, 'Görsel biraz soğuk');
    assert.equal((await writer.client.del(`/api/posts/comments/${first.data.id}`)).status, 403);
    assert.equal((await moderator.client.del(`/api/posts/comments/${first.data.id}`)).status, 200);

    const comments = (await owner.get<PostComment[]>(`/api/posts/${post.data.id}/comments`)).data;
    assert.equal(comments.length, 1);
    assert.equal((await owner.get<Post>(`/api/posts/${post.data.id}`)).data.commentCount, 1);
    assert.equal((await owner.post(`/api/posts/po_yok/comments`, { body: 'x' })).status, 404);
  });
});

describe('koleksiyonlar', () => {
  test('dosyalar koleksiyonlara eklenir, süzülür, çıkarılır; koleksiyonu silmek dosyalara dokunmaz', async () => {
    const job = await owner.post<Job>('/api/generate', { prompt: 'iki görsel', count: 2, entityIds: [] });
    const done = await settled(owner, job.data.id);
    const [a, b] = done.assetIds;

    const created = await owner.post<Collection>('/api/collections', { name: '  Bahar kampanyası ', assetIds: [a, 'as_yok'] });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.name, 'Bahar kampanyası');
    assert.equal(created.data.assetCount, 1);
    assert.equal((await owner.post('/api/collections', { name: ' ' })).status, 400);

    const added = await owner.post<{ added: number; collection: Collection }>(`/api/collections/${created.data.id}/assets`, { assetIds: [a, b] });
    assert.equal(added.data.added, 1, 'zaten ekli olan yeniden sayılmaz');
    assert.equal(added.data.collection.assetCount, 2);
    assert.equal(added.data.collection.previewUrls.length, 2);

    const filtered = await owner.get<{ items: Asset[] }>(`/api/assets?collection=${created.data.id}`);
    assert.deepEqual(filtered.data.items.map((item) => item.id).sort(), [a, b].sort());

    // Çöpe giden dosya sayılmaz; koleksiyondan çıkarılan süzgeçte görünmez.
    await owner.post('/api/assets/bulk', { ids: [b], action: 'delete' });
    assert.equal((await owner.get<Collection>(`/api/collections/${created.data.id}`)).data.assetCount, 1);
    await owner.post('/api/assets/bulk', { ids: [b], action: 'restore' });
    await owner.post(`/api/collections/${created.data.id}/assets/remove`, { assetIds: [b] });
    assert.deepEqual((await owner.get<{ items: Asset[] }>(`/api/assets?collection=${created.data.id}`)).data.items.map((i) => i.id), [a]);

    const viewer = await member('koleksiyoncu@ornek.test', []);
    assert.equal((await viewer.client.get<Collection[]>('/api/collections')).status, 200);
    assert.equal((await viewer.client.post('/api/collections', { name: 'x' })).status, 403);

    assert.equal((await owner.del(`/api/collections/${created.data.id}`)).status, 200);
    assert.equal((await owner.get(`/api/collections/${created.data.id}`)).status, 404);
    assert.equal((await owner.get<Asset>(`/api/assets/${a}`)).data.deletedAt, null);
  });
});

describe('gönderi çoğaltma ve uyarlama', () => {
  test('aynı platformda kopya, başka platformda uyarlanmış taslak açılır', async () => {
    const original = await owner.post<Post>('/api/posts', {
      title: 'Lansman', caption: 'Uzun bir Instagram metni', hashtags: '#a #b #c #d #e #f', platform: 'instagram',
      scheduledAt: '2027-01-10T10:00:00.000Z', notes: 'not',
    });
    const copy = await owner.post<Post>(`/api/posts/${original.data.id}/duplicate`, {});
    assert.equal(copy.status, 201, JSON.stringify(copy.data));
    assert.equal(copy.data.title, 'Lansman (kopya)');
    assert.equal(copy.data.status, 'draft');
    assert.equal(copy.data.scheduledAt, null);
    assert.equal(copy.data.caption, 'Uzun bir Instagram metni');
    assert.equal(copy.data.platform, 'instagram');

    const adapted = await owner.post<Post>(`/api/posts/${original.data.id}/duplicate`, { platform: 'x', adapt: true });
    assert.equal(adapted.status, 201, JSON.stringify(adapted.data));
    assert.equal(adapted.data.platform, 'x');
    assert.equal(adapted.data.title, 'Lansman · X');
    assert.match(adapted.data.caption, /Yeniden yazılmış deneme metni/);
    assert.ok(adapted.data.hashtags.length <= 3, `X için etiket sınırı: ${adapted.data.hashtags.join(' ')}`);

    const plain = await owner.post<Post>(`/api/posts/${original.data.id}/duplicate`, { platform: 'linkedin', format: 'portrait' });
    assert.equal(plain.data.format, 'portrait');
    assert.equal(plain.data.caption, 'Uzun bir Instagram metni');

    const editor = await member('kopyaci@ornek.test', ['content.edit']);
    assert.equal((await editor.client.post(`/api/posts/${original.data.id}/duplicate`, {})).status, 201);
    assert.equal((await editor.client.post(`/api/posts/${original.data.id}/duplicate`, { platform: 'x', adapt: true })).status, 403);
    const viewer = await member('kopyagoz@ornek.test', []);
    assert.equal((await viewer.client.post(`/api/posts/${original.data.id}/duplicate`, {})).status, 403);
  });
});

describe('tablo ile içe ve dışa aktarma', () => {
  interface ImportResult { rows: { row: number; platform: string; brandName: string | null; scheduledAt: string | null; status: string }[]; errors: { row: number; error: string }[]; created: number; ignored: string[] }

  test('önizleme hataları satır satır gösterir ve hiçbir şey eklemez', async () => {
    await owner.post('/api/entities', { type: 'brand', name: 'Tablo Kahve' });
    const bad = 'Tarih;Platform;Marka;Metin;Garip\n2027-02-01 09:30;instagram;Tablo Kahve;Bir;x\n32.13.2027;myspace;Yok Marka;İki;y\n';
    const before = (await owner.get<Post[]>('/api/posts')).data.length;
    const res = await owner.post<ImportResult>('/api/posts/import', { csv: bad, commit: true });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.created, 0);
    assert.deepEqual(res.data.errors.map((e) => e.row), [3]);
    assert.match(res.data.errors[0].error, /myspace/);
    assert.deepEqual(res.data.ignored, ['Garip']);
    assert.equal((await owner.get<Post[]>('/api/posts')).data.length, before);
  });

  test('geçerli tablo tek seferde eklenir; tarih, marka ve durum doğru okunur', async () => {
    const good = [
      'tarih,platform,marka,başlık,metin,etiketler,durum',
      '"15.02.2027 14:00",LinkedIn,@tablo-kahve,Şubat,"Satır, virgüllü metin",#a #b,',
      ',ig,,Fikir,"Tarihsiz fikir",,Fikir',
    ].join('\n');
    const dry = await owner.post<ImportResult>('/api/posts/import', { csv: good });
    assert.deepEqual(dry.data.errors, []);
    assert.equal(dry.data.created, 0);
    assert.equal(dry.data.rows[0].platform, 'linkedin');
    assert.equal(dry.data.rows[0].brandName, 'Tablo Kahve');
    assert.equal(dry.data.rows[0].status, 'scheduled');
    assert.equal(new Date(dry.data.rows[0].scheduledAt!).getHours(), 14);
    assert.equal(dry.data.rows[1].platform, 'instagram');
    assert.equal(dry.data.rows[1].status, 'idea');

    const done = await owner.post<ImportResult>('/api/posts/import', { csv: good, commit: true });
    assert.equal(done.data.created, 2);
    const posts = (await owner.get<Post[]>('/api/posts')).data;
    const feb = posts.find((post) => post.title === 'Şubat')!;
    assert.equal(feb.caption, 'Satır, virgüllü metin');
    assert.deepEqual(feb.hashtags, ['#a', '#b']);

    const viewer = await member('tablocu@ornek.test', []);
    assert.equal((await viewer.client.post('/api/posts/import', { csv: good })).status, 403);
    const exported = await viewer.client.get<string>('/api/posts/export.csv');
    assert.equal(exported.status, 200);
    const table = parseCsv(exported.data);
    assert.equal(table[0][1], 'başlık');
    const row = table.find((cells) => cells[1] === 'Şubat')!;
    assert.equal(row[2], 'LinkedIn');
    assert.equal(row[6], 'Tablo Kahve');
    assert.equal(row[7], 'Satır, virgüllü metin');

    // Türkçe Excel için noktalı virgüllü dosya: ayırıcı tanınır, Bellek'e geri aktarılabilir.
    const semicolon = await owner.request<string>('GET', '/api/posts/export.csv?ayirici=noktali');
    const text = String(semicolon.data).replace(/^\uFEFF/, '');
    assert.equal(detectDelimiter(text), ';');
    assert.ok(text.split('\r\n')[0].startsWith('kimlik;başlık;'), text.slice(0, 60));
    const again = parseCsv(text).find((cells) => cells[1] === 'Şubat')!;
    assert.equal(again[7], 'Satır, virgüllü metin');
    const dryRun = await owner.post<ImportResult>('/api/posts/import', { csv: text });
    assert.equal(dryRun.status, 200, JSON.stringify(dryRun.data));
    assert.ok(dryRun.data.rows.length > 0, JSON.stringify(dryRun.data.errors));
  });
});

describe('haftalık özet', () => {
  test('içerik hazırlayanlara planlı, onay bekleyen ve gecikmiş gönderileri özetler', async () => {
    // Takım bu hafta kuruldu: zamanlayıcı kendiliğinden özet göndermez (elle istenince gider).
    await new Promise((resolve) => setTimeout(resolve, 800));
    const automatic = (await owner.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'digest');
    assert.equal(automatic.length, 0, 'kurulum haftasında otomatik özet gitmez');
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const inWeek = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6, 12).toISOString();
    await owner.post<Post>('/api/posts', { title: 'Özet için planlı', caption: 'x', scheduledAt: inWeek });
    const waiting = await owner.post<Post>('/api/posts', { title: 'Onay bekleyen', caption: 'y' });
    await owner.post(`/api/posts/${waiting.data.id}/review`);

    const res = await owner.post<NotificationList & { sent: number }>('/api/notifications/digest', {});
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.sent >= 1);
    const digest = res.data.items.find((n) => n.kind === 'digest')!;
    assert.equal(digest.title, 'Haftanın özeti');
    assert.match(digest.body, /Bu hafta \d+ gönderi planlı/);
    assert.match(digest.body, /Özet için planlı/);
    assert.match(digest.body, /onayı bekliyor/);

    const viewer = await member('ozetsiz@ornek.test', []);
    assert.equal((await viewer.client.post('/api/notifications/digest', {})).status, 403);
  });
});

describe('inceleme bulguları', () => {
  function rawGet(path: string, host: string): Promise<number> {
    const url = new URL(server.base);
    return new Promise((resolve, reject) => {
      const req = http.request({ host: url.hostname, port: url.port, path, method: 'GET', headers: { Host: host } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
  }

  test('tünel alan adıyla onay ve takvim bağlantıları açılır, oturumlu uçlar açılmaz', async () => {
    const post = await owner.post<Post>('/api/posts', { title: 'Tünel', caption: 'x' });
    const review = await owner.post<Post>(`/api/posts/${post.data.id}/review`);
    const token = (review.data.review as PostReview).token;
    assert.equal(await rawGet(`/api/review/${token}`, 'bellek.ornek-tunel.dev'), 200);
    assert.equal(await rawGet('/api/bootstrap', 'bellek.ornek-tunel.dev'), 403);
    assert.equal(await rawGet('/api/calendar/export.ics', 'bellek.ornek-tunel.dev'), 403);
  });

  test('aynı onay kararı ikinci kez bildirim üretmez', async () => {
    const post = await owner.post<Post>('/api/posts', { title: 'Çift tık', caption: 'x' });
    const review = await owner.post<Post>(`/api/posts/${post.data.id}/review`);
    const token = (review.data.review as PostReview).token;
    const count = async () => (await owner.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'review' && n.link === `/icerik/${post.data.id}`).length;
    const anon = new Client(server.base);
    await anon.post(`/api/review/${token}`, { status: 'approved', reviewer: 'Ayşe' });
    await waitFor(count, (n) => n === 1);
    await anon.post(`/api/review/${token}`, { status: 'approved', reviewer: 'Ayşe' });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await count(), 1);
  });

  test('"güncellendi" webhook\'u "silindi"den sonra gelmez', async () => {
    await owner.post('/api/integrations', { type: 'webhook', name: 'Sıra', config: { url: hookUrl, events: ['post.updated', 'post.deleted'] } });
    const post = await owner.post<Post>('/api/posts', { title: 'Sıralı', caption: 'a' });
    await owner.patch(`/api/posts/${post.data.id}`, { caption: 'b' });
    await owner.del(`/api/posts/${post.data.id}`);
    const mine = await waitFor(
      async () => hooks.filter((h) => (h.payload.postId as string) === post.data.id && h.event.startsWith('post.')),
      (list) => list.some((h) => h.event === 'post.deleted'),
    );
    await new Promise((r) => setTimeout(r, 600));
    const order = hooks.filter((h) => (h.payload.postId as string) === post.data.id).map((h) => h.event);
    assert.ok(mine.length >= 1);
    // Birden fazla webhook aynı olaya abone olabilir; önemli olan, silindikten sonra güncelleme gelmemesi.
    const deletedAt = order.indexOf('post.deleted');
    assert.ok(order.includes('post.updated'));
    assert.ok(order.lastIndexOf('post.updated') < deletedAt, order.join(' → '));
  });

  test('yedekten dönmek iptal edilen takvim bağlantısını ve silinen webhook\'u geri getirmez', async () => {
    const first = await owner.post<{ url: string }>('/api/calendar/feed');
    const temp = await owner.post<Integration>('/api/integrations', { type: 'webhook', name: 'Geçici', config: { url: hookUrl, events: ['job.failed'] } });
    assert.equal((await owner.post('/api/backup/run')).status, 200);
    const backups = (await owner.get<{ backups: { name: string; reason: string }[] }>('/api/backup')).data.backups;
    const name = backups[0].name;
    const second = await owner.post<{ url: string }>('/api/calendar/feed');
    await owner.del(`/api/integrations/${temp.data.id}`);

    // Geri dönüş sürerken gelen istekler de yanıt alır; veritabanı arada kapalı görünmez.
    let finished = false;
    const failures: number[] = [];
    const traffic = Array.from({ length: 6 }, async () => {
      while (!finished) {
        const { status } = await owner.get('/api/posts');
        if (status >= 500) failures.push(status);
      }
    });
    const restored = await owner.post('/api/backup/restore', { name });
    finished = true;
    await Promise.all(traffic);
    assert.deepEqual(failures, []);
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    const anon = new Client(server.base);
    assert.equal((await anon.get(new URL(first.data.url).pathname)).status, 404);
    assert.equal((await anon.get(new URL(second.data.url).pathname)).status, 200);
    const list = (await owner.get<Integration[]>('/api/integrations')).data;
    assert.ok(!list.some((i) => i.id === temp.data.id));
  });

  test('CSV saati yerel saattir ve geri içe aktarınca aynı ana döner', async () => {
    const iso = new Date(2027, 4, 20, 10, 15).toISOString();
    assert.equal(localStamp(iso), '2027-05-20 10:15');
    const result = await owner.post<{ rows: { scheduledAt: string }[] }>('/api/posts/import', { csv: `tarih,metin\n${localStamp(iso)},x\n` });
    assert.equal(result.data.rows[0].scheduledAt, iso);
  });
});

describe('toplu gönderi işlemleri', () => {
  test('durum, marka, tarih kaydırma ve silme; yetkiye göre', async () => {
    const brand = await owner.post<{ id: string }>('/api/entities', { type: 'brand', name: 'Toplu Marka' });
    const when = '2027-06-10T09:00:00.000Z';
    const a = (await owner.post<Post>('/api/posts', { title: 'Toplu A', caption: 'a', scheduledAt: when })).data;
    const b = (await owner.post<Post>('/api/posts', { title: 'Toplu B', caption: 'b' })).data;
    const ids = [a.id, b.id];

    const status = await owner.post<{ count: number }>('/api/posts/bulk', { ids, action: 'status', status: 'published' });
    assert.equal(status.status, 200, JSON.stringify(status.data));
    assert.equal((await owner.get<Post>(`/api/posts/${b.id}`)).data.status, 'published');
    assert.equal((await owner.post('/api/posts/bulk', { ids, action: 'status', status: 'uydurma' })).status, 400);

    await owner.post('/api/posts/bulk', { ids, action: 'brand', brandId: brand.data.id });
    assert.equal((await owner.get<Post>(`/api/posts/${a.id}`)).data.brandId, brand.data.id);
    await owner.post('/api/posts/bulk', { ids, action: 'brand', brandId: null });
    assert.equal((await owner.get<Post>(`/api/posts/${a.id}`)).data.brandId, null);

    const shifted = await owner.post<{ count: number; skipped: number }>('/api/posts/bulk', { ids, action: 'shift', days: -3 });
    assert.equal(shifted.data.skipped, 1);
    assert.equal((await owner.get<Post>(`/api/posts/${a.id}`)).data.scheduledAt, '2027-06-07T09:00:00.000Z');
    assert.equal((await owner.post('/api/posts/bulk', { ids, action: 'shift', days: 900 })).status, 400);

    // Sınırı aşan seçim sessizce kesilmez, reddedilir.
    const tooMany = Array.from({ length: 1001 }, (_, i) => `po_${i}`);
    assert.equal((await owner.post('/api/posts/bulk', { ids: tooMany, action: 'delete' })).status, 400);

    // Biri bulunamazsa hiçbiri değişmez.
    assert.equal((await owner.post('/api/posts/bulk', { ids: [a.id, 'po_yok'], action: 'status', status: 'idea' })).status, 404);
    assert.equal((await owner.get<Post>(`/api/posts/${a.id}`)).data.status, 'published');

    const editor = await member('toplucu@ornek.test', ['content.edit']);
    assert.equal((await editor.client.post('/api/posts/bulk', { ids, action: 'status', status: 'draft' })).status, 200);
    assert.equal((await editor.client.post('/api/posts/bulk', { ids, action: 'delete' })).status, 403);

    assert.equal((await owner.post('/api/posts/bulk', { ids, action: 'delete' })).status, 200);
    assert.ok((await owner.get<Post>(`/api/posts/${a.id}`)).status === 404);
  });
});

describe('benzer ve yinelenen görseller', () => {
  test('aynı görselin küçültülmüş kopyası benzer ve yinelenen olarak bulunur', async () => {
    const job = await owner.post<Job>('/api/generate', { prompt: 'benzerlik deneyi', count: 1, aspect: '1:1', entityIds: [] });
    const source = (await settled(owner, job.data.id)).assetIds[0];
    const resized = await owner.post<{ assets: Asset[] }>(`/api/assets/${source}/resize`, { sizes: [{ width: 300, height: 300, label: 'Küçük' }], mode: 'crop' });
    const copyId = resized.data.assets[0].id;

    const similar = await owner.get<SimilarAsset[]>(`/api/assets/${source}/similar`);
    assert.equal(similar.status, 200, JSON.stringify(similar.data));
    assert.equal(similar.data[0].id, copyId);
    assert.ok(similar.data[0].distance <= 5, `uzaklık ${similar.data[0].distance}`);
    assert.ok(!similar.data.some((item) => item.id === source));

    // Bir gönderide kullanılan kopya, silinmek üzere önerilmez.
    await owner.post<Post>('/api/posts', { title: 'Kopyayı kullanan', caption: 'x', assetIds: [copyId] });
    const report = await owner.get<DuplicateReport>('/api/assets/duplicates');
    assert.equal(report.status, 200);
    assert.ok(report.data.inUse.includes(copyId), 'gönderideki kopya kullanımda sayılmalı');
    assert.ok(report.data.inUse.includes(source), 'kullanılan kopyanın kaynağı da korunur');
    const group = report.data.groups.find((items) => items.some((item) => item.id === copyId));
    assert.ok(group, 'kopyanın grubu bulunmalı');
    assert.ok(group!.some((item) => item.id === source));
    assert.equal(group![0].id < group![group!.length - 1].id || group![0].createdAt <= group![group!.length - 1].createdAt, true);

    // Çöpe taşınan dosya artık eşleşmez.
    await owner.post('/api/assets/bulk', { ids: [copyId], action: 'delete' });
    assert.ok(!(await owner.get<SimilarAsset[]>(`/api/assets/${source}/similar`)).data.some((item) => item.id === copyId));
    assert.equal((await owner.get('/api/assets/as_yok/similar')).status, 404);
  });
});

describe('gönderi şablonları', () => {
  test('gönderiden şablon kaydedilir; şablondan medyasız, tarihsiz taslak açılır', async () => {
    const brand = await owner.post<{ id: string }>('/api/entities', { type: 'brand', name: 'Şablon Marka' });
    const job = await owner.post<Job>('/api/generate', { prompt: 'şablon görseli', count: 1, entityIds: [] });
    const asset = (await settled(owner, job.data.id)).assetIds[0];
    const source = await owner.post<Post>('/api/posts', {
      title: 'Haftanın ürünü', caption: '[ürün] şimdi raflarda', hashtags: '#yeni #haftanınürünü', platform: 'linkedin', format: 'portrait',
      imagePrompt: 'Product on marble', brandId: brand.data.id, assetIds: [asset], scheduledAt: '2027-02-01T10:00:00.000Z',
      data: { slides: [{ headline: 'Kapak', body: '' }] },
    });

    const created = await owner.post<PostTemplate>('/api/post-templates', { postId: source.data.id, name: '  Haftanın ürünü  ' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.name, 'Haftanın ürünü');
    assert.equal(created.data.platform, 'linkedin');
    assert.equal(created.data.format, 'portrait');
    assert.deepEqual(created.data.hashtags, ['#yeni', '#haftanınürünü']);
    assert.equal(created.data.data.slides?.length, 1);
    assert.equal((await owner.post('/api/post-templates', { postId: source.data.id, name: ' ' })).status, 400);

    const used = await owner.post<Post>(`/api/post-templates/${created.data.id}/use`, {});
    assert.equal(used.status, 201, JSON.stringify(used.data));
    assert.equal(used.data.caption, '[ürün] şimdi raflarda');
    assert.equal(used.data.brandId, brand.data.id);
    assert.equal(used.data.assetIds.length, 0, 'medya taşınmaz');
    assert.equal(used.data.scheduledAt, null);
    assert.equal(used.data.status, 'draft');
    assert.equal(used.data.data.slides?.[0].headline, 'Kapak');

    const dated = await owner.post<Post>(`/api/post-templates/${created.data.id}/use`, { scheduledAt: '2027-03-01T09:00:00.000Z', brandId: '' });
    assert.equal(dated.data.status, 'scheduled');
    assert.equal(dated.data.brandId, null);
    assert.equal((await owner.get<PostTemplate[]>('/api/post-templates')).data.find((t) => t.id === created.data.id)?.useCount, 2);

    const editor = await member('sablonci@ornek.test', ['content.edit']);
    assert.equal((await editor.client.post(`/api/post-templates/${created.data.id}/use`, {})).status, 201);
    assert.equal((await editor.client.del(`/api/post-templates/${created.data.id}`)).status, 403);
    const viewer = await member('sablongoz@ornek.test', []);
    assert.equal((await viewer.client.get('/api/post-templates')).status, 200);
    assert.equal((await viewer.client.post(`/api/post-templates/${created.data.id}/use`, {})).status, 403);
    assert.equal((await owner.del(`/api/post-templates/${created.data.id}`)).status, 200);
  });
});

describe('veri güvenliği bildirimleri', () => {
  test('ayna klasöre yazılamazsa bir kez uyarır, düzelince haber verir', async () => {
    const safety = async () => (await owner.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'safety');
    const before = (await safety()).length;
    const inside = path.join(server.dataDir, 'ayna');
    assert.equal((await owner.patch('/api/settings', { backup: { mirrorDir: inside } })).status, 200);
    assert.equal((await owner.post('/api/backup/run')).status, 200);
    assert.equal((await owner.post('/api/backup/run')).status, 200);
    const failed = await safety();
    assert.equal(failed.length, before + 1, 'aynı sorun ikinci yedekte yeniden duyurulmaz');
    assert.equal(failed[0].title, 'Ayna klasöre yazılamadı');
    assert.match(failed[0].body, /veri klasörünün içinde/);

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bellek-ayna-'));
    try {
      await owner.patch('/api/settings', { backup: { mirrorDir: outside } });
      await owner.post('/api/backup/run');
      const fixed = await safety();
      assert.equal(fixed.length, before + 2);
      assert.equal(fixed[0].title, 'Ayna klasör yeniden eşitleniyor');
      assert.ok(fs.existsSync(path.join(outside, 'bellek.db')));
    } finally {
      await owner.patch('/api/settings', { backup: { mirrorDir: '' } });
      fs.rmSync(outside, { recursive: true, force: true });
    }
    const viewer = await member('guvenlik@ornek.test', []);
    assert.equal((await viewer.client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'safety').length, 0);
  });
});

describe('yeni cihazdan giriş', () => {
  test('ilk giriş kaydedilir; görülmemiş cihaz bir kez bildirilir', async () => {
    const { id } = await member('cihazli@ornek.test', []);
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
    const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const login = async (ua: string) => {
      const client = new Client(server.base, ua);
      assert.equal((await client.post('/api/auth/login', { email: 'cihazli@ornek.test', password: `${PASSWORD}-yeni` })).status, 200);
      return client;
    };
    const logins = async (client: Client) => (await client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'login');

    const first = await login(mac);
    const afterMac = await logins(first);
    assert.equal(afterMac.length, 1);
    assert.equal(afterMac[0].title, 'Yeni bir cihazdan giriş: Chrome · macOS');
    assert.equal(afterMac[0].userId, id);

    await login(mac);
    assert.equal((await logins(first)).length, 1, 'bilinen cihaz yeniden bildirilmez');
    await login(phone);
    const all = await logins(first);
    assert.equal(all.length, 2);
    assert.equal(all[0].title, 'Yeni bir cihazdan giriş: Safari · iOS');
    // Başkasına gitmez.
    assert.ok(!(await owner.get<NotificationList>('/api/notifications')).data.items.some((n) => n.kind === 'login' && n.userId === id));
  });
});

describe('gönderi sorumlusu', () => {
  test('atanan üye bildirim alır, kendine atayan almaz; süzgeç ve toplu atama çalışır', async () => {
    const writer = await member('sorumlu@ornek.test', ['content.edit']);
    const assigned = async () => (await writer.client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'assigned');
    const one = (await owner.post<Post>('/api/posts', { title: 'Atanacak', caption: 'x' })).data;

    const patched = await owner.patch<Post>(`/api/posts/${one.id}`, { assigneeId: writer.id });
    assert.equal(patched.status, 200, JSON.stringify(patched.data));
    assert.equal(patched.data.assigneeId, writer.id);
    const first = await waitFor(assigned, (list) => list.length === 1);
    assert.match(first[0].title, /size bir gönderi atadı: “Atanacak”/);

    // Aynı kişiye yeniden atamak ya da başka alanı değiştirmek yeniden bildirmez.
    await owner.patch(`/api/posts/${one.id}`, { assigneeId: writer.id, caption: 'y' });
    await owner.patch(`/api/posts/${one.id}`, { caption: 'z' });
    assert.equal((await owner.get<Post>(`/api/posts/${one.id}`)).data.assigneeId, writer.id);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await assigned()).length, 1);

    // Kendine atayan bildirim almaz.
    const own = (await writer.client.post<Post>('/api/posts', { title: 'Kendime', caption: 'x' })).data;
    await writer.client.patch(`/api/posts/${own.id}`, { assigneeId: writer.id });
    assert.equal((await assigned()).length, 1);

    const mine = (await writer.client.get<Post[]>('/api/posts?assignee=me')).data.map((post) => post.id).sort();
    assert.deepEqual(mine, [one.id, own.id].sort());

    // Toplu atama tek bildirimde toplanır.
    const a = (await owner.post<Post>('/api/posts', { title: 'Toplu 1', caption: 'x' })).data;
    const b = (await owner.post<Post>('/api/posts', { title: 'Toplu 2', caption: 'x' })).data;
    assert.equal((await owner.post('/api/posts/bulk', { ids: [a.id, b.id], action: 'assign', assigneeId: writer.id })).status, 200);
    const bulk = await waitFor(assigned, (list) => list.length === 2);
    assert.match(bulk[0].title, /size 2 gönderi atadı/);
    assert.equal(bulk[0].link, '/icerik?sorumlu=ben');

    // Kapalı hesap atanamaz; yetkisiz üye atayamaz.
    await owner.patch(`/api/team/members/${writer.id}`, { disabled: true });
    assert.equal((await owner.get<Post>(`/api/posts/${one.id}`)).data.assigneeId, null, 'kapatılan hesabın gönderileri sorumlusuz kalır');
    assert.equal((await owner.patch(`/api/posts/${a.id}`, { assigneeId: writer.id, caption: 'kaydedilmemeli' })).status, 400);
    assert.equal((await owner.get<Post>(`/api/posts/${a.id}`)).data.caption, 'x', 'geçersiz sorumluda diğer alanlar da kaydedilmez');
    await owner.patch(`/api/team/members/${writer.id}`, { disabled: false });
    const viewer = await member('sorumsuz@ornek.test', []);
    assert.equal((await viewer.client.patch(`/api/posts/${a.id}`, { assigneeId: viewer.id })).status, 403);
    assert.equal((await owner.patch<Post>(`/api/posts/${a.id}`, { assigneeId: null })).data.assigneeId, null);
  });
});

describe('sohbeti dışa aktarma', () => {
  test('Markdown mesajları, üretimleri ve gönderiyi içerir; ZIP görselleri taşır; yetkisiz üye göremez', async () => {
    const conversation = await owner.post<{ id: string }>('/api/conversations', { title: 'Dışa aktarılacak' });
    await owner.post(`/api/conversations/${conversation.data.id}/messages`, { content: 'Kahve için instagram gönderisi hazırla', mode: 'post' });
    await waitFor(
      async () => (await owner.get<ConversationDetail>(`/api/conversations/${conversation.data.id}`)).data,
      (d) => d.jobs.length > 0 && d.jobs.every((j) => j.status === 'succeeded') && d.messages.every((m) => m.status !== 'streaming'),
    );

    const md = await owner.get<string>(`/api/conversations/${conversation.data.id}/export.md`);
    assert.equal(md.status, 200);
    assert.match(md.data, /^# /);
    assert.match(md.data, /### Sahip · /);
    assert.match(md.data, /Kahve için instagram gönderisi hazırla/);
    assert.match(md.data, /### Bellek · /);
    assert.match(md.data, /\*\*Gönderi · Instagram/);
    assert.match(md.data, /!\[[^\]]*\]\(http:\/\/127\.0\.0\.1:\d+\/media\/as_/);

    const res = await fetch(`${server.base}/api/conversations/${conversation.data.id}/export.zip`, { headers: { Cookie: (owner as unknown as { cookie: string }).cookie } });
    assert.equal(res.status, 200);
    const zip = Buffer.from(await res.arrayBuffer());
    assert.equal(zip.subarray(0, 2).toString(), 'PK');
    const text = zip.toString('latin1');
    assert.ok(text.includes('medya/001-as_'), 'ZIP içinde görsel olmalı');
    assert.ok(/[a-z-]+\.md/.test(text));

    const outsider = await member('disaktaran@ornek.test', ['studio.generate']);
    assert.equal((await outsider.client.get(`/api/conversations/${conversation.data.id}/export.md`)).status, 404);
    assert.equal((await owner.get(`/api/conversations/${conversation.data.id}/export.pdf`)).status, 404);
  });
});

describe('kampanya onay bağlantısı', () => {
  test('tek bağlantı bütün gönderileri açar, gönderi belirteçleri dışarı çıkmaz, kapatınca erişim biter', async () => {
    const pack = await owner.post<{ campaign: Campaign; posts: Post[] }>('/api/campaigns', {
      brief: 'Bahar lansmanı', platforms: ['instagram', 'linkedin'], generateImages: false,
    });
    assert.equal(pack.status, 201, JSON.stringify(pack.data));
    const id = pack.data.campaign.id;
    assert.equal((await owner.get<CampaignReviewLink | null>(`/api/campaigns/${id}/review`)).data, null);

    const link = await owner.post<CampaignReviewLink>(`/api/campaigns/${id}/review`);
    assert.equal(link.status, 201, JSON.stringify(link.data));
    assert.equal((await owner.post<CampaignReviewLink>(`/api/campaigns/${id}/review`)).data.token, link.data.token, 'ikinci kez aynı bağlantı');

    const anon = new Client(server.base);
    const view = await anon.get<CampaignReviewView>(`/api/review/kampanya/${link.data.token}`);
    assert.equal(view.status, 200, JSON.stringify(view.data));
    assert.equal(view.data.items.length, pack.data.posts.length);
    assert.ok(view.data.items.every((item) => item.view.review.status === 'pending' && item.view.review.token === ''), 'gönderi belirteci müşteriye gitmez');

    const [first, second] = view.data.items;
    const decided = await anon.post<{ review: PostReview }>(`/api/review/kampanya/${link.data.token}/${first.postId}`, { status: 'approved', reviewer: 'Müşteri' });
    assert.equal(decided.status, 200, JSON.stringify(decided.data));
    assert.equal(decided.data.review.status, 'approved');
    const teamView = (await owner.get<Post>(`/api/posts/${first.postId}`)).data;
    assert.equal(teamView.review?.status, 'approved');
    assert.equal(teamView.review?.campaign, true);
    assert.equal((await anon.post(`/api/review/kampanya/${link.data.token}/po_baska`, { status: 'approved' })).status, 404);

    // Ekip bir gönderiyi onaydan çekerse, müşterinin sayfayı yenilemesi onu geri getirmez (okuma yazmaz).
    await owner.del(`/api/posts/${second.postId}/review`);
    const pulled = await anon.get<CampaignReviewView>(`/api/review/kampanya/${link.data.token}`);
    assert.ok(!pulled.data.items.some((item) => item.postId === second.postId));
    assert.equal((await owner.get<Post>(`/api/posts/${second.postId}`)).data.review, null);

    const viewer = await member('kampanyagoz@ornek.test', []);
    assert.equal((await viewer.client.get(`/api/campaigns/${id}/review`)).status, 200);
    assert.equal((await viewer.client.post(`/api/campaigns/${id}/review`)).status, 403);

    assert.equal((await owner.del(`/api/campaigns/${id}/review`)).status, 200);
    assert.equal((await anon.get(`/api/review/kampanya/${link.data.token}`)).status, 404);
    assert.equal((await anon.post(`/api/review/kampanya/${link.data.token}/${first.postId}`, { status: 'changes', comment: 'x' })).status, 404);
    // Verilmiş karar ekipte kalır.
    assert.equal((await owner.get<Post>(`/api/posts/${first.postId}`)).data.review?.status, 'approved');
    assert.equal((await anon.get('/api/review/kampanya/kisa')).status, 404);
  });
});

describe('gönderi metni sürüm geçmişi', () => {
  test('art arda yazılanlar birleşir, yapay zekâ ayrı sürüm açar, eski sürüme dönülür, sınır 20', async () => {
    const post = (await owner.post<Post>('/api/posts', { title: 'Sürümlü', caption: 'İlk metin', hashtags: ['#bir'] })).data;
    const revisions = async () => (await owner.get<PostRevision[]>(`/api/posts/${post.id}/revisions`)).data;

    // Hiç değişmemiş gönderinin tek sürümü şimdiki hâlidir.
    const untouched = await revisions();
    assert.equal(untouched.length, 1);
    assert.equal(untouched[0].current, true);

    await owner.patch(`/api/posts/${post.id}`, { caption: 'İlk metin, biraz' });
    await owner.patch(`/api/posts/${post.id}`, { caption: 'İlk metin, biraz daha uzun' });
    await owner.patch(`/api/posts/${post.id}`, { status: 'idea' });
    let list = await revisions();
    assert.deepEqual(list.map((r) => [r.source, r.caption]), [['edit', 'İlk metin, biraz daha uzun'], ['original', 'İlk metin']], 'art arda yazılanlar tek sürüm; metin dışı değişiklik sürüm açmaz');
    assert.equal(list[0].current, true);

    await owner.patch(`/api/posts/${post.id}`, { caption: 'Yapay zekânın metni', textSource: 'ai' });
    await owner.patch(`/api/posts/${post.id}`, { caption: 'Yapay zekânın metni, elle düzeltildi' });
    list = await revisions();
    assert.deepEqual(list.map((r) => r.source), ['edit', 'ai', 'edit', 'original'], 'yapay zekâ ayrı sürüm; ardından gelen elle düzeltme de ayrı');

    // Başka bir üyenin düzenlemesi kendi sürümünü açar.
    const editor = await member('surumcu@ornek.test', ['content.edit']);
    await editor.client.patch(`/api/posts/${post.id}`, { title: 'Sürümlü — üye' });
    list = await revisions();
    assert.equal(list[0].userId, editor.id);
    assert.equal(list.length, 5);

    // Eski sürüme dönüş: metin, başlık ve etiketler birlikte gelir; dönüş de bir sürümdür.
    const original = list.find((r) => r.source === 'original')!;
    const viewer = await member('surumizleyici@ornek.test', []);
    assert.equal((await viewer.client.get<PostRevision[]>(`/api/posts/${post.id}/revisions`)).data.length, 5, 'izleyici geçmişi görebilir');
    assert.equal((await viewer.client.post(`/api/posts/${post.id}/revisions/${original.id}/restore`)).status, 403, 'izleyici geri dönemez');
    await owner.patch(`/api/posts/${post.id}`, { notes: 'İç not, sonradan' });
    const restored = await owner.post<Post>(`/api/posts/${post.id}/revisions/${original.id}/restore`);
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.equal(restored.data.caption, 'İlk metin');
    assert.equal(restored.data.notes, '', 'notlar da o sürümdeki hâline döner');
    assert.equal(restored.data.title, 'Sürümlü');
    assert.deepEqual(restored.data.hashtags, ['#bir']);
    list = await revisions();
    assert.equal(list[0].source, 'restore');
    assert.deepEqual(list.filter((r) => r.current).map((r) => r.source).sort(), ['original', 'restore']);
    assert.ok(list.some((r) => r.notes === 'İç not, sonradan'), 'dönülmeden önceki notlar geçmişte kalır');
    assert.equal((await owner.post(`/api/posts/${post.id}/revisions/rv_yok/restore`)).status, 404);

    // En fazla 20 sürüm tutulur; en eskiler düşer.
    for (let i = 0; i < 25; i++) await owner.patch(`/api/posts/${post.id}`, { caption: `Deneme ${i}`, textSource: 'ai' });
    list = await revisions();
    assert.equal(list.length, 20);
    assert.equal(list[0].caption, 'Deneme 24');
    assert.ok(!list.some((r) => r.source === 'original'));
  });

  test('kalıcı silinen gönderinin sürümleri ve yorumları da silinir', async () => {
    const post = (await owner.post<Post>('/api/posts', { title: 'Silinecek', caption: 'a' })).data;
    await owner.patch(`/api/posts/${post.id}`, { caption: 'b' });
    await owner.post(`/api/posts/${post.id}/comments`, { body: 'not' });
    await owner.del(`/api/posts/${post.id}`);
    assert.equal((await owner.post('/api/trash/purge', { kind: 'post', id: post.id })).status, 200);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(server.dataDir, 'bellek.db'), { readOnly: true });
    try {
      const count = (table: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE post_id = ?`).get(post.id) as { n: number }).n);
      assert.equal(count('post_revisions'), 0);
      assert.equal(count('post_comments'), 0);
    } finally {
      db.close();
    }
  });
});

describe('hafıza kaydını dışa ve içe aktarma', () => {
  async function png(color: string): Promise<Blob> {
    const { default: sharp } = await import('sharp');
    const data = await sharp({ create: { width: 64, height: 48, channels: 3, background: color } }).png().toBuffer();
    return new Blob([new Uint8Array(data)], { type: 'image/png' });
  }

  async function zipOf(entries: Record<string, string | Buffer>): Promise<Blob> {
    const { ZipArchive } = await import('archiver');
    const archive = new ZipArchive({ zlib: { level: 1 } });
    const chunks: Buffer[] = [];
    archive.on('data', (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise((resolve) => archive.on('end', resolve));
    for (const [name, body] of Object.entries(entries)) archive.append(body, { name });
    await archive.finalize();
    await done;
    return new Blob([new Uint8Array(Buffer.concat(chunks))], { type: 'application/zip' });
  }

  async function entryNames(zip: Buffer): Promise<{ names: string[]; manifest: Record<string, unknown> }> {
    const { default: yauzl } = await import('yauzl');
    return new Promise((resolve, reject) => {
      yauzl.fromBuffer(zip, { lazyEntries: true }, (error, file) => {
        if (error || !file) return reject(error);
        const names: string[] = [];
        let manifest: Record<string, unknown> = {};
        file.on('entry', (entry: import('yauzl').Entry) => {
          names.push(entry.fileName);
          if (entry.fileName !== 'bellek-kayit.json') return file.readEntry();
          file.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) return reject(streamError);
            const parts: Buffer[] = [];
            stream.on('data', (chunk: Buffer) => parts.push(chunk));
            stream.on('end', () => {
              manifest = JSON.parse(Buffer.concat(parts).toString('utf8')) as Record<string, unknown>;
              file.readEntry();
            });
          });
        });
        file.on('end', () => resolve({ names, manifest }));
        file.readEntry();
      });
    });
  }

  test('kayıt görselleri, rolleri, kapağı ve notlarıyla başka bir Bellek\'e taşınır', async () => {
    const brand = (await owner.post<EntityDetail>('/api/entities', {
      type: 'brand', name: 'Taşınan Kahve', description: 'Mahalle kahvecisi',
      data: { tagline: 'Her sabah taze', colors: [{ name: 'Kahve', hex: '#6b3e26', role: 'primary' }], hashtags: ['#tasinankahve'], emoji: 'light', donts: '"ucuz" demeyiz' },
    })).data;
    const form = new FormData();
    form.append('files', await png('#6b3e26'), 'logo.png');
    form.append('files', await png('#f2e8dc'), 'dukkan.png');
    const uploaded = await owner.upload<{ assets: Asset[] }>('/api/assets', form);
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
    const [logo, shop] = uploaded.data.assets;
    await owner.post(`/api/entities/${brand.id}/assets`, { assetIds: [logo.id], role: 'logo' });
    await owner.post(`/api/entities/${brand.id}/assets`, { assetIds: [shop.id], role: 'reference' });
    await owner.patch(`/api/entities/${brand.id}/assets/${shop.id}`, { note: 'Vitrin, sabah ışığı' });
    await owner.patch(`/api/entities/${brand.id}`, { avatarAssetId: shop.id });
    await owner.post('/api/memories', { content: 'Sıcak tonları sever', category: 'style', entityId: brand.id, pinned: true });
    const off = await owner.post<{ id: string }>('/api/memories', { content: 'Eski not', category: 'fact', entityId: brand.id });
    await owner.patch(`/api/memories/${off.data.id}`, { enabled: false });

    // İzleyici de dışa aktarabilir; dosya kaydın adını taşır.
    const viewer = await member('kayitizleyici@ornek.test', []);
    const exported = await viewer.client.download(`/api/entities/${brand.id}/export`);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-disposition') ?? '', /tasinan-kahve\.bellek\.zip/);
    const { names, manifest } = await entryNames(exported.body);
    assert.ok(names.includes('bellek-kayit.json') && names.includes('OKUBENI.txt'), names.join(','));
    assert.equal(names.filter((name) => name.startsWith('dosyalar/')).length, 2);
    assert.equal(manifest.kind, 'hafiza-kaydi');

    // İzleyici içe aktaramaz; hafızayı düzenleyebilen ama dosya yükleyemeyen üye de.
    const viewerForm = () => {
      const body = new FormData();
      body.append('file', new Blob([new Uint8Array(exported.body)], { type: 'application/zip' }), 'kayit.zip');
      return body;
    };
    assert.equal((await viewer.client.upload('/api/entities/import', viewerForm())).status, 403);
    const memoryOnly = await member('yalnizhafiza@ornek.test', ['memory.edit']);
    assert.equal((await memoryOnly.client.upload('/api/entities/import', viewerForm())).status, 403);

    // Başka bir Bellek: ayrı veri klasörü, ayrı takım.
    const other = await startServer();
    try {
      const otherOwner = new Client(other.base);
      assert.equal((await otherOwner.post('/api/auth/setup', { name: 'Diğer', email: 'diger@ornek.test', password: PASSWORD })).status, 201);
      const importForm = () => {
        const body = new FormData();
        body.append('file', new Blob([new Uint8Array(exported.body)], { type: 'application/zip' }), 'tasinan-kahve.bellek.zip');
        return body;
      };
      const result = await otherOwner.upload<EntityKitImport>('/api/entities/import', importForm());
      assert.equal(result.status, 201, JSON.stringify(result.data));
      assert.deepEqual([result.data.files, result.data.skipped, result.data.memories, result.data.renamed], [2, 0, 2, false]);
      const moved = (await otherOwner.get<EntityDetail>(`/api/entities/${result.data.entity.id}`)).data;
      assert.equal(moved.name, 'Taşınan Kahve');
      assert.equal(moved.handle, brand.handle);
      assert.equal(moved.data.tagline, 'Her sabah taze');
      assert.deepEqual(moved.data.colors, [{ name: 'Kahve', hex: '#6b3e26', role: 'primary' }]);
      assert.equal(moved.data.donts, '"ucuz" demeyiz');
      assert.deepEqual(moved.assets.map((asset) => [asset.role, asset.note, asset.filename]), [['logo', null, 'logo.png'], ['reference', 'Vitrin, sabah ışığı', 'dukkan.png']]);
      assert.equal(moved.avatarAssetId, moved.assets[1].id, 'kapak görseli korunur');
      assert.deepEqual(moved.memories.map((memory) => [memory.content, memory.pinned, memory.enabled]).sort(), [['Eski not', false, false], ['Sıcak tonları sever', true, true]]);
      const media = await otherOwner.download(moved.assets[0].url);
      assert.equal(media.status, 200);

      // İkinci kez içe aktarınca yeni bir kayıt açılır, dosyalar kopyalanmaz.
      const again = await otherOwner.upload<EntityKitImport>('/api/entities/import', importForm());
      assert.equal(again.status, 201);
      assert.equal(again.data.entity.name, 'Taşınan Kahve (2)');
      assert.equal(again.data.renamed, true);
      assert.notEqual(again.data.entity.handle, moved.handle);
      const library = (await otherOwner.get<{ items: Asset[] }>('/api/assets')).data.items;
      assert.equal(library.length, 2, 'aynı dosyalar yeniden eklenmez');
    } finally {
      await other.stop();
    }
  });

  test('bozuk, yabancı ya da tam yedek ZIP reddedilir; tehlikeli adlar yok sayılır', async () => {
    const send = async (blob: Blob) => {
      const form = new FormData();
      form.append('file', blob, 'x.zip');
      return owner.upload<{ error?: string } & Partial<EntityKitImport>>('/api/entities/import', form);
    };
    assert.equal((await send(new Blob(['zip değil']))).status, 400);
    const backup = await send(await zipOf({ 'bellek.db': 'x' }));
    assert.equal(backup.status, 400);
    assert.match(backup.data.error ?? '', /tüm yedeği/);
    const newer = await send(await zipOf({ 'bellek-kayit.json': JSON.stringify({ app: 'Bellek', kind: 'hafiza-kaydi', format: 99, entity: { name: 'X' } }) }));
    assert.match(newer.data.error ?? '', /daha yeni/);

    const evil = await send(await zipOf({
      'bellek-kayit.json': JSON.stringify({
        app: 'Bellek', kind: 'hafiza-kaydi', format: 1,
        entity: { type: 'brand', name: 'Süzülen', handle: '../../kotu', data: { colors: [{ hex: 'javascript:alert(1)' }, { hex: '#fff', role: 'uydurma' }], fazladan: 'x', hashtags: ['#a', 5] } },
        assets: [{ file: '../../dışarı.png', role: 'logo' }, { file: 'dosyalar/1.png', role: 'kral' }],
        memories: [{ content: 'Not', category: 'uydurma' }, { content: '' }, 'metin'],
      }),
      '../../dışarı.png': await png('#000000').then(async (blob) => Buffer.from(await blob.arrayBuffer())),
      'dosyalar/1.png': await png('#123456').then(async (blob) => Buffer.from(await blob.arrayBuffer())),
    }));
    assert.equal(evil.status, 201, JSON.stringify(evil.data));
    assert.deepEqual([evil.data.files, evil.data.skipped, evil.data.memories], [1, 1, 1]);
    const detail = (await owner.get<EntityDetail>(`/api/entities/${evil.data.entity!.id}`)).data;
    assert.notEqual(detail.handle, '../../kotu');
    assert.deepEqual(detail.data, { colors: [{ name: '', hex: '#fff', role: 'accent' }], hashtags: ['#a'] });
    assert.equal(detail.assets[0].role, 'reference');
    assert.equal(detail.memories[0].category, 'fact');
    assert.ok(!fs.existsSync(path.join(server.dataDir, '..', 'dışarı.png')));

    // Yalnızca boşluklardan oluşan not içe aktarmayı yarıda bırakmaz; atlanır.
    const spaces = await send(await zipOf({
      'bellek-kayit.json': JSON.stringify({ app: 'Bellek', kind: 'hafiza-kaydi', format: 1, entity: { type: 'brand', name: 'Boşluklu' }, memories: [{ content: `${' '.repeat(4000)}x` }, { content: 'Geçerli not' }] }),
    }));
    assert.equal(spaces.status, 201, JSON.stringify(spaces.data));
    assert.equal(spaces.data.memories, 1);
  });

  test('ZIP bombası ve tanımda olmayan dosyalar açılmaz, geçici klasörde iz kalmaz', async () => {
    const tmp = path.join(server.dataDir, 'tmp');
    const before = new Set(fs.readdirSync(tmp));
    const send = async (blob: Blob) => {
      const form = new FormData();
      form.append('file', blob, 'x.zip');
      return owner.upload<{ error?: string } & Partial<EntityKitImport>>('/api/entities/import', form);
    };
    const zeros = Buffer.alloc(40 * 1024 * 1024);
    const bomb = await send(await zipOf({
      'bellek-kayit.json': JSON.stringify({ app: 'Bellek', kind: 'hafiza-kaydi', format: 1, entity: { name: 'Bomba' }, assets: [{ file: 'dosyalar/1.jpg' }] }),
      'dosyalar/1.jpg': zeros,
    }));
    assert.equal(bomb.status, 400);
    assert.match(bomb.data.error ?? '', /sıkıştırılmış/);
    assert.ok(!(await owner.get<EntityDetail[]>('/api/entities')).data.some((entity) => entity.name === 'Bomba'), 'yarım kayıt kalmaz');

    const unlisted = await send(await zipOf({
      'bellek-kayit.json': JSON.stringify({ app: 'Bellek', kind: 'hafiza-kaydi', format: 1, entity: { name: 'Tanımsız' }, assets: [] }),
      'dosyalar/1.jpg': zeros,
    }));
    assert.equal(unlisted.status, 201, 'tanımda olmayan dosyaya hiç bakılmaz');
    const leftovers = fs.readdirSync(tmp).filter((name) => !before.has(name));
    assert.deepEqual(leftovers, []);
  });
});

describe('eşzamanlı düzenleme', () => {
  test('gönderi güncellemesi olayı düzenleyeni ve sekmesini taşır; açık editörler çakışmayı buradan anlar', async () => {
    const editor = await member('eszamanli@ornek.test', ['content.edit']);
    const post = (await owner.post<Post>('/api/posts', { title: 'Ortak', caption: 'İlk' })).data;
    const stream = await owner.events();
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal((await editor.client.send('PATCH', `/api/posts/${post.id}`, { caption: 'Üyenin metni' }, { 'X-Bellek-Sekme': 'sekme-uye-1' })).status, 200);
      assert.equal((await owner.send('PATCH', `/api/posts/${post.id}`, { title: 'Sahibin başlığı' }, { 'X-Bellek-Sekme': '<script>' })).status, 200);
      const updates = await waitFor(
        async () => stream.events.filter((event) => event.type === 'post.updated' && (event.post as Post).id === post.id),
        (list) => list.length >= 2,
      );
      assert.equal(updates[0].by, editor.id);
      assert.equal(updates[0].tab, 'sekme-uye-1');
      assert.equal((updates[0].post as Post).caption, 'Üyenin metni');
      assert.equal(updates[1].by, ownerId);
      assert.equal(updates[1].tab, null, 'geçersiz sekme kimliği yok sayılır');

      // Aynı kişinin iki sekmesinden yazılanlar sürüm geçmişinde birleşmez: çakışmada seçilmeyen metin kaybolmaz.
      await owner.send('PATCH', `/api/posts/${post.id}`, { caption: 'Birinci sekme' }, { 'X-Bellek-Sekme': 'sekme-a' });
      await owner.send('PATCH', `/api/posts/${post.id}`, { caption: 'İkinci sekme' }, { 'X-Bellek-Sekme': 'sekme-b' });
      await owner.send('PATCH', `/api/posts/${post.id}`, { caption: 'İkinci sekme, devam' }, { 'X-Bellek-Sekme': 'sekme-b' });
      const captions = (await owner.get<PostRevision[]>(`/api/posts/${post.id}/revisions`)).data.map((revision) => revision.caption);
      assert.deepEqual(captions.slice(0, 2), ['İkinci sekme, devam', 'Birinci sekme']);
    } finally {
      stream.stop();
    }
  });
});

describe('görsellerin alt metni', () => {
  test('yazılır, önerilir, onay sayfasına ve CSV dosyasına taşınır; yalnızca gönderideki görsele', async () => {
    const { default: sharp } = await import('sharp');
    const form = new FormData();
    for (const color of ['#aa3311', '#11aa33']) {
      const data = await sharp({ create: { width: 40, height: 40, channels: 3, background: color } }).png().toBuffer();
      form.append('files', new Blob([new Uint8Array(data)], { type: 'image/png' }), `${color.slice(1)}.png`);
    }
    const [first, second] = (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets;
    const post = (await owner.post<Post>('/api/posts', { title: 'Alt metinli', caption: 'Sabah kahvesi', assetIds: [first.id] })).data;

    const saved = await owner.patch<Post>(`/api/posts/${post.id}/alt-text`, { assetId: first.id, altText: '  Kırmızı   bir kare.  ' });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.assets[0].altText, 'Kırmızı bir kare.', 'boşluklar sadeleşir');
    assert.equal((await owner.patch(`/api/posts/${post.id}/alt-text`, { assetId: second.id, altText: 'x' })).status, 404, 'gönderide olmayan görsel');
    const viewer = await member('altizleyici@ornek.test', []);
    assert.equal((await viewer.client.patch(`/api/posts/${post.id}/alt-text`, { assetId: first.id, altText: 'x' })).status, 403);

    const suggested = await owner.post<{ altText: string }>(`/api/posts/${post.id}/alt-text/suggest`, { assetId: first.id });
    assert.equal(suggested.status, 200, JSON.stringify(suggested.data));
    assert.match(suggested.data.altText, /kahve/);
    assert.equal((await owner.get<Post>(`/api/posts/${post.id}`)).data.assets[0].altText, 'Kırmızı bir kare.', 'öneri kendiliğinden kaydedilmez');

    const review = await owner.post<Post>(`/api/posts/${post.id}/review`);
    const view = await new Client(server.base).get<{ post: { media: { alt: string }[] } }>(`/api/review/${review.data.review!.token}`);
    assert.equal(view.data.post.media[0].alt, 'Kırmızı bir kare.');

    const csv = await owner.request<string>('GET', '/api/posts/export.csv');
    const table = parseCsv(String(csv.data).replace(/^\uFEFF/, ''));
    const column = table[0].indexOf('alt metinler');
    assert.ok(column > 0, table[0].join(','));
    assert.equal(table.find((row) => row[0] === post.id)?.[column], '1: Kırmızı bir kare.');
  });
});

describe('etiket setleri', () => {
  test('kaydedilir, düzene sokulur, yetkiyle silinir; marka silinince genele döner ve marka kitiyle taşınır', async () => {
    const brand = (await owner.post<EntityDetail>('/api/entities', { type: 'brand', name: 'Setli Marka' })).data;
    const created = await owner.post<HashtagSet>('/api/hashtag-sets', { name: ' Sabah ', tags: 'kahve, #sabah ##kahve  #ÇayVar!', brandId: brand.id });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.deepEqual([created.data.name, created.data.tags, created.data.brandId], ['Sabah', ['#kahve', '#sabah', '#ÇayVar'], brand.id]);
    assert.equal((await owner.post('/api/hashtag-sets', { name: 'Boş', tags: '  ' })).status, 400);
    assert.equal((await owner.post('/api/hashtag-sets', { tags: '#a', brandId: 'en_yok' })).status, 400);
    const unnamed = await owner.post<HashtagSet>('/api/hashtag-sets', { tags: '#bir #iki #üç #dört' });
    assert.equal(unnamed.data.name, '#bir #iki #üç', 'ad verilmezse ilk etiketler');

    const writer = await member('setci@ornek.test', ['content.edit']);
    const other = await member('setci2@ornek.test', ['content.edit']);
    const viewer = await member('setizleyici@ornek.test', []);
    const theirs = (await writer.client.post<HashtagSet>('/api/hashtag-sets', { name: 'Üyenin', tags: '#uye' })).data;
    assert.equal((await viewer.client.post('/api/hashtag-sets', { tags: '#x' })).status, 403);
    assert.ok((await viewer.client.get<HashtagSet[]>('/api/hashtag-sets')).data.some((set) => set.id === theirs.id), 'izleyici görebilir');
    assert.equal((await other.client.del(`/api/hashtag-sets/${theirs.id}`)).status, 403, 'başkasının setini silemez');
    assert.equal((await writer.client.post<HashtagSet>(`/api/hashtag-sets/${theirs.id}/use`)).data.useCount, 1);
    assert.equal((await owner.del(`/api/hashtag-sets/${theirs.id}`)).status, 200, 'takım sahibi silebilir');

    // Marka kitiyle taşınır.
    const exported = await owner.download(`/api/entities/${brand.id}/export`);
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(exported.body)], { type: 'application/zip' }), 'setli.zip');
    const imported = await owner.upload<EntityKitImport>('/api/entities/import', form);
    assert.equal(imported.status, 201, JSON.stringify(imported.data));
    const copies = (await owner.get<HashtagSet[]>('/api/hashtag-sets')).data.filter((set) => set.brandId === imported.data.entity.id);
    assert.deepEqual(copies.map((set) => [set.name, set.tags]), [['Sabah', ['#kahve', '#sabah', '#ÇayVar']]]);

    // Marka kalıcı silinince set genele döner.
    await owner.del(`/api/entities/${brand.id}`);
    assert.equal((await owner.post('/api/trash/purge', { kind: 'entity', id: brand.id })).status, 200);
    const after = (await owner.get<HashtagSet[]>('/api/hashtag-sets')).data.find((set) => set.id === created.data.id);
    assert.equal(after?.brandId, null);
  });
});

describe('kullanılmayan dosyalar', () => {
  test('yalnızca hiçbir yerde kullanılmayan, favori olmayan dosyalar listelenir; sohbettekiler isteğe bağlı', async () => {
    const { default: sharp } = await import('sharp');
    const form = new FormData();
    const colors = ['#101010', '#202020', '#303030', '#404040', '#505050', '#606060', '#707070', '#808080'];
    for (const color of colors) {
      const data = await sharp({ create: { width: 30 + colors.indexOf(color), height: 30, channels: 3, background: color } }).png().toBuffer();
      form.append('files', new Blob([new Uint8Array(data)], { type: 'image/png' }), `kullanim-${color.slice(1)}.png`);
    }
    const uploaded = (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets;
    const [inPost, inTrashedPost, inEntity, inCollection, favorite, inChat, inDesign, loose] = uploaded.map((asset) => asset.id);

    await owner.post('/api/posts', { title: 'Kullanan', caption: 'x', assetIds: [inPost] });
    const trashed = (await owner.post<Post>('/api/posts', { title: 'Çöpteki', caption: 'x', assetIds: [inTrashedPost] })).data;
    await owner.del(`/api/posts/${trashed.id}`);
    const entity = (await owner.post<EntityDetail>('/api/entities', { type: 'product', name: 'Kullanım ürünü' })).data;
    await owner.post(`/api/entities/${entity.id}/assets`, { assetIds: [inEntity] });
    const collection = (await owner.post<Collection>('/api/collections', { name: 'Kullanım' })).data;
    await owner.post(`/api/collections/${collection.id}/assets`, { assetIds: [inCollection] });
    await owner.patch(`/api/assets/${favorite}`, { favorite: true });
    await owner.post('/api/designs', { name: 'Kullanım tasarımı', width: 100, height: 100, doc: { layers: [{ type: 'image', assetId: inDesign }] } });
    const conversation = (await owner.post<{ id: string }>('/api/conversations', {})).data;
    await owner.post(`/api/conversations/${conversation.id}/messages`, { content: 'Bu görsele bak', attachments: [inChat] });

    const report = (await owner.get<UnusedReport>('/api/assets/unused?gun=0')).data;
    const ids = new Set(report.items.map((asset) => asset.id));
    assert.ok(ids.has(loose), 'boştaki dosya listelenir');
    for (const id of [inPost, inTrashedPost, inEntity, inCollection, favorite, inDesign, inChat]) assert.ok(!ids.has(id), `${id} kullanılıyor sayılmalı`);
    assert.ok(report.chatOnly >= 1);
    const withChat = (await owner.get<UnusedReport>('/api/assets/unused?gun=0&sohbet=1')).data;
    assert.equal(withChat.items.find((asset) => asset.id === inChat)?.inChat, true);
    assert.equal((await owner.get<UnusedReport>('/api/assets/unused?gun=30')).data.items.some((asset) => asset.id === loose), false, 'yeni dosyalar listelenmez');

    const viewer = await member('kullanimizleyici@ornek.test', ['library.edit']);
    assert.equal((await viewer.client.get('/api/assets/unused')).status, 403, 'silme yetkisi olmayan göremez');
  });
});

describe('beşinci inceleme düzeltmeleri', () => {
  async function uploadPngs(prefix: string, count: number): Promise<Asset[]> {
    const { default: sharp } = await import('sharp');
    const form = new FormData();
    for (let i = 0; i < count; i++) {
      const data = await sharp({ create: { width: 50 + i, height: 41, channels: 3, background: `#${(0x203040 + i * 0x101010).toString(16)}` } }).png().toBuffer();
      form.append('files', new Blob([new Uint8Array(data)], { type: 'image/png' }), `${prefix}-${i}.png`);
    }
    return (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets;
  }

  test('temizlik çöpe taşımadan önce yeniden denetler; türetilmiş dosyanın aslı korunur', async () => {
    const [keep, gone, parent] = await uploadPngs('temizlik', 3);
    let ids = new Set((await owner.get<UnusedReport>('/api/assets/unused?gun=0')).data.items.map((asset) => asset.id));
    assert.ok(ids.has(keep.id) && ids.has(gone.id));
    // Liste açıkken biri favoriye alınır: çöpe gitmez.
    await owner.patch(`/api/assets/${keep.id}`, { favorite: true });
    const trashed = await owner.post<{ ids: string[]; skipped: number }>('/api/assets/unused/trash', { ids: [keep.id, gone.id] });
    assert.equal(trashed.status, 200, JSON.stringify(trashed.data));
    assert.deepEqual([trashed.data.ids, trashed.data.skipped], [[gone.id], 1]);
    assert.equal((await owner.get<Asset>(`/api/assets/${keep.id}`)).data.deletedAt, null);

    // Kırpılmış kopyası bir gönderide kullanılan görselin aslı listelenmez.
    const child = (await owner.post<{ assets: Asset[] }>(`/api/assets/${parent.id}/resize`, { sizes: [{ width: 200, height: 200, label: 'Kare' }], mode: 'crop' })).data.assets[0];
    await owner.post('/api/posts', { title: 'Kırpılmışı kullanan', caption: 'x', assetIds: [child.id] });
    ids = new Set((await owner.get<UnusedReport>('/api/assets/unused?gun=0')).data.items.map((asset) => asset.id));
    assert.ok(!ids.has(parent.id), 'aslı korunur');
  });

  test('çöpte olmayan marka kalıcı silinemez; set girdisi denetlenir; toplu alt metin öneri elle yazılanı ezmez', async () => {
    const [image] = await uploadPngs('canli', 1);
    const brand = (await owner.post<EntityDetail>('/api/entities', { type: 'brand', name: 'Canlı Marka' })).data;
    await owner.post(`/api/entities/${brand.id}/assets`, { assetIds: [image.id] });
    await owner.post('/api/hashtag-sets', { name: 'Canlı', tags: '#canli', brandId: brand.id });
    await owner.post('/api/trash/purge', { kind: 'entity', id: brand.id });
    const still = (await owner.get<EntityDetail>(`/api/entities/${brand.id}`)).data;
    assert.equal(still.assets.length, 1, 'bağlar silinmez');
    assert.ok((await owner.get<HashtagSet[]>('/api/hashtag-sets')).data.some((set) => set.brandId === brand.id), 'set markasında kalır');

    assert.equal((await owner.post('/api/hashtag-sets', { name: { x: 1 }, tags: '#a' })).status, 400);
    assert.equal((await owner.post('/api/hashtag-sets', { tags: ['#a', 5] })).status, 400);
    assert.equal((await owner.post('/api/hashtag-sets', { tags: { a: 1 } })).status, 400);

    const post = (await owner.post<Post>('/api/posts', { title: 'Alt', caption: 'x', assetIds: [image.id] })).data;
    await owner.patch(`/api/posts/${post.id}/alt-text`, { assetId: image.id, altText: 'Elle yazılan' });
    const bulk = await owner.patch<Post>(`/api/posts/${post.id}/alt-text`, { assetId: image.id, altText: 'Öneri', onlyIfEmpty: true });
    assert.equal(bulk.data.assets[0].altText, 'Elle yazılan');
  });
});

describe('komut paleti araması', () => {
  test('kayıtlı istemler, şablonlar ve etiket setleri de bulunur', async () => {
    await owner.post('/api/prompts', { title: 'Zümrüt sabah ışığı', body: 'Zümrüt tonlarında sabah ışığında ürün çekimi', mode: 'image' });
    const source = (await owner.post<Post>('/api/posts', { title: 'Zümrüt kampanya', caption: 'x', platform: 'linkedin' })).data;
    await owner.post('/api/post-templates', { postId: source.id, name: 'Zümrüt şablonu' });
    await owner.post('/api/hashtag-sets', { name: 'Zümrüt etiketleri', tags: '#zumrut #yesil' });
    const found = (await owner.get<SearchResult[]>('/api/search?q=Zümrüt')).data;
    const prompt = found.find((item) => item.kind === 'prompt');
    assert.equal(prompt?.payload, 'Zümrüt tonlarında sabah ışığında ürün çekimi');
    assert.equal(prompt?.mode, 'image');
    assert.match(found.find((item) => item.kind === 'template')?.subtitle ?? '', /LinkedIn/);
    assert.equal(found.find((item) => item.kind === 'hashtagSet')?.payload, '#zumrut #yesil');
    // Şablonun JSON alan adları aramaya karışmaz.
    const byKey = (await owner.get<SearchResult[]>('/api/search?q=caption')).data;
    assert.ok(!byKey.some((item) => item.kind === 'template'), JSON.stringify(byKey.map((item) => item.title)));
  });
});

describe('onay hatırlatması', () => {
  test('müşteri yanıt vermezse bir kez hatırlatılır; kampanya tek bildirimde toplanır; karar verilen hatırlatılmaz', async () => {
    const other = await startServer({ BELLEK_REVIEW_REMIND_MS: '600' });
    try {
      const team = new Client(other.base);
      assert.equal((await team.post('/api/auth/setup', { name: 'Hatırlatan', email: 'hatirlat@ornek.test', password: PASSWORD })).status, 201);
      const waiting = (await team.post<Post>('/api/posts', { title: 'Bekleyen onay', caption: 'x' })).data;
      const decided = (await team.post<Post>('/api/posts', { title: 'Onaylanan', caption: 'y' })).data;
      await team.post(`/api/posts/${waiting.id}/review`);
      const review = await team.post<Post>(`/api/posts/${decided.id}/review`);
      await new Client(other.base).post(`/api/review/${review.data.review!.token}`, { status: 'approved', reviewer: 'Müşteri' });
      const pack = await team.post<{ campaign: Campaign; posts: Post[] }>('/api/campaigns', { brief: 'Hatırlatma kampanyası', platforms: ['instagram', 'linkedin', 'x'], generateImages: false });
      assert.equal(pack.status, 201, JSON.stringify(pack.data));
      const [first, second] = pack.data.posts;
      // İlk gönderiye önce ayrı bir bağlantı, sonra kampanya bağlantısı açılır; müşteri kampanyadan onaylar.
      // Ekip “onaylandı” görür: eski ayrı bağlantı için hatırlatma gitmemeli.
      await team.post(`/api/posts/${first.id}/review`);
      const link = await team.post<CampaignReviewLink>(`/api/campaigns/${pack.data.campaign.id}/review`);
      assert.equal(link.status < 300, true);
      const client = new Client(other.base);
      assert.equal((await client.post(`/api/review/kampanya/${link.data.token}/${first.id}`, { status: 'approved', reviewer: 'Müşteri' })).status, 200);
      // İkinci gönderi kampanyadan onaylanır, sonra ona ayrı bir bağlantı açılıp kapatılır: kampanya kararı kalır.
      assert.equal((await client.post(`/api/review/kampanya/${link.data.token}/${second.id}`, { status: 'approved', reviewer: 'Müşteri' })).status, 200);
      await team.post(`/api/posts/${second.id}/review`);
      await team.del(`/api/posts/${second.id}/review`);
      const afterClose = (await team.get<Post>(`/api/posts/${second.id}`)).data.review;
      assert.equal(afterClose?.status, 'approved');
      assert.equal(afterClose?.campaign, true);

      const campaignReminder = await waitFor(
        async () => (await team.get<NotificationList>('/api/notifications')).data.items.filter((n) => /Kampanya onayı/.test(n.title)),
        (list) => list.length >= 1,
      );
      assert.equal(campaignReminder.length, 1, 'kampanyanın gönderileri tek bildirimde');
      assert.equal(campaignReminder[0].kind, 'review.reminder', 'hatırlatma ayrı türde: müşteri kararlarından bağımsız kapatılabilir');
      assert.match(campaignReminder[0].body, /^1 gönderi/, 'onaylananlar sayılmaz');

      const reminders = await waitFor(
        async () => (await team.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'review.reminder' && /yanıt vermedi/.test(n.title)),
        (list) => list.length >= 1,
      );
      assert.equal(reminders.length, 1, 'kampanyadan onaylanan gönderinin eski ayrı bağlantısı hatırlatılmaz');
      assert.match(reminders[0].title, /Bekleyen onay/);
      assert.equal(reminders[0].link, `/icerik/${waiting.id}`);
      // Zamanlayıcı birkaç tur daha dönse de ikinci kez hatırlatılmaz.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const again = (await team.get<NotificationList>('/api/notifications')).data.items.filter((n) => /yanıt vermedi/.test(n.title));
      assert.equal(again.length, 1);
    } finally {
      await other.stop();
    }
  });
});

describe('bildirim tercihleri', () => {
  test('üye türleri kapatır; kapalı tür ona ulaşmaz, başkasına ulaşır; güvenlik ve giriş uyarıları kapatılamaz', async () => {
    type Prefs = { muted: string[] };
    const writer = await member('tercih@ornek.test', ['content.edit']);
    assert.deepEqual((await writer.client.get<Prefs>('/api/notifications/prefs')).data.muted, []);

    // Bilinmeyen ve kapatılamayan türler atılır; tekrarlar birleşir, sıra katalogdaki gibidir.
    const saved = await writer.client.patch<Prefs>('/api/notifications/prefs', { muted: ['digest', 'login', 'safety', 'yok', 42, 'assigned', 'digest'] });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.deepEqual(saved.data.muted, ['assigned', 'digest']);
    assert.equal((await writer.client.patch('/api/notifications/prefs', { muted: 'assigned' })).status, 400);
    assert.deepEqual((await writer.client.get<Prefs>('/api/notifications/prefs')).data.muted, ['assigned', 'digest']);
    assert.deepEqual((await owner.get<Prefs>('/api/notifications/prefs')).data.muted, [], 'başkasının tercihi değişmez');

    // Kapalı tür üyeye hiç yazılmaz.
    const assignedTo = async (title: string) =>
      (await writer.client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'assigned' && n.title.includes(title));
    const quiet = (await owner.post<Post>('/api/posts', { title: 'Sessiz atama', caption: 'x' })).data;
    assert.equal((await owner.patch(`/api/posts/${quiet.id}`, { assigneeId: writer.id })).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await assignedTo('Sessiz atama')).length, 0);

    // Haftalık özet: kapatana gitmez, sahibe gider; “gönderildi” sayısı yalnızca ulaşanları sayar.
    const digests = async (client: Client) => (await client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'digest').length;
    const ownerBefore = await digests(owner);
    const first = await owner.post<{ sent: number }>('/api/notifications/digest');
    assert.equal(first.status, 200);
    assert.equal(await digests(writer.client), 0);
    assert.equal(await digests(owner), ownerBefore + 1);
    await owner.patch('/api/notifications/prefs', { muted: ['digest'] });
    const second = await owner.post<{ sent: number }>('/api/notifications/digest');
    assert.equal(second.data.sent, first.data.sent - 1);
    assert.equal(await digests(owner), ownerBefore + 1);
    await owner.patch('/api/notifications/prefs', { muted: [] });

    // Yeniden açınca bundan sonrakiler gelir.
    await writer.client.patch('/api/notifications/prefs', { muted: ['digest'] });
    const loud = (await owner.post<Post>('/api/posts', { title: 'Sesli atama', caption: 'x' })).data;
    await owner.patch(`/api/posts/${loud.id}`, { assigneeId: writer.id });
    assert.equal((await waitFor(() => assignedTo('Sesli atama'), (list) => list.length === 1)).length, 1);
    assert.equal((await assignedTo('Sessiz atama')).length, 0, 'kapalıyken gelmeyen sonradan da gelmez');
  });
});

describe('gönderi çevirisi', () => {
  test('çeviri yerinde döner ya da aynı medyayla yeni taslak olur; kareler ve başlık da çevrilir', async () => {
    const post = (await owner.post<Post>('/api/posts', { title: 'Lansman', caption: 'Yeni sezon geldi.', hashtags: ['#yenisezon'] })).data;
    await owner.patch(`/api/posts/${post.id}`, { data: { headline: 'Yeni sezon', slides: [{ headline: 'Bir', body: 'x' }, { headline: 'İki', body: 'y' }] } });

    // Yerinde: çeviri döner, sunucudaki gönderi değişmez (düzenleyici uygular).
    const inPlace = await owner.post<{ translation: { title: string; caption: string; hashtags: string[]; headline?: string; slides?: { headline: string }[] } }>(
      `/api/posts/${post.id}/translate`, { language: 'en', draft: { caption: 'Taslak metin.' } },
    );
    assert.equal(inPlace.status, 200, JSON.stringify(inPlace.data));
    assert.equal(inPlace.data.translation.caption, '[English] Taslak metin.', 'kaydedilmemiş taslak çevrilir');
    assert.deepEqual(inPlace.data.translation.hashtags, ['#translated', '#deneme']);
    assert.equal(inPlace.data.translation.headline, '[English] headline');
    assert.deepEqual(inPlace.data.translation.slides?.map((slide) => slide.headline), ['[English] Bir', '[English] İki']);
    assert.equal((await owner.get<Post>(`/api/posts/${post.id}`)).data.caption, 'Yeni sezon geldi.');

    // Kopya: aynı medya ve markayla yeni taslak.
    const copy = await owner.post<{ post: Post }>(`/api/posts/${post.id}/translate`, { language: 'de', copy: true });
    assert.equal(copy.status, 201, JSON.stringify(copy.data));
    assert.notEqual(copy.data.post.id, post.id);
    assert.equal(copy.data.post.title, 'Lansman · Almanca');
    assert.equal(copy.data.post.caption, '[German] Yeni sezon geldi.');
    assert.equal(copy.data.post.status, 'draft');
    assert.equal(copy.data.post.data.slides?.length, 2);

    assert.equal((await owner.post(`/api/posts/${post.id}/translate`, { language: 'xx' })).status, 400);
    const empty = (await owner.post<Post>('/api/posts', { title: 'Boş' })).data;
    assert.equal((await owner.post(`/api/posts/${empty.id}/translate`, { language: 'en' })).status, 400);
    // Üretim yetkisi olmayan çeviremez.
    const writer = await member('cevirmen@ornek.test', ['content.edit']);
    assert.equal((await writer.client.post(`/api/posts/${post.id}/translate`, { language: 'en' })).status, 403);
  });
});

describe('ekip onayı', () => {
  test('onaya gönderilir, düzeltme istenir, onaylanır; onaydan sonra değişirse yeniden bekler; ayar açıkken müşteri bağlantısı kilitli', async () => {
    const writer = await member('onay-yazari@ornek.test', ['content.edit']);
    const approvals = async (client: Client) =>
      (await client.get<NotificationList>('/api/notifications')).data.items.filter((n) => n.kind === 'approval');
    const ownerBefore = (await approvals(owner)).length;
    const post = (await writer.client.post<Post>('/api/posts', { title: 'Onaylık', caption: 'İlk metin.' })).data;

    // Gönderen onaya yollar; onaylayabilenlere (sahip) haber gider.
    const requested = await writer.client.post<Post>(`/api/posts/${post.id}/approval`, { note: 'Cuma çıkacak' });
    assert.equal(requested.status, 200, JSON.stringify(requested.data));
    assert.equal(requested.data.approval?.status, 'pending');
    assert.equal(requested.data.approval?.note, 'Cuma çıkacak');
    const notice = await waitFor(() => approvals(owner), (list) => list.length === ownerBefore + 1);
    assert.match(notice[0].title, /onayınızı istiyor: “Onaylık”/);

    // Onaylama yetkisi olmayan karar veremez; düzeltmede not zorunlu.
    assert.equal((await writer.client.post(`/api/posts/${post.id}/approval/decision`, { decision: 'approved' })).status, 403);
    assert.equal((await owner.post(`/api/posts/${post.id}/approval/decision`, { decision: 'changes' })).status, 400);
    const changes = await owner.post<Post>(`/api/posts/${post.id}/approval/decision`, { decision: 'changes', note: 'Başlığı kısalt' });
    assert.equal(changes.data.approval?.status, 'changes');
    assert.equal(changes.data.approval?.requestedBy, writer.id, 'isteyen korunur');
    const toWriter = await waitFor(() => approvals(writer.client), (list) => list.length >= 1);
    assert.match(toWriter[0].title, /düzeltme istedi/);

    await writer.client.post(`/api/posts/${post.id}/approval`, {});
    const approved = await owner.post<Post>(`/api/posts/${post.id}/approval/decision`, { decision: 'approved' });
    assert.equal(approved.data.approval?.status, 'approved');

    // Onaylamayan biri müşterinin göreceği metni değiştirirse onay yeniden bekler; notlar bozmaz.
    await writer.client.patch(`/api/posts/${post.id}`, { notes: 'iç not' });
    assert.equal((await owner.get<Post>(`/api/posts/${post.id}`)).data.approval?.status, 'approved');
    await writer.client.patch(`/api/posts/${post.id}`, { caption: 'Değişen metin.' });
    const reopened = (await owner.get<Post>(`/api/posts/${post.id}`)).data.approval;
    assert.equal(reopened?.status, 'pending');
    assert.equal(reopened?.reopened, true);
    // Onaylayanın kendi düzeltmesi onayı bozmaz.
    await owner.post(`/api/posts/${post.id}/approval/decision`, { decision: 'approved' });
    await owner.patch(`/api/posts/${post.id}`, { caption: 'Sahibin düzeltmesi.' });
    assert.equal((await owner.get<Post>(`/api/posts/${post.id}`)).data.approval?.status, 'approved');

    // Ayar açıkken müşteri bağlantısı ekip onayından sonra açılır.
    assert.equal((await owner.patch('/api/settings', { workflow: { internalApproval: true } })).status, 200);
    try {
      const fresh = (await writer.client.post<Post>('/api/posts', { title: 'Onaysız', caption: 'x' })).data;
      const locked = await writer.client.post<{ error: string }>(`/api/posts/${fresh.id}/review`);
      assert.equal(locked.status, 400);
      assert.match(locked.data.error, /ekip onayı/);
      const opened = await writer.client.post(`/api/posts/${post.id}/review`);
      assert.equal(opened.status, 201, JSON.stringify(opened.data));

      // Toplu onay: yalnızca onaylayabilen; ardından müşteri bağlantısı açılır.
      assert.equal((await writer.client.post('/api/posts/bulk', { ids: [fresh.id], action: 'approve' })).status, 403);
      assert.equal((await owner.post('/api/posts/bulk', { ids: [fresh.id], action: 'approve' })).status, 200);
      assert.equal((await owner.get<Post>(`/api/posts/${fresh.id}`)).data.approval?.status, 'approved');
      const afterBulk = await writer.client.post(`/api/posts/${fresh.id}/review`);
      assert.equal(afterBulk.status, 201, JSON.stringify(afterBulk.data));
    } finally {
      await owner.patch('/api/settings', { workflow: { internalApproval: false } });
    }

    // Geri çekme.
    assert.equal((await writer.client.del<Post>(`/api/posts/${post.id}/approval`)).data.approval, null);
  });
});

describe('marka sesini geçmiş gönderilerden öğrenme', () => {
  test('Instagram dosyası, yapıştırılan metin ve Bellek gönderileri birlikte incelenir; hiçbir şey kendiliğinden kaydedilmez', async () => {
    const brand = (await owner.post<{ id: string }>('/api/entities', { type: 'brand', name: 'Ses Kahve' })).data;
    const exportFile = JSON.stringify([
      { media: [{ title: 'GÃ¼naydÄ±n! Yeni Ã§ekirdekler geldi #seskahve #kahve' }] },
      { media: [{ title: 'Hafta sonu tadım günü, bekleriz #seskahve' }] },
    ]);
    const form = new FormData();
    form.append('file', new Blob([exportFile], { type: 'application/json' }), 'posts_1.json');
    form.append('text', 'Bayramınız kutlu olsun, cumartesi açığız #seskahve');
    form.append('bellek', '1');
    const learned = await owner.upload<VoiceLearning>(`/api/entities/${brand.id}/voice`, form);
    assert.equal(learned.status, 200, JSON.stringify(learned.data));
    assert.equal(learned.data.postCount, 3);
    assert.deepEqual(learned.data.hashtags, [{ tag: '#seskahve', count: 3 }]);
    assert.match(learned.data.tone, /samimi/);
    assert.match(learned.data.donts, /Ünlem yığma\nİndirim dili kullanma/);
    assert.equal(learned.data.dos.split('\n').length, 3, 'dizi gelse de satırlara çevrilir');
    assert.equal((await owner.get<{ data: { tone?: string } }>(`/api/entities/${brand.id}`)).data.data.tone, undefined, 'kendiliğinden kaydedilmez');

    // Yetersiz gönderi ve yanlış dosya açık bir hatayla geri çevrilir.
    const thin = new FormData();
    thin.append('text', 'Yalnızca tek bir gönderi metni burada.');
    assert.equal((await owner.upload(`/api/entities/${brand.id}/voice`, thin)).status, 400);
    const wrong = new FormData();
    wrong.append('file', new Blob(['{"profile":{"name":"x"}}'], { type: 'application/json' }), 'profile.json');
    const wrongResult = await owner.upload<{ error: string }>(`/api/entities/${brand.id}/voice`, wrong);
    assert.equal(wrongResult.status, 400);
    assert.match(wrongResult.data.error, /posts_1\.json/);
    // Yalnızca markalar.
    const person = (await owner.post<{ id: string }>('/api/entities', { type: 'person', name: 'Ses Kişi' })).data;
    assert.equal((await owner.upload(`/api/entities/${person.id}/voice`, form)).status, 400);
  });
});

describe('müşteri portalı', () => {
  test('yalnızca markanın paylaşılan gönderileri; karar, yazışma, şifre, bağlantı yenileme ve ekip onayı', async () => {
    const { default: sharp } = await import('sharp');
    const image = new Blob([new Uint8Array(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#a33' } }).png().toBuffer())], { type: 'image/png' });
    const form = new FormData();
    form.append('files', image, 'kare.png');
    const asset = (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets[0];

    const brand = (await owner.post<{ id: string }>('/api/entities', { type: 'brand', name: 'Portal Kahve' })).data;
    const other = (await owner.post<{ id: string }>('/api/entities', { type: 'brand', name: 'Başka Marka' })).data;
    const soon = new Date(Date.now() + 3 * 86400000).toISOString();
    const planned = (await owner.post<Post>('/api/posts', { title: 'Planlı', caption: 'Yakında', brandId: brand.id, scheduledAt: soon, assetIds: [asset.id] })).data;
    const draft = (await owner.post<Post>('/api/posts', { title: 'Taslak', caption: 'Gizli', brandId: brand.id })).data;
    const published = (await owner.post<Post>('/api/posts', { title: 'Yayında', caption: 'Çıktı', brandId: brand.id, scheduledAt: new Date(Date.now() - 86400000).toISOString(), status: 'published' })).data;
    await owner.post('/api/posts', { title: 'Başkasının', caption: 'x', brandId: other.id, scheduledAt: soon });

    const viewer = await member('portal-izleyici@ornek.test', []);
    assert.equal((await viewer.client.post(`/api/portals/${brand.id}`)).status, 403);
    const opened = await owner.post<PortalInfo>(`/api/portals/${brand.id}`);
    assert.equal(opened.status, 201, JSON.stringify(opened.data));
    let token = opened.data.token;
    const visitor = new Client(server.base);
    const view = async () => visitor.get<PortalView>(`/api/portal/${token}`);

    const first = await view();
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(first.data.brand.name, 'Portal Kahve');
    assert.deepEqual(first.data.posts.map((post) => post.title).sort(), ['Planlı', 'Yayında'], 'taslak ve başka markanın gönderisi görünmez');
    assert.ok(!JSON.stringify(first.data).includes(draft.id));
    const media = first.data.posts.find((post) => post.id === planned.id)!.media[0].url;
    assert.equal((await visitor.get(media)).status, 200);
    assert.equal((await visitor.get(`/api/portal/${token}/media/${planned.id}/as_yok`)).status, 404);

    // Karar: gönderinin yeni onay kaydı olur, ekip görür; yayınlanmış gönderiye karar verilmez.
    const decided = await visitor.post<PortalView>(`/api/portal/${token}/posts/${planned.id}/karar`, { status: 'approved', reviewer: 'Müşteri Ayşe' });
    assert.equal(decided.status, 200, JSON.stringify(decided.data));
    assert.equal((await owner.get<Post>(`/api/posts/${planned.id}`)).data.review?.status, 'approved');
    assert.equal((await visitor.post(`/api/portal/${token}/posts/${published.id}/karar`, { status: 'approved' })).status, 400);
    assert.equal((await visitor.post(`/api/portal/${token}/posts/${draft.id}/karar`, { status: 'approved' })).status, 404);

    // Yazışma: müşteri adını yazar; ekip görür ve yanıtlar, yanıt portalda görünür.
    assert.equal((await visitor.post(`/api/portal/${token}/posts/${planned.id}/yorum`, { body: 'Renk biraz koyu mu?' })).status, 400);
    assert.equal((await visitor.post(`/api/portal/${token}/posts/${planned.id}/yorum`, { name: 'Ayşe', body: 'Renk biraz koyu mu?' })).status, 201);
    const thread = await owner.get<ClientComment[]>(`/api/posts/${planned.id}/client-comments`);
    assert.deepEqual(thread.data.map((comment) => [comment.authorName, comment.fromTeam]), [['Ayşe', false]]);
    await owner.post(`/api/posts/${planned.id}/client-comments`, { body: 'Açacağız, teşekkürler.' });
    const replied = (await view()).data.posts.find((post) => post.id === planned.id)!.comments;
    assert.equal(replied.at(-1)?.fromTeam, true);
    assert.equal(replied.at(-1)?.body, 'Açacağız, teşekkürler.');

    // Şifre: şifresiz giriş kapanır; doğru şifreyle oturum açılır, görseller de o oturumla gelir.
    assert.equal((await owner.patch(`/api/portals/${brand.id}`, { password: 'kısa' })).status, 400);
    assert.equal((await owner.patch<PortalInfo>(`/api/portals/${brand.id}`, { password: 'portal-sifre' })).data.hasPassword, true);
    assert.equal((await view()).status, 401);
    assert.equal((await visitor.post(`/api/portal/${token}/giris`, { password: 'yanlis-sifre' })).status, 400);
    assert.equal((await visitor.post(`/api/portal/${token}/giris`, { password: 'portal-sifre' })).status, 200);
    assert.equal((await view()).status, 200);
    assert.equal((await visitor.get(media)).status, 200);

    // Bağlantı yenilenince eski bağlantı açılmaz.
    const rotated = await owner.patch<PortalInfo>(`/api/portals/${brand.id}`, { rotate: true });
    assert.notEqual(rotated.data.token, token);
    assert.equal((await view()).status, 404);
    token = rotated.data.token;
    await owner.patch(`/api/portals/${brand.id}`, { password: null });
    assert.equal((await view()).status, 200);

    // Ekip onayı açıkken yayınlanmamış gönderi ancak ekip onayından sonra görünür.
    assert.equal((await owner.patch('/api/settings', { workflow: { internalApproval: true } })).status, 200);
    try {
      assert.deepEqual((await view()).data.posts.map((post) => post.title), ['Yayında']);
      await owner.post(`/api/posts/${planned.id}/approval/decision`, { decision: 'approved' });
      assert.deepEqual((await view()).data.posts.map((post) => post.title).sort(), ['Planlı', 'Yayında']);
    } finally {
      await owner.patch('/api/settings', { workflow: { internalApproval: false } });
    }

    // Kapatılınca bağlantı çalışmaz.
    assert.equal((await owner.del(`/api/portals/${brand.id}`)).status, 200);
    assert.equal((await view()).status, 404);
  });
});

describe('kısa video', () => {
  const hasFfmpeg = (() => {
    try {
      return execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }), true;
    } catch {
      return false;
    }
  })();

  test('müzik kitaplığı, hikâye şablonu, açılış yazısı, konuşmadan altyazı ve fon müziğiyle montaj', { skip: !hasFfmpeg && 'ffmpeg kurulu değil' }, async () => {
    const { default: sharp } = await import('sharp');
    const form = new FormData();
    for (const color of ['#c63', '#36c']) {
      form.append('files', new Blob([new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: color } }).png().toBuffer())], { type: 'image/png' }), `${color}.png`);
    }
    const assets = (await owner.upload<{ assets: Asset[] }>('/api/assets', form)).data.assets;

    // Müzik: üç saniyelik bir ton; montaj daha uzun olduğu için döngüyle sürmeli.
    const tone = path.join(server.dataDir, 'ton.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-y', tone]);
    const musicForm = new FormData();
    musicForm.append('file', new Blob([new Uint8Array(fs.readFileSync(tone))], { type: 'audio/mpeg' }), 'Sabah_ezgisi.mp3');
    const track = await owner.upload<MusicTrack>('/api/music', musicForm);
    assert.equal(track.status, 201, JSON.stringify(track.data));
    assert.equal(track.data.name, 'Sabah ezgisi');
    assert.ok(track.data.duration > 2.5);
    const wrong = new FormData();
    wrong.append('file', new Blob(['merhaba'], { type: 'text/plain' }), 'not.txt');
    assert.equal((await owner.upload('/api/music', wrong)).status, 400);
    assert.equal((await owner.get<MusicTrack[]>('/api/music')).data.length, 1);

    const job = await owner.post<Job>('/api/generate/montage', {
      assetIds: assets.map((asset) => asset.id), width: 360, height: 640,
      style: 'story', hook: 'Yeni sezon geldi', subtitles: true, musicId: track.data.id,
    });
    assert.equal(job.status, 201, JSON.stringify(job.data));
    assert.equal(job.data.input.montage?.style, 'story');
    const done = await settled(owner, job.data.id);
    assert.equal(done.status, 'succeeded', done.error ?? '');
    const video = (await owner.get<Asset>(`/api/assets/${done.assetIds[0]}`)).data;
    assert.equal(video.kind, 'video');
    assert.equal(video.width, 360);
    assert.equal(video.height, 640);
    assert.ok(video.duration && video.duration > 7.5 && video.duration < 8.6, `hikâye şablonunda iki görsel × 4 sn; süre ${video.duration}`);

    // Kaldırılan müzik yeni montajda kullanılamaz.
    assert.equal((await owner.del(`/api/music/${track.data.id}`)).status, 200);
    assert.equal((await owner.post('/api/generate/montage', { assetIds: [assets[0].id], musicId: track.data.id })).status, 422);
  });
});

describe('bağlantıdan ekle', () => {
  test('yerel ağ adresleri indirilmez; geçersiz ve fazla bağlantı reddedilir', async () => {
    const local = await owner.post<{ assets: Asset[]; failed: { link: string; error: string }[] }>('/api/assets/from-links', {
      links: [`${server.base}/api/auth`, 'http://192.168.1.10/gorsel.png', 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp'],
    });
    assert.equal(local.status, 400);
    assert.equal(local.data.assets.length, 0);
    assert.equal(local.data.failed.length, 3);
    assert.match(local.data.failed[0].error, /[Yy]erel/);
    assert.match(local.data.failed[1].error, /[Yy]erel ağ/);
    assert.match(local.data.failed[2].error, /klasörleri/);
    assert.equal((await owner.post('/api/assets/from-links', { links: ['yalnızca metin'] })).status, 400);
    assert.equal((await owner.post('/api/assets/from-links', { links: Array.from({ length: 11 }, (_, i) => `https://ornek.test/${i}.png`) })).status, 400);
    const viewer = await member('baglanti-izleyici@ornek.test', []);
    assert.equal((await viewer.client.post('/api/assets/from-links', { links: ['https://ornek.test/a.png'] })).status, 403);
  });
});
