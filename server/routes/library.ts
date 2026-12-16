import { MAX_LINKS, importLinks } from '../web/links.ts';
import { Router, type Request } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import multer from 'multer';
import path from 'node:path';
import sharp from 'sharp';
import { can } from '../../shared/permissions.ts';
import type {
  Asset, AssetSource, DetectedPerson, DuplicateReport, EntityAssetRole, PeopleDetection, SimilarAsset,
} from '../../shared/types.ts';
import { detectPeople } from '../ai/tasks.ts';
import { paths } from '../config.ts';
import { all, get, now, parseJson, run, tx, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { createToolJob } from '../jobs.ts';
import { detectPeopleLocal } from '../media/people.ts';
import { Invalid, NotFound, linkAssets, unlinkAsset } from '../repo/entities.ts';
import {
  UploadError, assetFilePath, getAsset, getAssetRow, getAssets, hydrateAssets, ingest, readAsset, thumbFilePath,
} from '../storage.ts';
import { distance, informative, parseHash, type ParsedHash } from '../media/phash.ts';
import { resizeTo, type ResizeMode } from '../media/image.ts';
import { clampEdge } from '../../shared/platforms.ts';
import { triggerIntegrationEvent } from '../integrations.ts';
import { actorOf, assertAny, assertCan, need, needAny } from '../middleware/auth.ts';
import { logActivity } from '../repo/teams.ts';
import { assetReferences, findUnused, stillUnused } from '../media/unused.ts';

export const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => done(null, paths.tmp),
    filename: (_req, file, done) => done(null, `yukleme-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).slice(0, 8)}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 300 },
});

/** Alt metin: tek satıra yakın, en fazla 1000 karakter (X'in sınırı; diğer platformlar daha kısa ister). */
export function cleanAltText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
}

export function query(req: Request, name: string): string {
  const value = req.query[name];
  return typeof value === 'string' ? value : '';
}

/** Tarayıcılar dosya adını latin1 olarak gönderir; Türkçe karakterleri geri çevir. */
function originalName(file: Express.Multer.File): string {
  try {
    const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return decoded.includes('�') ? file.originalname : decoded;
  } catch {
    return file.originalname;
  }
}

const SOURCES: AssetSource[] = ['upload', 'generated', 'crop', 'design'];

export const libraryRouter = Router();
export const mediaRouter = Router();

// ───────────────────────── Dosya sunumu ─────────────────────────

const IMMUTABLE = 'private, max-age=31536000, immutable';

mediaRouter.get('/:id', (req, res) => {
  const row = getAssetRow(req.params.id);
  if (!row) throw new NotFound('Dosya bulunamadı.');
  res.sendFile(String(row.path), {
    root: paths.media,
    dotfiles: 'allow',
    headers: { 'Content-Type': String(row.mime), 'Cache-Control': IMMUTABLE },
  });
});

mediaRouter.get('/:id/thumb', async (req, res) => {
  const row = getAssetRow(req.params.id);
  if (!row) throw new NotFound('Dosya bulunamadı.');
  let thumb = thumbFilePath(row);
  // Küçük görseller yeniden üretilebilir: yedekten dönüldüğünde eksikse yerinde oluştur.
  if ((!thumb || !fs.existsSync(thumb)) && row.kind === 'image') {
    const name = `${row.id}.webp`;
    thumb = path.join(paths.thumbs, name);
    try {
      const data = await sharp(assetFilePath(row), { animated: false })
        .rotate()
        .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      await fsp.writeFile(thumb, data);
      run(`UPDATE assets SET thumb = ? WHERE id = ?`, name, row.id);
    } catch {
      thumb = null;
    }
  }
  if (!thumb || !fs.existsSync(thumb)) {
    if (row.kind === 'image') {
      return res.sendFile(String(row.path), { root: paths.media, dotfiles: 'allow', headers: { 'Content-Type': String(row.mime) } });
    }
    throw new NotFound('Önizleme yok.');
  }
  res.sendFile(path.basename(thumb), {
    root: paths.thumbs,
    dotfiles: 'allow',
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': IMMUTABLE },
  });
});

mediaRouter.get('/:id/download', (req, res) => {
  const row = getAssetRow(req.params.id);
  if (!row) throw new NotFound('Dosya bulunamadı.');
  res.download(assetFilePath(row), String(row.filename), { dotfiles: 'allow' });
});

// ───────────────────────── Kütüphane ─────────────────────────

libraryRouter.get('/', (req, res) => {
  if (query(req, 'trashed') === '1') assertAny(req, 'trash.manage', 'library.delete');
  const where: string[] = [query(req, 'trashed') === '1' ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const params: unknown[] = [];
  const kind = query(req, 'kind');
  if (kind === 'image' || kind === 'video') {
    where.push('kind = ?');
    params.push(kind);
  }
  const source = query(req, 'source');
  if (source === 'uploaded') where.push(`source IN ('upload', 'crop')`);
  else if (SOURCES.includes(source as AssetSource)) {
    where.push('source = ?');
    params.push(source);
  }
  if (query(req, 'favorite') === '1') where.push('favorite = 1');
  const member = query(req, 'user');
  if (member) {
    where.push('user_id = ?');
    params.push(member);
  }
  const collection = query(req, 'collection');
  if (collection) {
    where.push('id IN (SELECT asset_id FROM collection_assets WHERE collection_id = ?)');
    params.push(collection);
  }
  const entity = query(req, 'entity');
  if (entity) {
    where.push(`(id IN (SELECT asset_id FROM entity_assets WHERE entity_id = ?)
      OR job_id IN (SELECT j.id FROM jobs j WHERE EXISTS (SELECT 1 FROM json_each(j.input, '$.entityIds') WHERE value = ?)))`);
    params.push(entity, entity);
  }
  const search = query(req, 'q').trim();
  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`;
    where.push('(title LIKE ? OR prompt LIKE ? OR filename LIKE ? OR model LIKE ?)');
    params.push(like, like, like, like);
  }
  const before = query(req, 'before');
  if (before) {
    where.push('created_at < ?');
    params.push(before);
  }
  const limit = Math.min(200, Math.max(1, Number(query(req, 'limit')) || 60));
  const rows = all<Row>(
    `SELECT * FROM assets WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
    ...params, limit + 1,
  );
  const page = rows.slice(0, limit);
  res.json({
    items: hydrateAssets(page),
    nextCursor: rows.length > limit ? String(page[page.length - 1].created_at) : null,
  });
});

libraryRouter.post('/', needAny('library.edit', 'studio.generate', 'content.edit'), upload.array('files', 300), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw new UploadError('Yüklenecek dosya seçilmedi.');
  const body = req.body as Record<string, string | undefined>;
  const source: AssetSource = SOURCES.includes(body.source as AssetSource) ? (body.source as AssetSource) : 'upload';
  const assets: Asset[] = [];
  const errors: { filename: string; error: string }[] = [];
  for (const file of files) {
    const filename = originalName(file);
    try {
      assets.push(
        await ingest({
          filePath: file.path,
          filename,
          source,
          title: body.title || null,
          parentId: body.parentId || null,
          prompt: body.prompt || null,
          // Dosya yüklemesi akış olaylarıyla ilerler; üye bağlamdan değil istekten alınır.
          userId: actorOf(req).id,
        }),
      );
    } catch (error) {
      errors.push({ filename, error: error instanceof Error ? error.message : 'Dosya işlenemedi.' });
      await fsp.rm(file.path, { force: true });
    }
  }
  if (body.entityId && assets.length && can(actorOf(req), 'memory.edit')) {
    linkAssets(body.entityId, assets.map((a) => a.id), (body.role as EntityAssetRole) || 'reference');
  }
  emit({ type: 'asset.changed' });
  for (const a of assets) void triggerIntegrationEvent('asset.created', { assetId: a.id, asset: a });
  res.status(assets.length ? 201 : 400).json({ assets: assets.map((a) => getAsset(a.id)!), errors });
});

/**
 * Bağlantıdan ekle: Drive (herkese açık dosya), Dropbox (dosya ya da klasör) ya da doğrudan
 * görsel/video adresi. Dosyalar indirilip yüklenmiş gibi kütüphaneye girer.
 */
libraryRouter.post('/from-links', needAny('library.edit', 'studio.generate', 'content.edit'), async (req, res) => {
  const raw = (req.body as { links?: unknown })?.links;
  const links = (Array.isArray(raw) ? raw : String(raw ?? '').split(/\s+/))
    .map((item) => String(item).trim())
    .filter((item) => /^https?:\/\//i.test(item));
  if (!links.length) throw new Invalid('En az bir bağlantı yapıştırın (https:// ile başlayan).');
  if (links.length > MAX_LINKS) throw new Invalid(`Tek seferde en fazla ${MAX_LINKS} bağlantı eklenebilir.`);
  const result = await importLinks(links, actorOf(req).id);
  if (result.assets.length) emit({ type: 'asset.changed' });
  for (const a of result.assets) void triggerIntegrationEvent('asset.created', { assetId: a.id, asset: a });
  res.status(result.assets.length ? 201 : 400).json({ assets: result.assets.map((a) => getAsset(a.id)!), failed: result.failed });
});

// ───────────────────────── Benzer ve yinelenen görseller ─────────────────────────

const SIMILAR_MAX = 14;
const DUPLICATE_MAX = 5;
const DUPLICATE_SCAN = 8000;

function hashed(limit = DUPLICATE_SCAN): { id: string; kind: string; hash: ParsedHash }[] {
  return all<{ id: string; kind: string; phash: string }>(
    `SELECT id, kind, phash FROM assets WHERE deleted_at IS NULL AND phash IS NOT NULL AND phash <> '' ORDER BY created_at DESC LIMIT ?`, limit,
  )
    .map((row) => ({ id: row.id, kind: row.kind, hash: parseHash(row.phash) }))
    .filter((row) => informative(row.hash));
}

/** Gönderide, tasarımda ya da hafızada kullanılan dosyalar: yinelenen olsalar bile silinmek üzere önerilmez. */
/** Kopyalar arasında silinmek üzere önerilmeyecekler: temizlik taramasıyla aynı ölçü (sohbette görünenler dahil). */
function assetsInUse(ids: string[]): Set<string> {
  const { used, chat } = assetReferences();
  return new Set(ids.filter((id) => used.has(id) || chat.has(id)));
}

/** Hiçbir yerde kullanılmayan eski dosyalar. Yalnızca dosya silebilenler görür; silme yine çöp kutusuna gider. */
libraryRouter.get('/unused', need('library.delete'), (req, res) => {
  const days = Math.min(3650, Math.max(0, Math.round(Number(query(req, 'gun') || 30))));
  res.json(findUnused(Number.isFinite(days) ? days : 30, query(req, 'sohbet') === '1'));
});

/** Temizlik penceresinden çöpe taşıma: her dosya o anda yeniden denetlenir, kullanılmaya başlananlar atlanır. */
libraryRouter.post('/unused/trash', need('library.delete'), (req, res) => {
  const body = (req.body ?? {}) as { ids?: unknown; sohbet?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string').slice(0, 1000) : [];
  const removed = tx(() => {
    const removable = stillUnused(ids, body.sohbet === true);
    if (removable.length) {
      const marks = removable.map(() => '?').join(',');
      run(`UPDATE assets SET deleted_at = ? WHERE id IN (${marks}) AND deleted_at IS NULL`, now(), ...removable);
    }
    return removable;
  });
  if (removed.length) {
    logActivity(actorOf(req), 'asset.delete', `Kullanılmayan ${removed.length} dosyayı çöp kutusuna taşıdı.`);
    emit({ type: 'asset.changed' });
  }
  res.json({ ids: removed, skipped: ids.length - removed.length });
});

/** Kütüphanedeki neredeyse aynı dosyalar: yeniden boyutlanmış, yeniden kaydedilmiş ya da iki kez yüklenmiş kopyalar. */
libraryRouter.get('/duplicates', (_req, res) => {
  // En eskiden yeniye: her dosya, türü aynı ve ilk (en eski) üyesine yeterince yakın olan
  // ilk gruba girer. Zincirleme benzerlik (A~B, B~C ama A≁C) aynı gruba düşmez; bir görselden
  // üretilmiş video da görselin grubuna karışmaz.
  const items = hashed().reverse();
  const groups: { kind: string; leader: ParsedHash; ids: string[] }[] = [];
  for (const item of items) {
    const group = groups.find((candidate) => candidate.kind === item.kind && distance(candidate.leader, item.hash) <= DUPLICATE_MAX);
    if (group) group.ids.push(item.id);
    else groups.push({ kind: item.kind, leader: item.hash, ids: [item.id] });
  }
  const multi = groups.filter((group) => group.ids.length > 1).map((group) => group.ids);
  const assets = new Map(getAssets(multi.flat()).map((asset) => [asset.id, asset]));
  const report: DuplicateReport = {
    inUse: [...assetsInUse(multi.flat())],
    groups: multi
      .map((ids) => ids.map((id) => assets.get(id)!).filter(Boolean).sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
      .sort((a, b) => b.length - a.length || b[0].createdAt.localeCompare(a[0].createdAt))
      .slice(0, 200),
    scanned: items.length,
    pending: Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM assets WHERE deleted_at IS NULL AND phash IS NULL`)?.n ?? 0),
  };
  res.json(report);
});

