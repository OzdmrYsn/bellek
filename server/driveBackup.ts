import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DriveBackupCopy, DriveBackupStatus } from '../shared/types.ts';
import { DRIVE_BACKUP_KEY, stamp, swapDatabase } from './backup.ts';
import { paths } from './config.ts';
import { snapshotTo } from './db.ts';
import { reportSafety } from './notifications.ts';
import { Invalid } from './repo/entities.ts';
import { readSetting, writeSetting } from './settings.ts';
import { deleteDriveFile, downloadDriveFile, driveConnected, ensureFolder, listDriveFolder, uploadFile } from './web/drive.ts';

/*
  Drive'a otomatik yedek: günde bir kez veritabanının anlık kopyası ve Drive'da henüz olmayan
  medya dosyaları "Bellek Yedek" klasörüne gider. Medya dosyaları değişmez ve adları içeriğinden
  gelir; bu yüzden her biri bir kez yüklenir, yarıda kalan yükleme kaldığı dosyadan sürer.
  Önce medya, en son veritabanı yüklenir. API anahtarları yedeğe girmez.
*/

const DB_FOLDER = 'Bellek Yedek/veritabani';
const MEDIA_FOLDER = 'Bellek Yedek/medya';
const KEEP = 30;
const HOUR = 3600000;
const DB_NAME = /^bellek-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.db$/;
// Drive'da tek klasörde durur; alt klasör adı "__" ile dosya adına yazılır. Yalnızca bu adlar geri alınır.
const MEDIA_NAME = /^(?:[0-9a-f]{2}__[0-9a-f]{64}\.[a-z0-9]{2,5}|music__mu_[a-z0-9]+\.[a-z0-9]{2,5})$/;

export interface DriveBackupState {
  enabled: boolean;
  /** Son başarılı yedek. */
  at: string | null;
  attemptAt: string | null;
  error: string | null;
}

let running: DriveBackupStatus['running'] = null;
let restoreError: string | null = null;

function state(): DriveBackupState {
  return { enabled: false, at: null, attemptAt: null, error: null, ...readSetting<Partial<DriveBackupState>>(DRIVE_BACKUP_KEY, {}) };
}

function save(patch: Partial<DriveBackupState>): void {
  writeSetting(DRIVE_BACKUP_KEY, { ...state(), ...patch });
}

export function driveBackupStatus(): DriveBackupStatus {
  const { enabled, at, error } = state();
  return { connected: driveConnected(), enabled, lastAt: at, error, running, restoreError };
}

/** Günde bir; başarısız denemeden sonra en erken bir saat sonra yeniden. */
export function driveBackupDue(current: DriveBackupState, nowMs = Date.now()): boolean {
  if (!current.enabled) return false;
  const since = (iso: string | null) => (iso ? nowMs - new Date(iso).getTime() : Infinity);
  return since(current.at) >= 24 * HOUR && since(current.attemptAt) >= HOUR;
}

async function localMedia(): Promise<{ file: string; name: string }[]> {
  const out: { file: string; name: string }[] = [];
  for (const dir of await fsp.readdir(paths.media, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const entry of await fsp.readdir(path.join(paths.media, dir.name), { withFileTypes: true })) {
      const name = `${dir.name}__${entry.name}`;
      if (entry.isFile() && MEDIA_NAME.test(name)) out.push({ file: path.join(paths.media, dir.name, entry.name), name });
    }
  }
  return out;
}

async function backup(): Promise<void> {
  const name = `bellek-${stamp()}.db`;
  const snapshot = path.join(paths.tmp, `drive-${name}`);
  try {
    const mediaFolder = await ensureFolder(MEDIA_FOLDER);
    const dbFolder = await ensureFolder(DB_FOLDER);
    snapshotTo(snapshot);
    const there = new Set((await listDriveFolder(mediaFolder.id)).map((file) => file.name));
    const missing = (await localMedia()).filter((file) => !there.has(file.name));
    running = { kind: 'backup', done: 0, total: missing.length + 1 };
    let failed = 0;
    let streak = 0;
    let lastError = '';
    for (const item of missing) {
      try {
        await uploadFile(item.file, item.name, 'application/octet-stream', mediaFolder.id);
        streak = 0;
      } catch (error) {
        // Bu arada kalıcı silinen dosya sorun değildir.
        if (fs.existsSync(item.file)) {
          failed++;
          lastError = error instanceof Error ? error.message : String(error);
          // Arka arkaya hatalar dosyayla değil bağlantı ya da kotayla ilgilidir.
          if (++streak >= 3) throw error;
        }
      }
      running = { ...running, done: running.done + 1 };
    }
    await uploadFile(snapshot, name, 'application/octet-stream', dbFolder.id);
    const copies = (await listDriveFolder(dbFolder.id)).filter((file) => DB_NAME.test(file.name)).sort((a, b) => b.name.localeCompare(a.name));
    for (const old of copies.slice(KEEP)) await deleteDriveFile(old.id).catch(() => undefined);
    if (failed) throw new Invalid(`Veritabanı yedeklendi ama ${failed} medya dosyası yüklenemedi: ${lastError}`);
  } finally {
    await fsp.rm(snapshot, { force: true });
  }
}

