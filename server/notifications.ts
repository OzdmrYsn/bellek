import { cleanMuted, isMutable } from '../shared/notificationPrefs.ts';
import { can, type Permission } from '../shared/permissions.ts';
import { getPlatform } from '../shared/platforms.ts';
import { monthlyQuota, quotaProgress } from '../shared/quota.ts';
import { checkReadiness } from '../shared/readiness.ts';
import { monthKey as reportMonthKey, monthLabel, monthRange } from '../shared/report.ts';
import type { AppNotification, Job, NotificationKind, NotificationList, PostReview } from '../shared/types.ts';
import { all, get, newId, now, parseJson, run, type Row } from './db.ts';
import { describeDevice } from './auth.ts';
import { emit } from './events.ts';
import { triggerIntegrationEvent } from './integrations.ts';
import { competitorDigest } from './repo/competitors.ts';
import { getPost } from './repo/content.ts';
import { getSettings, memberLimit, monthSpend, onUsageLogged, readSetting, writeSetting } from './settings.ts';

// Kişiye özel bildirimler: müşteri kararı, yarıda kalan ya da biten uzun üretimler,
// bütçe eşikleri, yayın zamanı gelen gönderiler, takıma katılan üyeler. Her biri
// yalnızca alıcısının canlı bağlantısına gider (bkz. access.ts).

const KEEP_PER_USER = 300;
const KEEP_DAYS = 90;

function toNotification(row: Row): AppNotification {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    kind: row.kind as NotificationKind,
    title: String(row.title),
    body: String(row.body ?? ''),
    link: (row.link as string | null) ?? null,
    createdAt: String(row.created_at),
    readAt: (row.read_at as string | null) ?? null,
  };
}

export interface NotificationInput {
  kind: NotificationKind;
  title: string;
  body?: string;
  link?: string | null;
}

/** Üyenin kapattığı bildirim türleri. */
export function mutedKinds(userId: string): NotificationKind[] {
  return cleanMuted(parseJson<unknown>(get<Row>(`SELECT muted_notifications FROM users WHERE id = ?`, userId)?.muted_notifications, []));
}

export function setMutedKinds(userId: string, input: unknown): NotificationKind[] {
  const muted = cleanMuted(input);
  run(`UPDATE users SET muted_notifications = ?, updated_at = ? WHERE id = ?`, JSON.stringify(muted), now(), userId);
  return muted;
}

/** Bu türü kapatmış alıcılar; güvenlik ve giriş uyarıları için her zaman boş. */
function mutedAmong(userIds: string[], kind: NotificationKind): Set<string> {
  if (!userIds.length || !isMutable(kind)) return new Set();
  const marks = userIds.map(() => '?').join(',');
  return new Set(
    all<Row>(`SELECT id, muted_notifications FROM users WHERE id IN (${marks})`, ...userIds)
      .filter((row) => cleanMuted(parseJson<unknown>(row.muted_notifications, [])).includes(kind))
      .map((row) => String(row.id)),
  );
}

/**
 * Bildirimi her alıcıya bir kez yazar ve açık sekmelerine anında iletir. Türü kapatmış
 * olanlar atlanır; kaç kişiye ulaştığını döndürür.
 */
export function notify(userIds: Iterable<string | null | undefined>, input: NotificationInput): number {
  const stamp = now();
  const unique = [...new Set([...userIds].filter((id): id is string => !!id))];
  const muted = mutedAmong(unique, input.kind);
  let delivered = 0;
  for (const userId of unique) {
    if (muted.has(userId)) continue;
    delivered++;
    const id = newId('nt');
    run(
      `INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id, userId, input.kind, input.title.slice(0, 200), (input.body ?? '').slice(0, 600), input.link ?? null, stamp,
    );
    const row = get<Row>(`SELECT * FROM notifications WHERE id = ?`, id);
    if (row) emit({ type: 'notification.new', notification: toNotification(row) });
  }
  return delivered;
}

/** Etkin hesaplardan verilen yetkiye sahip olanlar; sahip her zaman dahildir. */
export function recipients(permission: Permission | null, except?: string | null): string[] {
  return all<Row>(`SELECT id, role, permissions FROM users WHERE disabled_at IS NULL`)
    .filter((row) => row.id !== except)
    .filter((row) => !permission || can({ role: String(row.role), permissions: parseJson<string[]>(row.permissions, []) }, permission))
    .map((row) => String(row.id));
}

export function listNotifications(userId: string, limit = 60): NotificationList {
  const items = all<Row>(
    `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`, userId, limit,
  ).map(toNotification);
  const unread = Number(get<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL`, userId)?.n ?? 0);
  return { items, unread };
}