/** Bu görsele en çok benzeyenler, en yakından uzağa. */
libraryRouter.get('/:id/similar', (req, res) => {
  const row = get<{ phash: string | null }>(`SELECT phash FROM assets WHERE id = ? AND deleted_at IS NULL`, req.params.id);
  if (!row) throw new NotFound('Görsel bulunamadı.');
  if (!row.phash) return res.json([]);
  const target = parseHash(row.phash);
  if (!informative(target)) return res.json([]);
  const limit = Math.min(30, Math.max(1, Number(query(req, 'limit')) || 12));
  const near = hashed(20000)
    .filter((item) => item.id !== req.params.id)
    .map((item) => ({ id: item.id, distance: distance(target, item.hash) }))
    .filter((item) => item.distance <= SIMILAR_MAX)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
  const assets = new Map(getAssets(near.map((item) => item.id)).map((asset) => [asset.id, asset]));
  const result: SimilarAsset[] = near.flatMap((item) => (assets.has(item.id) ? [{ ...assets.get(item.id)!, distance: item.distance }] : []));
  res.json(result);
});

libraryRouter.get('/:id', (req, res) => {
  const asset = getAsset(req.params.id);
  if (!asset) throw new NotFound('Görsel bulunamadı.');
  res.json(asset);
});

libraryRouter.patch('/:id', need('library.edit'), (req, res) => {
  const row = getAssetRow(req.params.id);
  if (!row) throw new NotFound('Görsel bulunamadı.');
  const body = req.body as { title?: string | null; favorite?: boolean; tags?: string[]; altText?: unknown };
  run(
    `UPDATE assets SET title = ?, favorite = ?, tags = ?, alt_text = ? WHERE id = ?`,
    body.title !== undefined ? body.title?.trim() || null : row.title,
    body.favorite !== undefined ? body.favorite : row.favorite,
    body.tags !== undefined ? JSON.stringify(body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 30)) : row.tags,
    body.altText !== undefined ? cleanAltText(body.altText) : row.alt_text,
    req.params.id,
  );
  emit({ type: 'asset.changed' });
  res.json(getAsset(req.params.id));
});

