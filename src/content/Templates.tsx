import { useQuery } from '@tanstack/react-query';
import { BookmarkPlus, LayoutList, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getPlatform } from '../../shared/platforms.ts';
import type { Post, PostTemplate } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useMe } from '../lib/auth.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, PlatformBadge, Spinner } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';

export function useTemplates() {
  return useQuery({ queryKey: keys.templates, queryFn: () => api.get<PostTemplate[]>('/api/post-templates'), staleTime: 60_000 });
}

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: keys.templates });
}

/** Gönderinin iskeletini (metin, etiketler, görsel istemi, marka, kareler) şablon olarak kaydeder. */
export function SaveTemplateDialog({ post, open, onClose }: { post: Post; open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setName(post.title || '');
  }, [open, post.title]);

  const save = async () => {
    setBusy(true);
    const saved = await attempt(() => api.post<PostTemplate>('/api/post-templates', { postId: post.id, name }), 'Şablon kaydedildi.');
    setBusy(false);
    if (!saved) return;
    refresh();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Şablon olarak kaydet"
      description="Metin, etiketler, görsel istemi, marka, biçim ve kaydırmalı kareler şablona girer; görseller ve tarih girmez. İçerik sayfasındaki “Şablondan” ile yeni taslak açarsınız."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? <Spinner /> : <BookmarkPlus />} Kaydet
          </button>
        </>
      }
    >
      <Field label="Şablon adı" hint="Değişecek yerleri metinde [köşeli parantez] içinde bırakabilirsiniz: “[ürün] şimdi raflarda”.">
        <input className="input" autoFocus maxLength={80} value={name} placeholder="ör. Haftanın ürünü" onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && name.trim() && void save()} />
      </Field>
    </Dialog>
  );
}

/** İçerik ve takvim sayfalarında: şablondan yeni taslak. */
export function TemplatePicker({ brandId, scheduledAt }: { brandId?: string | null; scheduledAt?: string | null }) {
  const templates = useTemplates();
  const navigate = useNavigate();
  const me = useMe();
  const list = templates.data ?? [];

  const use = async (template: PostTemplate, close: () => void) => {
    close();
    const post = await attempt(() => api.post<Post>(`/api/post-templates/${template.id}/use`, { brandId: brandId || undefined, scheduledAt: scheduledAt ?? undefined }));
    if (!post) return;
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    navigate(`/icerik/${post.id}`);
  };

  const remove = async (template: PostTemplate) => {
    const ok = await confirmDialog({ title: `“${template.name}” şablonu silinsin mi?`, body: 'Bu şablondan açılmış gönderiler etkilenmez.', confirm: 'Sil', danger: true });
    if (ok && (await attempt(() => api.del(`/api/post-templates/${template.id}`), 'Şablon silindi.'))) refresh();
  };

  return (
    <Popover
      placement="bottom-end"
      className="w-[min(22rem,calc(100vw-1.5rem))] !p-1.5"
      trigger={(props) => (
        <button type="button" className="btn btn-outline" {...props}>
          <LayoutList /> Şablondan
        </button>
      )}
    >
      {(close) =>
        list.length ? (
          <ul className="max-h-80 overflow-y-auto">
            {list.map((template) => (
              <li key={template.id} className="group flex items-center gap-1">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-sunken" onClick={() => void use(template, close)}>
                  <PlatformBadge platform={template.platform} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9rem] font-medium">{template.name}</span>
                    <span className="block truncate text-[0.78rem] text-ink-3">
                      {getPlatform(template.platform).label}
                      {template.useCount ? ` · ${template.useCount} kez kullanıldı` : ''}
                    </span>
                  </span>
                </button>
                {(me.role === 'owner' || !template.userId || template.userId === me.id) && (
                  <button
                    type="button"
                    aria-label={`${template.name} şablonunu sil`}
                    className="grid h-7 w-7 flex-none place-items-center rounded-md text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-sunken hover:text-danger focus-visible:opacity-100"
                    onClick={() => void remove(template)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3 py-4 text-[0.85rem] leading-relaxed text-ink-3">
            Henüz şablon yok. Sık kullandığınız bir gönderiyi açıp “⋯” menüsünden “Şablon olarak kaydet” deyin.
          </p>
        )
      }
    </Popover>
  );
}
