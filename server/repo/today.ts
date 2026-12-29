import { monthlyQuota, quotaProgress } from '../../shared/quota.ts';
import { monthKey, monthRange } from '../../shared/report.ts';
import type { Post, QuotaBehind, TodayView } from '../../shared/types.ts';
import { all, parseJson, type Row } from '../db.ts';
import { getPosts } from './content.ts';

/*
  Bugün ekranı: bugün yapılması ya da yanıtlanması gerekenler. Her bölüm bir işi anlatır;
  iş bitince (yayınlandı, planlandı, yanıtlandı) kayıt kendiliğinden listeden düşer.
*/

/** Tarihi geçmiş gönderiler bu kadar geriye bakılır; daha eskisi artık günün işi değildir. */
const OVERDUE_DAYS = 14;
const REPLY_DAYS = 14;

/** Aylık paketi bu ay henüz dolmayan markalar. */
export function quotasBehind(date: Date): QuotaBehind[] {
  const month = monthKey(date);
  const { start, end } = monthRange(month);
  return all<Row>(`SELECT id, name, data FROM entities WHERE type = 'brand' AND deleted_at IS NULL ORDER BY name`).flatMap((brand) => {
    const quota = monthlyQuota(parseJson<{ monthlyPosts?: unknown }>(brand.data, {}));
    if (!quota) return [];
    const posts = all<Row>(
      `SELECT status, scheduled_at, updated_at FROM posts WHERE brand_id = ? AND deleted_at IS NULL AND COALESCE(scheduled_at, updated_at) >= ? AND COALESCE(scheduled_at, updated_at) < ?`,
      brand.id, start.toISOString(), end.toISOString(),
    ).map((row) => ({ status: String(row.status), scheduledAt: (row.scheduled_at as string | null) ?? null, updatedAt: String(row.updated_at) }));
    const { missing } = quotaProgress(posts, month, quota);
    return missing ? [{ brandId: String(brand.id), name: String(brand.name), quota, missing }] : [];
  });
}

/** Koşula uyan gönderiler, SQL'deki sırayla. */
function pick(where: string, order: string, ...params: unknown[]): Post[] {
  const ids = all<Row>(`SELECT p.id FROM posts p WHERE p.deleted_at IS NULL AND ${where} ORDER BY ${order} LIMIT 100`, ...params).map((row) => String(row.id));
  const byId = new Map(getPosts(ids).map((post) => [post.id, post]));
  return ids.map((id) => byId.get(id)).filter((post): post is Post => !!post);
}

const LAST_REVIEW = `(SELECT r.status FROM reviews r WHERE r.post_id = p.id ORDER BY r.created_at DESC LIMIT 1)`;

export function todayView(date = new Date()): TodayView {
  const day = (shift: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + shift).toISOString();
  const isRequest = `(json_extract(p.data, '$.request.at') IS NOT NULL AND p.status IN ('idea', 'draft'))`;

  // Takımdan ayrılmış üyenin yanıtında `user_id` boşalır ama ad da boştur; müşteri sayılmaz.
  const comments = all<Row>(
    `SELECT c.post_id, c.author_name, c.body, c.created_at FROM client_comments c JOIN posts p ON p.id = c.post_id
      WHERE p.deleted_at IS NULL AND c.user_id IS NULL AND c.author_name <> '' AND c.created_at >= ?
        AND c.rowid = (SELECT MAX(x.rowid) FROM client_comments x WHERE x.post_id = c.post_id)
      ORDER BY c.created_at DESC LIMIT 50`,
    new Date(date.getTime() - REPLY_DAYS * 86400000).toISOString(),
  );
  const commented = new Map(getPosts(comments.map((row) => String(row.post_id))).map((post) => [post.id, post]));

  return {
    today: pick(`p.scheduled_at >= ? AND p.scheduled_at < ? AND p.status <> 'idea'`, 'p.scheduled_at', day(0), day(1)),
    tomorrow: pick(`p.scheduled_at >= ? AND p.scheduled_at < ? AND p.status IN ('scheduled', 'draft')`, 'p.scheduled_at', day(1), day(2)),
    overdue: pick(`p.status = 'scheduled' AND p.scheduled_at >= ? AND p.scheduled_at < ?`, 'p.scheduled_at DESC', day(-OVERDUE_DAYS), day(0)),
    requests: pick(isRequest, `json_extract(p.data, '$.request.at') DESC`),
    changes: pick(`p.status <> 'published' AND (${LAST_REVIEW} = 'changes' OR json_extract(p.approval, '$.status') = 'changes')`, 'p.scheduled_at IS NULL, p.scheduled_at'),
    approvals: pick(`p.status <> 'published' AND json_extract(p.approval, '$.status') = 'pending'`, 'p.scheduled_at IS NULL, p.scheduled_at'),
    waiting: pick(`p.status <> 'published' AND ${LAST_REVIEW} = 'pending'`, 'p.scheduled_at IS NULL, p.scheduled_at'),
    replies: comments.flatMap((row) => {
      const post = commented.get(String(row.post_id));
      return post ? [{ post, author: String(row.author_name), body: String(row.body), at: String(row.created_at) }] : [];
    }),
    quotas: quotasBehind(date),
  };
}
