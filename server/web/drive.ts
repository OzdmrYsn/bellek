import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DriveStatus, DriveUpload } from '../../shared/types.ts';
import { Invalid } from '../repo/entities.ts';
import { getSecret, secretHint, setSecret } from '../secrets.ts';
import { assetFilePath, getAssetRow } from '../storage.ts';

/*
  Google Drive bağlantısı: takımın kendi Google Cloud OAuth istemcisiyle (istemci kimliği ve gizli
  anahtarı Ayarlar'dan girilir) yalnızca "drive.file" izni istenir. Bu izinle Bellek, Drive'da
  yalnızca kendi oluşturduğu klasör ve dosyaları görür; kullanıcının diğer dosyalarına erişemez.
*/

const AUTH_URL = process.env.BELLEK_GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.BELLEK_GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = (process.env.BELLEK_GOOGLE_API_URL || 'https://www.googleapis.com').replace(/\/+$/, '');
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
// Parça boyutu 256 KB'ın katı olmalı.
const CHUNK = 8 * 1024 * 1024;
export const DRIVE_MAX_FILES = 200;

const KEYS = { clientId: 'drive.clientId', clientSecret: 'drive.clientSecret', refresh: 'drive.refreshToken', account: 'drive.account' };

export function driveStatus(redirectUri: string): DriveStatus {
  const configured = !!getSecret(KEYS.clientId) && !!getSecret(KEYS.clientSecret);
  const connected = configured && !!getSecret(KEYS.refresh);
  return {
    configured,
    connected,
    account: connected ? getSecret(KEYS.account) || null : null,
    clientIdHint: secretHint(KEYS.clientId),
    redirectUri,
  };
}

export function driveConnected(): boolean {
  return !!getSecret(KEYS.clientId) && !!getSecret(KEYS.clientSecret) && !!getSecret(KEYS.refresh);
}

/** İstemci bilgileri değişirse eski bağlantı geçersiz olur. */
export function configureDrive(input: { clientId?: string; clientSecret?: string }): void {
  const clientId = String(input.clientId ?? '').trim();
  const clientSecret = String(input.clientSecret ?? '').trim();
  if (!clientId) throw new Invalid('OAuth istemci kimliğini yapıştırın.');
  if (!/\.apps\.googleusercontent\.com$/.test(clientId)) throw new Invalid('İstemci kimliği “….apps.googleusercontent.com” ile bitmeli.');
  if (!clientSecret && !getSecret(KEYS.clientSecret)) throw new Invalid('İstemci gizli anahtarını yapıştırın.');
  if (clientId !== getSecret(KEYS.clientId)) {
    setSecret(KEYS.refresh, '');
    setSecret(KEYS.account, '');
    accessToken = null;
  }
  setSecret(KEYS.clientId, clientId);
  if (clientSecret) setSecret(KEYS.clientSecret, clientSecret);
}

// ───────────────────────── OAuth ─────────────────────────

const pending = new Map<string, { userId: string; redirectUri: string; expires: number }>();

export function driveAuthUrl(userId: string, redirectUri: string): string {
  const clientId = getSecret(KEYS.clientId);
  if (!clientId || !getSecret(KEYS.clientSecret)) throw new Invalid('Önce OAuth istemci kimliğini ve gizli anahtarını kaydedin.');
  for (const [key, value] of pending) if (value.expires < Date.now()) pending.delete(key);
  const state = crypto.randomBytes(18).toString('base64url');
  pending.set(state, { userId, redirectUri, expires: Date.now() + 10 * 60 * 1000 });
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    // Yenileme anahtarı yalnızca onay ekranından sonra verilir; her bağlanışta istenir.
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString();
  return url.toString();
}

let accessToken: { value: string; expires: number } | null = null;

async function tokenRequest(params: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string }> {
  let response: Response;
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: getSecret(KEYS.clientId), client_secret: getSecret(KEYS.clientSecret), ...params }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Invalid('Google’a ulaşılamadı. İnternet bağlantısını kontrol edin.');
  }
  const body = (await response.json().catch(() => ({}))) as Awaited<ReturnType<typeof tokenRequest>>;
  if (!response.ok || body.error) {
    if (body.error === 'invalid_grant') {
      setSecret(KEYS.refresh, '');
      throw new Invalid('Google Drive bağlantısının süresi dolmuş ya da izni geri alınmış. Ayarlar › Entegrasyonlar’dan yeniden bağlayın.');
    }
    if (body.error === 'invalid_client') throw new Invalid('Google, OAuth istemci kimliğini ya da gizli anahtarını kabul etmedi.');
    throw new Invalid(`Google yanıtı: ${body.error_description || body.error || `HTTP ${response.status}`}`);
  }
  return body;
}

