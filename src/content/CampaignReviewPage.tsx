import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquareWarning } from 'lucide-react';
import { useState } from 'react';
import type { CampaignReviewView, ReviewView } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { Logo, Spinner } from '../ui/kit.tsx';
import { ReviewGone, ReviewItem } from './ReviewPage.tsx';

/**
 * Müşterinin bir kampanyanın bütün gönderilerini tek bağlantıdan gördüğü onay sayfası.
 * Her gönderi kendi kararını taşır; ad bir kez yazılır, hepsinde kullanılır.
 */
export function CampaignReviewPage({ token }: { token: string }) {
  const client = useQueryClient();
  const key = ['campaign-review', token];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<CampaignReviewView>(`/api/review/kampanya/${token}`), retry: false, staleTime: Infinity });
  const [reviewer, setReviewer] = useState('');

  if (query.isLoading) {
    return (
      <div className="grid h-full place-items-center text-ink-3">
        <Spinner className="!h-5 !w-5" />
      </div>
    );
  }
  if (!query.data) return <ReviewGone error={query.error} />;

  const data = query.data;
  const approved = data.items.filter((item) => item.view.review.status === 'approved').length;
  const changes = data.items.filter((item) => item.view.review.status === 'changes').length;
  const waiting = data.items.length - approved - changes;

  const update = (postId: string, next: ReviewView) =>
    client.setQueryData<CampaignReviewView>(key, (current) =>
      current ? { ...current, items: current.items.map((item) => (item.postId === postId ? { ...item, view: next } : item)) } : current,
    );

  return (
    <div className="h-full overflow-y-auto">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[62rem] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3.5 max-md:px-4">
          <div className="min-w-0 flex-1">
            <p className="text-[0.82rem] text-ink-3">{data.brandName ? `${data.brandName} · kampanya onayı` : 'Kampanya onayı'}</p>
            <h1 className="truncate text-[1.25rem] font-semibold tracking-[-0.01em]">{data.title}</h1>
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.86rem]" aria-live="polite">
            <span className="inline-flex items-center gap-1 text-ok"><Check className="h-3.5 w-3.5" /> {approved} onaylandı</span>
            {changes > 0 && <span className="inline-flex items-center gap-1 text-warn"><MessageSquareWarning className="h-3.5 w-3.5" /> {changes} düzeltme</span>}
            <span className={cx(waiting ? 'font-medium text-ink' : 'text-ink-3')}>{waiting ? `${waiting} gönderi bekliyor` : 'Hepsine yanıt verildi'}</span>
          </p>
        </div>
      </header>
      <div className="mx-auto w-full max-w-[62rem] px-6 max-md:px-4">
        <p className="mt-6 max-w-[40rem] text-[0.95rem] leading-relaxed text-ink-2">
          Bu kampanyadaki {data.items.length} gönderiyi tek tek inceleyin. Uygun olanları onaylayın, değişmesini istediklerinize kısa bir not yazın; yanıtınız ekibe hemen ulaşır.
        </p>
        <label className="mt-4 block max-w-xs">
          <span className="label">Adınız</span>
          <input className="input" placeholder="Kimin yanıtladığı görünsün" autoComplete="name" value={reviewer} onChange={(event) => setReviewer(event.target.value)} maxLength={80} />
        </label>
        {data.items.map((item, index) => (
          <section key={item.postId} className="border-b border-line py-10 last:border-0" aria-label={`${index + 1}. gönderi`}>
            <p className="mb-4 text-[0.8rem] font-semibold tracking-wide text-ink-3 uppercase">{index + 1} / {data.items.length}</p>
            <ReviewItem decideUrl={`/api/review/kampanya/${token}/${item.postId}`} view={item.view} onChange={(next) => update(item.postId, next)} reviewer={reviewer} onReviewer={setReviewer} note={null} askName={false} />
          </section>
        ))}
        <p className="flex items-center gap-2 pb-10 text-[0.8rem] text-ink-3">
          <Logo size={16} /> Bellek ile hazırlandı. Bu sayfa yalnızca bu kampanyanın gönderilerini gösterir.
        </p>
      </div>
    </div>
  );
}
