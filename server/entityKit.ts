import { ZipArchive } from 'archiver';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { monthlyQuota } from '../shared/quota.ts';
import type { Writable } from 'node:stream';
import yauzl from 'yauzl';
import { normalizeHandle } from '../shared/handles.ts';
import { cleanHashtags } from '../shared/hashtags.ts';
import { PLATFORMS } from '../shared/platforms.ts';
import type {
  BrandColor, BrandColorRole, EntityAssetRole, EntityData, EntityDetail, EntityKitImport, EntityType, MemoryCategory,
} from '../shared/types.ts';
import { paths } from './config.ts';
import { get, run, tx } from './db.ts';
import {
  Invalid, createEntity, createMemory, getEntity, getEntityByHandle, linkAssets, updateEntity, updateLink, updateMemory,
} from './repo/entities.ts';
import { assetFilePath, getAssetRow, ingest, purgeAsset } from './storage.ts';
import { brandHashtagSets, createHashtagSet } from './repo/hashtagSets.ts';

// Hafıza kaydını (kişi, marka, ürün, stil, mekân) başka bir Bellek'e taşımak için tek
// dosya: tanım ve marka kiti, referans görseller rolleriyle, kapak ve notlar. Biçim
// sürümlüdür; içe aktarırken dosyadaki her şey güvenilmez veri sayılır ve süzülür.

export const KIT_FORMAT = 1;
const KIT_KIND = 'hafiza-kaydi';
const MANIFEST = 'bellek-kayit.json';
const FILE_ENTRY = /^dosyalar\/(\d{1,4})\.([a-z0-9]{2,5})$/;
const MAX_FILES = 500;
const MAX_MEMORIES = 500;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;

const TYPES: EntityType[] = ['person', 'brand', 'product', 'style', 'place'];
const ROLES: EntityAssetRole[] = ['reference', 'logo', 'example'];
const CATEGORIES: MemoryCategory[] = ['fact', 'preference', 'style', 'rule'];
const COLOR_ROLES: BrandColorRole[] = ['primary', 'secondary', 'accent', 'neutral', 'background', 'text'];

interface KitAsset {
  file: string;
  role: EntityAssetRole;
  note: string | null;
  title: string | null;
  tags: string[];
  filename: string;
  altText?: string;
}

interface KitManifest {
  app: 'Bellek';
  kind: typeof KIT_KIND;
  format: number;
  exportedAt: string;
  entity: { type: EntityType; name: string; handle: string; description: string; profile: string; data: EntityData; pinned: boolean };
  avatar: string | null;
  assets: KitAsset[];
  memories: { content: string; category: MemoryCategory; pinned: boolean; enabled: boolean }[];
  /** Markanın etiket setleri (yalnızca markalarda). */
  hashtagSets?: { name: string; tags: string[] }[];
}

const TYPE_LABEL: Record<EntityType, string> = { person: 'kişi', brand: 'marka', product: 'ürün', style: 'stil', place: 'mekân' };

function extOf(filename: string, kind: string): string {
  return (filename.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? (kind === 'video' ? 'mp4' : 'jpg')).toLowerCase();
}

function readme(detail: EntityDetail): string {
  return [
    `Bellek hafıza kaydı: ${detail.name} (${TYPE_LABEL[detail.type]})`,
    '',
    'Bu dosya bir Bellek hafıza kaydıdır. Başka bir Bellek\'te açmak için:',
    'Hafıza sayfası › “İçe aktar” düğmesi › bu .zip dosyasını seçin.',
    '',
    `İçinde: ${detail.assets.length} görsel ya da video, ${detail.memories.length} not.`,
    `Dışa aktarıldı: ${new Date().toLocaleString('tr-TR')}`,
    '',
  ].join('\n');
}

