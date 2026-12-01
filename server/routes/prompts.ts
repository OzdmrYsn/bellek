import { Router } from 'express';
import { Forbidden } from '../auth.ts';
import { actorOf, need } from '../middleware/auth.ts';
import { createPrompt, deletePrompt, getPrompt, listPrompts, updatePrompt, usePrompt, type PromptInput } from '../repo/prompts.ts';
import { NotFound } from '../repo/entities.ts';
import type { Actor } from '../repo/teams.ts';

/** `/api/prompts`: takımın ortak istem kütüphanesi. Herkes görür; üretebilen ekler; sahibi ve takım sahibi değiştirir. */
export const promptsRouter = Router();

function assertOwnPrompt(actor: Actor, id: string): void {
  const prompt = getPrompt(id);
  if (!prompt) throw new NotFound('İstem bulunamadı.');
  if (actor.role !== 'owner' && prompt.userId && prompt.userId !== actor.id) {
    throw new Forbidden('Bu istemi başka bir üye kaydetti; yalnızca o üye ya da takım sahibi değiştirebilir.');
  }
}

promptsRouter.get('/', (_req, res) => {
  res.json(listPrompts());
});

promptsRouter.post('/', need('studio.generate'), (req, res) => {
  res.status(201).json(createPrompt((req.body ?? {}) as PromptInput));
});

promptsRouter.patch('/:id', need('studio.generate'), (req, res) => {
  assertOwnPrompt(actorOf(req), req.params.id);
  res.json(updatePrompt(req.params.id, (req.body ?? {}) as PromptInput));
});

promptsRouter.delete('/:id', need('studio.generate'), (req, res) => {
  assertOwnPrompt(actorOf(req), req.params.id);
  deletePrompt(req.params.id);
  res.json({ ok: true });
});

promptsRouter.post('/:id/use', need('studio.generate'), (req, res) => {
  res.json(usePrompt(req.params.id));
});
