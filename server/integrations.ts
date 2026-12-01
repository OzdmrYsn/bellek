import crypto from 'node:crypto';
import { get, now, run } from './db.ts';
import { emit } from './events.ts';
import type {
  Integration,
  IntegrationConfig,
  IntegrationDelivery,
  IntegrationEvent,
  IntegrationInput,
  IntegrationPatch,
} from '../shared/types.ts';

const SETTINGS_KEY = 'integrations';
const LOG_KEY = 'integration_log';
const LOG_KEEP = 200;

// ───────────────────────── Saklama ─────────────────────────

function readStored(): Integration[] {
  const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, SETTINGS_KEY);
  if (!row) return [];
  try {
    return JSON.parse(row.value) as Integration[];
  } catch {
    return [];
  }
}

function writeStored(list: Integration[]): void {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    SETTINGS_KEY,
    JSON.stringify(list),
  );
}

// ───────────────────────── Gönderim günlüğü ─────────────────────────

function readLog(): IntegrationDelivery[] {
  const row = get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, LOG_KEY);
  if (!row) return [];
  try {
    return JSON.parse(row.value) as IntegrationDelivery[];
  } catch {
    return [];
  }
}

function appendLog(entry: IntegrationDelivery): void {
  const next = [entry, ...readLog()].slice(0, LOG_KEEP);
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    LOG_KEY,
    JSON.stringify(next),
  );
}

/** Bir entegrasyonun son gönderimleri, yeniden eskiye. */
export function listDeliveries(integrationId: string, limit = 20): IntegrationDelivery[] {
  return readLog().filter((entry) => entry.integrationId === integrationId).slice(0, limit);
}

// ───────────────────────── Webhook gönderme ─────────────────────────

function signPayload(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

async function deliverWebhook(
  config: IntegrationConfig,
  event: IntegrationEvent,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; error: string | null }> {
  // Gizli anahtar gövdeye yazılmaz; yalnızca imzayı üretmekte kullanılır.
  const body = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Bellek/1.0 (webhook)',
    'X-Bellek-Event': event,
  };
  if (config.secret) headers['X-Bellek-Signature'] = `sha256=${signPayload(config.secret, body)}`;

  try {
    const response = await fetch(config.url, {
      method: 'POST',
      headers,
      body,
      // 10 saniye zaman aşımı
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) {
      return { ok: true, error: null };
    }
    return { ok: false, error: `Karşı taraf ${response.status} döndü${response.status === 404 ? ' (adres bulunamadı)' : response.status === 401 || response.status === 403 ? ' (izin verilmedi)' : ''}.` };
  } catch (error) {
    return { ok: false, error: describeFailure(error) };
  }
}

/** Ağ hatalarını kullanıcının anlayacağı dile çevirir. */
function describeFailure(error: unknown): string {
  const anyError = error as { name?: string; message?: string; cause?: { code?: string } };
  if (anyError?.name === 'TimeoutError' || anyError?.name === 'AbortError') return '10 saniye içinde yanıt gelmedi.';
  switch (anyError?.cause?.code) {
    case 'ECONNREFUSED':
      return 'Bağlantı reddedildi; adreste çalışan bir sunucu yok gibi görünüyor.';
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Alan adı bulunamadı; adresi ya da internet bağlantısını denetleyin.';
    case 'ECONNRESET':
      return 'Bağlantı karşı tarafça kesildi.';
    case 'CERT_HAS_EXPIRED':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return 'Karşı tarafın HTTPS sertifikası doğrulanamadı.';
  }
  return anyError?.message && anyError.message !== 'fetch failed' ? anyError.message : 'Webhook gönderilemedi.';
}

// ───────────────────────── Olay yönlendirme ─────────────────────────

/**
 * Belirli bir olaya abone olan aktif webhook entegrasyonlarını tetikler.
 * Gönderim arka planda yapılır; hata durumunda entegrasyonun lastError güncellenir.
 */
export async function triggerIntegrationEvent(
  event: IntegrationEvent,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!readStored().some((i) => i.status !== 'inactive' && i.config.events.includes(event))) return;

  // Otomatik kaydedilen düzenlemeler saniyede birkaç güncelleme üretir; aynı kayıt için
  // yalnızca son hâl, düzenleme durduktan sonra bir kez gönderilir.
  const key = COALESCE[event]?.(payload);
  if (key) {
    const id = `${event}:${key}`;
    clearTimeout(pending.get(id)?.timer);
    pending.set(id, { event, payload, subject: key, timer: setTimeout(() => void flushOne(id), COALESCE_MS).unref() });
    return;
  }
  // Aynı kayıt için bekleyen bir güncelleme varsa önce o gider: alıcılar olayları
  // gerçekleştikleri sırayla görür (ör. "güncellendi" asla "silindi"den sonra gelmez).
  const subject = (payload.postId ?? payload.entityId) as string | undefined;
  if (subject) {
    for (const [id, item] of [...pending]) if (item.subject === subject) await flushOne(id);
  }
  await deliverAll(event, payload);
}

