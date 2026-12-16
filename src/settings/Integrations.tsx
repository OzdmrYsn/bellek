import { useQuery } from '@tanstack/react-query';
import { Check, CircleAlert, MoreHorizontal, Pencil, PlugZap, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { useEffect, useState } from 'react';
import { INTEGRATION_EVENTS, integrationEventLabel } from '../../shared/integrations.ts';
import type { Integration, IntegrationDelivery, IntegrationEvent } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, dateTime, timeAgo } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Empty, Field, IconButton, Notice, Spinner, Switch } from '../ui/kit.tsx';
import { Menu } from '../ui/Popover.tsx';
import { ConnectionsSection } from './Connections.tsx';

const MASK = '••••';

function useIntegrations() {
  return useQuery({ queryKey: keys.integrations, queryFn: () => api.get<Integration[]>('/api/integrations') });
}

function refresh(): void {
  void queryClient.invalidateQueries({ queryKey: keys.integrations });
}

const GROUPS = [...new Set(INTEGRATION_EVENTS.map((event) => event.group))];

function EventPicker({ value, onChange }: { value: IntegrationEvent[]; onChange: (next: IntegrationEvent[]) => void }) {
  const toggle = (id: IntegrationEvent) => onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="label">Hangi olaylarda gönderilsin</legend>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="mb-1.5 text-[0.8rem] font-medium tracking-wide text-ink-3 uppercase">{group}</p>
            <div className="flex flex-col gap-1.5">
              {INTEGRATION_EVENTS.filter((event) => event.group === group).map((event) => (
                <label key={event.id} className="flex cursor-pointer items-start gap-2.5 text-[0.9rem]">
                  <input type="checkbox" className="mt-[0.2rem] accent-[var(--accent)]" checked={value.includes(event.id)} onChange={() => toggle(event.id)} />
                  <span>
                    <span className="block leading-snug">{event.label}</span>
                    <span className="block text-[0.8rem] leading-snug text-ink-3">{event.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function WebhookDialog({ editing, open, onClose }: { editing: Integration | null; open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [events, setEvents] = useState<IntegrationEvent[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setUrl(editing?.config.url ?? '');
    setSecret(editing?.config.secret ?? '');
    setEvents(editing?.config.events ?? ['post.approved', 'post.changes-requested', 'post.due']);
  }, [open, editing]);

  const valid = name.trim() && /^https?:\/\/\S+$/i.test(url.trim()) && events.length > 0;

  const save = async () => {
    setBusy(true);
    const config = { url: url.trim(), events, secret: secret === MASK ? MASK : secret.trim() };
    const saved = await attempt(
      () =>
        editing
          ? api.patch<Integration>(`/api/integrations/${editing.id}`, { name: name.trim(), config })
          : api.post<Integration>('/api/integrations', { type: 'webhook', name: name.trim(), config }),
      editing ? 'Webhook güncellendi.' : 'Webhook eklendi.',
    );
    setBusy(false);
    if (!saved) return;
    refresh();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Webhook’u düzenle' : 'Webhook ekle'}
      description="Seçtiğiniz olaylar olduğunda Bellek bu adrese JSON gönderir. Zapier, Make, n8n ya da kendi sunucunuz alabilir."
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={() => void save()}>
            {busy ? <Spinner /> : <Check />} {editing ? 'Kaydet' : 'Ekle'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_1.6fr]">
          <Field label="Ad">
            <input className="input" autoFocus value={name} maxLength={80} placeholder="ör. Zapier — Instagram" onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Adres">
            <input className="input" type="url" value={url} placeholder="https://hooks.zapier.com/…" onChange={(event) => setUrl(event.target.value)} />
          </Field>
        </div>
        <Field
          label="Gizli anahtar (isteğe bağlı)"
          hint={
            <>
              Verirseniz her isteğe <code className="kbd">X-Bellek-Signature: sha256=…</code> başlığı eklenir: gövdenin bu anahtarla HMAC-SHA256 imzası. Alıcı tarafta isteğin Bellek'ten geldiğini böyle doğrularsınız.
              {editing?.config.secret ? ' Kayıtlı anahtar gösterilmez; değiştirmek için yenisini yazın, kaldırmak için alanı boşaltın.' : ''}
            </>
          }
        >
          <input
            className="input"
            autoComplete="off"
            value={secret}
            onFocus={(event) => secret === MASK && event.target.select()}
            // Kayıtlı anahtar "••••" olarak durur; üzerine yazılırsa yenisi, tamamen silinirse anahtar kaldırılır.
            onChange={(event) => {
              const value = event.target.value;
              setSecret(secret === MASK && value.startsWith(MASK) ? value.slice(MASK.length) : value);
            }}
            placeholder="Rastgele, uzun bir metin"
          />
        </Field>
        <EventPicker value={events} onChange={setEvents} />
      </div>
    </Dialog>
  );
}

function Deliveries({ integration }: { integration: Integration }) {
  const log = useQuery({
    queryKey: [...keys.integrations, integration.id, 'deliveries', integration.lastTriggeredAt],
    queryFn: () => api.get<IntegrationDelivery[]>(`/api/integrations/${integration.id}/deliveries`),
  });
  if (log.isLoading) return <div className="py-3 text-ink-3"><Spinner /></div>;
  if (!log.data?.length) return <p className="py-2 text-[0.85rem] text-ink-3">Henüz gönderim yok.</p>;
  return (
    <ul className="mt-1 flex flex-col gap-1 text-[0.85rem]">
      {log.data.slice(0, 8).map((entry, index) => (
        <li key={`${entry.attemptedAt}${index}`} className="flex items-baseline gap-2">
          <span className={cx('inline-block h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full', entry.status === 'sent' ? 'bg-ok' : 'bg-danger')} />
          <span className="text-ink-2">{integrationEventLabel(entry.event)}</span>
          <span className="text-ink-3" title={dateTime(entry.attemptedAt)}>{timeAgo(entry.attemptedAt)}</span>
          {entry.error && <span className="truncate text-danger">{entry.error}</span>}
        </li>
      ))}
    </ul>
  );
}

function IntegrationRow({ integration, onEdit }: { integration: Integration; onEdit: () => void }) {
  const [testing, setTesting] = useState(false);
  const [open, setOpen] = useState(false);
  const active = integration.status !== 'inactive';

  const test = async () => {
    setTesting(true);
    const result = await attempt(() => api.post<{ ok: boolean; error?: string }>(`/api/integrations/${integration.id}/test`));
    setTesting(false);
    if (!result) return;
    if (result.ok) toast('Deneme isteği ulaştı.', 'ok');
    else toast(`Deneme isteği ulaşmadı: ${result.error ?? 'bilinmeyen hata'}`, 'error');
    refresh();
  };

  const setActive = async (next: boolean) => {
    const saved = await attempt(() => api.patch<Integration>(`/api/integrations/${integration.id}`, { status: next ? 'active' : 'inactive' }));
    if (saved) refresh();
  };

  const remove = async () => {
    const ok = await confirmDialog({ title: `“${integration.name}” kaldırılsın mı?`, body: 'Bu adrese artık hiçbir olay gönderilmez.', confirm: 'Kaldır', danger: true });
    if (!ok) return;
    if (await attempt(() => api.del(`/api/integrations/${integration.id}`), 'Webhook kaldırıldı.')) refresh();
  };

  return (
    <li className="py-4">
      <div className="flex items-start gap-3">
        <div className={cx('mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl', integration.status === 'error' ? 'bg-danger-soft text-danger' : 'bg-sunken text-ink-2')}>
          <Webhook className="h-[1.1rem] w-[1.1rem]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{integration.name}</span>
            {integration.status === 'error' && <span className="badge text-danger">Son gönderim başarısız</span>}
            {!active && <span className="badge">Kapalı</span>}
          </div>
          <p className="truncate text-[0.85rem] text-ink-3" title={integration.config.url}>{integration.config.url}</p>
          <p className="mt-1.5 flex flex-wrap gap-1">
            {integration.config.events.map((event) => (
              <span key={event} className="chip !text-[0.78rem]">{integrationEventLabel(event)}</span>
            ))}
          </p>
          {integration.lastError && (
            <p className="mt-2 flex items-center gap-1.5 text-[0.85rem] text-danger">
              <CircleAlert className="h-3.5 w-3.5 shrink-0" /> {integration.lastError}
            </p>
          )}
          <button type="button" className="mt-2 text-[0.85rem] text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => setOpen((v) => !v)}>
            {open ? 'Gönderimleri gizle' : integration.lastTriggeredAt ? `Son gönderim ${timeAgo(integration.lastTriggeredAt)} · geçmişi gör` : 'Gönderim geçmişi'}
          </button>
          {open && <Deliveries integration={integration} />}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Switch checked={active} label={`${integration.name}: ${active ? 'kapat' : 'aç'}`} onChange={(next) => void setActive(next)} />
          <button type="button" className="btn btn-outline btn-sm" disabled={testing} onClick={() => void test()}>
            {testing ? <Spinner /> : <Send />} Sına
          </button>
          <Menu
            trigger={(props) => (
              <IconButton label={`${integration.name}: seçenekler`} size="sm" {...props}>
                <MoreHorizontal />
              </IconButton>
            )}
            items={[
              { label: 'Düzenle', icon: <Pencil />, onSelect: onEdit },
              'divider',
              { label: 'Kaldır', icon: <Trash2 />, danger: true, onSelect: () => void remove() },
            ]}
          />
        </div>
      </div>
    </li>
  );
}

export function IntegrationsSection() {
  const integrations = useIntegrations();
  const [dialog, setDialog] = useState<{ editing: Integration | null } | null>(null);
  const list = integrations.data ?? [];

  return (
    <>
      <ConnectionsSection />
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[40rem]">
          <h2 className="text-[1.08rem] font-semibold">Webhook'lar</h2>
          <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-2">
            Bellek gönderileri kendisi yayınlamaz; ama olayları başka araçlara iletebilir. Örneğin “Yayın zamanı geldi” olayını Zapier, Make ya da n8n'e bağlayıp gönderiyi Instagram'a otomatik paylaşabilir, müşteri onayını Slack'e düşürebilirsiniz.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ editing: null })}>
          <Plus /> Webhook ekle
        </button>
      </div>

      {integrations.isLoading ? (
        <div className="grid h-40 place-items-center text-ink-3"><Spinner /></div>
      ) : integrations.error ? (
        <Notice level="error">Entegrasyonlar yüklenemedi: {(integrations.error as Error).message}</Notice>
      ) : !list.length ? (
        <Empty
          icon={<PlugZap />}
          title="Henüz bağlı bir araç yok"
          body="Bir webhook ekleyin; seçtiğiniz olaylar olduğunda Bellek o adrese gönderinin, dosyanın ya da işin ayrıntılarını JSON olarak yollar."
          action={<button type="button" className="btn btn-outline" onClick={() => setDialog({ editing: null })}><Plus /> Webhook ekle</button>}
        />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {list.map((integration) => (
            <IntegrationRow key={integration.id} integration={integration} onEdit={() => setDialog({ editing: integration })} />
          ))}
        </ul>
      )}

      <details className="mt-8 text-[0.9rem] text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">Gönderilen veri nasıl görünür?</summary>
        <pre className="mt-3 overflow-x-auto rounded-xl bg-sunken p-4 text-[0.8rem] leading-relaxed">{`POST <adresiniz>
Content-Type: application/json
X-Bellek-Event: post.due
X-Bellek-Signature: sha256=<gövdenin HMAC-SHA256 imzası>

{
  "event": "post.due",
  "timestamp": "2026-12-01T09:00:00.000Z",
  "payload": { "postId": "…", "post": { "caption": "…", "hashtags": ["…"], "assets": [ … ] } }
}`}</pre>
        <p className="mt-2">
          Görsellerin adresleri Bellek'in kendi adresine göredir. Dışarıdaki bir aracın onları indirebilmesi için Bellek'i ağa ya da bir tünelle internete açmanız gerekir.
        </p>
      </details>

      <WebhookDialog open={!!dialog} editing={dialog?.editing ?? null} onClose={() => setDialog(null)} />
    </>
  );
}