/** Kaydı ZIP olarak akıtır: bellek-kayit.json + dosyalar/ + OKUBENI.txt. */
export async function writeEntityKit(detail: EntityDetail, output: Writable): Promise<void> {
  const files = detail.assets.map((asset, index) => ({ asset, name: `dosyalar/${index + 1}.${extOf(asset.filename, asset.kind)}` }));
  const manifest: KitManifest = {
    app: 'Bellek',
    kind: KIT_KIND,
    format: KIT_FORMAT,
    exportedAt: new Date().toISOString(),
    entity: {
      type: detail.type, name: detail.name, handle: detail.handle, description: detail.description,
      profile: detail.profile, data: detail.data, pinned: detail.pinned,
    },
    avatar: files.find((file) => file.asset.id === detail.avatarAssetId)?.name ?? null,
    assets: files.map(({ asset, name }) => ({
      file: name, role: asset.role, note: asset.note, title: asset.title, tags: asset.tags, filename: asset.filename, altText: asset.altText,
    })),
    memories: detail.memories.map((memory) => ({ content: memory.content, category: memory.category, pinned: memory.pinned, enabled: memory.enabled })),
    hashtagSets: detail.type === 'brand' ? brandHashtagSets(detail.id).map((set) => ({ name: set.name, tags: set.tags })) : [],
  };

  const archive = new ZipArchive({ zlib: { level: 6 } });
  const done = new Promise<void>((resolve, reject) => {
    archive.on('error', reject);
    output.on('finish', resolve);
    output.on('close', resolve);
    output.on('error', reject);
  });
  archive.pipe(output);
  // İndirme yarıda kesilirse arşiv durur; açık dosyalar kapanır.
  output.on('close', () => {
    if (!(output as Writable & { writableFinished?: boolean }).writableFinished) archive.abort();
  });
  archive.append(JSON.stringify(manifest, null, 2), { name: MANIFEST });
  archive.append(readme(detail), { name: 'OKUBENI.txt' });
  for (const { asset, name } of files) {
    const row = getAssetRow(asset.id);
    const file = row ? assetFilePath(row) : '';
    if (file && fs.existsSync(file)) archive.file(file, { name });
  }
  void archive.finalize().catch(() => undefined);
  await done;
}

// ───────────────────────── İçe aktarma ─────────────────────────

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function cleanData(raw: unknown): EntityData {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const data: EntityData = {};
  for (const key of ['tagline', 'industry', 'audience', 'tone', 'values', 'dos', 'donts', 'website', 'role', 'category', 'price'] as const) {
    if (typeof source[key] === 'string') data[key] = text(source[key], 4000);
  }
  if (Array.isArray(source.colors)) {
    data.colors = source.colors
      .filter((color): color is Record<string, unknown> => !!color && typeof color === 'object')
      .filter((color) => typeof color.hex === 'string' && /^#[0-9a-f]{3,8}$/i.test(color.hex))
      .slice(0, 24)
      .map((color): BrandColor => ({
        name: text(color.name, 60),
        hex: String(color.hex),
        role: COLOR_ROLES.includes(color.role as BrandColorRole) ? (color.role as BrandColorRole) : 'accent',
      }));
  }
  if (source.fonts && typeof source.fonts === 'object') {
    const fonts = source.fonts as Record<string, unknown>;
    data.fonts = {
      ...(typeof fonts.heading === 'string' ? { heading: text(fonts.heading, 100) } : {}),
      ...(typeof fonts.body === 'string' ? { body: text(fonts.body, 100) } : {}),
    };
  }
  if (Array.isArray(source.hashtags)) {
    data.hashtags = source.hashtags.filter((tag): tag is string => typeof tag === 'string' && !!tag.trim()).slice(0, 60).map((tag) => tag.slice(0, 80));
  }
  if (source.socials && typeof source.socials === 'object') {
    const socials = source.socials as Record<string, unknown>;
    data.socials = Object.fromEntries(
      PLATFORMS.filter((platform) => typeof socials[platform.id] === 'string').map((platform) => [platform.id, text(socials[platform.id], 300)]),
    );
  }
  if (source.emoji === 'none' || source.emoji === 'light' || source.emoji === 'rich') data.emoji = source.emoji;
  const quota = monthlyQuota(source);
  if (quota) data.monthlyPosts = quota;
  return data;
}

const MAX_FILE_BYTES = 2 * 1024 ** 3;
const MAX_TOTAL_BYTES = 8 * 1024 ** 3;
/** Görseller ve videolar zaten sıkıştırılmıştır; bundan çok daha fazla açılan girdi ZIP bombasıdır. */
const MAX_RATIO = 20;
const RATIO_FLOOR = 1024 * 1024;

const NOT_A_KIT = 'Bu ZIP bir Bellek hafıza kaydı değil. Bir kaydın sayfasındaki “Dışa aktar” ile alınmış dosyayı seçin.';

/** Arşivi baştan sona bir kez dolaşır; `visit` bitmeden sonraki girdiye geçilmez. Hata olursa arşiv kapanır. */
function walkZip(zipPath: string, visit: (zip: yauzl.ZipFile, entry: yauzl.Entry, name: string) => Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) return reject(new Invalid('ZIP dosyası açılamadı. Bellek\'ten dışa aktarılmış bir hafıza kaydı seçin.'));
      let failed = false;
      const fail = (error: unknown) => {
        if (failed) return;
        failed = true;
        try {
          zip.close();
        } catch {
          // Zaten kapanmış.
        }
        reject(error);
      };
      zip.on('error', fail);
      zip.on('end', () => {
        if (!failed) resolve();
      });
      zip.on('entry', (entry: yauzl.Entry) => {
        visit(zip, entry, entry.fileName.replace(/\\/g, '/')).then(() => zip.readEntry(), fail);
      });
      zip.readEntry();
    });
  });
}

function readManifestEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  if (entry.uncompressedSize > MAX_MANIFEST_BYTES) return Promise.reject(new Invalid(NOT_A_KIT));
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) return reject(error ?? new Invalid('Arşiv okunamadı.'));
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_MANIFEST_BYTES) {
          stream.destroy();
          reject(new Invalid(NOT_A_KIT));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

/** Birinci geçiş: yalnızca tanım dosyası okunur; tam yedek seçildiyse ayrıca söylenir. */
async function readManifest(zipPath: string): Promise<Record<string, unknown>> {
  let manifest: Record<string, unknown> | null = null;
  let backup = false;
  await walkZip(zipPath, async (zip, entry, name) => {
    if (name === 'bellek.db') backup = true;
    if (name !== MANIFEST || manifest) return;
    const buffer = await readManifestEntry(zip, entry);
    try {
      const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) manifest = parsed as Record<string, unknown>;
    } catch {
      // Bozuk tanım aşağıda "kayıt değil" diye reddedilir.
    }
  });
  if (!manifest) {
    throw new Invalid(backup ? 'Bu, Bellek\'in tüm yedeği; tek bir hafıza kaydı değil. Tüm yedeği Ayarlar › Veri ve yedekleme bölümünden içe aktarın.' : NOT_A_KIT);
  }
  return manifest;
}

function extractEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) return reject(error ?? new Invalid('Arşiv okunamadı.'));
      const out = fs.createWriteStream(target);
      let size = 0;
      const abort = (reason: unknown) => {
        stream.destroy();
        out.destroy();
        void fsp.rm(target, { force: true }).finally(() => reject(reason));
      };
      // Başlıktaki boyuta güvenilmez; gerçekten yazılan bayt sayılır.
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > Math.min(entry.uncompressedSize, MAX_FILE_BYTES)) abort(new Invalid('Arşivdeki bir dosya bildirdiğinden büyük çıktı; dosya bozuk ya da zararlı olabilir.'));
      });
      stream.on('error', abort);
      out.on('error', abort);
      out.on('close', () => resolve());
      stream.pipe(out);
    });
  });
}

