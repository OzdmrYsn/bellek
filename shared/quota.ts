import { monthRange } from './report.ts';

/** Müşteriyle anlaşılan aylık gönderi sayısı; 0 = paket yok. */
export function monthlyQuota(data: { monthlyPosts?: unknown }): number {
  const value = Math.round(Number(data.monthlyPosts));
  return Number.isFinite(value) && value > 0 ? Math.min(value, 500) : 0;
}

export interface QuotaProgress {
  published: number;
  scheduled: number;
  /** Tarihi bu ayda olan ama henüz planlanmamış taslaklar. */
  drafts: number;
  missing: number;
}

/** Ayın gönderileri; fikirler ve tarihsiz taslaklar sayılmaz. */
export function quotaProgress(posts: { status: string; scheduledAt: string | null; updatedAt: string }[], month: string, quota: number): QuotaProgress {
  const { start, end } = monthRange(month);
  const inMonth = posts.filter((post) => {
    const stamp = post.scheduledAt ?? (post.status === 'published' ? post.updatedAt : null);
    return !!stamp && new Date(stamp) >= start && new Date(stamp) < end;
  });
  const count = (status: string) => inMonth.filter((post) => post.status === status).length;
  const published = count('published');
  const scheduled = count('scheduled');
  return { published, scheduled, drafts: count('draft'), missing: Math.max(0, quota - published - scheduled) };
}
