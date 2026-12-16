import { parseCsv } from './csv.ts';
import { cleanHashtags } from './hashtags.ts';

/*
  Marka sesini geçmiş gönderilerden öğrenmek için gönderi metinlerini toplar ve sayar.
  Kaynaklar: Instagram'ın "Bilgilerini indir" dosyası (JSON), LinkedIn'in Shares.csv'si ya da
  metin sütunu olan herhangi bir tablo, elle yapıştırılmış metin. Sayım (etiket sıklığı, uzunluk,
  emoji alışkanlığı) burada, yapay zekâsız yapılır; ses tonunu model çıkarır.
*/

/** İncelenen en fazla gönderi: modelin bağlamı ve süresi için yeter, fazlası tekrar eder. */
export const VOICE_SAMPLE_LIMIT = 80;
const MIN_LENGTH = 12;

/**
 * Instagram dışa aktarımı metni UTF-8 baytlarını tek tek \u00XX kaçışıyla yazar ("ü" →
 * "Ã¼"). Böyle görünen bir metin, baytları yeniden UTF-8 okunarak düzeltilir.
 */
export function fixMojibake(text: string): string {
  if (!/[Â-ô][\u0080-¿]/.test(text)) return text;
  if ([...text].some((char) => char.charCodeAt(0) > 0xff)) return text;
  try {
    const bytes = Uint8Array.from([...text].map((char) => char.charCodeAt(0)));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decoded;
  } catch {
    return text;
  }
}

const TEXT_KEYS = new Set(['title', 'caption', 'text', 'sharecommentary', 'message', 'description', 'body']);

function collectJson(value: unknown, out: string[], depth = 0): void {
  if (depth > 12 || out.length > 5000) return;
  if (Array.isArray(value)) {
    for (const item of value) collectJson(item, out, depth + 1);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, inner] of Object.entries(value)) {
    if (typeof inner === 'string' && TEXT_KEYS.has(key.toLowerCase())) out.push(inner);
    else if (typeof inner === 'object') collectJson(inner, out, depth + 1);
  }
}

const CSV_COLUMNS = ['sharecommentary', 'caption', 'text', 'metin', 'açıklama', 'aciklama', 'gönderi', 'post', 'message', 'content', 'description'];

function fromCsv(text: string): string[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const column = CSV_COLUMNS.map((name) => header.indexOf(name)).find((index) => index >= 0);
  if (column === undefined) return [];
  return rows.slice(1).map((row) => row[column] ?? '');
}

function fromPlain(text: string): string[] {
  // "---" satırları gönderileri ayırır; yoksa iki ya da daha çok boş satır.
  if (/^\s*-{3,}\s*$/m.test(text)) return text.split(/^\s*-{3,}\s*$/m);
  const blocks = text.split(/\n\s*\n\s*\n/);
  return blocks.length > 1 ? blocks : [text];
}

/** Dosya adına ve içeriğine bakıp gönderi metinlerini çıkarır; tekrarları ve çok kısaları atar. */
export function parsePastPosts(text: string, fileName = ''): string[] {
  const name = fileName.toLowerCase();
  const trimmed = text.replace(/^﻿/, '').trim();
  let raw: string[] = [];
  if (name.endsWith('.json') || /^[[{]/.test(trimmed)) {
    try {
      collectJson(JSON.parse(trimmed), raw);
    } catch {
      raw = fromPlain(trimmed);
    }
  } else if (name.endsWith('.csv') || name.endsWith('.tsv')) {
    raw = fromCsv(trimmed);
  } else {
    raw = fromPlain(trimmed);
  }
  const seen = new Set<string>();
  const posts: string[] = [];
  for (const item of raw) {
    const clean = fixMojibake(item).replace(/\r/g, '').trim();
    if (clean.length < MIN_LENGTH) continue;
    const key = clean.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    posts.push(clean);
  }
  return posts;
}

export interface VoiceStats {
  postCount: number;
  /** Etiketler çıkarıldıktan sonra ortalama karakter sayısı. */
  averageLength: number;
  /** Gönderilerin ne kadarında emoji var: az ise `none`, arada bir `light`, çoğunda `rich`. */
  emoji: 'none' | 'light' | 'rich';
  /** En az iki gönderide geçen etiketler, sıklığa göre. */
  hashtags: { tag: string; count: number }[];
}

const EMOJI = /\p{Extended_Pictographic}/u;

export function voiceStats(posts: string[]): VoiceStats {
  const counts = new Map<string, { tag: string; count: number }>();
  let length = 0;
  let withEmoji = 0;
  for (const post of posts) {
    const tags = cleanHashtags(post.match(/#[\p{L}\p{N}_]+/gu)?.join(' ') ?? '');
    for (const tag of new Set(tags.map((item) => item.toLocaleLowerCase('tr-TR')))) {
      const original = tags.find((item) => item.toLocaleLowerCase('tr-TR') === tag)!;
      const entry = counts.get(tag) ?? { tag: original, count: 0 };
      entry.count++;
      counts.set(tag, entry);
    }
    length += post.replace(/#[\p{L}\p{N}_]+/gu, '').trim().length;
    if (EMOJI.test(post)) withEmoji++;
  }
  const share = posts.length ? withEmoji / posts.length : 0;
  return {
    postCount: posts.length,
    averageLength: posts.length ? Math.round(length / posts.length) : 0,
    emoji: share < 0.15 ? 'none' : share < 0.6 ? 'light' : 'rich',
    hashtags: [...counts.values()].filter((entry) => entry.count >= 2).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, 15),
  };
}
