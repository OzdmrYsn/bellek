import { can } from '../../shared/permissions.ts';
import { importInstagram, type InstagramImportInput } from '../web/instagram.ts';
import { Router } from 'express';
import type { EntityAssetRole, VoiceLearning } from '../../shared/types.ts';
import { VOICE_SAMPLE_LIMIT, parsePastPosts, voiceStats } from '../../shared/voice.ts';
import { extractBrand, generateProfile, importBrandSite, learnFromFavorites, learnVoice } from '../ai/tasks.ts';
import { listPosts } from '../repo/content.ts';
import {
  Invalid, NotFound, createEntity, createMemory, deleteEntity, deleteMemory, getEntityDetail, linkAssets, listEntities,
  listMemories, reorderAssets, unlinkAsset, updateEntity, updateLink, updateMemory, type EntityInput,
} from '../repo/entities.ts';
import multer from 'multer';
import path from 'node:path';
import { paths } from '../config.ts';
import { query } from './library.ts';
import { importEntityKit, writeEntityKit } from '../entityKit.ts';
import { slugify } from '../conversationExport.ts';
import { triggerIntegrationEvent } from '../integrations.ts';
import { actorOf, need, needAny } from '../middleware/auth.ts';
import { getEntity, getMemory } from '../repo/entities.ts';
import { logActivity } from '../repo/teams.ts';

export const entityRouter = Router();
export const memoryRouter = Router();

entityRouter.get('/', (req, res) => {
  res.json(listEntities(query(req, 'type') || undefined));
});

entityRouter.post('/', need('memory.edit'), (req, res) => {
  const body = req.body as EntityInput & { assetIds?: string[]; role?: EntityAssetRole };
  const entity = createEntity(body);
  void triggerIntegrationEvent('entity.created', { entityId: entity.id, entity });
  res.status(201).json(entity);
});

// Hafıza kaydını başka bir Bellek'e taşımak için tek dosya. Kaydı görebilen herkes
// dışa aktarabilir (görseller zaten indirilebilir). İçe aktarma kayıt açar ve kütüphaneye
// dosya ekler; ikisinin yetkisi de gerekir (yükleme ile aynı: dosya yükleyebilen biri).
const kitUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => done(null, paths.tmp),
    filename: (_req, file, done) => done(null, `kayit-yukleme-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).slice(0, 8)}`),
  }),
  // Dışa aktarılan kayıtta dosyalar toplamda 8 GB'ye kadar olabilir.
  limits: { fileSize: 8 * 1024 ** 3, files: 1 },
});

entityRouter.post('/import', need('memory.edit'), needAny('library.edit', 'studio.generate', 'content.edit'), kitUpload.single('file'), async (req, res) => {
  if (!req.file) throw new Invalid('Bir hafıza kaydı (.zip) seçin.');
  const result = await importEntityKit(req.file.path);
  logActivity(actorOf(req), 'memory.import', `“${result.entity.name}” kaydını içe aktardı (${result.files} dosya, ${result.memories} not).`);
  void triggerIntegrationEvent('entity.created', { entityId: result.entity.id, entity: result.entity });
  res.status(201).json(result);
});

entityRouter.get('/:id/export', async (req, res) => {
  const detail = getEntityDetail(req.params.id);
  if (!detail || detail.deletedAt) throw new NotFound('Varlık bulunamadı.');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${slugify(detail.name) || 'kayit'}.bellek.zip"`);
  await writeEntityKit(detail, res);
});

entityRouter.get('/:id', (req, res) => {
  const detail = getEntityDetail(req.params.id);
  if (!detail) throw new NotFound('Varlık bulunamadı.');
  res.json(detail);
});

entityRouter.patch('/:id', need('memory.edit'), (req, res) => {
  updateEntity(req.params.id, req.body as EntityInput);
  const detail = getEntityDetail(req.params.id);
  if (detail) void triggerIntegrationEvent('entity.updated', { entityId: req.params.id, entity: detail });
  res.json(detail);
});

entityRouter.delete('/:id', need('memory.delete'), (req, res) => {
  const entity = getEntity(req.params.id);
  deleteEntity(req.params.id);
  if (entity && !entity.deletedAt) logActivity(actorOf(req), 'memory.delete', `Hafızadan “${entity.name}” kaydını sildi.`);
  res.json({ ok: true });
});

entityRouter.post('/:id/assets', need('memory.edit'), (req, res) => {
  const body = req.body as { assetIds?: string[]; role?: EntityAssetRole };
  linkAssets(req.params.id, body.assetIds ?? [], body.role ?? 'reference');
  res.json(getEntityDetail(req.params.id));
});

entityRouter.patch('/:id/assets/:assetId', need('memory.edit'), (req, res) => {
  updateLink(req.params.id, req.params.assetId, req.body as { role?: EntityAssetRole; note?: string | null });
  res.json(getEntityDetail(req.params.id));
});

entityRouter.delete('/:id/assets/:assetId', need('memory.edit'), (req, res) => {
  unlinkAsset(req.params.id, req.params.assetId);
  res.json(getEntityDetail(req.params.id));
});

