import { ChartColumn, Download, FileBarChart, FileSpreadsheet, Lightbulb, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { PLATFORMS, getPlatform } from '../../shared/platforms.ts';
import type { MemorySuggestion, MetricsSync, Post, PostMetrics } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useCan } from '../lib/auth.ts';
import { compact, cx, shortDate } from '../lib/format.ts';
import { queryClient, useApp, usePosts } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { BestTimesSection } from './BestTimes.tsx';
import { toCsv } from '../../shared/csv.ts';
import { SuggestionDialog } from '../memory/SuggestionDialog.tsx';
import { Menu } from '../ui/Popover.tsx';
import { Empty, PageHeader, PageLoader, PlatformBadge, Segmented, Spinner } from '../ui/kit.tsx';

const RANGES = [
  { value: '30', label: '30 gün' },
  { value: '90', label: '90 gün' },
  { value: '365', label: '1 yıl' },
  { value: 'all', label: 'Tümü' },
];

const KEYS: (keyof PostMetrics)[] = ['reach', 'likes', 'comments', 'saves', 'shares', 'clicks'];

interface Measured {
  post: Post;
  at: Date;
  reach: number;
  engagement: number;
  /** Etkileşim ÷ erişim; erişim girilmediyse `null`. */
  rate: number | null;
}

function measure(post: Post): Measured | null {
  const m = post.data.metrics ?? {};
  if (!KEYS.some((key) => typeof m[key] === 'number')) return null;
  const reach = m.reach ?? 0;
  const engagement = (m.likes ?? 0) + (m.comments ?? 0) + (m.saves ?? 0) + (m.shares ?? 0);
  return { post, at: new Date(post.scheduledAt ?? post.updatedAt), reach, engagement, rate: reach > 0 ? engagement / reach : null };
}

function percent(value: number | null): string {
  if (value === null) return '—';
  return `%${(value * 100).toLocaleString('tr-TR', { maximumFractionDigits: value < 0.1 ? 1 : 0 })}`;
}

