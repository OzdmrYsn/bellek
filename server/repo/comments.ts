import type { PostComment } from '../../shared/types.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { getPost } from './content.ts';
import { Invalid, NotFound } from './entities.ts';

function toComment(row: Row): PostComment {
  return {
    id: String(row.id),
    postId: String(row.post_id),
    userId: (row.user_id as string | null) ?? null,
    body: String(row.body),
    mentions: parseJson<string[]>(row.mentions, []),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function activeMembers(ids: unknown): string[] {
  const wanted = Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string'))].slice(0, 30) : [];
  if (!wanted.length) return [];
  const marks = wanted.map(() => '?').join(',');
  return all<{ id: string }>(`SELECT id FROM users WHERE disabled_at IS NULL AND id IN (${marks})`, ...wanted).map((row) => row.id);
}

function cleanBody(value: unknown): string {
  const body = String(value ?? '').trim().slice(0, 4000);
  if (!body) throw new Invalid('Bir yorum yazın.');
  return body;
}

export function listComments(postId: string): PostComment[] {
  return all<Row>(`SELECT * FROM post_comments WHERE post_id = ? AND deleted_at IS NULL ORDER BY created_at, id`, postId).map(toComment);
}

export function getComment(id: string): PostComment | undefined {
  const row = get<Row>(`SELECT * FROM post_comments WHERE id = ? AND deleted_at IS NULL`, id);
  return row ? toComment(row) : undefined;
}

/** Yorumu yazar; anılan ve daha önce yorum yazmış üyeler (yazar hariç) döner ki bildirim gitsin. */
export function addComment(postId: string, input: { body?: unknown; mentions?: unknown }): { comment: PostComment; notify: { mentioned: string[]; following: string[] } } {
  const post = getPost(postId);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  const body = cleanBody(input.body);
  const author = currentUserId();
  const mentions = activeMembers(input.mentions).filter((id) => id !== author);
  const following = all<{ user_id: string }>(
    `SELECT DISTINCT user_id FROM post_comments WHERE post_id = ? AND deleted_at IS NULL AND user_id IS NOT NULL`, postId,
  ).map((row) => row.user_id).filter((id) => id !== author && !mentions.includes(id));
  const id = newId('cm');
  const stamp = now();
  run(
    `INSERT INTO post_comments (id, post_id, user_id, body, mentions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, postId, author, body, JSON.stringify(mentions), stamp, stamp,
  );
  emit({ type: 'comments.changed', postId });
  return { comment: getComment(id)!, notify: { mentioned: mentions, following: activeMembers(following) } };
}

export function editComment(id: string, body: unknown): PostComment {
  const comment = getComment(id);
  if (!comment) throw new NotFound('Yorum bulunamadı.');
  run(`UPDATE post_comments SET body = ?, updated_at = ? WHERE id = ?`, cleanBody(body), now(), id);
  emit({ type: 'comments.changed', postId: comment.postId });
  return getComment(id)!;
}

export function removeComment(id: string): void {
  const comment = getComment(id);
  if (!comment) throw new NotFound('Yorum bulunamadı.');
  run(`UPDATE post_comments SET deleted_at = ? WHERE id = ?`, now(), id);
  emit({ type: 'comments.changed', postId: comment.postId });
}
