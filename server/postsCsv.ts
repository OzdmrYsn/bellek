import { PLATFORMS, POST_STATUSES, getFormat, getPlatform } from '../shared/platforms.ts';
import { foldText } from '../shared/handles.ts';
import { parseCsv, toCsv, unguard } from '../shared/csv.ts';
import type { Post, PostStatus } from '../shared/types.ts';
import { tx } from './db.ts';
import { createPost, listPosts } from './repo/content.ts';
import { listEntities } from './repo/entities.ts';

// Gönderilerin tabloya dökümü ve tablodan toplu içe aktarımı. Başlıklar Türkçe
// ya da İngilizce olabilir; sütun sırası önemli değildir.

const REVIEW_LABEL = { pending: 'Bekliyor', approved: 'Onaylandı', changes: 'Düzeltme istendi' } as const;

/** Yerel saatle "YYYY-MM-DD HH:mm": tabloda görünen saat takvimdekiyle aynıdır ve içe aktarınca aynı ana döner. */
export function localStamp(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Gönderileri tablo olarak verir. `delimiter` ';' ise Türkçe Excel dosyayı çift tıklayınca
 * sütunlara ayırır (liste ayırıcısı noktalı virgüldür); içe aktarma iki ayırıcıyı da tanır.
 */
export function exportPostsCsv(filter: { brandId?: string; from?: string; to?: string }, base: string, delimiter: ',' | ';' = ','): string {
  const brands = new Map(listEntities('brand').map((entity) => [entity.id, entity.name]));
  const header = [
    'kimlik', 'başlık', 'platform', 'biçim', 'durum', 'tarih', 'marka', 'metin', 'etiketler', 'görsel istemi', 'notlar',
    'erişim', 'beğeni', 'yorum', 'kaydetme', 'paylaşım', 'tıklama', 'onay', 'görseller', 'alt metinler', 'bağlantı',
  ];
  const rows = listPosts(filter).map((post: Post) => {
    const m = post.data.metrics ?? {};
    return [
      post.id, post.title, getPlatform(post.platform).label, getFormat(post.platform, post.format).label,
      POST_STATUSES.find((s) => s.id === post.status)?.label ?? post.status,
      post.scheduledAt ? localStamp(post.scheduledAt) : '',
      post.brandId ? brands.get(post.brandId) ?? '' : '', post.caption, post.hashtags.join(' '), post.imagePrompt, post.notes,
      m.reach ?? '', m.likes ?? '', m.comments ?? '', m.saves ?? '', m.shares ?? '', m.clicks ?? '',
      post.review ? REVIEW_LABEL[post.review.status] : '', post.assets.length,
      // Her görselin alt metni sırasıyla; boş olanlar da yerini korur.
      post.assets.some((asset) => asset.altText) ? post.assets.map((asset, index) => `${index + 1}: ${asset.altText || '—'}`).join(' | ') : '',
      base ? `${base}/icerik/${post.id}` : '',
    ];
  });
  return toCsv([header, ...rows], delimiter);
}

const ALIASES: Record<string, string[]> = {
  title: ['başlık', 'baslik', 'title', 'ad', 'konu'],
  platform: ['platform', 'kanal', 'channel', 'network'],
  format: ['biçim', 'bicim', 'format'],
  status: ['durum', 'status'],
  date: ['tarih', 'date', 'yayın tarihi', 'yayin tarihi', 'scheduled', 'scheduled_at', 'zaman'],
  brand: ['marka', 'brand'],
  caption: ['metin', 'caption', 'açıklama', 'aciklama', 'text', 'gönderi metni'],
  hashtags: ['etiketler', 'etiket', 'hashtags', 'hashtag', 'tags'],
  imagePrompt: ['görsel istemi', 'gorsel istemi', 'istem', 'image_prompt', 'image prompt', 'prompt'],
  notes: ['not', 'notlar', 'ekip notu', 'notes'],
};

function columnMap(header: string[]): Partial<Record<keyof typeof ALIASES, number>> {
  const map: Partial<Record<keyof typeof ALIASES, number>> = {};
  header.forEach((name, index) => {
    const key = foldText(name.trim());
    for (const [field, aliases] of Object.entries(ALIASES)) {
      if (map[field] === undefined && aliases.some((alias) => foldText(alias) === key)) map[field] = index;
    }
  });
  return map;
}

function platformOf(value: string): string | null {
  const key = foldText(value.trim());
  if (!key) return null;
  const aliases: Record<string, string> = { ig: 'instagram', insta: 'instagram', twitter: 'x', tw: 'x', li: 'linkedin', fb: 'facebook', yt: 'youtube', tt: 'tiktok' };
  const found = PLATFORMS.find((platform) => foldText(platform.id) === key || foldText(platform.label) === key);
  return found?.id ?? aliases[key] ?? null;
}

/** "2027-01-15", "2027-01-15 09:30", "15.01.2027", "15/01/2027 9:30" biçimlerini okur; yerel saat kabul edilir. */
export function parseDate(value: string): string | null | undefined {
  const text = value.trim();
  if (!text) return null;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  let parts: number[] | null = match ? [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 10), Number(match[5] ?? 0)] : null;
  if (!parts) {
    match = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s+(\d{1,2})[:.](\d{2}))?/);
    if (match) parts = [Number(match[3]), Number(match[2]), Number(match[1]), Number(match[4] ?? 10), Number(match[5] ?? 0)];
  }
  if (!parts) return undefined;
  const [year, month, day, hour, minute] = parts;
  const date = new Date(year, month - 1, day, hour, minute);
  if (Number.isNaN(date.getTime()) || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return date.toISOString();
}

