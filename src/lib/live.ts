import { useEffect } from 'react';
import type { AppNotification, Bootstrap, ConversationDetail, Message, NotificationList, Post, ServerEvent } from '../../shared/types.ts';
import { keys, queryClient } from './queries.ts';
import { toast, useUI } from './store.ts';

/** Bir gönderi sunucuda değiştiğinde pencereye yayılan olay. */
export const POST_CHANGE = 'bellek:gonderi-degisti';
/** Canlı bağlantı koptuktan sonra yeniden kurulduğunda; açık ekranlar kaçırdıklarını yeniden okur. */
export const RECONNECTED = 'bellek:yeniden-baglandi';

export interface PostChange {
  post: Post;
  /** Değişikliği yapan üye; sistemin kendi güncellemelerinde `null`. */
  by: string | null;
  /** Değişikliği gönderen sekme; bu sekmeden geldiyse editör yok sayar. */
  tab: string | null;
}

// Sunucudaki tek olay kanalını dinler ve önbelleği yerinde günceller. Üretim
// sunucuda sürdüğü için sayfa değişse de, bağlantı kopup geri gelse de sonuçlar
// kaybolmaz; yeniden bağlanınca açık sohbet baştan eşitlenir.

interface Delta {
  conversationId: string;
  messageId: string;
  partIndex: number;
  offset: number;
  text: string;
}
let deltas: Delta[] = [];
let frame = 0;
let resyncTimer = 0;

/** Bir ek kaçtıysa (bağlantı koptu, sohbet yeni açıldı) sunucudaki canlı hâli yeniden al. */
function resync(conversationId: string): void {
  window.clearTimeout(resyncTimer);
  resyncTimer = window.setTimeout(() => {
    void queryClient.invalidateQueries({ queryKey: keys.conversation(conversationId) });
  }, 120);
}

function flushDeltas(): void {
  frame = 0;
  const batch = deltas;
  deltas = [];
  const byConversation = new Map<string, Delta[]>();
  for (const item of batch) {
    const list = byConversation.get(item.conversationId) ?? [];
    list.push(item);
    byConversation.set(item.conversationId, list);
  }
  for (const [conversationId, items] of byConversation) {
    let gap = false;
    queryClient.setQueryData<ConversationDetail>(keys.conversation(conversationId), (detail) => {
      if (!detail) return detail;
      const messages = detail.messages.map((message) => {
        const mine = items.filter((item) => item.messageId === message.id);
        if (!mine.length) return message;
        const parts = [...message.parts];
        for (const item of mine) {
          const part = parts[item.partIndex];
          const current = part?.type === 'text' ? part.text : part ? null : '';
          if (current === null || item.partIndex > parts.length || item.offset > current.length) {
            gap = true;
            continue;
          }
          // Konuma göre yazmak eki yinelenmeye karşı etkisiz kılar.
          parts[item.partIndex] = { type: 'text', text: current.slice(0, item.offset) + item.text };
        }
        return { ...message, parts };
      });
      return { ...detail, messages };
    });
    if (gap) resync(conversationId);
  }
}

function upsertMessage(conversationId: string, message: Message): void {
  queryClient.setQueryData<ConversationDetail>(keys.conversation(conversationId), (detail) => {
    if (!detail) return detail;
    const index = detail.messages.findIndex((m) => m.id === message.id);
    const messages = index >= 0
      ? detail.messages.map((m) => (m.id === message.id ? message : m))
      : [...detail.messages, message];
    return { ...detail, messages };
  });
}

let assetTimer = 0;
function assetsChanged(): void {
  window.clearTimeout(assetTimer);
  assetTimer = window.setTimeout(() => {
    void queryClient.invalidateQueries({ queryKey: ['assets'] });
    // Açık ışık kutusundaki tek dosya da (başlık, favori, yazar) tazelensin.
    void queryClient.invalidateQueries({ queryKey: ['asset'] });
    void queryClient.invalidateQueries({ queryKey: ['entity'] });
  }, 250);
}