/**
 * İkinci geçiş: yalnızca tanımda adı geçen dosyalar, her biri bir kez ve sınırlar içinde
 * çıkarılır. Hedef adları bizim; arşivdeki adlar yalnızca eşleştirme için kullanılır.
 */
async function extractFiles(zipPath: string, wanted: Set<string>, files: Map<string, string>): Promise<void> {
  const prefix = `kayit-${crypto.randomBytes(6).toString('hex')}`;
  let total = 0;
  await walkZip(zipPath, async (zip, entry, name) => {
    if (!wanted.has(name) || files.has(name)) return;
    const match = FILE_ENTRY.exec(name);
    if (!match) return;
    const size = entry.uncompressedSize;
    if (size > MAX_FILE_BYTES) throw new Invalid('Arşivdeki bir dosya 2 GB sınırını aşıyor.');
    if (size > RATIO_FLOOR && size > entry.compressedSize * MAX_RATIO) {
      throw new Invalid('Arşiv olağan dışı biçimde sıkıştırılmış; zararlı olabileceği için açılmadı.');
    }
    total += size;
    if (total > MAX_TOTAL_BYTES) throw new Invalid('Kaydın dosyaları toplamda 8 GB sınırını aşıyor.');
    const target = path.join(paths.tmp, `${prefix}-${match[1]}.${match[2]}`);
    await extractEntry(zip, entry, target);
    files.set(name, target);
  });
}

/** Aynı türde aynı adlı bir kayıt varsa sonuna sayı eklenir: “Tablo Kahve (2)”. */
function freeName(type: EntityType, name: string): string {
  const taken = (candidate: string) => !!get(`SELECT 1 FROM entities WHERE type = ? AND name = ? AND deleted_at IS NULL`, type, candidate);
  if (!taken(name)) return name;
  for (let n = 2; n < 1000; n++) if (!taken(`${name} (${n})`)) return `${name} (${n})`;
  return `${name} (${Date.now()})`;
}

