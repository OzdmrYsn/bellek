import { useQuery } from '@tanstack/react-query';
import { Check, FolderPlus, Folders, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Collection } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useCan } from '../lib/auth.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, IconButton, Spinner } from '../ui/kit.tsx';
import { Menu, Popover } from '../ui/Popover.tsx';

export function useCollections() {
  return useQuery({ queryKey: keys.collections, queryFn: () => api.get<Collection[]>('/api/collections'), staleTime: 30_000 });
}

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: keys.collections });
  void queryClient.invalidateQueries({ queryKey: ['assets'] });
}

/** Yeni koleksiyon açar ya da adını değiştirir; `assetIds` verilirse yeni koleksiyona eklenir. */
export function CollectionDialog({
  open, onClose, editing, assetIds, onCreated,
}: { open: boolean; onClose: () => void; editing?: Collection | null; assetIds?: string[]; onCreated?: (collection: Collection) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setDescription(editing?.description ?? '');
  }, [open, editing]);

  const save = async () => {
    setBusy(true);
    const saved = await attempt(() =>
      editing
        ? api.patch<Collection>(`/api/collections/${editing.id}`, { name, description })
        : api.post<Collection>('/api/collections', { name, description, assetIds }),
    );
    setBusy(false);
    if (!saved) return;
    refresh();
    toast(editing ? 'Koleksiyon güncellendi.' : assetIds?.length ? `“${saved.name}” oluşturuldu, ${assetIds.length} dosya eklendi.` : `“${saved.name}” oluşturuldu.`, 'ok');
    if (!editing) onCreated?.(saved);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={editing ? 'Koleksiyonu düzenle' : 'Yeni koleksiyon'}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? <Spinner /> : <Check />} {editing ? 'Kaydet' : 'Oluştur'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Ad">
          <input
            className="input"
            autoFocus
            maxLength={80}
            placeholder="ör. Bahar kampanyası, Ürün çekimleri"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && name.trim() && void save()}
          />
        </Field>
        <Field label="Açıklama (isteğe bağlı)">
          <textarea className="input" rows={2} maxLength={400} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

/** Seçili dosyaları bir koleksiyona ekleyen açılır liste. */
export function AddToCollection({ assetIds, onDone }: { assetIds: string[]; onDone?: () => void }) {
  const collections = useCollections();
  const [creating, setCreating] = useState(false);

  const add = async (collection: Collection, close: () => void) => {
    close();
    const result = await attempt(() => api.post<{ collection: Collection; added: number }>(`/api/collections/${collection.id}/assets`, { assetIds }));
    if (!result) return;
    refresh();
    toast(result.added ? `${result.added} dosya “${collection.name}” koleksiyonuna eklendi.` : 'Seçilenler zaten bu koleksiyonda.', 'ok');
    onDone?.();
  };

  return (
    <>
      <Popover
        placement="top-start"
        className="w-64 !p-1.5"
        trigger={(props) => (
          <button type="button" className="btn btn-ghost btn-sm" {...props}>
            <FolderPlus /> Koleksiyona ekle
          </button>
        )}
      >
        {(close) => (
          <div>
            <ul className="max-h-64 overflow-y-auto">
              {(collections.data ?? []).map((collection) => (
                <li key={collection.id}>
                  <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[0.88rem] hover:bg-sunken" onClick={() => void add(collection, close)}>
                    <Folders className="h-4 w-4 flex-none text-ink-3" />
                    <span className="min-w-0 flex-1 truncate">{collection.name}</span>
                    <span className="meta">{collection.assetCount}</span>
                  </button>
                </li>
              ))}
            </ul>
            {(collections.data?.length ?? 0) > 0 && <div className="my-1 border-t border-line" />}
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[0.88rem] font-medium text-accent-text hover:bg-sunken"
              onClick={() => {
                close();
                setCreating(true);
              }}
            >
              <Plus className="h-4 w-4" /> Yeni koleksiyon
            </button>
          </div>
        )}
      </Popover>
      <CollectionDialog open={creating} onClose={() => setCreating(false)} assetIds={assetIds} onCreated={() => onDone?.()} />
    </>
  );
}

/** Bir koleksiyon süzülürken üstte görünen şerit: ad, açıklama, düzenleme. */
export function CollectionBanner({ collection, onClose }: { collection: Collection; onClose: () => void }) {
  const canEdit = useCan('library.edit');
  const [editing, setEditing] = useState(false);

  const remove = async () => {
    const ok = await confirmDialog({
      title: `“${collection.name}” silinsin mi?`,
      body: 'Yalnızca koleksiyon kaldırılır; içindeki dosyalar kütüphanede kalır.',
      confirm: 'Koleksiyonu sil',
      danger: true,
    });
    if (!ok) return;
    if (await attempt(() => api.del(`/api/collections/${collection.id}`), 'Koleksiyon silindi.')) {
      refresh();
      onClose();
    }
  };

  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl bg-sunken px-4 py-3">
      <Folders className="mt-0.5 h-5 w-5 flex-none text-ink-3" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{collection.name} <span className="meta ml-1">{collection.assetCount} dosya</span></p>
        {collection.description && <p className="mt-0.5 text-[0.88rem] text-ink-2">{collection.description}</p>}
      </div>
      {canEdit && (
        <Menu
          trigger={(props) => (
            <IconButton label="Koleksiyon seçenekleri" size="sm" {...props}>
              <MoreHorizontal />
            </IconButton>
          )}
          items={[
            { label: 'Adını değiştir', icon: <Pencil />, onSelect: () => setEditing(true) },
            'divider',
            { label: 'Koleksiyonu sil', icon: <Trash2 />, danger: true, onSelect: () => void remove() },
          ]}
        />
      )}
      <IconButton label="Koleksiyon süzgecini kaldır" size="sm" onClick={onClose}>
        <X />
      </IconButton>
      <CollectionDialog open={editing} onClose={() => setEditing(false)} editing={collection} />
    </div>
  );
}
