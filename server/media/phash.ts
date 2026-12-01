import sharp from 'sharp';
import { all, isOpen, run, type Row } from '../db.ts';

// Algısal parmak izi (dHash, 64 bit): görsel 9×8 gri bir kareye indirilir ve her
// pikselin sağ komşusundan parlak olup olmadığı yazılır. Yeniden boyutlanmış, yeniden
// sıkıştırılmış ya da hafifçe değiştirilmiş kopyalar birkaç bit içinde kalır.

/** 16 karakterlik onaltılık parmak izi; okunamayan görselde `null`. */
export async function dHash(source: Buffer): Promise<string | null> {
  try {
    const raw = await sharp(source, { animated: false })
      .rotate()
      .flatten({ background: '#ffffff' })
      .greyscale()
      .resize(9, 8, { fit: 'fill', kernel: 'cubic' })
      .raw()
      .toBuffer();
    let hex = '';
    for (let y = 0; y < 8; y++) {
      let byte = 0;
      for (let x = 0; x < 8; x++) byte = (byte << 1) | (raw[y * 9 + x] > raw[y * 9 + x + 1] ? 1 : 0);
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return null;
  }
}

function popcount(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export interface ParsedHash {
  hi: number;
  lo: number;
  /** Bilgi taşıyan bit sayısı; düz renkli görseller neredeyse sıfırdır. */
  bits: number;
}

export function parseHash(hex: string): ParsedHash {
  const hi = parseInt(hex.slice(0, 8), 16) >>> 0;
  const lo = parseInt(hex.slice(8, 16), 16) >>> 0;
  return { hi, lo, bits: popcount(hi) + popcount(lo) };
}

export function distance(a: ParsedHash, b: ParsedHash): number {
  return popcount((a.hi ^ b.hi) >>> 0) + popcount((a.lo ^ b.lo) >>> 0);
}

/** Neredeyse düz (tek renk, boş) görseller her şeye benzer görünür; karşılaştırmaya alınmaz. */
export function informative(hash: ParsedHash): boolean {
  return hash.bits >= 4 && hash.bits <= 60;
}

let filling: Promise<number> | null = null;

/** Parmak izi olmayan eski dosyaları arka planda, küçük parçalar hâlinde doldurur. */
export function backfillHashes(readSource: (row: Row) => Promise<Buffer | null>): Promise<number> {
  filling ??= (async () => {
    let done = 0;
    // Yedekten dönüş sırasında veritabanı bir an kapanır; o zaman iş bırakılır, dönüşten sonra yeniden başlatılır.
    while (isOpen()) {
      const rows = all<Row>(`SELECT * FROM assets WHERE phash IS NULL AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 40`);
      if (!rows.length) break;
      for (const row of rows) {
        const source = await readSource(row).catch(() => null);
        // Okunamayan dosya boş dizeyle işaretlenir ki her açılışta yeniden denenmesin.
        const hash = source ? await dHash(source) : null;
        if (!isOpen()) return done;
        run(`UPDATE assets SET phash = ? WHERE id = ?`, hash ?? '', row.id);
        done++;
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    return done;
  })().catch((error) => {
    console.error('[benzerlik izi]', error);
    return 0;
  }).finally(() => {
    filling = null;
  });
  return filling;
}
