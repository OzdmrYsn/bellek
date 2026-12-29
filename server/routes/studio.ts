import { Router } from 'express';
import { paths } from '../config.ts';
import { run, tx } from '../db.ts';
import { currentTab } from '../context.ts';
import { emit } from '../events.ts';
import { POST_STATUSES } from '../../shared/platforms.ts';
import type { Job, MessageOptions, MontageSpec, Post } from '../../shared/types.ts';
import { regenerateTurn, startTurn, stopTurn } from '../ai/orchestrator.ts';
import {
  brandCheck, createCampaignPack, duplicatePost, enhancePrompt, type DuplicateInput, generatePostImage, planPosts, postInsights, rewriteCaption, suggestHashtags,
  translatePost, translateToCopy, type TranslationDraft,
  writeSlides, type CampaignInput, type PlanInput,
  suggestAltText,
} from '../ai/tasks.ts';
import { cancelJob, createGenerationJob, createMontageJob, retryJob, type GenerationSpec } from '../jobs.ts';
import { speechOptions } from '../media/speech.ts';
import {
  createConversation, deleteConversation, getConversationDetail, getJob, listConversations, listJobs,
  updateConversation,
} from '../repo/chat.ts';
import {
  assertAssignable, assignPost, campaignItemView, campaignReviewLink, campaignReviewToken, campaignReviewView, closeCampaignReview, closeReview, openCampaignReview, createDesign, createPost, decideReview, deleteDesign, deletePost, getCampaign, getDesign, getPost, getPosts, listCampaigns, listDesigns, listPosts, openReview, renameCampaign, reviewAsset, reviewPostId, reviewView, updateDesign, updatePost, type DesignInput, type PostInput, decideApproval, requestApproval, withdrawApproval,
} from '../repo/content.ts';
import { Invalid, NotFound, getEntity } from '../repo/entities.ts';
import { todayView } from '../repo/today.ts';
import { syncMetrics } from '../web/metrics.ts';
import { exportPostsCsv, importPostsCsv } from '../postsCsv.ts';
import { getAssetRow } from '../storage.ts';
import { cleanAltText, query } from './library.ts';
import { triggerIntegrationEvent } from '../integrations.ts';
import { notify, notifyApproval, notifyApprovalRequest, notifyAssigned, notifyComment, notifyReview } from '../notifications.ts';
import { addComment, editComment, getComment, listComments, removeComment } from '../repo/comments.ts';
import { getRevision, listRevisions, type PostText } from '../repo/revisions.ts';
import { assertConversation, conversationAccess, conversationOfMessage, conversationOwnerFilter } from '../access.ts';
import { can } from '../../shared/permissions.ts';
import { actorOf, assertCan, need } from '../middleware/auth.ts';
import { getConversation } from '../repo/chat.ts';
import { getMember, logActivity, type Actor } from '../repo/teams.ts';
import { conversationMarkdown, slugify, writeConversationZip } from '../conversationExport.ts';
import { Forbidden } from '../auth.ts';

export const conversationRouter = Router();
export const messageRouter = Router();
export const jobRouter = Router();
export const postRouter = Router();
export const designRouter = Router();
export const generateRouter = Router();
export const campaignRouter = Router();
/** Oturum gerektirmeyen, yalnızca tek bir gönderiyi gösteren onay uçları. */
export const reviewRouter = Router();

// ───────────────────────── Sohbet ─────────────────────────

// Sohbetler kişiseldir: herkes kendininkini görür ve yönetir. "Herkesin sohbetlerini
// görebilir" yetkisi okuma verir; başkasının sohbetine yalnızca takım sahibi yazar.

conversationRouter.get('/', (req, res) => {
  res.json(listConversations(conversationOwnerFilter(actorOf(req))));
});

conversationRouter.post('/', need('studio.generate'), (req, res) => {
  const body = (req.body ?? {}) as { title?: string; brandId?: string | null };
  res.status(201).json(createConversation({ title: body.title, brandId: body.brandId, userId: actorOf(req).id }));
});

conversationRouter.get('/:id', (req, res) => {
  assertConversation(actorOf(req), req.params.id, 'read');
  const detail = getConversationDetail(req.params.id);
  if (!detail || detail.deletedAt) throw new NotFound('Sohbet bulunamadı.');
  res.json(detail);
});

