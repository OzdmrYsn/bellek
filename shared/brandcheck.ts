// Marka uyum denetiminin anında, ücretsiz çalışan kısmı. Arayüz yazarken canlı
// gösterir; sunucu yapay zekâ denetiminin sonucuna da ekler.

import { getPlatform } from './platforms.ts';
import type { EntityData, PlatformId } from './types.ts';

export interface LocalCheck {
  id: string;
  ok: boolean;
  /** Kural çiğnenmiyorsa bilgi, çiğneniyorsa uyarı metni. */
  text: string;
  /** Yalnızca öneri; puanı düşürmez. */
  tip?: boolean;
}

export interface BrandCheckIssue {
  severity: 'high' | 'medium' | 'low';
  text: string;
  /** Metinde sorunlu bölüm, varsa. */
  quote?: string;
}

export interface BrandCheck {
  /** 0–100; yapay zekâ çalışmadıysa yalnızca yerel denetimlerden hesaplanır. */
  score: number;
  verdict: string;
  issues: BrandCheckIssue[];
  /** Marka diline uyarlanmış metin önerisi; gerek yoksa `null`. */
  suggestion: string | null;
  checks: LocalCheck[];
  model: string | null;
  checkedAt: string;
}

// Emoji: resimli karakterler ve bayraklar; rakam ve # gibi klavye karakterleri sayılmaz.
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/gu;

export function countEmoji(text: string): number {
  return text.match(EMOJI)?.length ?? 0;
}

/**
 * “Asla” alanında tırnak içinde yazılmış ifadeler: “ucuz”, "kampanya!", «bedava» gibi.
 * Kesme işareti (Acme'nin, Türkiye’nin) tırnak sayılmaz; yalnızca eşleşen çiftler okunur.
 */
export function bannedPhrases(donts: string | undefined): string[] {
  if (!donts) return [];
  const found = [...donts.matchAll(/“([^“”"\n]{2,40})”|"([^"\n]{2,40})"|«([^«»\n]{2,40})»/g)]
    .map((match) => (match[1] ?? match[2] ?? match[3]).trim());
  return [...new Set(found.filter(Boolean))];
}

function fold(text: string): string {
  return text.toLocaleLowerCase('tr-TR');
}

export function localChecks(input: { caption: string; hashtags: string[]; platform: PlatformId | string; brand?: { name: string; data: EntityData } | null }): LocalCheck[] {
  const platform = getPlatform(input.platform);
  const caption = input.caption ?? '';
  const trimmed = caption.trim();
  const checks: LocalCheck[] = [];

  if (!trimmed) {
    checks.push({ id: 'empty', ok: false, text: 'Metin yazılmadı.' });
    return checks;
  }
  checks.push(
    caption.length > platform.captionLimit
      ? { id: 'length', ok: false, text: `${platform.label} sınırını ${caption.length - platform.captionLimit} karakter aşıyor.` }
      : { id: 'length', ok: true, text: `Uzunluk ${platform.label} sınırının içinde (${caption.length}/${platform.captionLimit}).` },
  );
  checks.push(
    input.hashtags.length > platform.hashtagLimit
      ? { id: 'tags', ok: false, text: `${platform.label} için en fazla ${platform.hashtagLimit} etiket önerilir; ${input.hashtags.length} var.` }
      : { id: 'tags', ok: true, text: `${input.hashtags.length} etiket.` },
  );
  if (/(^|\s)#[\p{L}\p{N}_]+/u.test(caption)) {
    checks.push({ id: 'inline-tags', ok: false, text: 'Metnin içinde # etiket var; etiketleri “Etiketler” alanına taşımak daha temiz durur.', tip: true });
  }
  const firstLine = trimmed.split('\n')[0];
  if ((platform.id === 'instagram' || platform.id === 'facebook') && firstLine.length > 125) {
    checks.push({ id: 'hook', ok: false, text: 'İlk satır 125 karakteri geçiyor; akışta “…devamı” ile kesilir. Kancayı kısaltın.', tip: true });
  }
  if ((platform.id === 'instagram' || platform.id === 'tiktok') && /https?:\/\/|www\./i.test(caption)) {
    checks.push({ id: 'links', ok: false, text: `${platform.label} metnindeki bağlantılar tıklanmaz; “bağlantı profilde” deyin.`, tip: true });
  }

  const brand = input.brand;
  if (brand) {
    const emoji = countEmoji(caption);
    if (brand.data.emoji === 'none' && emoji > 0) {
      checks.push({ id: 'emoji', ok: false, text: `${brand.name} emoji kullanmıyor; metinde ${emoji} emoji var.` });
    } else if (brand.data.emoji === 'light' && emoji > 3) {
      checks.push({ id: 'emoji', ok: false, text: `${brand.name} emojiyi az kullanıyor; metinde ${emoji} emoji var.` });
    } else if (brand.data.emoji) {
      checks.push({ id: 'emoji', ok: true, text: 'Emoji kullanımı marka tercihine uygun.' });
    }
    const signature = (brand.data.hashtags ?? []).map((tag) => fold(tag.replace(/^#/, '')));
    if (signature.length) {
      const used = input.hashtags.map((tag) => fold(tag.replace(/^#/, '')));
      checks.push(
        signature.some((tag) => used.includes(tag))
          ? { id: 'signature', ok: true, text: 'Markanın imza etiketi kullanılmış.' }
          : { id: 'signature', ok: false, text: `Markanın imza etiketlerinden hiçbiri yok (${brand.data.hashtags!.slice(0, 3).join(' ')}).`, tip: true },
      );
    }
    const text = fold(`${caption} ${input.hashtags.join(' ')}`);
    for (const phrase of bannedPhrases(brand.data.donts)) {
      if (text.includes(fold(phrase))) checks.push({ id: `banned:${phrase}`, ok: false, text: `“${phrase}” ifadesi markanın kullanmadığı sözler arasında.` });
    }
  }
  return checks;
}

/** Yerel denetimlerden kaba bir puan: kural ihlalleri düşürür, öneriler düşürmez. */
export function localScore(checks: LocalCheck[]): number {
  const failures = checks.filter((check) => !check.ok && !check.tip).length;
  return Math.max(0, 100 - failures * 20);
}