/** `ids` verilmezse kullanıcının tüm bildirimleri okunmuş olur. */
export function markRead(userId: string, ids?: string[]): void {
  const stamp = now();
  if (ids?.length) {
    const marks = ids.map(() => '?').join(',');
    run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${marks})`, stamp, userId, ...ids);
  } else {
    run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, stamp, userId);
  }
  emit({ type: 'notification.read', userId });
}

export function clearRead(userId: string): void {
  run(`DELETE FROM notifications WHERE user_id = ? AND read_at IS NOT NULL`, userId);
  emit({ type: 'notification.read', userId });
}

/** Eski ve fazla bildirimleri siler; açılışta çalışır. */
export function pruneNotifications(): void {
  run(`DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?`, new Date(Date.now() - KEEP_DAYS * 86400000).toISOString());
  run(
    `DELETE FROM notifications WHERE id IN (
       SELECT id FROM (
         SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS n FROM notifications
       ) WHERE n > ?
     )`,
    KEEP_PER_USER,
  );
}

// ───────────────────────── Olaylar ─────────────────────────

/** Müşteri onay bağlantısından karar verdi: içerik hazırlayabilen herkese. */
export function notifyReview(postId: string, review: PostReview): void {
  const post = getPost(postId);
  if (!post) return;
  const name = post.title || post.caption.slice(0, 50) || 'Adsız gönderi';
  const who = review.reviewer ? `${review.reviewer}` : 'Müşteri';
  notify(recipients('content.edit'), {
    kind: 'review',
    title: review.status === 'approved' ? `${who} onayladı: “${name}”` : `${who} düzeltme istedi: “${name}”`,
    body: review.status === 'changes' ? review.comment : 'Gönderi yayına hazır.',
    link: `/icerik/${post.id}`,
  });
}

function jobLink(job: Job): string {
  if (job.conversationId) return `/c/${job.conversationId}`;
  if (job.postId) return `/icerik/${job.postId}`;
  return '/kutuphane';
}

/**
 * Üretim bitti ya da başarısız oldu. Sohbetteki görseller zaten gözün önünde
 * biter; yalnızca uzun süren videolar ve sohbet dışı işler için haber verilir.
 */
export function notifyJob(job: Job): void {
  if (!job.userId) return;
  const long = job.type === 'video';
  if (job.status === 'failed' && (long || !job.conversationId)) {
    notify([job.userId], {
      kind: 'job.failed',
      title: `${job.type === 'video' ? 'Video' : 'Görsel'} üretilemedi`,
      body: `${job.modelLabel}: ${job.error ?? 'Bilinmeyen hata.'}`,
      link: jobLink(job),
    });
  } else if (job.status === 'succeeded' && long) {
    notify([job.userId], {
      kind: 'job.done',
      title: job.input.op === 'montage' ? 'Montaj hazır' : 'Video hazır',
      body: (job.input.userPrompt ?? job.input.prompt ?? '').slice(0, 140),
      link: jobLink(job),
    });
  }
}

/** Yorumda anılanlara ve gönderiyi daha önce yorumlamış olanlara haber verir. */
export function notifyComment(postId: string, authorName: string, body: string, targets: { mentioned: string[]; following: string[] }): void {
  const post = getPost(postId);
  if (!post) return;
  const name = post.title || post.caption.slice(0, 50) || 'Adsız gönderi';
  const snippet = body.replace(/\s+/g, ' ').slice(0, 160);
  notify(targets.mentioned, { kind: 'comment', title: `${authorName} sizi andı: “${name}”`, body: snippet, link: `/icerik/${post.id}` });
  notify(targets.following, { kind: 'comment', title: `${authorName} yorum yazdı: “${name}”`, body: snippet, link: `/icerik/${post.id}` });
}

/** Bir gönderi birine atandığında ona haber verir (kendine atayan bildirim almaz). */
/** Gönderi ekip onayına gönderildi: onaylayabilen herkese (gönderen hariç). */
export function notifyApprovalRequest(postId: string, by: { id: string; name: string; email: string }, note: string): void {
  const post = getPost(postId);
  if (!post) return;
  const name = post.title || post.caption.slice(0, 50) || 'Adsız gönderi';
  notify(recipients('content.approve', by.id), {
    kind: 'approval',
    title: `${by.name || by.email} onayınızı istiyor: “${name}”`,
    body: note.trim() || 'Müşteriye gitmeden önce bir göz atın.',
    link: `/icerik/${post.id}`,
  });
}

/** Ekip onayında karar verildi: onaya gönderene ve sorumluya (karar veren hariç). */
export function notifyApproval(postId: string, decision: 'approved' | 'changes', by: { id: string; name: string; email: string }, note: string): void {
  const post = getPost(postId);
  if (!post) return;
  const name = post.title || post.caption.slice(0, 50) || 'Adsız gönderi';
  const targets = [post.approval?.requestedBy, post.assigneeId].filter((id): id is string => !!id && id !== by.id);
  notify(targets, {
    kind: 'approval',
    title: decision === 'approved' ? `${by.name || by.email} onayladı: “${name}”` : `${by.name || by.email} düzeltme istedi: “${name}”`,
    body: note.trim() || (decision === 'approved' ? 'Gönderi müşteriye gönderilmeye hazır.' : 'Düzeltip yeniden onaya gönderin.'),
    link: `/icerik/${post.id}`,
  });
}

export function notifyAssigned(postId: string, assigneeId: string, byName: string): void {
  const post = getPost(postId);
  if (!post) return;
  const name = post.title || post.caption.slice(0, 50) || 'Adsız gönderi';
  notify([assigneeId], {
    kind: 'assigned',
    title: `${byName} size bir gönderi atadı: “${name}”`,
    body: post.scheduledAt ? `Yayın tarihi: ${new Date(post.scheduledAt).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Henüz tarihi yok.',
    link: `/icerik/${post.id}`,
  });
}

