import { Router } from 'express';
import { isIntegrationEvent } from '../../shared/integrations.ts';
import type { IntegrationConfig, IntegrationInput, IntegrationPatch, IntegrationStatus } from '../../shared/types.ts';
import {
  createIntegration,
  deleteIntegration,
  getIntegration,
  listDeliveries,
  listIntegrations,
  testIntegration,
  triggerIntegrationEvent,
  updateIntegration,
} from '../integrations.ts';
import { actorOf } from '../middleware/auth.ts';
import { Invalid, NotFound } from '../repo/entities.ts';
import { logActivity } from '../repo/teams.ts';

export const integrationsRouter = Router();

const MASK = '••••';

/** Gizli anahtar bir kez yazılır, geri okunmaz. */
function masked<T extends { config: { secret?: string } }>(integration: T): T {
  return integration.config.secret ? { ...integration, config: { ...integration.config, secret: MASK } } : integration;
}

function cleanUrl(value: unknown): string {
  const text = String(value ?? '').trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Invalid('Geçerli bir webhook adresi yazın (https://… ile başlayan).');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Invalid('Webhook adresi http:// ya da https:// ile başlamalı.');
  if (url.username || url.password) throw new Invalid('Adrese kullanıcı adı ya da şifre yazmayın; imza için gizli anahtarı kullanın.');
  return url.toString();
}

function cleanEvents(value: unknown): IntegrationConfig['events'] {
  const events = Array.isArray(value) ? [...new Set(value.filter(isIntegrationEvent))] : [];
  if (!events.length) throw new Invalid('En az bir olay seçin.');
  return events;
}

function cleanName(value: unknown): string {
  const name = String(value ?? '').trim().slice(0, 80);
  if (!name) throw new Invalid('Entegrasyona bir ad verin.');
  return name;
}

integrationsRouter.get('/', (_req, res) => {
  res.json(listIntegrations().map(masked));
});

integrationsRouter.post('/', (req, res) => {
  const body = (req.body ?? {}) as Partial<IntegrationInput>;
  if ((body.type ?? 'webhook') !== 'webhook') throw new Invalid('Şu anda yalnızca webhook entegrasyonu desteklenir.');
  const config = (body.config ?? {}) as Partial<IntegrationConfig>;
  const secret = typeof config.secret === 'string' && config.secret.trim() ? config.secret.trim().slice(0, 200) : undefined;
  const integration = createIntegration({
    type: 'webhook',
    name: cleanName(body.name),
    config: { url: cleanUrl(config.url), events: cleanEvents(config.events), ...(secret ? { secret } : {}) },
  });
  logActivity(actorOf(req), 'integration.add', `“${integration.name}” webhook'unu ekledi.`);
  res.status(201).json(masked(integration));
});

integrationsRouter.get('/:id', (req, res) => {
  const integration = getIntegration(req.params.id);
  if (!integration) throw new NotFound('Entegrasyon bulunamadı.');
  res.json(masked(integration));
});

integrationsRouter.get('/:id/deliveries', (req, res) => {
  if (!getIntegration(req.params.id)) throw new NotFound('Entegrasyon bulunamadı.');
  res.json(listDeliveries(req.params.id));
});

integrationsRouter.patch('/:id', (req, res) => {
  const body = (req.body ?? {}) as IntegrationPatch;
  const patch: IntegrationPatch = {};
  if (body.name !== undefined) patch.name = cleanName(body.name);
  if (body.status !== undefined) {
    const allowed: IntegrationStatus[] = ['active', 'inactive'];
    if (!allowed.includes(body.status)) throw new Invalid('Geçersiz durum.');
    patch.status = body.status;
  }
  if (body.config) {
    const config: Partial<IntegrationConfig> = {};
    if (body.config.url !== undefined) config.url = cleanUrl(body.config.url);
    if (body.config.events !== undefined) config.events = cleanEvents(body.config.events);
    // Maskelenmiş değer geri gönderilirse saklanan anahtar korunur; boş dize anahtarı kaldırır.
    if (body.config.secret !== undefined && body.config.secret !== MASK) {
      config.secret = String(body.config.secret).trim().slice(0, 200) || undefined;
    }
    patch.config = config;
  }
  const integration = updateIntegration(req.params.id, patch);
  if (!integration) throw new NotFound('Entegrasyon bulunamadı.');
  res.json(masked(integration));
});

integrationsRouter.delete('/:id', (req, res) => {
  const integration = getIntegration(req.params.id);
  if (!integration || !deleteIntegration(req.params.id)) throw new NotFound('Entegrasyon bulunamadı.');
  logActivity(actorOf(req), 'integration.remove', `“${integration.name}” webhook'unu kaldırdı.`);
  res.json({ ok: true });
});

integrationsRouter.post('/:id/test', async (req, res) => {
  if (!getIntegration(req.params.id)) throw new NotFound('Entegrasyon bulunamadı.');
  const result = await testIntegration(req.params.id);
  res.json(result.ok ? { ok: true } : { ok: false, error: result.error });
});

// Olayları elle tetikleme (geliştirme ve deneme amacıyla).
integrationsRouter.post('/trigger', (req, res) => {
  const body = (req.body ?? {}) as { event?: unknown; payload?: Record<string, unknown> };
  if (!isIntegrationEvent(body.event)) throw new Invalid('Geçersiz olay.');
  void triggerIntegrationEvent(body.event, body.payload ?? {});
  res.json({ ok: true, event: body.event });
});
