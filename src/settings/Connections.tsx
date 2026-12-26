import { useQuery } from '@tanstack/react-query';
import { Camera, Check, Copy, ExternalLink, HardDrive, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ConnectionsStatus } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { copyText } from '../lib/format.ts';
import { keys, queryClient } from '../lib/queries.ts';
import { attempt, confirmDialog, toast } from '../lib/store.ts';
import { Field, Notice, Spinner } from '../ui/kit.tsx';

const QUERY = ['connections'] as const;

function useConnections() {
  return useQuery({ queryKey: QUERY, queryFn: () => api.get<ConnectionsStatus>('/api/connections') });
}

function store(next: ConnectionsStatus): void {
  queryClient.setQueryData(QUERY, next);
  // Kütüphanedeki "Drive'a gönder" ve markadaki "Instagram'dan tanı" düğmeleri bu bayraklara bakar.
  void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
}

function Card({ icon, title, status, children }: { icon: React.ReactNode; title: string; status: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-sunken text-ink-2 [&_svg]:h-5 [&_svg]:w-5">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[1rem] font-semibold">{title}</h3>
          <div className="mt-0.5 text-[0.88rem] text-ink-2">{status}</div>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Connected({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-ok">
      <Check className="h-3.5 w-3.5" /> {children}
    </span>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-4 text-[0.88rem] text-ink-2">
      <summary className="cursor-pointer font-medium text-ink">Nasıl bağlanır?</summary>
      <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 leading-relaxed">{children}</ol>
    </details>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="inline-flex items-center gap-0.5 text-accent-text underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
      {children}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function DriveCard({ status }: { status: ConnectionsStatus['drive'] }) {
  const [editing, setEditing] = useState(!status.configured);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const next = await attempt(() => api.put<ConnectionsStatus>('/api/connections/drive', { clientId, clientSecret }), 'OAuth istemcisi kaydedildi.');
    setBusy(false);
    if (!next) return;
    store(next);
    setEditing(false);
    setClientSecret('');
  };

  const connect = async () => {
    setBusy(true);
    const result = await attempt(() => api.post<{ url: string }>('/api/connections/drive/connect'));
    if (result) window.location.href = result.url;
    else setBusy(false);
  };

  const disconnect = async () => {
    if (!(await confirmDialog({ title: 'Google Drive bağlantısı kaldırılsın mı?', body: 'Drive’a yüklenmiş dosyalar yerinde kalır; Bellek yeni dosya gönderemez ve otomatik Drive yedeği kapanır. İzin Google hesabınızdan da geri alınır.', confirm: 'Kaldır', danger: true }))) return;
    const next = await attempt(() => api.del<ConnectionsStatus>('/api/connections/drive'), 'Google Drive bağlantısı kaldırıldı.');
    if (next) store(next);
  };

  return (
    <Card
      icon={<HardDrive />}
      title="Google Drive"
      status={
        status.connected ? (
          <Connected>{status.account ? `${status.account} hesabına bağlı` : 'Bağlı'}</Connected>
        ) : status.configured ? (
          'OAuth istemcisi kayıtlı; bağlanmak için Google ile oturum açın.'
        ) : (
          'Kütüphaneden dosya gönderin, tüm verinizi her gün otomatik yedekleyin.'
        )
      }
    >
      {editing ? (
        <div className="flex flex-col gap-3">
          <Field label="OAuth istemci kimliği">
            <input className="input font-mono !text-[0.84rem]" placeholder="…apps.googleusercontent.com" value={clientId} onChange={(event) => setClientId(event.target.value)} />
          </Field>
          <Field label="İstemci gizli anahtarı" hint={status.configured ? 'Boş bırakırsanız kayıtlı anahtar kalır.' : undefined}>
            <input className="input font-mono !text-[0.84rem]" type="password" autoComplete="off" placeholder="GOCSPX-…" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy || !clientId.trim()} onClick={() => void save()}>
              {busy && <Spinner />} Kaydet
            </button>
            {status.configured && (
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setEditing(false)}>Vazgeç</button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {status.connected ? (
            <button type="button" className="btn btn-outline" onClick={() => void disconnect()}>
              <Unplug /> Bağlantıyı kaldır
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void connect()}>
              {busy ? <Spinner /> : <HardDrive />} Google ile bağlan
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
            İstemciyi değiştir{status.clientIdHint ? ` (${status.clientIdHint})` : ''}
          </button>
        </div>
      )}
      <Steps>
        <li>
          <A href="https://console.cloud.google.com/projectcreate">Google Cloud’da</A> bir proje açın (ücretsiz) ve{' '}
          <A href="https://console.cloud.google.com/apis/library/drive.googleapis.com">Google Drive API</A>’yi etkinleştirin.
        </li>
        <li>
          <A href="https://console.cloud.google.com/auth/branding">OAuth izin ekranını</A> “Harici” olarak kurun; ardından <A href="https://console.cloud.google.com/auth/audience">Kitle</A> sayfasında “Uygulamayı yayınla”ya basın. “Test” durumunda kalırsa Google bağlantıyı 7 günde bir düşürür ve otomatik yedek durur.
        </li>
        <li>
          <A href="https://console.cloud.google.com/auth/clients">İstemciler</A> › “İstemci oluştur” › “Web uygulaması”. “Yetkili yönlendirme URI’leri”ne şunu ekleyin:
          <span className="mt-1.5 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-sunken px-2.5 py-1.5 text-[0.8rem]">{status.redirectUri}</code>
            <button
              type="button"
              className="btn btn-ghost btn-sm flex-none"
              onClick={() => void copyText(status.redirectUri).then((ok) => ok && toast('Adres kopyalandı.', 'ok'))}
            >
              <Copy /> Kopyala
            </button>
          </span>
        </li>
        <li>Verilen istemci kimliğini ve gizli anahtarı buraya yapıştırıp “Google ile bağlan”a basın.</li>
        <li>Bellek yalnızca “drive.file” izni ister: Drive’da sadece kendi açtığı klasörleri ve gönderdiği dosyaları görür.</li>
      </Steps>
    </Card>
  );
}

function InstagramCard({ status }: { status: ConnectionsStatus['instagram'] }) {
  const [token, setToken] = useState('');
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    const next = await attempt(() => api.put<ConnectionsStatus>('/api/connections/instagram', { token, appId, appSecret }));
    setBusy(false);
    if (!next) return;
    store(next);
    setToken('');
    setAppSecret('');
    toast(`Instagram bağlandı${next.instagram.username ? ` (@${next.instagram.username})` : ''}.`, 'ok');
  };

  const disconnect = async () => {
    if (!(await confirmDialog({ title: 'Instagram bağlantısı kaldırılsın mı?', body: 'Daha önce içe aktarılan gönderiler ve görseller yerinde kalır.', confirm: 'Kaldır', danger: true }))) return;
    const next = await attempt(() => api.del<ConnectionsStatus>('/api/connections/instagram'), 'Instagram bağlantısı kaldırıldı.');
    if (next) store(next);
  };

  return (
    <Card
      icon={<Camera />}
      title="Instagram"
      status={
        status.connected ? (
          <Connected>
            {status.username ? `@${status.username}` : 'Bağlı'}
            {status.page ? ` · ${status.page}` : ''}
          </Connected>
        ) : (
          'Markanın Instagram hesabını Hafıza’ya aktarın: profil, gönderiler, sonuçlar, renkler ve ses tonu.'
        )
      }
    >
      {status.connected ? (
        <button type="button" className="btn btn-outline" onClick={() => void disconnect()}>
          <Unplug /> Bağlantıyı kaldır
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label="Meta erişim anahtarı">
            <input className="input font-mono !text-[0.84rem]" type="password" autoComplete="off" placeholder="EAAG…" value={token} onChange={(event) => setToken(event.target.value)} />
          </Field>
          <details className="text-[0.88rem]">
            <summary className="cursor-pointer text-ink-2">Anahtarın süresi dolmasın (isteğe bağlı)</summary>
            <p className="hint mt-1.5">Uygulama kimliği ve gizli anahtarını da verirseniz kısa ömürlü anahtar uzun ömürlüye çevrilir ve süresi dolmayan sayfa anahtarı saklanır.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Field label="Uygulama kimliği">
                <input className="input font-mono !text-[0.84rem]" value={appId} onChange={(event) => setAppId(event.target.value)} />
              </Field>
              <Field label="Uygulama gizli anahtarı">
                <input className="input font-mono !text-[0.84rem]" type="password" autoComplete="off" value={appSecret} onChange={(event) => setAppSecret(event.target.value)} />
              </Field>
            </div>
          </details>
          <div>
            <button type="button" className="btn btn-primary" disabled={busy || !token.trim()} onClick={() => void connect()}>
              {busy ? <Spinner /> : <Camera />} Bağla
            </button>
          </div>
        </div>
      )}
      <Steps>
        <li>Ajansınızın Instagram hesabı işletme ya da içerik üreticisi hesabı olmalı ve bir Facebook sayfasına bağlı olmalı.</li>
        <li>
          <A href="https://developers.facebook.com/apps/creation/">Meta for Developers</A>’ta bir uygulama açın (“Diğer” › “İşletme”) ve ürünlerden “Instagram”ı (Facebook ile giriş) ekleyin.
        </li>
        <li>
          <A href="https://developers.facebook.com/tools/explorer/">Graph API Gezgini</A>’nde uygulamanızı seçin; izinlere <code>instagram_basic</code>, <code>pages_show_list</code>,{' '}
          <code>pages_read_engagement</code> ekleyip “Generate Access Token”a basın.
        </li>
        <li>Anahtarı buraya yapıştırın. Uygulama kimliği ve gizli anahtarı (Uygulama ayarları › Temel) da verirseniz bağlantı kalıcı olur.</li>
        <li>
          Sonra Hafıza’da markayı açıp “Instagram’dan tanı”ya basın. Herkese açık her işletme ve içerik üreticisi hesabı okunabilir; kişisel hesaplar Instagram API’siyle okunamaz.
        </li>
      </Steps>
    </Card>
  );
}

/** Ayarlar › Entegrasyonlar'ın üst kısmı: Google Drive ve Instagram. */
export function ConnectionsSection() {
  const connections = useConnections();
  const [params, setParams] = useSearchParams();

  // Google onay ekranından dönüş.
  useEffect(() => {
    const drive = params.get('drive');
    if (!drive) return;
    if (drive === 'bagli') toast('Google Drive bağlandı.', 'ok');
    else toast(params.get('neden') || 'Google Drive bağlanamadı.', 'error');
    void queryClient.invalidateQueries({ queryKey: QUERY });
    void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
    setParams({}, { replace: true });
  }, [params, setParams]);

  return (
    <div className="mb-10">
      <h2 className="text-[1.08rem] font-semibold">Bağlantılar</h2>
      <p className="mt-1 max-w-[40rem] text-[0.93rem] leading-relaxed text-ink-2">
        Anahtarlar yalnızca bu bilgisayarda, yedeklere girmeyen ayrı bir dosyada durur.
      </p>
      {connections.isLoading ? (
        <div className="grid h-32 place-items-center text-ink-3"><Spinner /></div>
      ) : connections.error ? (
        <div className="mt-4"><Notice level="error">Bağlantılar yüklenemedi: {(connections.error as Error).message}</Notice></div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <DriveCard status={connections.data!.drive} />
          <InstagramCard status={connections.data!.instagram} />
        </div>
      )}
    </div>
  );
}
