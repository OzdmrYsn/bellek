import { Router, type Request, type Response } from 'express';
import { clientIp } from '../auth.ts';
import { paths } from '../config.ts';
import { triggerIntegrationEvent } from '../integrations.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { notify, notifyReview, recipients } from '../notifications.ts';
import { getPost } from '../repo/content.ts';
import { Invalid, NotFound } from '../repo/entities.ts';
import {
  addClientComment, addPortalRequest, authorizePortal, closePortal, decideFromPortal, getPortal, listClientComments, loginPortal, openPortal, portalAsset,
  portalLogo, portalPost, portalView, rotatePortal, setPortalPassword,
} from '../repo/portals.ts';
import { logActivity } from '../repo/teams.ts';
import { getAssetRow } from '../storage.ts';

/** `/api/portal/:token`: müşterinin açtığı, oturum istemeyen kapı. */
export const publicPortalRouter = Router();
/** `/api/portals/:brandId`: ekibin portalı açıp kapattığı uçlar (oturum ister). */
export const portalAdminRouter = Router();

/**
 * Portal oturumu, yalnızca o portalın yoluna gönderilen HttpOnly bir çerezde durur: görseller
 * (img) başlık gönderemez, anahtarı adrese koymak da onu günlüklere ve yönlendirmelere sızdırır.
 */
const COOKIE = 'bellek_portal';

function key(req: Request): string | undefined {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const text = part.trim();
    if (text.startsWith(`${COOKIE}=`)) return decodeURIComponent(text.slice(COOKIE.length + 1)) || undefined;
  }
  return undefined;
}

function secure(req: Request): string {
  return req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
}
const param = (req: Request, name: string) => String(req.params[name] ?? '');

function sendAsset(res: Response, assetId: string): void {
  const row = getAssetRow(assetId);
  if (!row) throw new NotFound('Dosya bulunamadı.');
  res.sendFile(String(row.path), {
    root: paths.media,
    dotfiles: 'allow',
    headers: { 'Content-Type': String(row.mime), 'Cache-Control': 'private, max-age=600' },
  });
}

publicPortalRouter.post('/:token/giris', async (req, res) => {
  const token = param(req, 'token');
  const password = String((req.body as { password?: unknown })?.password ?? '');
  const session = await loginPortal(token, password, clientIp(req));
  res.setHeader('Set-Cookie', `${COOKIE}=${session}; Path=/api/portal/${token}; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}${secure(req)}`);
  res.json({ ok: true });
});

publicPortalRouter.get('/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(portalView(authorizePortal(param(req, 'token'), key(req))));
});

publicPortalRouter.post('/:token/posts/:postId/karar', (req, res) => {
  const row = authorizePortal(param(req, 'token'), key(req));
  const before = portalPost(row, param(req, 'postId')).review;
  const post = decideFromPortal(row, param(req, 'postId'), req.body as { status?: string; reviewer?: string; comment?: string });
  if (post.review && (before?.status !== post.review.status || before?.comment !== post.review.comment)) {
    notifyReview(post.id, post.review);
    void triggerIntegrationEvent(post.review.status === 'approved' ? 'post.approved' : 'post.changes-requested', { review: post.review, post, brandName: null });
  }
  res.json(portalView(row));
});

publicPortalRouter.post('/:token/posts/:postId/yorum', (req, res) => {
  const row = authorizePortal(param(req, 'token'), key(req));
  const post = portalPost(row, param(req, 'postId'));
  const body = (req.body ?? {}) as { name?: unknown; body?: unknown };
  const name = String(body.name ?? '').trim();
  if (!name) throw new Invalid('Adınızı yazın; ekip kimin yazdığını görsün.');
  const comment = addClientComment(post.id, String(body.body ?? ''), name);
  // Gönderinin sorumlusuna, yoksa içerik hazırlayan herkese.
  notify(post.assigneeId ? [post.assigneeId] : recipients('content.edit'), {
    kind: 'review',
    title: `${comment.authorName} yorum yazdı: “${post.title || post.caption.slice(0, 50) || 'Adsız gönderi'}”`,
    body: comment.body.slice(0, 300),
    link: `/icerik/${post.id}`,
  });
  res.status(201).json(portalView(row));
});

publicPortalRouter.post('/:token/istek', (req, res) => {
  const row = authorizePortal(param(req, 'token'), key(req));
  const post = addPortalRequest(row, (req.body ?? {}) as Record<string, unknown>);
  const request = post.data.request!;
  notify(recipients('content.edit'), {
    kind: 'review',
    title: `${request.name} yeni bir istek gönderdi: “${request.title}”`,
    body: request.body.slice(0, 300),
    link: `/icerik/${post.id}`,
  });
  void triggerIntegrationEvent('post.created', { postId: post.id, post });
  res.status(201).json(portalView(row));
});

publicPortalRouter.get('/:token/media/:postId/:assetId', (req, res) => {
  const row = authorizePortal(param(req, 'token'), key(req));
  sendAsset(res, portalAsset(row, param(req, 'postId'), param(req, 'assetId')));
});

publicPortalRouter.get('/:token/logo', (req, res) => {
  const row = authorizePortal(param(req, 'token'), key(req));
  sendAsset(res, portalLogo(row));
});

// ───────────────────────── Ekip tarafı ─────────────────────────

portalAdminRouter.get('/:brandId', (req, res) => {
  res.json(getPortal(param(req, 'brandId')));
});

portalAdminRouter.post('/:brandId', need('content.edit'), (req, res) => {
  const existed = !!getPortal(param(req, 'brandId'));
  const portal = openPortal(param(req, 'brandId'));
  if (!existed) logActivity(actorOf(req), 'portal.open', 'Bir marka için müşteri portalı açtı.');
  res.status(existed ? 200 : 201).json(portal);
});

portalAdminRouter.patch('/:brandId', need('content.edit'), async (req, res) => {
  const body = (req.body ?? {}) as { password?: unknown; rotate?: unknown };
  let portal = getPortal(param(req, 'brandId'));
  if (!portal) throw new NotFound('Bu markanın portalı kapalı.');
  if (body.password !== undefined) {
    portal = await setPortalPassword(param(req, 'brandId'), typeof body.password === 'string' && body.password ? body.password : null);
  }
  if (body.rotate === true) {
    portal = rotatePortal(param(req, 'brandId'));
    logActivity(actorOf(req), 'portal.rotate', 'Müşteri portalının bağlantısını yeniledi; eski bağlantı artık açılmıyor.');
  }
  res.json(portal);
});

portalAdminRouter.delete('/:brandId', need('content.edit'), (req, res) => {
  closePortal(param(req, 'brandId'));
  logActivity(actorOf(req), 'portal.close', 'Bir markanın müşteri portalını kapattı.');
  res.json(null);
});

/** Gönderi altındaki müşteri yazışması (ekip görür, yanıtlar). */
export const clientCommentsRouter = Router({ mergeParams: true });

clientCommentsRouter.get('/', (req, res) => {
  const post = getPost(param(req, 'id'));
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  res.json(listClientComments(post.id));
});

clientCommentsRouter.post('/', need('content.edit'), (req, res) => {
  const post = getPost(param(req, 'id'));
  if (!post || post.deletedAt) throw new NotFound('Gönderi bulunamadı.');
  addClientComment(post.id, String((req.body as { body?: unknown })?.body ?? ''));
  res.status(201).json(listClientComments(post.id));
});