let appTimer = 0;
function appChanged(): void {
  window.clearTimeout(appTimer);
  appTimer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: keys.bootstrap }), 150);
}

/** Yeni bildirim: uygulama içinde kısa bir uyarı, sekme arka plandaysa masaüstü bildirimi. */
function announce(item: AppNotification): void {
  const go = item.link ? () => window.dispatchEvent(new CustomEvent('bellek:git', { detail: item.link })) : undefined;
  toast(item.title, item.kind === 'job.failed' ? 'error' : 'info', go ? { label: 'Aç', run: go } : undefined);
  try {
    if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
      const shown = new Notification(item.title, { body: item.body, tag: item.id });
      shown.onclick = () => {
        window.focus();
        go?.();
        shown.close();
      };
    }
  } catch {
    // Bazı tarayıcılar sayfa içinden bildirim kurmayı desteklemez; uygulama içi uyarı yeter.
  }
}

function handle(event: ServerEvent): void {
  const ui = useUI.getState();
  switch (event.type) {
    case 'message.delta':
      deltas.push(event);
      if (!frame) frame = requestAnimationFrame(flushDeltas);
      return;
    case 'message.pending':
      ui.setPending(event.messageId, event.label);
      return;
    case 'message.updated':
      // Önce bekleyen parçaları işle ki tam mesaj eski metnin üzerine yazılmasın.
      if (frame) {
        cancelAnimationFrame(frame);
        flushDeltas();
      }
      upsertMessage(event.conversationId, event.message);
      if (event.message.status !== 'streaming') ui.setPending(event.message.id, null);
      return;
    case 'job.updated': {
      ui.putJobs([event.job]);
      const { conversationId } = event.job;
      if (conversationId) {
        queryClient.setQueryData<ConversationDetail>(keys.conversation(conversationId), (detail) => {
          if (!detail) return detail;
          const exists = detail.jobs.some((j) => j.id === event.job.id);
          return { ...detail, jobs: exists ? detail.jobs.map((j) => (j.id === event.job.id ? event.job : j)) : [event.job, ...detail.jobs] };
        });
      }
      if (event.job.status === 'succeeded') assetsChanged();
      return;
    }
    case 'post.updated': {
      queryClient.setQueryData(keys.post(event.post.id), event.post);
      // Açık gönderi editörü başkasının değişikliğini buradan öğrenir (bkz. PostEditor).
      window.dispatchEvent(new CustomEvent<PostChange>(POST_CHANGE, { detail: { post: event.post, by: event.by ?? null, tab: event.tab ?? null } }));
      void queryClient.invalidateQueries({ queryKey: keys.revisions(event.post.id) });
      void queryClient.invalidateQueries({ queryKey: ['client-comments', event.post.id] });
      void queryClient.invalidateQueries({ queryKey: ['unused'] });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      const { conversationId } = event.post;
      if (conversationId) {
        queryClient.setQueryData<ConversationDetail>(keys.conversation(conversationId), (detail) => {
          if (!detail) return detail;
          const exists = detail.posts.some((p) => p.id === event.post.id);
          return { ...detail, posts: exists ? detail.posts.map((p) => (p.id === event.post.id ? event.post : p)) : [...detail.posts, event.post] };
        });
      }
      appChanged();
      return;
    }
    case 'conversation.updated':
      queryClient.setQueryData<Bootstrap>(keys.bootstrap, (app) => {
        if (!app) return app;
        const rest = app.conversations.filter((c) => c.id !== event.conversation.id);
        const conversations = event.conversation.deletedAt ? rest : [event.conversation, ...rest];
        conversations.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
        return { ...app, conversations };
      });
      queryClient.setQueryData<ConversationDetail>(keys.conversation(event.conversation.id), (detail) =>
        detail ? { ...detail, ...event.conversation } : detail,
      );
      return;
    case 'entity.changed':
      appChanged();
      void queryClient.invalidateQueries({ queryKey: ['posts', 'today'] });
      void queryClient.invalidateQueries({ queryKey: keys.entity(event.entityId) });
      void queryClient.invalidateQueries({ queryKey: ['unused'] });
      return;
    case 'memory.changed':
      void queryClient.invalidateQueries({ queryKey: ['memories'] });
      void queryClient.invalidateQueries({ queryKey: ['entity'] });
      appChanged();
      return;
    case 'asset.changed':
      assetsChanged();
      appChanged();
      // Aynı görseli kullanan açık gönderiler (alt metin) ve temizlik listesi tazelensin.
      void queryClient.invalidateQueries({ queryKey: ['post'] });
      void queryClient.invalidateQueries({ queryKey: ['unused'] });
      return;
    case 'backup.done':
      queryClient.setQueryData<Bootstrap>(keys.bootstrap, (app) =>
        app ? { ...app, backup: { ...app.backup, lastBackupAt: event.at } } : app,
      );
      void queryClient.invalidateQueries({ queryKey: keys.backup });
      return;
    case 'team.changed':
      // Üyeler ya da yetkiler değişti: kendi yetkilerimiz de değişmiş olabilir.
      void queryClient.invalidateQueries({ queryKey: ['auth'] });
      void queryClient.invalidateQueries({ queryKey: ['team'] });
      appChanged();
      return;
    case 'integration.changed':
      void queryClient.invalidateQueries({ queryKey: keys.integrations });
      return;
    case 'notification.new': {
      const item = event.notification;
      queryClient.setQueryData<NotificationList>(keys.notifications, (list) =>
        list ? { items: [item, ...list.items.filter((n) => n.id !== item.id)].slice(0, 60), unread: list.unread + 1 } : list,
      );
      if (!queryClient.getQueryData(keys.notifications)) void queryClient.invalidateQueries({ queryKey: keys.notifications });
      announce(item);
      return;
    }
    case 'comments.changed':
      void queryClient.invalidateQueries({ queryKey: keys.comments(event.postId) });
      void queryClient.invalidateQueries({ queryKey: keys.post(event.postId) });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      return;
    case 'templates.changed':
      void queryClient.invalidateQueries({ queryKey: keys.templates });
      return;
    case 'collections.changed':
      void queryClient.invalidateQueries({ queryKey: ['unused'] });
      void queryClient.invalidateQueries({ queryKey: keys.collections });
      void queryClient.invalidateQueries({ queryKey: ['assets'] });
      return;
    case 'prompts.changed':
      void queryClient.invalidateQueries({ queryKey: keys.prompts });
      return;
    case 'hashtagSets.changed':
      void queryClient.invalidateQueries({ queryKey: keys.hashtagSets });
      return;
    case 'notification.read':
      void queryClient.invalidateQueries({ queryKey: keys.notifications });
      return;
    case 'hello':
      return;
    default: {
      // Yeni bir olay türü eklenip burada karşılanmazsa derleme hata verir.
      const unhandled: never = event;
      void unhandled;
    }
  }
}

export function useLive(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | null = null;
    let first = true;
    let closed = false;

    const connect = () => {
      source = new EventSource('/api/events');
      source.onmessage = (message) => {
        let event: ServerEvent;
        try {
          event = JSON.parse(message.data) as ServerEvent;
        } catch {
          return;
        }
        if (event.type === 'hello') {
          // Kopukluk sırasında kaçan olayları telafi et.
          if (!first) {
            void queryClient.invalidateQueries({ queryKey: ['conversation'] });
            void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
            window.dispatchEvent(new Event(RECONNECTED));
          }
          first = false;
          return;
        }
        handle(event);
      };
      source.onerror = () => {
        // EventSource kendiliğinden yeniden dener; tamamen kapandıysa elle kur.
        if (source?.readyState === EventSource.CLOSED && !closed) {
          window.setTimeout(connect, 2000);
        }
      };
    };
    connect();
    return () => {
      closed = true;
      source?.close();
    };
  }, [enabled]);
}
