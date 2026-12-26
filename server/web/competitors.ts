import sharp from 'sharp';
import { all, get, newId, now, run, tx, type Row } from '../db.ts';
import { Invalid, NotFound, getEntity } from '../repo/entities.ts';
import { GraphError, discover, fetchPicture, instagramConnected, instagramUsername, type GraphMedia, type GraphProfile } from './instagram.ts';

/*
  Rakip takibi: markaya eklenen Instagram hesapları günde bir, "Instagram'dan tanı" ile aynı resmî
  Business Discovery API'siyle okunur. Görseller yalnızca küçük resim olarak saklanır; rakibin
  içeriği kütüphaneye ya da marka hafızasına karışmaz.
*/

export const MAX_COMPETITORS = 5;
const KEEP_DAYS = 120;
const RECHECK_MS = 22 * 3600000;

const checking = new Map<string, Promise<void>>();

async function thumbnail(url: string | undefined, size: number): Promise<Buffer | null> {
  if (!url) return null;
  try {
    return await sharp(await fetchPicture(url)).rotate().resize(size, size, { fit: 'cover' }).webp({ quality: 72 }).toBuffer();
  } catch {
    // Küçük resim olmadan da gönderi listelenir; sonraki okumada yeniden denenir.
    return null;
  }
}

function kindOf(media: GraphMedia): string {
  return media.media_type === 'VIDEO' ? 'video' : media.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : 'image';
}

function pictureOf(media: GraphMedia): string | undefined {
  if (media.media_type === 'VIDEO') return media.thumbnail_url;
  const first = media.children?.data?.[0];
  return media.media_url ?? (first?.media_type === 'VIDEO' ? first.thumbnail_url : first?.media_url);
}

async function store(id: string, profile: GraphProfile, media: GraphMedia[]): Promise<void> {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
  const recent = media.flatMap((item) => {
    const posted = item.timestamp ? new Date(item.timestamp) : null;
    return posted && !Number.isNaN(posted.getTime()) && posted.toISOString() >= cutoff ? [{ item, posted: posted.toISOString() }] : [];
  });
  const have = new Set(all<Row>(`SELECT media_id FROM competitor_posts WHERE competitor_id = ? AND thumb IS NOT NULL`, id).map((row) => String(row.media_id)));
  const thumbs = new Map<string, Buffer | null>();
  const queue = recent.filter(({ item }) => !have.has(item.id));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) thumbs.set(next.item.id, await thumbnail(pictureOf(next.item), 360));
  }));
  const avatar = await thumbnail(profile.profile_picture_url, 96);
  tx(() => {
    // Okuma sürerken takipten çıkarılmış olabilir.
    if (!get(`SELECT id FROM competitors WHERE id = ?`, id)) return;
    const stamp = now();
    run(
      `UPDATE competitors SET name = ?, followers = ?, avatar = COALESCE(?, avatar), error = NULL, checked_at = ?, tried_at = ? WHERE id = ?`,
      profile.name ?? '', profile.followers_count ?? null, avatar, stamp, stamp, id,
    );
    if (profile.followers_count !== undefined) {
      run(
        `INSERT INTO competitor_stats (competitor_id, day, followers) VALUES (?, ?, ?) ON CONFLICT(competitor_id, day) DO UPDATE SET followers = excluded.followers`,
        id, stamp.slice(0, 10), profile.followers_count,
      );
    }
    for (const { item, posted } of recent) {
      run(
        `INSERT INTO competitor_posts (competitor_id, media_id, caption, kind, url, posted_at, likes, comments, thumb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(competitor_id, media_id) DO UPDATE SET caption = excluded.caption, likes = excluded.likes, comments = excluded.comments,
           url = excluded.url, thumb = COALESCE(competitor_posts.thumb, excluded.thumb)`,
        id, item.id, (item.caption ?? '').slice(0, 3000), kindOf(item), item.permalink ?? '', posted, item.like_count ?? null, item.comments_count ?? null, thumbs.get(item.id) ?? null,
      );
    }
    run(`DELETE FROM competitor_posts WHERE competitor_id = ? AND posted_at < ?`, id, cutoff);
  });
}

function check(row: Row): Promise<void> {
  const id = String(row.id);
  const current = checking.get(id);
  if (current) return current;
  const work = (async () => {
    try {
      const { profile, media } = await discover(String(row.username), 25);
      await store(id, profile, media);
    } catch (error) {
      run(`UPDATE competitors SET error = ?, tried_at = ? WHERE id = ?`, error instanceof Error ? error.message : 'Okunamadı.', now(), id);
      throw error;
    }
  })().finally(() => checking.delete(id));
  checking.set(id, work);
  return work;
}

export async function addCompetitor(brandId: string, handle: string): Promise<void> {
  const brand = getEntity(brandId);
  if (!brand || brand.deletedAt) throw new NotFound('Marka bulunamadı.');
  if (brand.type !== 'brand') throw new Invalid('Rakipler yalnızca markalar için izlenir.');
  const username = instagramUsername(handle);
  if (`@${username}` === brand.data.socials?.instagram?.toLowerCase()) throw new Invalid('Bu, markanın kendi hesabı. Rakip olarak başka bir hesap yazın.');
  const guard = () => {
    const rows = all<Row>(`SELECT username FROM competitors WHERE brand_id = ?`, brandId);
    if (rows.some((row) => row.username === username)) throw new Invalid(`@${username} zaten izleniyor.`);
    if (rows.length >= MAX_COMPETITORS) throw new Invalid(`Bir marka için en fazla ${MAX_COMPETITORS} rakip izlenebilir.`);
  };
  guard();
  // Hesap okunamıyorsa (kişisel ya da yanlış ad) hiç eklenmez.
  const { profile, media } = await discover(username, 50);
  guard();
  const id = newId('rk');
  run(`INSERT INTO competitors (id, brand_id, username, created_at) VALUES (?, ?, ?, ?)`, id, brandId, username, now());
  await store(id, profile, media);
}

/** Markanın bütün rakiplerini şimdi okur; hesap başına hata kayda yazılır ve arayüzde görünür. */
export async function refreshCompetitors(brandId: string): Promise<void> {
  if (!instagramConnected()) throw new Invalid('Önce Instagram’ı bağlayın: Ayarlar › Entegrasyonlar.');
  for (const row of all<Row>(`SELECT id, username FROM competitors WHERE brand_id = ? ORDER BY created_at`, brandId)) {
    await check(row).catch(() => undefined);
  }
}

let ticking = false;

async function tick(): Promise<void> {
  if (ticking || !instagramConnected()) return;
  ticking = true;
  try {
    const due = all<Row>(
      `SELECT c.id, c.username FROM competitors c JOIN entities e ON e.id = c.brand_id
        WHERE e.deleted_at IS NULL AND (c.tried_at IS NULL OR c.tried_at < ?) ORDER BY c.tried_at`,
      new Date(Date.now() - RECHECK_MS).toISOString(),
    );
    for (const row of due) {
      try {
        await check(row);
      } catch (error) {
        // Sınır dolduysa ya da anahtar geçersizse kalan hesaplar için de aynı hata alınır.
        if (error instanceof GraphError) break;
      }
    }
  } catch (error) {
    console.error('[rakip takibi]', error);
  } finally {
    ticking = false;
  }
}

export function startCompetitorScheduler(): void {
  setTimeout(() => void tick(), 90000).unref();
  setInterval(() => void tick(), 30 * 60000).unref();
}