export function notifyJoined(member: { id: string; name: string; email: string }): void {
  notify(recipients('team.manage', member.id), {
    kind: 'member.joined',
    title: `${member.name || member.email} takıma katıldı`,
    body: 'Davet bağlantısıyla giriş yaptı ve kendi şifresini belirledi.',
    link: '/ayarlar/takim',
  });
}

// ───────────────────────── Bütçe eşikleri ─────────────────────────

/** Yüksekten alçağa: tek seferde iki eşik birden geçilirse yalnızca yükseği duyurulur. */
const LEVELS = [1, 0.8] as const;

/** Geçilen en yüksek eşiği döndürür ve ondan küçükleri de duyurulmuş sayar. */
function crossed(spend: number, limit: number, prefix: string, sent: Set<string>): (typeof LEVELS)[number] | null {
  const level = LEVELS.find((item) => spend >= limit * item);
  if (level === undefined || sent.has(`${prefix}:${level}`)) return null;
  for (const item of LEVELS) if (item <= level) sent.add(`${prefix}:${item}`);
  return level;
}
const ALERTS_KEY = 'budget_alerts';

function monthKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Takımın ya da üyenin aylık harcaması %80'i ve sınırı geçtiğinde, ayda bir kez haber verir. */
export function checkBudgetAlerts(userId: string | null): void {
  const month = monthKey();
  const stored = readSetting<{ month: string; sent: string[] }>(ALERTS_KEY, { month, sent: [] });
  const sent = new Set(stored.month === month ? stored.sent : []);
  let changed = stored.month !== month;

  const teamLimit = getSettings().budget.monthlyLimit;
  if (teamLimit) {
    const spend = monthSpend().spend;
    // Sınır anahtarın parçasıdır: ay içinde sınır değişirse yeni eşikler yeniden duyurulur.
    const level = crossed(spend, teamLimit, `team:${teamLimit}`, sent);
    if (level) {
      changed = true;
      notify(recipients('usage.view'), {
        kind: 'budget',
        title: level === 1 ? 'Takımın aylık bütçesi doldu' : 'Takım aylık bütçenin %80’ine ulaştı',
        body: `Bu ay ${spend.toFixed(2)} $ harcandı; sınır ${teamLimit.toFixed(2)} $.${level === 1 ? ' Yeni üretimler sınır yükseltilene kadar başlamaz.' : ''}`,
        link: '/ayarlar/kullanim',
      });
    }
  }

  const personal = userId ? memberLimit(userId) : null;
  if (userId && personal) {
    const mine = monthSpend(userId).spend;
    const level = crossed(mine, personal, `user:${userId}:${personal}`, sent);
    if (level) {
      changed = true;
      notify([userId], {
        kind: 'budget',
        title: level === 1 ? 'Kişisel harcama sınırınız doldu' : 'Kişisel sınırınızın %80’ine ulaştınız',
        body: `Bu ay ${mine.toFixed(2)} $ harcadınız; sınırınız ${personal.toFixed(2)} $.${level === 1 ? ' Yeni üretim için yöneticinizden sınırı yükseltmesini isteyin.' : ''}`,
      });
    }
  }

  if (changed) writeSetting(ALERTS_KEY, { month, sent: [...sent] });
}

