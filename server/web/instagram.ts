import fsp from 'node:fs/promises';
import { cleanHashtags } from '../../shared/hashtags.ts';
import type { EntityData, InstagramImport, InstagramStatus, VoiceLearning } from '../../shared/types.ts';
import { VOICE_SAMPLE_LIMIT, voiceStats } from '../../shared/voice.ts';
import { extractBrand, generateProfile, learnVoice } from '../ai/tasks.ts';
import { createPost, findPostBySource, updatePost } from '../repo/content.ts';
import { Invalid, NotFound, entityAssets, getEntity, getEntityDetail, linkAssets, updateEntity } from '../repo/entities.ts';
import { getSecret, setSecret } from '../secrets.ts';
import { pickModel } from '../settings.ts';
import { ingest } from '../storage.ts';
import { download } from './links.ts';

/*
  Instagram bağlantısı Meta'nın resmî Graph API'siyle çalışır. Takımın kendi Instagram işletme
  hesabının anahtarıyla "Business Discovery" üzerinden herkese açık her işletme ya da içerik
  üreticisi hesabının profili ve son gönderileri okunur. Kişisel hesaplar bu yolla okunamaz;
  sayfa kazıma yapılmaz.
*/

const GRAPH = (process.env.BELLEK_GRAPH_URL || 'https://graph.facebook.com/v23.0').replace(/\/+$/, '');
const GRAPH_ORIGIN = new URL(GRAPH).origin;
const KEYS = { token: 'instagram.token', pageToken: 'instagram.pageToken', id: 'instagram.id', username: 'instagram.username', page: 'instagram.page' };
const MAX_IMAGE = 30 * 1024 * 1024;
const MAX_VIDEO = 250 * 1024 * 1024;
export const INSTAGRAM_LIMITS = [12, 24, 50] as const;

interface GraphFailure {
  message?: string;
  code?: number;
  error_subcode?: number;
}

export class GraphError extends Invalid {
  constructor(readonly detail: GraphFailure) {
    super(graphMessage(detail));
  }
}

function graphMessage(error: GraphFailure): string {
  const code = error.code ?? 0;
  if (code === 190) return 'Instagram anahtarının süresi dolmuş ya da geçersiz. Ayarlar › Entegrasyonlar’dan yeniden bağlayın.';
  if ([4, 17, 32, 613].includes(code)) return 'Instagram istek sınırına ulaşıldı. Bir süre sonra yeniden deneyin.';
  if (code === 10 || code === 200) {
    return 'Anahtarın izinleri yetmiyor. instagram_basic, pages_show_list ve pages_read_engagement izinleriyle yeni bir anahtar alın.';
  }
  return `Instagram yanıtı: ${error.message || 'bilinmeyen hata'}`;
}

