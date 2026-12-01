import type { Asset, UnusedReport } from '../../shared/types.ts';
import { all, type Row } from '../db.ts';
import { hydrateAssets } from '../storage.ts';

// Kütüphane temizliği: hiçbir yerde kullanılmayan, favori olmayan ve belli bir süredir
// duran dosyaları bulur. "Kullanılıyor" geniş tutulur: çöpteki gönderi ya da tasarım da
// sayılır (geri getirilince görseli eksik kalmasın), hafızadaki her bağ ve koleksiyon da.
// Sohbetlerde görünen dosyalar ayrı tutulur; silinirse sohbet geçmişinde boş kalır.

const ASSET_ID = /\bas_[0-9a-z]{8,}\b/g;

function collect(target: Set<string>, text: unknown): void {
  if (typeof text !== 'string' || !text.includes('as_')) return;
  for (const match of text.match(ASSET_ID) ?? []) target.add(match);
}

/** Gönderi, hafıza, tasarım ve koleksiyonlarda geçen dosyalar; ayrıca açık sohbetlerde görünenler. */
export function assetReferences(): { used: Set<string>; chat: Set<string> } {
  const used = new Set<string>();
  for (const row of all<Row>(`SELECT asset_ids, data FROM posts`)) {
    collect(used, row.asset_ids);
    collect(used, row.data);
  }
  for (const row of all<Row>(`SELECT asset_id FROM entity_assets`)) used.add(String(row.asset_id));
  for (const row of all<Row>(`SELECT avatar_asset_id FROM entities WHERE avatar_asset_id IS NOT NULL`)) used.add(String(row.avatar_asset_id));
  for (const row of all<Row>(`SELECT asset_id, doc FROM designs`)) {
    if (row.asset_id) used.add(String(row.asset_id));
    collect(used, row.doc);
  }
  for (const row of all<Row>(`SELECT asset_id FROM collection_assets`)) used.add(String(row.asset_id));
  // Bitmemiş ya da yeniden denenebilecek, sohbete bağlı olmayan işlerin (araçlar, montaj,
  // gönderi görseli) girdileri: kaynağı silinirse “Yeniden dene” çalışmaz.
  for (const row of all<Row>(`SELECT input FROM jobs WHERE conversation_id IS NULL AND status IN ('queued', 'running', 'failed')`)) collect(used, row.input);
  // Kullanılan bir dosya başka bir dosyadan türetildiyse (kırpma, büyütme, boyut paketi) aslı da korunur.
  const parents = new Map(all<Row>(`SELECT id, parent_id FROM assets WHERE parent_id IS NOT NULL`).map((row) => [String(row.id), String(row.parent_id)]));
  for (const id of [...used]) {
    let parent = parents.get(id);
    for (let depth = 0; parent && !used.has(parent) && depth < 20; depth++) {
      used.add(parent);
      parent = parents.get(parent);
    }
  }

  const chat = new Set<string>();
  for (const row of all<Row>(
    `SELECT m.attachments, m.parts FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.deleted_at IS NULL`,
  )) {
    collect(chat, row.attachments);
    collect(chat, row.parts);
  }
  for (const row of all<Row>(
    `SELECT j.asset_ids, j.input FROM jobs j JOIN conversations c ON c.id = j.conversation_id WHERE c.deleted_at IS NULL`,
  )) {
    collect(chat, row.asset_ids);
    collect(chat, row.input);
  }
  return { used, chat };
}

export const UNUSED_LIMIT = 500;

/**
 * Silmeden hemen önce yeniden denetler: liste açıldıktan sonra favoriye alınan, bir
 * gönderiye eklenen ya da zaten silinen dosyalar ayıklanır.
 */
export function stillUnused(ids: string[], includeChat: boolean): string[] {
  if (!ids.length) return [];
  const { used, chat } = assetReferences();
  const marks = ids.map(() => '?').join(',');
  return all<Row>(`SELECT id FROM assets WHERE id IN (${marks}) AND deleted_at IS NULL AND favorite = 0`, ...ids)
    .map((row) => String(row.id))
    .filter((id) => !used.has(id) && (includeChat || !chat.has(id)));
}

/** `days` günden eski, kullanılmayan dosyalar; büyükten küçüğe. `includeChat` sohbette görünenleri de katar. */
export function findUnused(days: number, includeChat: boolean): UnusedReport {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const { used, chat } = assetReferences();
  const rows = all<Row>(
    `SELECT * FROM assets WHERE deleted_at IS NULL AND favorite = 0 AND created_at < ? ORDER BY size DESC, created_at`,
    cutoff,
  ).filter((row) => !used.has(String(row.id)));
  const chatOnly = rows.filter((row) => chat.has(String(row.id))).length;
  const matching = includeChat ? rows : rows.filter((row) => !chat.has(String(row.id)));
  const bytes = matching.reduce((sum, row) => sum + Number(row.size ?? 0), 0);
  const items = hydrateAssets(matching.slice(0, UNUSED_LIMIT)).map((asset: Asset) => ({ ...asset, inChat: chat.has(asset.id) }));
  return { items, total: matching.length, bytes, chatOnly, days };
}
