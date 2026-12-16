import { ArrowLeft, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { getPlatform } from '../../shared/platforms.ts';
import { buildMonthlyReport, change, isMonth, monthKey, monthLabel, shiftMonth, type ReportPost } from '../../shared/report.ts';
import type { EntityDetail } from '../../shared/types.ts';
import { useApp, useEntity, usePosts } from '../lib/queries.ts';
import { PageLoader } from '../ui/kit.tsx';

/*
  Aylık müşteri raporu: bir markanın bir aydaki yayınları, sonuçları ve gelecek ayın planı.
  Marka kılavuzu gibi kabuğun dışında, beyaz ve yazdırılabilir bir sayfadır; “PDF olarak kaydet”
  ile müşteriye gönderilir. Ajansın notu bu tarayıcıda saklanır ve rapora basılır.
*/

const number = (value: number) => value.toLocaleString('tr-TR');

function percent(value: number | null): string {
  if (value === null) return '—';
  return `%${(value * 100).toLocaleString('tr-TR', { maximumFractionDigits: value < 0.1 ? 1 : 0 })}`;
}

function Delta({ current, previous }: { current: number; previous: number }) {
  const ratio = change(current, previous);
  if (ratio === null) return <span className="text-black/40">geçen ay veri yok</span>;
  const up = ratio >= 0;
  return (
    <span className={up ? 'text-[#1d7a45]' : 'text-[#b3261e]'}>
      {up ? '▲' : '▼'} %{Math.abs(Math.round(ratio * 100))} <span className="text-black/45">geçen aya göre</span>
    </span>
  );
}

function Kpi({ label, value, current, previous }: { label: string; value: string; current?: number; previous?: number }) {
  return (
    <div className="break-inside-avoid rounded-xl border border-black/10 p-4">
      <p className="text-[0.8rem] text-black/55">{label}</p>
      <p className="mt-1 text-[1.9rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      {current !== undefined && previous !== undefined && <p className="mt-2 text-[0.78rem] tabular-nums"><Delta current={current} previous={previous} /></p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 break-inside-avoid">
      <h2 className="mb-3 border-b border-black/10 pb-2 text-[1.05rem] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function TopPost({ item }: { item: ReportPost }) {
  const image = item.post.assets.find((asset) => asset.kind === 'image');
  return (
    <div className="flex break-inside-avoid gap-4 rounded-xl border border-black/10 p-3">
      {image ? (
        <img src={image.thumbUrl || image.url} alt="" className="h-24 w-24 flex-none rounded-lg object-cover" />
      ) : (
        <span className="grid h-24 w-24 flex-none place-items-center rounded-lg bg-black/5 text-[0.75rem] text-black/40">görsel yok</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[0.78rem] text-black/50">
          {getPlatform(item.post.platform).label} · {item.at.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}
        </p>
        <p className="mt-0.5 font-semibold">{item.post.title || 'Adsız gönderi'}</p>
        <p className="mt-1 line-clamp-2 text-[0.88rem] leading-snug text-black/65">{item.post.caption}</p>
        <p className="mt-1.5 text-[0.82rem] tabular-nums">
          {number(item.reach)} erişim · {number(item.engagement)} etkileşim · {percent(item.rate)}
        </p>
      </div>
    </div>
  );
}

function readNote(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function Report({ entity, month }: { entity: EntityDetail; month: string }) {
  const app = useApp();
  const posts = usePosts({ brand: entity.id });
  const report = useMemo(() => buildMonthlyReport(posts.data ?? [], month), [posts.data, month]);
  const noteKey = `bellek:rapor-notu:${entity.id}:${month}`;
  const [note, setNote] = useState(() => readNote(noteKey));
  useEffect(() => setNote(readNote(noteKey)), [noteKey]);
  const logo = entity.assets.find((asset) => asset.role === 'logo');
  const t = report.totals;
  const p = report.previous;

  if (posts.isLoading) return <PageLoader />;

  return (
    <article className="mx-auto max-w-[52rem] px-10 py-12 max-sm:px-5">
      <header className="flex flex-wrap items-center gap-6 border-b border-black/10 pb-8">
        {logo ? (
          <img src={logo.url} alt={`${entity.name} logosu`} className="h-16 max-w-[12rem] object-contain" />
        ) : entity.avatarUrl ? (
          <img src={entity.avatarUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="text-[2.2rem] leading-tight font-semibold tracking-[-0.02em]">{entity.name}</h1>
          <p className="mt-1 text-[1.05rem] text-black/65">{report.label} sosyal medya raporu</p>
        </div>
        <p className="text-right text-[0.82rem] leading-relaxed text-black/50">
          Hazırlayan: {app.team.name || 'Ajans'}
          <br />
          {new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </header>

      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Yayınlanan gönderi" value={number(t.posts)} current={t.posts} previous={p.posts} />
        <Kpi label="Toplam erişim" value={number(t.reach)} current={t.reach} previous={p.reach} />
        <Kpi label="Toplam etkileşim" value={number(t.engagement)} current={t.engagement} previous={p.engagement} />
        <Kpi label="Etkileşim oranı" value={percent(t.rate)} />
      </div>
      {t.posts > t.measured && (
        <p className="mt-2 text-[0.8rem] text-black/50">{t.posts - t.measured} gönderinin sonuçları henüz girilmedi; toplamlara katılmadı.</p>
      )}
      {t.measured > 0 && (
        <p className="mt-3 text-[0.88rem] text-black/65 tabular-nums">
          {number(t.likes)} beğeni · {number(t.comments)} yorum · {number(t.saves)} kaydetme · {number(t.shares)} paylaşım{t.clicks ? ` · ${number(t.clicks)} tıklama` : ''}
        </p>
      )}

      {report.top.length > 0 && (
        <Section title="Öne çıkanlar">
          <div className="flex flex-col gap-3">
            {report.top.map((item) => <TopPost key={item.post.id} item={item} />)}
          </div>
        </Section>
      )}

      {report.platforms.length > 1 && (
        <Section title="Platformlara göre">
          <table className="w-full text-[0.9rem]">
            <thead>
              <tr className="text-left text-[0.78rem] text-black/50">
                <th className="py-1.5 pr-4 font-medium">Platform</th>
                <th className="py-1.5 pr-4 text-right font-medium">Gönderi</th>
                <th className="py-1.5 pr-4 text-right font-medium">Erişim</th>
                <th className="py-1.5 pr-4 text-right font-medium">Etkileşim</th>
                <th className="py-1.5 text-right font-medium">Oran</th>
              </tr>
            </thead>
            <tbody>
              {report.platforms.map((row) => (
                <tr key={row.platform} className="border-t border-black/10 tabular-nums">
                  <td className="py-2 pr-4">{getPlatform(row.platform).label}</td>
                  <td className="py-2 pr-4 text-right">{row.posts}</td>
                  <td className="py-2 pr-4 text-right">{number(row.reach)}</td>
                  <td className="py-2 pr-4 text-right">{number(row.engagement)}</td>
                  <td className="py-2 text-right">{percent(row.rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title={`${report.label} içinde yayınlananlar`}>
        {report.published.length ? (
          <table className="w-full text-[0.88rem]">
            <tbody>
              {report.published.map((item) => (
                <tr key={item.post.id} className="border-t border-black/10 first:border-0">
                  <td className="py-2 pr-3 whitespace-nowrap text-black/55 tabular-nums">{item.at.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' })}</td>
                  <td className="py-2 pr-3 whitespace-nowrap text-black/55">{getPlatform(item.post.platform).short}</td>
                  <td className="py-2 pr-3">{item.post.title || item.post.caption.slice(0, 60) || 'Adsız gönderi'}</td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">
                    {item.measured ? `${number(item.reach)} erişim · ${number(item.engagement)} etkileşim` : <span className="text-black/40">sonuç girilmedi</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[0.92rem] text-black/55">Bu ay “Yayınlandı” olarak işaretlenmiş gönderi yok.</p>
        )}
        {(report.reviews.approved > 0 || report.reviews.changes > 0) && (
          <p className="mt-3 text-[0.85rem] text-black/60">
            Onay: {report.reviews.approved} gönderi onaylandı{report.reviews.changes ? `, ${report.reviews.changes} gönderide düzeltme istendi` : ''}.
          </p>
        )}
      </Section>

      <Section title="Notlar">
        <textarea
          className="w-full resize-y rounded-xl border border-black/15 bg-white p-3 text-[0.95rem] leading-relaxed print:hidden"
          rows={4}
          placeholder="Bu ayın değerlendirmesi, öğrendiklerimiz, gelecek ay için önerimiz… (Bu not yazdırılır; yalnızca bu tarayıcıda saklanır.)"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            try {
              localStorage.setItem(noteKey, event.target.value);
            } catch {
              // Saklanamazsa yalnızca bu sayfada kalır.
            }
          }}
        />
        {note.trim() ? (
          <p className="hidden text-[0.95rem] leading-relaxed whitespace-pre-wrap print:block">{note}</p>
        ) : (
          <p className="hidden text-[0.9rem] text-black/45 print:block">—</p>
        )}
      </Section>

      <Section title={`${shiftMonth(month, 1) === monthKey(new Date()) ? 'Bu ay' : 'Gelecek ay'} için planlananlar`}>
        {report.next.length ? (
          <ul className="flex flex-col gap-1.5 text-[0.9rem]">
            {report.next.map((post) => (
              <li key={post.id} className="flex gap-3">
                <span className="w-24 flex-none text-black/55 tabular-nums">
                  {new Date(post.scheduledAt!).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}
                </span>
                <span className="w-24 flex-none text-black/55">{getPlatform(post.platform).label}</span>
                <span className="min-w-0 flex-1">{post.title || post.caption.slice(0, 70) || 'Adsız gönderi'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.92rem] text-black/55">Henüz tarih verilmiş gönderi yok.</p>
        )}
      </Section>

      <footer className="mt-12 border-t border-black/10 pt-4 text-[0.75rem] text-black/40">Bellek ile hazırlandı.</footer>
    </article>
  );
}

/** `/hafiza/:id/rapor?ay=2026-11` — varsayılan, geçen ay. */
export default function MonthlyReportPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const query = useEntity(id);
  const entity = query.data;
  const month = isMonth(params.get('ay')) ? params.get('ay')! : shiftMonth(monthKey(new Date()), -1);
  const setMonth = (next: string) => setParams({ ay: next }, { replace: true });
  const current = monthKey(new Date());

  useEffect(() => {
    if (entity) document.title = `${entity.name} · ${monthLabel(month)} raporu`;
    return () => {
      document.title = 'Bellek';
    };
  }, [entity, month]);

  if (query.isLoading) return <PageLoader />;
  if (!entity || entity.deletedAt || entity.type !== 'brand') {
    return <p className="p-10 text-center text-ink-2">Marka bulunamadı. <Link to="/hafiza" className="underline">Hafızaya dön</Link></p>;
  }

  return (
    <div className="brand-guide min-h-dvh overflow-y-auto bg-white text-[#111]">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-black/10 bg-white/90 px-4 py-2.5 backdrop-blur print:hidden">
        <Link to={`/hafiza/${entity.id}`} className="btn btn-ghost btn-sm !text-[#111]">
          <ArrowLeft /> {entity.name}
        </Link>
        <span className="flex-1" />
        <span className="flex items-center gap-1">
          <button type="button" className="btn btn-ghost btn-icon btn-sm !text-[#111]" aria-label="Önceki ay" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft />
          </button>
          <input
            type="month"
            className="input !h-8 !w-auto !border-black/15 !bg-white !text-[0.88rem] !text-[#111]"
            aria-label="Ay"
            value={month}
            max={current}
            onChange={(event) => isMonth(event.target.value) && setMonth(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm !text-[#111]"
            aria-label="Sonraki ay"
            disabled={month >= current}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight />
          </button>
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <Printer /> Yazdır ya da PDF kaydet
        </button>
      </div>
      <Report entity={entity} month={month} />
    </div>
  );
}