onUsageLogged((userId) => {
  try {
    checkBudgetAlerts(userId);
  } catch (error) {
    console.error('[bütçe uyarısı]', error);
  }
});

// ───────────────────────── Yayın zamanı ─────────────────────────

/** Bir günden eski kaçırılmış tarihler duyurulmaz; yalnızca işaretlenir (ör. uzun süre kapalı kalınca). */
const STALE_MS = 24 * 60 * 60 * 1000;
const DUE_INTERVAL = Number(process.env.BELLEK_DUE_INTERVAL_MS) || 30000;

/** Tarihi gelen "Planlandı" gönderileri bir kez duyurur ve `post.due` webhook'unu tetikler. */
export function announceDuePosts(): number {
  const rows = all<Row>(
    `SELECT id, scheduled_at FROM posts
      WHERE deleted_at IS NULL AND status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
        AND (due_announced IS NULL OR due_announced <> scheduled_at)`,
    now(),
  );
  let announced = 0;
  for (const row of rows) {
    run(`UPDATE posts SET due_announced = scheduled_at WHERE id = ?`, row.id);
    if (Date.now() - new Date(String(row.scheduled_at)).getTime() > STALE_MS) continue;
    const post = getPost(String(row.id));
    if (!post) continue;
    announced++;
    // Platformun reddedeceği bir şey varsa bildirim bunu söyler; otomatik paylaşım akışı da
    // `ready` alanına bakıp gönderiyi atlayabilir.
    const problems = checkReadiness(post).filter((item) => item.level === 'block').map((item) => item.text);
    notify(recipients('content.edit'), {
      kind: 'post.due',
      title: `Yayın zamanı: “${post.title || post.caption.slice(0, 50) || 'Adsız gönderi'}”`,
      body: problems.length
        ? `${getPlatform(post.platform).label} gönderisi paylaşılmayı bekliyor ama hazır değil: ${problems.join('; ')}. Önce bunları düzeltin.`
        : `${getPlatform(post.platform).label} gönderisi şimdi paylaşılmayı bekliyor. Metni kopyalayıp paylaşın, sonra durumunu “Yayınlandı” yapın.`,
      link: `/icerik/${post.id}`,
    });
    void triggerIntegrationEvent('post.due', { postId: post.id, post, ready: !problems.length, problems });
  }
  return announced;
}

let dueTimer: NodeJS.Timeout | null = null;

// ───────────────────────── Onay hatırlatması ─────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
const REMIND_AFTER = Number(process.env.BELLEK_REVIEW_REMIND_MS) || 3 * DAY_MS;
/** Bundan eski bekleyen onaylar (ör. güncellemeden önce unutulmuş bağlantılar) hatırlatılmaz, yalnızca işaretlenir. */
const REMIND_STALE = Math.max(14 * DAY_MS, REMIND_AFTER * 4);

function waited(createdAt: string): string {
  const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / DAY_MS);
  return days >= 1 ? `${days} gündür` : 'bir süredir';
}

/**
 * Müşteri onay bağlantısına belli bir süredir yanıt vermediyse içerik hazırlayanlara bir
 * kez haber verir. Kampanya bağlantısındaki gönderiler tek bildirimde toplanır.
 */
