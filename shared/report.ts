import type { PlatformId, Post, ReviewStatus } from './types.ts';

/*
  Aylık müşteri raporu: bir markanın bir aydaki yayınları ve sonuçları. Gönderinin tarihi
  yayın tarihidir (yoksa son düzenleme). Erişim ve etkileşim, Sonuçlar panosundakiyle aynı
  hesaplanır: etkileşim = beğeni + yorum + kaydetme + paylaşım.
*/

export interface ReportPost {
  post: Post;
  at: Date;
  reach: number;
  engagement: number;
  /** Etkileşim ÷ erişim; erişim girilmediyse `null`. */
  rate: number | null;
  measured: boolean;
}

export interface ReportTotals {
  posts: number;
  measured: number;
  reach: number;
  engagement: number;
  rate: number | null;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  clicks: number;
}

export interface MonthlyReport {
  /** `YYYY-MM` */
  month: string;
  label: string;
  totals: ReportTotals;
  previous: ReportTotals;
  published: ReportPost[];
  top: ReportPost[];
  platforms: { platform: PlatformId; posts: number; reach: number; engagement: number; rate: number | null }[];
  reviews: Record<ReviewStatus, number>;
  /** Gelecek ay planlanmış gönderiler. */
  next: Post[];
}

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Yerel saatle ayın ilk anı ve bir sonraki ayın ilk anı. */
export function monthRange(month: string): { start: Date; end: Date } {
  const [year, index] = month.split('-').map(Number);
  return { start: new Date(year, index - 1, 1), end: new Date(year, index, 1) };
}

export function shiftMonth(month: string, by: number): string {
  const { start } = monthRange(month);
  return monthKey(new Date(start.getFullYear(), start.getMonth() + by, 1));
}

export function monthLabel(month: string): string {
  const { start } = monthRange(month);
  return `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
}

export function isMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function postDate(post: Post): Date {
  return new Date(post.scheduledAt ?? post.updatedAt);
}

function measure(post: Post): ReportPost {
  const m = post.data.metrics ?? {};
  const measured = ['reach', 'likes', 'comments', 'saves', 'shares', 'clicks'].some((key) => typeof m[key as keyof typeof m] === 'number');
  const reach = m.reach ?? 0;
  const engagement = (m.likes ?? 0) + (m.comments ?? 0) + (m.saves ?? 0) + (m.shares ?? 0);
  return { post, at: postDate(post), reach, engagement, rate: reach > 0 ? engagement / reach : null, measured };
}

function totals(items: ReportPost[]): ReportTotals {
  const sum = (key: 'likes' | 'comments' | 'saves' | 'shares' | 'clicks') => items.reduce((total, item) => total + (item.post.data.metrics?.[key] ?? 0), 0);
  const measured = items.filter((item) => item.measured);
  const withReach = measured.filter((item) => item.reach > 0);
  const reach = measured.reduce((total, item) => total + item.reach, 0);
  const engagement = measured.reduce((total, item) => total + item.engagement, 0);
  const reachForRate = withReach.reduce((total, item) => total + item.reach, 0);
  return {
    posts: items.length,
    measured: measured.length,
    reach,
    engagement,
    rate: reachForRate > 0 ? withReach.reduce((total, item) => total + item.engagement, 0) / reachForRate : null,
    likes: sum('likes'),
    comments: sum('comments'),
    saves: sum('saves'),
    shares: sum('shares'),
    clicks: sum('clicks'),
  };
}

function within(post: Post, month: string): boolean {
  const { start, end } = monthRange(month);
  const at = postDate(post);
  return at >= start && at < end;
}

/** `posts`: markanın bütün gönderileri (silinmemiş). */
export function buildMonthlyReport(posts: Post[], month: string): MonthlyReport {
  const live = posts.filter((post) => !post.deletedAt);
  const published = live.filter((post) => post.status === 'published' && within(post, month)).map(measure).sort((a, b) => a.at.getTime() - b.at.getTime());
  const previous = live.filter((post) => post.status === 'published' && within(post, shiftMonth(month, -1))).map(measure);
  const byPlatform = new Map<PlatformId, ReportPost[]>();
  for (const item of published) byPlatform.set(item.post.platform, [...(byPlatform.get(item.post.platform) ?? []), item]);
  const reviews: Record<ReviewStatus, number> = { approved: 0, changes: 0, pending: 0 };
  for (const post of live.filter((item) => within(item, month) && item.review)) reviews[post.review!.status]++;
  return {
    month,
    label: monthLabel(month),
    totals: totals(published),
    previous: totals(previous),
    published,
    top: published.filter((item) => item.measured).sort((a, b) => b.engagement - a.engagement || b.reach - a.reach).slice(0, 3),
    platforms: [...byPlatform.entries()]
      .map(([platform, items]) => {
        const t = totals(items);
        return { platform, posts: items.length, reach: t.reach, engagement: t.engagement, rate: t.rate };
      })
      .sort((a, b) => b.posts - a.posts),
    reviews,
    next: live
      .filter((post) => post.status !== 'published' && post.scheduledAt && within(post, shiftMonth(month, 1)))
      .sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!)),
  };
}

/** Önceki aya göre değişim; önceki ay sıfırsa `null` (yüzde anlamsız). */
export function change(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}
