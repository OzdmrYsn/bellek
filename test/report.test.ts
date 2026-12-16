import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMonthlyReport, change, isMonth, monthLabel, shiftMonth } from '../shared/report.ts';
import type { Post } from '../shared/types.ts';

let seq = 0;
function post(patch: Partial<Post>): Post {
  seq++;
  return {
    id: `p${seq}`, commentCount: 0, assigneeId: null, brandId: 'b', campaignId: null, data: {}, review: null, approval: null,
    title: `Gönderi ${seq}`, platform: 'instagram', format: 'portrait', caption: '', hashtags: [], assetIds: [], assets: [],
    imagePrompt: '', status: 'published', scheduledAt: null, notes: '', designId: null, conversationId: null,
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null,
    ...patch,
  };
}

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

test('ay yardımcıları', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(monthLabel('2026-11'), 'Kasım 2026');
  assert.equal(isMonth('2026-13'), false);
  assert.equal(isMonth('2026-02'), true);
  assert.equal(change(120, 100), 0.2);
  assert.equal(change(5, 0), null);
});

test('aylık rapor: yalnızca o ayın yayınları, önceki ayla karşılaştırma, öne çıkanlar ve gelecek ay', () => {
  const posts = [
    post({ scheduledAt: local(2026, 11, 3), data: { metrics: { reach: 1000, likes: 80, comments: 10, saves: 5, shares: 5 } } }),
    post({ scheduledAt: local(2026, 11, 20), platform: 'linkedin', data: { metrics: { reach: 500, likes: 10 } } }),
    post({ scheduledAt: local(2026, 11, 25) }),
    post({ scheduledAt: local(2026, 10, 10), data: { metrics: { reach: 800, likes: 40 } } }),
    post({ scheduledAt: local(2026, 11, 12), status: 'scheduled', review: { token: 't', campaign: false, status: 'approved', reviewer: '', comment: '', createdAt: '', decidedAt: null } }),
    post({ scheduledAt: local(2026, 12, 5), status: 'scheduled', title: 'Aralık planı' }),
    post({ scheduledAt: local(2026, 11, 8), deletedAt: '2026-11-09T00:00:00.000Z' }),
  ];
  const report = buildMonthlyReport(posts, '2026-11');
  assert.equal(report.label, 'Kasım 2026');
  assert.equal(report.totals.posts, 3, 'silinen, planlı ve başka aydakiler sayılmaz');
  assert.equal(report.totals.measured, 2);
  assert.equal(report.totals.reach, 1500);
  assert.equal(report.totals.engagement, 110);
  assert.equal(report.totals.rate, 110 / 1500);
  assert.equal(report.previous.reach, 800);
  assert.deepEqual(report.top.map((item) => item.post.platform), ['instagram', 'linkedin']);
  assert.deepEqual(report.platforms.map((item) => [item.platform, item.posts]), [['instagram', 2], ['linkedin', 1]]);
  assert.equal(report.reviews.approved, 1);
  assert.deepEqual(report.next.map((item) => item.title), ['Aralık planı']);
});