export function remindPendingReviews(): number {
  const now = Date.now();
  // Yalnızca gönderinin en son onay kaydı sayılır: ekip başka bir bağlantıdan gelmiş kararı
  // görüyorsa eski, bekleyen kayıt için hatırlatma gitmez.
  const rows = all<Row>(
    `SELECT r.token, r.post_id, r.created_at, r.campaign_token, p.title, p.caption, p.campaign_id
       FROM reviews r JOIN posts p ON p.id = r.post_id
      WHERE r.status = 'pending' AND r.reminded_at IS NULL
        AND p.deleted_at IS NULL AND p.status <> 'published'
        AND r.created_at = (SELECT MAX(r2.created_at) FROM reviews r2 WHERE r2.post_id = r.post_id)
      ORDER BY r.created_at`,
  );
  if (!rows.length) return 0;
  const age = (iso: string) => now - new Date(iso).getTime();

  // Kampanya bağlantısı bir bütün olarak değerlendirilir: en eski bekleyen gönderisi süreyi
  // doldurduysa bağlantıdaki bütün bekleyenler tek bildirimde sayılır ve birlikte işaretlenir.
  const singles = rows.filter((row) => !row.campaign_token && age(String(row.created_at)) >= REMIND_AFTER);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!row.campaign_token) continue;
    const list = groups.get(String(row.campaign_token)) ?? [];
    list.push(row);
    groups.set(String(row.campaign_token), list);
  }
  const campaigns = [...groups.values()].filter((list) => age(String(list[0].created_at)) >= REMIND_AFTER);
  const due = [...singles, ...campaigns.flat()];
  if (!due.length) return 0;

  const stamp = new Date(now).toISOString();
  for (const row of due) run(`UPDATE reviews SET reminded_at = ? WHERE token = ?`, stamp, row.token);
  const targets = recipients('content.edit');
  if (!targets.length) return 0;
  let sent = 0;
  for (const row of singles) {
    if (age(String(row.created_at)) > REMIND_STALE) continue;
    const name = String(row.title || String(row.caption).slice(0, 50) || 'Adsız gönderi');
    notify(targets, {
      kind: 'review.reminder',
      title: `Müşteri ${waited(String(row.created_at))} yanıt vermedi: “${name}”`,
      body: 'Onay bağlantısı hâlâ bekliyor. Müşteriye hatırlatabilir ya da bağlantıyı gönderinin sayfasından yeniden kopyalayabilirsiniz.',
      link: `/icerik/${row.post_id}`,
    });
    sent++;
  }
  for (const list of campaigns) {
    if (age(String(list[0].created_at)) > REMIND_STALE) continue;
    const campaign = list[0].campaign_id ? get<{ title: string }>(`SELECT title FROM campaigns WHERE id = ?`, list[0].campaign_id) : undefined;
    notify(targets, {
      kind: 'review.reminder',
      title: `Kampanya onayı ${waited(String(list[0].created_at))} bekliyor: “${campaign?.title ?? 'Kampanya'}”`,
      body: `${list.length} gönderi için müşteri henüz karar vermedi. Kampanya bağlantısını kampanyanın sayfasından yeniden kopyalayabilirsiniz.`,
      link: list[0].campaign_id ? `/icerik?kampanya=${list[0].campaign_id}` : '/icerik',
    });
    sent++;
  }
  return sent;
}

export function startDueScheduler(): void {
  if (dueTimer) return;
  const tick = () => {
    try {
      announceDuePosts();
    } catch (error) {
      console.error('[yayın zamanı]', error);
    }
    try {
      remindPendingReviews();
    } catch (error) {
      console.error('[onay hatırlatması]', error);
    }
    try {
      // Hiç hesap yokken (kurulumdan önce) özet işaretlenmez.
      if (recipients('content.edit').length) sendWeeklyDigest();
    } catch (error) {
      console.error('[haftalık özet]', error);
    }
    try {
      if (recipients('content.edit').length) announceMonthlyReports();
    } catch (error) {
      console.error('[aylık rapor]', error);
    }
  };
  tick();
  dueTimer = setInterval(tick, DUE_INTERVAL);
  dueTimer.unref();
}

// ───────────────────────── Aylık rapor ─────────────────────────

const REPORT_KEY = 'report_month';

/**
 * Ayın ilk denetiminde bir kez: geçen ay yayın yapmış markaların raporu hazır. Tek marka varsa
 * bildirim doğrudan o raporu açar; birden çoksa Sonuçlar'a götürür, markalar metinde sayılır.
 * Geçen ay yayın yoksa sessiz geçilir.
 */
