import crypto from 'node:crypto';
import type { ClientComment, PortalInfo, PortalPost, PortalRequest, PortalView, Post, ReviewStatus } from '../../shared/types.ts';
import { hashPassword, TooMany, Unauthorized, verifyPassword } from '../auth.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, parseJson, run, tx, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { getSettings } from '../settings.ts';
import { createPost, getPost, listPosts } from './content.ts';
import { Invalid, NotFound } from './entities.ts';

/*
  Müşteri portalı: her marka için kalıcı, isteğe bağlı şifreli tek bir bağlantı. Müşteri hesap
  açmadan markanın planlı ve yayınlanmış gönderilerini görür, karar verir ve yorum yazar.
  Portal yalnızca o markanın gönderilerine açılır; ekibin iç yorumları, taslaklar ve fikirler
  görünmez. Takımın içine müşteri hesabı açmak yerine bu ayrı kapı seçildi: bir uçta unutulan
  bir kısıtlama başka markanın verisini sızdıramaz.
*/

const SESSION_DAYS = 30;
/** Geçmişte bu kadar, gelecekte şu kadar gün içindeki gönderiler gösterilir. */
const PAST_DAYS = 90;
const FUTURE_DAYS = 180;

function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function toInfo(row: Row): PortalInfo {
  return {
    token: String(row.token),
    hasPassword: !!row.password_hash,
    createdAt: String(row.created_at),
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
  };
}

function brandRow(brandId: string): Row {
  const brand = get<Row>(`SELECT id, type FROM entities WHERE id = ? AND deleted_at IS NULL`, brandId);
  if (!brand || brand.type !== 'brand') throw new NotFound('Marka bulunamadı.');
  return brand;
}

export function getPortal(brandId: string): PortalInfo | null {
  const row = get<Row>(`SELECT * FROM portals WHERE brand_id = ?`, brandId);
  return row ? toInfo(row) : null;
}

