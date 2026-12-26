import { useQuery } from '@tanstack/react-query';
import { Heart, ImageOff, MessageCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Competitor, CompetitorPost, CompetitorsView } from '../../shared/types.ts';
import { api, qs } from '../lib/api.ts';
import { compact, cx, shortDate, timeAgo } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog } from '../lib/store.ts';
import { Notice, Segmented, Spinner } from '../ui/kit.tsx';

const MAX = 5;
const SHOWN = 12;
const KIND: Record<CompetitorPost['kind'], string> = { image: 'Görsel', video: 'Video', carousel: 'Karusel' };
const score = (post: CompetitorPost) => (post.likes ?? 0) + (post.comments ?? 0);
const decimal = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: 1 });

function Change({ value }: { value: number | null }) {
  if (!value) return null;
  return <span className={cx('ml-1 text-[0.78rem]', value > 0 ? 'text-ok' : 'text-danger')}>{value > 0 ? '+' : '−'}{compact(Math.abs(value))}</span>;
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[0.76rem] text-ink-3">{label}</dt>
      <dd className="text-[0.95rem] font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function Row({ item, onRemove }: { item: Competitor; onRemove: (() => void) | null }) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
      <div className="flex min-w-[12rem] flex-1 items-center gap-3">
        {item.avatarUrl
          ? <img src={item.avatarUrl} alt="" className="h-10 w-10 flex-none rounded-full object-cover" />
          : <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-sunken text-ink-3">@</span>}
        <div className="min-w-0">
          <a href={`https://www.instagram.com/${item.username}/`} target="_blank" rel="noreferrer" className="block truncate text-[0.95rem] font-medium hover:underline">@{item.username}</a>
          <span className="block truncate text-[0.8rem] text-ink-3">{[item.name, item.checkedAt && `${timeAgo(item.checkedAt)} okundu`].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <dl className="grid flex-[2] grid-cols-4 gap-4 max-sm:basis-full max-sm:grid-cols-2">
        <Stat label="Takipçi">{item.followers === null ? '—' : compact(item.followers)}<Change value={item.followersChange} /></Stat>
        <Stat label="Son 7 gün">{item.lastWeek} gönderi</Stat>
        <Stat label="Haftalık ortalama">{decimal(item.perWeek)}</Stat>
        <Stat label="Ort. etkileşim">{item.avgEngagement === null ? '—' : compact(Math.round(item.avgEngagement))}</Stat>
      </dl>
      {onRemove && (
        <button type="button" className="btn btn-ghost btn-sm" aria-label={`@${item.username} hesabını takipten çıkar`} title="Takipten çıkar" onClick={onRemove}><Trash2 /></button>
      )}
      {item.error && <p className="basis-full text-[0.84rem] text-danger">Son okuma başarısız: {item.error}</p>}
    </li>
  );
}

function PostCard({ post }: { post: CompetitorPost }) {
  return (
    <a href={post.url || `https://www.instagram.com/${post.username}/`} target="_blank" rel="noreferrer" className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface hover:border-line-strong">
      {post.thumbUrl
        ? <img src={post.thumbUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
        : <span className="grid aspect-square w-full place-items-center bg-sunken text-ink-3"><ImageOff className="h-5 w-5" /></span>}
      <span className="flex flex-1 flex-col gap-1.5 p-3">
        <span className="truncate text-[0.8rem] text-ink-3">@{post.username} · {shortDate(post.postedAt)} · {KIND[post.kind]}</span>
        <span className="line-clamp-3 text-[0.86rem] leading-snug group-hover:underline">{post.caption || 'Açıklamasız gönderi'}</span>
        <span className="mt-auto flex gap-3 pt-1 text-[0.82rem] text-ink-2 tabular-nums">
          <span className="inline-flex items-center gap-1" title="Beğeni"><Heart className="h-3.5 w-3.5" aria-label="Beğeni" /> {post.likes === null ? 'gizli' : compact(post.likes)}</span>
          <span className="inline-flex items-center gap-1" title="Yorum"><MessageCircle className="h-3.5 w-3.5" aria-label="Yorum" /> {post.comments === null ? '—' : compact(post.comments)}</span>
        </span>
      </span>
    </a>
  );
}

/** Marka sayfasında: izlenen rakip Instagram hesapları, karşılaştırması ve son 30 günün gönderileri. */
export function Competitors({ brandId, editable }: { brandId: string; editable: boolean }) {
  const connected = useApp().app.instagram;
  const key = ['competitors', brandId];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<CompetitorsView>(`/api/competitors${qs({ brand: brandId })}`) });
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState<'add' | 'refresh' | null>(null);
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [who, setWho] = useState('');

  const apply = (next: CompetitorsView | undefined) => {
    if (next) queryClient.setQueryData(key, next);
    return !!next;
  };
  const add = async () => {
    setBusy('add');
    if (apply(await attempt(() => api.post<CompetitorsView>('/api/competitors', { brandId, handle }), 'Rakip eklendi.'))) setHandle('');
    setBusy(null);
  };
  const refresh = async () => {
    setBusy('refresh');
    apply(await attempt(() => api.post<CompetitorsView>('/api/competitors/refresh', { brandId })));
    setBusy(null);
  };
  const remove = async (item: Competitor) => {
    if (!(await confirmDialog({ title: `@${item.username} takipten çıkarılsın mı?`, body: 'Toplanan gönderileri ve takipçi geçmişi de silinir.', confirm: 'Çıkar', danger: true }))) return;
    if (apply(await attempt(() => api.del<CompetitorsView>(`/api/competitors/${item.id}`))) && who === item.id) setWho('');
  };

  if (query.isLoading) return <div className="grid h-16 place-items-center text-ink-3"><Spinner /></div>;
  if (query.error) return <Notice level="error">Rakipler yüklenemedi: {(query.error as Error).message}</Notice>;
  const { competitors, posts } = query.data!;
  const visible = posts.filter((post) => !who || post.competitorId === who);
  if (sort === 'top') visible.sort((a, b) => score(b) - score(a));

  return (
    <div>
      {!connected && (
        <Notice action={<Link to="/ayarlar/entegrasyonlar" className="btn btn-outline btn-sm">Instagram’ı bağla</Link>}>
          Rakipleri okumak için önce Ayarlar › Entegrasyonlar’dan Instagram’ı bağlayın.
        </Notice>
      )}
      {connected && editable && competitors.length < MAX && (
        <form className="flex max-w-[34rem] flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void add(); }}>
          <input className="input min-w-48 flex-1" aria-label="Rakibin Instagram hesabı" placeholder="@rakip ya da instagram.com/rakip" value={handle} onChange={(event) => setHandle(event.target.value)} />
          <button type="submit" className="btn btn-outline" disabled={!!busy || !handle.trim()}>{busy === 'add' ? <Spinner /> : <Plus />} Rakip ekle</button>
        </form>
      )}
      {competitors.length > 0 ? (
        <>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {competitors.map((item) => <Row key={item.id} item={item} onRemove={editable ? () => void remove(item) : null} />)}
          </ul>
          <div className="mt-4 mb-3 flex flex-wrap items-center gap-2">
            <Segmented value={sort} onChange={setSort} size="sm" options={[{ value: 'top', label: 'En çok tutan' }, { value: 'new', label: 'En yeni' }]} />
            {competitors.length > 1 && (
              <select className="input !w-auto" aria-label="Hesaba göre süz" value={who} onChange={(event) => setWho(event.target.value)}>
                <option value="">Tüm rakipler</option>
                {competitors.map((item) => <option key={item.id} value={item.id}>@{item.username}</option>)}
              </select>
            )}
            <span className="note">Son 30 gün · {visible.length} gönderi</span>
            {connected && editable && (
              <button type="button" className="btn btn-ghost btn-sm ml-auto" disabled={!!busy} onClick={() => void refresh()}>{busy === 'refresh' ? <Spinner /> : <RefreshCw />} Şimdi yenile</button>
            )}
          </div>
          {visible.length ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
              {visible.slice(0, SHOWN).map((post) => <PostCard key={`${post.competitorId}-${post.id}`} post={post} />)}
            </div>
          ) : (
            <p className="rounded-2xl bg-sunken px-5 py-6 text-[0.93rem] text-ink-3">Son 30 günde paylaşım yok.</p>
          )}
        </>
      ) : connected && (
        <p className="mt-3 text-[0.9rem] text-ink-3">
          {editable ? 'Henüz rakip eklenmedi. En fazla 5 işletme ya da içerik üreticisi hesabı izleyebilirsiniz.' : 'Henüz rakip eklenmedi.'}
        </p>
      )}
    </div>
  );
}
