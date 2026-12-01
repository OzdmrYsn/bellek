import { Router } from 'express';
import { Forbidden } from '../auth.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { NotFound } from '../repo/entities.ts';
import {
  createHashtagSet, deleteHashtagSet, getHashtagSet, listHashtagSets, updateHashtagSet, useHashtagSet, type HashtagSetInput,
} from '../repo/hashtagSets.ts';
import type { Actor } from '../repo/teams.ts';

/** `/api/hashtag-sets`: takımın ortak etiket setleri. Herkes görür; içerik hazırlayan ekler; kaydeden ve takım sahibi değiştirir. */
export const hashtagSetsRouter = Router();

function assertOwnSet(actor: Actor, id: string): void {
  const set = getHashtagSet(id);
  if (!set) throw new NotFound('Etiket seti bulunamadı.');
  if (actor.role !== 'owner' && set.userId && set.userId !== actor.id) {
    throw new Forbidden('Bu seti başka bir üye kaydetti; yalnızca o üye ya da takım sahibi değiştirebilir.');
  }
}

hashtagSetsRouter.get('/', (_req, res) => {
  res.json(listHashtagSets());
});

hashtagSetsRouter.post('/', need('content.edit'), (req, res) => {
  res.status(201).json(createHashtagSet((req.body ?? {}) as HashtagSetInput));
});

hashtagSetsRouter.patch('/:id', need('content.edit'), (req, res) => {
  assertOwnSet(actorOf(req), req.params.id);
  res.json(updateHashtagSet(req.params.id, (req.body ?? {}) as HashtagSetInput));
});

hashtagSetsRouter.delete('/:id', need('content.edit'), (req, res) => {
  assertOwnSet(actorOf(req), req.params.id);
  deleteHashtagSet(req.params.id);
  res.json({ ok: true });
});

hashtagSetsRouter.post('/:id/use', need('content.edit'), (req, res) => {
  res.json(useHashtagSet(req.params.id));
});
