import { Check, Send, Stamp, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { can } from '../../shared/permissions.ts';
import type { Post } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { keys, queryClient, useApp } from '../lib/queries.ts';
import { attempt } from '../lib/store.ts';
import { Notice, Spinner } from '../ui/kit.tsx';

export const APPROVAL_LABEL = { pending: 'Ekip onayı bekliyor', approved: 'Ekip onayladı', changes: 'Ekip düzeltme istedi' } as const;

type Composer = 'request' | 'changes' | null;

/**
 * Ekip onayı: müşteriye gitmeden önce takımdan “İçerik onaylayabilir” yetkisi olan biri bakar.
 * Gönderen onaya yollar (isterse bir not ekler), onaylayan onaylar ya da neyin düzeltileceğini
 * yazar. Onaylandıktan sonra metin ya da medya değişirse onay yeniden beklemeye düşer.
 */
export function ApprovalSection({ post, flush, required }: { post: Post; flush: () => Promise<void>; required: boolean }) {
  const app = useApp();
  const canEdit = can(app.me, 'content.edit');
  const canApprove = can(app.me, 'content.approve');
  const [composer, setComposer] = useState<Composer>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const approval = post.approval;
  const who = (id: string | null | undefined) => (id ? app.team.members.find((member) => member.id === id)?.name || 'Bir üye' : 'Bir üye');

  const call = async (run: () => Promise<Post>, message?: string) => {
    setBusy(true);
    await flush();
    const next = await attempt(run, message);
    setBusy(false);
    if (!next) return;
    queryClient.setQueryData(keys.post(post.id), next);
    setComposer(null);
    setNote('');
  };
  const request = () => call(() => api.post<Post>(`/api/posts/${post.id}/approval`, { note }), 'Ekip onayına gönderildi.');
  const decide = (decision: 'approved' | 'changes') =>
    call(() => api.post<Post>(`/api/posts/${post.id}/approval/decision`, { decision, note }), decision === 'approved' ? 'Onaylandı.' : 'Düzeltme istendi.');
  const withdraw = () => call(() => api.del<Post>(`/api/posts/${post.id}/approval`));

  return (
    <section id="gonderi-ekip-onayi" aria-labelledby="ekip-onayi-baslik">
      <div className="mb-2 flex items-end justify-between gap-3">
        <span id="ekip-onayi-baslik" className="label !mb-0">Ekip onayı</span>
        {approval && (
          <span className={cx('text-[0.8rem] font-medium', approval.status === 'approved' ? 'text-ok' : approval.status === 'changes' ? 'text-warn' : 'text-ink-3')}>
            {APPROVAL_LABEL[approval.status]}
          </span>
        )}
      </div>

      {!approval && (
        <p className="hint mb-2.5 max-w-[34rem]">
          Müşteriye göndermeden önce takımdan onaylama yetkisi olan biri baksın.
          {required && ' Takımınızda müşteri onay bağlantısı ekip onayından sonra açılıyor.'}
        </p>
      )}
      {approval?.status === 'pending' && (
        <Notice>
          <span className="font-medium">
            {approval.reopened ? 'Onaylandıktan sonra değişti; yeniden onay bekliyor' : `${who(approval.requestedBy)} onay istedi`}
          </span>
          {approval.requestedAt && !approval.reopened && <span className="opacity-80" title={dateTime(approval.requestedAt)}> · {timeAgo(approval.requestedAt)}</span>}
          {approval.note && !approval.reopened && <p className="mt-1 whitespace-pre-wrap text-ink">“{approval.note}”</p>}
        </Notice>
      )}
      {approval && approval.status !== 'pending' && (
        <Notice level={approval.status === 'approved' ? 'ok' : 'warn'}>
          <span className="font-medium">
            {who(approval.decidedBy)} {approval.status === 'approved' ? 'onayladı' : 'düzeltme istedi'}
          </span>
          {approval.decidedAt && <span className="opacity-80"> · {dateTime(approval.decidedAt)}</span>}
          {approval.note && <p className="mt-1 whitespace-pre-wrap text-ink">“{approval.note}”</p>}
        </Notice>
      )}

      {composer ? (
        <form
          className="mt-2.5 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void (composer === 'request' ? request() : decide('changes'));
          }}
        >
          <textarea
            className="input min-h-20 py-2 text-[0.9rem]"
            autoFocus
            maxLength={600}
            aria-label={composer === 'request' ? 'Onaylayana not' : 'Neyin düzeltilmesi gerekiyor'}
            placeholder={composer === 'request' ? 'İsterseniz bir not ekleyin: neye bakılmalı, ne zamana kadar?' : 'Neyin değişmesi gerekiyor?'}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setComposer(null)}>Vazgeç</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (composer === 'changes' && !note.trim())}>
              {busy ? <Spinner /> : composer === 'request' ? <Send /> : <X />} {composer === 'request' ? 'Onaya gönder' : 'Düzeltme iste'}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {canEdit && (!approval || approval.status === 'changes') && (
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setComposer('request')}>
              <Send /> {approval ? 'Yeniden onaya gönder' : 'Onaya gönder'}
            </button>
          )}
          {canApprove && approval?.status !== 'approved' && (
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => void decide('approved')}>
              {busy ? <Spinner /> : <Check />} Onayla
            </button>
          )}
          {canApprove && approval?.status === 'pending' && (
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setComposer('changes')}>
              <Stamp /> Düzeltme iste
            </button>
          )}
          {canEdit && approval && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void withdraw()} title="Ekip onayını kaldırır; gönderi yeniden onaya gönderilebilir.">
              <Undo2 /> {approval.status === 'pending' ? 'Geri çek' : 'Onayı kaldır'}
            </button>
          )}
        </div>
      )}
      {!canEdit && !canApprove && !approval && <p className="hint">Onaya göndermek için “İçerik hazırlayabilir” yetkisi gerekir.</p>}
      {!canApprove && approval?.status === 'pending' && (
        <p className="hint mt-2">Onaylama yetkisi olan üyelere bildirim gitti; karar verilince size haber gelir.</p>
      )}
    </section>
  );
}
