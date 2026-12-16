import sharp from 'sharp';
import type { Media } from '../providers/types.ts';

/** Görseli tam istenen piksel ölçüsüne getirir; fazlalık, ilgi çekici bölge korunarak kırpılır. */
export async function fitImage(media: Media, width: number, height: number): Promise<Media> {
  const source = sharp(media.data, { animated: false }).rotate();
  const meta = await sharp(media.data).metadata();
  if (meta.width === width && meta.height === height) return media;
  const resized = source.resize(width, height, { fit: 'cover', position: sharp.strategy.attention, kernel: 'lanczos3' });
  if (meta.hasAlpha) return { data: await resized.png({ compressionLevel: 8 }).toBuffer(), mime: 'image/png' };
  if (media.mime.includes('png')) return { data: await resized.png({ compressionLevel: 8 }).toBuffer(), mime: 'image/png' };
  return { data: await resized.jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer(), mime: 'image/jpeg' };
}

/** Maskeyi gri tonlamalı, verilen ölçüde ham piksele çevirir (beyaz = değişecek alan). */
async function maskPixels(mask: Buffer, width: number, height: number, blur = 0): Promise<Buffer> {
  let pipeline = sharp(mask).flatten({ background: '#000000' }).resize(width, height, { fit: 'fill' }).greyscale();
  if (blur > 0.3) pipeline = pipeline.blur(blur);
  return pipeline.raw().toBuffer();
}

/** Maskeyi, modele gönderilen görselle aynı ölçüde PNG olarak hazırlar. */
export async function maskFor(image: Buffer, mask: Buffer): Promise<Buffer> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 1024;
  const height = meta.height ?? 1024;
  return sharp(await maskPixels(mask, width, height), { raw: { width, height, channels: 1 } }).png().toBuffer();
}

/**
 * Maskeyi doğrudan alamayan modeller için: görselin, değişecek alanı macentayla
 * boyanmış bir kopyası. Model iki görseli karşılaştırıp neresinin değişeceğini anlar.
 */
export async function markupImage(image: Buffer, mask: Buffer): Promise<Buffer> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 1024;
  const height = meta.height ?? 1024;
  const alpha = await sharp(await maskPixels(mask, width, height), { raw: { width, height, channels: 1 } })
    .linear(0.6, 0)
    .raw()
    .toBuffer();
  const overlay = await sharp({ create: { width, height, channels: 3, background: '#FF00C8' } })
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  return sharp(image).removeAlpha().composite([{ input: overlay }]).jpeg({ quality: 90 }).toBuffer();
}

/**
 * Düzenlenmiş görseli özgünün üzerine yalnızca maskeli alanda bindirir. Model
 * görselin başka yerlerini de değiştirmiş olsa bile işaretlenmeyen pikseller
 * özgün hâliyle kalır; kenar yumuşatılarak geçiş görünmez yapılır.
 */
export async function blendWithMask(original: Buffer, edited: Buffer, mask: Buffer): Promise<Media> {
  const base = sharp(original, { animated: false }).rotate();
  const meta = await sharp(await base.clone().toBuffer()).metadata();
  const width = meta.width ?? 1024;
  const height = meta.height ?? 1024;
  const feather = Math.max(2, Math.round(Math.min(width, height) / 220));
  const alpha = await maskPixels(mask, width, height, feather);
  const patch = await sharp(edited)
    .rotate()
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  const composed = base.clone().composite([{ input: patch }]);
  if (meta.hasAlpha) return { data: await composed.png({ compressionLevel: 8 }).toBuffer(), mime: 'image/png' };
  return { data: await composed.jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer(), mime: 'image/jpeg' };
}

