import { Bug, ChevronRight, Sparkles, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CHANGELOG, CHANGE_KIND_LABEL, type ChangeKind } from '../../shared/changelog.ts';
import { markChangesSeen } from '../lib/changes.ts';
import { cx } from '../lib/format.ts';
import { PageHeader, Segmented } from '../ui/kit.tsx';

const KIND_STYLE: Record<ChangeKind, { icon: typeof Sparkles; tone: string }> = {
  new: { icon: Sparkles, tone: 'bg-accent-soft text-accent-text' },
  improved: { icon: Wrench, tone: 'bg-sunken text-ink-2' },
  fixed: { icon: Bug, tone: 'bg-ok-soft text-ok' },
};

const ORDER: ChangeKind[] = ['new', 'improved', 'fixed'];

type Filter = 'all' | ChangeKind;

/** Madde çapası; aynı başlık sonraki bir sürümde yinelenirse karışmasın diye sürüme bağlıdır. */
function anchor(entryId: string, title: string): string {
  return `${entryId}-${title.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}

/** Uzun açıklama üç satırda kesilir; “Devamını oku” ile açılır. */
function Body({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 260;
  return (
    <>
      <p className={cx('mt-0.5 text-[0.92rem] leading-relaxed text-ink-2', long && !open && 'line-clamp-3')}>{text}</p>
      {long && (
        <button type="button" className="mt-1 text-[0.86rem] font-medium text-accent-text hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Kısalt' : 'Devamını oku'}
        </button>
      )}
    </>
  );
}

function longDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function WhatsNewPage() {
  // Sayfaya bakan, oradaki her şeyi görmüş sayılır.
  useEffect(() => markChangesSeen(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const all = CHANGELOG.flatMap((entry) => entry.items);
  const count = (kind: ChangeKind) => all.filter((item) => item.kind === kind).length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Yenilikler" subtitle="Bellek'te neyin değiştiği, en yenisi en üstte.">
        <div className="pb-3.5">
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `Tümü · ${all.length}` },
              ...ORDER.filter((kind) => count(kind) > 0).map((kind) => ({ value: kind, label: `${CHANGE_KIND_LABEL[kind]} · ${count(kind)}` })),
            ]}
          />
        </div>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[46rem] px-6 py-7 max-md:px-4">
          {CHANGELOG.filter((entry) => filter === 'all' || entry.items.some((item) => item.kind === filter)).map((entry) => (
            <article key={entry.id} className="mb-12">
              <p className="text-[0.82rem] font-medium text-ink-3">{longDate(entry.date)}</p>
              <h2 className="mt-1 text-[1.3rem] leading-tight font-semibold tracking-[-0.01em]">{entry.title}</h2>
              {entry.summary && <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">{entry.summary}</p>}
              {filter === 'all' && entry.items.filter((item) => item.kind === 'new').length > 3 && (
                <nav aria-label="Yeni özellikler bir bakışta" className="mt-5 rounded-xl bg-sunken px-4 py-3.5">
                  <p className="mb-2 text-[0.8rem] font-semibold tracking-wide text-ink-3 uppercase">Bir bakışta</p>
                  <ul className="grid gap-x-5 gap-y-1 text-[0.9rem] sm:grid-cols-2">
                    {entry.items.filter((item) => item.kind === 'new').map((item) => (
                      <li key={item.title} className="min-w-0 truncate">
                        <a href={`#${anchor(entry.id, item.title)}`} className="text-ink hover:text-accent-text hover:underline">{item.title}</a>
                      </li>
                    ))}
                  </ul>
                </nav>
              )}
              {ORDER.filter((kind) => filter === 'all' || filter === kind).map((kind) => {
                const items = entry.items.filter((item) => item.kind === kind);
                if (!items.length) return null;
                const style = KIND_STYLE[kind];
                return (
                  <section key={kind} className="mt-6">
                    <h3 className="mb-2 text-[0.8rem] font-semibold tracking-wide text-ink-3 uppercase">
                      {CHANGE_KIND_LABEL[kind]} · {items.length}
                    </h3>
                    <ul className="divide-y divide-line border-y border-line">
                      {items.map((item) => (
                        <li key={item.title} id={anchor(entry.id, item.title)} className="flex scroll-mt-4 gap-3 py-3.5">
                          <span className={cx('mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-lg', style.tone)}>
                            <style.icon className="h-[15px] w-[15px]" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-medium">{item.title}</p>
                            <Body text={item.body} />
                            {item.link && (
                              <Link to={item.link} className="mt-1.5 inline-flex items-center gap-0.5 text-[0.88rem] font-medium text-accent-text hover:underline">
                                Aç <ChevronRight className="h-3.5 w-3.5" />
                              </Link>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
