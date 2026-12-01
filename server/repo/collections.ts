import type { Collection } from '../../shared/types.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, run, tx, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { Invalid, NotFound } from './entities.ts';

function previews(collectionId: string): string[] {
  return all<{ id: string }>(
    `SELECT a.id FROM collection_assets ca JOIN assets a ON a.id = ca.asset_id
      WHERE ca.collection_id = ? AND a.deleted_at IS NULL ORDER BY ca.added_at DESC LIMIT 4`,
    collectionId,
  ).map((row) => `/media/${row.id}/thumb`);
}

function toCollection(row: Row): Collection {
  const id = String(row.id);
  return {
    id,
    name: String(row.name),
    description: String(row.description ?? ''),
    userId: (row.user_id as string | null) ?? null,
    assetCount: Number(row.asset_count ?? 0),
    previewUrls: previews(id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

const SELECT = `SELECT c.*, (SELECT COUNT(*) FROM collection_assets ca JOIN assets a ON a.id = ca.asset_id
  WHERE ca.collection_id = c.id AND a.deleted_at IS NULL) AS asset_count FROM collections c`;

function changed(): void {
  emit({ type: 'collections.changed' });
}

function cleanName(value: unknown): string {
  const name = String(value ?? '').trim().slice(0, 80);
  if (!name) throw new Invalid('Koleksiyona bir ad verin.');
  return name;
}

export function listCollections(): Collection[] {
  return all<Row>(`${SELECT} ORDER BY c.updated_at DESC`).map(toCollection);
}

export function getCollection(id: string): Collection | undefined {
  const row = get<Row>(`${SELECT} WHERE c.id = ?`, id);
  return row ? toCollection(row) : undefined;
}

function requireCollection(id: string): Collection {
  const collection = getCollection(id);
  if (!collection) throw new NotFound('Koleksiyon bulunamadı.');
  return collection;
}

export function createCollection(input: { name?: unknown; description?: unknown; assetIds?: unknown }): Collection {
  const id = newId('cl');
  const stamp = now();
  tx(() => {
    run(
      `INSERT INTO collections (id, name, description, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      id, cleanName(input.name), String(input.description ?? '').trim().slice(0, 400), currentUserId(), stamp, stamp,
    );
    insertAssets(id, input.assetIds);
  });
  changed();
  return requireCollection(id);
}

export function updateCollection(id: string, input: { name?: unknown; description?: unknown }): Collection {
  const current = requireCollection(id);
  run(
    `UPDATE collections SET name = ?, description = ?, updated_at = ? WHERE id = ?`,
    input.name !== undefined ? cleanName(input.name) : current.name,
    input.description !== undefined ? String(input.description).trim().slice(0, 400) : current.description,
    now(), id,
  );
  changed();
  return requireCollection(id);
}

/** Koleksiyon kaldırılır; içindeki dosyalar kütüphanede kalır. */
export function deleteCollection(id: string): void {
  requireCollection(id);
  tx(() => {
    run(`DELETE FROM collection_assets WHERE collection_id = ?`, id);
    run(`DELETE FROM collections WHERE id = ?`, id);
  });
  changed();
}

function insertAssets(collectionId: string, assetIds: unknown): number {
  const ids = Array.isArray(assetIds) ? [...new Set(assetIds.filter((id): id is string => typeof id === 'string'))].slice(0, 1000) : [];
  if (!ids.length) return 0;
  const existing = new Set(
    all<{ id: string }>(`SELECT id FROM assets WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((row) => row.id),
  );
  const stamp = now();
  let added = 0;
  for (const assetId of ids) {
    if (!existing.has(assetId)) continue;
    added += run(`INSERT OR IGNORE INTO collection_assets (collection_id, asset_id, added_at) VALUES (?, ?, ?)`, collectionId, assetId, stamp).changes;
  }
  return added;
}

export function addToCollection(id: string, assetIds: unknown): { collection: Collection; added: number } {
  requireCollection(id);
  const added = tx(() => insertAssets(id, assetIds));
  run(`UPDATE collections SET updated_at = ? WHERE id = ?`, now(), id);
  changed();
  return { collection: requireCollection(id), added };
}

export function removeFromCollection(id: string, assetIds: unknown): Collection {
  requireCollection(id);
  const ids = Array.isArray(assetIds) ? assetIds.filter((item): item is string => typeof item === 'string').slice(0, 1000) : [];
  if (ids.length) {
    run(`DELETE FROM collection_assets WHERE collection_id = ? AND asset_id IN (${ids.map(() => '?').join(',')})`, id, ...ids);
    run(`UPDATE collections SET updated_at = ? WHERE id = ?`, now(), id);
    changed();
  }
  return requireCollection(id);
}
