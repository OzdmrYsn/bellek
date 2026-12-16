import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bell, BellRing, CalendarClock, CalendarRange, CheckCheck, CircleCheck, Clapperboard, FileBarChart, Gauge, Hourglass, MessageCircle, MessageSquareQuote, MonitorSmartphone, Settings2, ShieldAlert, Stamp, UserCheck, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { AppNotification, NotificationKind, NotificationList } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt } from '../lib/store.ts';
import { IconButton, Spinner } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';

export function useNotifications() {
  return useQuery({ queryKey: keys.notifications, queryFn: () => api.get<NotificationList>('/api/notifications'), staleTime: 60_000 });
}

const ICONS: Record<NotificationKind, typeof Bell> = {
  review: MessageSquareQuote,
  'review.reminder': Hourglass,
  approval: Stamp,
  report: FileBarChart,
  'job.failed': AlertTriangle,
  'job.done': Clapperboard,
  budget: Gauge,
  'post.due': CalendarClock,
  'member.joined': UserPlus,
  comment: MessageCircle,
  digest: CalendarRange,
  safety: ShieldAlert,
  login: MonitorSmartphone,
  assigned: UserCheck,
};

const TONES: Partial<Record<NotificationKind, string>> = {
  'job.failed': 'bg-danger-soft text-danger',
  budget: 'bg-warn-soft text-warn',
  safety: 'bg-danger-soft text-danger',
  login: 'bg-warn-soft text-warn',
  'post.due': 'bg-accent-soft text-accent-text',
  'review.reminder': 'bg-warn-soft text-warn',
  'job.done': 'bg-ok-soft text-ok',
};

async function markRead(ids?: string[]): Promise<void> {
  const next = await attempt(() => api.post<NotificationList>('/api/notifications/read', ids ? { ids } : {}));
  if (next) queryClient.setQueryData(keys.notifications, next);
}

function desktopSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

function DesktopToggle() {
  const [permission, setPermission] = useState(() => (desktopSupported() ? Notification.permission : 'denied'));
  if (!desktopSupported() || permission === 'granted') return null;
  if (permission === 'denied') {
    return <p className="px-4 pb-3 text-[0.78rem] text-ink-3">Masaüstü bildirimleri tarayıcı ayarlarından kapatılmış.</p>;
  }
  return (
    <button
      type="button"
      className="mx-3 mb-3 flex items-center gap-2 rounded-lg bg-sunken px-3 py-2 text-left text-[0.82rem] text-ink-2 hover:text-ink"
      onClick={() => void Notification.requestPermission().then(setPermission)}
    >
      <BellRing className="h-4 w-4 flex-none" />
      Sekme arka plandayken de haber vermesi için masaüstü bildirimlerini açın.
    </button>
  );
}

function Row({ item, onOpen }: { item: AppNotification; onOpen: (item: AppNotification) => void }) {
  const Icon = item.kind === 'review' && item.title.includes('onayladı') ? CircleCheck : ICONS[item.kind] ?? Bell;
  const tone = item.kind === 'review' && item.title.includes('onayladı') ? 'bg-ok-soft text-ok' : TONES[item.kind] ?? 'bg-sunken text-ink-2';
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className={cx('flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-sunken', !item.readAt && 'bg-accent-soft/35')}
      >
        <span className={cx('mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-lg', tone)}>
          <Icon className="h-[15px] w-[15px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx('block text-[0.88rem] leading-snug', !item.readAt && 'font-semibold')}>{item.title}</span>
          {item.body && <span className="mt-0.5 line-clamp-2 block text-[0.82rem] leading-snug text-ink-2">{item.body}</span>}
          <span className="mt-1 block text-[0.74rem] text-ink-3" title={dateTime(item.createdAt)}>{timeAgo(item.createdAt)}</span>
        </span>
        {!item.readAt && <span className="mt-2 h-2 w-2 flex-none rounded-full bg-accent" aria-label="Okunmadı" />}
      </button>
    </li>
  );
}

/** Kenar çubuğundaki zil: okunmamış sayısı ve son bildirimler. */
export function NotificationBell({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const query = useNotifications();
  const navigate = useNavigate();
  const unread = query.data?.unread ?? 0;
  const items = query.data?.items ?? [];

  const open = (item: AppNotification, close: () => void) => {
    close();
    if (!item.readAt) void markRead([item.id]);
    if (item.link) navigate(item.link);
  };

  return (
    <Popover
      placement="bottom-start"
      className="w-[min(23rem,calc(100vw-1.5rem))] !p-0"
      trigger={(props) => (
        <span className="relative inline-flex">
          <IconButton label={unread ? `Bildirimler (${unread} okunmamış)` : 'Bildirimler'} size={size} {...props}>
            <Bell />
          </IconButton>
          {unread > 0 && (
            <span className="pointer-events-none absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[0.62rem] font-semibold text-on-accent tabular-nums">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </span>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-[0.92rem] font-semibold">Bildirimler</span>
            <span className="flex items-center gap-2">
              {unread > 0 && (
                <button type="button" className="flex items-center gap-1 text-[0.8rem] text-ink-3 hover:text-ink" onClick={() => void markRead()}>
                  <CheckCheck className="h-3.5 w-3.5" /> Tümünü okundu say
                </button>
              )}
              <IconButton
                label="Bildirim tercihleri"
                size="sm"
                onClick={() => {
                  close();
                  navigate('/ayarlar/hesap#bildirimler');
                }}
              >
                <Settings2 />
              </IconButton>
            </span>
          </div>
          {query.isLoading ? (
            <div className="grid h-24 place-items-center text-ink-3"><Spinner /></div>
          ) : !items.length ? (
            <div className="px-6 py-8 text-center">
              <Bell className="mx-auto h-6 w-6 text-ink-3" />
              <p className="mt-2 text-[0.88rem] font-medium">Henüz bildirim yok</p>
              <p className="mt-1 text-[0.8rem] leading-relaxed text-ink-3">
                Müşteri onayları, yayın zamanı gelen gönderiler, biten videolar ve bütçe uyarıları burada toplanır.
              </p>
            </div>
          ) : (
            <ul className="max-h-[min(28rem,70vh)] divide-y divide-line overflow-y-auto">
              {items.map((item) => (
                <Row key={item.id} item={item} onOpen={(target) => open(target, close)} />
              ))}
            </ul>
          )}
          {items.some((item) => item.readAt) && (
            <div className="border-t border-line px-4 py-2 text-right">
              <button
                type="button"
                className="text-[0.78rem] text-ink-3 hover:text-ink"
                onClick={() => void attempt(() => api.post<NotificationList>('/api/notifications/clear')).then((next) => next && queryClient.setQueryData(keys.notifications, next))}
              >
                Okunanları temizle
              </button>
            </div>
          )}
          <div className="pt-3 empty:hidden">
            <DesktopToggle />
          </div>
        </div>
      )}
    </Popover>
  );
}
