import { Router } from 'express';
import { need } from '../middleware/auth.ts';
import {
  addToCollection, createCollection, deleteCollection, getCollection, listCollections, removeFromCollection, updateCollection,
} from '../repo/collections.ts';
import { NotFound } from '../repo/entities.ts';

/** `/api/collections`: kütüphane koleksiyonları. Herkes görür; kütüphaneyi düzenleyebilen yönetir. */
export const collectionsRouter = Router();

collectionsRouter.get('/', (_req, res) => {
  res.json(listCollections());
});

collectionsRouter.get('/:id', (req, res) => {
  const collection = getCollection(req.params.id);
  if (!collection) throw new NotFound('Koleksiyon bulunamadı.');
  res.json(collection);
});

collectionsRouter.post('/', need('library.edit'), (req, res) => {
  res.status(201).json(createCollection(req.body ?? {}));
});

collectionsRouter.patch('/:id', need('library.edit'), (req, res) => {
  res.json(updateCollection(req.params.id, req.body ?? {}));
});

collectionsRouter.delete('/:id', need('library.edit'), (req, res) => {
  deleteCollection(req.params.id);
  res.json({ ok: true });
});

collectionsRouter.post('/:id/assets', need('library.edit'), (req, res) => {
  res.json(addToCollection(req.params.id, (req.body as { assetIds?: unknown })?.assetIds));
});

collectionsRouter.post('/:id/assets/remove', need('library.edit'), (req, res) => {
  res.json(removeFromCollection(req.params.id, (req.body as { assetIds?: unknown })?.assetIds));
});
