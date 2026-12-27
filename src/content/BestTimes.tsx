import { Clock } from 'lucide-react';
import { useMemo } from 'react';
import { BEST_TIME_MIN, bestTimes, nextOccurrence, type BestTime } from '../../shared/bestTime.ts';
import type { Post } from '../../shared/types.ts';
import { dateTime } from '../lib/format.ts';
import { usePosts } from '../lib/queries.ts';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const label = (slot: BestTime) => `${DAYS[slot.weekday]} ${String(slot.hour).padStart(2, '0')}:00`;
const lift = (slot: BestTime) => `ortalamadan %${Math.round((slot.lift - 1) * 100)} fazla etkileşim`;

/** Gönderi editöründe tarih alanının altında: markanın geçmişine göre en iyi zamanlar. */
export function BestTimeChips({ post, onPick }: { post: Post; onPick: (iso: string) => void }) {
  const query = usePosts({ brand: post.brandId ?? undefined, status: 'published' });
  const slots = useMemo(() => (post.brandId ? bestTimes(query.data ?? [], post.platform) : []), [query.data, post.brandId, post.platform]);
  if (!slots.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[0.82rem] text-ink-3">
      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> En iyi zamanlar:</span>
      {slots.map((slot) => {
        const at = nextOccurrence(slot);
        return (
          <button key={label(slot)} type="button" className="chip" title={`${slot.posts} gönderiye göre ${lift(slot)}. ${dateTime(at.toISOString())} için ayarla.`} onClick={() => onPick(at.toISOString())}>
            {label(slot)}
          </button>
        );
      })}
    </div>
  );
}

/** Sonuçlar panosunda: seçili markanın en iyi paylaşım zamanları. */
export function BestTimesSection({ posts }: { posts: Post[] }) {
  const slots = useMemo(() => bestTimes(posts), [posts]);
  return (
    <section className="mt-9">
      <h2 className="mb-2 text-[1.02rem] font-semibold">En iyi paylaşım zamanları</h2>
      {slots.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {slots.map((slot) => (
            <li key={label(slot)} className="flex flex-wrap items-center justify-between gap-x-4 py-2.5 text-[0.92rem]">
              <span className="font-medium">{label(slot)}</span>
              <span className="text-ink-2">{lift(slot)} <span className="text-ink-3">· {slot.posts} gönderi</span></span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[0.9rem] text-ink-3">
          Belirgin bir zaman henüz çıkmadı. En az {BEST_TIME_MIN} ölçülmüş gönderi ve aynı gün ile saat diliminde birden fazla paylaşım gerekir.
        </p>
      )}
    </section>
  );
}
