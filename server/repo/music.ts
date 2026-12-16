import path from 'node:path';
import { paths } from '../config.ts';
import { get, type Row } from '../db.ts';

/** Müzik dosyaları medya klasöründe, music/ altında durur (yedeğe ve dışa aktarıma girer). */
export const musicFolder = () => path.join(paths.media, 'music');

/** Kitaplıktaki müziğin dosya yolu; kaldırılmışsa `null`. */
export function musicFile(id: string): string | null {
  const row = get<Row>(`SELECT file FROM music WHERE id = ? AND deleted_at IS NULL`, id);
  return row ? path.join(musicFolder(), String(row.file)) : null;
}
