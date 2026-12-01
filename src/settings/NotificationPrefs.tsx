import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { NOTIFICATION_PREFS } from '../../shared/notificationPrefs.ts';
import { can } from '../../shared/permissions.ts';
import type { NotificationKind } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useMe } from '../lib/auth.ts';
import { queryClient } from '../lib/queries.ts';
import { toast } from '../lib/store.ts';
import { Spinner, Switch } from '../ui/kit.tsx';

interface Prefs {
  muted: NotificationKind[];
}

const prefsKey = ['notification-prefs'] as const;

// Art arda açılıp kapatılan anahtarlar sırayla gönderilir; her istek o anki son listeyi taşır,
// böylece sunucuya en son ulaşan istek ekranda görüneni yazar.
let queue: Promise<unknown> = Promise.resolve();

function save(next: NotificationKind[]): void {
  queryClient.setQueryData<Prefs>(prefsKey, { muted: next });
  queue = queue.then(async () => {
    const latest = queryClient.getQueryData<Prefs>(prefsKey)?.muted ?? next;
    try {
      await api.patch<Prefs>('/api/notifications/prefs', { muted: latest });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Tercih kaydedilemedi.', 'error');
      void queryClient.invalidateQueries({ queryKey: prefsKey });
    }
  });
}

/**
 * Ayarlar › Hesabım › Bildirimler: üye hangi olaylarda zilde (ve sekme arka plandayken
 * masaüstünde) haber alacağını seçer. Yalnızca yetkisine göre ona ulaşabilecek türler listelenir.
 */
export function NotificationPrefs() {
  const me = useMe();
  const location = useLocation();
  const prefs = useQuery({ queryKey: prefsKey, queryFn: () => api.get<Prefs>('/api/notifications/prefs') });
  const muted = prefs.data?.muted ?? [];
  const visible = NOTIFICATION_PREFS.filter((pref) => !pref.permission || can(me, pref.permission));
  const anchor = useRef<HTMLElement>(null);

  // Zildeki “Bildirim tercihleri” buraya getirir; liste yüklendikten sonra kaydırılır ki yer kaymasın.
  useEffect(() => {
    if (location.hash === '#bildirimler' && prefs.data) anchor.current?.scrollIntoView({ block: 'start' });
  }, [location.hash, prefs.data]);

  const toggle = (kind: NotificationKind, on: boolean) => {
    const others = (queryClient.getQueryData<Prefs>(prefsKey)?.muted ?? muted).filter((item) => item !== kind);
    save(on ? others : [...others, kind]);
  };

  return (
    <section ref={anchor} id="bildirimler" className="mb-9 scroll-mt-6" aria-labelledby="bildirimler-baslik">
      <h2 id="bildirimler-baslik" className="text-[1.08rem] font-semibold">Bildirimler</h2>
      <p className="hint mt-0.5">Hangi olaylarda zilde ve sekme arka plandayken masaüstünde haber vereceğimizi seçin. Kapattıklarınız hiç oluşmaz; açınca yalnızca bundan sonrakiler gelir.</p>
      {prefs.isLoading ? (
        <div className="grid h-20 place-items-center text-ink-3"><Spinner /></div>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {visible.map((pref) => {
            const on = !muted.includes(pref.kind);
            return (
              <li key={pref.kind} className="flex items-center justify-between gap-6 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.93rem] font-medium">{pref.label}</span>
                  <span className="hint mt-0.5 block">{pref.description}</span>
                </span>
                <Switch checked={on} label={pref.label} onChange={(next) => toggle(pref.kind, next)} />
              </li>
            );
          })}
          <li className="flex items-center gap-2.5 py-3 text-[0.86rem] text-ink-2">
            <ShieldCheck className="h-4 w-4 flex-none text-ok" />
            Güvenlik uyarıları ve hesabınıza yeni bir cihazdan girildiğinde gelen bildirim kapatılamaz.
          </li>
        </ul>
      )}
    </section>
  );
}
