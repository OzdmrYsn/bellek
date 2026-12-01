// Webhook'ların abone olabileceği olaylar. Sunucu gelen istekleri bu listeyle
// doğrular; arayüz seçim kutularını aynı listeden, aynı sırayla çizer.

import type { IntegrationEvent } from './types.ts';

export const INTEGRATION_EVENTS: { id: IntegrationEvent; group: string; label: string; description: string }[] = [
  { id: 'post.created', group: 'İçerik', label: 'Gönderi oluşturuldu', description: 'Sohbetten, plandan ya da elle yeni bir gönderi açıldığında.' },
  { id: 'post.updated', group: 'İçerik', label: 'Gönderi güncellendi', description: 'Düzenleme bittikten birkaç saniye sonra bir kez gönderilir.' },
  { id: 'post.deleted', group: 'İçerik', label: 'Gönderi silindi', description: 'Gönderi çöp kutusuna taşındığında.' },
  { id: 'post.due', group: 'İçerik', label: 'Yayın zamanı geldi', description: '“Planlandı” durumundaki gönderinin tarihi geldiğinde. Otomatik paylaşım akışları için; platformun reddedeceği bir sorun varsa `ready` false olur, `problems` nedenleri sayar.' },
  { id: 'post.approved', group: 'Onay', label: 'Müşteri onayladı', description: 'Onay bağlantısından “Onayla” dendiğinde.' },
  { id: 'post.changes-requested', group: 'Onay', label: 'Müşteri düzeltme istedi', description: 'Onay bağlantısından düzeltme istendiğinde; yorum da gelir.' },
  { id: 'job.completed', group: 'Üretim', label: 'Üretim tamamlandı', description: 'Görsel, video, araç ya da montaj işi bittiğinde; çıktı dosyalarıyla.' },
  { id: 'job.failed', group: 'Üretim', label: 'Üretim başarısız', description: 'Bir iş hata verdiğinde; hata metniyle.' },
  { id: 'asset.created', group: 'Kütüphane', label: 'Dosya eklendi', description: 'Yükleme ya da üretimle kütüphaneye yeni dosya düştüğünde.' },
  { id: 'asset.deleted', group: 'Kütüphane', label: 'Dosya silindi', description: 'Dosya çöp kutusuna taşındığında.' },
  { id: 'entity.created', group: 'Hafıza', label: 'Kayıt eklendi', description: 'Kişi, marka, ürün, stil ya da mekân eklendiğinde.' },
  { id: 'entity.updated', group: 'Hafıza', label: 'Kayıt güncellendi', description: 'Düzenleme bittikten birkaç saniye sonra bir kez gönderilir.' },
];

export const INTEGRATION_EVENT_IDS = new Set<string>(INTEGRATION_EVENTS.map((event) => event.id));

export function isIntegrationEvent(value: unknown): value is IntegrationEvent {
  return typeof value === 'string' && INTEGRATION_EVENT_IDS.has(value);
}

export function integrationEventLabel(id: string): string {
  return INTEGRATION_EVENTS.find((event) => event.id === id)?.label ?? id;
}
