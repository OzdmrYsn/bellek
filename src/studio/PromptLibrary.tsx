import { useQuery } from '@tanstack/react-query';
import { BookMarked, BookmarkPlus, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { foldText } from '../../shared/handles.ts';
import type { ChatMode, SavedPrompt } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useCan, useMe, useMember } from '../lib/auth.ts';
import { cx, timeAgo } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Empty, Field, IconButton, Spinner, UserAvatar } from '../ui/kit.tsx';
import { Menu, Popover } from '../ui/Popover.tsx';

export const PROMPT_MODE_LABEL: Record<ChatMode, string> = {
  auto: 'Otomatik',
  text: 'Metin',
  image: 'Görsel',
  video: 'Video',
  post: 'Gönderi',
};

export function usePrompts() {
  return useQuery({ queryKey: keys.prompts, queryFn: () => api.get<SavedPrompt[]>('/api/prompts'), staleTime: 60_000 });
}

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: keys.prompts });
}

function matches(prompt: SavedPrompt, needle: string): boolean {
  return !needle || foldText(`${prompt.title} ${prompt.body}`).includes(needle);
}

/** Yeni istem kaydeder ya da var olanı düzenler. */
export function PromptDialog({
  open, onClose, editing, initial,
}: { open: boolean; onClose: () => void; editing?: SavedPrompt | null; initial?: { body: string; mode: ChatMode } }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mode, setMode] = useState<ChatMode>('auto');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title ?? '');
    setBody(editing?.body ?? initial?.body ?? '');
    setMode(editing?.mode ?? initial?.mode ?? 'auto');
  }, [open, editing, initial]);

  const save = async () => {
    setBusy(true);
    const payload = { title: title.trim(), body, mode };
    const saved = await attempt(
      () => (editing ? api.patch<SavedPrompt>(`/api/prompts/${editing.id}`, payload) : api.post<SavedPrompt>('/api/prompts', payload)),
      editing ? 'İstem güncellendi.' : 'İstem kütüphaneye kaydedildi.',
    );
    setBusy(false);
    if (!saved) return;
    refresh();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? 'İstemi düzenle' : 'İstemi kaydet'}
      description="Kayıtlı istemler takımın ortak kütüphanesinde durur; stüdyoda yazma alanının yanındaki kitap simgesinden tek tıkla eklenir."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !body.trim()} onClick={() => void save()}>
            {busy ? <Spinner /> : <BookmarkPlus />} Kaydet
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Ad" hint="Boş bırakırsanız istemin ilk sözcükleri kullanılır.">
          <input className="input" autoFocus value={title} maxLength={80} placeholder="ör. Ürün fotoğrafı — mermer zemin" onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="İstem" hint="@ ile anılan kişi ve markalar, istem eklendiğinde de çalışır. Değişecek yerleri [köşeli parantez] içinde bırakabilirsiniz.">
          <textarea className="input" rows={6} value={body} onChange={(event) => setBody(event.target.value)} />
        </Field>
        <Field label="Kip" hint="Eklendiğinde stüdyonun hangi kipe geçeceği.">
          <select className="input" value={mode} onChange={(event) => setMode(event.target.value as ChatMode)}>
            {(Object.keys(PROMPT_MODE_LABEL) as ChatMode[]).map((value) => (
              <option key={value} value={value}>{value === 'auto' ? 'Değiştirme (Otomatik)' : PROMPT_MODE_LABEL[value]}</option>
            ))}
          </select>
        </Field>
      </div>
    </Dialog>
  );
}

