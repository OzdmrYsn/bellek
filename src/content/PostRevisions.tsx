import { useQuery } from '@tanstack/react-query';
import { Bot, History, Pencil, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Post, PostRevision, RevisionSource } from '../../shared/types.ts';
import { diffStats, diffWords } from '../../shared/textdiff.ts';
import { api } from '../lib/api.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { keys, queryClient, useApp } from '../lib/queries.ts';
import { attempt, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Segmented, Spinner, UserAvatar } from '../ui/kit.tsx';

const SOURCE: Record<RevisionSource, { label: string; icon: ReactNode }> = {
  original: { label: 'İlk hâli', icon: <History /> },
  edit: { label: 'Düzenleme', icon: <Pencil /> },
  ai: { label: 'Yapay zekâ', icon: <Sparkles /> },
  restore: { label: 'Geri dönüldü', icon: <RotateCcw /> },
};

type Compare = 'previous' | 'current';

function Diff({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  if (!after && !before) return <span className="text-ink-3">Boş</span>;
  return (
    <>
      {parts.map((part, index) =>
        part.type === 'same' ? (
          <span key={index}>{part.text}</span>
        ) : part.type === 'add' ? (
          <ins key={index} className="rounded-[3px] bg-ok-soft text-ink underline decoration-ok decoration-2 underline-offset-2"><span className="sr-only">eklenen: </span>{part.text}</ins>
        ) : (
          <del key={index} className="rounded-[3px] bg-danger-soft text-ink-2 line-through decoration-danger"><span className="sr-only">çıkarılan: </span>{part.text}</del>
        ),
      )}
    </>
  );
}

function Field({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <section>
      <h3 className="mb-1 text-[0.78rem] font-semibold tracking-wide text-ink-3 uppercase">{label}</h3>
      <p className="text-[0.92rem] leading-relaxed break-words whitespace-pre-wrap">
        <Diff before={before} after={after} />
      </p>
    </section>
  );
}

/**
 * Gönderinin başlık, metin ve etiketlerinin son 20 sürümü. Seçilen sürümde neyin
 * değiştiği (bir öncekine göre) ya da şimdiki metinden farkı gösterilir; düzenleme
 * yetkisi olan o sürüme tek tıkla döner.
 */
export function RevisionsDialog({ post, open, onClose, canEdit, onRestored }: {
  post: Post;
  open: boolean;
  onClose: () => void;
  canEdit: boolean;
  onRestored: (post: Post) => void;
}) {
  const app = useApp();
  const query = useQuery({
    queryKey: keys.revisions(post.id),
    queryFn: () => api.get<PostRevision[]>(`/api/posts/${post.id}/revisions`),
    enabled: open,
    staleTime: 0,
  });
  const revisions = query.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compare, setCompare] = useState<Compare>('previous');
  const [busy, setBusy] = useState(false);

  // Her açılışta en yeni sürüm seçilir.
  useEffect(() => {
    if (open) setSelectedId(null);
  }, [open]);

  const index = Math.max(0, revisions.findIndex((revision) => revision.id === selectedId));
  const selected = revisions[index];
  const previous = revisions[index + 1];
  const current = revisions.find((revision) => revision.current) ?? revisions[0];
  // "Önceki sürüme göre": bu sürümde ne değişti. "Şimdiki metne göre": bu sürüme dönülürse ne değişir.
  const from = (compare === 'previous' ? previous : current) ?? selected;
  const members = app.team.members;

  const restore = async (revision: PostRevision) => {
    setBusy(true);
    const before = revisions.find((item) => item.current);
    const next = await attempt(() => api.post<Post>(`/api/posts/${post.id}/revisions/${revision.id}/restore`));
    setBusy(false);
    if (!next) return;
    onRestored(next);
    void queryClient.invalidateQueries({ queryKey: keys.revisions(post.id) });
    onClose();
    toast('Seçtiğiniz sürüme dönüldü.', 'ok', before?.id
      ? {
          label: 'Geri al',
          run: async () => {
            const undone = await attempt(() => api.post<Post>(`/api/posts/${post.id}/revisions/${before.id}/restore`));
            if (undone) onRestored(undone);
            void queryClient.invalidateQueries({ queryKey: keys.revisions(post.id) });
          },
        }
      : undefined);
  };

  const flat = (revision: PostRevision) => [revision.title, revision.caption, revision.hashtags.join(' '), revision.imagePrompt, revision.notes].join('\n');
  const stats = selected && from && from !== selected ? diffStats(diffWords(flat(from), flat(selected))) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Sürüm geçmişi"
      description="Başlık, metin, etiketler, görsel tarifi ve notların son 20 hâli. Aynı kişinin aynı sekmede on dakika içindeki düzenlemeleri tek sürümde birleşir; yapay zekânın yazdıkları ayrı tutulur."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>
          {canEdit && selected && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || selected.current || !selected.id}
              title={selected.current ? 'Bu, gönderinin şimdiki metni.' : undefined}
              onClick={() => void restore(selected)}
            >
              {busy ? <Spinner className="!h-4 !w-4" /> : <RotateCcw />} Bu sürüme dön
            </button>
          )}
        </>
      }
    >
      {query.isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : !revisions.length ? (
        <p className="py-10 text-center text-ink-2">Bu gönderide henüz metin yok.</p>
      ) : (
        <div className="grid gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
          <ol aria-label="Sürümler" className="flex flex-col gap-1 max-md:max-h-56 max-md:overflow-y-auto md:max-h-[60dvh] md:overflow-y-auto md:pr-1">
            {revisions.map((revision, position) => {
              const author = members.find((member) => member.id === revision.userId);
              const active = position === index;
              return (
                <li key={revision.id || 'simdiki'}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => setSelectedId(revision.id)}
                    className={cx(
                      'flex w-full flex-col gap-1 rounded-lg border px-3 py-2 text-left transition-colors',
                      active ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-sunken',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-[0.86rem] font-medium [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-ink-3">
                      {SOURCE[revision.source]?.icon ?? <Pencil />}
                      {SOURCE[revision.source]?.label ?? 'Düzenleme'}
                      {revision.current && <span className="ml-auto rounded-full bg-ok-soft px-1.5 text-[0.72rem] font-semibold text-ok">Şimdiki</span>}
                    </span>
                    <span className="flex items-center gap-1.5 text-[0.8rem] text-ink-3">
                      {author ? <UserAvatar user={author} size={16} /> : revision.source === 'ai' ? <Bot className="h-3.5 w-3.5" /> : null}
                      <span className="min-w-0 truncate">{author?.name ?? (revision.source === 'original' ? 'Önceden' : 'Bilinmiyor')}</span>
                      <span aria-hidden>·</span>
                      <time dateTime={revision.updatedAt} title={dateTime(revision.updatedAt)} className="flex-none">{timeAgo(revision.updatedAt)}</time>
                    </span>
                    <span className="line-clamp-1 text-[0.8rem] text-ink-2">{revision.caption.trim() || revision.title || 'Boş metin'}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {selected && (
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Segmented
                  size="sm"
                  value={compare}
                  onChange={setCompare}
                  options={[
                    { value: 'previous', label: 'Bu sürümde ne değişti' },
                    { value: 'current', label: 'Şimdiki metinle farkı' },
                  ]}
                />
                <span className="text-[0.82rem] text-ink-3" aria-live="polite">
                  {compare === 'previous' && !previous
                    ? 'En eski sürüm.'
                    : compare === 'current' && selected.current
                      ? 'Şimdiki metinle aynı.'
                      : stats && (stats.added || stats.removed)
                        ? `${stats.added} kelime eklendi, ${stats.removed} kelime çıkarıldı`
                        : 'Metinde fark yok.'}
                </span>
              </div>
              {compare === 'current' && !selected.current && (
                <p className="text-[0.82rem] text-ink-3">
                  Bu sürüme dönerseniz <del className="rounded-[3px] bg-danger-soft line-through decoration-danger">üstü çizili</del> yerler çıkar, <ins className="rounded-[3px] bg-ok-soft underline decoration-ok decoration-2 underline-offset-2">altı çizili</ins> yerler geri gelir.
                </p>
              )}
              <div className="flex flex-col gap-4 rounded-xl border border-line p-4">
                {(from.title || selected.title) && <Field label="Başlık" before={from.title} after={selected.title} />}
                <Field label="Metin" before={from.caption} after={selected.caption} />
                {(from.hashtags.length > 0 || selected.hashtags.length > 0) && (
                  <Field label="Etiketler" before={from.hashtags.join(' ')} after={selected.hashtags.join(' ')} />
                )}
                {(from.imagePrompt || selected.imagePrompt) && <Field label="Görsel tarifi" before={from.imagePrompt} after={selected.imagePrompt} />}
                {(from.notes || selected.notes) && <Field label="Notlar" before={from.notes} after={selected.notes} />}
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
