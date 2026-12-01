import { useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, Link2, Link2Off, RefreshCw } from 'lucide-react';
import type { CampaignReviewLink } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { copyText } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Notice } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';

/** Kampanya şeridindeki “Onay bağlantısı”: müşteri tek bağlantıdan bütün gönderileri onaylar. */
export function CampaignReviewShare({ campaignId, canEdit }: { campaignId: string; canEdit: boolean }) {
  const app = useApp();
  const key = ['campaign-review-link', campaignId];
  const link = useQuery({ queryKey: key, queryFn: () => api.get<CampaignReviewLink | null>(`/api/campaigns/${campaignId}/review`) });
  const url = link.data ? `${window.location.origin}/onay/kampanya/${link.data.token}` : '';

  const create = async () => {
    const existed = !!link.data;
    const next = await attempt(() => api.post<CampaignReviewLink>(`/api/campaigns/${campaignId}/review`));
    if (!next) return;
    queryClient.setQueryData(key, next);
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    if (existed) return toast('Kampanyanın bütün gönderileri bağlantıda.', 'ok');
    const full = `${window.location.origin}/onay/kampanya/${next.token}`;
    toast((await copyText(full)) ? 'Kampanya onay bağlantısı oluşturuldu ve kopyalandı.' : 'Kampanya onay bağlantısı oluşturuldu.', 'ok');
  };

  const close = async () => {
    const ok = await confirmDialog({
      title: 'Kampanya bağlantısı kapatılsın mı?',
      body: 'Bağlantı hemen çalışmaz olur ve müşteri hiçbir gönderiyi göremez. Verilmiş kararlar ekipte kalır, yanıt bekleyen istekler kaldırılır.',
      confirm: 'Kapat',
      danger: true,
    });
    if (!ok) return;
    if ((await attempt(() => api.del(`/api/campaigns/${campaignId}/review`), 'Kampanya bağlantısı kapatıldı.')) !== undefined) queryClient.setQueryData(key, null);
  };

  if (!link.data) {
    if (!canEdit) return null;
    return (
      <button type="button" className="btn btn-outline btn-sm" onClick={() => void create()}>
        <Link2 /> Onay bağlantısı
      </button>
    );
  }

  return (
    <Popover
      placement="bottom-end"
      className="w-[min(26rem,calc(100vw-1.5rem))] !p-3.5"
      trigger={(props) => (
        <button type="button" className="btn btn-outline btn-sm" {...props}>
          <Link2 /> Onay bağlantısı
        </button>
      )}
    >
      {() => (
        <div className="flex flex-col gap-3">
          <p className="text-[0.88rem] leading-relaxed text-ink-2">Müşteriniz bu bağlantıyla kampanyanın bütün gönderilerini hesap açmadan görür ve her birini onaylar ya da düzeltme ister.</p>
          <div className="flex gap-1.5">
            <input className="input font-mono !text-[0.78rem]" readOnly value={url} onFocus={(event) => event.target.select()} aria-label="Kampanya onay bağlantısı" />
            <button type="button" className="btn btn-outline btn-icon flex-none" aria-label="Kopyala" onClick={async () => (await copyText(url)) && toast('Bağlantı kopyalandı.', 'ok')}>
              <Copy />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"><ExternalLink /> Önizle</a>
            {canEdit && (
              <button type="button" className="btn btn-ghost btn-sm" title="Bağlantı açıldıktan sonra kampanyaya eklenen gönderileri de müşteriye gösterir" onClick={() => void create()}>
                <RefreshCw /> Yeni gönderileri ekle
              </button>
            )}
            {canEdit && <button type="button" className="btn btn-ghost btn-sm !text-danger" onClick={() => void close()}><Link2Off /> Kapat</button>}
          </div>
          {app.app.local && <Notice level="warn">Bellek yalnızca bu bilgisayara açık; bağlantıyı başkasına göndermek için ağa ya da bir tünelle internete açın (README → Onay bağlantısını paylaşmak).</Notice>}
        </div>
      )}
    </Popover>
  );
}