function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Ekrandaki süzgece (süre, marka) uyan, sonucu girilmiş gönderiler; gönderi başına bir satır. */
function downloadResults(measured: Measured[], brandName: (id: string | null) => string, delimiter: ',' | ';' = ','): void {
  const header = ['tarih', 'platform', 'marka', 'başlık', 'erişim', 'beğeni', 'yorum', 'kaydetme', 'paylaşım', 'tıklama', 'etkileşim', 'etkileşim oranı'];
  const rows = [...measured]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(({ post, at, engagement, rate }) => {
      const m = post.data.metrics ?? {};
      return [
        localDate(at), getPlatform(post.platform).label, brandName(post.brandId), post.title || post.caption.slice(0, 80),
        m.reach ?? '', m.likes ?? '', m.comments ?? '', m.saves ?? '', m.shares ?? '', m.clicks ?? '', engagement, rate === null ? '' : percent(rate),
      ];
    });
  const blob = new Blob([toCsv([header, ...rows], delimiter)], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `sonuclar-${localDate(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Haftanın pazartesisi, yerel saat. */
function weekStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-sunken px-4 py-3.5">
      <p className="text-[0.8rem] text-ink-3">{label}</p>
      <p className="mt-0.5 text-[1.6rem] leading-tight font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-[0.78rem] text-ink-3">{hint}</p>}
    </div>
  );
}

/** Haftalık erişim: tek seri, tek renk; çubukların üstüne gelince haftanın ayrıntısı çıkar. */
function WeeklyReach({ weeks }: { weeks: { start: Date; reach: number; posts: number; engagement: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...weeks.map((week) => week.reach), 1);
  const height = 160;
  const active = hover !== null ? weeks[hover] : null;
  return (
    <figure>
      <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {/* Yalnızca taban ve en yüksek değer çizgisi: ızgara arka planda kalır. */}
        <div className="absolute inset-x-0 bottom-0 border-t border-line-strong" />
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <span className="absolute top-0 right-0 -translate-y-full pb-0.5 text-[0.74rem] text-ink-3 tabular-nums">{compact(max)}</span>
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {weeks.map((week, index) => (
            <button
              key={week.start.toISOString()}
              type="button"
              className="group relative flex h-full flex-1 items-end focus:outline-none"
              aria-label={`${shortDate(week.start.toISOString())} haftası: ${week.reach.toLocaleString('tr-TR')} erişim, ${week.posts} gönderi`}
              onMouseEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
            >
              <span
                className={cx('block w-full rounded-t-[4px] transition-colors', hover === index ? 'bg-accent' : 'bg-ink/80 group-focus-visible:bg-accent')}
                style={{ height: `${Math.max((week.reach / max) * 100, week.reach ? 2 : 0)}%` }}
              />
            </button>
          ))}
        </div>
        {active && (
          <div
            className="pop pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full px-3 py-2 text-[0.8rem] whitespace-nowrap"
            style={{ left: `${((hover! + 0.5) / weeks.length) * 100}%`, top: `${height - (active.reach / max) * height - 6}px` }}
          >
            <p className="font-semibold">{shortDate(active.start.toISOString())} haftası</p>
            <p className="text-ink-2 tabular-nums">{active.reach.toLocaleString('tr-TR')} erişim · {active.engagement.toLocaleString('tr-TR')} etkileşim</p>
            <p className="text-ink-3">{active.posts} gönderi</p>
          </div>
        )}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-[0.74rem] text-ink-3">
        <span>{shortDate(weeks[0].start.toISOString())}</span>
        <span>{shortDate(weeks[weeks.length - 1].start.toISOString())}</span>
      </figcaption>
    </figure>
  );
}

/** Girilen yayın sonuçlarının özeti: platform, marka ve hafta bazında. */
export default function ResultsPage() {
  const app = useApp();
  // Dersler hafızaya kaydedilir: hem üretim hem hafızaya yazma yetkisi gerekir.
  const canGenerate = useCan('studio.generate');
  const canRemember = useCan('memory.edit');
  const canLearn = canGenerate && canRemember && app.models.some((m) => m.model.kind === 'text');
  const [range, setRange] = useState('90');
  // Marka sayfasından gelen bağlantı (?marka=) o markayla açılır.
  const [brand, setBrand] = useState(() => new URLSearchParams(window.location.search).get('marka') ?? '');
  const [learning, setLearning] = useState(false);
  const [suggestions, setSuggestions] = useState<MemorySuggestion[] | null>(null);
  // Yalnızca yayınlananlar: gelecekteki taslaklar liste sınırını doldurup eski sonuçları dışarıda bırakmasın.
  const posts = usePosts({ brand: brand || undefined, status: 'published' });
  const brands = app.entities.filter((entity) => entity.type === 'brand');

  const view = useMemo(() => {
    const since = range === 'all' ? null : new Date(Date.now() - Number(range) * 86400000);
    const all = (posts.data ?? []).filter((post) => !since || new Date(post.scheduledAt ?? post.updatedAt) >= since);
    const measured = all.map(measure).filter((item): item is Measured => !!item);
    const unmeasured = all.filter((post) => !measure(post));
    const reach = measured.reduce((sum, item) => sum + item.reach, 0);
    const engagement = measured.reduce((sum, item) => sum + item.engagement, 0);
    const withReach = measured.filter((item) => item.reach > 0);
    const rate = withReach.length ? withReach.reduce((sum, item) => sum + item.engagement, 0) / withReach.reduce((sum, item) => sum + item.reach, 0) : null;

    const byWeek = new Map<number, { start: Date; reach: number; posts: number; engagement: number }>();
    for (const item of measured) {
      const start = weekStart(item.at);
      const entry = byWeek.get(start.getTime()) ?? { start, reach: 0, posts: 0, engagement: 0 };
      entry.reach += item.reach;
      entry.engagement += item.engagement;
      entry.posts++;
      byWeek.set(start.getTime(), entry);
    }
    // Boş haftalar da çizilir ki boşluklar görünsün; en fazla son 26 hafta.
    const weeks: { start: Date; reach: number; posts: number; engagement: number }[] = [];
    if (byWeek.size) {
      const first = Math.min(...byWeek.keys());
      const last = Math.max(...byWeek.keys());
      for (let t = new Date(first); t.getTime() <= last; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 7)) {
        weeks.push(byWeek.get(weekStart(t).getTime()) ?? { start: weekStart(t), reach: 0, posts: 0, engagement: 0 });
      }
    }

    const platforms = PLATFORMS.map((platform) => {
      const items = measured.filter((item) => item.post.platform === platform.id);
      const r = items.reduce((sum, item) => sum + item.reach, 0);
      const e = items.reduce((sum, item) => sum + item.engagement, 0);
      return { platform, posts: items.length, reach: r, engagement: e, rate: r > 0 ? e / r : null };
    }).filter((row) => row.posts > 0);

    const top = [...withReach].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).slice(0, 5);
    return { measured, unmeasured, reach, engagement, rate, weeks: weeks.slice(-26), platforms, top };
  }, [posts.data, range]);

  const learn = async () => {
    setLearning(true);
    const found = await attempt(() => api.post<MemorySuggestion[]>('/api/posts/insights', { brandId: brand || null }));
    setLearning(false);
    if (found) setSuggestions(found);
  };

  const [syncing, setSyncing] = useState(false);
  const canEdit = useCan('content.edit');
  const sync = async () => {
    setSyncing(true);
    const result = await attempt(() => api.post<MetricsSync>('/api/posts/sync-metrics', { brandId: brand || null }));
    setSyncing(false);
    if (!result) return;
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    if (result.failed.length) toast(result.failed.join(' · '), 'error');
    else toast(result.updated ? `${result.updated} gönderinin sayıları güncellendi${result.linked ? `, ${result.linked} gönderi Instagram’daki karşılığına bağlandı` : ''}.` : 'Sayılar zaten güncel.', 'ok');
  };

  const brandName = (id: string | null) => brands.find((item) => item.id === id)?.name ?? '';
  const bestRate = Math.max(...view.platforms.map((row) => row.rate ?? 0), 0.0001);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Sonuçlar"
        subtitle="Yayınlanan gönderilere girdiğiniz erişim, beğeni, yorum, kaydetme ve paylaşım sayılarının özeti."
        actions={
          <>
            {app.app.instagram && canEdit && (
              <button type="button" className="btn btn-outline" title="Son 60 günün Instagram gönderileri; ayrıca günde bir kendiliğinden güncellenir" disabled={syncing} onClick={() => void sync()}>
                {syncing ? <Spinner /> : <RefreshCw />} Instagram’dan güncelle
              </button>
            )}
            {view.measured.length > 0 && (
              <Menu
                trigger={(props) => (
                  <button type="button" className="btn btn-outline" title="Seçili süre ve markadaki, sonucu girilmiş gönderiler" {...props}>
                    <Download /> İndir
                  </button>
                )}
                items={[
                  { label: 'Excel için (Türkçe)', icon: <FileSpreadsheet />, onSelect: () => downloadResults(view.measured, brandName, ';') },
                  { label: 'CSV (Google E-Tablolar ve diğerleri)', icon: <Download />, onSelect: () => downloadResults(view.measured, brandName) },
                ]}
              />
            )}
            {canLearn && view.measured.length >= 3 && (
              <button type="button" className="btn btn-outline" disabled={learning} onClick={() => void learn()}>
                {learning ? <Spinner /> : <Lightbulb />} Ders çıkar
              </button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2.5 pb-3.5">
          <Segmented size="sm" value={range} onChange={setRange} options={RANGES} />
          {brands.length > 0 && (
            <select className="input !h-8 !w-auto max-w-52 !text-[0.86rem]" value={brand} onChange={(event) => setBrand(event.target.value)} aria-label="Markaya göre süz">
              <option value="">Tüm markalar</option>
              {brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          {brand && (
            <Link to={`/hafiza/${brand}/rapor`} className="btn btn-outline btn-sm !h-8" title="Seçili markanın aylık müşteri raporu">
              <FileBarChart /> Aylık rapor
            </Link>
          )}
        </div>
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[64rem] px-6 py-6 max-md:px-4">
          {posts.isLoading ? (
            <PageLoader />
          ) : !view.measured.length ? (
            <Empty
              icon={<ChartColumn />}
              title="Bu aralıkta ölçülmüş gönderi yok"
              body="Bir gönderiyi “Yayınlandı” yapın ve gönderi editöründeki “Sonuçlar” bölümüne platformun istatistik ekranındaki sayıları girin. Birkaç gönderi birikince burada neyin işe yaradığı görünür."
              action={view.unmeasured.length > 0 && <Link to="/icerik" className="btn btn-outline">{view.unmeasured.length} yayına sonuç girin</Link>}
            />
          ) : (
            <>
              <div className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
                <Tile label="Ölçülen gönderi" value={String(view.measured.length)} hint={view.unmeasured.length ? `${view.unmeasured.length} yayının sonucu girilmedi` : undefined} />
                <Tile label="Toplam erişim" value={compact(view.reach)} />
                <Tile label="Toplam etkileşim" value={compact(view.engagement)} hint="beğeni + yorum + kaydetme + paylaşım" />
                <Tile label="Etkileşim oranı" value={percent(view.rate)} hint="etkileşim ÷ erişim" />
              </div>

              {view.weeks.length > 1 && (
                <section className="mt-9">
                  <h2 className="mb-5 text-[1.02rem] font-semibold">Haftalık erişim</h2>
                  <WeeklyReach weeks={view.weeks} />
                </section>
              )}

              <section className="mt-9">
                <h2 className="mb-2 text-[1.02rem] font-semibold">Platformlara göre</h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] border-collapse text-[0.9rem]">
                    <thead>
                      <tr className="border-b border-line text-left text-[0.8rem] text-ink-3">
                        <th className="py-2 pr-4 font-medium">Platform</th>
                        <th className="py-2 pr-4 text-right font-medium">Gönderi</th>
                        <th className="py-2 pr-4 text-right font-medium">Erişim</th>
                        <th className="py-2 pr-4 text-right font-medium">Etkileşim</th>
                        <th className="w-[34%] py-2 font-medium">Etkileşim oranı</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.platforms.map((row) => (
                        <tr key={row.platform.id} className="border-b border-line">
                          <td className="py-2.5 pr-4"><span className="flex items-center gap-2"><PlatformBadge platform={row.platform.id} /> {row.platform.label}</span></td>
                          <td className="py-2.5 pr-4 text-right tabular-nums">{row.posts}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums">{row.reach.toLocaleString('tr-TR')}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums">{row.engagement.toLocaleString('tr-TR')}</td>
                          <td className="py-2.5">
                            <span className="flex items-center gap-2">
                              <span className="h-2 flex-1 overflow-hidden rounded-full bg-sunken">
                                <span className="block h-full rounded-full bg-ink/80" style={{ width: `${((row.rate ?? 0) / bestRate) * 100}%` }} />
                              </span>
                              <span className="w-12 text-right tabular-nums">{percent(row.rate)}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {brand && <BestTimesSection posts={posts.data ?? []} />}

              {view.top.length > 0 && (
                <section className="mt-9">
                  <h2 className="mb-2 text-[1.02rem] font-semibold">En çok etkileşim alanlar</h2>
                  <ol className="divide-y divide-line border-y border-line">
                    {view.top.map((item, index) => (
                      <li key={item.post.id}>
                        <Link to={`/icerik/${item.post.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-sunken">
                          <span className="w-5 text-center text-[0.85rem] text-ink-3 tabular-nums">{index + 1}</span>
                          <PlatformBadge platform={item.post.platform} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{item.post.title || item.post.caption.slice(0, 60) || 'Adsız gönderi'}</span>
                            <span className="block text-[0.8rem] text-ink-3">{getPlatform(item.post.platform).label} · {shortDate(item.at.toISOString())} · {item.reach.toLocaleString('tr-TR')} erişim</span>
                          </span>
                          <span className="text-[0.95rem] font-semibold tabular-nums">{percent(item.rate)}</span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}
        </div>
      </div>
      <SuggestionDialog
        suggestions={suggestions}
        onClose={() => setSuggestions(null)}
        title="Sonuçlardan çıkan dersler"
        description="Girdiğiniz sonuçlara göre işe yarayan ve yaramayan örüntüler. İşaretledikleriniz hafızaya eklenir ve sonraki gönderilerde dikkate alınır."
        entityId={brand || null}
      />
    </div>
  );
}
