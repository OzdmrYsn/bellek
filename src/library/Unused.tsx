import { useQuery } from '@tanstack/react-query';
import { MessageSquare, PackageOpen, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UnusedReport } from '../../shared/types.ts';
import { api, qs } from '../lib/api.ts';
import { bytes, cx, shortDate } from '../lib/format.ts';
import { queryClient, refreshApp } from '../lib/queries.ts';
import { attempt, toast, useUI } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Empty, Notice, Spinner } from '../ui/kit.tsx';

function refreshLibrary(): void {
  void queryClient.invalidateQueries({ queryKey: ['assets'] });
  void queryClient.invalidateQueries({ queryKey: ['unused'] });
  void refreshApp();
}

/** Sunucu her dosyayı taşımadan hemen önce yeniden denetler; bu arada kullanılmaya başlananlar atlanır. */
async function trashUnused(ids: string[], includeChat: boolean): Promise<boolean> {
  const result = await attempt(() => api.post<{ ids: string[]; skipped: number }>('/api/assets/unused/trash', { ids, sohbet: includeChat }));
  if (!result) return false;
  refreshLibrary();
  const moved = result.ids;
  const skipped = result.skipped ? ` ${result.skipped} dosya bu arada kullanıldığı ya da favoriye alındığı için atlandı.` : '';
  if (!moved.length) {
    toast(`Hiçbir dosya taşınmadı.${skipped}`, 'info');
    return true;
  }
  toast(`${moved.length} dosya çöp kutusuna taşındı.${skipped}`, 'info', {
    label: 'Geri al',
    run: () =>
      void attempt(() => api.post('/api/assets/bulk', { ids: moved, action: 'restore' }), 'Geri alındı.').then((restored) => {
        if (restored) refreshLibrary();
      }),
  });
  return true;
}

const AGES: { days: number; label: string }[] = [
  { days: 7, label: '1 haftadan eski' },
  { days: 30, label: '1 aydan eski' },
  { days: 90, label: '3 aydan eski' },
  { days: 365, label: '1 yıldan eski' },
  { days: 0, label: 'Yeni eklenenler dahil' },
];

/**
 * Kütüphane temizliği: hiçbir gönderide, hafızada, tasarımda ya da koleksiyonda olmayan,
 * favori de olmayan eski dosyalar. Seçilenler çöp kutusuna gider; geri alınabilir.
 */
export function UnusedDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const openLightbox = useUI((s) => s.openLightbox);
  const [days, setDays] = useState(30);
  const [includeChat, setIncludeChat] = useState(false);
  const report = useQuery({
    queryKey: ['unused', days, includeChat],
    enabled: open,
    queryFn: () => api.get<UnusedReport>(`/api/assets/unused${qs({ gun: days, sohbet: includeChat ? 1 : undefined })}`),
    staleTime: 0,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const items = report.data?.items ?? [];

  // Liste her yenilendiğinde hepsi seçili gelir; istenmeyenlerin işareti kaldırılır.
  useEffect(() => {
    setSelected(report.data?.items.map((asset) => asset.id) ?? []);
  }, [report.data]);

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const chosenBytes = items.filter((asset) => selected.includes(asset.id)).reduce((sum, asset) => sum + asset.size, 0);

  const remove = async () => {
    setBusy(true);
    const done = await trashUnused(selected, includeChat);
    setBusy(false);
    if (done) {
      void report.refetch();
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Kullanılmayan dosyalar"
      description="Hiçbir gönderide, hafıza kaydında, tasarımda ya da koleksiyonda olmayan ve favori de olmayan dosyalar. Seçtikleriniz çöp kutusuna gider; oradan geri alabilirsiniz."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>
          {items.length > 0 && (
            <button type="button" className="btn btn-danger" disabled={busy || report.isFetching || !selected.length} onClick={() => void remove()}>
              {busy ? <Spinner /> : <Trash2 />} {selected.length ? `${selected.length} dosyayı çöpe taşı (${bytes(chosenBytes)})` : 'Dosya seçin'}
            </button>
          )}
        </>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <select className="input !w-auto" aria-label="Ne kadar eski" value={days} onChange={(event) => setDays(Number(event.target.value))}>
          {AGES.map((age) => (
            <option key={age.days} value={age.days}>{age.label}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-[0.88rem] text-ink-2">
          <input type="checkbox" checked={includeChat} onChange={(event) => setIncludeChat(event.target.checked)} />
          Yalnızca sohbette görünenleri de göster
        </label>
        {items.length > 0 && (
          <span className="ml-auto flex gap-2 text-[0.84rem]">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(items.map((asset) => asset.id))}>Hepsini seç</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected([])}>Hiçbirini seçme</button>
          </span>
        )}
      </div>

      {report.isLoading ? (
        <div className="grid h-40 place-items-center text-ink-3"><Spinner /></div>
      ) : !items.length ? (
        <Empty
          icon={<PackageOpen />}
          title="Temizlenecek dosya yok"
          body={
            !includeChat && (report.data?.chatOnly ?? 0) > 0
              ? `Kullanılmayan dosya bulunamadı. ${report.data!.chatOnly} dosya yalnızca sohbetlerde görünüyor; onları görmek için yukarıdaki kutuyu işaretleyin.`
              : 'Bu süreden eski dosyaların hepsi bir yerde kullanılıyor ya da favoriniz.'
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-[0.9rem] text-ink-2" aria-live="polite">
            {report.data!.total} dosya, toplam {bytes(report.data!.bytes)}. En büyükler önce.
            {report.data!.total > items.length && ` İlk ${items.length} dosya gösteriliyor; temizledikçe kalanlar gelir.`}
          </p>
          {includeChat && items.some((asset) => asset.inChat) && (
            <Notice level="warn">Sohbet simgesi olan dosyalar bir sohbette görünüyor; çöpe taşınırsa o sohbette görseli yerine boş bir alan kalır.</Notice>
          )}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3">
            {items.map((asset, index) => {
              const marked = selected.includes(asset.id);
              return (
                <li key={asset.id}>
                  <button
                    type="button"
                    onClick={() => openLightbox(items.map((item) => item.id), index)}
                    className={cx('relative block aspect-square w-full overflow-hidden rounded-lg bg-sunken', !marked && 'opacity-55')}
                    aria-label={`${asset.title || asset.filename} dosyasını büyüt`}
                  >
                    {asset.thumbUrl ? <img src={asset.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
                    {asset.inChat && (
                      <span className="absolute top-1.5 left-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white" title="Bir sohbette görünüyor">
                        <MessageSquare className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                  <label className="mt-1.5 flex items-start gap-1.5 text-[0.78rem] leading-snug text-ink-2">
                    <input type="checkbox" className="mt-0.5 accent-[var(--danger)]" checked={marked} onChange={() => toggle(asset.id)} />
                    <span className="min-w-0">
                      <span className="block truncate">{asset.title || asset.filename}</span>
                      <span className="block text-ink-3">{bytes(asset.size)} · {shortDate(asset.createdAt)}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