/** Yedeği arka planda başlatır; ilk yedek medya boyutuna göre uzun sürebilir. */
export function startDriveBackup(): void {
  if (running) return;
  if (!driveConnected()) throw new Invalid('Önce Google Drive’ı bağlayın: Ayarlar › Entegrasyonlar.');
  void execute();
}

async function execute(): Promise<void> {
  running = { kind: 'backup', done: 0, total: 0 };
  save({ attemptAt: new Date().toISOString() });
  try {
    await backup();
    save({ at: new Date().toISOString(), error: null });
    reportSafety('drive', null);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[drive yedeği]', message);
    save({ error: message });
    const { at, enabled } = state();
    // Kısa internet kesintisi duyurulmaz; bağlantı koptuysa ya da iki gündür yedek yoksa haber verilir.
    if (enabled && (!driveConnected() || !at || Date.now() - new Date(at).getTime() > 48 * HOUR)) reportSafety('drive', message);
  } finally {
    running = null;
  }
}

export function setDriveBackup(enabled: boolean): void {
  if (enabled && !driveConnected()) throw new Invalid('Önce Google Drive’ı bağlayın: Ayarlar › Entegrasyonlar.');
  save(enabled ? { enabled } : { enabled, error: null });
  if (enabled) startDriveBackup();
}

export async function listDriveBackups(): Promise<DriveBackupCopy[]> {
  const folder = await ensureFolder(DB_FOLDER);
  return (await listDriveFolder(folder.id))
    .flatMap((file) => {
      const m = file.name.match(DB_NAME);
      if (!m) return [];
      const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
      return [{ id: file.id, createdAt: at.toISOString(), size: file.size }];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Drive'daki kopyaya döner: önce eksik medya iner, veritabanı ancak hepsi tamamsa değişir. */
export async function startDriveRestore(id: string): Promise<void> {
  if (running) throw new Invalid('Şu anda bir Drive işlemi sürüyor. Bitince yeniden deneyin.');
  running = { kind: 'restore', done: 0, total: 0 };
  restoreError = null;
  try {
    if (!(await listDriveBackups()).some((copy) => copy.id === id)) throw new Invalid('Yedek Drive’da bulunamadı.');
  } catch (error) {
    running = null;
    throw error;
  }
  void (async () => {
    const target = path.join(paths.tmp, `drive-geri-${stamp()}.db`);
    try {
      await downloadDriveFile(id, target);
      const folder = await ensureFolder(MEDIA_FOLDER);
      const missing = (await listDriveFolder(folder.id))
        .filter((file) => MEDIA_NAME.test(file.name))
        .map((file) => ({ id: file.id, file: path.join(paths.media, ...file.name.split('__')) }))
        .filter((item) => !fs.existsSync(item.file));
      running = { kind: 'restore', done: 0, total: missing.length + 1 };
      for (const item of missing) {
        await fsp.mkdir(path.dirname(item.file), { recursive: true });
        const part = `${item.file}.part`;
        try {
          const sha = await downloadDriveFile(item.id, part);
          const base = path.basename(item.file).split('.')[0];
          if (base.length === 64 && base !== sha) throw new Invalid('Drive’daki bir medya dosyası bozuk indi. Yeniden deneyin.');
          await fsp.rename(part, item.file);
        } finally {
          await fsp.rm(part, { force: true });
        }
        running = { ...running, done: running.done + 1 };
      }
      await swapDatabase(target, 'geri-yukleme-oncesi');
    } catch (error) {
      restoreError = error instanceof Error ? error.message : String(error);
      console.error('[drive yedeği] geri yüklenemedi:', restoreError);
    } finally {
      await fsp.rm(target, { force: true });
      running = null;
    }
  })();
}

export function startDriveBackupScheduler(): void {
  const tick = () => {
    if (!running && driveBackupDue(state())) void execute();
  };
  // Bilgisayar yeni açıldıysa ağın gelmesi beklenir.
  setTimeout(tick, 60000).unref();
  setInterval(tick, 10 * 60000).unref();
}

/** Yalnızca bağlantı bilerek kaldırıldığında: artık uyarı verilmesin. */
export function forgetDriveBackup(): void {
  save({ enabled: false, error: null });
}