/** Sohbetin dökümü: `export.md` tek dosya (görseller Bellek'e bağlantı), `export.zip` görselleriyle birlikte. */
conversationRouter.get('/:id/export.:format', async (req, res) => {
  const format = req.params.format;
  if (format !== 'md' && format !== 'zip') throw new NotFound('Böyle bir biçim yok.');
  assertConversation(actorOf(req), req.params.id, 'read');
  const detail = getConversationDetail(req.params.id);
  if (!detail || detail.deletedAt) throw new NotFound('Sohbet bulunamadı.');
  const author = detail.userId ? getMember(detail.userId) : undefined;
  const authorName = author?.name || 'Takım';
  const name = `${slugify(detail.title || 'sohbet')}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'md') {
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    const base = req.headers.host ? `${proto}://${req.headers.host}` : '';
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.md"`);
    res.send(conversationMarkdown(detail, authorName, (asset) => `${base}${asset.url}`));
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.zip"`);
  await writeConversationZip(detail, authorName, res);
});

conversationRouter.patch('/:id', (req, res) => {
  assertConversation(actorOf(req), req.params.id, 'write');
  const body = req.body as { title?: string; pinned?: boolean; brandId?: string | null };
  res.json(updateConversation(req.params.id, { title: body.title, pinned: body.pinned, brandId: body.brandId }));
});

conversationRouter.delete('/:id', (req, res) => {
  const actor = actorOf(req);
  assertConversation(actor, req.params.id, 'write');
  const conversation = getConversation(req.params.id);
  deleteConversation(req.params.id);
  if (conversation && !conversation.deletedAt && conversation.userId !== actor.id) {
    logActivity(actor, 'conversation.delete', `Başka bir üyenin “${conversation.title || 'Adsız sohbet'}” sohbetini sildi.`);
  }
  res.json({ ok: true });
});

conversationRouter.post('/:id/messages', need('studio.generate'), (req, res) => {
  const actor = actorOf(req);
  assertConversation(actor, req.params.id, 'write');
  const body = req.body as { content?: string; mode?: string; attachments?: string[]; options?: MessageOptions };
  res.status(201).json(
    startTurn(req.params.id, {
      content: body.content ?? '',
      mode: body.mode,
      attachments: body.attachments,
      options: body.options,
      canRemember: can(actor, 'memory.edit'),
      canPost: can(actor, 'content.edit'),
    }),
  );
});

function assertMessage(req: Parameters<typeof actorOf>[0], messageId: string): void {
  const conversationId = conversationOfMessage(messageId);
  if (!conversationId) throw new NotFound('Yanıt bulunamadı.');
  assertConversation(actorOf(req), conversationId, 'write');
}

messageRouter.post('/:id/stop', need('studio.generate'), (req, res) => {
  assertMessage(req, req.params.id);
  stopTurn(req.params.id);
  res.json({ ok: true });
});

messageRouter.post('/:id/regenerate', need('studio.generate'), (req, res) => {
  assertMessage(req, req.params.id);
  const actor = actorOf(req);
  res.json(regenerateTurn(req.params.id, { canRemember: can(actor, 'memory.edit'), canPost: can(actor, 'content.edit') }));
});

// ───────────────────────── İşler ─────────────────────────

jobRouter.get('/', (req, res) => {
  const actor = actorOf(req);
  const jobs = listJobs({ active: query(req, 'active') === '1', postId: query(req, 'post') || undefined });
  const seen = new Map<string, boolean>();
  res.json(
    jobs.filter((job) => {
      if (!job.conversationId) return true;
      if (!seen.has(job.conversationId)) seen.set(job.conversationId, conversationAccess(actor, job.conversationId) !== 'none');
      return seen.get(job.conversationId);
    }),
  );
});

jobRouter.get('/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw new NotFound('İş bulunamadı.');
  if (job.conversationId && conversationAccess(actorOf(req), job.conversationId) === 'none') throw new NotFound('İş bulunamadı.');
  res.json(job);
});

/**
 * Bir işi kim durdurup yeniden başlatabilir: başlatan üye ve takım sahibi her zaman.
 * Sohbetteki işlerde o sohbete yazabilen; gönderi görsellerinde içerik hazırlayabilen
 * (gönderiler takımın ortak malıdır). Kütüphane araçları ve montaj başlatanındır.
 */
