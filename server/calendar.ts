import crypto from 'node:crypto';
import { getPlatform } from '../shared/platforms.ts';
import type { Post, PostStatus } from '../shared/types.ts';
import { listPosts } from './repo/content.ts';
import { readSetting, writeSetting } from './settings.ts';

// Planlanan gönderilerin takvim dosyası (iCalendar, RFC 5545). Abonelik bağlantısı
// tahmin edilemeyen bir belirteçle açılır; takvim uygulamaları çerez taşımadığı için
// hesap istemez. Bağlantı yenilenince eskisi hemen geçersiz olur.

const FEED_KEY = 'calendar_feed';

export interface CalendarFeed {
  token: string;
  createdAt: string;
  createdBy: string | null;
}

export function calendarFeed(): CalendarFeed | null {
  return readSetting<CalendarFeed | null>(FEED_KEY, null);
}

export function rotateCalendarFeed(userId: string | null): CalendarFeed {
  const feed: CalendarFeed = { token: crypto.randomBytes(24).toString('base64url'), createdAt: new Date().toISOString(), createdBy: userId };
  writeSetting(FEED_KEY, feed);
  return feed;
}

export function disableCalendarFeed(): void {
  writeSetting(FEED_KEY, null);
}

/** Zamanlamaya dayanıklı karşılaştırma; belirteç sızdırılmasın. */
export function matchesFeedToken(token: string): boolean {
  const feed = calendarFeed();
  if (!feed || !token) return false;
  const a = crypto.createHash('sha256').update(token).digest();
  const b = crypto.createHash('sha256').update(feed.token).digest();
  return crypto.timingSafeEqual(a, b);
}

// ───────────────────────── iCalendar ─────────────────────────

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function stamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Satırlar 75 baytta katlanır; çok baytlı karakterler bölünmez. */
function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > (out.length ? 74 : 75)) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

const STATUS_LABEL: Record<PostStatus, string> = { idea: 'Fikir', draft: 'Taslak', scheduled: 'Planlandı', published: 'Yayınlandı' };

function eventFor(post: Post, base: string, now: string): string[] {
  const platform = getPlatform(post.platform);
  const start = post.scheduledAt!;
  const end = new Date(new Date(start).getTime() + 30 * 60000).toISOString();
  const title = post.title || post.caption.replace(/\s+/g, ' ').slice(0, 60) || 'Adsız gönderi';
  const description = [
    `${platform.label} · ${STATUS_LABEL[post.status]}`,
    '',
    post.caption,
    post.hashtags.length ? `\n${post.hashtags.join(' ')}` : '',
    base ? `\nBellek'te aç: ${base}/icerik/${post.id}` : '',
  ].join('\n').trim();
  return [
    'BEGIN:VEVENT',
    `UID:${post.id}@bellek`,
    `DTSTAMP:${stamp(now)}`,
    `LAST-MODIFIED:${stamp(post.updatedAt)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(`${post.status === 'published' ? '✓ ' : ''}[${platform.label}] ${title}`)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `CATEGORIES:${escapeText(platform.label)}`,
    `STATUS:${post.status === 'idea' || post.status === 'draft' ? 'TENTATIVE' : 'CONFIRMED'}`,
    ...(base ? [`URL:${base}/icerik/${post.id}`] : []),
    // Yayın zamanından 15 dakika önce hatırlat (yalnızca planlanmışlar için).
    ...(post.status === 'scheduled'
      ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(`Yayın zamanı: ${title}`)}`, 'TRIGGER:-PT15M', 'END:VALARM']
      : []),
    'END:VEVENT',
  ];
}

/** Tarihi verilmiş, silinmemiş gönderilerin takvimi. `base` verilirse olaylar Bellek'e bağlanır. */
export function buildCalendar(input: { teamName: string; base: string; brandId?: string }): string {
  const now = new Date().toISOString();
  const posts = listPosts({ brandId: input.brandId }).filter((post) => post.scheduledAt && !post.deletedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bellek//Icerik Takvimi//TR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(`${input.teamName} · İçerik takvimi`)}`,
    'X-WR-CALDESC:Bellek\'te planlanan sosyal medya gönderileri',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...posts.flatMap((post) => eventFor(post, input.base, now)),
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