/** Google'dan dönen kodu yenileme anahtarına çevirir; bağlı hesabın e-postasını kaydeder. */
export async function finishDriveAuth(state: string, code: string, userId: string): Promise<void> {
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.expires < Date.now() || entry.userId !== userId) throw new Invalid('Bağlantı isteğinin süresi doldu. Yeniden “Bağla”ya basın.');
  const tokens = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: entry.redirectUri });
  if (!tokens.refresh_token) throw new Invalid('Google yenileme anahtarı vermedi. Bağlantıyı yeniden deneyin.');
  setSecret(KEYS.refresh, tokens.refresh_token);
  accessToken = tokens.access_token ? { value: tokens.access_token, expires: Date.now() + ((tokens.expires_in ?? 3600) - 60) * 1000 } : null;
  try {
    const about = await driveFetch<{ user?: { emailAddress?: string; displayName?: string } }>('/drive/v3/about?fields=user(emailAddress,displayName)');
    setSecret(KEYS.account, about.user?.emailAddress || about.user?.displayName || '');
  } catch {
    setSecret(KEYS.account, '');
  }
}

export async function disconnectDrive(): Promise<void> {
  const refresh = getSecret(KEYS.refresh);
  setSecret(KEYS.refresh, '');
  setSecret(KEYS.account, '');
  accessToken = null;
  if (refresh) {
    // İzni Google tarafında da geri al; başarısız olsa da yerel bağlantı kopmuştur.
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: 'POST', signal: AbortSignal.timeout(10000) }).catch(() => undefined);
  }
}

async function bearer(): Promise<string> {
  if (accessToken && accessToken.expires > Date.now()) return accessToken.value;
  const refresh = getSecret(KEYS.refresh);
  if (!refresh) throw new Invalid('Önce Google Drive’ı bağlayın: Ayarlar › Entegrasyonlar.');
  const tokens = await tokenRequest({ refresh_token: refresh, grant_type: 'refresh_token' });
  if (!tokens.access_token) throw new Invalid('Google erişim anahtarı vermedi.');
  accessToken = { value: tokens.access_token, expires: Date.now() + ((tokens.expires_in ?? 3600) - 60) * 1000 };
  return accessToken.value;
}

/** Ağ hatasını anlaşılır bir iletiye çevirir. */
async function reach(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Invalid('Google Drive’a ulaşılamadı. İnternet bağlantısını kontrol edin.');
  }
}

async function failure(response: Response, fallback: string): Promise<Invalid> {
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
  if (body.error?.errors?.some((item) => item.reason === 'storageQuotaExceeded')) return new Invalid('Google Drive’da yer kalmadı.');
  return new Invalid(`${fallback} (${body.error?.message || response.status}).`);
}

async function driveFetch<T>(pathAndQuery: string, init: RequestInit = {}): Promise<T> {
  const response = await reach(`${API}${pathAndQuery}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await bearer()}` },
    signal: AbortSignal.timeout(60000),
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) throw new Invalid(`Drive yanıtı: ${body.error?.message || `HTTP ${response.status}`}`);
  return body;
}

// ───────────────────────── Yükleme ─────────────────────────

function quote(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * "Acme Kahve / Aralık" gibi bir yolu Drive'da iç içe klasörler olarak bulur ya da açar.
 * Bellek yalnızca kendi açtığı klasörleri görür; aynı adlı başka bir klasöre dokunmaz.
 */
export async function ensureFolder(folderPath: string): Promise<{ id: string; webViewLink: string }> {
  const parts = folderPath.split('/').filter((part) => part.trim()).map(safeName).slice(0, 5);
  if (!parts.length) parts.push('Bellek');
  let parent = 'root';
  let folder = { id: '', webViewLink: '' };
  for (const name of parts) {
    const q = `mimeType='${FOLDER_MIME}' and name='${quote(name)}' and '${parent}' in parents and trashed=false`;
    const found = await driveFetch<{ files?: { id: string; webViewLink?: string }[] }>(
      `/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,webViewLink)', pageSize: '1' })}`,
    );
    const existing = found.files?.[0];
    const next = existing ?? (await driveFetch<{ id: string; webViewLink?: string }>('/drive/v3/files?fields=id,webViewLink', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    }));
    folder = { id: next.id, webViewLink: next.webViewLink ?? `https://drive.google.com/drive/folders/${next.id}` };
    parent = next.id;
  }
  return folder;
}

