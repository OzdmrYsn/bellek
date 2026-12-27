import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LockKeyhole, MessageCircle, MessageSquareWarning, Plus, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { getPlatform } from '../../shared/platforms.ts';
import type { PortalPost, PortalRequest, PortalView } from '../../shared/types.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { Logo, Segmented, Spinner } from '../ui/kit.tsx';
import { Media } from './ReviewPage.tsx';

/*
  Müşteri portalı: markanın planlı ve yayınlanmış gönderileri, takvim sırasıyla. Müşteri hesap
  açmadan (isterseniz şifreyle) girer; onaylar, düzeltme ister, gönderi altına yazar ve ekibin
  yanıtını görür. Uygulamanın geri kalanından tamamen ayrıdır.
*/

class PortalError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new PortalError(body.error ?? 'Bir şeyler ters gitti.', response.status);
  return body;
}

type Filter = 'waiting' | 'planned' | 'published' | 'all';

function waiting(post: PortalPost): boolean {
  return post.status !== 'published' && (!post.review || post.review.status === 'pending');
}

function readName(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function Comments({ post, url, name, onChange }: { post: PortalPost; url: string; name: string; onChange: (view: PortalView) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    if (!name.trim()) {
      setError('Önce sayfanın üstüne adınızı yazın.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      onChange(await call<PortalView>(`${url}/yorum`, { method: 'POST', body: JSON.stringify({ name, body: text }) }));
      setText('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Yorum iletilemedi.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="flex items-center gap-1.5 text-[0.84rem] font-medium text-ink-2">
        <MessageCircle className="h-3.5 w-3.5" /> Yazışma
      </p>
      {post.comments.length > 0 && (
        <ul className="mt-2.5 flex flex-col gap-2.5">
          {post.comments.map((comment) => (
            <li key={comment.id} className={cx('max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[0.9rem] leading-relaxed', comment.fromTeam ? 'bg-sunken' : 'ml-auto bg-accent-soft')}>
              <p className="text-[0.76rem] text-ink-3">
                {comment.authorName}{comment.fromTeam ? ' · ekip' : ''} · <span title={dateTime(comment.createdAt)}>{timeAgo(comment.createdAt)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={send} className="mt-3 flex items-end gap-2">
        <textarea
          className="input min-h-10 flex-1 py-2 text-[0.9rem]"
          rows={1}
          maxLength={2000}
          placeholder="Bir soru ya da not yazın…"
          aria-label="Yorum"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn btn-outline btn-icon flex-none" aria-label="Gönder" disabled={busy || !text.trim()}>
          {busy ? <Spinner /> : <Send />}
        </button>
      </form>
      {error && <p className="mt-1.5 text-[0.84rem] text-danger" role="alert">{error}</p>}
    </div>
  );
}

function Decision({ post, url, name, onChange }: { post: PortalPost; url: string; name: string; onChange: (view: PortalView) => void }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<'approved' | 'changes' | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const review = post.review;
  const decided = review && review.status !== 'pending' && !editing;

  const decide = async (status: 'approved' | 'changes') => {
    if (status === 'changes' && !comment.trim()) {
      setError('Neyin değişmesini istediğinizi kısaca yazın.');
      return;
    }
    setBusy(status);
    setError('');
    try {
      onChange(await call<PortalView>(`${url}/karar`, { method: 'POST', body: JSON.stringify({ status, reviewer: name, comment }) }));
      setEditing(false);
      setComment('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Yanıtınız iletilemedi.');
    } finally {
      setBusy(null);
    }
  };

  if (post.status === 'published') return null;
  if (decided) {
    return (
      <div className="mt-4">
        <div className={cx('flex items-start gap-2.5 rounded-xl px-3.5 py-3', review.status === 'approved' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn')}>
          {review.status === 'approved' ? <Check className="mt-0.5 h-4 w-4 flex-none" /> : <MessageSquareWarning className="mt-0.5 h-4 w-4 flex-none" />}
          <div className="min-w-0 text-[0.9rem]">
            <p className="font-semibold">{review.status === 'approved' ? 'Onaylandı' : 'Düzeltme istendi'}</p>
            {review.comment && <p className="mt-0.5 whitespace-pre-wrap text-ink">“{review.comment}”</p>}
            <p className="mt-0.5 text-[0.8rem] text-ink-2">{[review.reviewer, review.decidedAt && dateTime(review.decidedAt)].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <button type="button" className="btn btn-ghost btn-sm mt-1.5" onClick={() => { setComment(review.comment); setEditing(true); }}>
          Yanıtımı değiştir
        </button>
      </div>
    );
  }
  return (
    <div className="mt-4 flex flex-col gap-2.5">
      <textarea
        className="input text-[0.9rem]"
        rows={2}
        maxLength={2000}
        placeholder="Onaylarken isteğe bağlı; düzeltme isterken neyin değişeceğini yazın."
        aria-label="Notunuz"
        aria-invalid={!!error}
        value={comment}
        onChange={(event) => {
          setComment(event.target.value);
          setError('');
        }}
      />
      {error && <p className="text-[0.84rem] text-danger" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary min-w-32 flex-1" disabled={!!busy} onClick={() => void decide('approved')}>
          {busy === 'approved' ? <Spinner /> : <Check />} Onayla
        </button>
        <button type="button" className="btn btn-outline min-w-32 flex-1" disabled={!!busy} onClick={() => void decide('changes')}>
          {busy === 'changes' ? <Spinner /> : <MessageSquareWarning />} Düzeltme iste
        </button>
      </div>
    </div>
  );
}

function PostCard({ post, token, name, onChange }: { post: PortalPost; token: string; name: string; onChange: (view: PortalView) => void }) {
  const platform = getPlatform(post.platform);
  const url = `/api/portal/${token}/posts/${post.id}`;
  const [open, setOpen] = useState(false);
  const long = post.caption.length > 280;
  return (
    <article className="grid gap-x-8 gap-y-5 rounded-[20px] border border-line bg-surface p-4 shadow-card sm:p-5 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="overflow-hidden rounded-2xl">
        <Media view={{ post }} />
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-[0.82rem] text-ink-3">
          <span className="font-medium text-ink-2">{platform.label}</span>
          <span>·</span>
          <span>{post.status === 'published' ? 'Yayınlandı' : post.scheduledAt ? dateTime(post.scheduledAt) : 'Tarih yok'}</span>
          {post.status === 'published' && post.scheduledAt && <span>· {dateTime(post.scheduledAt)}</span>}
        </p>
        {post.title && <h3 className="mt-1 text-[1.08rem] font-semibold tracking-[-0.01em]">{post.title}</h3>}
        <p className={cx('mt-2 text-[0.93rem] leading-[1.6] whitespace-pre-wrap [overflow-wrap:anywhere]', long && !open && 'line-clamp-5')}>
          {post.caption || <span className="text-ink-3">Metin henüz yazılmadı.</span>}
        </p>
        {long && (
          <button type="button" className="mt-1 text-[0.85rem] text-ink-3 underline-offset-2 hover:underline" onClick={() => setOpen(!open)}>
            {open ? 'Daha az göster' : 'Devamını oku'}
          </button>
        )}
        {post.hashtags.length > 0 && <p className="mt-2 text-[0.9rem] text-accent-text [overflow-wrap:anywhere]">{post.hashtags.join(' ')}</p>}
        <Decision post={post} url={url} name={name} onChange={onChange} />
        <Comments post={post} url={url} name={name} onChange={onChange} />
      </div>
    </article>
  );
}

const REQUEST_STATUS: Record<PortalRequest['status'], string> = { received: 'Alındı', planned: 'Planlandı', published: 'Yayınlandı' };

/** Müşterinin yeni içerik isteği ve öncekilerin durumu. */
function Requests({ token, name, requests, onChange }: { token: string; name: string; requests: PortalRequest[]; onChange: (view: PortalView) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError('Önce sayfanın üstüne adınızı yazın.');
    setBusy(true);
    setError('');
    try {
      onChange(await call<PortalView>(`/api/portal/${token}/istek`, { method: 'POST', body: JSON.stringify({ name, title, body, date }) }));
      setTitle('');
      setBody('');
      setDate('');
      setOpen(false);
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'İsteğiniz iletilemedi.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mb-6 rounded-[20px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[1rem] font-semibold">İstekleriniz</h2>
          <p className="text-[0.86rem] text-ink-2" role="status">{sent ? 'İsteğiniz ekibe iletildi.' : 'Kampanya, duyuru ya da yeni bir ürün mü var? Ekibe buradan yazın.'}</p>
        </div>
        {!open && <button type="button" className="btn btn-outline" onClick={() => { setOpen(true); setSent(false); }}><Plus /> Yeni istek</button>}
      </div>
      {open && (
        <form onSubmit={send} className="mt-4 flex flex-col gap-3">
          <label><span className="label">Ne istiyorsunuz?</span><input className="input" required autoFocus maxLength={160} placeholder="Örn. Hafta sonu indirimi duyurusu" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label><span className="label">Ayrıntılar (isteğe bağlı)</span><textarea className="input" rows={3} maxLength={3000} value={body} onChange={(event) => setBody(event.target.value)} /></label>
          <label className="max-w-60"><span className="label">İstenen gün (isteğe bağlı)</span><input type="date" className="input" value={date} onChange={(event) => setDate(event.target.value)} /></label>
          {error && <p className="text-[0.84rem] text-danger" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>{busy ? <Spinner /> : <Send />} Gönder</button>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Vazgeç</button>
          </div>
        </form>
      )}
      {requests.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {requests.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-4 pt-2.5 pb-2.5 text-[0.9rem]">
              <span className="min-w-0">
                <span className="block font-medium [overflow-wrap:anywhere]">{item.title}</span>
                <span className="block text-[0.8rem] text-ink-3">{[item.name, timeAgo(item.createdAt), item.date && `${item.date.split('-').reverse().join('.')} için`].filter(Boolean).join(' · ')}</span>
              </span>
              <span className={cx('flex-none rounded-full px-2.5 py-0.5 text-[0.78rem]', item.status === 'received' ? 'bg-sunken text-ink-2' : 'bg-ok-soft text-ok')}>{REQUEST_STATUS[item.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PasswordGate({ token, brand, onDone }: { token: string; brand: string | null; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await call(`/api/portal/${token}/giris`, { method: 'POST', body: JSON.stringify({ password }) });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Giriş yapılamadı.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid h-full place-items-center px-6">
      <form onSubmit={submit} className="w-full max-w-sm text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-ink-2"><LockKeyhole className="h-5 w-5" /></span>
        <h1 className="mt-5 text-[1.3rem] font-semibold">{brand ? `${brand} içerik portalı` : 'İçerik portalı'}</h1>
        <p className="mt-1.5 text-[0.93rem] text-ink-2">Ajansınızın size verdiği şifreyle girin.</p>
        <input type="password" className="input mt-6" autoFocus autoComplete="current-password" aria-label="Şifre" placeholder="Şifre" value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <p className="mt-2 text-[0.86rem] text-danger" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary mt-3 w-full" disabled={busy || !password}>
          {busy && <Spinner />} Gir
        </button>
      </form>
    </div>
  );
}

export function PortalPage({ token }: { token: string }) {
  const client = useQueryClient();
  const key = ['portal', token];
  const query = useQuery({ queryKey: key, queryFn: () => call<PortalView>(`/api/portal/${token}`), retry: false, staleTime: 30_000 });
  const nameKey = `bellek:portal-ad:${token}`;
  const [name, setName] = useState(() => readName(nameKey));
  const [filter, setFilter] = useState<Filter | null>(null);
  const update = (next: PortalView) => client.setQueryData(key, next);

  useEffect(() => {
    if (query.data) document.title = `${query.data.brand.name} · İçerik portalı`;
  }, [query.data]);

  if (query.isLoading) {
    return <div className="grid h-full place-items-center text-ink-3"><Spinner className="!h-5 !w-5" /></div>;
  }
  if (query.error instanceof PortalError && query.error.status === 401) {
    return <PasswordGate token={token} brand={null} onDone={() => void query.refetch()} />;
  }
  if (!query.data) {
    return (
      <div className="grid h-full place-items-center px-6">
        <div className="max-w-sm text-center">
          <Logo size={40} />
          <h1 className="mt-5 text-[1.2rem] font-semibold">Bu portal açılmıyor</h1>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{query.error instanceof Error ? query.error.message : ''} Ajansınızdan güncel bağlantıyı isteyin.</p>
        </div>
      </div>
    );
  }

  const data = query.data;
  const pending = data.posts.filter(waiting);
  const active = filter ?? (pending.length ? 'waiting' : 'planned');
  const shown = data.posts.filter((post) =>
    active === 'waiting' ? waiting(post) : active === 'planned' ? post.status !== 'published' : active === 'published' ? post.status === 'published' : true,
  );
  const ordered = active === 'published' ? [...shown].reverse() : shown;
  const months = new Map<string, PortalPost[]>();
  for (const post of ordered) {
    const at = new Date(post.scheduledAt ?? Date.now());
    const label = at.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    months.set(label, [...(months.get(label) ?? []), post]);
  }

  return (
    <div className="h-full overflow-y-auto bg-bg">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-[60rem] flex-wrap items-center gap-x-5 gap-y-3 px-6 py-6 max-md:px-4">
          {data.brand.logoUrl ? (
            <img src={data.brand.logoUrl} alt={`${data.brand.name} logosu`} className="h-12 max-w-[9rem] flex-none object-contain" />
          ) : (
            <span className="grid h-12 w-12 flex-none place-items-center rounded-2xl bg-sunken text-[1.1rem] font-semibold">{data.brand.name.slice(0, 1).toLocaleUpperCase('tr')}</span>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[1.45rem] font-semibold tracking-[-0.015em]">{data.brand.name}</h1>
            <p className="text-[0.9rem] text-ink-2">
              İçerik portalı · {pending.length ? `${pending.length} gönderi onayınızı bekliyor` : 'Onay bekleyen gönderi yok'}
            </p>
          </div>
          <label className="w-full max-w-[14rem] max-sm:max-w-none">
            <span className="sr-only">Adınız</span>
            <input
              className="input"
              placeholder="Adınız"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                try {
                  localStorage.setItem(nameKey, event.target.value);
                } catch {
                  // Saklanamazsa yalnızca bu sayfada kalır.
                }
              }}
            />
          </label>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[60rem] px-6 py-6 max-md:px-4">
        <Requests token={token} name={name} requests={data.requests} onChange={update} />
        <Segmented<Filter>
          size="sm"
          value={active}
          onChange={setFilter}
          options={[
            { value: 'waiting', label: `Onay bekleyen${pending.length ? ` (${pending.length})` : ''}` },
            { value: 'planned', label: 'Planlananlar' },
            { value: 'published', label: 'Yayınlananlar' },
            { value: 'all', label: 'Tümü' },
          ]}
        />
        {!ordered.length ? (
          <p className="py-16 text-center text-[0.95rem] text-ink-2">
            {active === 'waiting' ? 'Onayınızı bekleyen gönderi yok. Teşekkürler!' : 'Burada gösterilecek gönderi yok.'}
          </p>
        ) : (
          [...months.entries()].map(([label, posts]) => (
            <section key={label} className="mt-8">
              <h2 className="mb-3 text-[0.95rem] font-semibold text-ink-2 first-letter:uppercase">{label}</h2>
              <div className="flex flex-col gap-4">
                {posts.map((post) => <PostCard key={post.id} post={post} token={token} name={name} onChange={update} />)}
              </div>
            </section>
          ))
        )}
        <p className="mt-12 flex items-center gap-2 pb-8 text-[0.8rem] text-ink-3">
          <Logo size={16} /> Bellek ile hazırlandı. Bu sayfa yalnızca {data.brand.name} için paylaşılan gönderileri gösterir.
        </p>
      </main>
    </div>
  );
}
