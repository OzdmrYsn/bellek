// Etiket yazımını tek biçime getirir: # ile başlar, harf/rakam/alt çizgi dışı atılır,
// tekrarlar ve fazlası (30'dan sonrası) düşer. Sunucu kaydederken, editör de kendi
// gönderdiğini sunucudan geleni karşılaştırırken aynı kuralı kullanır.

export function cleanHashtags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input.join(' ') : String(input ?? '');
  const tags = raw
    .split(/[\s,]+/)
    .map((tag) => tag.trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
    .filter(Boolean)
    .map((tag) => `#${tag}`);
  return [...new Set(tags)].slice(0, 30);
}

export const HASHTAG_LIMIT = 30;

/**
 * Yazılı etiketlere yenilerini ekler: zaten olanlar (büyük/küçük harf fark etmeden)
 * atlanır, kayıt sınırı (30) aşılmaz. `dropped`, sınır yüzünden eklenemeyenlerin sayısı.
 */
export function mergeHashtags(current: string, add: string[]): { value: string; dropped: number } {
  const key = (tag: string) => (cleanHashtags(tag)[0] ?? '').toLocaleLowerCase('tr-TR');
  const tokens = current.split(/\s+/).filter(Boolean);
  const seen = new Set(tokens.map(key).filter(Boolean));
  let dropped = 0;
  for (const tag of add) {
    const k = key(tag);
    if (!k || seen.has(k)) continue;
    if (seen.size >= HASHTAG_LIMIT) {
      dropped++;
      continue;
    }
    seen.add(k);
    tokens.push(tag);
  }
  return { value: tokens.join(' '), dropped };
}
