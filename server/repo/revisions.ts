import type { PostRevision, RevisionSource } from '../../shared/types.ts';
import { currentTab, currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, type Row } from '../db.ts';

// Gönderinin yazı alanlarının (başlık, metin, etiketler, görsel tarifi, notlar) sürüm
// geçmişi. Her değişiklikten sonra en yeni sürüm gönderinin şimdiki hâlini tutar; böylece
// geçmişteki her durum listededir. Aynı kişinin aynı sekmedeki on dakika içindeki elle
// düzenlemeleri tek sürümde birleşir ki her tuş vuruşu ayrı bir sürüm olmasın; iki
// sekmeden yazılanlar ayrı kalır, çakışmada seçilmeyen metin de kaybolmaz. Yapay zekâ
// yazdığında ya da eski bir sürüme dönüldüğünde her zaman yeni sürüm açılır.
// Sıra, saat yerine ekleme sırasıyla (rowid) tutulur; saat geri alınsa da bozulmaz.

export const REVISION_LIMIT = 20;
const MERGE_MS = 10 * 60 * 1000;

export interface PostText {
  title: string;
  caption: string;
  /** JSON dizisi olarak saklanan etiketler. */
  hashtags: string;
  imagePrompt: string;
  notes: string;
}

function textOf(row: Row): PostText {
  return {
    title: String(row.title ?? ''),
    caption: String(row.caption ?? ''),
    hashtags: String(row.hashtags ?? '[]'),
    imagePrompt: String(row.image_prompt ?? ''),
    notes: String(row.notes ?? ''),
  };
}

function sameText(a: PostText, b: PostText): boolean {
  return a.title === b.title && a.caption === b.caption && a.hashtags === b.hashtags && a.imagePrompt === b.imagePrompt && a.notes === b.notes;
}

function empty(text: PostText): boolean {
  return !text.title.trim() && !text.caption.trim() && text.hashtags === '[]' && !text.imagePrompt.trim() && !text.notes.trim();
}

function toRevision(row: Row, current: PostText): PostRevision {
  const text = textOf(row);
  return {
    id: String(row.id),
    postId: String(row.post_id),
    title: text.title,
    caption: text.caption,
    hashtags: parseJson<string[]>(text.hashtags, []),
    imagePrompt: text.imagePrompt,
    notes: text.notes,
    source: String(row.source) as RevisionSource,
    userId: (row.user_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    current: sameText(text, current),
  };
}

function insert(postId: string, text: PostText, source: RevisionSource, userId: string | null, stamp: string, tab: string | null = null): void {
  run(
    `INSERT INTO post_revisions (id, post_id, title, caption, hashtags, image_prompt, notes, source, user_id, tab, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('rv'), postId, text.title, text.caption, text.hashtags, text.imagePrompt, text.notes, source, userId, tab, stamp, stamp,
  );
}

/**
 * Yazı alanları değiştiğinde çağrılır. `before` değişiklikten önceki, `after` sonraki hâldir;
 * `changedAt` değişiklikten önceki son düzenleme zamanıdır (ilk sürümün tarihi olur).
 */
export function recordRevision(postId: string, before: PostText, after: PostText, source: RevisionSource, changedAt: string): void {
  if (sameText(before, after)) return;
  const userId = currentUserId();
  const tab = currentTab();
  const stamp = now();
  const latest = get<Row>(`SELECT * FROM post_revisions WHERE post_id = ? ORDER BY rowid DESC LIMIT 1`, postId);
  // Geçmiş tutulmadan önce yazılmış (ya da yükseltmeden önceki) metin ilk sürüm olarak saklanır.
  if (!latest && !empty(before)) insert(postId, before, 'original', null, changedAt);
  const latestMatches = !!latest && sameText(textOf(latest), before);
  const mergeable =
    latest &&
    source === 'edit' &&
    latest.source === 'edit' &&
    (latest.user_id ?? null) === userId &&
    (latest.tab ?? null) === tab &&
    Date.now() - new Date(String(latest.created_at)).getTime() < MERGE_MS &&
    // En yeni sürüm gerçekten bir önceki hâli tutuyorsa üstüne yazılır; başka yoldan
    // değişmiş bir metnin izi silinmesin.
    latestMatches;
  if (mergeable) {
    run(
      `UPDATE post_revisions SET title = ?, caption = ?, hashtags = ?, image_prompt = ?, notes = ?, updated_at = ? WHERE id = ?`,
      after.title, after.caption, after.hashtags, after.imagePrompt, after.notes, stamp, latest.id,
    );
  } else {
    if (latest && !latestMatches && !empty(before)) {
      // Geçmiş dışı bir değişiklik olmuş (ör. yedekten dönüş): o hâl de kaybolmasın.
      insert(postId, before, 'edit', null, changedAt);
    }
    insert(postId, after, source, userId, stamp, tab);
  }
  prune(postId);
}

function prune(postId: string): void {
  run(
    `DELETE FROM post_revisions WHERE post_id = ? AND id NOT IN (
       SELECT id FROM post_revisions WHERE post_id = ? ORDER BY rowid DESC LIMIT ?
     )`,
    postId, postId, REVISION_LIMIT,
  );
}

export function listRevisions(postId: string, current: PostText): PostRevision[] {
  const rows = all<Row>(`SELECT * FROM post_revisions WHERE post_id = ? ORDER BY rowid DESC`, postId);
  const list = rows.map((row) => toRevision(row, current));
  // Henüz hiç değişmemiş bir gönderinin tek sürümü şimdiki hâlidir.
  if (!list.length && !empty(current)) {
    const stamp = get<{ updated_at: string }>(`SELECT updated_at FROM posts WHERE id = ?`, postId)?.updated_at ?? now();
    list.push({
      id: '', postId, title: current.title, caption: current.caption, hashtags: parseJson<string[]>(current.hashtags, []),
      imagePrompt: current.imagePrompt, notes: current.notes,
      source: 'original', userId: null, createdAt: stamp, updatedAt: stamp, current: true,
    });
  }
  return list;
}

export function getRevision(postId: string, revisionId: string): PostText | undefined {
  const row = get<Row>(`SELECT * FROM post_revisions WHERE id = ? AND post_id = ?`, revisionId, postId);
  return row ? textOf(row) : undefined;
}

export function deleteRevisions(postId: string): void {
  run(`DELETE FROM post_revisions WHERE post_id = ?`, postId);
}
