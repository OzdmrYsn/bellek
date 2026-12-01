import { cleanHashtags } from '../../shared/hashtags.ts';
import type { HashtagSet } from '../../shared/types.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { Invalid, NotFound } from './entities.ts';

// Etiket setleri: “#kahve #sabah #tablokahve” gibi sık kullanılan gruplar. Takımın ortak
// malıdır; markaya bağlanan set o markanın gönderilerinde öne çıkar.

function toSet(row: Row): HashtagSet {
  return {
    id: String(row.id),
    name: String(row.name),
    tags: parseJson<string[]>(row.tags, []),
    brandId: (row.brand_id as string | null) ?? null,
    userId: (row.user_id as string | null) ?? null,
    useCount: Number(row.use_count ?? 0),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface HashtagSetInput {
  name?: unknown;
  tags?: unknown;
  brandId?: unknown;
}

function cleanBrand(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const id = String(value);
  if (!get(`SELECT 1 FROM entities WHERE id = ? AND type = 'brand' AND deleted_at IS NULL`, id)) throw new Invalid('Bu marka bulunamadı.');
  return id;
}

function clean(input: HashtagSetInput, base?: HashtagSet): { name: string; tags: string[]; brandId: string | null } {
  if (input.name !== undefined && input.name !== null && typeof input.name !== 'string') throw new Invalid('Set adı metin olmalı.');
  const validTags = typeof input.tags === 'string' || (Array.isArray(input.tags) && input.tags.every((tag) => typeof tag === 'string'));
  if (input.tags !== undefined && !validTags) throw new Invalid('Etiketler metin ya da metin listesi olmalı.');
  const tags = input.tags !== undefined ? cleanHashtags(input.tags) : base?.tags ?? [];
  if (!tags.length) throw new Invalid('Sette en az bir etiket olmalı.');
  const name = (typeof input.name === 'string' ? input.name.trim().slice(0, 60) : base?.name) || tags.slice(0, 3).join(' ');
  const brandId = input.brandId !== undefined ? cleanBrand(input.brandId) : base?.brandId ?? null;
  return { name, tags, brandId };
}

/** Çok kullanılanlar önce; eşitse en son düzenlenen. */
export function listHashtagSets(): HashtagSet[] {
  return all<Row>(`SELECT * FROM hashtag_sets ORDER BY use_count DESC, updated_at DESC LIMIT 500`).map(toSet);
}

export function getHashtagSet(id: string): HashtagSet | undefined {
  const row = get<Row>(`SELECT * FROM hashtag_sets WHERE id = ?`, id);
  return row ? toSet(row) : undefined;
}

export function brandHashtagSets(brandId: string): HashtagSet[] {
  return all<Row>(`SELECT * FROM hashtag_sets WHERE brand_id = ? ORDER BY use_count DESC, updated_at DESC`, brandId).map(toSet);
}

export function createHashtagSet(input: HashtagSetInput): HashtagSet {
  const { name, tags, brandId } = clean(input);
  const id = newId('hs');
  const stamp = now();
  run(
    `INSERT INTO hashtag_sets (id, name, tags, brand_id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, name, JSON.stringify(tags), brandId, currentUserId(), stamp, stamp,
  );
  emit({ type: 'hashtagSets.changed' });
  return getHashtagSet(id)!;
}

export function updateHashtagSet(id: string, input: HashtagSetInput): HashtagSet {
  const current = getHashtagSet(id);
  if (!current) throw new NotFound('Etiket seti bulunamadı.');
  const { name, tags, brandId } = clean(input, current);
  run(`UPDATE hashtag_sets SET name = ?, tags = ?, brand_id = ?, updated_at = ? WHERE id = ?`, name, JSON.stringify(tags), brandId, now(), id);
  emit({ type: 'hashtagSets.changed' });
  return getHashtagSet(id)!;
}

export function deleteHashtagSet(id: string): void {
  if (!run(`DELETE FROM hashtag_sets WHERE id = ?`, id).changes) throw new NotFound('Etiket seti bulunamadı.');
  emit({ type: 'hashtagSets.changed' });
}

export function useHashtagSet(id: string): HashtagSet {
  if (!run(`UPDATE hashtag_sets SET use_count = use_count + 1, last_used_at = ? WHERE id = ?`, now(), id).changes) {
    throw new NotFound('Etiket seti bulunamadı.');
  }
  emit({ type: 'hashtagSets.changed' });
  return getHashtagSet(id)!;
}
