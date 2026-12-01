import { Check, LayoutGrid } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SIZE_PRESETS } from '../../shared/platforms.ts';
import type { Asset } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { invalidateAssets, useApp } from '../lib/queries.ts';
import { attempt, toast, useUI } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Segmented, Spinner } from '../ui/kit.tsx';

type Mode = 'crop' | 'blur' | 'fill';

const MODES: { value: Mode; label: string; title: string }[] = [
  { value: 'crop', label: 'Akıllı kırp', title: 'Taşan kısım kırpılır; görselin en dikkat çeken bölgesi korunur.' },
  { value: 'blur', label: 'Bulanık zemin', title: 'Görselin tamamı görünür; boşluğu kendi bulanık kopyası doldurur.' },
  { value: 'fill', label: 'Düz zemin', title: 'Görselin tamamı görünür; boşluk seçtiğiniz renkle dolar.' },
];

/** Varsayılan olarak seçili gelen, en sık istenen sosyal medya ölçüleri. */
const DEFAULT_IDS = ['ig-post', 'ig-square', 'story', 'x-post', 'linkedin'];
const GROUPS = [...new Set(SIZE_PRESETS.map((preset) => preset.group))];

function ratioBox(width: number, height: number): { width: number; height: number } {
  const scale = 26 / Math.max(width, height);
  return { width: Math.max(6, Math.round(width * scale)), height: Math.max(6, Math.round(height * scale)) };
}

/** Bir görselden seçilen her platform ölçüsünde bir kopya; yapay zekâ kullanılmaz, ücretsizdir. */
export function ResizePackDialog({ asset, open, onClose }: { asset: Asset | null; open: boolean; onClose: () => void }) {
  const app = useApp();
  const [selected, setSelected] = useState<string[]>(DEFAULT_IDS);
  const [mode, setMode] = useState<Mode>('crop');
  const [background, setBackground] = useState('#ffffff');
  const [busy, setBusy] = useState(false);
  const openLightbox = useUI((s) => s.openLightbox);

  // Marka renkleri hazır seçenek olarak sunulur.
  const swatches = useMemo(() => {
    const colors = app.entities.flatMap((entity) => (entity.type === 'brand' ? entity.data.colors ?? [] : [])).map((color) => color.hex.toLowerCase());
    return [...new Set(['#ffffff', '#000000', ...colors])].slice(0, 10);
  }, [app.entities]);

  useEffect(() => {
    if (open) setBusy(false);
  }, [open]);

  if (!asset) return null;
  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const sizes = SIZE_PRESETS.filter((preset) => selected.includes(preset.id));

  const create = async () => {
    setBusy(true);
    const result = await attempt(() =>
      api.post<{ assets: Asset[] }>(`/api/assets/${asset.id}/resize`, {
        sizes: sizes.map((preset) => ({ width: preset.width, height: preset.height, label: preset.label })),
        mode,
        background,
      }),
    );
    setBusy(false);
    if (!result) return;
    invalidateAssets();
    onClose();
    const ids = result.assets.map((item) => item.id);
    toast(`${ids.length} ölçü kütüphaneye eklendi.`, 'ok', { label: 'Göster', run: () => openLightbox(ids, 0) });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Boyut paketi"
      description="Bu görselden seçtiğiniz her ölçüde bir kopya çıkar. Yapay zekâ kullanılmaz, ücretsizdir; özgün dosya değişmez."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !sizes.length} onClick={() => void create()}>
            {busy ? <Spinner /> : <LayoutGrid />} {sizes.length ? `${sizes.length} ölçü oluştur` : 'Ölçü seçin'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <span className="label">Sığdırma</span>
          <Segmented value={mode} onChange={setMode} options={MODES.map(({ value, label, title }) => ({ value, label, title }))} />
          <p className="hint mt-1.5">{MODES.find((item) => item.value === mode)!.title}</p>
          {mode === 'fill' && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {swatches.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Zemin rengi ${hex}`}
                  aria-pressed={background === hex}
                  onClick={() => setBackground(hex)}
                  className={cx('h-7 w-7 rounded-full border border-line-strong', background === hex && 'ring-2 ring-accent ring-offset-2 ring-offset-surface')}
                  style={{ background: hex }}
                />
              ))}
              <label className="ml-1 flex items-center gap-1.5 text-[0.85rem] text-ink-2">
                <input type="color" value={background} onChange={(event) => setBackground(event.target.value)} className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent" />
                Başka renk
              </label>
            </div>
          )}
        </div>

        {GROUPS.map((group) => (
          <div key={group}>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[0.8rem] font-semibold tracking-wide text-ink-3 uppercase">{group}</span>
              <button
                type="button"
                className="text-[0.8rem] text-ink-3 hover:text-ink"
                onClick={() => {
                  const ids = SIZE_PRESETS.filter((preset) => preset.group === group).map((preset) => preset.id);
                  const all = ids.every((id) => selected.includes(id));
                  setSelected((current) => (all ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]));
                }}
              >
                Tümü
              </button>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {SIZE_PRESETS.filter((preset) => preset.group === group).map((preset) => {
                const on = selected.includes(preset.id);
                const box = ratioBox(preset.width, preset.height);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(preset.id)}
                    className={cx(
                      'flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
                      on ? 'border-ink bg-sunken' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <span className="grid h-8 w-8 flex-none place-items-center">
                      <span className={cx('block rounded-[3px] border-2', on ? 'border-ink' : 'border-ink-3')} style={box} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.88rem] font-medium">{preset.label}</span>
                      <span className="block font-mono text-[0.74rem] text-ink-3">{preset.width}×{preset.height}</span>
                    </span>
                    {on && <Check className="h-4 w-4 flex-none" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
