import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { bestTimes, nextOccurrence } from '../shared/bestTime.ts';
import { monthlyQuota, quotaProgress } from '../shared/quota.ts';
import { specialDays, specialDaysBetween } from '../shared/specialDays.ts';
import type { Entity, NotificationList, PortalInfo, PortalView, Post } from '../shared/types.ts';
import { Client, startServer, type TestServer } from './helpers/server.ts';

describe('özel günler', () => {
  const find = (year: number, name: string) => specialDays(year).filter((day) => day.name === name).map((day) => day.date);
  test('yeri değişen günler doğru tarihe düşer', () => {
    assert.deepEqual(find(2026, 'Anneler Günü'), ['2026-05-10']);
    assert.deepEqual(find(2026, 'Babalar Günü'), ['2026-06-21']);
    assert.deepEqual(find(2026, 'Black Friday'), ['2026-11-27']);
    assert.deepEqual(find(2026, 'Ramazan Bayramı'), ['2026-03-20']);
    assert.deepEqual(find(2026, 'Kurban Bayramı'), ['2026-05-27']);
    assert.equal(find(2030, 'Ramazan başlangıcı').length, 2, 'miladi yıla iki kez düşebilir');
  });
  test('aralık uçları dahildir ve yıl sınırını aşar', () => {
    assert.deepEqual(specialDaysBetween('2026-12-31', '2027-01-01').map((day) => day.name), ['Yılbaşı gecesi', 'Yılbaşı']);
    assert.deepEqual(specialDaysBetween('2026-01-02', '2026-01-10'), []);
  });
});

describe('en iyi paylaşım zamanı', () => {
  const post = (day: number, hour: number, likes: number, extra: Partial<Post> = {}) =>
    ({ platform: 'instagram', status: 'published', scheduledAt: new Date(2026, 5, day, hour).toISOString(), data: { metrics: { likes } }, ...extra }) as Post;
  // 1 Haziran 2026 pazartesi.
  const posts = [post(2, 19, 200), post(9, 19, 220), post(16, 20, 210), post(4, 10, 40), post(11, 10, 50), post(18, 10, 45), post(6, 12, 60), post(13, 12, 50)];
  test('tekrarlayan güçlü dilim önerilir; veri azsa öneri çıkmaz', () => {
    const [best, ...rest] = bestTimes(posts);
    assert.deepEqual([best.weekday, best.hour, best.posts], [1, 19, 3]);
    assert.ok(best.lift > 1.2);
    assert.equal(rest.length, 0);
    assert.deepEqual(bestTimes(posts.slice(0, 7)), []);
    assert.deepEqual(bestTimes(posts, 'x'), []);
  });
  test('tek seferlik viral gönderi önerilmez', () => {
    assert.ok(bestTimes([...posts, post(7, 8, 90000)]).every((slot) => slot.weekday !== 6));
  });
  test('sonraki karşılık hep gelecektedir', () => {
    const slot = { weekday: 1, hour: 19, posts: 3, lift: 2 };
    assert.equal(nextOccurrence(slot, new Date(2026, 5, 2, 18)).getTime(), new Date(2026, 5, 2, 19).getTime());
    assert.equal(nextOccurrence(slot, new Date(2026, 5, 2, 19)).getTime(), new Date(2026, 5, 9, 19).getTime());
  });
});

test('aylık paket: yalnızca o ayın planlı ve yayınlanan gönderileri sayılır', () => {
  const at = (month: number, day: number) => new Date(2026, month - 1, day, 10).toISOString();
  const row = (status: string, scheduledAt: string | null, updatedAt = at(6, 5)) => ({ status, scheduledAt, updatedAt });
  const rows = [row('published', at(6, 1)), row('published', null), row('scheduled', at(6, 30)), row('scheduled', at(7, 1)), row('draft', at(6, 9)), row('draft', null), row('idea', at(6, 9))];
  assert.deepEqual(quotaProgress(rows, '2026-06', 5), { published: 2, scheduled: 1, drafts: 1, missing: 2 });
  assert.equal(quotaProgress(rows, '2026-06', 2).missing, 0);
  assert.equal(monthlyQuota({ monthlyPosts: '12' }), 12);
  assert.equal(monthlyQuota({ monthlyPosts: -3 }), 0);
  assert.equal(monthlyQuota({}), 0);
});