async function flushOne(id: string): Promise<void> {
  const item = pending.get(id);
  if (!item) return;
  clearTimeout(item.timer);
  pending.delete(id);
  await deliverAll(item.event, item.payload);
}

/** Kapanırken bekleyen birleştirilmiş olayları hemen gönderir; yoksa sessizce kaybolurlardı. */
export async function flushPendingWebhooks(): Promise<void> {
  await Promise.all([...pending.keys()].map((id) => flushOne(id)));
}

/** Testler beklemesin diye ortam değişkeniyle kısaltılabilir. */
const COALESCE_MS = Number(process.env.BELLEK_WEBHOOK_COALESCE_MS) || 6000;
const COALESCE: Partial<Record<IntegrationEvent, (payload: Record<string, unknown>) => string | undefined>> = {
  'post.updated': (payload) => payload.postId as string | undefined,
  'entity.updated': (payload) => payload.entityId as string | undefined,
};
interface PendingDelivery {
  event: IntegrationEvent;
  payload: Record<string, unknown>;
  /** Olayın ait olduğu gönderi ya da hafıza kaydı. */
  subject: string;
  timer: NodeJS.Timeout;
}
const pending = new Map<string, PendingDelivery>();

async function deliverAll(event: IntegrationEvent, payload: Record<string, unknown>): Promise<void> {
  const integrations = readStored().filter(
    (i) => i.status !== 'inactive' && i.config.events.includes(event),
  );
  if (!integrations.length) return;

  const nowStamp = now();
  for (const integration of integrations) {
    const result = await deliverWebhook(integration.config, event, payload);
    appendLog({ integrationId: integration.id, event, status: result.ok ? 'sent' : 'failed', error: result.error, attemptedAt: now() });
    // Gönderim sürerken liste değişmiş olabilir; güncel hâli üzerinden yaz.
    writeStored(
      readStored().map((item) =>
        item.id === integration.id
          ? {
              ...item,
              status: result.ok ? 'active' : 'error',
              lastError: result.ok ? null : result.error,
              lastTriggeredAt: nowStamp,
              updatedAt: nowStamp,
            }
          : item,
      ),
    );
  }
  emit({ type: 'integration.changed' });
}

// ───────────────────────── CRUD ─────────────────────────

export function listIntegrations(): Integration[] {
  return readStored();
}

export function getIntegration(id: string): Integration | undefined {
  return readStored().find((i) => i.id === id);
}

export function createIntegration(input: IntegrationInput): Integration {
  const id = `int_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
  const stamp = now();
  const integration: Integration = {
    id,
    type: input.type,
    name: input.name.trim(),
    config: input.config,
    status: 'active',
    lastError: null,
    lastTriggeredAt: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const list = readStored();
  list.push(integration);
  writeStored(list);
  emit({ type: 'integration.changed' });
  return integration;
}

export function updateIntegration(id: string, patch: IntegrationPatch): Integration | undefined {
  const list = readStored();
  const index = list.findIndex((i) => i.id === id);
  if (index === -1) return undefined;
  const stamp = now();
  const next = {
    ...list[index],
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.config !== undefined ? { config: { ...list[index].config, ...patch.config } } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    updatedAt: stamp,
  };
  list[index] = next;
  writeStored(list);
  emit({ type: 'integration.changed' });
  return next;
}

export function deleteIntegration(id: string): boolean {
  const list = readStored();
  const filtered = list.filter((i) => i.id !== id);
  if (filtered.length === list.length) return false;
  writeStored(filtered);
  emit({ type: 'integration.changed' });
  return true;
}

/** Webhook'u test etmek için örnek bir olay gönderir. */
export async function testIntegration(id: string): Promise<{ ok: boolean; error: string | null }> {
  const integration = getIntegration(id);
  if (!integration) throw new Error('Entegrasyon bulunamadı.');
  if (integration.type !== 'webhook') throw new Error('Bu entegrasyon türü test edilemez.');

  const result = await deliverWebhook(
    integration.config,
    'post.created',
    { test: true, message: 'Bellek webhook testi' },
  );
  appendLog({ integrationId: id, event: 'post.created', status: result.ok ? 'sent' : 'failed', error: result.error, attemptedAt: now() });
  writeStored(
    readStored().map((item) =>
      item.id === id ? { ...item, status: item.status === 'inactive' ? 'inactive' : result.ok ? 'active' : 'error', lastError: result.ok ? null : result.error } : item,
    ),
  );
  emit({ type: 'integration.changed' });
  return result;
}