async function graph<T>(path: string, params: Record<string, string>, token?: string): Promise<T> {
  const url = new URL(`${GRAPH}/${path.replace(/^\/+/, '')}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (token) url.searchParams.set('access_token', token);
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  } catch {
    throw new Invalid('Instagram’a ulaşılamadı. İnternet bağlantısını kontrol edin.');
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: GraphFailure };
  if (!response.ok || body.error) throw new GraphError(body.error ?? { message: `HTTP ${response.status}` });
  return body;
}

// ───────────────────────── Bağlantı ─────────────────────────

export function instagramStatus(): InstagramStatus {
  const connected = !!getSecret(KEYS.id) && !!(getSecret(KEYS.token) || getSecret(KEYS.pageToken));
  return {
    connected,
    username: connected ? getSecret(KEYS.username) || null : null,
    page: connected ? getSecret(KEYS.page) || null : null,
  };
}

export function instagramConnected(): boolean {
  return instagramStatus().connected;
}

/**
 * Yapıştırılan Meta anahtarıyla takımın Instagram işletme hesabını bulur. Uygulama kimliği ve
 * gizli anahtarı da verilirse kısa ömürlü anahtar 60 günlüğe çevrilir; sayfa anahtarı da saklanır
 * (uzun ömürlü kullanıcı anahtarından alınan sayfa anahtarının süresi dolmaz).
 */
export async function connectInstagram(input: { token?: string; appId?: string; appSecret?: string }): Promise<InstagramStatus> {
  let token = String(input.token ?? '').trim();
  if (!token) throw new Invalid('Meta erişim anahtarını yapıştırın.');
  const appId = String(input.appId ?? '').trim();
  const appSecret = String(input.appSecret ?? '').trim();
  if (appId && appSecret) {
    const exchanged = await graph<{ access_token?: string }>('oauth/access_token', {
      grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: token,
    });
    if (exchanged.access_token) token = exchanged.access_token;
  }
  let pages: { data?: { name?: string; access_token?: string; instagram_business_account?: { id?: string; username?: string } }[] };
  try {
    pages = await graph('me/accounts', { fields: 'name,access_token,instagram_business_account{id,username}', limit: '100' }, token);
  } catch (error) {
    if (error instanceof GraphError && error.detail.code !== 190 && /accounts|nonexisting field/i.test(error.detail.message ?? '')) {
      throw new Invalid('Bu bir Facebook anahtarı değil gibi görünüyor. Anahtarı Graph API Gezgini’nden (developers.facebook.com/tools/explorer) “Kullanıcı erişim anahtarı” olarak alın.');
    }
    throw error;
  }
  const page = pages.data?.find((item) => item.instagram_business_account?.id);
  if (!page?.instagram_business_account?.id) {
    throw new Invalid(
      'Bu anahtarla bir Instagram işletme hesabına ulaşılamadı. Instagram hesabınızın işletme ya da içerik üreticisi hesabı olduğundan ve bir Facebook sayfasına bağlı olduğundan emin olun; anahtarı alırken instagram_basic, pages_show_list ve pages_read_engagement izinlerini seçin.',
    );
  }
  setSecret(KEYS.token, token);
  setSecret(KEYS.pageToken, page.access_token ?? '');
  setSecret(KEYS.id, page.instagram_business_account.id);
  setSecret(KEYS.username, page.instagram_business_account.username ?? '');
  setSecret(KEYS.page, page.name ?? '');
  return instagramStatus();
}

export function disconnectInstagram(): void {
  for (const key of Object.values(KEYS)) setSecret(key, '');
}

/** Kullanıcı anahtarı, sonra sayfa anahtarı denenir; biri süresi dolmuş olsa da diğeri çalışabilir. */
async function withAccount<T>(call: (id: string, token: string) => Promise<T>): Promise<T> {
  const id = getSecret(KEYS.id);
  const tokens = [...new Set([getSecret(KEYS.token), getSecret(KEYS.pageToken)].filter(Boolean))];
  if (!id || !tokens.length) throw new Invalid('Önce Instagram’ı bağlayın: Ayarlar › Entegrasyonlar.');
  let expired: unknown;
  for (const token of tokens) {
    try {
      return await call(id, token);
    } catch (error) {
      // Yalnızca süresi dolmuş anahtarda sıradakine geçilir; başka her hata olduğu gibi gösterilir.
      if (!(error instanceof GraphError) || error.detail.code !== 190) throw error;
      expired = error;
    }
  }
  throw expired;
}

// ───────────────────────── Hesap okuma ─────────────────────────

/** "@marka", "marka" ya da "instagram.com/marka/" biçimlerinden kullanıcı adını çıkarır. */
export function instagramUsername(input: string): string {
  let text = String(input ?? '').trim();
  const fromUrl = text.match(/instagram\.com\/([^/?#\s]+)/i);
  if (fromUrl) text = fromUrl[1];
  text = text.replace(/^@+/, '').replace(/\/+$/, '').toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(text)) throw new Invalid('Geçerli bir Instagram kullanıcı adı yazın (örn. @acmekahve).');
  return text;
}

export interface GraphMedia {
  id: string;
  caption?: string;
  media_type?: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';
  media_product_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
  like_count?: number;
  comments_count?: number;
  children?: { data?: { media_type?: string; media_url?: string; thumbnail_url?: string }[] };
}

export interface GraphProfile {
  username?: string;
  name?: string;
  biography?: string;
  website?: string;
  followers_count?: number;
  media_count?: number;
  profile_picture_url?: string;
  media?: { data?: GraphMedia[]; paging?: { cursors?: { after?: string } } };
}

const PROFILE_FIELDS = 'username,name,biography,website,followers_count,media_count,profile_picture_url';
const FULL_MEDIA = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{media_type,media_url,thumbnail_url}';
const BASIC_MEDIA = 'id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count';

export async function discover(username: string, limit: number): Promise<{ profile: GraphProfile; media: GraphMedia[] }> {
  return withAccount(async (id, token) => {
    let mediaFields = FULL_MEDIA;
    let profile: GraphProfile | null = null;
    const media: GraphMedia[] = [];
    let after = '';
    for (let page = 0; page < 6 && media.length < limit; page++) {
      const edge = `media${after ? `.after(${after})` : ''}.limit(${Math.min(25, limit - media.length)}){${mediaFields}}`;
      let result: { business_discovery?: GraphProfile };
      try {
        result = await graph(id, { fields: `business_discovery.username(${username}){${PROFILE_FIELDS},${edge}}` }, token);
      } catch (error) {
        if (!(error instanceof GraphError)) throw error;
        // Bazı alanlar (alt kareler, kapak görseli) her hesapta açık değil: sade alanlarla bir kez daha.
        if (mediaFields === FULL_MEDIA && error.detail.code === 100 && /field/i.test(error.detail.message ?? '')) {
          mediaFields = BASIC_MEDIA;
          page--;
          continue;
        }
        if (error.detail.code === 110 || error.detail.error_subcode === 2207013 || /business_discovery|cannot be found|Invalid user id/i.test(error.detail.message ?? '')) {
          throw new Invalid(`@${username} bulunamadı ya da işletme veya içerik üreticisi hesabı değil. Kişisel hesapların gönderileri Instagram API’siyle alınamaz.`);
        }
        throw error;
      }
      const found = result.business_discovery;
      if (!found) throw new Invalid(`@${username} bulunamadı.`);
      profile ??= found;
      media.push(...(found.media?.data ?? []));
      after = found.media?.paging?.cursors?.after ?? '';
      if (!after || !found.media?.data?.length) break;
    }
    return { profile: profile!, media: media.slice(0, limit) };
  });
}

// ───────────────────────── Markaya aktarma ─────────────────────────

/** Açıklamanın sonundaki etiket satırlarını ayırır. */
export function splitCaption(caption: string): { text: string; hashtags: string[] } {
  const hashtags = cleanHashtags(caption.match(/#[\p{L}\p{N}_]+/gu) ?? []);
  const lines = caption.replace(/\r/g, '').split('\n');
  while (lines.length && /^[\s.•·\-_]*((#[\p{L}\p{N}_]+)[\s.,]*)*$/u.test(lines[lines.length - 1])) lines.pop();
  return { text: lines.join('\n').trim(), hashtags };
}

function titleOf(text: string, timestamp: string | undefined): string {
  const first = text.split('\n').find((line) => line.trim())?.trim() ?? '';
  if (first) return first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first;
  return `Instagram gönderisi${timestamp ? ` · ${timestamp.slice(0, 10)}` : ''}`;
}

function formatOf(media: GraphMedia): string {
  return media.media_type === 'VIDEO' || media.media_product_type === 'REELS' ? 'story' : 'portrait';
}

/** Bir gönderiden indirilecek dosyalar: görsel, karusel kareleri, video ya da videonun kapağı. */
function filesOf(media: GraphMedia, videos: boolean): { url: string; video: boolean }[] {
  const pick = (type: string | undefined, url?: string, thumb?: string) =>
    type === 'VIDEO' ? (videos && url ? { url, video: true } : thumb ? { url: thumb, video: false } : null) : url ? { url, video: false } : null;
  if (media.media_type === 'CAROUSEL_ALBUM' && media.children?.data?.length) {
    return media.children.data
      .slice(0, 10)
      .map((child) => pick(child.media_type, child.media_url, child.thumbnail_url))
      .filter((item): item is { url: string; video: boolean } => !!item);
  }
  const one = pick(media.media_type, media.media_url, media.thumbnail_url);
  return one ? [one] : [];
}

async function fetchAsset(url: string, video: boolean, filename: string, title: string, userId: string): Promise<string> {
  const got = await download(url, video ? MAX_VIDEO : MAX_IMAGE, GRAPH_ORIGIN);
  try {
    const asset = await ingest({ filePath: got.file, filename, source: 'upload', title, userId });
    return asset.id;
  } finally {
    await fsp.rm(got.file, { force: true });
  }
}

/** Instagram'daki bir görseli belleğe indirir (rakip küçük resimleri; kütüphaneye girmez). */
export async function fetchPicture(url: string): Promise<Buffer> {
  const got = await download(url, MAX_IMAGE, GRAPH_ORIGIN);
  try {
    return await fsp.readFile(got.file);
  } finally {
    await fsp.rm(got.file, { force: true });
  }
}

/** Sırayla değil, en çok `width` iş aynı anda. */
async function pool<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await work(items[index]);
      }
    }),
  );
  return out;
}

export interface InstagramImportInput {
  handle?: string;
  limit?: number;
  /** Gönderiler içerik listesine "yayınlandı" olarak eklensin (yeniden aktarımda sonuçlar güncellenir). */
  posts?: boolean;
  /** Videoların kendisi de indirilsin; yoksa yalnız kapak görseli. */
  videos?: boolean;
  /** Yapay zekâ markayı tanısın: kimlik alanları, görsel üslup ve ses tonu önerileri. */
  learn?: boolean;
}

export async function importInstagram(entityId: string, input: InstagramImportInput, userId: string): Promise<InstagramImport> {
  const entity = getEntity(entityId);
  if (!entity || entity.deletedAt) throw new NotFound('Marka bulunamadı.');
  if (entity.type !== 'brand') throw new Invalid('Instagram’dan yalnızca markalar içe aktarılır.');
  const username = instagramUsername(input.handle || entity.data.socials?.instagram || '');
  const limit = INSTAGRAM_LIMITS.includes(Number(input.limit) as (typeof INSTAGRAM_LIMITS)[number]) ? Number(input.limit) : 12;
  const { profile, media } = await discover(username, limit);
  const failed: string[] = [];

  // Profil: boş alanlar doldurulur, elle girilmiş olanlara dokunulmaz.
  const data: EntityData = { socials: { ...entity.data.socials, instagram: `@${profile.username ?? username}` } };
  const website = profile.website?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!entity.data.website && website) data.website = website;
  updateEntity(entityId, {
    data,
    ...(!entity.description.trim() && profile.biography?.trim() ? { description: profile.biography.trim() } : {}),
  });

  let logo = false;
  if (profile.profile_picture_url && !entityAssets(entityId).some((asset) => asset.role === 'logo')) {
    try {
      const id = await fetchAsset(profile.profile_picture_url, false, `instagram-${username}-profil.jpg`, `${entity.name} · Instagram profil fotoğrafı`, userId);
      linkAssets(entityId, [id], 'logo');
      if (!getEntity(entityId)?.avatarAssetId) updateEntity(entityId, { avatarAssetId: id });
      logo = true;
    } catch {
      failed.push('Profil fotoğrafı indirilemedi.');
    }
  }

  // Gönderilerin dosyaları: aynı anda dört indirme.
  const files = await pool(media, 4, async (item) => {
    const ids: string[] = [];
    const { text } = splitCaption(item.caption ?? '');
    for (const [index, file] of filesOf(item, !!input.videos).entries()) {
      try {
        const ext = file.video ? 'mp4' : 'jpg';
        ids.push(await fetchAsset(file.url, file.video, `instagram-${username}-${item.id}-${index + 1}.${ext}`, titleOf(text, item.timestamp), userId));
      } catch (error) {
        failed.push(`${item.permalink ?? item.id}: ${error instanceof Error ? error.message : 'indirilemedi'}`);
      }
    }
    return ids;
  });
  const assetIds = [...new Set(files.flat())];
  if (assetIds.length) linkAssets(entityId, assetIds, 'example');

  let created = 0;
  let updated = 0;
  if (input.posts) {
    media.forEach((item, index) => {
      const { text, hashtags } = splitCaption(item.caption ?? '');
      const metrics = { likes: item.like_count, comments: item.comments_count };
      const existing = findPostBySource('instagram', item.id);
      if (existing) {
        updatePost(existing.id, {
          data: { metrics: { ...existing.data.metrics, ...metrics } },
          ...(existing.assetIds.length ? {} : { assetIds: files[index] }),
        });
        updated++;
        return;
      }
      createPost({
        brandId: entityId,
        title: titleOf(text, item.timestamp),
        platform: 'instagram',
        format: formatOf(item),
        caption: text,
        hashtags,
        assetIds: files[index],
        status: 'published',
        scheduledAt: item.timestamp ?? null,
        notes: item.permalink ? `Instagram’dan alındı: ${item.permalink}` : 'Instagram’dan alındı.',
        data: { metrics, source: { kind: 'instagram', id: item.id, url: item.permalink ?? '' } },
      });
      created++;
    });
  }

  // Markayı tanı: kimlik alanları (boş olanlar), görsel üslup ve ses tonu önerileri.
  let analyzed = false;
  let voice: VoiceLearning | null = null;
  const captions = [...new Set(media.map((item) => (item.caption ?? '').trim()).filter((caption) => caption.length >= 12))];
  if (input.learn && pickModel('text')) {
    const material = [
      `Instagram: @${profile.username ?? username}${profile.name ? ` (${profile.name})` : ''}`,
      profile.biography,
      website && `Web: ${website}`,
      profile.followers_count !== undefined && `${profile.followers_count} takipçi, ${profile.media_count ?? media.length} gönderi`,
      ...captions.slice(0, 30).map((caption, index) => `Gönderi ${index + 1}:\n${caption.slice(0, 1500)}`),
    ].filter(Boolean).join('\n\n');
    try {
      await extractBrand(entityId, material);
      analyzed = true;
    } catch (error) {
      failed.push(`Marka kimliği çıkarılamadı: ${error instanceof Error ? error.message : 'model yanıt vermedi'}`);
    }
    if (!getEntity(entityId)?.profile.trim() && entityAssets(entityId).some((asset) => asset.kind === 'image')) {
      try {
        await generateProfile(entityId);
      } catch {
        // Görselleri okuyabilen bir model yoksa üslup profili atlanır.
      }
    }
    if (captions.length >= 3) {
      try {
        const sample = captions.slice(0, VOICE_SAMPLE_LIMIT);
        voice = { ...voiceStats(captions), sampleCount: sample.length, ...(await learnVoice(entityId, sample)) };
      } catch (error) {
        failed.push(`Ses tonu çıkarılamadı: ${error instanceof Error ? error.message : 'model yanıt vermedi'}`);
      }
    }
  }

  return {
    profile: {
      username: profile.username ?? username,
      name: profile.name ?? '',
      biography: profile.biography ?? '',
      website: website ?? '',
      followers: profile.followers_count ?? null,
      mediaCount: profile.media_count ?? null,
    },
    media: media.length,
    assets: assetIds.length,
    logo,
    posts: { created, updated },
    analyzed,
    voice,
    failed,
    entity: getEntityDetail(entityId)!,
  };
}
