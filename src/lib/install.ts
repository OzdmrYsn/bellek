import { useSyncExternalStore } from 'react';

/*
  Bellek'i uygulama olarak yükleme. Chrome ve Edge yüklemeye hazır olduklarında bir olay
  gönderir; o olay saklanır ve Ayarlar'daki “Uygulama olarak yükle” düğmesi onu kullanır.
  Safari'de (Mac ve iPhone) bu olay yoktur: kullanıcıya menüden nasıl ekleneceği söylenir.
*/

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Uygulama açılırken bir kez çağrılır: hizmet çalışanını kaydeder, yükleme olayını yakalar. */
export function setupInstall(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    changed();
  });
  // Hizmet çalışanı yalnızca derlenmiş sürümde ve güvenli bağlantıda (HTTPS ya da localhost).
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
}

export function isInstalled(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
}

/** `ready`: tarayıcı yüklemeye hazır; `installed`: zaten uygulama olarak açık; `manual`: menüden eklenir. */
export function useInstall(): { state: 'ready' | 'installed' | 'manual'; install: () => Promise<boolean> } {
  const prompt = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => deferred,
  );
  const state = isInstalled() ? 'installed' : prompt ? 'ready' : 'manual';
  const install = async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    deferred = null;
    changed();
    return choice.outcome === 'accepted';
  };
  return { state, install };
}
