import { Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Asset } from '../../shared/types.ts';
import { queryClient, refreshApp } from '../lib/queries.ts';
import { toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Notice, Spinner } from '../ui/kit.tsx';

interface LinkImport {
  assets: Asset[];
  failed: { link: string; error: string }[];
}

/**
 * Bağlantıdan ekle: Google Drive (herkese açık dosya), Dropbox (dosya ya da klasör) ya da
 * doğrudan görsel/video adresi. Her satıra bir bağlantı; en çok on.
 */
export function LinkImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<LinkImport['failed']>([]);
  const links = text.split(/\s+/).filter((item) => /^https?:\/\//i.test(item));

  useEffect(() => {
    if (!open) return;
    setText('');
    setFailed([]);
    setBusy(false);
  }, [open]);

  const run = async () => {
    setBusy(true);
    setFailed([]);
    try {
      const response = await fetch('/api/assets/from-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ links }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<LinkImport> & { error?: string };
      if (!response.ok && !body.failed) throw new Error(body.error ?? 'Bağlantılar okunamadı.');
      const added = body.assets ?? [];
      if (added.length) {
        void queryClient.invalidateQueries({ queryKey: ['assets'] });
        void refreshApp();
        toast(`${added.length} dosya kütüphaneye eklendi.`, 'ok');
      }
      if (body.failed?.length) setFailed(body.failed);
      else onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Bağlantılar okunamadı.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      size="md"
      title="Bağlantıdan ekle"
      description="Google Drive, Dropbox ya da başka bir yerdeki görsel ve videoları bağlantısıyla kütüphaneye alın. Her satıra bir bağlantı; en çok on."
      footer={
        <>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !links.length} onClick={() => void run()}>
            {busy ? <Spinner /> : <Link2 />} {busy ? 'İndiriliyor…' : links.length > 1 ? `${links.length} bağlantıyı ekle` : 'Ekle'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <textarea
          className="input font-mono !text-[0.82rem]"
          rows={6}
          autoFocus
          aria-label="Bağlantılar"
          placeholder={'https://drive.google.com/file/d/…\nhttps://www.dropbox.com/scl/fi/…'}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <ul className="hint flex list-disc flex-col gap-1 pl-5 leading-relaxed">
          <li>Drive: dosyanın paylaşım ayarı “Bağlantıya sahip olan herkes” olmalı. Klasör bağlantısı alınamaz; dosyaları tek tek paylaşın.</li>
          <li>Dropbox: dosya ya da klasör bağlantısı olur; klasördeki görsel ve videoların hepsi (en çok 60) gelir.</li>
          <li>Canva: tasarımı PNG ya da MP4 olarak indirip yükleyin; Canva bağlantısı doğrudan dosya vermez.</li>
        </ul>
        {failed.length > 0 && (
          <Notice level="warn">
            <p className="font-medium">Bazı bağlantılar alınamadı:</p>
            <ul className="mt-1 flex flex-col gap-1 text-[0.86rem]">
              {failed.map((item) => (
                <li key={item.link} className="[overflow-wrap:anywhere]"><span className="text-ink-2">{item.link}</span> — {item.error}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
