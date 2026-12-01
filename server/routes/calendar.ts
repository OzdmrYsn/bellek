import { Router, type Request } from 'express';
import { buildCalendar, calendarFeed, disableCalendarFeed, matchesFeedToken, rotateCalendarFeed } from '../calendar.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { NotFound } from '../repo/entities.ts';
import { logActivity, teamName } from '../repo/teams.ts';
import { query } from './library.ts';

/** Takvim uygulamalarının abone olduğu, hesapsız uç: yalnızca doğru belirteçle açılır. */
export const publicCalendarRouter = Router();
/** `/api/calendar`: oturum açmış üyeler için indirme ve abonelik yönetimi. */
export const calendarRouter = Router();

function baseUrl(req: Request): string {
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
  return req.headers.host ? `${proto}://${req.headers.host}` : '';
}

function sendCalendar(req: Request, res: import('express').Response, download: boolean): void {
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (download) res.setHeader('Content-Disposition', 'attachment; filename="bellek-takvim.ics"');
  res.send(buildCalendar({ teamName: teamName(), base: baseUrl(req), brandId: query(req, 'brand') || undefined }));
}

publicCalendarRouter.get('/:file', (req, res) => {
  const token = req.params.file.replace(/\.ics$/i, '');
  // Geçersiz belirteçte uçun varlığı belli edilmez.
  if (!matchesFeedToken(token)) throw new NotFound('Takvim bulunamadı.');
  sendCalendar(req, res, false);
});

calendarRouter.get('/export.ics', (req, res) => {
  sendCalendar(req, res, true);
});

function feedPayload(req: Request) {
  const feed = calendarFeed();
  return feed ? { url: `${baseUrl(req)}/api/calendar/abonelik/${feed.token}.ics`, createdAt: feed.createdAt } : { url: null, createdAt: null };
}

calendarRouter.get('/feed', need('content.edit'), (req, res) => {
  res.json(feedPayload(req));
});

/** Abonelik bağlantısı açar ya da yeniler; eski bağlantı hemen çalışmaz olur. */
calendarRouter.post('/feed', need('content.edit'), (req, res) => {
  const existed = !!calendarFeed();
  rotateCalendarFeed(actorOf(req).id);
  logActivity(actorOf(req), 'calendar.feed', existed ? 'Takvim abonelik bağlantısını yeniledi.' : 'Takvim abonelik bağlantısı açtı.');
  res.json(feedPayload(req));
});

calendarRouter.delete('/feed', need('content.edit'), (req, res) => {
  disableCalendarFeed();
  logActivity(actorOf(req), 'calendar.feed', 'Takvim abonelik bağlantısını kapattı.');
  res.json(feedPayload(req));
});