function assertJobControl(actor: Actor, jobId: string): Job {
  const job = getJob(jobId);
  if (!job) throw new NotFound('İş bulunamadı.');
  if (actor.role === 'owner' || job.userId === actor.id) return job;
  if (job.conversationId) {
    const access = conversationAccess(actor, job.conversationId);
    if (access === 'none') throw new NotFound('İş bulunamadı.');
    if (access === 'write') return job;
  } else if (job.postId && can(actor, 'content.edit')) {
    return job;
  }
  throw new Forbidden('Bu üretimi başka bir üye başlattı; yalnızca o üye ya da takım sahibi durdurup yeniden başlatabilir.');
}

jobRouter.post('/:id/cancel', need('studio.generate'), (req, res) => {
  assertJobControl(actorOf(req), req.params.id);
  res.json(cancelJob(req.params.id));
});

jobRouter.post('/:id/retry', need('studio.generate'), (req, res) => {
  assertJobControl(actorOf(req), req.params.id);
  res.json(retryJob(req.params.id));
});

/** Sohbet dışından doğrudan üretim (tasarım editörü, hızlı eylemler). */
generateRouter.post('/', need('studio.generate'), (req, res) => {
  const body = req.body as Partial<GenerationSpec> & { assetIds?: string[] };
  const { job } = createGenerationJob({
    type: body.type === 'video' ? 'video' : 'image',
    prompt: String(body.prompt ?? ''),
    userPrompt: body.userPrompt,
    aspect: body.aspect,
    width: body.width,
    height: body.height,
    count: body.count,
    entityIds: body.entityIds ?? [],
    assets: (body.assetIds ?? []).map((assetId) => ({ assetId, label: 'Reference image' })),
    modelRef: body.modelRef,
    duration: body.duration,
    startAssetId: body.startAssetId,
    postId: body.postId,
  });
  res.status(201).json(job);
});

/** Klipleri birleştirir; istenirse seslendirme, altyazı ve logo kapanışı ekler. */
generateRouter.post('/montage', need('studio.generate'), (req, res) => {
  const body = req.body as Partial<MontageSpec>;
  res.status(201).json(
    createMontageJob({
      assetIds: Array.isArray(body.assetIds) ? body.assetIds.map(String) : [],
      width: Number(body.width) || 1080,
      height: Number(body.height) || 1920,
      voiceover: body.voiceover,
      subtitles: !!body.subtitles,
      outroBrandId: body.outroBrandId || undefined,
      title: body.title,
      style: body.style,
      hook: typeof body.hook === 'string' ? body.hook : undefined,
      musicId: typeof body.musicId === 'string' && body.musicId ? body.musicId : null,
    }),
  );
});

generateRouter.get('/voices', (_req, res) => {
  res.json(speechOptions());
});

generateRouter.post('/enhance', need('studio.generate'), async (req, res) => {
  const body = req.body as { prompt?: string; entityIds?: string[] };
  res.json({ prompt: await enhancePrompt(String(body.prompt ?? ''), body.entityIds ?? []) });
});

// ───────────────────────── Gönderiler ─────────────────────────

postRouter.get('/', (req, res) => {
  // "assignee=me" oturumdaki üyenin kendisidir.
  const assignee = query(req, 'assignee');
  res.json(
    listPosts({
      from: query(req, 'from') || undefined,
      to: query(req, 'to') || undefined,
      brandId: query(req, 'brand') || undefined,
      status: query(req, 'status') || undefined,
      campaignId: query(req, 'campaign') || undefined,
      assigneeId: assignee === 'me' ? actorOf(req).id : assignee || undefined,
    }),
  );
});

/** Gönderilerin tablo dökümü (Excel ve E-Tablolar açar). */
/** Bugün ekranı: günün paylaşımları ve bekleyen işler. */
postRouter.get('/today', (_req, res) => {
  res.json(todayView());
});

