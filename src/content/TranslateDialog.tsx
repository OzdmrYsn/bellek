import { Languages } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { LANGUAGES, getLanguage } from '../../shared/languages.ts';
import type { Post, Slide } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { queryClient } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Spinner } from '../ui/kit.tsx';

/** Sunucunun döndürdüğü çeviri; düzenleyici alanlara uygular. */
export interface PostTranslation {
  title: string;
  caption: string;
  hashtags: string[];
  headline?: string;
  subline?: string;
  slides?: Slide[];
}

type Mode = 'copy' | 'replace';

/**
 * Gönderiyi başka dile çevirir. Varsayılan olarak çeviri aynı medya, marka ve kampanyayla
 * yeni bir taslak olur (her dil ayrı gönderi); istenirse bu gönderinin metninin yerine geçer.
 */
export function TranslateDialog({ post, draft, open, onClose, flush, onApply }: {
  post: Post;
  draft: { title: string; caption: string; hashtags: string };
  open: boolean;
  onClose: () => void;
  flush: () => Promise<void>;
  onApply: (translation: PostTranslation, languageLabel: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [language, setLanguage] = useState('en');
  const [mode, setMode] = useState<Mode>('copy');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setBusy(false);
  }, [open]);

  const run = async () => {
    const label = getLanguage(language)?.label ?? language;
    setBusy(true);
    // Kopya sunucudaki metinden yapılır: bekleyen yazılanlar önce kaydedilir.
    await flush();
    const body = { language, copy: mode === 'copy', draft: { title: draft.title, caption: draft.caption, hashtags: draft.hashtags } };
    if (mode === 'copy') {
      const result = await attempt(() => api.post<{ post: Post }>(`/api/posts/${post.id}/translate`, body));
      setBusy(false);
      if (!result) return;
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      onClose();
      toast(`${label} gönderi taslak olarak açıldı.`, 'ok');
      navigate(`/icerik/${result.post.id}`);
      return;
    }
    const result = await attempt(() => api.post<{ translation: PostTranslation }>(`/api/posts/${post.id}/translate`, body));
    setBusy(false);
    if (!result) return;
    onClose();
    await onApply(result.translation, label);
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Başka dile çevir"
      description="Metin, etiketler ve varsa görsel üstü başlıklarla kaydırmalı kareler çevrilir. Markanın tonu, emojiler, adlar ve fiyatlar korunur."
      footer={
        <>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run()}>
            {busy ? <Spinner /> : <Languages />} {busy ? 'Çevriliyor…' : 'Çevir'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <span className="label">Dil</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Hedef dil">
            {LANGUAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={language === item.id}
                onClick={() => setLanguage(item.id)}
                className={cx('chip', language === item.id && '!border-ink !bg-sunken font-medium')}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">Çeviri nereye yazılsın</legend>
          {([
            ['copy', 'Yeni gönderi olarak aç', 'Aynı medya, marka ve kampanyayla ayrı bir taslak; bu gönderi olduğu gibi kalır.'],
            ['replace', 'Bu gönderinin yerine yaz', 'Şimdiki metin sürüm geçmişinde kalır; istediğinizde geri dönebilirsiniz.'],
          ] as const).map(([value, title, hint]) => (
            <label key={value} className={cx('flex cursor-pointer gap-3 rounded-xl border p-3', mode === value ? 'border-ink bg-sunken' : 'border-line hover:bg-sunken')}>
              <input type="radio" name="ceviri-yeri" className="mt-1" checked={mode === value} onChange={() => setMode(value)} />
              <span>
                <span className="block text-[0.93rem] font-medium">{title}</span>
                <span className="hint block">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </Dialog>
  );
}
