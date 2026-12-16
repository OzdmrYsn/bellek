import { getFormat, getPlatform } from './platforms.ts';
import type { Asset, PlatformId, PostApproval, PostReview, PostStatus } from './types.ts';

/**
 * Yayın öncesi denetim. `block`: platform gönderiyi reddeder ya da yayımlanmaması gerekir
 * (metin sınırı aşıldı, zorunlu görsel ya da video yok, müşteri düzeltme istedi);
 * `warn`: yayımlanabilir ama gözden geçirilmeli; `ok`: madde tamam.
 */
export type ReadinessLevel = 'ok' | 'warn' | 'block';

/** Maddenin düzeltildiği alan; editör tıklanınca oraya götürür. */
export type ReadinessTarget = 'caption' | 'hashtags' | 'media' | 'alt' | 'date' | 'review' | 'approval';

export interface ReadinessItem {
  id: string;
  level: ReadinessLevel;
  text: string;
  target?: ReadinessTarget;
}

export interface ReadinessInput {
  platform: PlatformId;
  format: string;
  caption: string;
  hashtags: string[];
  assets: Pick<Asset, 'kind' | 'width' | 'height' | 'altText'>[];
  scheduledAt: string | null;
  status: PostStatus;
  review: Pick<PostReview, 'status'> | null;
  approval?: Pick<PostApproval, 'status'> | null;
  /** Takım müşteriden önce ekip onayı istiyor (Ayarlar › Genel › İş akışı). */
  requireApproval?: boolean;
}

/** Görselsiz paylaşılamayan platformlar. */
const MEDIA_REQUIRED = new Set<PlatformId>(['instagram', 'tiktok', 'youtube']);
/** Etiket sınırı kural olan (öneri değil) platformlar: fazlası gönderiyi reddettirir. */
const HARD_TAG_LIMIT = new Set<PlatformId>(['instagram']);
/** Oran farkı bu kadarı geçerse platform kırpar ya da kenar boşluğu bırakır. */
const ASPECT_TOLERANCE = 0.03;

/** Paylaşılacak metin: gönderi metni, boş satır, etiketler (kopyalanan metinle aynı). */
export function composedText(caption: string, hashtags: string[]): string {
  return [caption.trim(), hashtags.join(' ')].filter(Boolean).join('\n\n');
}

function needsVideo(platform: PlatformId, format: string): boolean {
  return platform === 'tiktok' || (platform === 'youtube' && format === 'shorts');
}

