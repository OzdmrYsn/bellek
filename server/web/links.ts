import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import type { Asset } from '../../shared/types.ts';
import { paths } from '../config.ts';
import { Invalid } from '../repo/entities.ts';
import { ingest } from '../storage.ts';
import { assertPublic } from './site.ts';

/*
  Bağlantıdan içe aktarma: Google Drive’da “bağlantıya sahip olan herkes” ile paylaşılmış bir
  dosya, Dropbox dosya ya da klasör bağlantısı ya da doğrudan bir görsel/video adresi. Dosya
  geçici klasöre akıtılarak indirilir (büyük videolar belleği doldurmaz), sonra kütüphaneye
  yüklenmiş gibi eklenir. Her yönlendirme yeniden denetlenir: yerel ağ adreslerine gidilmez.
*/

export const MAX_LINKS = 10;
const MAX_FILE = 500 * 1024 * 1024;
const MAX_FOLDER = 1024 * 1024 * 1024;
const MAX_FOLDER_FILES = 60;
const MEDIA_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif|tiff?|mp4|mov|m4v|webm)$/i;

export type LinkKind = 'drive' | 'dropbox' | 'dropbox-folder' | 'direct';

/** Paylaşım bağlantısını doğrudan indirme adresine çevirir. */
export function directLink(input: string): { url: string; kind: LinkKind } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Invalid('Bu bir bağlantıya benzemiyor.');
  }
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    if (url.pathname.includes('/folders/')) {
      throw new Invalid('Drive klasörleri bağlantıyla alınamıyor. Klasördeki dosyaları tek tek paylaşın ya da Drive’dan indirip yükleyin.');
    }
    const id = url.pathname.match(/\/d\/([\w-]{10,})/)?.[1] ?? url.searchParams.get('id');
    if (!id) throw new Invalid('Drive bağlantısında dosya bulunamadı.');
    return { url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`, kind: 'drive' };
  }
  if (host === 'dropbox.com' || host === 'www.dropbox.com') {
    url.searchParams.set('dl', '1');
    const folder = url.pathname.startsWith('/scl/fo/') || url.pathname.startsWith('/sh/');
    return { url: url.toString(), kind: folder ? 'dropbox-folder' : 'dropbox' };
  }
  return { url: url.toString(), kind: 'direct' };
}

function fileName(disposition: string | null, url: URL, fallback: string): string {
  const star = disposition?.match(/filename\*=(?:UTF-8'')?([^;]+)/i)?.[1];
  const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
  const raw = star ?? plain ?? path.basename(url.pathname);
  try {
    const name = decodeURIComponent(raw).trim();
    return name && name !== '/' ? name.slice(0, 160) : fallback;
  } catch {
    return raw.slice(0, 160) || fallback;
  }
}

/**
 * Genel internetteki bir adresi, boyut sınırıyla geçici bir dosyaya indirir. `trustedOrigin`,
 * yapılandırılmış bir API kökeninin (testlerde yerel sahte sunucu) denetimden muaf tutulmasıdır.
 */
export async function download(input: string, maxBytes: number, trustedOrigin?: string): Promise<{ file: string; type: string; name: string }> {
  let url = new URL(input);
  for (let hop = 0; hop < 8; hop++) {
    if (url.origin !== trustedOrigin) await assertPublic(url);
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10 * 60 * 1000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bellek)' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || !response.body) throw new Invalid(`Dosya indirilemedi (${response.status}). Bağlantının herkese açık olduğundan emin olun.`);
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > maxBytes) throw new Invalid(`Dosya çok büyük (en fazla ${Math.round(maxBytes / 1024 / 1024)} MB).`);
    const file = path.join(paths.tmp, `baglanti-${crypto.randomBytes(8).toString('hex')}`);
    let size = 0;
    const limited = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) limited.destroy(new Invalid(`Dosya çok büyük (en fazla ${Math.round(maxBytes / 1024 / 1024)} MB).`));
    });
    try {
      await pipeline(limited, fs.createWriteStream(file));
    } catch (error) {
      await fsp.rm(file, { force: true });
      throw error instanceof Invalid ? error : new Invalid('İndirme yarıda kesildi.');
    }
    return { file, type: response.headers.get('content-type') ?? '', name: fileName(response.headers.get('content-disposition'), url, 'dosya') };
  }
  throw new Invalid('Bağlantı çok fazla yönlendirme yapıyor.');
}

/** Dropbox klasörü ZIP olarak gelir: içindeki görsel ve videolar geçici dosyalara açılır. */
function unzipMedia(zipFile: string): Promise<{ file: string; name: string }[]> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipFile, { lazyEntries: true, autoClose: true }, (error, zip) => {
      if (error || !zip) return reject(new Invalid('Klasör arşivi açılamadı.'));
      const out: { file: string; name: string }[] = [];
      let total = 0;
      const fail = (cause: Error) => {
        zip.close();
        reject(cause);
      };
      zip.on('entry', (entry: yauzl.Entry) => {
        const name = path.basename(entry.fileName);
        if (/\/$/.test(entry.fileName) || name.startsWith('.') || !MEDIA_EXT.test(name)) return zip.readEntry();
        if (out.length >= MAX_FOLDER_FILES) return zip.readEntry();
        if (entry.uncompressedSize > MAX_FILE) return zip.readEntry();
        total += entry.uncompressedSize;
        if (total > MAX_FOLDER) return fail(new Invalid('Klasör çok büyük (en fazla 1 GB).'));
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return fail(new Invalid('Klasördeki bir dosya okunamadı.'));
          const file = path.join(paths.tmp, `klasor-${crypto.randomBytes(8).toString('hex')}`);
          let size = 0;
          stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            // Arşivin bildirdiği boyutla gerçek boyut tutmuyorsa (bozuk ya da kötü niyetli) durulur.
            if (size > entry.uncompressedSize + 1024) stream.destroy(new Invalid('Klasör arşivi bozuk.'));
          });
          pipeline(stream, fs.createWriteStream(file))
            .then(() => {
              out.push({ file, name });
              zip.readEntry();
            })
            .catch(() => fail(new Invalid('Klasördeki bir dosya okunamadı.')));
        });
      });
      zip.on('end', () => resolve(out));
      zip.on('error', () => reject(new Invalid('Klasör arşivi okunamadı.')));
      zip.readEntry();
    });
  });
}

export interface LinkImport {
  assets: Asset[];
  failed: { link: string; error: string }[];
}

/** Bağlantılardaki dosyaları kütüphaneye ekler; her bağlantı ayrı denenir. */
export async function importLinks(links: string[], userId: string): Promise<LinkImport> {
  const assets: Asset[] = [];
  const failed: { link: string; error: string }[] = [];
  for (const link of links.slice(0, MAX_LINKS)) {
    const temp: string[] = [];
    try {
      const { url, kind } = directLink(link);
      const got = await download(url, kind === 'dropbox-folder' ? MAX_FOLDER : MAX_FILE);
      temp.push(got.file);
      if (/text\/html/i.test(got.type)) {
        throw new Invalid(
          kind === 'drive'
            ? 'Drive dosyası herkese açık değil. Paylaşım ayarını “Bağlantıya sahip olan herkes” yapın.'
            : 'Bu bağlantı bir dosya değil, bir sayfa açıyor.',
        );
      }
      const files = kind === 'dropbox-folder' || /zip/i.test(got.type) ? await unzipMedia(got.file) : [{ file: got.file, name: got.name }];
      temp.push(...files.map((item) => item.file));
      if (!files.length) throw new Invalid('Klasörde görsel ya da video bulunamadı.');
      for (const item of files) {
        try {
          assets.push(await ingest({ filePath: item.file, filename: item.name, source: 'upload', userId }));
        } catch (error) {
          failed.push({ link: `${link} · ${item.name}`, error: error instanceof Error ? error.message : 'Dosya işlenemedi.' });
        }
      }
    } catch (error) {
      failed.push({ link, error: error instanceof Error ? error.message : 'Bağlantı okunamadı.' });
    } finally {
      // ingest başarılı dosyayı yerine taşır; geride kalanlar temizlenir.
      await Promise.all(temp.map((file) => fsp.rm(file, { force: true })));
    }
  }
  return { assets, failed };
}
