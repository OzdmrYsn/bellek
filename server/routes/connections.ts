import { Router, type Request } from 'express';
import type { ConnectionsStatus } from '../../shared/types.ts';
import { actorOf, need, needAny } from '../middleware/auth.ts';
import { logActivity } from '../repo/teams.ts';
import { forgetDriveBackup } from '../driveBackup.ts';
import { configureDrive, disconnectDrive, driveAuthUrl, driveStatus, finishDriveAuth, uploadToDrive } from '../web/drive.ts';
import { connectInstagram, disconnectInstagram, instagramStatus } from '../web/instagram.ts';

export const connectionsRouter = Router();

/** Google Cloud'daki OAuth istemcisine kayıtlı olması gereken dönüş adresi. */
function redirectUri(req: Request): string {
  return `${req.protocol}://${req.get('host')}/api/connections/drive/callback`;
}

function status(req: Request): ConnectionsStatus {
  return { drive: driveStatus(redirectUri(req)), instagram: instagramStatus() };
}

connectionsRouter.get('/', need('settings.manage'), (req, res) => {
  res.json(status(req));
});

// ───────────────────────── Google Drive ─────────────────────────

connectionsRouter.put('/drive', need('settings.manage'), (req, res) => {
  configureDrive(req.body as { clientId?: string; clientSecret?: string });
  res.json(status(req));
});

connectionsRouter.post('/drive/connect', need('settings.manage'), (req, res) => {
  res.json({ url: driveAuthUrl(actorOf(req).id, redirectUri(req)) });
});

/** Google onay ekranından dönüş: tarayıcı buraya yönlenir, sonuç ayarlar sayfasında gösterilir. */
connectionsRouter.get('/drive/callback', need('settings.manage'), async (req, res) => {
  const back = '/ayarlar/entegrasyonlar';
  const code = String(req.query.code ?? '');
  const state = String(req.query.state ?? '');
  if (req.query.error || !code) {
    const reason = req.query.error === 'access_denied' ? 'İzin verilmedi.' : String(req.query.error ?? 'Google kod göndermedi.');
    return res.redirect(`${back}?drive=hata&neden=${encodeURIComponent(reason)}`);
  }
  try {
    await finishDriveAuth(state, code, actorOf(req).id);
    logActivity(actorOf(req), 'integration.add', 'Google Drive’ı bağladı.');
    res.redirect(`${back}?drive=bagli`);
  } catch (error) {
    res.redirect(`${back}?drive=hata&neden=${encodeURIComponent(error instanceof Error ? error.message : 'Bağlanamadı.')}`);
  }
});

connectionsRouter.delete('/drive', need('settings.manage'), async (req, res) => {
  await disconnectDrive();
  forgetDriveBackup();
  logActivity(actorOf(req), 'integration.remove', 'Google Drive bağlantısını kaldırdı.');
  res.json(status(req));
});

connectionsRouter.post('/drive/upload', needAny('library.edit', 'studio.generate', 'content.edit'), async (req, res) => {
  const body = req.body as { assetIds?: unknown; folder?: unknown };
  const ids = Array.isArray(body.assetIds) ? body.assetIds.map(String) : [];
  res.json(await uploadToDrive(ids, typeof body.folder === 'string' ? body.folder : 'Bellek'));
});

// ───────────────────────── Instagram ─────────────────────────

connectionsRouter.put('/instagram', need('settings.manage'), async (req, res) => {
  await connectInstagram(req.body as { token?: string; appId?: string; appSecret?: string });
  logActivity(actorOf(req), 'integration.add', 'Instagram’ı bağladı.');
  res.json(status(req));
});

connectionsRouter.delete('/instagram', need('settings.manage'), (req, res) => {
  disconnectInstagram();
  logActivity(actorOf(req), 'integration.remove', 'Instagram bağlantısını kaldırdı.');
  res.json(status(req));
});