libraryRouter.delete('/:id', need('library.delete'), (req, res) => {
  const asset = getAsset(req.params.id);
  run(`UPDATE assets SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`, now(), req.params.id);
  emit({ type: 'asset.changed' });
  if (asset && !asset.deletedAt) logActivity(actorOf(req), 'asset.delete', `Kütüphaneden “${asset.title || asset.filename}” dosyasını sildi.`);
  if (asset) void triggerIntegrationEvent('asset.deleted', { assetId: req.params.id, asset });
  res.json({ ok: true });
});

libraryRouter.post('/bulk', (req, res) => {
  const body = req.body as { ids?: string[]; action?: string; entityId?: string; role?: EntityAssetRole };
  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string').slice(0, 1000) : [];
  if (!ids.length) return res.json({ ok: true, count: 0 });
  const marks = ids.map(() => '?').join(',');
  switch (body.action) {
    case 'delete': {
      assertCan(req, 'library.delete');
      const { changes } = run(`UPDATE assets SET deleted_at = ? WHERE id IN (${marks}) AND deleted_at IS NULL`, now(), ...ids);
      if (changes) logActivity(actorOf(req), 'asset.delete', `Kütüphaneden ${changes} dosya sildi.`);
      break;
    }
    case 'restore':
      // Silen kişi "Geri al" diyebilmeli; çöp kutusunu yöneten de geri getirebilir.
      assertAny(req, 'library.delete', 'trash.manage');
      run(`UPDATE assets SET deleted_at = NULL WHERE id IN (${marks})`, ...ids);
      break;
    case 'favorite':
    case 'unfavorite':
      assertCan(req, 'library.edit');
      run(`UPDATE assets SET favorite = ? WHERE id IN (${marks})`, body.action === 'favorite', ...ids);
      break;
    case 'link':
      assertCan(req, 'memory.edit');
      if (!body.entityId) throw new UploadError('Bir varlık seçin.');
      linkAssets(body.entityId, ids, body.role ?? 'reference');
      break;
    case 'unlink':
      assertCan(req, 'memory.edit');
      if (!body.entityId) throw new UploadError('Bir varlık seçin.');
      for (const id of ids) unlinkAsset(body.entityId, id);
      break;
    default:
      throw new UploadError('Bilinmeyen işlem.');
  }
  emit({ type: 'asset.changed' });
  res.json({ ok: true, count: ids.length });
});