describe('portaldan istek', () => {
  let server: TestServer;
  let owner: Client;
  before(async () => {
    server = await startServer();
    owner = new Client(server.base);
    assert.equal((await owner.post('/api/auth/setup', { teamName: 'Deneme', name: 'Sahip', email: 'sahip@ornek.test', password: 'deneme-sifresi-123' })).status, 201);
  });
  after(() => server?.stop());

  test('istek fikir olarak düşer, ekip bildirim alır, müşteri durumu görür; günlük sınır ve şifre geçerlidir', async () => {
    const brand = (await owner.post<Entity>('/api/entities', { type: 'brand', name: 'Acme' })).data;
    const { token } = (await owner.post<PortalInfo>(`/api/portals/${brand.id}`)).data;
    const guest = new Client(server.base);
    const url = `/api/portal/${token}/istek`;
    assert.equal((await guest.post(url, { title: 'Adsız' })).status, 400);
    assert.equal((await guest.post(url, { name: 'Ayşe', title: ' ' })).status, 400);
    assert.equal((await guest.post(url, { name: 'Ayşe', title: 'x', date: '2027-13-40' })).status, 400);
    const sent = await guest.post<PortalView>(url, { name: 'Ayşe', title: 'İndirim duyurusu', body: 'Hafta sonu %20', date: '2027-02-10' });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    assert.equal(sent.data.requests.length, 1);
    assert.equal(sent.data.requests[0].status, 'received');
    assert.equal(sent.data.requests[0].date, '2027-02-10');
    assert.equal(sent.data.posts.length, 0, 'istek, onaylanacak gönderi gibi görünmez');

    const id = sent.data.requests[0].id;
    const post = (await owner.get<Post>(`/api/posts/${id}`)).data;
    assert.equal(post.status, 'idea');
    assert.equal(post.brandId, brand.id);
    assert.match(post.notes, /Ayşe[\s\S]*%20/);
    const list = (await owner.get<NotificationList>('/api/notifications')).data;
    assert.ok(list.items.some((item) => item.title.includes('İndirim duyurusu') && item.link === `/icerik/${id}`));

    // Ekip gönderiyi düzenler: istek kaydı değişmez, iç notlar müşteriye görünmez.
    await owner.patch(`/api/posts/${id}`, { title: 'Şubat kampanyası', notes: 'iç not', status: 'scheduled', data: { headline: 'Merhaba', request: { name: 'Başkası', title: 'Değişti', body: '', date: null, at: '' } } });
    const seen = (await guest.get<PortalView>(`/api/portal/${token}`)).data;
    assert.equal(seen.requests[0].title, 'İndirim duyurusu');
    assert.equal(seen.requests[0].status, 'planned');
    assert.ok(!JSON.stringify(seen).includes('iç not'));

    for (let n = 0; n < 9; n++) assert.equal((await guest.post(url, { name: 'Ayşe', title: `İstek ${n}` })).status, 201);
    assert.equal((await guest.post(url, { name: 'Ayşe', title: 'Fazla' })).status, 429);
    await owner.patch(`/api/portals/${brand.id}`, { password: 'portal-sifre' });
    assert.equal((await new Client(server.base).post(url, { name: 'Ayşe', title: 'Şifresiz' })).status, 401);
  });

  test('plan özel günlerle çalışır; paket marka kaydında saklanır', async () => {
    const brand = (await owner.post<Entity>('/api/entities', { type: 'brand', name: 'Paketli' })).data;
    const saved = await owner.patch<Entity>(`/api/entities/${brand.id}`, { data: { monthlyPosts: 12 } });
    assert.equal(saved.data.data.monthlyPosts, 12);
    const digest = (await owner.post<NotificationList>('/api/notifications/digest', {})).data.items.find((item) => item.kind === 'digest')!;
    assert.match(digest.body, /paketinde eksik gönderi: Paketli 12\./);
    const plan = await owner.post<Post[]>('/api/posts/plan', { brandId: brand.id, from: '2027-02-10', to: '2027-02-16', count: 3, platforms: ['instagram'], brief: '' });
    assert.equal(plan.status, 201, JSON.stringify(plan.data));
    assert.ok(plan.data.length > 0);
  });
});
