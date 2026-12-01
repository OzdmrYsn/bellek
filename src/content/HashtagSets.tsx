import { useQuery } from '@tanstack/react-query';
import { Layers, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { cleanHashtags } from '../../shared/hashtags.ts';
import type { Entity, HashtagSet } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { keys, queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog } from '../lib/store.ts';
import { Popover } from '../ui/Popover.tsx';

export function useHashtagSets() {
  return useQuery({ queryKey: keys.hashtagSets, queryFn: () => api.get<HashtagSet[]>('/api/hashtag-sets'), staleTime: 60_000 });
}

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: keys.hashtagSets });
}

function preview(tags: string[]): string {
  const shown = tags.slice(0, 5).join(' ');
  return tags.length > 5 ? `${shown} +${tags.length - 5}` : shown;
}

function SetRow({ name, tags, added, onAdd, onDelete, badge }: {
  name: string;
  tags: string[];
  added: boolean;
  onAdd: () => void;
  onDelete?: () => void;
  badge?: string;
}) {
  return (
    <li className="group/set flex items-start gap-1">
      <button
        type="button"
        disabled={added}
        onClick={onAdd}
        className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left hover:bg-sunken disabled:opacity-55 disabled:hover:bg-transparent"
        title={added ? 'Bu setteki etiketlerin hepsi zaten ekli' : tags.join(' ')}
      >
        <span className="flex items-center gap-1.5 text-[0.88rem] font-medium">
          <span className="truncate">{name}</span>
          {badge && <span className="flex-none rounded-full bg-sunken px-1.5 text-[0.7rem] font-semibold text-ink-3">{badge}</span>}
          {added && <span className="ml-auto flex-none text-[0.76rem] font-normal text-ok">Ekli</span>}
        </span>
        <span className="mt-0.5 block truncate text-[0.8rem] text-ink-3">{preview(tags)}</span>
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={`“${name}” setini sil`}
          onClick={onDelete}
          className="mt-1.5 grid h-7 w-7 flex-none place-items-center rounded-lg text-ink-3 opacity-0 group-hover/set:opacity-100 hover:bg-sunken hover:text-danger focus-visible:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}

/**
 * Etiket alanının yanındaki “Setler”: markanın imza etiketleri ve kaydedilmiş setler tek
 * tıkla eklenir; şimdiki etiketler yeni bir set olarak kaydedilebilir.
 */
export function HashtagSetPicker({ brand, current, canEdit, onAdd }: {
  brand: Entity | null;
  current: string;
  canEdit: boolean;
  onAdd: (tags: string[]) => void;
}) {
  const app = useApp();
  const sets = useHashtagSets();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [forBrand, setForBrand] = useState(true);
  const present = new Set(cleanHashtags(current).map((tag) => tag.toLocaleLowerCase('tr-TR')));
  const currentTags = cleanHashtags(current);
  const allAdded = (tags: string[]) => tags.every((tag) => present.has(tag.toLocaleLowerCase('tr-TR')));
  const signature = cleanHashtags(brand?.data.hashtags ?? []);
  const list = sets.data ?? [];
  const brandSets = brand ? list.filter((set) => set.brandId === brand.id) : [];
  // Markası çöpte olan setler gizlenir (marka geri gelince yerine döner, kalıcı silinirse genele geçer).
  const general = list.filter((set) => !set.brandId);
  const mayDelete = (set: HashtagSet) => canEdit && (app.me.role === 'owner' || !set.userId || set.userId === app.me.id);

  const add = (set: HashtagSet | null, tags: string[], close: () => void) => {
    onAdd(tags);
    if (set) void api.post(`/api/hashtag-sets/${set.id}/use`).catch(() => undefined);
    close();
  };

  const remove = async (set: HashtagSet) => {
    const ok = await confirmDialog({ title: `“${set.name}” seti silinsin mi?`, body: 'Gönderilerdeki etiketlere dokunulmaz.', confirm: 'Sil', danger: true });
    if (!ok) return;
    if (await attempt(() => api.del(`/api/hashtag-sets/${set.id}`))) refresh();
  };

  const save = async () => {
    const created = await attempt(
      () => api.post<HashtagSet>('/api/hashtag-sets', { name: name.trim(), tags: currentTags, brandId: brand && forBrand ? brand.id : null }),
      'Etiket seti kaydedildi.',
    );
    if (!created) return;
    refresh();
    setSaving(false);
    setName('');
  };

  return (
    <Popover
      placement="bottom-start"
      label="Etiket setleri"
      className="w-[min(22rem,calc(100vw-2rem))] !p-1.5"
      onOpenChange={(open) => !open && setSaving(false)}
      trigger={(props) => (
        <button type="button" {...props} className={cx('btn btn-ghost btn-sm !h-7', !canEdit && 'hidden')}>
          <Layers /> Setler
        </button>
      )}
    >
      {(close) => (
        <div className="flex max-h-[min(70dvh,30rem)] flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {brand && (signature.length > 0 || brandSets.length > 0) && (
              <>
                <p className="px-2.5 pt-1.5 pb-1 text-[0.74rem] font-semibold tracking-wide text-ink-3 uppercase">{brand.name}</p>
                <ul>
                  {signature.length > 0 && (
                    <SetRow name="İmza etiketleri" badge="Marka kiti" tags={signature} added={allAdded(signature)} onAdd={() => add(null, signature, close)} />
                  )}
                  {brandSets.map((set) => (
                    <SetRow key={set.id} name={set.name} tags={set.tags} added={allAdded(set.tags)} onAdd={() => add(set, set.tags, close)} onDelete={mayDelete(set) ? () => void remove(set) : undefined} />
                  ))}
                </ul>
              </>
            )}
            {general.length > 0 && (
              <>
                <p className="px-2.5 pt-2 pb-1 text-[0.74rem] font-semibold tracking-wide text-ink-3 uppercase">Genel</p>
                <ul>
                  {general.map((set) => (
                    <SetRow key={set.id} name={set.name} tags={set.tags} added={allAdded(set.tags)} onAdd={() => add(set, set.tags, close)} onDelete={mayDelete(set) ? () => void remove(set) : undefined} />
                  ))}
                </ul>
              </>
            )}
            {!signature.length && !brandSets.length && !general.length && (
              <p className="px-3 py-4 text-center text-[0.86rem] text-ink-2">
                {sets.isLoading ? 'Yükleniyor…' : 'Henüz set yok. Etiketleri yazın, sonra aşağıdan set olarak kaydedin.'}
              </p>
            )}
          </div>

          <div className="mt-1 border-t border-line pt-1.5">
            {!saving ? (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.86rem] hover:bg-sunken disabled:opacity-50"
                disabled={!currentTags.length}
                title={currentTags.length ? undefined : 'Önce etiket alanına birkaç etiket yazın.'}
                onClick={() => setSaving(true)}
              >
                <Plus className="h-4 w-4 text-ink-3" /> Şimdiki etiketleri set olarak kaydet
              </button>
            ) : (
              <form
                className="flex flex-col gap-2 p-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <p className="truncate text-[0.8rem] text-ink-3">{preview(currentTags)}</p>
                <input
                  className="input"
                  autoFocus
                  maxLength={60}
                  placeholder="Set adı, ör. “Sabah kahvesi”"
                  aria-label="Set adı"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                {brand && (
                  <label className="flex items-center gap-2 text-[0.84rem] text-ink-2">
                    <input type="checkbox" checked={forBrand} onChange={(event) => setForBrand(event.target.checked)} />
                    <Star className="h-3.5 w-3.5 text-ink-3" /> Yalnızca {brand.name} gönderilerinde öne çıkar
                  </label>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSaving(false)}>Vazgeç</button>
                  <button type="submit" className="btn btn-primary btn-sm">Kaydet</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
}
