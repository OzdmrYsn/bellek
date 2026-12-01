import { useQuery } from '@tanstack/react-query';
import { Copy, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DuplicateReport, SimilarAsset } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useCan } from '../lib/auth.ts';
import { bytes, cx, shortDate } from '../lib/format.ts';
import { useUI } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Empty, Notice, Spinner } from '../ui/kit.tsx';
import { trashAssets } from './actions.ts';

/** Işık kutusunda: bu görsele en çok benzeyenler. Hiç yoksa hiçbir şey çizilmez. */
export function SimilarStrip({ assetId }: { assetId: string }) {
  const openLightbox = useUI((s) => s.openLightbox);
  const similar = useQuery({
    queryKey: ['similar', assetId],
    queryFn: () => api.get<SimilarAsset[]>(`/api/assets/${assetId}/similar?limit=9`),
    staleTime: 60_000,
  });
  const items = similar.data ?? [];
  if (!items.length) return null;
  return (
    <section>
      <h3 className="mb-1.5 text-[0.8rem] font-medium text-ink-3">Benzer görseller</h3>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            title={item.distance <= 5 ? 'Neredeyse aynı' : 'Benzer'}
            onClick={() => openLightbox(items.map((a) => a.id), index)}
            className={cx('relative h-12 w-12 overflow-hidden rounded-md bg-sunken', item.distance <= 5 && 'ring-2 ring-warn')}
          >
            <img src={item.thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Kütüphanedeki neredeyse aynı dosyaları gruplar; her grupta en eskisi dışındakiler silinmek üzere seçili gelir. */
export function DuplicatesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const canDelete = useCan('library.delete');
  const openLightbox = useUI((s) => s.openLightbox);
  const report = useQuery({
    queryKey: ['duplicates'],
    enabled: open,
    queryFn: () => api.get<DuplicateReport>('/api/assets/duplicates'),
    staleTime: 0,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // En eskisi ve bir gönderide, tasarımda ya da hafızada kullanılanlar seçili gelmez.
    if (report.data) {
      const inUse = new Set(report.data.inUse);
      setSelected(report.data.groups.flatMap((group) => group.slice(1).map((asset) => asset.id).filter((id) => !inUse.has(id))));
    }
  }, [report.data]);

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const groups = report.data?.groups ?? [];

  const remove = async () => {
    setBusy(true);
    const done = await trashAssets(selected);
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
      title="Yinelenen görseller"
      description="Yeniden boyutlanmış, yeniden kaydedilmiş ya da iki kez yüklenmiş kopyalar. Görselin “parmak izi”ne bakılır; bu bilgisayarda çalışır, ücretsizdir."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>
          {canDelete && groups.length > 0 && (
            <button type="button" className="btn btn-danger" disabled={busy || !selected.length} onClick={() => void remove()}>
              {busy ? <Spinner /> : <Trash2 />} {selected.length ? `${selected.length} kopyayı çöpe taşı` : 'Kopya seçin'}
            </button>
          )}
        </>
      }
    >
      {report.isLoading ? (
        <div className="grid h-40 place-items-center text-ink-3"><Spinner /></div>
      ) : !groups.length ? (
        <Empty icon={<Copy />} title="Yinelenen görsel yok" body={`${report.data?.scanned ?? 0} görsel karşılaştırıldı; birbirinin kopyası olan bulunamadı.`} />
      ) : (
        <div className="flex flex-col gap-5">
          {(report.data?.pending ?? 0) > 0 && (
            <Notice>{report.data!.pending} görselin parmak izi hâlâ çıkarılıyor; birkaç dakika sonra yeniden bakarsanız onlar da karşılaştırılır.</Notice>
          )}
          <p className="text-[0.9rem] text-ink-2">
            {groups.length} grupta {groups.reduce((sum, group) => sum + group.length, 0)} görsel. Her grubun ilki en eski olandır ve korunur; silinecekleri işaretleyin.
          </p>
          {groups.map((group, groupIndex) => (
            <div key={group[0].id} className="flex flex-wrap gap-3 border-t border-line pt-4">
              {group.map((asset, index) => {
                const marked = selected.includes(asset.id);
                const used = report.data?.inUse.includes(asset.id);
                return (
                  <figure key={asset.id} className="w-32">
                    <button
                      type="button"
                      onClick={() => openLightbox(group.map((a) => a.id), index)}
                      className={cx('block aspect-square w-full overflow-hidden rounded-lg bg-sunken', marked && 'opacity-45')}
                      aria-label={`Grup ${groupIndex + 1}, ${index + 1}. görseli büyüt`}
                    >
                      <img src={asset.thumbUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                    <figcaption className="mt-1.5 text-[0.76rem] leading-snug text-ink-3">
                      {index === 0 ? <span className="font-semibold text-ok">En eski · korunur</span> : null}
                      {used && <span className="block font-medium text-warn">Kullanımda (gönderi, tasarım ya da hafıza)</span>}
                      <span className="block">{asset.width && asset.height ? `${asset.width}×${asset.height}` : ''} · {bytes(asset.size)}</span>
                      <span className="block">{shortDate(asset.createdAt)}</span>
                      {canDelete && (
                        <label className="mt-1 flex items-center gap-1.5 text-ink-2">
                          <input type="checkbox" className="accent-[var(--danger)]" checked={marked} onChange={() => toggle(asset.id)} />
                          Çöpe taşı
                        </label>
                      )}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