export function checkReadiness(input: ReadinessInput, now = new Date()): ReadinessItem[] {
  const platform = getPlatform(input.platform);
  const format = getFormat(input.platform, input.format);
  const items: ReadinessItem[] = [];

  // Metin ve etiketler birlikte sayılır: platform ikisini tek metin olarak alır.
  const length = composedText(input.caption, input.hashtags).length;
  if (!input.caption.trim()) {
    items.push({ id: 'text', level: 'warn', text: 'Metin yazılmadı', target: 'caption' });
  } else if (length > platform.captionLimit) {
    const extra = length - platform.captionLimit;
    items.push({
      id: 'text',
      level: 'block',
      text: input.hashtags.length
        ? `Metin ve etiketler birlikte ${platform.label} sınırını ${extra} karakter aşıyor`
        : `Metin ${platform.label} sınırını ${extra} karakter aşıyor`,
      target: 'caption',
    });
  } else {
    items.push({ id: 'text', level: 'ok', text: `Metin sınırın içinde (${length} / ${platform.captionLimit})`, target: 'caption' });
  }

  const tags = input.hashtags.length;
  if (tags > platform.hashtagLimit) {
    const hard = HARD_TAG_LIMIT.has(platform.id);
    items.push({
      id: 'tags',
      level: hard ? 'block' : 'warn',
      text: hard
        ? `${platform.label} en fazla ${platform.hashtagLimit} etiket kabul eder; ${tags} var`
        : `${platform.label} için en fazla ${platform.hashtagLimit} etiket önerilir; ${tags} var`,
      target: 'hashtags',
    });
  } else {
    items.push({ id: 'tags', level: 'ok', text: tags ? `${tags} etiket` : 'Etiket yok', target: 'hashtags' });
  }

  const media = input.assets;
  if (!media.length) {
    items.push(
      MEDIA_REQUIRED.has(platform.id)
        ? { id: 'media', level: 'block', text: `${platform.label} görselsiz gönderi kabul etmez`, target: 'media' }
        : { id: 'media', level: 'ok', text: 'Yalnızca metin; görsel isteğe bağlı', target: 'media' },
    );
  } else if (needsVideo(platform.id, format.id) && !media.some((asset) => asset.kind === 'video')) {
    const name = format.id === 'shorts' ? 'YouTube Shorts' : platform.label;
    items.push({ id: 'media', level: 'block', text: `${name} video ister; gönderide yalnızca görsel var`, target: 'media' });
  } else {
    items.push({ id: 'media', level: 'ok', text: media.length === 1 ? '1 medya eklendi' : `${media.length} medya eklendi`, target: 'media' });
  }

  // Oran yalnızca boyutu bilinen dosyalarda denetlenir.
  const target = format.width / format.height;
  const off = media.filter((asset) => asset.width && asset.height && Math.abs(asset.width / asset.height / target - 1) > ASPECT_TOLERANCE).length;
  if (off) {
    items.push({
      id: 'aspect',
      level: 'warn',
      text: `${media.length === 1 ? 'Görselin' : `${off} dosyanın`} oranı “${format.label}” biçimine uymuyor; platform kırpabilir`,
      target: 'media',
    });
  }

  const images = media.filter((asset) => asset.kind === 'image');
  const missingAlt = images.filter((asset) => !asset.altText.trim()).length;
  if (images.length) {
    items.push(
      missingAlt
        ? { id: 'alt', level: 'warn', text: `${missingAlt} görselde alt metin yok`, target: 'alt' }
        : { id: 'alt', level: 'ok', text: 'Alt metinler yazıldı', target: 'alt' },
    );
  }

  if (input.status !== 'published') {
    if (!input.scheduledAt) {
      items.push({ id: 'date', level: 'warn', text: 'Yayın tarihi verilmedi', target: 'date' });
    } else if (new Date(input.scheduledAt).getTime() < now.getTime()) {
      items.push({ id: 'date', level: 'warn', text: 'Yayın tarihi geçti; yayımlandıysa durumu “Yayınlandı” yapın', target: 'date' });
    } else {
      items.push({ id: 'date', level: 'ok', text: 'Yayın tarihi verildi', target: 'date' });
    }
  }

  if (input.approval?.status === 'changes') {
    items.push({ id: 'approval', level: 'block', text: 'Ekip düzeltme istedi', target: 'approval' });
  } else if (input.approval?.status === 'pending') {
    items.push({ id: 'approval', level: 'warn', text: 'Ekip onayı bekleniyor', target: 'approval' });
  } else if (input.approval?.status === 'approved') {
    items.push({ id: 'approval', level: 'ok', text: 'Ekip onayladı', target: 'approval' });
  } else if (input.requireApproval && input.status !== 'published') {
    items.push({ id: 'approval', level: 'warn', text: 'Ekip onayına gönderilmedi', target: 'approval' });
  }

  if (input.review?.status === 'changes') {
    items.push({ id: 'review', level: 'block', text: 'Müşteri düzeltme istedi', target: 'review' });
  } else if (input.review?.status === 'pending') {
    items.push({ id: 'review', level: 'warn', text: 'Müşteri onayı bekleniyor', target: 'review' });
  } else if (input.review?.status === 'approved') {
    items.push({ id: 'review', level: 'ok', text: 'Müşteri onayladı', target: 'review' });
  }

  return items;
}

export interface ReadinessSummary {
  blocks: number;
  warns: number;
  /** “Yayına hazır”, “2 engel, 1 uyarı” gibi kısa özet. */
  label: string;
}

export function summarizeReadiness(items: ReadinessItem[]): ReadinessSummary {
  const blocks = items.filter((item) => item.level === 'block').length;
  const warns = items.filter((item) => item.level === 'warn').length;
  const parts = [blocks && `${blocks} engel`, warns && `${warns} uyarı`].filter(Boolean);
  return { blocks, warns, label: parts.length ? parts.join(', ') : 'Yayına hazır' };
}

/** İçerik listesinde işaretlenecek mi: yalnızca taslak ve planlanmış gönderilerde, engel varsa. */
export function isBlocked(input: ReadinessInput, now = new Date()): boolean {
  if (input.status !== 'draft' && input.status !== 'scheduled') return false;
  return checkReadiness(input, now).some((item) => item.level === 'block');
}
