import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, RefreshCw, Users } from 'lucide-react';
import { useState } from 'react';
import type { EntityDetail, PortalInfo } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { copyText, timeAgo } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Notice, Spinner } from '../ui/kit.tsx';

const key = (brandId: string) => ['portal', brandId] as const;

/**
 * Markanın müşteri portalı: müşteriye bir kez gönderilen kalıcı bağlantı. Müşteri planlı ve
 * yayınlanmış gönderileri görür, onaylar, düzeltme ister, yazışır. İsteğe bağlı şifre,
 * bağlantıyı yenileme ve portalı kapatma buradan.
 */
export function PortalDialog({ entity, open, onClose, canEdit }: { entity: EntityDetail; open: boolean; onClose: () => void; canEdit: boolean }) {
  const app = useApp();
  const query = useQuery({ queryKey: key(entity.id), enabled: open, queryFn: () => api.get<PortalInfo | null>(`/api/portals/${entity.id}`) });
  const portal = query.data ?? null;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const url = portal ? `${window.location.origin}/portal/${portal.token}` : '';
  const set = (next: PortalInfo | null) => queryClient.setQueryData(key(entity.id), next);

  const run = async <T,>(work: () => Promise<T>, message?: string) => {
    setBusy(true);
    const result = await attempt(work, message);
    setBusy(false);
    return result;
  };

  const enable = async () => {
    const next = await run(() => api.post<PortalInfo>(`/api/portals/${entity.id}`));
    if (next) {
      set(next);
      if (await copyText(`${window.location.origin}/portal/${next.token}`)) toast('Portal açıldı; bağlantı kopyalandı.', 'ok');
    }
  };
  const savePassword = async (value: string | null) => {
    const next = await run(() => api.patch<PortalInfo>(`/api/portals/${entity.id}`, { password: value }), value ? 'Şifre kaydedildi.' : 'Şifre kaldırıldı.');
    if (next) {
      set(next);
      setPassword('');
    }
  };
  const rotate = async () => {
    const ok = await confirmDialog({
      title: 'Bağlantı yenilensin mi?',
      body: 'Eski bağlantı artık açılmaz; müşterinize yenisini göndermeniz gerekir. Yorumlar ve kararlar yerinde kalır.',
      confirm: 'Yenile',
    });
    if (!ok) return;
    const next = await run(() => api.patch<PortalInfo>(`/api/portals/${entity.id}`, { rotate: true }), 'Yeni bağlantı hazır.');
    if (next) set(next);
  };
  const close = async () => {
    const ok = await confirmDialog({
      title: 'Portal kapatılsın mı?',
      body: 'Bağlantı çalışmaz. Yeniden açarsanız yeni bir bağlantı oluşur; müşterinin yazdıkları gönderilerde kalır.',
      confirm: 'Kapat',
      danger: true,
    });
    if (!ok) return;
    if (await run(() => api.del(`/api/portals/${entity.id}`), 'Portal kapatıldı.')) set(null);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="Müşteri portalı"
      description={`${entity.name} için tek ve kalıcı bir bağlantı. Müşteriniz hesap açmadan planlı ve yayınlanmış gönderileri görür, onaylar, düzeltme ister ve gönderi altında sizinle yazışır. Taslaklar, fikirler ve ekibin iç yorumları görünmez.`}
      footer={<button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>}
    >
      {query.isLoading ? (
        <div className="grid h-24 place-items-center text-ink-3"><Spinner /></div>
      ) : !portal ? (
        <div className="flex flex-col items-start gap-3">
          {app.settings.workflow.internalApproval && (
            <Notice>Takımınızda ekip onayı açık: yayınlanmamış gönderiler portalda ancak ekip onayından sonra görünür.</Notice>
          )}
          <button type="button" className="btn btn-primary" disabled={busy || !canEdit} onClick={() => void enable()}>
            {busy ? <Spinner /> : <Users />} Portalı aç
          </button>
          {!canEdit && <p className="hint">Portal açmak için “İçerik hazırlayabilir” yetkisi gerekir.</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <span className="label">Bağlantı</span>
            <div className="flex gap-2">
              <input className="input min-w-0 flex-1 font-mono !text-[0.8rem]" readOnly aria-label="Portal bağlantısı" value={url} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="btn btn-outline flex-none" onClick={async () => (await copyText(url)) && toast('Bağlantı kopyalandı.', 'ok')}>
                <Copy /> Kopyala
              </button>
            </div>
            <p className="hint mt-1.5">
              {portal.lastSeenAt ? `Müşteri en son ${timeAgo(portal.lastSeenAt)} baktı.` : 'Müşteri henüz açmadı.'}
              {app.app.local && ' Bellek şu an yalnızca bu bilgisayardan açılıyor; bağlantıyı başkasıyla paylaşmak için Bellek’i ağa ya da bir sunucuya açın.'}
            </p>
          </div>

          {canEdit && (
            <div>
              <span className="label">Şifre</span>
              <p className="hint mb-2">
                {portal.hasPassword ? 'Portal şifreyle korunuyor; şifreyi değiştirmek açık oturumları kapatır.' : 'İsteğe bağlı: bağlantı başkasının eline geçse bile şifreyi bilmeyen giremez.'}
              </p>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (password.trim().length >= 6) void savePassword(password);
                }}
              >
                <input
                  className="input min-w-0 flex-1"
                  type="text"
                  autoComplete="off"
                  placeholder={portal.hasPassword ? 'Yeni şifre (en az 6 karakter)' : 'Şifre (en az 6 karakter)'}
                  aria-label="Portal şifresi"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button type="submit" className="btn btn-outline flex-none" disabled={busy || password.trim().length < 6}>
                  <KeyRound /> Kaydet
                </button>
              </form>
              {portal.hasPassword && (
                <button type="button" className="btn btn-ghost btn-sm mt-1.5" disabled={busy} onClick={() => void savePassword(null)}>
                  Şifreyi kaldır
                </button>
              )}
            </div>
          )}

          {canEdit && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void rotate()}>
                <RefreshCw /> Bağlantıyı yenile
              </button>
              <button type="button" className="btn btn-ghost btn-sm !text-danger" disabled={busy} onClick={() => void close()}>
                Portalı kapat
              </button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
