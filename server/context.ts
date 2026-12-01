import { AsyncLocalStorage } from 'node:async_hooks';

// "Bu işi kim başlattı?" bilgisini fonksiyon imzalarına tek tek eklemeden taşır.
// Oturum kapısı her isteği o üyenin bağlamında çalıştırır; istek bittikten sonra
// süren işler (akan yanıt, kuyruktaki üretim) de aynı bağlamı korur. Harcama
// günlüğü ve yeni dosyalar sahibini buradan öğrenir.

const store = new AsyncLocalStorage<{ userId: string | null; tab: string | null }>();

/** `tab`: isteği gönderen tarayıcı sekmesi; canlı olaylarda "bu değişiklik benden mi geldi" sorusunu yanıtlar. */
export function runAs<T>(userId: string | null, fn: () => T, tab: string | null = null): T {
  return store.run({ userId, tab }, fn);
}

export function currentUserId(): string | null {
  return store.getStore()?.userId ?? null;
}

export function currentTab(): string | null {
  return store.getStore()?.tab ?? null;
}
