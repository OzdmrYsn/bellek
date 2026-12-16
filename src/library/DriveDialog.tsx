import { HardDrive } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DriveUpload } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Notice, Spinner } from '../ui/kit.tsx';

const FOLDER_KEY = 'bellek.driveFolder';

/** Kütüphanede seçilen dosyaları bağlı Google Drive'daki bir klasöre gönderir. */
export function DriveDialog({ assetIds, open, onClose, onDone }: { assetIds: string[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const [folder, setFolder] = useState('Bellek');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<DriveUpload['failed']>([]);

  useEffect(() => {
    if (!open) return;
    setFolder(localStorage.getItem(FOLDER_KEY) || 'Bellek');
    setFailed([]);
    setBusy(false);
  }, [open]);

  const send = async () => {
    setBusy(true);
    setFailed([]);
    try {
      const name = folder.trim() || 'Bellek';
      localStorage.setItem(FOLDER_KEY, name);
      const result = await api.post<DriveUpload>('/api/connections/drive/upload', { assetIds, folder: name });
      if (result.uploaded) {
        toast(`${result.uploaded} dosya Drive’a gönderildi.`, 'ok', { label: 'Drive’da aç', run: () => window.open(result.folderUrl, '_blank', 'noopener') });
      }
      if (result.failed.length) setFailed(result.failed);
      else {
        onDone();
        onClose();
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Drive’a gönderilemedi.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      title="Drive’a gönder"
      description={`${assetIds.length} dosya bağlı Google Drive’daki klasöre yüklenir. Klasör yoksa açılır.`}
      footer={
        <>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !assetIds.length} onClick={() => void send()}>
            {busy ? <Spinner /> : <HardDrive />} {busy ? 'Yükleniyor…' : 'Gönder'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Klasör" hint="Örn. “Acme Kahve / Aralık”. Bellek yalnızca kendi açtığı klasörleri görür.">
          <input className="input" autoFocus maxLength={180} onFocus={(event) => event.target.select()} value={folder} onChange={(event) => setFolder(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && !busy && void send()} />
        </Field>
        {failed.length > 0 && (
          <Notice level="warn">
            {failed.length} dosya gönderilemedi: {[...new Set(failed.map((item) => item.error))].join(' ')}
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