postRouter.get('/export.csv', (req, res) => {
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
  const csv = exportPostsCsv(
    { brandId: query(req, 'brand') || undefined, from: query(req, 'from') || undefined, to: query(req, 'to') || undefined },
    req.headers.host ? `${proto}://${req.headers.host}` : '',
    query(req, 'ayirici') === 'noktali' ? ';' : ',',
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bellek-gonderiler-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

/** Tablodan toplu gönderi. `commit` olmadan yalnızca denetler ve önizleme döndürür; bir satırda hata varsa hiçbiri eklenmez. */
postRouter.post('/import', need('content.edit'), (req, res) => {
  const body = (req.body ?? {}) as { csv?: unknown; commit?: unknown };
  if (typeof body.csv !== 'string' || !body.csv.trim()) throw new Invalid('İçe aktarılacak tabloyu seçin.');
  if (body.csv.length > 2_000_000) throw new Invalid('Tablo çok büyük (en fazla 2 MB).');
  const result = importPostsCsv(body.csv, body.commit === true);
  if (result.created) {
    logActivity(actorOf(req), 'content.import', `Tablodan ${result.created} gönderi içe aktardı.`);
    for (const post of getPosts(result.createdIds)) void triggerIntegrationEvent('post.created', { postId: post.id, post });
  }
  res.json(result);
});

const BULK_ACTIONS = ['status', 'brand', 'shift', 'delete', 'assign', 'approve'] as const;
const BULK_LIMIT = 1000;

/**
 * Seçili gönderilere tek seferde: durum, marka, tarihi gün kaydırma ya da çöp kutusu.
 * Hepsi tek işlemde yapılır; biri bile bulunamazsa hiçbiri değişmez.
 */
postRouter.post('/bulk', (req, res) => {
  const body = (req.body ?? {}) as { ids?: unknown; action?: unknown; status?: unknown; brandId?: unknown; days?: unknown; assigneeId?: unknown };
  const action = BULK_ACTIONS.find((item) => item === body.action);
  if (!action) throw new Invalid('Bilinmeyen toplu işlem.');
  assertCan(req, action === 'delete' ? 'content.delete' : action === 'approve' ? 'content.approve' : 'content.edit');
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string'))] : [];
  if (!ids.length) throw new Invalid('Önce gönderi seçin.');
  // Sessizce kesmek yerine reddet: “800 gönderi silinsin mi?” deyip 500'ünü silmek yanıltıcı olur.
  if (ids.length > BULK_LIMIT) throw new Invalid(`Tek seferde en fazla ${BULK_LIMIT} gönderi seçilebilir.`);
  const posts = getPosts(ids).filter((post) => !post.deletedAt);
  if (posts.length !== ids.length) throw new NotFound('Seçilen gönderilerden bazıları bulunamadı; sayfayı yenileyip yeniden deneyin.');

  let status: string | undefined;
  let brandId: string | null | undefined;
  const assignee = typeof body.assigneeId === 'string' && body.assigneeId ? body.assigneeId : null;
  let days = 0;
  if (action === 'assign') {
    assertAssignable(assignee);
  } else if (action === 'status') {
    if (!POST_STATUSES.some((item) => item.id === body.status)) throw new Invalid('Geçersiz durum.');
    status = String(body.status);
  } else if (action === 'brand') {
    brandId = typeof body.brandId === 'string' && body.brandId ? body.brandId : null;
    if (brandId && !getEntity(brandId)) throw new NotFound('Marka bulunamadı.');
  } else if (action === 'shift') {
    days = Math.round(Number(body.days));
    if (!Number.isFinite(days) || !days || Math.abs(days) > 365) throw new Invalid('Kaç gün kaydırılacağını yazın (en fazla 365).');
  }

  const changed = tx(() =>
    posts.map((post) => {
      if (action === 'delete') {
        deletePost(post.id);
        return post;
      }
      if (action === 'status') return updatePost(post.id, { status });
      if (action === 'brand') return updatePost(post.id, { brandId });
      if (action === 'assign') return assignPost(post.id, assignee);
      if (action === 'approve') return post.approval?.status === 'approved' ? post : decideApproval(post.id, 'approved');
      if (!post.scheduledAt) return post;
      // Takvim günüyle kaydır: yaz saati geçişinde de saat aynı kalır (sunucu kullanıcının bilgisayarında, yerel saatle çalışır).
      const moved = new Date(post.scheduledAt);
      moved.setDate(moved.getDate() + days);
      return updatePost(post.id, { scheduledAt: moved.toISOString() });
    }),
  );
  const actor = actorOf(req);
  if (action === 'approve') {
    const decided = posts.filter((post) => post.approval?.status !== 'approved');
    if (decided.length) logActivity(actor, 'content.approve', `${decided.length} gönderiyi toplu olarak onayladı.`);
    for (const post of decided) notifyApproval(post.id, 'approved', actor, '');
  }
  if (action === 'delete') {
    logActivity(actor, 'content.delete', `${posts.length} gönderiyi toplu olarak sildi.`);
    for (const post of posts) void triggerIntegrationEvent('post.deleted', { postId: post.id, post });
  } else {
    for (const post of changed) void triggerIntegrationEvent('post.updated', { postId: post.id, post });
  }
  if (action === 'assign' && assignee && assignee !== actor.id) {
    const fresh = posts.filter((post) => post.assigneeId !== assignee);
    if (fresh.length === 1) notifyAssigned(fresh[0].id, assignee, actor.name || actor.email);
    else if (fresh.length > 1) {
      notify([assignee], { kind: 'assigned', title: `${actor.name || actor.email} size ${fresh.length} gönderi atadı`, body: fresh.slice(0, 3).map((post) => post.title || 'Adsız gönderi').join(', '), link: '/icerik?sorumlu=ben' });
    }
  }
  res.json({ ok: true, count: posts.length, skipped: action === 'shift' ? posts.filter((post) => !post.scheduledAt).length : 0 });
});

postRouter.post('/', need('content.edit'), (req, res) => {
  const post = createPost(req.body as PostInput);
  void triggerIntegrationEvent('post.created', { postId: post.id, post });
  res.status(201).json(post);
});

/** Yayınlanmış Instagram gönderilerinin beğeni ve yorumlarını şimdi günceller. */
postRouter.post('/sync-metrics', need('content.edit'), async (req, res) => {
  const brandId = (req.body as { brandId?: string | null }).brandId;
  res.json(await syncMetrics({ brandId: brandId ? String(brandId) : null, force: true }));
});

postRouter.post('/plan', need('content.edit', 'studio.generate'), async (req, res) => {
  res.status(201).json(await planPosts(req.body as PlanInput));
});

postRouter.post('/insights', need('studio.generate'), async (req, res) => {
  res.json(await postInsights((req.body as { brandId?: string | null }).brandId));
});

postRouter.get('/:id', (req, res) => {
  const post = getPost(req.params.id);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  res.json(post);
});

// ───────── Görsellerin alt metni ─────────

postRouter.patch('/:id/alt-text', need('content.edit'), (req, res) => {
  const body = (req.body ?? {}) as { assetId?: unknown; altText?: unknown; onlyIfEmpty?: unknown };
  const post = getPost(req.params.id);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  const assetId = typeof body.assetId === 'string' ? body.assetId : '';
  // Çöpteki dosya gönderide görünmez; ona yazılmaz.
  if (!post.assets.some((asset) => asset.id === assetId)) throw new NotFound('Bu görsel gönderide yok.');
  // Toplu öneri, arada elle ya da başka biri tarafından yazılmış alt metni ezmez.
  const condition = body.onlyIfEmpty === true ? ` AND alt_text = ''` : '';
  run(`UPDATE assets SET alt_text = ? WHERE id = ?${condition}`, cleanAltText(body.altText), assetId);
  emit({ type: 'asset.changed' });
  const next = getPost(post.id)!;
  emit({ type: 'post.updated', post: next, by: actorOf(req).id, tab: currentTab() });
  res.json(next);
});

postRouter.post('/:id/alt-text/suggest', need('content.edit', 'studio.generate'), async (req, res) => {
  const assetId = String((req.body as { assetId?: unknown } | undefined)?.assetId ?? '');
  res.json({ altText: await suggestAltText(req.params.id, assetId) });
});

// ───────── Metin sürümleri ─────────

function postText(post: Post): PostText {
  return { title: post.title, caption: post.caption, hashtags: JSON.stringify(post.hashtags), imagePrompt: post.imagePrompt, notes: post.notes };
}

postRouter.get('/:id/revisions', (req, res) => {
  const post = getPost(req.params.id);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  res.json(listRevisions(post.id, postText(post)));
});

postRouter.post('/:id/revisions/:revisionId/restore', need('content.edit'), (req, res) => {
  const post = getPost(req.params.id);
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  const revision = getRevision(post.id, req.params.revisionId);
  if (!revision) throw new NotFound('Bu sürüm artık yok; en eski sürümler 20 sürümden sonra silinir.');
  const next = updatePost(post.id, {
    title: revision.title, caption: revision.caption, hashtags: JSON.parse(revision.hashtags) as string[],
    imagePrompt: revision.imagePrompt, notes: revision.notes,
  }, 'restore');
  void triggerIntegrationEvent('post.updated', { postId: next.id, post: next });
  res.json(next);
});

postRouter.patch('/:id', need('content.edit'), (req, res) => {
  const body = req.body as PostInput & { assigneeId?: string | null; textSource?: unknown };
  // Geçersiz sorumlu, diğer alanlar kaydedilmeden önce reddedilir.
  if (body.assigneeId !== undefined) assertAssignable(typeof body.assigneeId === 'string' && body.assigneeId ? body.assigneeId : null);
  const before = getPost(req.params.id);
  // Yapay zekânın yazdığı metin sürüm geçmişinde ayrı bir sürüm olur; önceki hâl kaybolmaz.
  let post = updatePost(req.params.id, body, body.textSource === 'ai' ? 'ai' : 'edit');
  if (body.assigneeId !== undefined) post = changeAssignee(actorOf(req), post.id, body.assigneeId, before?.assigneeId ?? null);
  void triggerIntegrationEvent('post.updated', { postId: post.id, post });
  res.json(post);
});

function changeAssignee(actor: Actor, postId: string, value: unknown, previous: string | null) {
  const assigneeId = typeof value === 'string' && value ? value : null;
  const post = assignPost(postId, assigneeId);
  if (assigneeId && assigneeId !== previous && assigneeId !== actor.id) notifyAssigned(postId, assigneeId, actor.name || actor.email);
  return post;
}

postRouter.delete('/:id', need('content.delete'), (req, res) => {
  const post = getPost(req.params.id);
  deletePost(req.params.id);
  if (post && !post.deletedAt) logActivity(actorOf(req), 'content.delete', `“${post.title || post.caption.slice(0, 50) || 'Adsız gönderi'}” gönderisini sildi.`);
  if (post) void triggerIntegrationEvent('post.deleted', { postId: post.id, post });
  res.json({ ok: true });
});

postRouter.post('/:id/caption', need('content.edit', 'studio.generate'), async (req, res) => {
  const body = req.body as { instruction?: string; draft?: string };
  res.json({ caption: await rewriteCaption(req.params.id, body.instruction ?? '', body.draft) });
});

/**
 * Gönderiyi başka dile çevirir. `copy`: çeviri aynı medyayla yeni bir taslak olur; yoksa
 * çeviri yalnızca döner, düzenleyici uygular (sürüm geçmişine yapay zekâ olarak düşer).
 */
postRouter.post('/:id/translate', need('content.edit', 'studio.generate'), async (req, res) => {
  const body = (req.body ?? {}) as { language?: unknown; copy?: unknown; draft?: TranslationDraft };
  const draft: TranslationDraft = {};
  if (typeof body.draft?.title === 'string') draft.title = body.draft.title.slice(0, 160);
  if (typeof body.draft?.caption === 'string') draft.caption = body.draft.caption.slice(0, 20000);
  if (typeof body.draft?.hashtags === 'string' || Array.isArray(body.draft?.hashtags)) draft.hashtags = body.draft.hashtags;
  if (body.copy === true) {
    res.status(201).json({ post: await translateToCopy(req.params.id, String(body.language ?? ''), draft) });
    return;
  }
  res.json({ translation: await translatePost(req.params.id, String(body.language ?? ''), draft) });
});

postRouter.post('/:id/hashtags', need('content.edit', 'studio.generate'), async (req, res) => {
  res.json({ hashtags: await suggestHashtags(req.params.id, (req.body as { draft?: string }).draft) });
});

postRouter.post('/:id/image', need('content.edit', 'studio.generate'), (req, res) => {
  const body = req.body as { prompt?: string; modelRef?: string | null; count?: number };
  res.status(201).json(generatePostImage(req.params.id, body));
});

/** Taslak kopya; başka platform seçilirse biçim değişir, `adapt` ile metin o platforma uyarlanır. */
postRouter.post('/:id/duplicate', need('content.edit'), async (req, res) => {
  const body = (req.body ?? {}) as DuplicateInput;
  if (body.adapt) assertCan(req, 'studio.generate');
  const post = await duplicatePost(req.params.id, { platform: body.platform, format: body.format, adapt: !!body.adapt });
  void triggerIntegrationEvent('post.created', { postId: post.id, post });
  res.status(201).json(post);
});

// ───────────────────────── Takım yorumları ─────────────────────────

// Yorum herkesin hakkıdır: içerik hazırlayamayan bir onaylayıcı da görüş yazabilir.
postRouter.get('/:id/comments', (req, res) => {
  res.json(listComments(req.params.id));
});

postRouter.post('/:id/comments', (req, res) => {
  const actor = actorOf(req);
  const body = (req.body ?? {}) as { body?: unknown; mentions?: unknown };
  const { comment, notify } = addComment(req.params.id, body);
  notifyComment(req.params.id, actor.name || actor.email, comment.body, notify);
  res.status(201).json(comment);
});

function assertCommentAuthor(req: Parameters<typeof actorOf>[0], commentId: string, allowModerator: boolean): void {
  const actor = actorOf(req);
  const comment = getComment(commentId);
  if (!comment) throw new NotFound('Yorum bulunamadı.');
  if (comment.userId === actor.id || actor.role === 'owner') return;
  if (allowModerator && can(actor, 'content.delete')) return;
  throw new Forbidden('Yalnızca kendi yorumunuzu değiştirebilirsiniz.');
}

postRouter.patch('/comments/:commentId', (req, res) => {
  assertCommentAuthor(req, req.params.commentId, false);
  res.json(editComment(req.params.commentId, (req.body as { body?: unknown })?.body));
});

postRouter.delete('/comments/:commentId', (req, res) => {
  assertCommentAuthor(req, req.params.commentId, true);
  removeComment(req.params.commentId);
  res.json({ ok: true });
});

/** Metni markanın sesine ve kurallarına göre denetler; düzenlenmekte olan taslak da gönderilebilir. */
postRouter.post('/:id/brand-check', need('studio.generate'), async (req, res) => {
  const body = (req.body ?? {}) as { caption?: string; hashtags?: string[] | string };
  res.json(await brandCheck(req.params.id, { caption: typeof body.caption === 'string' ? body.caption : undefined, hashtags: body.hashtags }));
});

postRouter.post('/:id/slides', need('content.edit', 'studio.generate'), async (req, res) => {
  const body = req.body as { count?: number; topic?: string };
  res.json(await writeSlides(req.params.id, Number(body.count) || 5, String(body.topic ?? '')));
});

// ───────────────────────── Ekip onayı ─────────────────────────

/** Gönderiyi ekip onayına gönderir; onaylayabilen herkese haber gider. */
postRouter.post('/:id/approval', need('content.edit'), (req, res) => {
  const note = String((req.body as { note?: unknown })?.note ?? '');
  const post = requestApproval(req.params.id, note);
  notifyApprovalRequest(post.id, actorOf(req), note);
  res.json(post);
});

/** Onaylayanın kararı: onay ya da düzeltme (düzeltmede not zorunlu). İsteyene haber gider. */
postRouter.post('/:id/approval/decision', need('content.approve'), (req, res) => {
  const body = (req.body ?? {}) as { decision?: unknown; note?: unknown };
  if (body.decision !== 'approved' && body.decision !== 'changes') throw new Invalid('Karar “onay” ya da “düzeltme” olmalı.');
  const note = String(body.note ?? '');
  const post = decideApproval(req.params.id, body.decision, note);
  const actor = actorOf(req);
  logActivity(actor, 'content.approve', `“${post.title || 'Adsız gönderi'}” için ${body.decision === 'approved' ? 'ekip onayı verdi' : 'düzeltme istedi'}.`);
  notifyApproval(post.id, body.decision, actor, note);
  res.json(post);
});

postRouter.delete('/:id/approval', need('content.edit'), (req, res) => {
  res.json(withdrawApproval(req.params.id));
});

postRouter.post('/:id/review', need('content.edit'), (req, res) => {
  res.status(201).json(openReview(req.params.id));
});

postRouter.delete('/:id/review', need('content.edit'), (req, res) => {
  res.json(closeReview(req.params.id));
});

// ───────────────────────── Kampanyalar ─────────────────────────

campaignRouter.get('/', (_req, res) => {
  res.json(listCampaigns());
});

campaignRouter.post('/', need('content.edit', 'studio.generate'), async (req, res) => {
  const body = req.body as Partial<CampaignInput>;
  res.status(201).json(
    await createCampaignPack({
      brandId: body.brandId,
      brief: String(body.brief ?? ''),
      platforms: Array.isArray(body.platforms) ? body.platforms.map(String) : [],
      generateImages: body.generateImages,
      template: body.template ? String(body.template) : undefined,
      date: body.date,
    }),
  );
});

campaignRouter.get('/:id', (req, res) => {
  const campaign = getCampaign(req.params.id);
  if (!campaign) throw new NotFound('Kampanya bulunamadı.');
  res.json({ campaign, posts: listPosts({ campaignId: campaign.id }) });
});

/** Kampanyanın onay bağlantısı: müşteri tek bağlantıdan bütün gönderileri görür ve tek tek karar verir. */
campaignRouter.get('/:id/review', (req, res) => {
  res.json(campaignReviewLink(req.params.id));
});

campaignRouter.post('/:id/review', need('content.edit'), (req, res) => {
  const link = openCampaignReview(req.params.id);
  logActivity(actorOf(req), 'campaign.review', `“${getCampaign(req.params.id)?.title ?? 'Kampanya'}” için onay bağlantısı açtı.`);
  res.status(201).json(link);
});

campaignRouter.delete('/:id/review', need('content.edit'), (req, res) => {
  closeCampaignReview(req.params.id);
  res.json(null);
});

campaignRouter.patch('/:id', need('content.edit'), (req, res) => {
  const campaign = renameCampaign(req.params.id, String((req.body as { title?: string }).title ?? ''));
  if (!campaign) throw new NotFound('Kampanya bulunamadı.');
  res.json(campaign);
});

// ───────────────────────── Onay (dışarıya açık) ─────────────────────────

reviewRouter.get('/kampanya/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(campaignReviewView(req.params.token));
});

reviewRouter.post('/kampanya/:token/:postId', (req, res) => {
  decideAndAnnounce(campaignReviewToken(req.params.token, req.params.postId), req.body as ReviewInput);
  res.json(campaignItemView(req.params.token, req.params.postId));
});

reviewRouter.get('/kampanya/:token/media/:postId/:assetId', (req, res) => {
  sendReviewAsset(res, reviewAsset(campaignReviewToken(req.params.token, req.params.postId), req.params.assetId));
});

reviewRouter.get('/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(reviewView(req.params.token));
});

type ReviewInput = { status?: string; reviewer?: string; comment?: string };

/** Kararı yazar; gerçekten değiştiyse ekibe bildirim ve webhook gider. */
function decideAndAnnounce(token: string, input: ReviewInput) {
  const before = reviewView(token).review;
  const result = decideReview(token, input);
  // Aynı karar yeniden gönderilirse (sayfa yenileme, çift tık) ekip yeniden rahatsız edilmez.
  const changed = before.status !== result.review.status || before.comment !== result.review.comment;
  if (result.post && changed) {
    notifyReview(reviewPostId(token), result.review);
    void triggerIntegrationEvent(
      result.review.status === 'approved' ? 'post.approved' : 'post.changes-requested',
      { review: result.review, post: result.post, brandName: result.brandName },
    );
  }
  return result;
}

function sendReviewAsset(res: import('express').Response, assetId: string): void {
  const row = getAssetRow(assetId);
  if (!row) throw new NotFound('Dosya bulunamadı.');
  res.sendFile(String(row.path), {
    root: paths.media,
    dotfiles: 'allow',
    headers: { 'Content-Type': String(row.mime), 'Cache-Control': 'private, max-age=600' },
  });
}

reviewRouter.post('/:token', (req, res) => {
  res.json(decideAndAnnounce(req.params.token, req.body as ReviewInput));
});

reviewRouter.get('/:token/media/:assetId', (req, res) => {
  sendReviewAsset(res, reviewAsset(req.params.token, req.params.assetId));
});

// ───────────────────────── Tasarımlar ─────────────────────────

designRouter.get('/', (_req, res) => {
  res.json(listDesigns());
});

designRouter.post('/', need('content.edit'), (req, res) => {
  res.status(201).json(createDesign(req.body as DesignInput));
});

designRouter.get('/:id', (req, res) => {
  const design = getDesign(req.params.id);
  if (!design || design.deletedAt) throw new NotFound('Tasarım bulunamadı.');
  res.json(design);
});

designRouter.patch('/:id', need('content.edit'), (req, res) => {
  res.json(updateDesign(req.params.id, req.body as DesignInput));
});

designRouter.delete('/:id', need('content.delete'), (req, res) => {
  const design = getDesign(req.params.id);
  deleteDesign(req.params.id);
  if (design && !design.deletedAt) logActivity(actorOf(req), 'content.delete', `“${design.name || 'Adsız tasarım'}” tasarımını sildi.`);
  res.json({ ok: true });
});