const TOOL_OPS = ['inpaint', 'remove-bg', 'upscale'] as const;

/** Görsel araçları: bölge düzenleme, arka plan silme, büyütme. Sonuç yeni bir görseldir; özgün dosya değişmez. */
libraryRouter.post('/:id/tools', need('studio.generate'), async (req, res) => {
  const body = req.body as { op?: string; prompt?: string; mask?: string; modelRef?: string | null };
  const op = TOOL_OPS.find((item) => item === body.op);
  if (!op) throw new UploadError('Bu araç tanınmıyor.');
  const encoded = typeof body.mask === 'string' ? body.mask.replace(/^data:image\/png;base64,/, '') : '';
  res.status(201).json(
    await createToolJob({
      op,
      sourceAssetId: req.params.id,
      prompt: body.prompt,
      mask: encoded ? Buffer.from(encoded, 'base64') : undefined,
      modelRef: body.modelRef,
    }),
  );
});

const RESIZE_MODES: ResizeMode[] = ['crop', 'blur', 'fill'];
const RESIZE_LIMIT = 16;

/**
 * Boyut paketi: tek görselden istenen her ölçüde bir kopya. Yapay zekâ kullanılmaz,
 * ücret yoktur; her kopya özgünün "türevi" olarak kütüphaneye eklenir.
 */
