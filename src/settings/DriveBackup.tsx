import { useQuery } from '@tanstack/react-query';
import { CloudUpload, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { DriveBackupCopy, DriveBackupStatus } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { bytes, dateTime, timeAgo } from '../lib/format.ts';
import { queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Notice, SettingRow, Spinner, Switch } from '../ui/kit.tsx';

const QUERY = ['drive-backup'] as const;
const COPIES = ['drive-backup-copies'] as const;

function Copies({ busy, onRestore }: { busy: boolean; onRestore: (copy: DriveBackupCopy) => void }) {
  const copies = useQuery({ queryKey: COPIES, queryFn: () => api.get<DriveBackupCopy[]>('/api/backup/drive/copies') });
  if (copies.isLoading) return <div className="grid h-16 place-items-center text-ink-3"><Spinner /></div>;
  if (copies.error) return <Notice level="error">Drive’daki yedekler okunamadı: {(copies.error as Error).message}</Notice>;
  if (!copies.data?.length) return <p className="text-[0.9rem] text-ink-3">Drive’da henüz yedek yok.</p>;
  return (
    <ul className="divide-y divide-line border-y border-line">
      {copies.data.map((copy) => (
        <li key={copy.id} className="flex items-center gap-4 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block text-[0.92rem]">{dateTime(copy.createdAt)}</span>
            <span className="note">Veritabanı {bytes(copy.size)}</span>
          </span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onRestore(copy)}>
            <RotateCcw /> Geri yükle
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Ayarlar › Veri ve yedekleme: Google Drive'a günlük otomatik yedek ve oradan geri dönüş. */
export function DriveBackup() {
  const query = useQuery({
    queryKey: QUERY,
    queryFn: () => api.get<DriveBackupStatus>('/api/backup/drive'),
    refetchInterval: (current) => (current.state.data?.running ? 1500 : 60_000),
  });
  const [open, setOpen] = useState(false);
  const status = query.data;
  const apply = (next: DriveBackupStatus | undefined) => {
    if (next) queryClient.setQueryData(QUERY, next);
  };

  // Arka plandaki iş bitince sonucu duyur ve ekranı tazele.
  const kind = status?.running?.kind ?? null;
  const previous = useRef<typeof kind>(null);
  useEffect(() => {
    const finished = previous.current;
    previous.current = kind;
    if (!finished || kind || !status) return;
    if (finished === 'restore') {
      if (status.restoreError) return;
      toast('Drive’daki yedek geri yüklendi.', 'ok');
      void queryClient.invalidateQueries();
    } else {
      if (!status.error) toast('Drive’a yedeklendi.', 'ok');
      void queryClient.invalidateQueries({ queryKey: COPIES });
    }
  }, [kind, status]);

  if (query.error) return <div className="py-4"><Notice level="error">Drive yedeğinin durumu okunamadı: {(query.error as Error).message}</Notice></div>;
  if (!status) return <div className="grid h-20 place-items-center text-ink-3"><Spinner /></div>;

  if (!status.connected) {
    return (
      <SettingRow
        title="Google Drive’a otomatik yedek"
        description="Günde bir kez veritabanı ve tüm medya Drive’ınıza yüklenir. Önce Google Drive’ı bağlayın."
      >
        <Link to="/ayarlar/entegrasyonlar" className="btn btn-outline">Drive’ı bağla</Link>
      </SettingRow>
    );
  }

  const restore = async (copy: DriveBackupCopy) => {
    const yes = await confirmDialog({
      title: 'Drive’daki bu yedeğe dönülsün mü?',
      body: `Bu bilgisayarda eksik olan medya indirilir, sonra veritabanı ${dateTime(copy.createdAt)} tarihindeki hâline döner. Şimdiki hâl önce ayrıca yedeklenir.`,
      confirm: 'Geri yükle',
      danger: true,
    });
    if (yes) apply(await attempt(() => api.post<DriveBackupStatus>('/api/backup/drive/restore', { id: copy.id })));
  };

  const { running } = status;
  return (
    <div>
      <SettingRow
        title="Google Drive’a otomatik yedek"
        description="Bellek açıkken günde bir kez veritabanı ve yeni medya “Bellek Yedek” klasörüne yüklenir; son 30 veritabanı kopyası saklanır. API anahtarları yüklenmez."
      >
        <Switch
          checked={status.enabled}
          label="Google Drive’a otomatik yedek"
          onChange={(enabled) => void attempt(() => api.put<DriveBackupStatus>('/api/backup/drive', { enabled })).then(apply)}
        />
      </SettingRow>
      <div className="flex flex-wrap items-center gap-2 pb-4">
        <button type="button" className="btn btn-outline btn-sm" disabled={!!running} onClick={() => void attempt(() => api.post<DriveBackupStatus>('/api/backup/drive/run')).then(apply)}>
          {running?.kind === 'backup' ? <Spinner /> : <CloudUpload />} Şimdi Drive’a yedekle
        </button>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          <RotateCcw /> Drive’dan geri yükle
        </button>
        <span className="note" role="status">
          {running
            ? `${running.kind === 'backup' ? 'Yükleniyor' : 'Geri yükleniyor'}${running.total ? ` · ${running.done}/${running.total} dosya` : '…'}`
            : status.lastAt ? `Son yedek ${timeAgo(status.lastAt)}` : 'Henüz Drive’a yedeklenmedi'}
        </span>
      </div>
      {status.error && !running && <div className="pb-4"><Notice level="error">Drive’a yedeklenemedi: {status.error}</Notice></div>}
      {status.restoreError && !running && <div className="pb-4"><Notice level="error">Drive’dan geri yüklenemedi, verileriniz değişmedi: {status.restoreError}</Notice></div>}
      {open && <div className="pb-4"><Copies busy={!!running} onRestore={(copy) => void restore(copy)} /></div>}
    </div>
  );
}