/** Sürdürülebilir yükleme: dosya 8 MB'lık parçalarla gider, büyük videolar belleği doldurmaz. */
export async function uploadFile(file: string, name: string, mime: string, folderId: string): Promise<void> {
  const size = (await fsp.stat(file)).size;
  const start = await reach(`${API}/upload/drive/v3/files?uploadType=resumable&fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await bearer()}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({ name, parents: [folderId] }),
    signal: AbortSignal.timeout(30000),
  });
  const location = start.headers.get('location');
  if (!start.ok || !location) throw await failure(start, 'Drive yüklemeyi başlatmadı');
  const handle = await fsp.open(file, 'r');
  try {
    let offset = 0;
    do {
      const length = Math.min(CHUNK, size - offset);
      const chunk = Buffer.alloc(length);
      await handle.read(chunk, 0, length, offset);
      const response = await reach(location, {
        method: 'PUT',
        headers: { 'Content-Range': size ? `bytes ${offset}-${offset + length - 1}/${size}` : 'bytes */0' },
        body: chunk,
        signal: AbortSignal.timeout(5 * 60 * 1000),
      });
      if (response.status === 308) {
        const range = response.headers.get('range');
        offset = range ? Number(range.split('-')[1]) + 1 : offset + length;
        continue;
      }
      if (!response.ok) throw await failure(response, 'Drive dosyayı kabul etmedi');
      return;
    } while (offset < size);
  } finally {
    await handle.close();
  }
}

/** Klasördeki dosyaların tümü (sayfa sayfa okunur). */
export async function listDriveFolder(folderId: string): Promise<{ id: string; name: string; size: number }[]> {
  const out: { id: string; name: string; size: number }[] = [];
  let pageToken = '';
  do {
    const page = await driveFetch<{ files?: { id: string; name: string; size?: string }[]; nextPageToken?: string }>(
      `/drive/v3/files?${new URLSearchParams({
        q: `'${folderId}' in parents and trashed=false`,
        fields: 'nextPageToken,files(id,name,size)',
        pageSize: '1000',
        ...(pageToken ? { pageToken } : {}),
      })}`,
    );
    out.push(...(page.files ?? []).map((file) => ({ id: file.id, name: file.name, size: Number(file.size ?? 0) })));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

export async function deleteDriveFile(id: string): Promise<void> {
  await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Dosyayı akıtarak indirir; içeriğin SHA-256 özetini döndürür. */
export async function downloadDriveFile(id: string, target: string): Promise<string> {
  const response = await reach(`${API}/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
    headers: { Authorization: `Bearer ${await bearer()}` },
    signal: AbortSignal.timeout(60 * 60 * 1000),
  });
  if (!response.ok || !response.body) throw await failure(response, 'Drive dosyayı vermedi');
  const hash = crypto.createHash('sha256');
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), meter, fs.createWriteStream(target));
  } catch {
    throw new Invalid('Drive’dan indirme yarıda kesildi.');
  }
  return hash.digest('hex');
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) || 'dosya';
}

/** Seçilen dosyaları Drive'daki klasöre (yoksa açılır) yükler. */
export async function uploadToDrive(assetIds: string[], folderName: string): Promise<DriveUpload> {
  const ids = [...new Set(assetIds.map(String))].slice(0, DRIVE_MAX_FILES);
  if (!ids.length) throw new Invalid('Gönderilecek dosya seçilmedi.');
  const folder = await ensureFolder(folderName || 'Bellek');
  const failed: DriveUpload['failed'] = [];
  const used = new Set<string>();
  let uploaded = 0;
  for (const id of ids) {
    const row = getAssetRow(id);
    if (!row || row.deleted_at) {
      failed.push({ assetId: id, error: 'Dosya bulunamadı.' });
      continue;
    }
    const ext = path.extname(String(row.path)) || '';
    const base = safeName(String(row.title || row.filename || id).replace(/\.[a-z0-9]{2,5}$/i, ''));
    // Aynı adlı iki dosya Drive'da karışmasın.
    let fileName = `${base}${ext}`;
    for (let n = 2; used.has(fileName.toLocaleLowerCase('tr-TR')); n++) fileName = `${base} (${n})${ext}`;
    used.add(fileName.toLocaleLowerCase('tr-TR'));
    try {
      await uploadFile(assetFilePath(row), fileName, String(row.mime || 'application/octet-stream'), folder.id);
      uploaded++;
    } catch (error) {
      failed.push({ assetId: id, error: error instanceof Error ? error.message : 'Yüklenemedi.' });
    }
  }
  return { uploaded, folderUrl: folder.webViewLink, failed };
}