/** Yapay zekâsız büyütme: fal.ai bağlı değilken son çare. */
export async function localUpscale(image: Buffer, factor = 2): Promise<Media> {
  const meta = await sharp(image).rotate().metadata();
  const width = Math.min(8192, Math.round((meta.width ?? 1024) * factor));
  const resized = sharp(image).rotate().resize({ width, kernel: 'lanczos3' }).sharpen({ sigma: 0.6 });
  if (meta.hasAlpha) return { data: await resized.png({ compressionLevel: 8 }).toBuffer(), mime: 'image/png' };
  return { data: await resized.jpeg({ quality: 94 }).toBuffer(), mime: 'image/jpeg' };
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Tam kare, saydam zeminli altyazı görseli; videonun üzerine zamanlı olarak bindirilir. */
export async function subtitleFrame(lines: string[], width: number, height: number): Promise<Buffer> {
  const size = Math.round(Math.min(width, height) * 0.048);
  const lineHeight = Math.round(size * 1.32);
  const padding = Math.round(size * 0.55);
  const longest = Math.max(...lines.map((line) => line.length), 1);
  const boxWidth = Math.min(width * 0.92, longest * size * 0.56 + padding * 2);
  const boxHeight = lines.length * lineHeight + padding * 1.4;
  const top = Math.round(height * 0.86 - boxHeight);
  const left = Math.round((width - boxWidth) / 2);
  const text = lines
    .map(
      (line, index) =>
        `<text x="${width / 2}" y="${top + padding * 0.7 + lineHeight * (index + 0.78)}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#FFFFFF">${escapeXml(line)}</text>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="${left}" y="${top}" width="${boxWidth}" height="${boxHeight}" rx="${Math.round(size * 0.35)}" fill="#000000" fill-opacity="0.66"/>${text}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Açılış yazısı: videonun ilk saniyelerinde, üst üçte birde büyük ve kalın harflerle duran
 * kısa bir başlık. Altına yumuşak bir karartma düşer ki her görüntüde okunsun.
 */
export async function hookFrame(text: string, width: number, height: number): Promise<Buffer> {
  const words = text.replace(/\s+/g, ' ').trim().toLocaleUpperCase('tr-TR').split(' ');
  const size = Math.round(Math.min(width, height) * 0.085);
  const maxChars = Math.max(8, Math.floor((width * 0.84) / (size * 0.6)));
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 4);
  const lineHeight = Math.round(size * 1.08);
  const top = Math.round(height * 0.2);
  const text_ = shown
    .map((item, index) => `<text x="${width / 2}" y="${top + lineHeight * (index + 1)}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="800" font-size="${size}" fill="#FFFFFF" letter-spacing="${-size * 0.01}">${escapeXml(item)}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.55" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#g)"/>${text_}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Marka zemini üzerinde ortalanmış logo: videonun kapanış karesi. */
export async function outroFrame(logo: Buffer | null, background: string, title: string, width: number, height: number): Promise<Buffer> {
  const canvas = sharp({ create: { width, height, channels: 3, background: /^#[0-9a-f]{6}$/i.test(background) ? background : '#111111' } });
  if (logo) {
    const edge = Math.round(Math.min(width, height) * 0.42);
    const mark = await sharp(logo).rotate().resize(edge, edge, { fit: 'inside' }).png().toBuffer();
    return canvas.composite([{ input: mark, gravity: 'centre' }]).png().toBuffer();
  }
  const size = Math.round(Math.min(width, height) * 0.08);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="50%" y="52%" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#FFFFFF">${escapeXml(title)}</text></svg>`;
  return canvas.composite([{ input: Buffer.from(svg) }]).png().toBuffer();
}

export type ResizeMode = 'crop' | 'blur' | 'fill';

/**
 * Görseli başka bir ölçüye uyarlar, üretim yapmadan ve ücretsiz:
 * - `crop`: taşan kısım, ilgi çekici bölge korunarak kırpılır;
 * - `blur`: görselin tamamı ortada durur, boşluğu kendi bulanık kopyası doldurur;
 * - `fill`: görselin tamamı ortada durur, boşluk düz renkle (ör. marka rengi) dolar.
 */
export async function resizeTo(media: Media, width: number, height: number, mode: ResizeMode, background = '#ffffff'): Promise<Media> {
  if (mode === 'crop') return fitImage(media, width, height);
  const source = await sharp(media.data, { animated: false }).rotate().toBuffer();
  const meta = await sharp(source).metadata();
  const transparent = !!meta.hasAlpha && mode === 'fill' && background === 'transparent';
  const foreground = await sharp(source).resize(width, height, { fit: 'inside', kernel: 'lanczos3' }).toBuffer();
  const fg = await sharp(foreground).metadata();
  const left = Math.round((width - (fg.width ?? width)) / 2);
  const top = Math.round((height - (fg.height ?? height)) / 2);

  let base: ReturnType<typeof sharp>;
  if (mode === 'blur') {
    const sigma = Math.max(8, Math.round(Math.max(width, height) / 45));
    base = sharp(await sharp(source).resize(width, height, { fit: 'cover' }).blur(sigma).modulate({ brightness: 0.82, saturation: 1.05 }).toBuffer());
  } else {
    base = sharp({ create: { width, height, channels: 4, background: transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : background } });
  }
  const composed = base.composite([{ input: foreground, left, top }]);
  if (transparent || (meta.hasAlpha && mode === 'fill')) return { data: await composed.png({ compressionLevel: 8 }).toBuffer(), mime: 'image/png' };
  return { data: await composed.flatten({ background: '#ffffff' }).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer(), mime: 'image/jpeg' };
}
