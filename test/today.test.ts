import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Entity, PortalInfo, Post, TodayView } from '../shared/types.ts';
import { Client, startServer, type TestServer } from './helpers/server.ts';

let server: TestServer;
let owner: Client;
before(async () => {
  server = await startServer();
  owner = new Client(server.base);
  assert.equal((await owner.post('/api/auth/setup', { teamName: 'Deneme', name: 'Sahip', email: 'sahip@ornek.test', password: 'deneme-sifresi-123' })).status, 201);
});
after(() => server?.stop());

test('Bugün: her gönderi doğru bölümde, iş bitince listeden düşer', async () => {
  const guest = new Client(server.base);
  assert.equal((await guest.get('/api/posts/today')).status, 401);
  const brand = (await owner.post<Entity>('/api/entities', { type: 'brand', name: 'Acme', data: { monthlyPosts: 50 } })).data;
  await owner.post('/api/entities', { type: 'brand', name: 'Paketsiz' });
  const now = new Date();
  const at = (shift: number, hour = 12) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift, hour).toISOString();
  const add = async (title: string, extra: object) => (await owner.post<Post>('/api/posts', { title, caption: `${title} metni`, brandId: brand.id, ...extra })).data;
  const view = async () => (await owner.get<TodayView>('/api/posts/today')).data;
  const names = (posts: Post[]) => posts.map((post) => post.title);

  const late = await add('Geç', { scheduledAt: at(0, 23) });
  await add('Erken', { scheduledAt: at(0, 0) });
  await add('Bugün taslak', { scheduledAt: at(0, 13), status: 'draft' });
  await add('Bugün fikir', { scheduledAt: at(0, 14), status: 'idea' });
  await add('Yarın', { scheduledAt: at(1) });
  await add('Öbür gün', { scheduledAt: at(2) });
  const missed = await add('Dün', { scheduledAt: at(-1) });
  await add('Dün çıkan', { scheduledAt: at(-1), status: 'published' });
  await add('Çok eski', { scheduledAt: at(-30) });

  let today = await view();
  assert.deepEqual(names(today.today), ['Erken', 'Bugün taslak', 'Geç']);
  assert.deepEqual(names(today.tomorrow), ['Yarın']);
  assert.deepEqual(names(today.overdue), ['Dün']);
  assert.deepEqual(today.quotas.map((item) => [item.name, item.quota]), [['Acme', 50]]);

  await owner.patch(`/api/posts/${late.id}`, { status: 'published' });
  await owner.patch(`/api/posts/${missed.id}`, { status: 'published' });
  today = await view();
  assert.equal(today.today.find((post) => post.id === late.id)?.status, 'published', 'bugün çıkan gönderi işaretli kalır');
  assert.equal(today.overdue.length, 0);

  // Müşteri isteği, planlanınca düşer.
  const { token } = (await owner.post<PortalInfo>(`/api/portals/${brand.id}`)).data;
  await guest.post(`/api/portal/${token}/istek`, { name: 'Ayşe', title: 'Duyuru' });
  today = await view();
  assert.deepEqual(names(today.requests), ['Duyuru']);
  await owner.patch(`/api/posts/${today.requests[0].id}`, { scheduledAt: at(5) });
  assert.equal((await view()).requests.length, 0);

  // Müşteri kararı ve yazışma.
  const plan = await add('Onaylık', { scheduledAt: at(3) });
  await owner.post(`/api/posts/${plan.id}/review`);
  assert.deepEqual(names((await view()).waiting), ['Onaylık']);
  await guest.post(`/api/portal/${token}/posts/${plan.id}/karar`, { status: 'changes', reviewer: 'Ayşe', comment: 'Logo büyüsün' });
  await guest.post(`/api/portal/${token}/posts/${plan.id}/yorum`, { name: 'Ayşe', body: 'Ne zaman hazır olur?' });
  today = await view();
  assert.equal(today.waiting.length, 0);
  assert.deepEqual(names(today.changes), ['Onaylık']);
  assert.deepEqual(today.replies.map((item) => [item.post.id, item.author, item.body]), [[plan.id, 'Ayşe', 'Ne zaman hazır olur?']]);
  const answered = await owner.post(`/api/posts/${plan.id}/client-comments`, { body: 'Yarın.' });
  assert.equal(answered.status, 201, JSON.stringify(answered.data));
  assert.equal((await view()).replies.length, 0, 'ekip yanıtlayınca düşer');

  // Ekip onayı.
  await owner.post(`/api/posts/${plan.id}/approval`, {});
  assert.deepEqual(names((await view()).approvals), ['Onaylık']);
});
