import type { TrashItem } from '../../shared/types.ts';
import { api } from './api.ts';
import { refreshApp } from './queries.ts';
import { attempt, toast } from './store.ts';

/**
 * Bir öğeyi çöp kutusuna taşır. Silme başarısız olursa hata gösterilir ve `false`
 * döner; çağıran sayfadan ayrılmaz, "taşındı" denmez. Başarılıysa "Geri al"
 * düğmeli bir bildirim çıkar; geri alma da başarısız olursa kullanıcı bunu görür.
 */
export async function moveToTrash(input: {
  kind: TrashItem['kind'];
  id: string;
  /** Silme isteği; ör. `() => api.del('/api/posts/…')`. */
  remove: () => Promise<unknown>;
  /** Bildirimde görünecek cümle; ör. "Gönderi çöp kutusuna taşındı." */
  message: string;
  /** Geri alındıktan sonra yapılacak tazeleme (açılış verisi her durumda tazelenir). */
  onRestored?: () => void;
}): Promise<boolean> {
  const done = await attempt(async () => {
    await input.remove();
    return true;
  });
  if (!done) return false;
  void refreshApp();
  toast(input.message, 'info', {
    label: 'Geri al',
    run: () =>
      void attempt(async () => {
        await api.post('/api/trash/restore', { kind: input.kind, id: input.id });
        return true;
      }, 'Geri alındı.').then((restored) => {
        if (!restored) return;
        void refreshApp();
        input.onRestored?.();
      }),
  });
  return true;
}
