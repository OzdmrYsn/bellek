import type { Permission } from './permissions.ts';
import type { NotificationKind } from './types.ts';

/**
 * Üyenin kapatabildiği bildirim türleri. `permission`: bu türü yalnızca o yetkiye sahip
 * olanlar alır; ayarlar ekranında da yalnızca onlara gösterilir. Güvenlik uyarıları ve
 * yeni cihaz girişleri bu listede yoktur: her zaman bildirilir.
 */
export interface NotificationPref {
  kind: NotificationKind;
  label: string;
  description: string;
  permission?: Permission;
}

export const NOTIFICATION_PREFS: readonly NotificationPref[] = [
  { kind: 'review', label: 'Müşteri kararları', description: 'Müşteri onay bağlantısından bir gönderiyi onayladığında ya da değişiklik istediğinde.', permission: 'content.edit' },
  { kind: 'approval', label: 'Ekip onayı', description: 'Bir gönderi onayınıza gönderildiğinde ya da onaya gönderdiğiniz gönderi için karar verildiğinde.' },
  { kind: 'review.reminder', label: 'Onay hatırlatmaları', description: 'Müşteri onay bağlantısına birkaç gündür yanıt vermediğinde, bir kez.', permission: 'content.edit' },
  { kind: 'post.due', label: 'Yayın zamanı', description: 'Planlanan bir gönderinin paylaşma saati geldiğinde.', permission: 'content.edit' },
  { kind: 'assigned', label: 'Size atananlar', description: 'Bir takım arkadaşınız bir gönderiyi size atadığında.' },
  { kind: 'comment', label: 'Yorumlar ve anmalar', description: 'Biri sizi bir yorumda andığında ya da takip ettiğiniz gönderiye yorum yazdığında.' },
  { kind: 'job.done', label: 'Biten üretimler', description: 'Bir video ya da montaj hazır olduğunda.', permission: 'studio.generate' },
  { kind: 'job.failed', label: 'Yarıda kalan üretimler', description: 'Bir video ya da sohbet dışından başlatılan bir üretim hata verdiğinde; hata metniyle.', permission: 'studio.generate' },
  { kind: 'report', label: 'Aylık raporlar', description: 'Ayın ilk günü, geçen ay yayın yapan markaların müşteri raporu hazır olduğunda.', permission: 'content.edit' },
  { kind: 'digest', label: 'Haftalık özet', description: 'Pazartesi sabahı haftanın planı, bekleyen onaylar ve boş günler.', permission: 'content.edit' },
  { kind: 'budget', label: 'Bütçe uyarıları', description: 'Takımın ya da kişisel aylık harcama sınırınızın %80’ine ulaşıldığında ve sınır dolduğunda.' },
  { kind: 'member.joined', label: 'Takıma katılanlar', description: 'Davet edilen biri ilk kez giriş yapıp takıma katıldığında.', permission: 'team.manage' },
];

const MUTABLE = new Set<string>(NOTIFICATION_PREFS.map((pref) => pref.kind));

/** Kapatılabilen bir tür mü? Güvenlik ve giriş uyarıları kapatılamaz. */
export function isMutable(kind: string): kind is NotificationKind {
  return MUTABLE.has(kind);
}

/** Dışarıdan gelen listeyi süzer: yalnızca bilinen, kapatılabilen türler; tekrarsız ve sıralı. */
export function cleanMuted(input: unknown): NotificationKind[] {
  if (!Array.isArray(input)) return [];
  const wanted = new Set(input.filter((item): item is string => typeof item === 'string'));
  return NOTIFICATION_PREFS.map((pref) => pref.kind).filter((kind) => wanted.has(kind));
}