export function announceMonthlyReports(date = new Date()): number {
  const month = reportMonthKey(new Date(date.getFullYear(), date.getMonth() - 1, 1));
  if (readSetting<string | null>(REPORT_KEY, null) === month) return 0;
  writeSetting(REPORT_KEY, month);
  const { start, end } = monthRange(month);
  const rows = all<Row>(
    `SELECT e.id, e.name, COUNT(*) AS n FROM posts p JOIN entities e ON e.id = p.brand_id
      WHERE p.deleted_at IS NULL AND e.deleted_at IS NULL AND p.status = 'published'
        AND COALESCE(p.scheduled_at, p.updated_at) >= ? AND COALESCE(p.scheduled_at, p.updated_at) < ?
      GROUP BY e.id ORDER BY n DESC, e.name`,
    start.toISOString(), end.toISOString(),
  );
  if (!rows.length) return 0;
  const names = rows.map((row) => String(row.name));
  return notify(recipients('content.edit'), {
    kind: 'report',
    title: `${monthLabel(month)} raporları hazır`,
    body: rows.length === 1
      ? `${names[0]} için geçen ayın yayınları, sonuçları ve bu ayın planı tek sayfada. Yazdırıp ya da PDF olarak müşterinize gönderebilirsiniz.`
      : `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` ve ${names.length - 5} marka daha` : ''}. Her markanın raporu marka sayfasında, “Müşteriyle paylaş” › “Aylık rapor”da.`,
    link: rows.length === 1 ? `/hafiza/${rows[0].id}/rapor?ay=${month}` : '/sonuclar',
  });
}

// ───────────────────────── Haftalık özet ─────────────────────────

const DIGEST_KEY = 'digest_week';
const DIGEST_HOUR = 9;

/** Haftanın pazartesisi (yerel saat), YYYY-MM-DD. */
export function weekKey(date: Date): string {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
}

/** Özet, haftanın ilk iş gününün sabahından sonraki ilk denetimde bir kez gider; hafta içi açılırsa yine o hafta gider. */
export function digestDue(date: Date, lastWeek: string | null): boolean {
  const week = weekKey(date);
  if (lastWeek === week) return false;
  const isMonday = date.getDay() === 1;
  return !isMonday || date.getHours() >= DIGEST_HOUR;
}

function titleOf(row: Row): string {
  return String(row.title || '').trim() || String(row.caption || '').replace(/\s+/g, ' ').slice(0, 40) || 'Adsız gönderi';
}

export interface Digest {
  planned: number;
  pending: number;
  changes: number;
  overdue: number;
  /** Bugünden pazara, planlı gönderisi olmayan günler (yerel YYYY-AA-GG). */
  emptyDays: string[];
  body: string;
}

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `from` gününden `end`e kadar (hariç) hiç gönderi planlanmamış günler; yerel saatle sayılır. */
export function emptyDays(scheduled: string[], from: Date, end: Date): Date[] {
  const busy = new Set(scheduled.map((iso) => localDay(new Date(iso))));
  const days: Date[] = [];
  for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day < end; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    if (!busy.has(localDay(day))) days.push(day);
  }
  return days;
}

