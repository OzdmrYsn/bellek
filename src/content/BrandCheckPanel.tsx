import { AlertTriangle, Check, Info, ShieldCheck, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { localChecks, type BrandCheck } from '../../shared/brandcheck.ts';
import type { Entity, Post } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { attempt, toast } from '../lib/store.ts';
import { Spinner } from '../ui/kit.tsx';

function tone(score: number): { ring: string; text: string; label: string } {
  if (score >= 90) return { ring: 'stroke-[var(--ok)]', text: 'text-ok', label: 'Yayına hazır' };
  if (score >= 70) return { ring: 'stroke-[var(--accent)]', text: 'text-accent-text', label: 'Küçük düzeltmeler' };
  if (score >= 40) return { ring: 'stroke-[var(--warn)]', text: 'text-warn', label: 'Yer yer markadan sapıyor' };
  return { ring: 'stroke-[var(--danger)]', text: 'text-danger', label: 'Markanın sesi değil' };
}

function ScoreRing({ score }: { score: number }) {
  const r = 22;
  const length = 2 * Math.PI * r;
  const style = tone(score);
  return (
    <div className="relative h-14 w-14 flex-none" role="meter" aria-label="Marka uyum puanı" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score}>
      <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="5" className="stroke-[var(--line)]" />
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="5" strokeLinecap="round" className={style.ring} strokeDasharray={length} strokeDashoffset={length * (1 - score / 100)} />
      </svg>
      <span className={cx('absolute inset-0 grid place-items-center text-[0.95rem] font-semibold tabular-nums', style.text)}>{score}</span>
    </div>
  );
}

const SEVERITY_LABEL = { high: 'Önemli', medium: 'Orta', low: 'Küçük' } as const;

/**
 * Gönderi metninin markaya uyumu. Kural denetimleri yazarken anında görünür;
 * ton ve üslup için yapay zekâ görüşü düğmeyle alınır.
 */
export function BrandCheckPanel({
  post, brand, caption, hashtags, canAi, canEdit, onApply,
}: { post: Post; brand: Entity | null; caption: string; hashtags: string; canAi: boolean; canEdit: boolean; onApply: (caption: string, source?: 'ai') => void }) {
  const [result, setResult] = useState<BrandCheck | null>(null);
  const [checkedText, setCheckedText] = useState('');
  const [busy, setBusy] = useState(false);
  const tags = useMemo(() => hashtags.split(/\s+/).filter(Boolean), [hashtags]);
  const live = useMemo(
    () => localChecks({ caption, hashtags: tags, platform: post.platform, brand }).filter((check) => !['length', 'tags', 'empty'].includes(check.id)),
    [caption, tags, post.platform, brand],
  );
  const stale = !!result && checkedText !== `${caption}\u0000${hashtags}`;

  const run = async () => {
    setBusy(true);
    const next = await attempt(() => api.post<BrandCheck>(`/api/posts/${post.id}/brand-check`, { caption, hashtags: tags }));
    setBusy(false);
    if (!next) return;
    setResult(next);
    setCheckedText(`${caption}\u0000${hashtags}`);
  };

  if (!caption.trim() && !result) return null;

  return (
    <section className="mx-auto mt-6 w-full max-w-[23rem] rounded-2xl border border-line bg-surface p-4" aria-label="Marka uyumu">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[0.92rem] font-semibold">
          <ShieldCheck className="h-4 w-4 text-ink-3" /> Marka uyumu
        </h3>
        {canAi && (
          <button type="button" className="btn btn-outline btn-sm" disabled={busy || !caption.trim()} onClick={() => void run()}>
            {busy ? <Spinner /> : <Sparkles />} {result ? 'Yeniden denetle' : 'Denetle'}
          </button>
        )}
      </div>
      {!brand && <p className="hint mt-1.5">Marka seçilmedi; yalnızca takım kuralları ve platform denetlenir.</p>}

      {live.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {live.map((check) => (
            <li key={check.id} className={cx('flex items-start gap-2 text-[0.82rem] leading-snug', check.ok ? 'text-ink-2' : check.tip ? 'text-ink-2' : 'text-danger')}>
              <span className="mt-[0.1rem] flex-none">
                {check.ok ? <Check className="h-3.5 w-3.5 text-ok" /> : check.tip ? <Info className="h-3.5 w-3.5 text-ink-3" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              </span>
              {check.text}
            </li>
          ))}
        </ul>
      )}

      {result && (
        <div className={cx('mt-4 border-t border-line pt-4 transition-opacity', stale && 'opacity-60')}>
          <div className="flex items-center gap-3">
            <ScoreRing score={result.score} />
            <div className="min-w-0">
              <p className={cx('text-[0.86rem] font-semibold', tone(result.score).text)}>{tone(result.score).label}</p>
              <p className="text-[0.84rem] leading-snug text-ink-2">{result.verdict}</p>
              {stale && <p className="mt-0.5 text-[0.76rem] text-ink-3">Metin değişti; güncel sonuç için yeniden denetleyin.</p>}
            </div>
          </div>
          {result.issues.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {result.issues.map((issue, index) => (
                <li key={index} className="rounded-lg bg-sunken px-3 py-2 text-[0.82rem] leading-snug">
                  <span className={cx('mr-1.5 font-semibold', issue.severity === 'high' ? 'text-danger' : issue.severity === 'medium' ? 'text-warn' : 'text-ink-3')}>
                    {SEVERITY_LABEL[issue.severity]}
                  </span>
                  {issue.text}
                  {issue.quote && <span className="mt-1 block font-mono text-[0.76rem] text-ink-3">“{issue.quote}”</span>}
                </li>
              ))}
            </ul>
          )}
          {result.suggestion && (
            <div className="mt-3">
              <p className="label !mb-1">Önerilen metin</p>
              <p className="max-h-44 overflow-y-auto rounded-lg border border-line px-3 py-2 text-[0.84rem] leading-relaxed whitespace-pre-wrap">{result.suggestion}</p>
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm mt-2"
                  onClick={() => {
                    const previous = caption;
                    onApply(result.suggestion!, 'ai');
                    setCheckedText(`${result.suggestion}\u0000${hashtags}`);
                    toast('Önerilen metin uygulandı.', 'ok', { label: 'Geri al', run: () => onApply(previous) });
                  }}
                >
                  <Check /> Bu metni kullan
                </button>
              )}
            </div>
          )}
          {result.model && <p className="mt-3 text-[0.74rem] text-ink-3">{result.model} ile denetlendi.</p>}
        </div>
      )}
    </section>
  );
}
