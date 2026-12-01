import { Copy, Wand2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { PLATFORMS, getPlatform } from '../../shared/platforms.ts';
import type { PlatformId, Post } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { queryClient } from '../lib/queries.ts';
import { attempt } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, PlatformBadge, Spinner, Switch } from '../ui/kit.tsx';

/** Gönderiyi başka bir platform için çoğaltır; istenirse metni o platformun diline uyarlar. */
export function DuplicateDialog({ post, open, onClose, canAdapt }: { post: Post; open: boolean; onClose: () => void; canAdapt: boolean }) {
  const navigate = useNavigate();
  const [platform, setPlatform] = useState<PlatformId>(post.platform);
  const [format, setFormat] = useState(post.format);
  const [adapt, setAdapt] = useState(true);
  const [busy, setBusy] = useState(false);
  const target = getPlatform(platform);
  const other = platform !== post.platform;

  useEffect(() => {
    if (!open) return;
    const next = PLATFORMS.find((item) => item.id !== post.platform)?.id ?? post.platform;
    setPlatform(next);
    setFormat(getPlatform(next).formats[0].id);
    setAdapt(canAdapt);
  }, [open, post.platform, canAdapt]);

  const create = async () => {
    setBusy(true);
    const created = await attempt(
      () => api.post<Post>(`/api/posts/${post.id}/duplicate`, { platform, format, adapt: other && adapt && canAdapt }),
      other ? `${target.label} için taslak hazır.` : 'Kopya oluşturuldu.',
    );
    setBusy(false);
    if (!created) return;
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    onClose();
    navigate(`/icerik/${created.id}`);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Başka platforma uyarla"
      description="Medya, görsel istemi, marka ve kampanya aynen taşınır; yeni gönderi taslak olarak açılır ve tarihi boş kalır."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
            {busy ? <Spinner /> : other && adapt && canAdapt ? <Wand2 /> : <Copy />}
            {busy && other && adapt && canAdapt ? 'Uyarlanıyor…' : other ? 'Uyarla' : 'Çoğalt'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <span className="label">Platform</span>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={platform === item.id}
                onClick={() => {
                  setPlatform(item.id);
                  setFormat(item.id === post.platform ? post.format : item.formats[0].id);
                }}
                className={platform === item.id ? 'chip !border-ink !bg-sunken font-medium' : 'chip'}
              >
                <PlatformBadge platform={item.id} /> {item.label}
                {item.id === post.platform && <span className="text-ink-3"> · şu anki</span>}
              </button>
            ))}
          </div>
        </div>
        <Field label="Biçim">
          <select className="input" value={format} onChange={(event) => setFormat(event.target.value)}>
            {target.formats.map((item) => (
              <option key={item.id} value={item.id}>{item.label} · {item.width}×{item.height}</option>
            ))}
          </select>
        </Field>
        {other && (
          <label className="flex items-center justify-between gap-4 rounded-xl bg-sunken px-3.5 py-3">
            <span>
              <span className="block text-[0.9rem] font-medium">Metni {target.label} için yeniden yaz</span>
              <span className="hint">
                {canAdapt
                  ? `Uzunluk (${target.captionLimit} karakter), ritim, etiket alışkanlığı ve çağrı ${target.label}'a göre ayarlanır.`
                  : 'Bunun için üretim yetkisi ve bağlı bir metin modeli gerekir; metin olduğu gibi kopyalanır.'}
              </span>
            </span>
            <Switch checked={adapt && canAdapt} disabled={!canAdapt} onChange={setAdapt} label="Metni uyarla" />
          </label>
        )}
      </div>
    </Dialog>
  );
}