/** Bir hafıza kaydı ZIP'ini içe aktarır; her zaman yeni bir kayıt açar, var olanı değiştirmez. */
export async function importEntityKit(zipPath: string): Promise<EntityKitImport> {
  const files = new Map<string, string>();
  // Bu içe aktarmayla kütüphaneye ilk kez giren dosyalar: yarıda kalırsa geri alınır.
  const created: string[] = [];
  try {
    const manifest = await readManifest(zipPath);
    if (manifest.app !== 'Bellek' || manifest.kind !== KIT_KIND) throw new Invalid(NOT_A_KIT);
    if (typeof manifest.format !== 'number' || manifest.format > KIT_FORMAT) {
      throw new Invalid('Bu kayıt Bellek\'in daha yeni bir sürümünden alınmış. Önce Bellek\'i güncelleyin, sonra yeniden deneyin.');
    }
    const source = (manifest.entity && typeof manifest.entity === 'object' ? manifest.entity : {}) as Record<string, unknown>;
    const type = TYPES.includes(source.type as EntityType) ? (source.type as EntityType) : 'person';
    const originalName = text(source.name, 120).trim();
    if (!originalName) throw new Invalid('Kayıtta bir ad yok; dosya bozuk görünüyor.');

    const entries = (Array.isArray(manifest.assets) ? manifest.assets : [])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .slice(0, MAX_FILES);
    const memories = (Array.isArray(manifest.memories) ? manifest.memories : [])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        content: text(item.content, 4000).trim(),
        category: CATEGORIES.includes(item.category as MemoryCategory) ? (item.category as MemoryCategory) : 'fact',
        pinned: item.pinned === true,
        enabled: item.enabled !== false,
      }))
      .filter((item) => item.content)
      .slice(0, MAX_MEMORIES);

    const sets = (Array.isArray(manifest.hashtagSets) ? manifest.hashtagSets : [])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && Array.isArray(item.tags))
      .map((item) => ({ name: text(item.name, 60), tags: cleanHashtags((item.tags as unknown[]).filter((tag) => typeof tag === 'string')) }))
      .filter((item) => item.tags.length)
      .slice(0, 50);

    // Dosyalar ancak tanım geçerliyse ve yalnızca tanımda adı geçenler çıkarılır.
    const wanted = new Set(entries.map((item) => (typeof item.file === 'string' ? item.file : '')).filter((file) => FILE_ENTRY.test(file)));
    await extractFiles(zipPath, wanted, files);

    // Önce dosyalar kütüphaneye alınır; aynı dosya zaten varsa yeni kopya açılmaz.
    const startedAt = new Date(Date.now() - 1).toISOString();
    const imported: { assetId: string; file: string; role: EntityAssetRole; note: string }[] = [];
    let skipped = 0;
    for (const item of entries) {
      const file = typeof item.file === 'string' ? item.file : '';
      const tmp = files.get(file);
      if (!tmp) {
        skipped++;
        continue;
      }
      files.delete(file);
      try {
        const filename = text(item.filename, 120).replace(/[\\/]/g, '-') || path.basename(file);
        const title = text(item.title, 200).trim() || null;
        const asset = await ingest({ filePath: tmp, filename, source: 'upload', title });
        // Kütüphanede zaten olan dosyanın adına ve etiketlerine dokunulmaz.
        if (asset.createdAt >= startedAt && !created.includes(asset.id)) {
          created.push(asset.id);
          const tags = Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 30).map((tag) => tag.slice(0, 40)) : [];
          if (tags.length) run(`UPDATE assets SET tags = ? WHERE id = ?`, JSON.stringify(tags), asset.id);
          const altText = text(item.altText, 1000).replace(/\s+/g, ' ').trim();
          if (altText) run(`UPDATE assets SET alt_text = ? WHERE id = ?`, altText, asset.id);
        }
        imported.push({
          assetId: asset.id,
          file,
          role: ROLES.includes(item.role as EntityAssetRole) ? (item.role as EntityAssetRole) : 'reference',
          note: text(item.note, 500).trim(),
        });
      } catch {
        skipped++;
      }
    }

    const name = freeName(type, originalName);
    const wantedHandle = normalizeHandle(text(source.handle, 60));
    const handle = wantedHandle && !getEntityByHandle(wantedHandle) ? wantedHandle : undefined;

    // Kayıt, bağlantılar ve notlar tek işlemde: biri başarısız olursa hiçbiri kalmaz.
    const entityId = tx(() => {
      const entity = createEntity({
        type, name, handle, description: text(source.description, 4000), profile: text(source.profile, 8000),
        data: cleanData(source.data), pinned: source.pinned === true,
      });
      for (const role of ROLES) {
        const ids = imported.filter((item) => item.role === role).map((item) => item.assetId);
        if (ids.length) linkAssets(entity.id, ids, role);
      }
      for (const item of imported) if (item.note) updateLink(entity.id, item.assetId, { note: item.note });
      const avatar = imported.find((item) => item.file === manifest.avatar);
      if (avatar) updateEntity(entity.id, { avatarAssetId: avatar.assetId });
      if (type === 'brand') {
        for (const set of sets) createHashtagSet({ name: set.name, tags: set.tags, brandId: entity.id });
      }
      for (const item of memories) {
        const memory = createMemory({ content: item.content, category: item.category, entityId: entity.id, pinned: item.pinned });
        if (!item.enabled) updateMemory(memory.id, { enabled: false });
      }
      return entity.id;
    });

    return {
      entity: getEntity(entityId)!,
      files: new Set(imported.map((item) => item.assetId)).size,
      skipped,
      memories: memories.length,
      renamed: name !== originalName,
    };
  } catch (error) {
    // Yarım kalan içe aktarma kütüphanede sahipsiz dosya bırakmasın.
    for (const id of created) await purgeAsset(id).catch(() => undefined);
    throw error;
  } finally {
    await Promise.all([...files.values()].map((file) => fsp.rm(file, { force: true })));
    await fsp.rm(zipPath, { force: true });
  }
}