libraryRouter.post('/:id/resize', needAny('library.edit', 'studio.generate', 'content.edit'), async (req, res) => {
  const body = (req.body ?? {}) as { sizes?: { width?: unknown; height?: unknown; label?: unknown }[]; mode?: unknown; background?: unknown };
  const row = getAssetRow(req.params.id);
  if (!row || row.deleted_at) throw new NotFound('Görsel bulunamadı.');
  if (row.kind !== 'image') throw new Invalid('Boyut paketi yalnızca görsellerde yapılır.');
  const mode = RESIZE_MODES.find((item) => item === body.mode) ?? 'crop';
  const background = typeof body.background === 'string' && /^(#[0-9a-f]{6}|transparent)$/i.test(body.background) ? body.background : '#ffffff';
  const seen = new Set<string>();
  const sizes = (Array.isArray(body.sizes) ? body.sizes : [])
    .map((size) => ({ width: clampEdge(size?.width), height: clampEdge(size?.height), label: String(size?.label ?? '').trim().slice(0, 60) }))
    .filter((size) => size.width && size.height && !seen.has(`${size.width}x${size.height}`) && seen.add(`${size.width}x${size.height}`));
  if (!sizes.length) throw new Invalid('En az bir ölçü seçin.');
  if (sizes.length > RESIZE_LIMIT) throw new Invalid(`Tek seferde en fazla ${RESIZE_LIMIT} ölçü üretilebilir.`);

  const original = await readAsset(String(row.id));
  const baseTitle = String(row.title || row.filename || 'Görsel').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 80);
  const assets: Asset[] = [];
  for (const size of sizes) {
    const media = await resizeTo({ data: original.data, mime: original.mime }, size.width, size.height, mode, background);
    const label = size.label || `${size.width}×${size.height}`;
    assets.push(
      await ingest({
        data: media.data,
        filename: `${baseTitle.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-${size.width}x${size.height}.${media.mime.includes('png') ? 'png' : 'jpg'}`,
        source: 'crop',
        title: `${baseTitle} · ${label}`,
        prompt: (row.prompt as string | null) ?? null,
        params: { resize: { width: size.width, height: size.height, mode, label } },
        parentId: String(row.id),
        userId: actorOf(req).id,
      }),
    );
  }
  emit({ type: 'asset.changed' });
  for (const asset of assets) void triggerIntegrationEvent('asset.created', { assetId: asset.id, asset });
  res.status(201).json({ assets: assets.map((asset) => getAsset(asset.id)!) });
});

