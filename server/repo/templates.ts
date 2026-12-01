import { getFormat, getPlatform } from '../../shared/platforms.ts';
import type { Post, PostData, PostTemplate } from '../../shared/types.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { cleanHashtags, createPost, getPost } from './content.ts';
import { Invalid, NotFound, getEntity } from './entities.ts';

type Skeleton = Omit<PostTemplate, 'id' | 'name' | 'userId' | 'useCount' | 'createdAt' | 'updatedAt'>;

function toTemplate(row: Row): PostTemplate {
  const data = parseJson<Partial<Skeleton>>(row.data, {});
  const platform = getPlatform(data.platform ?? 'instagram');
  return {
    id: String(row.id),
    name: String(row.name),
    platform: platform.id,
    format: getFormat(platform.id, data.format ?? '').id,
    title: data.title ?? '',
    caption: data.caption ?? '',
    hashtags: Array.isArray(data.hashtags) ? data.hashtags : [],
    imagePrompt: data.imagePrompt ?? '',
    notes: data.notes ?? '',
    // Marka sonradan silindiyse şablon markasız açılır.
    brandId: data.brandId && getEntity(data.brandId) && !getEntity(data.brandId)!.deletedAt ? data.brandId : null,
    data: data.data ?? {},
    userId: (row.user_id as string | null) ?? null,
    useCount: Number(row.use_count ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function skeletonOf(post: Post): Skeleton {
  const data: PostData = {};
  if (post.data.headline) data.headline = post.data.headline;
  if (post.data.subline) data.subline = post.data.subline;
  if (post.data.slides?.length) data.slides = post.data.slides;
  return {
    platform: post.platform, format: post.format, title: post.title, caption: post.caption, hashtags: post.hashtags,
    imagePrompt: post.imagePrompt, notes: post.notes, brandId: post.brandId, data,
  };
}

function cleanName(value: unknown): string {
  const name = String(value ?? '').trim().slice(0, 80);
  if (!name) throw new Invalid('Şablona bir ad verin.');
  return name;
}

export function listTemplates(): PostTemplate[] {
  return all<Row>(`SELECT * FROM post_templates ORDER BY use_count DESC, updated_at DESC`).map(toTemplate);
}

export function getTemplate(id: string): PostTemplate | undefined {
  const row = get<Row>(`SELECT * FROM post_templates WHERE id = ?`, id);
  return row ? toTemplate(row) : undefined;
}

/** Var olan bir gönderiden şablon: metin, etiketler, görsel istemi, marka ve kareler; medya ve tarih alınmaz. */
export function templateFromPost(postId: string, name: unknown): PostTemplate {
  const post = getPost(postId);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  const id = newId('tp');
  const stamp = now();
  run(
    `INSERT INTO post_templates (id, name, data, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id, cleanName(name), JSON.stringify(skeletonOf(post)), currentUserId(), stamp, stamp,
  );
  emit({ type: 'templates.changed' });
  return getTemplate(id)!;
}

export function renameTemplate(id: string, name: unknown): PostTemplate {
  if (!getTemplate(id)) throw new NotFound('Şablon bulunamadı.');
  run(`UPDATE post_templates SET name = ?, updated_at = ? WHERE id = ?`, cleanName(name), now(), id);
  emit({ type: 'templates.changed' });
  return getTemplate(id)!;
}

export function deleteTemplate(id: string): void {
  if (!run(`DELETE FROM post_templates WHERE id = ?`, id).changes) throw new NotFound('Şablon bulunamadı.');
  emit({ type: 'templates.changed' });
}

/** Şablondan taslak gönderi açar; istenirse tarih ve marka verilir. */
export function postFromTemplate(id: string, input: { scheduledAt?: string | null; brandId?: string | null }): Post {
  const template = getTemplate(id);
  if (!template) throw new NotFound('Şablon bulunamadı.');
  run(`UPDATE post_templates SET use_count = use_count + 1 WHERE id = ?`, id);
  emit({ type: 'templates.changed' });
  return createPost({
    title: template.title || template.name,
    platform: template.platform,
    format: template.format,
    caption: template.caption,
    hashtags: cleanHashtags(template.hashtags),
    imagePrompt: template.imagePrompt,
    notes: template.notes,
    brandId: input.brandId !== undefined ? input.brandId : template.brandId,
    scheduledAt: input.scheduledAt ?? null,
    status: input.scheduledAt ? 'scheduled' : 'draft',
    data: template.data,
  });
}
