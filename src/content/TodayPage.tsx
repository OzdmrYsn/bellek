import { useQuery } from '@tanstack/react-query';
import { Check, Copy, PartyPopper, Undo2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { can } from '../../shared/permissions.ts';
import { composedText } from '../../shared/readiness.ts';
import { specialDaysBetween } from '../../shared/specialDays.ts';
import type { Post, TodayView } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { copyText, cx, dateTime, dayKey, timeAgo } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { Empty, IconButton, PageHeader, PageLoader, PlatformBadge, Segmented, Spinner } from '../ui/kit.tsx';
import { StatusChip } from './PostsPage.tsx';

const ROWS = 6;

function hour(iso: string): string {
  return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

/** Tek bölüm: başlık, sayı ve uzunsa "tümünü göster". Boş bölüm çizilmez. */
function Section<T>({ title, hint, items, render }: { title: string; hint?: string; items: T[]; render: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <section className="mt-8 first:mt-0">
      <h2 className="flex items-baseline gap-2 text-[1.02rem] font-semibold">
        {title} <span className="text-[0.86rem] font-normal text-ink-3 tabular-nums">{items.length}</span>
      </h2>
      {hint && <p className="text-[0.86rem] text-ink-3">{hint}</p>}
      <ul className="mt-2 divide-y divide-line border-y border-line">{(all ? items : items.slice(0, ROWS)).map(render)}</ul>
      {items.length > ROWS && !all && (
        <button type="button" className="btn btn-ghost btn-sm mt-1.5" onClick={() => setAll(true)}>{items.length - ROWS} kayıt daha göster</button>
      )}
    </section>
  );
}

function PostRow({ post, brand, detail, lead, children }: { post: Post; brand?: string; detail?: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <Link to={`/icerik/${post.id}`} className="-ml-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-sunken">
        {lead}
        <PlatformBadge platform={post.platform} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.94rem] font-medium">{post.title || post.caption.slice(0, 60) || 'Adsız gönderi'}</span>
          <span className="line-clamp-2 text-[0.82rem] text-ink-3 [overflow-wrap:anywhere]">
            {brand}{brand && detail ? ' · ' : ''}{detail}
          </span>
        </span>
      </Link>
      {children}
    </li>
  );
}

/** Günün işleri: paylaşılacaklar, yanıt bekleyen müşteriler, onaylar ve eksik paketler. */
export default function TodayPage() {
  const app = useApp();
  const query = useQuery({
    queryKey: ['posts', 'today'],
    queryFn: () => api.get<TodayView>('/api/posts/today'),
    // Saat ilerledikçe ve gün dönünce liste kendiliğinden yenilenir.
    refetchInterval: 60_000,
    refetchOnMount: 'always',
  });
  const [scope, setScope] = useState<'all' | 'me'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = can(app.me, 'content.edit');
  const now = new Date();
  const brandName = (post: Post) => app.entities.find((entity) => entity.id === post.brandId)?.name;

  const setStatus = async (post: Post, status: 'published' | 'scheduled') => {
    setBusy(post.id);
    await attempt(() => api.patch<Post>(`/api/posts/${post.id}`, { status }), status === 'published' ? 'Yayınlandı olarak işaretlendi.' : 'Yeniden planlandı.');
    await queryClient.invalidateQueries({ queryKey: ['posts'] });
    setBusy(null);
  };
  const copy = async (post: Post) => {
    if (await copyText(composedText(post.caption, post.hashtags))) toast('Metin kopyalandı.', 'ok');
    else toast('Panoya kopyalanamadı. Gönderiyi açıp metni elle seçin.', 'error');
  };

  if (!query.data) {
    return query.isError
      ? <Empty title="Günün işleri yüklenemedi" body={query.error.message} action={<button type="button" className="btn btn-outline" onClick={() => void query.refetch()}>Yeniden dene</button>} />
      : <PageLoader />;
  }

  const mine = (post: Post) => scope === 'all' || post.assigneeId === app.me.id;
  const view = query.data;
  const today = view.today.filter(mine);
  const overdue = view.overdue.filter(mine);
  const changes = view.changes.filter(mine);
  const approvals = view.approvals.filter(mine);
  const waiting = view.waiting.filter(mine);
  const tomorrow = view.tomorrow.filter(mine);
  // Yeni isteğin sorumlusu henüz yoktur; "bana atananlar" seçiliyken de görünür.
  const requests = view.requests.filter((post) => !post.assigneeId || mine(post));
  const replies = view.replies.filter((item) => mine(item.post));
  const special = specialDaysBetween(dayKey(now), dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14)));
  // Bir gönderi iki bölümde birden olabilir; sayarken bir kez sayılır.
  const todo = new Set([
    ...today.filter((post) => post.status !== 'published'), ...overdue, ...changes, ...approvals, ...requests, ...replies.map((item) => item.post),
  ].map((post) => post.id)).size;
  const empty = !todo && !today.length && !waiting.length && !tomorrow.length && !view.quotas.length;

  const publish = (post: Post) =>
    canEdit && (
      <button type="button" className="btn btn-outline btn-sm flex-none" disabled={busy === post.id} aria-label={`${post.title || 'Adsız gönderi'}: yayınlandı olarak işaretle`} onClick={() => void setStatus(post, 'published')}>
        {busy === post.id ? <Spinner /> : <Check />} <span className="max-sm:hidden">Yayınlandı</span>
      </button>
    );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Bugün"
        subtitle={`${now.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })} · ${todo ? `${todo} iş bekliyor` : 'bekleyen iş yok'}`}
        actions={app.team.members.length > 1 && (
          <Segmented<'all' | 'me'> size="sm" value={scope} onChange={setScope} options={[{ value: 'all', label: 'Tüm ekip' }, { value: 'me', label: 'Bana atananlar' }]} />
        )}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[52rem] px-6 py-6 max-md:px-4">
          {special.length > 0 && (
            <p className="mb-6 rounded-xl bg-sunken px-4 py-2.5 text-[0.88rem] text-ink-2">
              Yaklaşan günler: {special.map((day) => `${day.name} (${day.date === dayKey(now) ? 'bugün' : new Date(`${day.date}T12:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}${day.approximate ? ' ≈' : ''})`).join(', ')}
            </p>
          )}
          {empty && (
            <Empty
              icon={<PartyPopper />}
              title="Bugün bekleyen iş yok"
              body="Bugüne planlanan gönderi, müşteri isteği ya da onay olunca burada görünür."
              action={<Link to="/takvim" className="btn btn-outline">Takvime git</Link>}
            />
          )}

          <Section
            title="Bugün paylaşılacaklar"
            items={today}
            render={(post) => {
              const done = post.status === 'published';
              const late = !done && post.scheduledAt! < now.toISOString();
              return (
                <PostRow
                  key={post.id}
                  post={post}
                  brand={brandName(post)}
                  detail={done ? 'yayınlandı' : post.status === 'draft' ? 'henüz taslak' : late ? 'saati geçti' : undefined}
                  lead={<span className={cx('w-11 flex-none text-[0.9rem] font-semibold tabular-nums', done ? 'text-ink-3' : late && 'text-warn')}>{hour(post.scheduledAt!)}</span>}
                >
                  {done ? (
                    <>
                      <StatusChip status="published" />
                      {canEdit && <IconButton label="Yayınlandı işaretini geri al" size="sm" disabled={busy === post.id} onClick={() => void setStatus(post, 'scheduled')}><Undo2 /></IconButton>}
                    </>
                  ) : (
                    <>
                      <IconButton label="Metni kopyala" size="sm" disabled={!post.caption} onClick={() => void copy(post)}><Copy /></IconButton>
                      {publish(post)}
                    </>
                  )}
                </PostRow>
              );
            }}
          />
          <Section
            title="Tarihi geçenler"
            hint="Paylaştıysanız işaretleyin, paylaşmadıysanız gönderiyi açıp yeni tarih verin."
            items={overdue}
            render={(post) => <PostRow key={post.id} post={post} brand={brandName(post)} detail={dateTime(post.scheduledAt!)}>{publish(post)}</PostRow>}
          />
          <Section
            title="Yeni müşteri istekleri"
            hint="Tarih verip planlayınca listeden düşer."
            items={requests}
            render={(post) => {
              const request = post.data.request!;
              return <PostRow key={post.id} post={post} brand={brandName(post)} detail={[request.name, timeAgo(request.at), request.date && `${request.date.split('-').reverse().join('.')} için`, request.body].filter(Boolean).join(' · ')} />;
            }}
          />
          <Section
            title="Yanıt bekleyen müşteriler"
            items={replies}
            render={(item) => <PostRow key={item.post.id} post={item.post} brand={brandName(item.post)} detail={`${item.author}, ${timeAgo(item.at)}: “${item.body}”`} />}
          />
          <Section
            title="Düzeltme istenenler"
            hint="Düzelttikten sonra yeniden onaya gönderin."
            items={changes}
            render={(post) => {
              const client = post.review?.status === 'changes';
              const note = client ? post.review!.comment : post.approval?.note;
              return <PostRow key={post.id} post={post} brand={brandName(post)} detail={`${client ? post.review!.reviewer || 'Müşteri' : 'Ekip'}${note ? `: “${note}”` : ''}`} />;
            }}
          />
          <Section
            title="Ekip onayı bekleyenler"
            items={approvals}
            render={(post) => <PostRow key={post.id} post={post} brand={brandName(post)} detail={post.scheduledAt ? dateTime(post.scheduledAt) : 'tarihsiz'} />}
          />
          <Section
            title="Müşteri onayı bekleyenler"
            items={waiting}
            render={(post) => <PostRow key={post.id} post={post} brand={brandName(post)} detail={[`${timeAgo(post.review!.createdAt)} soruldu`, post.scheduledAt && `yayın ${dateTime(post.scheduledAt)}`].filter(Boolean).join(' · ')} />}
          />
          <Section
            title="Aylık paketi eksik markalar"
            items={view.quotas}
            render={(item) => (
              <li key={item.brandId}>
                <Link to={`/hafiza/${item.brandId}`} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-[0.94rem] hover:bg-sunken">
                  <span className="truncate font-medium">{item.name}</span>
                  <span className="flex-none text-[0.86rem] text-warn">{item.quota} gönderiden {item.missing} eksik</span>
                </Link>
              </li>
            )}
          />
          <Section
            title="Yarın"
            items={tomorrow}
            render={(post) => (
              <PostRow
                key={post.id}
                post={post}
                brand={brandName(post)}
                detail={post.status === 'draft' ? 'henüz taslak' : undefined}
                lead={<span className="w-11 flex-none text-[0.9rem] text-ink-2 tabular-nums">{hour(post.scheduledAt!)}</span>}
              />
            )}
          />
        </div>
      </div>
    </div>
  );
}
