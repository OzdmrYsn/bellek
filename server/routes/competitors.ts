import { Router, type Response } from 'express';
import { get, run, type Row } from '../db.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { competitorsView } from '../repo/competitors.ts';
import { NotFound } from '../repo/entities.ts';
import { logActivity } from '../repo/teams.ts';
import { addCompetitor, refreshCompetitors } from '../web/competitors.ts';

export const competitorsRouter = Router();

competitorsRouter.get('/', (req, res) => {
  res.json(competitorsView(String(req.query.brand ?? '')));
});

competitorsRouter.post('/', need('memory.edit'), async (req, res) => {
  const body = (req.body ?? {}) as { brandId?: string; handle?: string };
  const brandId = String(body.brandId ?? '');
  await addCompetitor(brandId, String(body.handle ?? ''));
  res.status(201).json(competitorsView(brandId));
});

competitorsRouter.post('/refresh', need('memory.edit'), async (req, res) => {
  const brandId = String((req.body as { brandId?: string }).brandId ?? '');
  await refreshCompetitors(brandId);
  res.json(competitorsView(brandId));
});

competitorsRouter.delete('/:id', need('memory.edit'), (req, res) => {
  const row = get<Row>(`SELECT brand_id, username FROM competitors WHERE id = ?`, String(req.params.id));
  if (!row) throw new NotFound('Rakip bulunamadı.');
  run(`DELETE FROM competitors WHERE id = ?`, String(req.params.id));
  logActivity(actorOf(req), 'competitor.delete', `@${row.username} hesabını rakip takibinden çıkardı.`);
  res.json(competitorsView(String(row.brand_id)));
});

function picture(res: Response, data: unknown): void {
  if (!(data instanceof Uint8Array)) throw new NotFound('Görsel bulunamadı.');
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(Buffer.from(data));
}

competitorsRouter.get('/:id/avatar', (req, res) => {
  picture(res, get<Row>(`SELECT avatar FROM competitors WHERE id = ?`, String(req.params.id))?.avatar);
});

competitorsRouter.get('/:id/posts/:media/thumb', (req, res) => {
  picture(res, get<Row>(`SELECT thumb FROM competitor_posts WHERE competitor_id = ? AND media_id = ?`, String(req.params.id), String(req.params.media))?.thumb);
});
