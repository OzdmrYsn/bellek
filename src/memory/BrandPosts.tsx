import { ArrowRight, Newspaper } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { POST_STATUSES } from '../../shared/platforms.ts';
import { monthlyQuota, quotaProgress } from '../../shared/quota.ts';
import { monthKey } from '../../shared/report.ts';
import type { Entity, EntityDetail, Post, PostStatus } from '../../shared/types.ts';
import { StatusChip } from '../content/PostsPage.tsx';
import { dateTime, timeAgo } from '../lib/format.ts';
import { api } from '../lib/api.ts';
import { keys, queryClient, usePosts } from '../lib/queries.ts';
import { attempt } from '../lib/store.ts';
import { PlatformBadge, Spinner } from '../ui/kit.tsx';

/** Müşteriyle anlaşılan aylık gönderi sayısı ve bu ayın durumu. */
export function BrandQuota({ entity, posts, editable }: { entity: Entity; posts: Post[]; editable: boolean }) {
  const quota = monthlyQuota(entity.data);
  const [value, setValue] = useState(quota ? String(quota) : '');
  useEffect(() => setValue(quota ? String(quota) : ''), [quota]);
  const save = async () => {
    const next = monthlyQuota({ monthlyPosts: value });
    if (next === quota) return setValue(quota ? String(quota) : '');
    const saved = await attempt(() => api.patch<EntityDetail>(`/api/entities/${entity.id}`, { data: { monthlyPosts: next } }), next ? 'Aylık paket kaydedildi.' : 'Aylık paket kaldırıldı.');
    if (!saved) return;
    queryClient.setQueryData(keys.entity(entity.id), saved);
    void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
  };
  if (!editable && !quota) return null;
  const progress = quotaProgress(posts, monthKey(new Date()), quota);
  const width = (count: number) => `${Math.min(100, (count / Math.max(quota, progress.published + progress.scheduled)) * 100)}%`;
  return (
    <div className="mb-4">
      <label className="flex flex-wrap items-center gap-2 text-[0.9rem]">
        Aylık paket
        <input type="number" min={0} max={500} className="input !h-9 !w-20" disabled={!editable} placeholder="Yok" value={value} onChange={(event) => setValue(event.target.value)} onBlur={() => void save()} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
        gönderi
      </label>
      {quota > 0 && (
        <>
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <span className="bg-ok" style={{ width: width(progress.published) }} />
            <span className="bg-accent" style={{ width: width(progress.scheduled) }} />
          </div>
          <p className="mt-1.5 text-[0.84rem] text-ink-2">
            Bu ay {progress.published} yayınlandı, {progress.scheduled} planlı{progress.drafts ? `, ${progress.drafts} tarihli taslak` : ''} · {progress.missing ? <span className="text-warn">{progress.missing} gönderi eksik</span> : <span className="text-ok">paket tamam</span>}
          </p>
        </>
      )}
    </div>
  );
}

/** Marka sayfasında: bu markanın gönderilerinin durumu, sıradaki planlı gönderi ve son düzenlenenler. */
export function BrandPosts({ entity, editable }: { entity: Entity; editable: boolean }) {
  const brandId = entity.id;
  const posts = usePosts({ brand: brandId });
  const list = posts.data ?? [];
  if (posts.isLoading) return <div className="grid h-16 place-items-center text-ink-3"><Spinner /></div>;
  if (!list.length) {
    return (
      <>
      <BrandQuota entity={entity} posts={list} editable={editable} />
      <p className="flex items-center gap-2 rounded-2xl bg-sunken px-5 py-6 text-[0.93rem] text-ink-3">
        <Newspaper className="h-4 w-4 flex-none" /> Bu markaya bağlı gönderi henüz yok. Sohbette “@marka için gönderi hazırla” diyebilir ya da İçerik’ten yeni gönderi açabilirsiniz.
      </p>
      </>
    );
  }
  const counts = POST_STATUSES.map((status) => ({ ...status, count: list.filter((post) => post.status === status.id).length }));
  const now = new Date().toISOString();
  const next = list
    .filter((post) => post.scheduledAt && post.scheduledAt >= now && post.status !== 'published')
    .sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!))[0];
  const recent = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const pending = list.filter((post) => post.review?.status === 'pending').length;
  const changes = list.filter((post) => post.review?.status === 'changes').length;

  return (
    <div>
      <BrandQuota entity={entity} posts={list} editable={editable} />
      <dl className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
        {counts.map((status) => (
          <div key={status.id} className="rounded-xl bg-sunken px-3.5 py-2.5">
            <dt className="text-[0.78rem] text-ink-3">{status.label}</dt>
            <dd className="text-[1.25rem] font-semibold tabular-nums">{status.count}</dd>
          </div>
        ))}
      </dl>
      {(pending > 0 || changes > 0 || next) && (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[0.88rem] text-ink-2">
          {next && (
            <span>
              Sıradaki: <Link to={`/icerik/${next.id}`} className="font-medium text-ink hover:underline">{next.title || 'Adsız gönderi'}</Link> · {dateTime(next.scheduledAt!)}
            </span>
          )}
          {pending > 0 && <span>{pending} gönderi müşteri onayı bekliyor</span>}
          {changes > 0 && <span className="text-warn">{changes} gönderide düzeltme istendi</span>}
        </p>
      )}
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {recent.map((post) => (
          <li key={post.id}>
            <Link to={`/icerik/${post.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-sunken">
              <PlatformBadge platform={post.platform} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.92rem] font-medium">{post.title || 'Adsız gönderi'}</span>
                <span className="block truncate text-[0.8rem] text-ink-3">{post.scheduledAt ? dateTime(post.scheduledAt) : `${timeAgo(post.updatedAt)} düzenlendi`}</span>
              </span>
              <StatusChip status={post.status as PostStatus} />
            </Link>
          </li>
        ))}
      </ul>
      {list.length > recent.length && (
        <Link to={`/icerik?marka=${brandId}`} className="mt-2 inline-flex items-center gap-1 text-[0.88rem] font-medium text-accent-text hover:underline">
          {list.length} gönderinin tümünü gör <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  );
}
