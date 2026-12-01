import { useQuery } from '@tanstack/react-query';
import { AtSign, MessageCircle, MoreHorizontal, Pencil, Send, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { PostComment, TeamMember } from '../../shared/types.ts';
import { can } from '../../shared/permissions.ts';
import { api } from '../lib/api.ts';
import { useMe } from '../lib/auth.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { keys, queryClient, useApp } from '../lib/queries.ts';
import { attempt, confirmDialog } from '../lib/store.ts';
import { IconButton, Spinner, UserAvatar } from '../ui/kit.tsx';
import { Menu, Popover } from '../ui/Popover.tsx';

function useComments(postId: string) {
  return useQuery({ queryKey: keys.comments(postId), queryFn: () => api.get<PostComment[]>(`/api/posts/${postId}/comments`) });
}

function refresh(postId: string): void {
  void queryClient.invalidateQueries({ queryKey: keys.comments(postId) });
}

function MentionPicker({ members, value, onChange }: { members: TeamMember[]; value: string[]; onChange: (next: string[]) => void }) {
  if (!members.length) return null;
  return (
    <Popover
      placement="top-start"
      className="w-60 !p-1.5"
      trigger={(props) => (
        <button type="button" {...props} className="btn btn-ghost btn-sm !h-7" title="Bir takım arkadaşını anın; ona bildirim gider">
          <AtSign /> Anın
        </button>
      )}
    >
      {() => (
        <ul role="listbox" aria-label="Anılacak üyeler" aria-multiselectable>
          {members.map((member) => {
            const on = value.includes(member.id);
            return (
              <li key={member.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={cx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[0.88rem] hover:bg-sunken', on && 'font-semibold')}
                  onClick={() => onChange(on ? value.filter((id) => id !== member.id) : [...value, member.id])}
                >
                  <UserAvatar user={member} size={20} />
                  <span className="min-w-0 flex-1 truncate">{member.name}</span>
                  {on && <span className="text-accent-text">✓</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}

function CommentRow({ comment, members }: { comment: PostComment; members: TeamMember[] }) {
  const me = useMe();
  const author = members.find((member) => member.id === comment.userId);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(comment.body);
  const mine = comment.userId === me.id || me.role === 'owner';
  const canRemove = mine || can(me, 'content.delete');
  const mentioned = comment.mentions.map((id) => members.find((member) => member.id === id)?.name).filter(Boolean);

  const save = async () => {
    if (!text.trim() || text.trim() === comment.body) {
      setEditing(false);
      setText(comment.body);
      return;
    }
    if (await attempt(() => api.patch(`/api/posts/comments/${comment.id}`, { body: text }))) {
      setEditing(false);
      refresh(comment.postId);
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({ title: 'Yorum silinsin mi?', confirm: 'Sil', danger: true });
    if (ok && (await attempt(() => api.del(`/api/posts/comments/${comment.id}`)))) refresh(comment.postId);
  };

  return (
    <li className="group flex gap-3 py-3">
      {author ? <UserAvatar user={author} size={28} /> : <span className="h-7 w-7 flex-none rounded-full bg-sunken" />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[0.82rem]">
          <span className="font-semibold">{author?.name ?? 'Eski üye'}</span>
          <span className="text-ink-3" title={dateTime(comment.createdAt)}>
            {timeAgo(comment.createdAt)}
            {comment.updatedAt !== comment.createdAt && ' · düzenlendi'}
          </span>
        </p>
        {editing ? (
          <div className="mt-1">
            <textarea className="input" rows={2} autoFocus value={text} onChange={(event) => setText(event.target.value)} />
            <div className="mt-1.5 flex gap-1.5">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()}>Kaydet</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(false); setText(comment.body); }}>Vazgeç</button>
            </div>
          </div>
        ) : (
          <p className="mt-0.5 text-[0.92rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.body}</p>
        )}
        {mentioned.length > 0 && <p className="mt-1 text-[0.78rem] text-accent-text">@{mentioned.join(', @')}</p>}
      </div>
      {(mine || canRemove) && !editing && (
        <div className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <Menu
            trigger={(props) => (
              <IconButton label="Yorum seçenekleri" size="sm" {...props}>
                <MoreHorizontal />
              </IconButton>
            )}
            items={[
              { label: 'Düzenle', icon: <Pencil />, onSelect: () => setEditing(true), hidden: !mine },
              { label: 'Sil', icon: <Trash2 />, danger: true, onSelect: () => void remove(), hidden: !canRemove },
            ]}
          />
        </div>
      )}
    </li>
  );
}

/** Gönderinin altındaki ekip içi yorumlar; görüntüleme yetkisi olan herkes yazabilir. */
export function PostComments({ postId }: { postId: string }) {
  const app = useApp();
  const me = useMe();
  const comments = useComments(postId);
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const members = app.team.members;
  const others = members.filter((member) => member.id !== me.id);
  const list = comments.data ?? [];

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const created = await attempt(() => api.post<PostComment>(`/api/posts/${postId}/comments`, { body: text, mentions }));
    setBusy(false);
    if (!created) return;
    setText('');
    setMentions([]);
    refresh(postId);
  };

  return (
    <section aria-label="Ekip yorumları" className="border-t border-line pt-6">
      <h2 className="flex items-center gap-2 text-[1rem] font-semibold">
        <MessageCircle className="h-4 w-4 text-ink-3" /> Ekip yorumları
        {list.length > 0 && <span className="meta">{list.length}</span>}
      </h2>
      <p className="hint mt-0.5">Yalnızca takım görür; müşteri onay sayfasında çıkmaz.</p>

      {comments.isLoading ? (
        <div className="grid h-16 place-items-center text-ink-3"><Spinner /></div>
      ) : list.length > 0 ? (
        <ul className="mt-2 divide-y divide-line">
          {list.map((comment) => (
            <CommentRow key={comment.id} comment={comment} members={members} />
          ))}
        </ul>
      ) : null}

      <div className="mt-3 rounded-xl border border-line bg-surface focus-within:border-line-strong">
        <textarea
          className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[0.93rem] leading-relaxed outline-none"
          rows={2}
          placeholder="Bir not bırakın: “görseli daha sıcak yapalım”, “metin onaylandı”…"
          aria-label="Yorum"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-1.5 px-2 pb-2">
          <MentionPicker members={others} value={mentions} onChange={setMentions} />
          {mentions.map((id) => {
            const member = members.find((item) => item.id === id);
            return member ? (
              <span key={id} className="chip !h-7 !pr-1">
                @{member.name}
                <button type="button" aria-label={`${member.name} anmasını kaldır`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-sunken" onClick={() => setMentions(mentions.filter((item) => item !== id))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null;
          })}
          <span className="flex-1" />
          <span className="hint max-sm:hidden">⌘↵ gönderir</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={() => void send()}>
            {busy ? <Spinner /> : <Send />} Gönder
          </button>
        </div>
      </div>
    </section>
  );
}