export function openPortal(brandId: string): PortalInfo {
  brandRow(brandId);
  if (!get<Row>(`SELECT id FROM portals WHERE brand_id = ?`, brandId)) {
    run(
      `INSERT INTO portals (id, brand_id, token, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      newId('pt'), brandId, crypto.randomBytes(18).toString('base64url'), currentUserId(), now(), now(),
    );
  }
  return getPortal(brandId)!;
}

/** Şifre koyar ya da (`null`) kaldırır. Değişince açık portal oturumları kapanır. */
export async function setPortalPassword(brandId: string, password: string | null): Promise<PortalInfo> {
  const row = get<Row>(`SELECT id FROM portals WHERE brand_id = ?`, brandId);
  if (!row) throw new NotFound('Bu markanın portalı kapalı.');
  if (password !== null && password.trim().length < 6) throw new Invalid('Portal şifresi en az 6 karakter olmalı.');
  const hash = password === null ? null : await hashPassword(password.trim());
  tx(() => {
    run(`UPDATE portals SET password_hash = ?, updated_at = ? WHERE id = ?`, hash, now(), row.id);
    run(`DELETE FROM portal_sessions WHERE portal_id = ?`, row.id);
  });
  return getPortal(brandId)!;
}

/** Bağlantıyı yeniler: eski bağlantı ve açık oturumlar çalışmaz. */
export function rotatePortal(brandId: string): PortalInfo {
  const row = get<Row>(`SELECT id FROM portals WHERE brand_id = ?`, brandId);
  if (!row) throw new NotFound('Bu markanın portalı kapalı.');
  tx(() => {
    run(`UPDATE portals SET token = ?, updated_at = ? WHERE id = ?`, crypto.randomBytes(18).toString('base64url'), now(), row.id);
    run(`DELETE FROM portal_sessions WHERE portal_id = ?`, row.id);
  });
  return getPortal(brandId)!;
}

export function closePortal(brandId: string): void {
  run(`DELETE FROM portals WHERE brand_id = ?`, brandId);
}

// ───────────────────────── Dışarıdan erişim ─────────────────────────

/** Bağlantının portalı; marka silinmişse ya da bağlantı yanlışsa bulunamadı. */
function portalRow(token: string): Row {
  const row = /^[\w-]{16,40}$/.test(token)
    ? get<Row>(
      `SELECT p.* FROM portals p JOIN entities e ON e.id = p.brand_id WHERE p.token = ? AND e.deleted_at IS NULL`, token,
    )
    : undefined;
  if (!row) throw new NotFound('Bu portal bağlantısı geçerli değil ya da kapatılmış.');
  return row;
}

/** Şifreli portalda geçerli bir oturum anahtarı ister. */
export function authorizePortal(token: string, key: string | undefined): Row {
  const row = portalRow(token);
  if (row.password_hash) {
    const session = key
      ? get<Row>(`SELECT expires_at FROM portal_sessions WHERE key_hash = ? AND portal_id = ?`, hashKey(key), row.id)
      : undefined;
    if (!session || String(session.expires_at) <= now()) throw new Unauthorized('Bu portal şifreyle korunuyor.');
  }
  run(`UPDATE portals SET last_seen_at = ? WHERE id = ?`, now(), row.id);
  return row;
}

const attempts = new Map<string, { count: number; until: number }>();

/** Şifreyle giriş: 30 günlük bir portal oturumu verir. Yanlış denemeler sınırlanır. */
export async function loginPortal(token: string, password: string, ip: string): Promise<string> {
  const row = portalRow(token);
  if (!row.password_hash) throw new Invalid('Bu portal şifre istemiyor.');
  const slot = `${row.id}:${ip}`;
  const state = attempts.get(slot);
  if (state && state.count >= 5 && state.until > Date.now()) throw new TooMany('Çok fazla yanlış deneme. Birkaç dakika sonra yeniden deneyin.');
  if (!(await verifyPassword(password, String(row.password_hash)))) {
    const next = state && state.until > Date.now() ? state.count + 1 : 1;
    attempts.set(slot, { count: next, until: Date.now() + 10 * 60 * 1000 });
    throw new Invalid('Şifre yanlış.');
  }
  attempts.delete(slot);
  const key = crypto.randomBytes(24).toString('base64url');
  run(`DELETE FROM portal_sessions WHERE expires_at <= ?`, now());
  run(
    `INSERT INTO portal_sessions (key_hash, portal_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    hashKey(key), row.id, now(), new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(),
  );
  return key;
}

/**
 * Müşterinin görebileceği gönderi: o markanın, silinmemiş, planlı ya da yayınlanmış ya da
 * müşteriye sorulmuş gönderisi. Takım ekip onayı istiyorsa, yayınlanmamış gönderi ancak ekip
 * onayından sonra görünür.
 */
function visible(post: Post, brandId: string): boolean {
  if (post.deletedAt || post.brandId !== brandId) return false;
  if (post.status !== 'scheduled' && post.status !== 'published' && !post.review) return false;
  if (getSettings().workflow.internalApproval && post.status !== 'published' && post.approval?.status !== 'approved') return false;
  return true;
}

export function portalPost(row: Row, postId: string): Post {
  const post = getPost(postId);
  if (!post || !visible(post, String(row.brand_id))) throw new NotFound('Gönderi bulunamadı.');
  return post;
}

function toComment(row: Row): ClientComment {
  return {
    id: String(row.id),
    postId: String(row.post_id),
    authorName: String(row.author_name || (row.user_name as string | null) || 'Ekip'),
    fromTeam: !!row.user_id,
    body: String(row.body),
    createdAt: String(row.created_at),
  };
}

export function listClientComments(postId: string): ClientComment[] {
  return all<Row>(
    `SELECT c.*, u.name AS user_name FROM client_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.created_at, c.rowid`,
    postId,
  ).map(toComment);
}

/** Müşterinin (`name`) ya da oturumdaki üyenin yorumu. */
export function addClientComment(postId: string, body: string, name?: string): ClientComment {
  const text = body.trim().slice(0, 2000);
  if (!text) throw new Invalid('Yorum boş olamaz.');
  const userId = name === undefined ? currentUserId() : null;
  const authorName = name === undefined ? '' : name.trim().slice(0, 80) || 'Müşteri';
  const id = newId('cc');
  run(`INSERT INTO client_comments (id, post_id, author_name, user_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`, id, postId, authorName, userId, text, now());
  const post = getPost(postId);
  if (post) emit({ type: 'post.updated', post });
  return listClientComments(postId).find((comment) => comment.id === id)!;
}

/** Portaldan verilen karar, gönderinin yeni (en son) onay kaydı olur; ekip bunu gönderide görür. */
export function decideFromPortal(row: Row, postId: string, input: { status?: string; reviewer?: string; comment?: string }): Post {
  const post = portalPost(row, postId);
  if (post.status === 'published') throw new Invalid('Yayınlanmış gönderi için karar verilmez; yorum yazabilirsiniz.');
  const status: ReviewStatus | null = input.status === 'approved' ? 'approved' : input.status === 'changes' ? 'changes' : null;
  if (!status) throw new Invalid('Onaylayın ya da düzeltme isteyin.');
  const comment = String(input.comment ?? '').trim().slice(0, 2000);
  if (status === 'changes' && !comment) throw new Invalid('Neyin değişmesini istediğinizi yazın.');
  const stamp = now();
  run(
    `INSERT INTO reviews (token, post_id, status, reviewer, comment, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomBytes(18).toString('base64url'), postId, status, String(input.reviewer ?? '').trim().slice(0, 80), comment, stamp, stamp,
  );
  const next = getPost(postId)!;
  emit({ type: 'post.updated', post: next });
  return next;
}

const REQUESTS_PER_DAY = 10;

function requestRows(brandId: string): Row[] {
  return all<Row>(
    `SELECT id, status, data FROM posts WHERE brand_id = ? AND deleted_at IS NULL AND json_extract(data, '$.request.at') IS NOT NULL
      ORDER BY json_extract(data, '$.request.at') DESC LIMIT 30`, brandId,
  );
}

function listRequests(brandId: string): PortalRequest[] {
  return requestRows(brandId).map((row) => {
    const request = parseJson<{ request: NonNullable<Post['data']['request']> }>(row.data, { request: { name: '', title: '', body: '', date: null, at: '' } }).request;
    return {
      id: String(row.id), name: request.name, title: request.title, body: request.body, date: request.date, createdAt: request.at,
      status: row.status === 'published' ? 'published' : row.status === 'scheduled' ? 'planned' : 'received',
    };
  });
}

/** Müşterinin yeni isteği: ekibin içerik listesine "fikir" olarak düşer. */
export function addPortalRequest(row: Row, input: { name?: unknown; title?: unknown; body?: unknown; date?: unknown }): Post {
  const name = String(input.name ?? '').trim().slice(0, 80);
  const title = String(input.title ?? '').trim().slice(0, 160);
  const body = String(input.body ?? '').trim().slice(0, 3000);
  if (!name) throw new Invalid('Adınızı yazın; ekip isteğin kimden geldiğini görsün.');
  if (!title) throw new Invalid('Ne istediğinizi kısaca yazın.');
  const wanted = String(input.date ?? '').trim();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(wanted) && !Number.isNaN(new Date(`${wanted}T10:00:00`).getTime());
  if (wanted && !valid) throw new Invalid('Geçerli bir tarih seçin.');
  const brandId = String(row.brand_id);
  // Silinenler de sayılır; bağlantı herkese açık olabileceğinden günlük sınır vardır.
  const today = Number(get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM posts WHERE brand_id = ? AND json_extract(data, '$.request.at') >= ?`,
    brandId, new Date(Date.now() - 86400000).toISOString(),
  )?.n ?? 0);
  if (today >= REQUESTS_PER_DAY) throw new TooMany('Bugün için istek sınırına ulaşıldı. Yarın yeniden deneyin ya da ajansınıza yazın.');
  return createPost({
    brandId, title, status: 'idea', scheduledAt: valid ? wanted : null,
    notes: [`Müşteri isteği (${name})`, body].filter(Boolean).join('\n\n'),
    data: { request: { name, title, body, date: valid ? wanted : null, at: now() } },
  });
}

function toPortalPost(token: string, post: Post): PortalPost {
  return {
    id: post.id,
    title: post.title,
    platform: post.platform,
    format: post.format,
    caption: post.caption,
    hashtags: post.hashtags,
    scheduledAt: post.scheduledAt,
    status: post.status,
    media: post.assets.map((asset) => ({ url: `/api/portal/${token}/media/${post.id}/${asset.id}`, kind: asset.kind, alt: asset.altText })),
    review: post.review ? { status: post.review.status, reviewer: post.review.reviewer, comment: post.review.comment, decidedAt: post.review.decidedAt } : null,
    comments: listClientComments(post.id),
  };
}

export function portalView(row: Row): PortalView {
  const brand = get<Row>(`SELECT name, avatar_asset_id FROM entities WHERE id = ?`, row.brand_id);
  const from = new Date(Date.now() - PAST_DAYS * 86400000);
  const to = new Date(Date.now() + FUTURE_DAYS * 86400000);
  const token = String(row.token);
  const posts = listPosts({ brandId: String(row.brand_id) })
    .filter((post) => visible(post, String(row.brand_id)))
    .filter((post) => {
      const at = new Date(post.scheduledAt ?? post.updatedAt);
      return at >= from && at <= to;
    })
    .sort((a, b) => (a.scheduledAt ?? a.updatedAt).localeCompare(b.scheduledAt ?? b.updatedAt));
  const logo = get<Row>(
    `SELECT a.id FROM entity_assets ea JOIN assets a ON a.id = ea.asset_id WHERE ea.entity_id = ? AND ea.role = 'logo' AND a.deleted_at IS NULL ORDER BY ea.position LIMIT 1`,
    row.brand_id,
  );
  const logoId = (logo?.id as string | undefined) ?? (brand?.avatar_asset_id as string | null) ?? null;
  return {
    brand: { name: String(brand?.name ?? 'Marka'), logoUrl: logoId ? `/api/portal/${token}/logo` : null },
    posts: posts.map((post) => toPortalPost(token, post)),
    requests: listRequests(String(row.brand_id)),
  };
}

/** Portaldan erişilebilecek dosya: görünür bir gönderinin dosyası ya da markanın logosu. */
export function portalAsset(row: Row, postId: string, assetId: string): string {
  const post = portalPost(row, postId);
  if (!post.assetIds.includes(assetId)) throw new NotFound('Dosya bulunamadı.');
  return assetId;
}

export function portalLogo(row: Row): string {
  const logo = get<Row>(
    `SELECT a.id FROM entity_assets ea JOIN assets a ON a.id = ea.asset_id WHERE ea.entity_id = ? AND ea.role = 'logo' AND a.deleted_at IS NULL ORDER BY ea.position LIMIT 1`,
    row.brand_id,
  );
  const id = (logo?.id as string | undefined) ?? (get<Row>(`SELECT avatar_asset_id FROM entities WHERE id = ?`, row.brand_id)?.avatar_asset_id as string | null);
  if (!id) throw new NotFound('Logo yok.');
  return id;
}
