import type { Me } from '../../shared/types.ts';

/**
 * Bu tarayıcıda giriş yapılmış hesaplar: ana sayfada tek tıkla seçilsin diye. Yalnızca ad,
 * e-posta ve küçük bir profil resmi tutulur; şifre ya da oturum asla. Her Bellek adresinin
 * (ör. localhost:8787 ve localhost:8788) kendi listesi olur.
 */
export interface RememberedAccount {
  id: string;
  email: string;
  name: string;
  /** 96 piksellik profil resmi (data: adresi); profil resmi yoksa `null`. */
  avatar: string | null;
  /** Küçük resmin alındığı adres; değişince yeniden alınır. */
  avatarSource?: string;
  lastUsedAt: string;
}

const KEY = 'bellek:hesaplar';
const LIMIT = 6;

export function rememberedAccounts(): RememberedAccount[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RememberedAccount => !!item && typeof item.id === 'string' && typeof item.email === 'string')
      .sort((a, b) => (a.lastUsedAt < b.lastUsedAt ? 1 : -1));
  } catch {
    return [];
  }
}

function write(list: RememberedAccount[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, LIMIT)));
  } catch {
    // Gizli pencere ya da dolu depo: liste yalnızca bir kolaylık, sessizce geçilir.
  }
}

export function forgetAccount(id: string): RememberedAccount[] {
  const next = rememberedAccounts().filter((account) => account.id !== id);
  write(next);
  return next;
}

/** Profil resmini küçültüp saklanabilir bir data: adresine çevirir. */
async function thumbnail(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const side = Math.min(bitmap.width, bitmap.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 96, 96);
    bitmap.close();
    return canvas.toDataURL('image/webp', 0.82);
  } catch {
    return null;
  }
}

let pending: string | null = null;

/** Oturum açık kullanıcıyı listenin başına yazar; ad ya da profil resmi değiştiyse günceller. */
export async function rememberAccount(me: Me): Promise<void> {
  const stamp = `${me.id}:${me.name}:${me.avatarUrl ?? ''}`;
  if (pending === stamp) return;
  pending = stamp;
  const previous = rememberedAccounts().find((account) => account.id === me.id);
  const avatarChanged = previous?.avatarSource !== (me.avatarUrl ?? '');
  const avatar = !me.avatarUrl ? null : avatarChanged || !previous?.avatar ? await thumbnail(me.avatarUrl) : previous.avatar;
  const entry: RememberedAccount = { id: me.id, email: me.email, name: me.name, avatar, avatarSource: me.avatarUrl ?? '', lastUsedAt: new Date().toISOString() };
  write([entry, ...rememberedAccounts().filter((account) => account.id !== me.id)]);
}
