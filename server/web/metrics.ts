import type { MetricsSync } from '../../shared/types.ts';
import { all, now, parseJson, run, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { getPost } from '../repo/content.ts';
import { Invalid, listEntities } from '../repo/entities.ts';
import { readSetting, writeSetting } from '../settings.ts';
import { GraphError, discover, instagramConnected, instagramUsername, splitCaption } from './instagram.ts';

/*
  Yayınlanmış Instagram gönderilerinin beğeni ve yorum sayıları günde bir güncellenir. Bellek'te
  hazırlanıp elle paylaşılmış gönderi, metni birebir aynıysa Instagram'daki karşılığına bağlanır.
  Erişim, kaydetme gibi elle girilen sayılara dokunulmaz.
*/

const KEY = 'metrics.sync';
const WINDOW_DAYS = 60;
const AGAIN_MS = 22 * 3600000;

const normal = (text: string) => text.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR');

async function syncBrand(brandId: string, handle: string): Promise<{ updated: number; linked: number }> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
  const select = () => all<Row>(
    `SELECT id, caption, scheduled_at, updated_at, data FROM posts
      WHERE brand_id = ? AND platform = 'instagram' AND status = 'published' AND deleted_at IS NULL AND COALESCE(scheduled_at, updated_at) >= ?`,
    brandId, since,
  );
  if (!select().length) return { updated: 0, linked: 0 };
  const { media } = await discover(instagramUsername(handle), 50);
  // Okuma sürerken değişen gönderi ezilmesin diye kayıtlar yeniden alınır.
  const rows = select();
  const taken = new Set(all<Row>(
    `SELECT json_extract(data, '$.source.id') AS id FROM posts WHERE brand_id = ? AND deleted_at IS NULL AND json_extract(data, '$.source.kind') = 'instagram'`, brandId,
  ).map((row) => String(row.id)));
  let updated = 0;
  let linked = 0;
  for (const row of rows) {
    const data = parseJson<{ metrics?: Record<string, number>; source?: { kind: string; id: string; url: string } }>(row.data, {});
    let item = data.source?.kind === 'instagram' ? media.find((m) => m.id === data.source!.id) : undefined;
    if (!data.source) {
      const caption = normal(String(row.caption));
      item = caption.length >= 20
        ? media.find((m) => !taken.has(m.id) && (normal(splitCaption(m.caption ?? '').text) === caption || normal(m.caption ?? '') === caption))
        : undefined;
      if (item) {
        data.source = { kind: 'instagram', id: item.id, url: item.permalink ?? '' };
        taken.add(item.id);
        linked++;
      }
    }
    if (!item) continue;
    const metrics = { ...data.metrics };
    if (item.like_count !== undefined) metrics.likes = item.like_count;
    if (item.comments_count !== undefined) metrics.comments = item.comments_count;
    const next = JSON.stringify({ ...data, metrics });
    if (next === String(row.data)) continue;
    // `updated_at` değişmez: sayı güncellemesi bir düzenleme değildir.
    run(`UPDATE posts SET data = ? WHERE id = ?`, next, row.id);
    const post = getPost(String(row.id));
    if (post) emit({ type: 'post.updated', post });
    updated++;
  }
  return { updated, linked };
}

let running = false;

/** `brandId` yoksa Instagram hesabı yazılı bütün markalar; `force` yoksa yalnızca günü gelenler. */
export async function syncMetrics(options: { brandId?: string | null; force?: boolean } = {}): Promise<MetricsSync> {
  if (!instagramConnected()) throw new Invalid('Önce Instagram’ı bağlayın: Ayarlar › Entegrasyonlar.');
  if (running) throw new Invalid('Sonuçlar şu anda güncelleniyor. Birazdan yeniden deneyin.');
  const brands = listEntities('brand').filter((brand) => brand.data.socials?.instagram && (!options.brandId || brand.id === options.brandId));
  if (options.brandId && !brands.length) throw new Invalid('Bu markanın Instagram hesabı yazılı değil. Marka kitindeki Instagram alanını doldurun.');
  running = true;
  const result: MetricsSync = { updated: 0, linked: 0, failed: [] };
  try {
    for (const brand of brands) {
      const last = readSetting<Record<string, string>>(KEY, {})[brand.id];
      if (!options.force && last && Date.now() - new Date(last).getTime() < AGAIN_MS) continue;
      try {
        const one = await syncBrand(brand.id, brand.data.socials!.instagram!);
        result.updated += one.updated;
        result.linked += one.linked;
      } catch (error) {
        result.failed.push(`${brand.name}: ${error instanceof Error ? error.message : 'okunamadı'}`);
        // Anahtar geçersiz ya da sınır dolu: kalan markalar da aynı hatayı alır.
        if (error instanceof GraphError) break;
      } finally {
        writeSetting(KEY, { ...readSetting<Record<string, string>>(KEY, {}), [brand.id]: now() });
      }
    }
  } finally {
    running = false;
  }
  return result;
}

export function startMetricsScheduler(): void {
  const tick = () => {
    if (!instagramConnected() || running) return;
    void syncMetrics().then((result) => {
      if (result.failed.length) console.warn('[sonuçlar]', result.failed.join(' · '));
    }).catch((error) => console.error('[sonuçlar]', error));
  };
  setTimeout(tick, 150000).unref();
  setInterval(tick, 45 * 60000).unref();
}
