import { CalendarClock, CircleDot, Stamp, Tag, Trash2, UserCheck, X } from 'lucide-react';
import { useState } from 'react';
import { POST_STATUSES } from '../../shared/platforms.ts';
import type { Entity, Post, TeamMember } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { queryClient, refreshApp } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { UserAvatar } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';

interface BulkResult {
  count: number;
  skipped: number;
}

/** İçerik listesinde seçili gönderiler için alttan çıkan eylem çubuğu. */
export function BulkBar({
  posts, brands, members, canEdit, canDelete, canApprove = false, onDone,
}: { posts: Post[]; brands: Entity[]; members: TeamMember[]; canEdit: boolean; canDelete: boolean; canApprove?: boolean; onDone: () => void }) {
  const ids = posts.map((post) => post.id);
  const [days, setDays] = useState('7');

  const shift = async (n: number) => {
    // Planlı bir gönderi geçmişe kayarsa yayın zamanı hemen “geldi” sayılır: bildirim ve webhook gider.
    const now = Date.now();
    const intoPast = posts.filter((post) => {
      if (post.status !== 'scheduled' || !post.scheduledAt) return false;
      const moved = new Date(post.scheduledAt);
      moved.setDate(moved.getDate() + n);
      return moved.getTime() <= now && new Date(post.scheduledAt).getTime() > now;
    }).length;
    if (intoPast) {
      const ok = await confirmDialog({
        title: `${intoPast} planlı gönderinin tarihi geçmişe düşecek`,
        body: 'Bunlar için hemen “Yayın zamanı geldi” bildirimi ve bağlıysa otomatik paylaşım webhook’u gider. Yine de kaydırılsın mı?',
        confirm: 'Kaydır',
        danger: true,
      });
      if (!ok) return;
    }
    await run({ action: 'shift', days: n }, (r) => `${r.count - r.skipped} gönderinin tarihi ${Math.abs(n)} gün ${n > 0 ? 'ileri' : 'geri'} alındı.${r.skipped ? ` ${r.skipped} tarihsiz gönderi atlandı.` : ''}`);
  };

  const run = async (body: Record<string, unknown>, message: (result: BulkResult) => string) => {
    const result = await attempt(() => api.post<BulkResult>('/api/posts/bulk', { ids, ...body }));
    if (!result) return;
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    void queryClient.invalidateQueries({ queryKey: ['post'] });
    void refreshApp();
    toast(message(result), 'ok');
    onDone();
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `${ids.length} gönderi çöp kutusuna taşınsın mı?`,
      body: 'Ayarlar → Çöp kutusu bölümünden geri getirebilirsiniz.',
      confirm: 'Çöpe taşı',
      danger: true,
    });
    if (ok) await run({ action: 'delete' }, (r) => `${r.count} gönderi çöp kutusuna taşındı.`);
  };

  const item = 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[0.88rem] hover:bg-sunken';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-4" style={{ zIndex: 'var(--z-sticky)' }}>
      <div className="pop pointer-events-auto flex animate-rise flex-wrap items-center gap-1 !rounded-2xl py-1.5 pr-1.5 pl-4">
        <span className="mr-2 text-[0.9rem] font-medium">{ids.length} seçili</span>
        {canEdit && (
          <>
            <Popover
              placement="top-start"
              className="w-48 !p-1.5"
              trigger={(props) => (
                <button type="button" className="btn btn-ghost btn-sm" {...props}>
                  <CircleDot /> Durum
                </button>
              )}
            >
              {(close) => (
                <div>
                  {POST_STATUSES.map((status) => (
                    <button key={status.id} type="button" className={item} onClick={() => { close(); void run({ action: 'status', status: status.id }, (r) => `${r.count} gönderi “${status.label}” yapıldı.`); }}>
                      {status.label}
                    </button>
                  ))}
                </div>
              )}
            </Popover>
            <Popover
              placement="top-start"
              className="w-56 !p-1.5"
              trigger={(props) => (
                <button type="button" className="btn btn-ghost btn-sm" {...props}>
                  <Tag /> Marka
                </button>
              )}
            >
              {(close) => (
                <div className="max-h-64 overflow-y-auto">
                  {brands.map((brand) => (
                    <button key={brand.id} type="button" className={item} onClick={() => { close(); void run({ action: 'brand', brandId: brand.id }, (r) => `${r.count} gönderi ${brand.name} markasına bağlandı.`); }}>
                      {brand.name}
                    </button>
                  ))}
                  <button type="button" className={`${item} text-ink-3`} onClick={() => { close(); void run({ action: 'brand', brandId: null }, (r) => `${r.count} gönderinin markası kaldırıldı.`); }}>
                    Markasız yap
                  </button>
                </div>
              )}
            </Popover>
            {members.length > 1 && (
              <Popover
                placement="top-start"
                className="w-56 !p-1.5"
                trigger={(props) => (
                  <button type="button" className="btn btn-ghost btn-sm" {...props}>
                    <UserCheck /> Sorumlu
                  </button>
                )}
              >
                {(close) => (
                  <div className="max-h-64 overflow-y-auto">
                    {members.map((member) => (
                      <button key={member.id} type="button" className={item} onClick={() => { close(); void run({ action: 'assign', assigneeId: member.id }, (r) => `${r.count} gönderi ${member.name} üyesine atandı.`); }}>
                        <UserAvatar user={member} size={18} /> {member.name}
                      </button>
                    ))}
                    <button type="button" className={`${item} text-ink-3`} onClick={() => { close(); void run({ action: 'assign', assigneeId: null }, (r) => `${r.count} gönderinin sorumlusu kaldırıldı.`); }}>
                      Sorumluyu kaldır
                    </button>
                  </div>
                )}
              </Popover>
            )}
            <Popover
              placement="top-start"
              className="w-60 !p-3"
              trigger={(props) => (
                <button type="button" className="btn btn-ghost btn-sm" {...props}>
                  <CalendarClock /> Tarihi kaydır
                </button>
              )}
            >
              {(close) => (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    close();
                    void shift(Math.round(Number(days)));
                  }}
                >
                  <div className="flex flex-wrap gap-1">
                    {[-7, -1, 1, 7].map((value) => (
                      <button key={value} type="button" className="chip !h-7" onClick={() => setDays(String(value))}>
                        {value > 0 ? `+${value}` : value} gün
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[0.85rem]">
                    <input className="input !h-8 !w-20" type="number" min={-365} max={365} value={days} onChange={(event) => setDays(event.target.value)} aria-label="Kaç gün" />
                    gün
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!Number(days)}>Kaydır</button>
                  <p className="hint">Tarihsiz gönderiler değişmez; saatler korunur.</p>
                </form>
              )}
            </Popover>
          </>
        )}
        {canApprove && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void run({ action: 'approve' }, (r) => `${r.count} gönderi ekip onayından geçti.`)}
            title="Seçili gönderilere ekip onayı verir"
          >
            <Stamp /> Onayla
          </button>
        )}
        {canDelete && (
          <button type="button" className="btn btn-ghost btn-sm !text-danger" onClick={() => void remove()}>
            <Trash2 /> Sil
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Seçimi temizle" onClick={onDone}>
          <X />
        </button>
      </div>
    </div>
  );
}
