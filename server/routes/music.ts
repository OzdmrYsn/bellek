import { Router } from 'express';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import type { MusicTrack } from '../../shared/types.ts';
import { paths } from '../config.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, run, type Row } from '../db.ts';
import { probe } from '../media/video.ts';
import { actorOf, needAny } from '../middleware/auth.ts';
import { Invalid, NotFound } from '../repo/entities.ts';
import { musicFolder } from '../repo/music.ts';
import { logActivity } from '../repo/teams.ts';
import { FFPROBE } from '../storage.ts';

/*
  Montajlarda kullanılan fon müzikleri: takımın kendi yüklediği ses dosyaları. Kitaplıktaki
  görsellerden ayrı tutulur; dosyalar medya klasöründe, music/ altında durur ve yedeğe girer.
  Lisansı takımın sorumluluğundadır.
*/

export const musicRouter = Router();

const MAX_BYTES = 50 * 1024 * 1024;
const TYPES: Record<string, string> = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg' };

const upload = multer({ dest: paths.tmp, limits: { fileSize: MAX_BYTES, files: 1 } }).single('file');

function toTrack(row: Row): MusicTrack {
  return {
    id: String(row.id),
    name: String(row.name),
    duration: Number(row.duration),
    size: Number(row.size),
    url: `/api/music/${row.id}/dosya`,
    createdAt: String(row.created_at),
  };
}

musicRouter.get('/', (_req, res) => {
  res.json(all<Row>(`SELECT * FROM music WHERE deleted_at IS NULL ORDER BY created_at DESC`).map(toTrack));
});

musicRouter.post('/', needAny('studio.generate', 'library.edit'), upload, async (req, res) => {
  const file = req.file;
  if (!file) throw new Invalid('Bir ses dosyası seçin (MP3, M4A, WAV ya da OGG).');
  try {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = TYPES[ext];
    if (!mime) throw new Invalid('Bu dosya türü desteklenmiyor. MP3, M4A, AAC, WAV ya da OGG yükleyin.');
    if (!FFPROBE) throw new Invalid('Müzik eklemek için bu bilgisayarda ffmpeg kurulu olmalı.');
    const info = await probe(file.path);
    if (!info.audio || info.duration <= 0) throw new Invalid('Dosyada okunabilir bir ses bulunamadı.');
    const id = newId('mu');
    await fsp.mkdir(musicFolder(), { recursive: true });
    await fsp.copyFile(file.path, path.join(musicFolder(), `${id}${ext}`));
    const name = path.basename(file.originalname, ext).replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'Müzik';
    run(
      `INSERT INTO music (id, name, file, mime, size, duration, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id, name, `${id}${ext}`, mime, file.size, info.duration, currentUserId(), now(),
    );
    res.status(201).json(toTrack(get<Row>(`SELECT * FROM music WHERE id = ?`, id)!));
  } finally {
    await fsp.rm(file.path, { force: true });
  }
});

musicRouter.get('/:id/dosya', (req, res) => {
  const row = get<Row>(`SELECT * FROM music WHERE id = ? AND deleted_at IS NULL`, String(req.params.id));
  if (!row) throw new NotFound('Müzik bulunamadı.');
  res.sendFile(String(row.file), { root: musicFolder(), dotfiles: 'allow', headers: { 'Content-Type': String(row.mime), 'Cache-Control': 'private, max-age=3600' } });
});

musicRouter.delete('/:id', needAny('studio.generate', 'library.delete'), async (req, res) => {
  const row = get<Row>(`SELECT * FROM music WHERE id = ? AND deleted_at IS NULL`, String(req.params.id));
  if (!row) throw new NotFound('Müzik bulunamadı.');
  run(`DELETE FROM music WHERE id = ?`, row.id);
  await fsp.rm(path.join(musicFolder(), String(row.file)), { force: true });
  logActivity(actorOf(req), 'music.delete', `“${row.name}” müziğini kaldırdı.`);
  res.json({ ok: true });
});