entityRouter.post('/:id/reorder', need('memory.edit'), (req, res) => {
  reorderAssets(req.params.id, (req.body as { assetIds?: string[] }).assetIds ?? []);
  res.json(getEntityDetail(req.params.id));
});

entityRouter.post('/:id/profile', need('memory.edit', 'studio.generate'), async (req, res) => {
  await generateProfile(req.params.id);
  res.json(getEntityDetail(req.params.id));
});

entityRouter.post('/:id/brand-extract', need('memory.edit', 'studio.generate'), async (req, res) => {
  await extractBrand(req.params.id, String((req.body as { text?: string }).text ?? ''));
  res.json(getEntityDetail(req.params.id));
});

const voiceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } }).single('file');

/**
 * Markanın geçmiş gönderilerinden sesini öğrenir: Instagram dışa aktarımı (JSON), LinkedIn ya da
 * başka bir tablo (CSV), yapıştırılmış metin ve istenirse Bellek'te yayınlanmış gönderiler.
 * Hiçbir şey kaydedilmez; kullanıcı önerilerden seçtiklerini uygular.
 */
entityRouter.post('/:id/voice', need('memory.edit', 'studio.generate'), voiceUpload, async (req, res) => {
  const entity = getEntity(String(req.params.id));
  if (!entity || entity.deletedAt) throw new NotFound('Varlık bulunamadı.');
  if (entity.type !== 'brand') throw new Invalid('Ses tonu yalnızca markalar için öğrenilir.');
  const body = (req.body ?? {}) as { text?: string; bellek?: string };
  const posts = [
    ...(req.file ? parsePastPosts(req.file.buffer.toString('utf8'), req.file.originalname) : []),
    ...(body.text ? parsePastPosts(String(body.text)) : []),
    ...(body.bellek === '1'
      ? listPosts({ brandId: entity.id, status: 'published' }).map((post) => [post.caption, post.hashtags.join(' ')].filter(Boolean).join('\n\n'))
      : []),
  ];
  const unique = [...new Map(posts.map((post) => [post.toLocaleLowerCase('tr-TR'), post])).values()].filter((post) => post.trim().length >= 12);
  if (unique.length < 3) {
    throw new Invalid(
      req.file && !posts.length
        ? 'Dosyada gönderi metni bulunamadı. Instagram için “Bilgilerini indir”den JSON biçiminde aldığınız posts_1.json dosyasını, LinkedIn için Shares.csv dosyasını seçin.'
        : 'Marka sesini çıkarmak için en az üç gönderi gerekiyor.',
    );
  }
  const sample = unique.slice(0, VOICE_SAMPLE_LIMIT);
  const stats = voiceStats(unique);
  const learned = await learnVoice(entity.id, sample);
  const result: VoiceLearning = { ...stats, sampleCount: sample.length, ...learned };
  res.json(result);
});

/**
 * Markanın Instagram hesabını içe aktarır: profil, gönderiler (görselleriyle, istenirse
 * "yayınlandı" kayıtları olarak) ve yapay zekâyla marka kimliği ile ses tonu önerileri.
 */
entityRouter.post('/:id/instagram', need('memory.edit'), needAny('library.edit', 'studio.generate', 'content.edit'), async (req, res) => {
  const body = (req.body ?? {}) as InstagramImportInput;
  const actor = actorOf(req);
  // Gönderi kayıtları ve yapay zekâ ayrı yetkiler ister; yetkisi olmayan üye için o kısım atlanır.
  const result = await importInstagram(
    String(req.params.id),
    { ...body, posts: !!body.posts && can(actor, 'content.edit'), learn: !!body.learn && can(actor, 'studio.generate') },
    actor.id,
  );
  res.json(result);
});

/** Markanın web sitesinden logo, renk, yazı tipi ve tanıtım metnini çeker. */
entityRouter.post('/:id/brand-site', need('memory.edit', 'studio.generate'), async (req, res) => {
  const result = await importBrandSite(req.params.id, String((req.body as { url?: string }).url ?? ''));
  res.json({ entity: getEntityDetail(req.params.id), summary: result.summary });
});

memoryRouter.post('/learn', need('memory.edit', 'studio.generate'), async (_req, res) => {
  res.json(await learnFromFavorites());
});

memoryRouter.get('/', (req, res) => {
  res.json(listMemories({ entityId: query(req, 'entity') || undefined }));
});

memoryRouter.post('/', need('memory.edit'), (req, res) => {
  const body = req.body as { content?: string; category?: string; entityId?: string | null; pinned?: boolean };
  res.status(201).json(createMemory({ content: body.content ?? '', category: body.category, entityId: body.entityId, pinned: body.pinned }));
});

memoryRouter.patch('/:id', need('memory.edit'), (req, res) => {
  res.json(updateMemory(req.params.id, req.body));
});

memoryRouter.delete('/:id', need('memory.delete'), (req, res) => {
  const memory = getMemory(req.params.id);
  deleteMemory(req.params.id);
  if (memory && !memory.deletedAt) logActivity(actorOf(req), 'memory.delete', `Hafızadan bir notu sildi: “${memory.content.slice(0, 80)}”`);
  res.json({ ok: true });
});
