import { foldText } from '../../shared/handles.ts';
import { cleanHashtags } from '../../shared/hashtags.ts';
import { can } from '../../shared/permissions.ts';
import { getFormat, getPlatform } from '../../shared/platforms.ts';
import crypto from 'node:crypto';
import type {
  ApprovalStatus, Campaign, CampaignReviewLink, CampaignReviewView, ChatMode, Design, DesignDoc, PlatformId, Post, PostApproval, PostData, PostReview,
  PostStatus, ReviewStatus, ReviewView, RevisionSource, SearchResult, TrashItem,
} from '../../shared/types.ts';
import { currentTab, currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, tx, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { getSettings } from '../settings.ts';
import { getAssets } from '../storage.ts';
import { Invalid, NotFound } from './entities.ts';
import { deleteRevisions, recordRevision, type PostText } from './revisions.ts';

const STATUSES: PostStatus[] = ['idea', 'draft', 'scheduled', 'published'];

// ───────────────────────── Gönderiler ─────────────────────────

function toReview(row: Row): PostReview {
  const campaign = !!row.campaign_token;
  return {
    // Kampanya kaydının anahtarı ekipte de gösterilmez; tek bağlantı istenirse ayrıca açılır.
    token: campaign ? '' : String(row.token),
    campaign,
    status: row.status as ReviewStatus,
    reviewer: String(row.reviewer ?? ''),
    comment: String(row.comment ?? ''),
    createdAt: String(row.created_at),
    decidedAt: (row.decided_at as string | null) ?? null,
  };
}

function reviewsFor(postIds: string[]): Map<string, PostReview> {
  const map = new Map<string, PostReview>();
  if (!postIds.length) return map;
  const rows = all<Row>(
    `SELECT * FROM reviews WHERE post_id IN (${postIds.map(() => '?').join(',')}) ORDER BY created_at`,
    ...postIds,
  );
  // Gönderi başına en son bağlantı geçerlidir.
  for (const row of rows) map.set(String(row.post_id), toReview(row));
  return map;
}

function commentCounts(postIds: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  if (!postIds.length) return counts;
  for (const row of all<{ post_id: string; n: number }>(
    `SELECT post_id, COUNT(*) AS n FROM post_comments WHERE deleted_at IS NULL AND post_id IN (${postIds.map(() => '?').join(',')}) GROUP BY post_id`,
    ...postIds,
  )) counts.set(row.post_id, Number(row.n));
  return counts;
}

function hydratePosts(rows: Row[]): Post[] {
  const ids = rows.map((r) => String(r.id));
  const reviews = reviewsFor(ids);
  const comments = commentCounts(ids);
  return rows.map((row) => toPost(row, reviews.get(String(row.id)) ?? null, comments.get(String(row.id)) ?? 0));
}

function toPost(row: Row, review: PostReview | null, commentCount = 0): Post {
  const assetIds = parseJson<string[]>(row.asset_ids, []);
  return {
    id: String(row.id),
    commentCount,
    assigneeId: (row.assignee_id as string | null) ?? null,
    brandId: (row.brand_id as string | null) ?? null,
    campaignId: (row.campaign_id as string | null) ?? null,
    data: parseJson<PostData>(row.data, {}),
    review,
    approval: parseJson<PostApproval | null>(row.approval, null),
    title: String(row.title ?? ''),
    platform: row.platform as PlatformId,
    format: String(row.format),
    caption: String(row.caption ?? ''),
    hashtags: parseJson<string[]>(row.hashtags, []),
    assetIds,
    assets: getAssets(assetIds).filter((a) => !a.deletedAt),
    imagePrompt: String(row.image_prompt ?? ''),
    status: row.status as PostStatus,
    scheduledAt: (row.scheduled_at as string | null) ?? null,
    notes: String(row.notes ?? ''),
    designId: (row.design_id as string | null) ?? null,
    conversationId: (row.conversation_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: (row.deleted_at as string | null) ?? null,
  };
}

export function listPosts(filter: { from?: string; to?: string; brandId?: string; status?: string; campaignId?: string; assigneeId?: string } = {}): Post[] {
  const where = ['deleted_at IS NULL'];
  const params: unknown[] = [];
  if (filter.assigneeId) {
    where.push('assignee_id = ?');
    params.push(filter.assigneeId);
  }
  if (filter.campaignId) {
    where.push('campaign_id = ?');
    params.push(filter.campaignId);
  }
  if (filter.brandId) {
    where.push('brand_id = ?');
    params.push(filter.brandId);
  }
  if (filter.status) {
    where.push('status = ?');
    params.push(filter.status);
  }
  if (filter.from) {
    where.push('scheduled_at >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('scheduled_at < ?');
    params.push(filter.to);
  }
  return hydratePosts(
    all<Row>(
      `SELECT * FROM posts WHERE ${where.join(' AND ')} ORDER BY COALESCE(scheduled_at, updated_at) DESC LIMIT 1000`,
      ...params,
    ),
  );
}

export function getPost(id: string): Post | undefined {
  const row = get<Row>(`SELECT * FROM posts WHERE id = ?`, id);
  return row ? hydratePosts([row])[0] : undefined;
}

export function getPosts(ids: string[]): Post[] {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  return hydratePosts(all<Row>(`SELECT * FROM posts WHERE id IN (${unique.map(() => '?').join(',')})`, ...unique));
}

export { cleanHashtags } from '../../shared/hashtags.ts';

export interface PostInput {
  brandId?: string | null;
  title?: string;
  platform?: string;
  format?: string;
  caption?: string;
  hashtags?: unknown;
  assetIds?: string[];
  imagePrompt?: string;
  status?: string;
  scheduledAt?: string | null;
  notes?: string;
  designId?: string | null;
  conversationId?: string | null;
  campaignId?: string | null;
  /** Verilen alanlar var olanlarla birleştirilir. */
  data?: PostData;
}

function cleanData(data: PostData | undefined, base: PostData = {}): PostData {
  if (!data) return base;
  const next: PostData = { ...base };
  if (data.headline !== undefined) next.headline = String(data.headline).slice(0, 200);
  if (data.subline !== undefined) next.subline = String(data.subline).slice(0, 300);
  if (data.slides !== undefined) {
    next.slides = (Array.isArray(data.slides) ? data.slides : [])
      .slice(0, 12)
      .map((slide) => ({ headline: String(slide?.headline ?? '').slice(0, 200), body: String(slide?.body ?? '').slice(0, 600) }));
  }
  if (data.metrics !== undefined) {
    const metrics: PostData['metrics'] = {};
    for (const key of ['reach', 'likes', 'comments', 'saves', 'shares', 'clicks'] as const) {
      const value = Number(data.metrics?.[key]);
      if (Number.isFinite(value) && value >= 0 && data.metrics?.[key] !== undefined && String(data.metrics[key]) !== '') metrics[key] = Math.round(value);
    }
    next.metrics = metrics;
  }
  if (data.source !== undefined) {
    const source = data.source;
    if (source && source.kind === 'instagram' && source.id) {
      next.source = { kind: 'instagram', id: String(source.id).slice(0, 80), url: String(source.url ?? '').slice(0, 300) };
    } else delete next.source;
  }
  if (data.request && !next.request) {
    const { name, title, body, date, at } = data.request;
    next.request = {
      name: String(name ?? '').slice(0, 80), title: String(title ?? '').slice(0, 160), body: String(body ?? '').slice(0, 3000),
      date: date ? String(date).slice(0, 10) : null, at: String(at ?? now()).slice(0, 40),
    };
  }
  return next;
}

/** İçe aktarılmış bir gönderiyi kaynağındaki kimliğiyle bulur. */
export function findPostBySource(kind: 'instagram', sourceId: string): Post | undefined {
  const row = get<{ id: string }>(
    `SELECT id FROM posts WHERE deleted_at IS NULL AND json_extract(data, '$.source.kind') = ? AND json_extract(data, '$.source.id') = ? LIMIT 1`,
    kind, sourceId,
  );
  return row ? getPost(row.id) : undefined;
}

function normalizeDate(value: string | null | undefined): string | null {
  if (!value) return null;
  // Yalnızca tarih verilmişse öğlen 10:00 varsayılır; takvimde gün kaymasın.
  const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T10:00:00` : value;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function createPost(input: PostInput): Post {
  const platform = getPlatform(input.platform ?? 'instagram');
  const format = getFormat(platform.id, input.format ?? '');
  const scheduledAt = normalizeDate(input.scheduledAt);
  const status = STATUSES.includes(input.status as PostStatus)
    ? (input.status as PostStatus)
    : scheduledAt ? 'scheduled' : 'draft';
  const id = newId('po');
  const stamp = now();
  run(
    `INSERT INTO posts (id, brand_id, title, platform, format, caption, hashtags, asset_ids, image_prompt, status,
       scheduled_at, notes, design_id, conversation_id, campaign_id, data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.brandId ?? null, (input.title ?? '').trim().slice(0, 160), platform.id, format.id,
    input.caption ?? '', JSON.stringify(cleanHashtags(input.hashtags)), JSON.stringify(input.assetIds ?? []),
    input.imagePrompt ?? '', status, scheduledAt, input.notes ?? '', input.designId ?? null,
    input.conversationId ?? null, input.campaignId ?? null, JSON.stringify(cleanData(input.data)), stamp, stamp,
  );
  const post = getPost(id)!;
  emit({ type: 'post.updated', post });
  return post;
}

/** `source`, metin değiştiyse sürüm geçmişine nasıl yazılacağını söyler. */
export function updatePost(id: string, patch: PostInput, source: RevisionSource = 'edit'): Post {
  const row = get<Row>(`SELECT * FROM posts WHERE id = ?`, id);
  if (!row) throw new NotFound('Gönderi bulunamadı.');
  const before: PostText = {
    title: String(row.title), caption: String(row.caption), hashtags: String(row.hashtags),
    imagePrompt: String(row.image_prompt ?? ''), notes: String(row.notes ?? ''),
  };
  const after: PostText = {
    title: patch.title !== undefined ? patch.title.trim().slice(0, 160) : before.title,
    caption: patch.caption !== undefined ? patch.caption : before.caption,
    hashtags: patch.hashtags !== undefined ? JSON.stringify(cleanHashtags(patch.hashtags)) : before.hashtags,
    imagePrompt: patch.imagePrompt !== undefined ? patch.imagePrompt : before.imagePrompt,
    notes: patch.notes !== undefined ? patch.notes : before.notes,
  };
  const platformId = patch.platform !== undefined ? getPlatform(patch.platform).id : String(row.platform);
  const formatId =
    patch.format !== undefined || patch.platform !== undefined
      ? getFormat(platformId, patch.format ?? String(row.format)).id
      : String(row.format);
  const scheduledAt = patch.scheduledAt !== undefined ? normalizeDate(patch.scheduledAt) : (row.scheduled_at as string | null);
  let status = STATUSES.includes(patch.status as PostStatus) ? (patch.status as PostStatus) : (row.status as PostStatus);
  // Tarih verilince taslak "planlandı"ya, tarih kaldırılınca "taslak"a döner.
  if (patch.status === undefined && patch.scheduledAt !== undefined) {
    if (scheduledAt && (status === 'draft' || status === 'idea')) status = 'scheduled';
    if (!scheduledAt && status === 'scheduled') status = 'draft';
  }
  run(
    `UPDATE posts SET brand_id = ?, title = ?, platform = ?, format = ?, caption = ?, hashtags = ?, asset_ids = ?,
            image_prompt = ?, status = ?, scheduled_at = ?, notes = ?, design_id = ?, data = ?, updated_at = ? WHERE id = ?`,
    patch.brandId !== undefined ? patch.brandId : row.brand_id,
    after.title,
    platformId, formatId,
    after.caption,
    after.hashtags,
    patch.assetIds !== undefined ? JSON.stringify([...new Set(patch.assetIds)]) : row.asset_ids,
    after.imagePrompt,
    status, scheduledAt,
    after.notes,
    patch.designId !== undefined ? patch.designId : row.design_id,
    patch.data !== undefined ? JSON.stringify(cleanData(patch.data, parseJson<PostData>(row.data, {}))) : row.data,
    now(), id,
  );
  recordRevision(id, before, after, source, String(row.updated_at));
  reopenApprovalIfChanged(row, before, after, patch);
  const post = getPost(id)!;
  emit({ type: 'post.updated', post, by: currentUserId(), tab: currentTab() });
  return post;
}

// ───────────────────────── Ekip onayı ─────────────────────────

function mayApprove(userId: string | null): boolean {
  if (!userId) return false;
  const user = get<Row>(`SELECT role, permissions FROM users WHERE id = ?`, userId);
  return !!user && can({ role: String(user.role), permissions: parseJson<string[]>(user.permissions, []) }, 'content.approve');
}

/**
 * Onaylanmış gönderinin müşterinin göreceği metni ya da medyası, onaylama yetkisi olmayan biri
 * tarafından değiştirilirse onay yeniden beklemeye düşer. Notlar, görsel istemi, tarih ve durum
 * onayı bozmaz.
 */
function reopenApprovalIfChanged(row: Row, before: PostText, after: PostText, patch: PostInput): void {
  const approval = parseJson<PostApproval | null>(row.approval, null);
  if (approval?.status !== 'approved') return;
  const data = patch.data;
  const changed =
    before.title !== after.title || before.caption !== after.caption || before.hashtags !== after.hashtags ||
    (patch.assetIds !== undefined && JSON.stringify([...new Set(patch.assetIds)]) !== String(row.asset_ids)) ||
    (data !== undefined && (data.headline !== undefined || data.subline !== undefined || data.slides !== undefined) &&
      JSON.stringify(cleanData(data, parseJson<PostData>(row.data, {}))) !== JSON.stringify(parseJson<PostData>(row.data, {})));
  if (!changed || mayApprove(currentUserId())) return;
  const next: PostApproval = { ...approval, status: 'pending', decidedBy: null, decidedAt: null, reopened: true, note: 'Onaylandıktan sonra metin ya da medya değişti.' };
  run(`UPDATE posts SET approval = ? WHERE id = ?`, JSON.stringify(next), row.id);
}

function writeApproval(postId: string, approval: PostApproval | null): Post {
  if (!run(`UPDATE posts SET approval = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`, approval ? JSON.stringify(approval) : null, now(), postId).changes) {
    throw new NotFound('Gönderi bulunamadı.');
  }
  const post = getPost(postId)!;
  emit({ type: 'post.updated', post, by: currentUserId(), tab: currentTab() });
  return post;
}

/** Gönderiyi ekip onayına gönderir (ya da düzeltmeden sonra yeniden gönderir). */
export function requestApproval(postId: string, note = ''): Post {
  return writeApproval(postId, {
    status: 'pending', requestedBy: currentUserId(), requestedAt: now(), decidedBy: null, decidedAt: null, note: note.trim().slice(0, 600),
  });
}

/** Onaylayanın kararı; gönderi onaya gönderilmemiş olsa da doğrudan onaylanabilir. */
export function decideApproval(postId: string, decision: Exclude<ApprovalStatus, 'pending'>, note = ''): Post {
  const row = get<Row>(`SELECT approval FROM posts WHERE id = ? AND deleted_at IS NULL`, postId);
  if (!row) throw new NotFound('Gönderi bulunamadı.');
  const current = parseJson<PostApproval | null>(row.approval, null);
  if (decision === 'changes' && !note.trim()) throw new Invalid('Neyin düzeltilmesi gerektiğini kısaca yazın.');
  return writeApproval(postId, {
    status: decision,
    requestedBy: current?.requestedBy ?? null,
    requestedAt: current?.requestedAt ?? null,
    decidedBy: currentUserId(),
    decidedAt: now(),
    note: note.trim().slice(0, 600),
  });
}

export function withdrawApproval(postId: string): Post {
  return writeApproval(postId, null);
}

/** Ayarlarda açıksa müşteri bağlantısı yalnızca ekip onayından geçmiş gönderiler için açılır. */
function assertApprovedForClient(posts: Pick<Post, 'approval'>[]): void {
  if (!getSettings().workflow.internalApproval) return;
  const waiting = posts.filter((post) => post.approval?.status !== 'approved').length;
  if (!waiting) return;
  throw new Invalid(
    posts.length === 1
      ? 'Müşteriye göndermeden önce ekip onayı gerekiyor. Gönderiyi ekip onayına gönderin.'
      : `${waiting} gönderi henüz ekip onayından geçmedi. Müşteri bağlantısı ekip onayından sonra açılır.`,
  );
}

/** Yalnızca etkin bir üye sorumlu olabilir. */
export function assertAssignable(assigneeId: string | null): void {
  if (assigneeId && !get<Row>(`SELECT id FROM users WHERE id = ? AND disabled_at IS NULL`, assigneeId)) {
    throw new Invalid('Bu üye bulunamadı ya da hesabı kapalı.');
  }
}

/** Gönderinin sorumlusunu değiştirir. */
export function assignPost(id: string, assigneeId: string | null): Post {
  assertAssignable(assigneeId);
  if (!run(`UPDATE posts SET assignee_id = ?, updated_at = ? WHERE id = ?`, assigneeId, now(), id).changes) throw new NotFound('Gönderi bulunamadı.');
  const post = getPost(id)!;
  emit({ type: 'post.updated', post, by: currentUserId(), tab: currentTab() });
  return post;
}

// ───────────────────────── Kampanyalar ─────────────────────────

function toCampaign(row: Row): Campaign {
  const data = parseJson<{ platforms?: PlatformId[]; template?: string }>(row.data, {});
  return {
    id: String(row.id),
    brandId: (row.brand_id as string | null) ?? null,
    title: String(row.title ?? ''),
    brief: String(row.brief ?? ''),
    platforms: data.platforms ?? [],
    template: data.template ?? '',
    postCount: Number(row.post_count ?? 0),
    createdAt: String(row.created_at),
  };
}

const CAMPAIGN_SELECT = `SELECT c.*, (SELECT COUNT(*) FROM posts p WHERE p.campaign_id = c.id AND p.deleted_at IS NULL) AS post_count FROM campaigns c`;

export function listCampaigns(): Campaign[] {
  return all<Row>(`${CAMPAIGN_SELECT} WHERE c.deleted_at IS NULL ORDER BY c.created_at DESC LIMIT 200`).map(toCampaign);
}

export function getCampaign(id: string): Campaign | undefined {
  const row = get<Row>(`${CAMPAIGN_SELECT} WHERE c.id = ?`, id);
  return row ? toCampaign(row) : undefined;
}

export function createCampaign(input: { brandId?: string | null; title: string; brief: string; platforms: PlatformId[]; template?: string }): Campaign {
  const id = newId('cm');
  run(
    `INSERT INTO campaigns (id, brand_id, title, brief, data, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id, input.brandId ?? null, input.title.trim().slice(0, 160), input.brief.trim(),
    JSON.stringify({ platforms: input.platforms, template: input.template ?? '' }), now(),
  );
  return getCampaign(id)!;
}

export function renameCampaign(id: string, title: string): Campaign | undefined {
  run(`UPDATE campaigns SET title = ? WHERE id = ?`, title.trim().slice(0, 160), id);
  return getCampaign(id);
}

// ───────────────────────── Onay bağlantıları ─────────────────────────

/** Gönderi için onay bağlantısı açar; bekleyen bir tane varsa onu döndürür. */
export function openReview(postId: string): Post {
  const existing = getPost(postId);
  if (!existing || existing.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  assertApprovedForClient([existing]);
  const pending = get<Row>(
    `SELECT token FROM reviews WHERE post_id = ? AND status = 'pending' AND campaign_token IS NULL ORDER BY created_at DESC LIMIT 1`, postId,
  );
  if (!pending) {
    run(
      `INSERT INTO reviews (token, post_id, created_at) VALUES (?, ?, ?)`,
      crypto.randomBytes(18).toString('base64url'), postId, now(),
    );
  }
  const post = getPost(postId)!;
  emit({ type: 'post.updated', post });
  return post;
}

export function closeReview(postId: string): Post {
  // Ekibin gördüğü (en son) bağlantı kapanır. Ayrı bir bağlantı açıksa yalnızca o kapanır ve
  // kampanyadan verilmiş karar yerinde kalır; görünen kampanya kaydıysa gönderi kampanya
  // onayından çekilir.
  const latest = get<Row>(`SELECT campaign_token FROM reviews WHERE post_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, postId);
  if (latest?.campaign_token) run(`DELETE FROM reviews WHERE post_id = ? AND campaign_token = ?`, postId, latest.campaign_token);
  else run(`DELETE FROM reviews WHERE post_id = ? AND campaign_token IS NULL`, postId);
  const post = getPost(postId);
  if (!post) throw new NotFound('Gönderi bulunamadı.');
  emit({ type: 'post.updated', post });
  return post;
}

// ───────────────────────── Kampanya onayı ─────────────────────────

// Müşteri yalnızca kampanya belirtecini görür. Her gönderinin kararı, kampanya bağlantısına bağlı
// ayrı bir onay kaydına yazılır; bu kayıtların belirteçleri hiç dışarı çıkmaz. Ekip kararları
// gönderinin onay durumu olarak görür; bağlantı kapanınca dışarıdan erişim tümüyle biter.

export function campaignReviewLink(campaignId: string): CampaignReviewLink | null {
  const row = get<Row>(`SELECT token, created_at FROM campaign_reviews WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 1`, campaignId);
  return row ? { token: String(row.token), createdAt: String(row.created_at) } : null;
}

function campaignRow(token: string): Row {
  const row = /^[\w-]{16,40}$/.test(token) ? get<Row>(`SELECT * FROM campaign_reviews WHERE token = ?`, token) : undefined;
  if (!row || !getCampaign(String(row.campaign_id))) throw new NotFound('Bu onay bağlantısı geçerli değil ya da kaldırılmış.');
  return row;
}

/**
 * Kampanya için tek onay bağlantısı açar (varsa olanı verir) ve kampanyadaki her gönderiye bu bağlantıya
 * ait bekleyen bir onay kaydı hazırlar. Yeniden çağrılınca sonradan eklenen gönderiler de eklenir.
 */
export function openCampaignReview(campaignId: string): CampaignReviewLink {
  if (!getCampaign(campaignId)) throw new NotFound('Kampanya bulunamadı.');
  const posts = listPosts({ campaignId });
  if (!posts.length) throw new Invalid('Bu kampanyada gönderi yok.');
  assertApprovedForClient(posts);
  const link = tx(() => {
    let existing = campaignReviewLink(campaignId);
    if (!existing) {
      run(`INSERT INTO campaign_reviews (token, campaign_id, created_at) VALUES (?, ?, ?)`, crypto.randomBytes(18).toString('base64url'), campaignId, now());
      existing = campaignReviewLink(campaignId)!;
    }
    for (const post of posts) {
      if (get<Row>(`SELECT token FROM reviews WHERE post_id = ? AND campaign_token = ?`, post.id, existing.token)) continue;
      run(
        `INSERT INTO reviews (token, post_id, created_at, campaign_token) VALUES (?, ?, ?, ?)`,
        crypto.randomBytes(18).toString('base64url'), post.id, now(), existing.token,
      );
    }
    return existing;
  });
  for (const post of getPosts(posts.map((item) => item.id))) emit({ type: 'post.updated', post });
  return link;
}

/** Bağlantıyı kapatır: bekleyen istekler silinir, verilmiş kararlar ekip için kalır; dışarıdan hiçbiri açılamaz. */
export function closeCampaignReview(campaignId: string): void {
  const link = campaignReviewLink(campaignId);
  if (!link) return;
  const postIds = all<{ post_id: string }>(`SELECT DISTINCT post_id FROM reviews WHERE campaign_token = ?`, link.token).map((row) => row.post_id);
  tx(() => {
    run(`DELETE FROM reviews WHERE campaign_token = ? AND status = 'pending'`, link.token);
    run(`UPDATE reviews SET campaign_token = NULL WHERE campaign_token = ?`, link.token);
    run(`DELETE FROM campaign_reviews WHERE campaign_id = ?`, campaignId);
  });
  for (const post of getPosts(postIds)) emit({ type: 'post.updated', post });
}

/** Kampanya belirteci ve gönderi kimliğinden o gönderinin onay kaydı (yalnızca sunucuda kullanılır). */
export function campaignReviewToken(token: string, postId: string): string {
  campaignRow(token);
  const row = get<Row>(
    `SELECT r.token FROM reviews r JOIN posts p ON p.id = r.post_id WHERE r.campaign_token = ? AND r.post_id = ? AND p.deleted_at IS NULL`,
    token, postId,
  );
  if (!row) throw new NotFound('Bu gönderi bu onay bağlantısında yok.');
  return String(row.token);
}

/** Gönderinin onay görünümü; medya da kampanya belirteciyle sunulur. */
export function campaignItemView(token: string, postId: string): ReviewView {
  const rowToken = campaignReviewToken(token, postId);
  const view = reviewView(rowToken);
  const prefix = `/api/review/${rowToken}/media/`;
  return {
    ...view,
    post: { ...view.post, media: view.post.media.map((item) => ({ ...item, url: item.url.replace(prefix, `/api/review/kampanya/${token}/media/${postId}/`) })) },
  };
}

/** Herkese açık kampanya görünümü; yalnızca okur, hiçbir şey yazmaz. */
export function campaignReviewView(token: string): CampaignReviewView {
  const row = campaignRow(token);
  const campaign = getCampaign(String(row.campaign_id))!;
  const posts = all<{ post_id: string; at: string }>(
    `SELECT r.post_id, COALESCE(p.scheduled_at, p.created_at) AS at FROM reviews r JOIN posts p ON p.id = r.post_id
      WHERE r.campaign_token = ? AND p.deleted_at IS NULL AND p.campaign_id = ? ORDER BY at`,
    token, campaign.id,
  );
  const brand = campaign.brandId ? get<{ name: string }>(`SELECT name FROM entities WHERE id = ? AND deleted_at IS NULL`, campaign.brandId) : undefined;
  return {
    title: campaign.title || 'Kampanya',
    brandName: brand?.name ?? null,
    items: posts.map((item) => ({ postId: item.post_id, view: campaignItemView(token, item.post_id) })),
  };
}

function reviewRow(token: string): Row {
  const row = /^[\w-]{16,40}$/.test(token) ? get<Row>(`SELECT * FROM reviews WHERE token = ?`, token) : undefined;
  if (!row) throw new NotFound('Bu onay bağlantısı geçerli değil ya da kaldırılmış.');
  return row;
}

/** Onay bağlantısının ait olduğu gönderi. */
export function reviewPostId(token: string): string {
  return String(reviewRow(token).post_id);
}

export function reviewView(token: string): ReviewView {
  const row = reviewRow(token);
  const post = getPost(String(row.post_id));
  if (!post || post.deletedAt) throw new NotFound('Bu gönderi artık yok.');
  const brand = post.brandId ? get<{ name: string }>(`SELECT name FROM entities WHERE id = ? AND deleted_at IS NULL`, post.brandId) : undefined;
  return {
    review: toReview(row),
    post: {
      title: post.title,
      platform: post.platform,
      format: post.format,
      caption: post.caption,
      hashtags: post.hashtags,
      scheduledAt: post.scheduledAt,
      // Medya, oturum gerektirmeyen ve yalnızca bu gönderiyle sınırlı bir yoldan sunulur.
      media: post.assets.map((asset) => ({ url: `/api/review/${token}/media/${asset.id}`, kind: asset.kind, alt: asset.altText })),
    },
    brandName: brand?.name ?? null,
  };
}

/** Onay bağlantısıyla erişilebilecek medya: yalnızca o gönderinin dosyaları. */
export function reviewAsset(token: string, assetId: string): string {
  const row = reviewRow(token);
  const post = getPost(String(row.post_id));
  if (!post || !post.assetIds.includes(assetId)) throw new NotFound('Dosya bulunamadı.');
  return assetId;
}

export function decideReview(token: string, input: { status?: string; reviewer?: string; comment?: string }): ReviewView {
  const row = reviewRow(token);
  const status: ReviewStatus = input.status === 'approved' ? 'approved' : input.status === 'changes' ? 'changes' : 'pending';
  if (status === 'pending') throw new Invalid('Onaylayın ya da değişiklik isteyin.');
  if (status === 'changes' && !String(input.comment ?? '').trim()) throw new Invalid('Neyin değişmesini istediğinizi yazın.');
  run(
    `UPDATE reviews SET status = ?, reviewer = ?, comment = ?, decided_at = ? WHERE token = ?`,
    status, String(input.reviewer ?? '').trim().slice(0, 80), String(input.comment ?? '').trim().slice(0, 2000), now(), token,
  );
  const post = getPost(String(row.post_id));
  if (post) emit({ type: 'post.updated', post });
  return reviewView(token);
}

export function attachAssetsToPost(postId: string, assetIds: string[]): Post | undefined {
  const post = getPost(postId);
  if (!post) return undefined;
  return updatePost(postId, { assetIds: [...post.assetIds, ...assetIds] });
}

export function deletePost(id: string): void {
  run(`UPDATE posts SET deleted_at = ? WHERE id = ?`, now(), id);
  const post = getPost(id);
  if (post) emit({ type: 'post.updated', post });
}

// ───────────────────────── Tasarımlar ─────────────────────────

function toDesign(row: Row): Design {
  const assetId = (row.asset_id as string | null) ?? null;
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    width: Number(row.width),
    height: Number(row.height),
    doc: parseJson<DesignDoc>(row.doc, { background: '#ffffff', layers: [] }),
    assetId,
    thumbUrl: assetId ? `/media/${assetId}/thumb` : null,
    postId: (row.post_id as string | null) ?? null,
    brandId: (row.brand_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: (row.deleted_at as string | null) ?? null,
  };
}

export function listDesigns(): Design[] {
  return all<Row>(`SELECT * FROM designs WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 300`).map(toDesign);
}

export function getDesign(id: string): Design | undefined {
  const row = get<Row>(`SELECT * FROM designs WHERE id = ?`, id);
  return row ? toDesign(row) : undefined;
}

export interface DesignInput {
  name?: string;
  width?: number;
  height?: number;
  doc?: DesignDoc;
  assetId?: string | null;
  postId?: string | null;
  brandId?: string | null;
}

export function createDesign(input: DesignInput): Design {
  const width = Math.round(Number(input.width) || 1080);
  const height = Math.round(Number(input.height) || 1350);
  if (width < 64 || height < 64 || width > 8192 || height > 8192) throw new Invalid('Tasarım boyutu geçersiz.');
  const id = newId('ds');
  const stamp = now();
  run(
    `INSERT INTO designs (id, name, width, height, doc, asset_id, post_id, brand_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, (input.name ?? '').trim() || 'Adsız tasarım', width, height,
    JSON.stringify(input.doc ?? { background: '#ffffff', layers: [] }),
    input.assetId ?? null, input.postId ?? null, input.brandId ?? null, stamp, stamp,
  );
  return getDesign(id)!;
}

export function updateDesign(id: string, patch: DesignInput): Design {
  const row = get<Row>(`SELECT * FROM designs WHERE id = ?`, id);
  if (!row) throw new NotFound('Tasarım bulunamadı.');
  run(
    `UPDATE designs SET name = ?, width = ?, height = ?, doc = ?, asset_id = ?, post_id = ?, brand_id = ?, updated_at = ?
      WHERE id = ?`,
    patch.name !== undefined ? patch.name.trim() || row.name : row.name,
    patch.width !== undefined ? Math.round(patch.width) : row.width,
    patch.height !== undefined ? Math.round(patch.height) : row.height,
    patch.doc !== undefined ? JSON.stringify(patch.doc) : row.doc,
    patch.assetId !== undefined ? patch.assetId : row.asset_id,
    patch.postId !== undefined ? patch.postId : row.post_id,
    patch.brandId !== undefined ? patch.brandId : row.brand_id,
    now(), id,
  );
  return getDesign(id)!;
}

export function deleteDesign(id: string): void {
  run(`UPDATE designs SET deleted_at = ? WHERE id = ?`, now(), id);
}

// ───────────────────────── Çöp kutusu ─────────────────────────

export function listTrash(): TrashItem[] {
  const items: TrashItem[] = [];
  for (const row of all<Row>(`SELECT id, filename, title, thumb, kind, deleted_at FROM assets WHERE deleted_at IS NOT NULL`)) {
    items.push({
      kind: 'asset', id: String(row.id), title: String(row.title || row.filename),
      thumbUrl: row.thumb ? `/media/${row.id}/thumb` : null, deletedAt: String(row.deleted_at),
    });
  }
  for (const row of all<Row>(`SELECT id, name, handle, deleted_at FROM entities WHERE deleted_at IS NOT NULL`)) {
    items.push({ kind: 'entity', id: String(row.id), title: `${row.name} · @${row.handle}`, thumbUrl: null, deletedAt: String(row.deleted_at) });
  }
  for (const row of all<Row>(`SELECT id, title, deleted_at FROM conversations WHERE deleted_at IS NOT NULL`)) {
    items.push({ kind: 'conversation', id: String(row.id), title: String(row.title || 'Adsız sohbet'), thumbUrl: null, deletedAt: String(row.deleted_at) });
  }
  for (const row of all<Row>(`SELECT id, title, caption, deleted_at FROM posts WHERE deleted_at IS NOT NULL`)) {
    items.push({
      kind: 'post', id: String(row.id), title: String(row.title || String(row.caption).slice(0, 60) || 'Adsız gönderi'),
      thumbUrl: null, deletedAt: String(row.deleted_at),
    });
  }
  for (const row of all<Row>(`SELECT id, content, deleted_at FROM memories WHERE deleted_at IS NOT NULL`)) {
    items.push({ kind: 'memory', id: String(row.id), title: String(row.content).slice(0, 80), thumbUrl: null, deletedAt: String(row.deleted_at) });
  }
  for (const row of all<Row>(`SELECT id, name, asset_id, deleted_at FROM designs WHERE deleted_at IS NOT NULL`)) {
    items.push({
      kind: 'design', id: String(row.id), title: String(row.name),
      thumbUrl: row.asset_id ? `/media/${row.asset_id}/thumb` : null, deletedAt: String(row.deleted_at),
    });
  }
  return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export function trashCount(): number {
  const row = get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM assets WHERE deleted_at IS NOT NULL)
          + (SELECT COUNT(*) FROM entities WHERE deleted_at IS NOT NULL)
          + (SELECT COUNT(*) FROM conversations WHERE deleted_at IS NOT NULL)
          + (SELECT COUNT(*) FROM posts WHERE deleted_at IS NOT NULL)
          + (SELECT COUNT(*) FROM memories WHERE deleted_at IS NOT NULL)
          + (SELECT COUNT(*) FROM designs WHERE deleted_at IS NOT NULL) AS n`,
  );
  return Number(row?.n ?? 0);
}

const TRASH_TABLES: Record<Exclude<TrashItem['kind'], 'asset' | 'entity'>, string> = {
  conversation: 'conversations', post: 'posts', memory: 'memories', design: 'designs',
};

export function restoreSimple(kind: keyof typeof TRASH_TABLES, id: string): void {
  run(`UPDATE ${TRASH_TABLES[kind]} SET deleted_at = NULL WHERE id = ?`, id);
}

export function purgeSimple(kind: keyof typeof TRASH_TABLES | 'entity', id: string): void {
  if (kind === 'entity') {
    // Yalnızca çöpteki kayıt kalıcı silinir; eski bir listeden gelen istek canlı kaydın bağlarını silmesin.
    if (!get(`SELECT 1 FROM entities WHERE id = ? AND deleted_at IS NOT NULL`, id)) return;
    run(`DELETE FROM entity_assets WHERE entity_id = ?`, id);
    run(`DELETE FROM memories WHERE entity_id = ?`, id);
    // Markanın etiket setleri silinmez, genel sete döner.
    if (run(`UPDATE hashtag_sets SET brand_id = NULL WHERE brand_id = ?`, id).changes) emit({ type: 'hashtagSets.changed' });
    run(`DELETE FROM entities WHERE id = ? AND deleted_at IS NOT NULL`, id);
    return;
  }
  if (kind === 'conversation') {
    run(`DELETE FROM messages WHERE conversation_id = ? AND EXISTS (SELECT 1 FROM conversations WHERE id = ? AND deleted_at IS NOT NULL)`, id, id);
  }
  if (kind === 'post' && get(`SELECT 1 FROM posts WHERE id = ? AND deleted_at IS NOT NULL`, id)) {
    // Gönderiyle birlikte ona bağlı her şey gider: sürümler, yorumlar, onay kayıtları.
    deleteRevisions(id);
    run(`DELETE FROM post_comments WHERE post_id = ?`, id);
    run(`DELETE FROM reviews WHERE post_id = ?`, id);
  }
  run(`DELETE FROM ${TRASH_TABLES[kind]} WHERE id = ? AND deleted_at IS NOT NULL`, id);
}

// ───────────────────────── Arama ─────────────────────────

export function search(query: string): SearchResult[] {
  const needle = query.trim();
  if (needle.length < 2) return [];
  const like = `%${needle.replace(/[%_]/g, '')}%`;
  const folded = `%${foldText(needle).replace(/[%_]/g, '')}%`;
  const results: SearchResult[] = [];

  for (const row of all<Row>(
    `SELECT id, name, handle, type FROM entities WHERE deleted_at IS NULL AND (name LIKE ? OR handle LIKE ? OR description LIKE ?) LIMIT 8`,
    like, folded, like,
  )) {
    results.push({ kind: 'entity', id: String(row.id), title: String(row.name), subtitle: `@${row.handle}`, thumbUrl: null });
  }
  for (const row of all<Row>(
    `SELECT DISTINCT c.id, c.title FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
      WHERE c.deleted_at IS NULL AND (c.title LIKE ? OR m.content LIKE ?) ORDER BY c.updated_at DESC LIMIT 8`,
    like, like,
  )) {
    results.push({ kind: 'conversation', id: String(row.id), title: String(row.title || 'Adsız sohbet'), subtitle: 'Sohbet', thumbUrl: null });
  }
  for (const row of all<Row>(
    `SELECT id, title, caption, platform FROM posts WHERE deleted_at IS NULL AND (title LIKE ? OR caption LIKE ?) ORDER BY updated_at DESC LIMIT 8`,
    like, like,
  )) {
    results.push({
      kind: 'post', id: String(row.id), title: String(row.title || String(row.caption).slice(0, 60)),
      subtitle: `Gönderi · ${getPlatform(String(row.platform)).label}`, thumbUrl: null,
    });
  }
  for (const row of all<Row>(
    `SELECT id, filename, title, prompt, thumb FROM assets WHERE deleted_at IS NULL AND (title LIKE ? OR prompt LIKE ? OR filename LIKE ?)
      ORDER BY created_at DESC LIMIT 10`,
    like, like, like,
  )) {
    results.push({
      kind: 'asset', id: String(row.id), title: String(row.title || row.prompt || row.filename).slice(0, 80),
      subtitle: 'Kütüphane', thumbUrl: row.thumb ? `/media/${row.id}/thumb` : null,
    });
  }
  for (const row of all<Row>(`SELECT id, content FROM memories WHERE deleted_at IS NULL AND content LIKE ? LIMIT 6`, like)) {
    results.push({ kind: 'memory', id: String(row.id), title: String(row.content).slice(0, 90), subtitle: 'Hafıza notu', thumbUrl: null });
  }
  for (const row of all<Row>(`SELECT id, title, body, mode FROM prompts WHERE title LIKE ? OR body LIKE ? ORDER BY use_count DESC LIMIT 5`, like, like)) {
    results.push({
      kind: 'prompt', id: String(row.id), title: String(row.title), subtitle: `Kayıtlı istem · ${String(row.body).replace(/\s+/g, ' ').slice(0, 60)}`,
      thumbUrl: null, payload: String(row.body), mode: String(row.mode) as ChatMode,
    });
  }
  // Şablonun JSON alan adları ("caption", "format"…) aramaya karışmasın: yalnızca ad, başlık ve metin.
  for (const row of all<Row>(
    `SELECT id, name, data FROM post_templates
      WHERE name LIKE ?
         OR CASE WHEN json_valid(data) THEN json_extract(data, '$.title') END LIKE ?
         OR CASE WHEN json_valid(data) THEN json_extract(data, '$.caption') END LIKE ?
      ORDER BY use_count DESC LIMIT 5`,
    like, like, like,
  )) {
    const data = parseJson<{ platform?: string }>(row.data, {});
    results.push({
      kind: 'template', id: String(row.id), title: String(row.name),
      subtitle: `Şablon${data.platform ? ` · ${getPlatform(data.platform).label}` : ''} · yeni gönderi açar`, thumbUrl: null,
    });
  }
  for (const row of all<Row>(`SELECT id, name, tags FROM hashtag_sets WHERE name LIKE ? OR tags LIKE ? ORDER BY use_count DESC LIMIT 5`, like, like.replace(/^%#?/, '%'))) {
    const tags = parseJson<string[]>(row.tags, []);
    results.push({
      kind: 'hashtagSet', id: String(row.id), title: String(row.name), subtitle: `Etiket seti · ${tags.slice(0, 4).join(' ')}${tags.length > 4 ? ' …' : ''}`,
      thumbUrl: null, payload: tags.join(' '),
    });
  }
  return results;
}
