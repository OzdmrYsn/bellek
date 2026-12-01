import { useEffect, useState } from 'react';
import { LATEST_CHANGE_ID } from '../../shared/changelog.ts';

// Hangi güncellemenin okunduğu tarayıcıda tutulur; kişisel bir kolaylıktır, kaybolsa
// en kötü ihtimalle rozet bir kez daha görünür.

const SEEN_KEY = 'bellek.yenilikler';

/** Bu tarayıcıda en son okunan güncelleme. Depolama kapalıysa her şey okunmuş sayılır. */
export function lastSeenChange(): string {
  try {
    return localStorage.getItem(SEEN_KEY) ?? '';
  } catch {
    return LATEST_CHANGE_ID;
  }
}

export function markChangesSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, LATEST_CHANGE_ID);
    window.dispatchEvent(new Event('bellek:yenilikler'));
  } catch {
    // Depolama kullanılamıyorsa rozet bir sonraki açılışta yine görünür; zararı yok.
  }
}

export function hasUnseenChanges(): boolean {
  return !!LATEST_CHANGE_ID && lastSeenChange() !== LATEST_CHANGE_ID;
}

/** Okunmamış güncelleme var mı; Yenilikler sayfası açılınca kendiliğinden söner. */
export function useUnseenChanges(): boolean {
  const [unseen, setUnseen] = useState(hasUnseenChanges);
  useEffect(() => {
    const update = () => setUnseen(hasUnseenChanges());
    window.addEventListener('bellek:yenilikler', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('bellek:yenilikler', update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return unseen;
}