// Aynı görsel için algılama yinelenmesin: pencere her açıldığında ve her tıklamada sorulur.
const detections = new Map<string, { local?: DetectedPerson[] | null; model?: DetectedPerson[] }>();

/**
 * Görseldeki kişileri bulur. Önce bu bilgisayardaki ücretsiz algılayıcı denenir;
 * o bir şey bulamazsa ve `allowModel` verilmişse bağlı yapay zekâ modeline sorulur.
 */
libraryRouter.post('/:id/detect', needAny('memory.edit', 'studio.generate'), async (req, res) => {
  const row = getAssetRow(req.params.id);
  if (!row || row.deleted_at) throw new NotFound('Görsel bulunamadı.');
  if (row.kind !== 'image') throw new Invalid('Kişi seçimi yalnızca görsellerde yapılır.');
  const allowModel = (req.body as { allowModel?: boolean } | undefined)?.allowModel !== false;
  if (detections.size > 300) detections.clear();
  const entry = detections.get(req.params.id) ?? {};
  detections.set(req.params.id, entry);

  if (entry.local === undefined) {
    entry.local = await detectPeopleLocal(assetFilePath(row), Number(row.width) || null, Number(row.height) || null);
  }
  let result: PeopleDetection;
  if (entry.local?.length) {
    result = { people: entry.local, method: 'local' };
  } else if (allowModel) {
    try {
      entry.model ??= await detectPeople(req.params.id);
      result = { people: entry.model, method: 'model' };
    } catch (error) {
      // Yerel algılayıcı çalıştıysa "kimse yok" geçerli bir yanıttır; model eksikliği hataya dönüşmez.
      if (entry.local === null) throw error;
      result = { people: [], method: 'local' };
    }
  } else {
    result = { people: [], method: entry.local === null ? 'none' : 'local' };
  }
  res.json(result);
});