function statusOf(value: string): PostStatus | null {
  const key = foldText(value.trim());
  if (!key) return null;
  return POST_STATUSES.find((status) => foldText(status.id) === key || foldText(status.label) === key)?.id ?? null;
}

export interface ImportRow {
  row: number;
  title: string;
  platform: string;
  format: string;
  status: PostStatus;
  scheduledAt: string | null;
  brandId: string | null;
  brandName: string | null;
  caption: string;
  hashtags: string;
  imagePrompt: string;
  notes: string;
}

export interface ImportResult {
  rows: ImportRow[];
  errors: { row: number; error: string }[];
  created: number;
  createdIds: string[];
  /** Tanınmayan sütunlar; kullanıcıya gösterilir. */
  ignored: string[];
}

export const IMPORT_LIMIT = 500;

/** Tabloyu okur ve denetler; `commit` verilirse geçerli satırları tek işlemde gönderi olarak açar. */
export function importPostsCsv(text: string, commit: boolean): ImportResult {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], errors: [{ row: 1, error: 'Başlık satırı ve en az bir gönderi satırı gerekir.' }], created: 0, createdIds: [], ignored: [] };
  const [header, ...body] = table;
  const map = columnMap(header);
  const known = new Set(Object.values(map));
  const ignored = header.filter((name, index) => !known.has(index) && name.trim());
  if (map.caption === undefined && map.title === undefined) {
    return { rows: [], errors: [{ row: 1, error: 'En azından “metin” ya da “başlık” sütunu gerekir.' }], created: 0, createdIds: [], ignored };
  }
  if (body.length > IMPORT_LIMIT) {
    return { rows: [], errors: [{ row: 1, error: `Tek seferde en fazla ${IMPORT_LIMIT} gönderi içe aktarılabilir.` }], created: 0, createdIds: [], ignored };
  }

  const brands = listEntities('brand');
  // "Acme Kahve", "@acme-kahve", "acmekahve" ve markanın @kimliği aynı markayı bulur.
  const squash = (value: string) => foldText(value).replace(/[^\p{L}\p{N}]+/gu, '');
  const findBrand = (value: string) => {
    const key = squash(value.trim().replace(/^@/, ''));
    return brands.find((brand) => squash(brand.name) === key || squash(brand.handle) === key) ?? null;
  };
  const cell = (cells: string[], field: keyof typeof ALIASES) => (map[field] !== undefined ? unguard((cells[map[field]!] ?? '').trim()) : '');

  const rows: ImportRow[] = [];
  const errors: ImportResult['errors'] = [];
  body.forEach((cells, index) => {
    const row = index + 2;
    const platformText = cell(cells, 'platform');
    const platform = platformText ? platformOf(platformText) : 'instagram';
    if (!platform) return void errors.push({ row, error: `“${platformText}” tanınan bir platform değil.` });
    const date = parseDate(cell(cells, 'date'));
    if (date === undefined) return void errors.push({ row, error: `“${cell(cells, 'date')}” tarihi okunamadı (ör. 2027-01-15 09:30 ya da 15.01.2027).` });
    const statusText = cell(cells, 'status');
    const status = statusText ? statusOf(statusText) : date ? 'scheduled' : 'draft';
    if (!status) return void errors.push({ row, error: `“${statusText}” tanınan bir durum değil.` });
    const brandText = cell(cells, 'brand');
    const brand = brandText ? findBrand(brandText) : null;
    if (brandText && !brand) return void errors.push({ row, error: `“${brandText}” adında bir marka hafızada yok.` });
    const caption = cell(cells, 'caption');
    const title = cell(cells, 'title');
    if (!caption && !title) return void errors.push({ row, error: 'Başlık ya da metin boş.' });
    const formatText = foldText(cell(cells, 'format'));
    const platformInfo = getPlatform(platform);
    const format = platformInfo.formats.find((item) => foldText(item.id) === formatText || foldText(item.label).startsWith(formatText) && formatText)?.id ?? platformInfo.formats[0].id;
    rows.push({
      row, title, platform, format, status, scheduledAt: date ?? null, brandId: brand?.id ?? null, brandName: brand?.name ?? null,
      caption, hashtags: cell(cells, 'hashtags'), imagePrompt: cell(cells, 'imagePrompt'), notes: cell(cells, 'notes'),
    });
  });

  const createdIds: string[] = [];
  if (commit && !errors.length) {
    tx(() => {
      for (const item of rows) {
        const post = createPost({
          title: item.title, platform: item.platform, format: item.format, status: item.status, scheduledAt: item.scheduledAt,
          brandId: item.brandId, caption: item.caption, hashtags: item.hashtags, imagePrompt: item.imagePrompt, notes: item.notes,
        });
        createdIds.push(post.id);
      }
    });
  }
  return { rows, errors, created: createdIds.length, createdIds, ignored };
}
