import { Router } from 'express';
import { Forbidden } from '../auth.ts';
import { triggerIntegrationEvent } from '../integrations.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { NotFound, getEntity } from '../repo/entities.ts';
import type { Actor } from '../repo/teams.ts';
import { deleteTemplate, getTemplate, listTemplates, postFromTemplate, renameTemplate, templateFromPost } from '../repo/templates.ts';

/** `/api/post-templates`: takımın ortak gönderi şablonları. Herkes görür; içerik hazırlayan kullanır ve kaydeder. */
export const templatesRouter = Router();

function assertOwn(actor: Actor, id: string): void {
  const template = getTemplate(id);
  if (!template) throw new NotFound('Şablon bulunamadı.');
  if (actor.role !== 'owner' && template.userId && template.userId !== actor.id) {
    throw new Forbidden('Bu şablonu başka bir üye kaydetti; yalnızca o üye ya da takım sahibi değiştirebilir.');
  }
}

templatesRouter.get('/', (_req, res) => {
  res.json(listTemplates());
});

templatesRouter.post('/', need('content.edit'), (req, res) => {
  const body = (req.body ?? {}) as { postId?: unknown; name?: unknown };
  if (typeof body.postId !== 'string') throw new NotFound('Şablon için bir gönderi seçin.');
  res.status(201).json(templateFromPost(body.postId, body.name));
});

templatesRouter.patch('/:id', need('content.edit'), (req, res) => {
  assertOwn(actorOf(req), req.params.id);
  res.json(renameTemplate(req.params.id, (req.body as { name?: unknown })?.name));
});

templatesRouter.delete('/:id', need('content.edit'), (req, res) => {
  assertOwn(actorOf(req), req.params.id);
  deleteTemplate(req.params.id);
  res.json({ ok: true });
});

templatesRouter.post('/:id/use', need('content.edit'), (req, res) => {
  const body = (req.body ?? {}) as { scheduledAt?: unknown; brandId?: unknown };
  // Boş marka "markasız" demektir; bilinmeyen bir marka kimliği yok sayılır.
  const brandId = typeof body.brandId === 'string' ? (body.brandId && getEntity(body.brandId) ? body.brandId : null) : undefined;
  const post = postFromTemplate(req.params.id, {
    scheduledAt: typeof body.scheduledAt === 'string' && body.scheduledAt ? body.scheduledAt : null,
    brandId,
  });
  void triggerIntegrationEvent('post.created', { postId: post.id, post });
  res.status(201).json(post);
});
