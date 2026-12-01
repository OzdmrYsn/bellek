import { Router } from 'express';
import { actorOf, need } from '../middleware/auth.ts';
import { Invalid } from '../repo/entities.ts';
import { clearRead, listNotifications, markRead, mutedKinds, sendWeeklyDigest, setMutedKinds } from '../notifications.ts';

/** `/api/notifications`: oturumdaki üyenin kendi bildirimleri. */
export const notificationsRouter = Router();

notificationsRouter.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(listNotifications(actorOf(req).id));
});

notificationsRouter.post('/read', (req, res) => {
  const ids = (req.body as { ids?: unknown })?.ids;
  const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string').slice(0, 500) : undefined;
  markRead(actorOf(req).id, list);
  res.json(listNotifications(actorOf(req).id));
});

/** Haftalık özeti beklemeden şimdi gönderir (sınamak ya da elle hatırlatmak için). */
notificationsRouter.post('/digest', need('settings.manage'), (req, res) => {
  res.json({ sent: sendWeeklyDigest(true), ...listNotifications(actorOf(req).id) });
});

notificationsRouter.post('/clear', (req, res) => {
  clearRead(actorOf(req).id);
  res.json(listNotifications(actorOf(req).id));
});

/** Üyenin kapattığı bildirim türleri; güvenlik ve yeni cihaz uyarıları listeye girmez. */
notificationsRouter.get('/prefs', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ muted: mutedKinds(actorOf(req).id) });
});

notificationsRouter.patch('/prefs', (req, res) => {
  const muted = (req.body as { muted?: unknown })?.muted;
  if (!Array.isArray(muted)) throw new Invalid('Kapatılacak bildirim türleri bir liste olmalı.');
  res.json({ muted: setMutedKinds(actorOf(req).id, muted) });
});
