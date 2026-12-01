import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkReadiness, composedText, isBlocked, summarizeReadiness, type ReadinessInput } from '../shared/readiness.ts';

const NOW = new Date('2026-12-01T09:00:00Z');
const image = (width: number | null, height: number | null, altText = 'Fincan') => ({ kind: 'image' as const, width, height, altText });
const video = (width: number, height: number) => ({ kind: 'video' as const, width, height, altText: '' });

function input(patch: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    platform: 'instagram',
    format: 'portrait',
    caption: 'Sabah kahvesi hazır.',
    hashtags: ['#kahve'],
    assets: [image(1080, 1350)],
    scheduledAt: '2026-12-02T09:00:00Z',
    status: 'scheduled',
    review: null,
    ...patch,
  };
}

const level = (items: ReturnType<typeof checkReadiness>, id: string) => items.find((item) => item.id === id)?.level;

test('eksiksiz gönderi yayına hazır', () => {
  const items = checkReadiness(input(), NOW);
  assert.ok(items.every((item) => item.level === 'ok'), JSON.stringify(items));
  assert.equal(summarizeReadiness(items).label, 'Yayına hazır');
});

test('metin ve etiketler birlikte sayılır; X sınırı aşılınca engel', () => {
  assert.equal(composedText('  Merhaba ', ['#a', '#b']), 'Merhaba\n\n#a #b');
  const caption = 'x'.repeat(270);
  const alone = checkReadiness(input({ platform: 'x', format: 'square', caption, hashtags: [] }), NOW);
  assert.equal(level(alone, 'text'), 'ok');
  const withTags = checkReadiness(input({ platform: 'x', format: 'square', caption, hashtags: ['#kahve', '#sabah'] }), NOW);
  const text = withTags.find((item) => item.id === 'text')!;
  assert.equal(text.level, 'block');
  assert.match(text.text, /birlikte X sınırını 5 karakter aşıyor/);
});

test('etiket sınırı Instagram’da kural, başka yerde öneri', () => {
  const many = Array.from({ length: 31 }, (_, i) => `#e${i}`);
  assert.equal(level(checkReadiness(input({ hashtags: many }), NOW), 'tags'), 'block');
  assert.equal(level(checkReadiness(input({ platform: 'linkedin', format: 'square', assets: [image(1080, 1080)], hashtags: ['#a', '#b', '#c', '#d', '#e', '#f'] }), NOW), 'tags'), 'warn');
});

test('görsel ve video zorunluluğu platforma göre', () => {
  assert.equal(level(checkReadiness(input({ assets: [] }), NOW), 'media'), 'block');
  assert.equal(level(checkReadiness(input({ platform: 'x', format: 'square', assets: [] }), NOW), 'media'), 'ok');
  const tiktok = checkReadiness(input({ platform: 'tiktok', format: 'vertical', assets: [image(1080, 1920)] }), NOW);
  assert.equal(level(tiktok, 'media'), 'block');
  assert.match(tiktok.find((item) => item.id === 'media')!.text, /TikTok video ister/);
  assert.equal(level(checkReadiness(input({ platform: 'tiktok', format: 'vertical', assets: [video(1080, 1920)] }), NOW), 'media'), 'ok');
  // YouTube kapağı görsel olabilir; Shorts video ister.
  assert.equal(level(checkReadiness(input({ platform: 'youtube', format: 'thumbnail', assets: [image(1280, 720)] }), NOW), 'media'), 'ok');
  assert.match(checkReadiness(input({ platform: 'youtube', format: 'shorts', assets: [image(1080, 1920)] }), NOW).find((item) => item.id === 'media')!.text, /YouTube Shorts video ister/);
});

test('oran seçilen biçime uymuyorsa uyarı; boyutu bilinmeyen dosya sayılmaz', () => {
  assert.equal(level(checkReadiness(input({ assets: [image(1080, 1080)] }), NOW), 'aspect'), 'warn');
  assert.equal(level(checkReadiness(input({ assets: [image(1088, 1350)] }), NOW), 'aspect'), undefined, '%3 içindeki fark sayılmaz');
  assert.equal(level(checkReadiness(input({ assets: [image(null, null)] }), NOW), 'aspect'), undefined);
  const two = checkReadiness(input({ assets: [image(1080, 1350), image(1920, 1080)] }), NOW).find((item) => item.id === 'aspect')!;
  assert.match(two.text, /^1 dosyanın oranı “Gönderi 4:5” biçimine uymuyor/);
});

test('alt metin, tarih ve müşteri kararı', () => {
  assert.equal(level(checkReadiness(input({ assets: [image(1080, 1350, ' ')] }), NOW), 'alt'), 'warn');
  assert.equal(level(checkReadiness(input({ assets: [video(1080, 1350)] }), NOW), 'alt'), undefined, 'videoda alt metin sorulmaz');
  assert.equal(level(checkReadiness(input({ scheduledAt: null }), NOW), 'date'), 'warn');
  assert.equal(level(checkReadiness(input({ scheduledAt: '2026-11-30T09:00:00Z' }), NOW), 'date'), 'warn');
  assert.equal(level(checkReadiness(input({ status: 'published', scheduledAt: '2026-11-30T09:00:00Z' }), NOW), 'date'), undefined);
  assert.equal(level(checkReadiness(input({ review: { status: 'changes' } }), NOW), 'review'), 'block');
  assert.equal(level(checkReadiness(input({ review: { status: 'pending' } }), NOW), 'review'), 'warn');
  assert.equal(level(checkReadiness(input({ review: { status: 'approved' } }), NOW), 'review'), 'ok');
});

test('özet ve liste işareti', () => {
  const items = checkReadiness(input({ assets: [], scheduledAt: null }), NOW);
  assert.deepEqual(summarizeReadiness(items), { blocks: 1, warns: 1, label: '1 engel, 1 uyarı' });
  assert.equal(isBlocked(input({ assets: [] }), NOW), true);
  assert.equal(isBlocked(input({ assets: [], status: 'idea' }), NOW), false, 'fikir aşamasındaki gönderi işaretlenmez');
  assert.equal(isBlocked(input({ assets: [], status: 'published' }), NOW), false);
  assert.equal(isBlocked(input({ scheduledAt: null }), NOW), false, 'yalnızca uyarı olan işaretlenmez');
});