function joinDays(days: Date[]): string {
  const names = days.map((day) => day.toLocaleDateString('tr-TR', { weekday: 'long' }));
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ve ${names[names.length - 1]}`;
}

/** Aylık paketi bu ay henüz dolmayan markalar. */
function quotaShort(date: Date): string | null {
  const month = reportMonthKey(date);
  const { start, end } = monthRange(month);
  const behind = all<Row>(`SELECT id, name, data FROM entities WHERE type = 'brand' AND deleted_at IS NULL ORDER BY name`).flatMap((brand) => {
    const quota = monthlyQuota(parseJson<{ monthlyPosts?: unknown }>(brand.data, {}));
    if (!quota) return [];
    const posts = all<Row>(
      `SELECT status, scheduled_at, updated_at FROM posts WHERE brand_id = ? AND deleted_at IS NULL AND COALESCE(scheduled_at, updated_at) >= ? AND COALESCE(scheduled_at, updated_at) < ?`,
      brand.id, start.toISOString(), end.toISOString(),
    ).map((row) => ({ status: String(row.status), scheduledAt: (row.scheduled_at as string | null) ?? null, updatedAt: String(row.updated_at) }));
    const { missing } = quotaProgress(posts, month, quota);
    return missing ? [`${brand.name} ${missing}`] : [];
  });
  return behind.length ? `Bu ayın paketinde eksik gönderi: ${behind.slice(0, 5).join(', ')}${behind.length > 5 ? ` ve ${behind.length - 5} marka daha` : ''}.` : null;
}

export function buildDigest(date = new Date()): Digest {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  const planned = all<Row>(
    `SELECT title, caption, scheduled_at FROM posts WHERE deleted_at IS NULL AND scheduled_at >= ? AND scheduled_at < ? AND status IN ('scheduled', 'draft', 'idea') ORDER BY scheduled_at`,
    start.toISOString(), end.toISOString(),
  );
  const reviewCount = (status: string) => Number(get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM posts p WHERE p.deleted_at IS NULL AND p.status <> 'published'
       AND (SELECT r.status FROM reviews r WHERE r.post_id = p.id ORDER BY r.created_at DESC LIMIT 1) = ?`,
    status,
  )?.n ?? 0);
  const pending = reviewCount('pending');
  const changes = reviewCount('changes');
  const overdue = Number(get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM posts WHERE deleted_at IS NULL AND status = 'scheduled' AND scheduled_at < ? AND scheduled_at >= ?`,
    date.toISOString(), new Date(date.getTime() - 14 * 86400000).toISOString(),
  )?.n ?? 0);

  const lines: string[] = [];
  // Hiç plan yoksa "boş günler" ayrıca sayılmaz; tek cümle yeter.
  const gaps = planned.length ? emptyDays(planned.map((row) => String(row.scheduled_at)), date, end) : [];
  if (planned.length) {
    const names = planned.slice(0, 3).map(titleOf).join(', ');
    lines.push(`Bu hafta ${planned.length} gönderi planlı: ${names}${planned.length > 3 ? '…' : ''}.`);
    if (gaps.length) lines.push(`${joinDays(gaps)} için henüz gönderi planlanmadı.`);
  } else {
    lines.push('Bu hafta için planlanmış gönderi yok.');
  }
  if (pending) lines.push(`${pending} gönderi müşteri onayı bekliyor.`);
  if (changes) lines.push(`${changes} gönderide düzeltme istendi.`);
  if (overdue) lines.push(`${overdue} gönderinin tarihi geçti ama “Yayınlandı” olarak işaretlenmedi.`);
  const short = quotaShort(date);
  if (short) lines.push(short);
  const rivals = competitorDigest(date);
  if (rivals) lines.push(rivals);
  return { planned: planned.length, pending, changes, overdue, emptyDays: gaps.map(localDay), body: lines.join(' ') };
}

/** Özeti içerik hazırlayan herkese gönderir; `force` yoksa haftada bir kez. */
export function sendWeeklyDigest(force = false, date = new Date()): number {
  const last = readSetting<string | null>(DIGEST_KEY, null);
  if (!force && !digestDue(date, last)) return 0;
  writeSetting(DIGEST_KEY, weekKey(date));
  // Takım bu hafta kurulduysa ilk özet gelecek haftaya kalır: kurulumun hemen ardından
  // “bu hafta planlanmış gönderi yok” demek bilgi değil, gürültüdür.
  const founded = get<{ at: string | null }>(`SELECT MIN(created_at) AS at FROM users`)?.at;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  if (!force && founded && new Date(founded) >= monday) return 0;
  const targets = recipients('content.edit');
  if (!targets.length) return 0;
  const digest = buildDigest(date);
  return notify(targets, { kind: 'digest', title: 'Haftanın özeti', body: digest.body, link: '/takvim' });
}

// ───────────────────────── Veri güvenliği ─────────────────────────

const SAFETY_KEY = 'safety_alerts';

export type SafetyTopic = 'backup' | 'mirror' | 'drive' | 'integrity';

const SAFETY_TEXT: Record<SafetyTopic, { problem: string; fixed: string; hint: string }> = {
  backup: {
    problem: 'Yedek alınamadı',
    fixed: 'Yedekler yeniden alınıyor',
    hint: 'Diskte yer olup olmadığını denetleyin; Ayarlar → Veri ve yedekleme’den elle yedek almayı deneyin.',
  },
  mirror: {
    problem: 'Ayna klasöre yazılamadı',
    fixed: 'Ayna klasör yeniden eşitleniyor',
    hint: 'Harici disk takılı mı, bulut klasörü erişilebilir mi? Ayarlar → Veri ve yedekleme’den klasörü denetleyin.',
  },
  drive: {
    problem: 'Google Drive’a yedeklenemedi',
    fixed: 'Google Drive yedeği yeniden alınıyor',
    hint: 'Ayarlar → Veri ve yedekleme’den “Şimdi Drive’a yedekle”yi deneyin; bağlantı koptuysa Entegrasyonlar’dan yeniden bağlayın.',
  },
  integrity: {
    problem: 'Veritabanı bütünlük denetimi başarısız',
    fixed: 'Veritabanı bütünlüğü yeniden sağlam',
    hint: 'Yeni bir şey silmeden önce Ayarlar → Veri ve yedekleme’den son sağlam yedeğe dönmeyi düşünün.',
  },
};

/**
 * Veri güvenliğiyle ilgili bir durumun son hâlini bildirir. Sorun ilk görüldüğünde ya da
 * değiştiğinde veriyi yönetebilenlere bir kez haber gider; düzelince “yeniden çalışıyor”
 * bildirimi gider. Aynı sorun her denemede tekrar tekrar duyurulmaz.
 */
export function reportSafety(topic: SafetyTopic, problem: string | null): void {
  const state = readSetting<Partial<Record<SafetyTopic, string>>>(SAFETY_KEY, {});
  const previous = state[topic] ?? null;
  // Yalnızca geçişler duyurulur (sağlam → sorunlu, sorunlu → sağlam). Hata metni her denemede
  // değişebilir (ör. dosya adı içerir); aynı sorun sürerken yeniden bildirim gitmez.
  if (!!previous === !!problem) {
    if (problem && previous !== problem) writeSetting(SAFETY_KEY, { ...state, [topic]: problem });
    return;
  }
  const text = SAFETY_TEXT[topic];
  const targets = recipients('data.manage');
  // Henüz hesap yoksa (kurulumdan önce) durum yazılmaz; ilk sahip açılınca yeniden duyurulur.
  if (!targets.length) return;
  if (problem) {
    notify(targets, { kind: 'safety', title: text.problem, body: `${problem} ${text.hint}`, link: '/ayarlar/veri' });
    state[topic] = problem;
  } else {
    notify(targets, { kind: 'safety', title: text.fixed, body: 'Sorun giderildi; verileriniz yeniden güvende.', link: '/ayarlar/veri' });
    delete state[topic];
  }
  writeSetting(SAFETY_KEY, state);
}

// ───────────────────────── Yeni cihazdan giriş ─────────────────────────

function sessionDevices(userId: string): string[] {
  return all<{ user_agent: string }>(`SELECT user_agent FROM sessions WHERE user_id = ?`, userId).map((row) => describeDevice(row.user_agent ?? ''));
}

const DEVICES_KEY = 'known_devices';
const DEVICES_KEEP = 20;

/**
 * Girişte cihazı (tarayıcı · işletim sistemi) hesabın bilinen cihazlarıyla karşılaştırır.
 * İlk giriş yalnızca kaydedilir; daha önce görülmemiş bir cihazda hesabın sahibine haber
 * gider ki tanımadığı bir giriş varsa oturumu kapatıp şifresini değiştirebilsin.
 */
export function noteLoginDevice(userId: string, device: string, ip: string): boolean {
  const all = readSetting<Record<string, string[]>>(DEVICES_KEY, {});
  // Bu özellikten önce açılmış oturumların cihazları da bilinen sayılır; böylece yükseltmeden
  // sonraki ilk yabancı giriş de fark edilir. (Çağrı yeni oturum açılmadan önce yapılır.)
  const known = all[userId] ?? [...new Set(sessionDevices(userId))];
  if (known.includes(device)) return false;
  all[userId] = [device, ...known].slice(0, DEVICES_KEEP);
  writeSetting(DEVICES_KEY, all);
  if (!known.length) return false;
  const when = new Date().toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  notify([userId], {
    kind: 'login',
    title: `Yeni bir cihazdan giriş: ${device}`,
    body: `${when}${ip ? ` · ${ip}` : ''}. Siz değilseniz Hesabım → Oturumlar’dan bu oturumu kapatın ve şifrenizi değiştirin.`,
    link: '/ayarlar/hesap',
  });
  return true;
}
