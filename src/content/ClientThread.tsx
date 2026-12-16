import { useQuery } from '@tanstack/react-query';
import { MessagesSquare, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { can } from '../../shared/permissions.ts';
import type { ClientComment, PortalInfo, Post } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { queryClient, useApp } from '../lib/queries.ts';
import { attempt } from '../lib/store.ts';
import { Spinner } from '../ui/kit.tsx';

export const clientCommentsKey = (postId: string) => ['client-comments', postId] as const;

/**
 * Müşteri portalındaki yazışma, ekibin gördüğü yüzüyle: müşterinin yorumları ve ekibin
 * yanıtları. Buraya yazılan yanıtı müşteri portalda görür; ekibin iç yorumlarından ayrıdır.
 * Markanın portalı yoksa ve yazışma da yoksa hiç görünmez.
 */
export function ClientThread({ post }: { post: Post }) {
  const app = useApp();
  const canEdit = can(app.me, 'content.edit');
  const comments = useQuery({ queryKey: clientCommentsKey(post.id), queryFn: () => api.get<ClientComment[]>(`/api/posts/${post.id}/client-comments`) });
  const portal = useQuery({
    queryKey: ['portal', post.brandId ?? ''],
    enabled: !!post.brandId,
    queryFn: () => api.get<PortalInfo | null>(`/api/portals/${post.brandId}`),
  });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = comments.data ?? [];
  if (!list.length && !portal.data) return null;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const next = await attempt(() => api.post<ClientComment[]>(`/api/posts/${post.id}/client-comments`, { body: text }));
    setBusy(false);
    if (!next) return;
    queryClient.setQueryData(clientCommentsKey(post.id), next);
    setText('');
  };

  return (
    <div className="mt-4 rounded-xl border border-line p-3.5">
      <p className="flex items-center gap-1.5 text-[0.86rem] font-medium">
        <MessagesSquare className="h-4 w-4 text-ink-3" /> Müşteriyle yazışma
        <span className="font-normal text-ink-3">· müşteri portalda görür</span>
      </p>
      {list.length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-2">
          {list.map((comment) => (
            <li key={comment.id} className={cx('max-w-[92%] rounded-2xl px-3 py-2 text-[0.88rem] leading-relaxed', comment.fromTeam ? 'ml-auto bg-sunken' : 'bg-accent-soft')}>
              <p className="text-[0.74rem] text-ink-3">
                {comment.authorName}{comment.fromTeam ? '' : ' · müşteri'} · <span title={dateTime(comment.createdAt)}>{timeAgo(comment.createdAt)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint mt-1.5">Müşteri bu gönderinin altına yazarsa burada görünür; siz de önce yazabilirsiniz.</p>
      )}
      {canEdit && (
        <form onSubmit={send} className="mt-2.5 flex items-end gap-2">
          <textarea
            className="input min-h-9 flex-1 py-2 text-[0.88rem]"
            rows={1}
            maxLength={2000}
            placeholder="Müşteriye yanıt…"
            aria-label="Müşteriye yanıt"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="btn btn-outline btn-sm !h-9 flex-none" disabled={busy || !text.trim()}>
            {busy ? <Spinner /> : <Send />} Gönder
          </button>
        </form>
      )}
    </div>
  );
}
