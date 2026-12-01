import type { ChatMode, SavedPrompt } from '../../shared/types.ts';
import { currentUserId } from '../context.ts';
import { all, get, newId, now, run, type Row } from '../db.ts';
import { emit } from '../events.ts';
import { Invalid, NotFound } from './entities.ts';

const MODES: ChatMode[] = ['auto', 'text', 'image', 'video', 'post'];

function toPrompt(row: Row): SavedPrompt {
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    mode: MODES.includes(row.mode as ChatMode) ? (row.mode as ChatMode) : 'auto',
    userId: (row.user_id as string | null) ?? null,
    useCount: Number(row.use_count ?? 0),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface PromptInput {
  title?: unknown;
  body?: unknown;
  mode?: unknown;
}

function clean(input: PromptInput, base?: SavedPrompt): { title: string; body: string; mode: ChatMode } {
  const body = input.body !== undefined ? String(input.body).trim().slice(0, 8000) : base?.body ?? '';
  if (!body) throw new Invalid('Kaydedilecek bir istem yazın.');
  // Başlık verilmezse istemin ilk sözcükleri kullanılır.
  const fallback = body.replace(/\s+/g, ' ').slice(0, 60);
  const title = (input.title !== undefined ? String(input.title).trim().slice(0, 80) : base?.title) || fallback;
  const mode = input.mode !== undefined ? (MODES.includes(input.mode as ChatMode) ? (input.mode as ChatMode) : 'auto') : base?.mode ?? 'auto';
  return { title, body, mode };
}

/** Çok kullanılanlar önce; eşitse en son düzenlenen. */
export function listPrompts(): SavedPrompt[] {
  return all<Row>(`SELECT * FROM prompts ORDER BY use_count DESC, updated_at DESC LIMIT 500`).map(toPrompt);
}

export function getPrompt(id: string): SavedPrompt | undefined {
  const row = get<Row>(`SELECT * FROM prompts WHERE id = ?`, id);
  return row ? toPrompt(row) : undefined;
}

export function createPrompt(input: PromptInput): SavedPrompt {
  const { title, body, mode } = clean(input);
  const id = newId('pr');
  const stamp = now();
  run(
    `INSERT INTO prompts (id, title, body, mode, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, title, body, mode, currentUserId(), stamp, stamp,
  );
  emit({ type: 'prompts.changed' });
  return getPrompt(id)!;
}

export function updatePrompt(id: string, input: PromptInput): SavedPrompt {
  const current = getPrompt(id);
  if (!current) throw new NotFound('İstem bulunamadı.');
  const { title, body, mode } = clean(input, current);
  run(`UPDATE prompts SET title = ?, body = ?, mode = ?, updated_at = ? WHERE id = ?`, title, body, mode, now(), id);
  emit({ type: 'prompts.changed' });
  return getPrompt(id)!;
}

export function deletePrompt(id: string): void {
  if (!run(`DELETE FROM prompts WHERE id = ?`, id).changes) throw new NotFound('İstem bulunamadı.');
  emit({ type: 'prompts.changed' });
}

/** Kullanım sayacı listeyi sıralar; sık kullanılanlar üste çıkar. */
export function usePrompt(id: string): SavedPrompt {
  if (!run(`UPDATE prompts SET use_count = use_count + 1, last_used_at = ? WHERE id = ?`, now(), id).changes) {
    throw new NotFound('İstem bulunamadı.');
  }
  return getPrompt(id)!;
}