/** Yazma alanının yanındaki istem kütüphanesi düğmesi. */
export function PromptPicker({ text, mode, onInsert }: { text: string; mode: ChatMode; onInsert: (prompt: SavedPrompt) => void }) {
  const prompts = usePrompts();
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const needle = foldText(query.trim());
  const list = useMemo(() => (prompts.data ?? []).filter((prompt) => matches(prompt, needle)), [prompts.data, needle]);
  const initial = useMemo(() => ({ body: text, mode }), [text, mode]);

  return (
    <>
      <Popover
        placement="top-end"
        className="w-[min(24rem,calc(100vw-1.5rem))] !p-0"
        onOpenChange={(open) => !open && setQuery('')}
        trigger={(props) => (
          <button type="button" {...props} className="btn btn-ghost btn-icon btn-sm flex-none" aria-label="Kayıtlı istemler" title="Kayıtlı istemler">
            <BookMarked />
          </button>
        )}
      >
        {(close) => (
          <div>
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Search className="h-4 w-4 flex-none text-ink-3" />
              <input
                className="min-w-0 flex-1 bg-transparent py-1 text-[0.9rem] outline-none"
                placeholder="Kayıtlı istemlerde ara"
                aria-label="Kayıtlı istemlerde ara"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {text.trim() && (
              <button
                type="button"
                className="flex w-full items-center gap-2 border-b border-line px-3.5 py-2.5 text-left text-[0.88rem] font-medium text-accent-text hover:bg-sunken"
                onClick={() => {
                  close();
                  setSaving(true);
                }}
              >
                <BookmarkPlus className="h-4 w-4" /> Yazdığım istemi kaydet
              </button>
            )}
            {prompts.isLoading ? (
              <div className="grid h-20 place-items-center text-ink-3"><Spinner /></div>
            ) : !list.length ? (
              <p className="px-4 py-6 text-center text-[0.85rem] leading-relaxed text-ink-3">
                {needle ? 'Bu aramaya uyan istem yok.' : 'Henüz kayıtlı istem yok. Sık yazdığınız bir istemi yazın ve buradan kaydedin.'}
              </p>
            ) : (
              <ul className="max-h-[min(22rem,60vh)] overflow-y-auto py-1">
                {list.map((prompt) => (
                  <li key={prompt.id}>
                    <button
                      type="button"
                      className="block w-full px-3.5 py-2 text-left hover:bg-sunken"
                      onClick={() => {
                        close();
                        onInsert(prompt);
                        void api.post(`/api/prompts/${prompt.id}/use`).then(refresh).catch(() => undefined);
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[0.9rem] font-medium">{prompt.title}</span>
                        {prompt.mode !== 'auto' && <span className="badge flex-none">{PROMPT_MODE_LABEL[prompt.mode]}</span>}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[0.8rem] leading-snug text-ink-3">{prompt.body}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Popover>
      <PromptDialog open={saving} onClose={() => setSaving(false)} initial={initial} />
    </>
  );
}

function PromptRow({ prompt, onEdit }: { prompt: SavedPrompt; onEdit: () => void }) {
  const me = useMe();
  const author = useMember(prompt.userId);
  const canGenerate = useCan('studio.generate');
  const mine = me.role === 'owner' || !prompt.userId || prompt.userId === me.id;

  const remove = async () => {
    const ok = await confirmDialog({ title: `“${prompt.title}” silinsin mi?`, body: 'İstem takımın kütüphanesinden kalıcı olarak kaldırılır.', confirm: 'Sil', danger: true });
    if (ok && (await attempt(() => api.del(`/api/prompts/${prompt.id}`), 'İstem silindi.'))) refresh();
  };

  return (
    <li className="flex items-start gap-3 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{prompt.title}</span>
          {prompt.mode !== 'auto' && <span className="badge">{PROMPT_MODE_LABEL[prompt.mode]}</span>}
        </div>
        <p className="mt-1 text-[0.9rem] leading-relaxed whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{prompt.body}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.78rem] text-ink-3">
          {author && (
            <span className="inline-flex items-center gap-1.5">
              <UserAvatar user={author} size={16} /> {author.name}
            </span>
          )}
          <span>{prompt.useCount ? `${prompt.useCount} kez kullanıldı` : 'Henüz kullanılmadı'}</span>
          {prompt.lastUsedAt && <span>· son {timeAgo(prompt.lastUsedAt)}</span>}
        </p>
      </div>
      {canGenerate && mine && (
        <Menu
          trigger={(props) => (
            <IconButton label={`${prompt.title}: seçenekler`} size="sm" {...props}>
              <MoreHorizontal />
            </IconButton>
          )}
          items={[
            { label: 'Düzenle', icon: <Pencil />, onSelect: onEdit },
            'divider',
            { label: 'Sil', icon: <Trash2 />, danger: true, onSelect: () => void remove() },
          ]}
        />
      )}
    </li>
  );
}

/** Hafıza → İstemler sekmesi: takımın kayıtlı istemleri. */
export function PromptsPanel() {
  const prompts = usePrompts();
  const canGenerate = useCan('studio.generate');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<{ editing: SavedPrompt | null } | null>(null);
  const needle = foldText(query.trim());
  const list = (prompts.data ?? []).filter((prompt) => matches(prompt, needle));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input className="input !pl-9" placeholder="İstemlerde ara" aria-label="İstemlerde ara" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        {canGenerate && (
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ editing: null })}>
            <Plus /> Yeni istem
          </button>
        )}
      </div>
      {prompts.isLoading ? (
        <div className="grid h-24 place-items-center text-ink-3"><Spinner /></div>
      ) : !list.length ? (
        <Empty
          icon={<BookMarked />}
          title={needle ? 'Bu aramaya uyan istem yok' : 'Henüz kayıtlı istem yok'}
          body="Sık kullandığınız istemleri kaydedin: “ürün fotoğrafı, mermer zemin, sabah ışığı” gibi. Stüdyoda yazma alanının yanındaki kitap simgesinden tek tıkla eklersiniz."
        />
      ) : (
        <ul className={cx('divide-y divide-line border-y border-line')}>
          {list.map((prompt) => (
            <PromptRow key={prompt.id} prompt={prompt} onEdit={() => setDialog({ editing: prompt })} />
          ))}
        </ul>
      )}
      <PromptDialog open={!!dialog} editing={dialog?.editing ?? null} onClose={() => setDialog(null)} />
    </div>
  );
}
