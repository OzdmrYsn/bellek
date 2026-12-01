import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Copy, Link2Off, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { copyText, dateTime } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Notice, Spinner } from '../ui/kit.tsx';

interface Feed {
  url: string | null;
  createdAt: string | null;
}

const FEED_KEY = ['calendar-feed'] as const;

/** Takvim uygulamalarının abone olacağı bağlantıyı açar, gösterir, yeniler ya da kapatır. */
export function CalendarFeedDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const feed = useQuery({ queryKey: FEED_KEY, enabled: open, queryFn: () => api.get<Feed>('/api/calendar/feed') });
  const [busy, setBusy] = useState(false);
  const url = feed.data?.url ?? null;

  const change = async (method: 'post' | 'del', message: string) => {
    setBusy(true);
    const next = await attempt(() => (method === 'post' ? api.post<Feed>('/api/calendar/feed') : api.del<Feed>('/api/calendar/feed')), message);
    setBusy(false);
    if (next) queryClient.setQueryData(FEED_KEY, next);
  };

  const rotate = async () => {
    const ok = await confirmDialog({
      title: 'Bağlantı yenilensin mi?',
      body: 'Eski bağlantıya abone olan takvimler güncellenmeyi bırakır; yeni bağlantıyı yeniden eklemeniz gerekir.',
      confirm: 'Yenile',
    });
    if (ok) await change('post', 'Yeni bağlantı oluşturuldu.');
  };

  const disable = async () => {
    const ok = await confirmDialog({
      title: 'Abonelik kapatılsın mı?',
      body: 'Bağlantı hemen çalışmaz olur; takvim uygulamalarındaki gönderiler bir sonraki yenilemede kaybolur.',
      confirm: 'Kapat',
      danger: true,
    });
    if (ok) await change('del', 'Takvim aboneliği kapatıldı.');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Takvim aboneliği"
      description="Planlanan gönderiler Apple Takvim, Google Takvim ya da Outlook'ta kendi takviminiz olarak görünür ve saatte bir kendiliğinden güncellenir. Yayın zamanından 15 dakika önce hatırlatma da gelir."
      footer={<button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>}
    >
      {feed.isLoading ? (
        <div className="grid h-24 place-items-center text-ink-3"><Spinner /></div>
      ) : !url ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[0.92rem] leading-relaxed text-ink-2">
            Bağlantıyı bilen herkes gönderi başlıklarını ve metinlerini görebilir; yalnızca güvendiğiniz takvimlere ekleyin. İstediğiniz an yenileyebilir ya da kapatabilirsiniz.
          </p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void change('post', 'Abonelik bağlantısı oluşturuldu.')}>
            {busy ? <Spinner /> : <CalendarPlus />} Bağlantı oluştur
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div>
            <span className="label">Abonelik bağlantısı</span>
            <div className="flex gap-1.5">
              <input className="input font-mono !text-[0.8rem]" readOnly value={url} onFocus={(event) => event.target.select()} aria-label="Abonelik bağlantısı" />
              <button type="button" className="btn btn-outline flex-none" onClick={async () => (await copyText(url)) && toast('Bağlantı kopyalandı.', 'ok')}>
                <Copy /> Kopyala
              </button>
            </div>
            {feed.data?.createdAt && <p className="hint mt-1">{dateTime(feed.data.createdAt)} tarihinde oluşturuldu.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-accent" href={url.replace(/^https?:/, 'webcal:')}>
              <CalendarPlus /> Takvim uygulamasında aç
            </a>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void rotate()}>
              <RefreshCw /> Yenile
            </button>
            <button type="button" className="btn btn-ghost !text-danger" disabled={busy} onClick={() => void disable()}>
              <Link2Off /> Kapat
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-[0.86rem] leading-relaxed text-ink-2">
            <li><strong>Apple Takvim:</strong> “Takvim uygulamasında aç”a basın ya da Dosya → Yeni Takvim Aboneliği’ne bağlantıyı yapıştırın.</li>
            <li><strong>Google Takvim:</strong> Diğer takvimler → + → URL ile ekleyin.</li>
            <li><strong>Outlook:</strong> Takvim ekle → Web’den abone ol.</li>
          </ul>
          {app.app.local && (
            <Notice level="warn">
              Bellek şu anda yalnızca bu bilgisayardan erişilebilir; bağlantı bu Mac’teki takvim uygulamalarında çalışır. Google Takvim gibi internetteki bir hizmetin okuyabilmesi için Bellek’i bir tünelle (Cloudflare Tunnel, Tailscale Funnel, ngrok) dışarı açıp bağlantının başındaki adresi değiştirin.
            </Notice>
          )}
        </div>
      )}
    </Dialog>
  );
}
