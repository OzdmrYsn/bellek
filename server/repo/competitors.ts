import type { Competitor, CompetitorPost, CompetitorsView } from '../../shared/types.ts';
import { all, get, type Row } from '../db.ts';

const DAY = 86400000;
const ago = (days: number, from = Date.now()) => new Date(from - days * DAY).toISOString();
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export function competitorsView(brandId: string): CompetitorsView {
  const rows = all<Row>(
    `SELECT id, username, name, followers, error, checked_at, avatar IS NOT NULL AS has_avatar
       FROM competitors WHERE brand_id = ? ORDER BY created_at`, brandId,
  );
  const competitors = rows.map((row): Competitor => {
    const id = String(row.id);
    const window = all<Row>(
      `SELECT posted_at, likes, comments FROM competitor_posts WHERE competitor_id = ? AND posted_at >= ? ORDER BY posted_at`, id, ago(28),
    );
    // Çok paylaşan hesabın ilk okumada 28 günü sığmayabilir; ortalama eldeki güne bölünür.
    const older = get<Row>(`SELECT 1 AS n FROM competitor_posts WHERE competitor_id = ? AND posted_at < ? LIMIT 1`, id, ago(28));
    const days = !older && window.length >= 25 ? Math.max(1, (Date.now() - new Date(String(window[0].posted_at)).getTime()) / DAY) : 28;
    const measured = window.filter((post) => post.likes !== null || post.comments !== null);
    const first = get<Row>(`SELECT followers FROM competitor_stats WHERE competitor_id = ? AND day >= ? ORDER BY day LIMIT 1`, id, ago(30).slice(0, 10));
    const recorded = Number(get<Row>(`SELECT COUNT(*) AS n FROM competitor_stats WHERE competitor_id = ? AND day >= ?`, id, ago(30).slice(0, 10))?.n ?? 0);
    const followers = num(row.followers);
    return {
      id,
      username: String(row.username),
      name: String(row.name),
      avatarUrl: row.has_avatar ? `/api/competitors/${id}/avatar` : null,
      followers,
      followersChange: recorded > 1 && first && followers !== null ? followers - Number(first.followers) : null,
      lastWeek: window.filter((post) => String(post.posted_at) >= ago(7)).length,
      perWeek: (window.length / days) * 7,
      avgEngagement: measured.length
        ? measured.reduce((sum, post) => sum + Number(post.likes ?? 0) + Number(post.comments ?? 0), 0) / measured.length
        : null,
      checkedAt: (row.checked_at as string | null) ?? null,
      error: (row.error as string | null) ?? null,
    };
  });
  const posts = all<Row>(
    `SELECT p.competitor_id, p.media_id, p.caption, p.kind, p.url, p.posted_at, p.likes, p.comments, p.thumb IS NOT NULL AS has_thumb, c.username
       FROM competitor_posts p JOIN competitors c ON c.id = p.competitor_id
      WHERE c.brand_id = ? AND p.posted_at >= ? ORDER BY p.posted_at DESC`, brandId, ago(30),
  ).map((row): CompetitorPost => ({
    id: String(row.media_id),
    competitorId: String(row.competitor_id),
    username: String(row.username),
    caption: String(row.caption),
    kind: row.kind as CompetitorPost['kind'],
    url: String(row.url),
    postedAt: String(row.posted_at),
    likes: num(row.likes),
    comments: num(row.comments),
    thumbUrl: row.has_thumb ? `/api/competitors/${row.competitor_id}/posts/${encodeURIComponent(String(row.media_id))}/thumb` : null,
  }));
  return { competitors, posts };
}

/** Haftalık özetteki rakip cümlesi: son 7 günde kaç gönderi, hangisi en çok tuttu. */
export function competitorDigest(date: Date): string | null {
  // Aynı hesap iki markada izleniyorsa gönderileri bir kez sayılır.
  const rows = all<Row>(
    `SELECT p.media_id, p.caption, COALESCE(p.likes, 0) + COALESCE(p.comments, 0) AS score, c.username
       FROM competitor_posts p JOIN competitors c ON c.id = p.competitor_id JOIN entities e ON e.id = c.brand_id
      WHERE e.deleted_at IS NULL AND p.posted_at >= ? AND p.posted_at <= ?
      GROUP BY p.media_id ORDER BY score DESC`,
    ago(7, date.getTime()), date.toISOString(),
  );
  if (!rows.length) return null;
  const top = rows[0];
  const text = String(top.caption).replace(/\s+/g, ' ').trim();
  const caption = text ? `: “${text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text}”` : '';
  const best = Number(top.score) > 0 ? ` En çok tutan @${top.username}${caption} (${Number(top.score).toLocaleString('tr-TR')} etkileşim).` : '';
  return `Rakipler son 7 günde ${rows.length} gönderi paylaştı.${best}`;
}
