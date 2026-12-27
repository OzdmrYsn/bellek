import type { Post } from './types.ts';

/*
  En iyi paylaşım zamanı: markanın sonucu bilinen kendi gönderilerinden, haftanın günü ve üç
  saatlik dilim bazında. Az sayıdaki gönderiden kesin sonuç çıkmaz; dilimin ortalaması genel
  ortalamaya doğru çekilir ve en az iki gönderisi olmayan dilim önerilmez.
*/

export interface BestTime {
  /** 0 = pazartesi */
  weekday: number;
  hour: number;
  posts: number;
  /** Genel ortalamanın kaç katı (1,3 = %30 fazla). */
  lift: number;
}

export const BEST_TIME_MIN = 8;
const WEIGHT = 2;

export function bestTimes(posts: Post[], platform?: string): BestTime[] {
  const measured = posts.flatMap((post) => {
    const m = post.data.metrics;
    if (post.status !== 'published' || !post.scheduledAt || !m || (platform && post.platform !== platform)) return [];
    if (![m.likes, m.comments, m.saves, m.shares].some((value) => typeof value === 'number')) return [];
    return [{ at: new Date(post.scheduledAt), score: (m.likes ?? 0) + (m.comments ?? 0) + (m.saves ?? 0) + (m.shares ?? 0) }];
  });
  if (measured.length < BEST_TIME_MIN) return [];
  // Tek bir viral gönderi ortalamayı sürüklemesin: üst sınır, ortancanın dört katı.
  const sorted = measured.map((item) => item.score).sort((a, b) => a - b);
  const cap = Math.max(sorted[Math.floor(sorted.length / 2)] * 4, 1);
  const score = (value: number) => Math.min(value, cap);
  const mean = measured.reduce((sum, item) => sum + score(item.score), 0) / measured.length;
  if (mean <= 0) return [];
  const slots = new Map<string, { weekday: number; hours: number[]; total: number }>();
  for (const { at, score: value } of measured) {
    const weekday = (at.getDay() + 6) % 7;
    const id = `${weekday}-${Math.floor(at.getHours() / 3)}`;
    const slot = slots.get(id) ?? { weekday, hours: [], total: 0 };
    slot.hours.push(at.getHours());
    slot.total += score(value);
    slots.set(id, slot);
  }
  return [...slots.values()]
    .filter((slot) => slot.hours.length >= 2)
    .map((slot) => ({
      weekday: slot.weekday,
      hour: slot.hours.sort((a, b) => a - b)[Math.floor(slot.hours.length / 2)],
      posts: slot.hours.length,
      lift: (slot.total + mean * WEIGHT) / (slot.hours.length + WEIGHT) / mean,
    }))
    .filter((slot) => slot.lift >= 1.05)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, 3);
}

/** Bu zamanın `from`dan sonraki ilk karşılığı. */
export function nextOccurrence(slot: BestTime, from = new Date()): Date {
  const ahead = (slot.weekday - ((from.getDay() + 6) % 7) + 7) % 7;
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + ahead, slot.hour);
  return date > from ? date : new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7, slot.hour);
}
