import { Accessibility, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Asset, Post } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { Spinner } from '../ui/kit.tsx';

/** Ekran okuyucular için önerilen üst sınır; platformlar daha uzununa izin verse de kısası okunur. */
const SOFT_LIMIT = 250;

async function saveAlt(post: Post, assetId: string, altText: string, onlyIfEmpty = false): Promise<boolean> {
  const next = await attempt(() => api.patch<Post>(`/api/posts/${post.id}/alt-text`, { assetId, altText, onlyIfEmpty }));
  if (next) queryClient.setQueryData(keys.post(post.id), next);
  return !!next;
}

function AltRow({ post, asset, index, canEdit, canAi, busy, onSuggest }: {
  post: Post;
  asset: Asset;
  index: number;
  canEdit: boolean;
  canAi: boolean;
  busy: boolean;
  onSuggest: () => void;
}) {
  const [value, setValue] = useState(asset.altText);
  const editing = useRef(false);
  // Sunucudaki değer değiştiyse (öneri, başka bir üye) ve şu an yazılmıyorsa alana yansır.
  useEffect(() => {
    if (!editing.current) setValue(asset.altText);
  }, [asset.altText]);

  const commit = async () => {
    editing.current = false;
    const clean = value.replace(/\s+/g, ' ').trim();
    if (clean === asset.altText) return;
    // Kaydedilemezse yazılan silinmez; hata gösterilir, alandan yeniden çıkınca tekrar denenir.
    await saveAlt(post, asset.id, clean);
  };

  return (
    <li className="flex gap-3">
      <img src={asset.thumbUrl || asset.url} alt="" className="h-14 w-14 flex-none rounded-lg bg-sunken object-cover" />
      <div className="min-w-0 flex-1">
        <textarea
          className="input min-h-14 resize-y py-2 text-[0.88rem] leading-snug"
          rows={3}
          value={value}
          disabled={!canEdit || busy}
          aria-label={`${index + 1}. görselin alt metni`}
          aria-describedby={`alt-sayac-${asset.id}`}
          aria-busy={busy || undefined}
          placeholder="Görseli göremeyen biri için kısaca anlatın: kim, ne, nerede."
          onFocus={() => (editing.current = true)}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => void commit()}
        />
        <div className="mt-1 flex items-center justify-between gap-2 text-[0.78rem] text-ink-3">
          <span id={`alt-sayac-${asset.id}`} className={cx(value.length > SOFT_LIMIT && 'text-warn')}>
            {value.length > SOFT_LIMIT ? `${value.length} karakter; ${SOFT_LIMIT} altı daha rahat okunur` : `${value.length} / ${SOFT_LIMIT}`}
          </span>
          {canAi && (
            <button type="button" className="btn btn-ghost btn-sm !h-6 !px-2" disabled={busy} onClick={onSuggest}>
              {busy ? <Spinner className="!h-3 !w-3" /> : <Sparkles />} {asset.altText ? 'Yeniden öner' : 'Öner'}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Gönderideki görsellerin alt metni. Instagram, X, LinkedIn ve Facebook paylaşırken ayrı
 * bir “alternatif metin” alanı sunar; burada yazılan oraya kopyalanır, CSV'de ve müşteri
 * onay sayfasında da görünür.
 */
export function AltTextSection({ post, canEdit, canAi }: { post: Post; canEdit: boolean; canAi: boolean }) {
  const images = post.assets.filter((asset) => asset.kind === 'image');
  const [busy, setBusy] = useState<Set<string>>(new Set());
  if (!images.length) return null;
  const missing = images.filter((asset) => !asset.altText.trim());

  /** `onlyMissing`: toplu öneri; arada yazılmış alt metne dokunmaz. */
  const suggest = async (assetIds: string[], onlyMissing = false) => {
    setBusy((current) => new Set([...current, ...assetIds]));
    let done = 0;
    for (const assetId of assetIds) {
      const latest = (queryClient.getQueryData<Post>(keys.post(post.id)) ?? post).assets.find((asset) => asset.id === assetId);
      const result = onlyMissing && latest?.altText.trim()
        ? null
        : await attempt(() => api.post<{ altText: string }>(`/api/posts/${post.id}/alt-text/suggest`, { assetId }));
      const fresh = queryClient.getQueryData<Post>(keys.post(post.id)) ?? post;
      if (result && (await saveAlt(fresh, assetId, result.altText, onlyMissing))) done++;
      setBusy((current) => {
        const next = new Set(current);
        next.delete(assetId);
        return next;
      });
      if (!result && !(onlyMissing && latest?.altText.trim())) break;
    }
    if (done > 1) toast(`${done} görsele alt metin yazıldı; göz atıp gerekirse düzeltin.`, 'ok');
  };

  return (
    <section aria-labelledby="alt-metin-baslik" className="rounded-xl border border-line p-3.5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-[14rem] flex-1">
          <h3 id="alt-metin-baslik" className="flex items-center gap-1.5 text-[0.9rem] font-semibold">
            <Accessibility className="h-4 w-4 text-ink-3" /> Alt metin
          </h3>
          <p className="hint mt-0.5">Ekran okuyucu kullananlar görseli bu metinle tanır. Paylaşırken platformun “alternatif metin” alanına yapıştırın.</p>
        </div>
        {canAi && missing.length > 1 && (
          <button type="button" className="btn btn-outline btn-sm flex-none" disabled={busy.size > 0} onClick={() => {
              // Odaktaki alanın yazısı önce kaydedilsin; liste kaydedilenleri atlar.
              (document.activeElement as HTMLElement | null)?.blur();
              void suggest(missing.map((asset) => asset.id), true);
            }}>
            <Sparkles /> Eksikleri öner ({missing.length})
          </button>
        )}
      </div>
      <ol className="flex flex-col gap-3">
        {images.map((asset, index) => (
          <AltRow
            key={asset.id}
            post={post}
            asset={asset}
            index={index}
            canEdit={canEdit}
            canAi={canAi}
            busy={busy.has(asset.id)}
            onSuggest={() => void suggest([asset.id])}
          />
        ))}
      </ol>
    </section>
  );
}
