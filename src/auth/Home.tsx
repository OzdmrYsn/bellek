import { Check, Copy, Plus, Ticket, Users, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { AuthState } from '../../shared/types.ts';
import { forgetAccount, rememberedAccounts, type RememberedAccount } from '../lib/accounts.ts';
import { api } from '../lib/api.ts';
import { adoptSession } from '../lib/auth.ts';
import { copyText, cx } from '../lib/format.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Logo, Spinner, UserAvatar } from '../ui/kit.tsx';
import { PasswordInput } from './AuthScreens.tsx';
import { ContactSheet, FilmDefs, FilmFrame, type SceneKind } from './ContactSheet.tsx';

/** Giriş ve ilk kurulum sayfalarının iskeleti: solda form, sağda (telefonda üstte) kontakt baskı. */
export function FrontDoor({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto bg-bg">
      <FilmDefs />
      <div className="grid min-h-full lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Stage className="max-lg:h-[clamp(15rem,40vh,22rem)] lg:order-2" />
        <main className="flex min-w-0 flex-col px-6 pt-7 pb-10 sm:px-10 lg:px-[clamp(2.5rem,5vw,5rem)] lg:pt-10">
          <Link to="/" className="flex w-fit items-center gap-2.5 rounded-md text-[0.98rem] font-semibold tracking-[-0.01em]" aria-label="Bellek ana sayfası">
            <Logo size={26} /> Bellek
          </Link>
          <div className="my-auto w-full max-w-[25.5rem] pt-10 lg:pt-14">{children}</div>
        </main>
      </div>
    </div>
  );
}

/** Masadaki kontakt baskı: koyu zemin, hafif eğik, kenardan taşan. */
function Stage({ className }: { className?: string }) {
  return (
    <div className={cx('relative overflow-hidden bg-stage', className)} aria-hidden="true">
      <ContactSheet
        seed="Bellek"
        loupe
        className="absolute top-[7%] left-[6%] w-[150%] max-w-none -rotate-[3deg] shadow-[0_28px_60px_-10px_rgb(0_0_0/0.7)] lg:top-[9%] lg:left-[8%] lg:w-[140%]"
      />
      {/* İçeriğe bakan kenarda baskının üstüne düşen hafif gölge: masa ile sayfa birleşir. */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,oklch(0_0_0/0.35),transparent_35%)] lg:bg-[linear-gradient(to_right,oklch(0_0_0/0.4),transparent_22%)]" />
    </div>
  );
}

function useLogin() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const login = async (email: string, password: string) => {
    setBusy(true);
    setError('');
    try {
      adoptSession(await api.post<AuthState>('/api/auth/login', { email, password }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Giriş yapılamadı.');
      setBusy(false);
    }
  };
  return { busy, error, login, clear: () => setError('') };
}

function ForgotHint({ local }: { local: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-[0.84rem]">
      <button type="button" className="text-ink-3 underline-offset-2 hover:text-ink hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
        Şifremi unuttum
      </button>
      {open && (
        <p className="mt-1.5 leading-relaxed text-ink-2">
          Takım yöneticiniz şifrenizi Ayarlar › Takım’dan sıfırlayabilir. Takımın sahibiyseniz {local ? 'bu bilgisayarda' : 'Bellek’in kurulu olduğu bilgisayarda'}{' '}
          terminalde <code className="font-mono text-[0.92em] text-ink">npm run sifre-sifirla</code> komutunu çalıştırın.
        </p>
      )}
    </div>
  );
}

/** Hatırlanan bir hesabın satırı; tıklanınca altında şifre alanı açılır. */
function AccountRow({ account, open, onOpen, onForget, local }: {
  account: RememberedAccount;
  open: boolean;
  onOpen: () => void;
  onForget: () => void;
  local: boolean;
}) {
  const [password, setPassword] = useState('');
  const { busy, error, login, clear } = useLogin();
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) field.current?.querySelector('input')?.focus({ preventScroll: true });
    else {
      setPassword('');
      clear();
    }
  }, [open]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (password) void login(account.email, password);
  };

  return (
    <li className={cx('rounded-2xl transition-[background-color,box-shadow] duration-200', open && 'bg-surface shadow-[var(--shadow-pop)] ring-1 ring-line')}>
      <div className="group/account relative">
        <button
          type="button"
          aria-expanded={open}
          onClick={onOpen}
          className={cx('flex w-full min-w-0 items-center gap-3.5 rounded-2xl py-2.5 pr-11 pl-2.5 text-left transition-colors', !open && 'hover:bg-sunken')}
        >
          <UserAvatar user={{ name: account.name || account.email, avatarUrl: account.avatar }} size={42} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.98rem] font-medium">{account.name || account.email}</span>
            <span className="block truncate text-[0.86rem] text-ink-3">{account.email}</span>
          </span>
        </button>
        {!open && (
          <button
            type="button"
            onClick={onForget}
            aria-label={`${account.email} hesabını bu cihazdaki listeden kaldır`}
            title="Bu cihazdaki listeden kaldır"
            className="absolute top-1/2 right-2.5 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-ink-3 opacity-0 transition-opacity group-hover/account:opacity-100 hover:bg-line hover:text-ink focus-visible:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="unfold" data-open={open}>
        <div inert={!open}>
          <form onSubmit={submit} className="flex flex-col gap-2.5 px-3 pt-1 pb-3.5">
            <input type="email" className="hidden" autoComplete="username" value={account.email} readOnly tabIndex={-1} aria-hidden="true" />
            <div ref={field}>
              <PasswordInput label={`${account.email} için şifre`} placeholder="Şifre" autoComplete="current-password" invalid={!!error} value={password} onChange={setPassword} />
            </div>
            {error && <p className="text-[0.85rem] text-danger" role="alert">{error}</p>}
            <div className="flex items-center justify-between gap-3">
              <ForgotHint local={local} />
              <button type="submit" className="btn btn-primary flex-none" disabled={busy || !password}>
                {busy && <Spinner />} Giriş yap
              </button>
            </div>
          </form>
        </div>
      </div>
    </li>
  );
}

/** E-posta ve şifreyle giriş; listede olmayan bir hesap için. */
function EmailLogin({ local, autoFocus }: { local: boolean; autoFocus: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, login } = useLogin();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (email.trim() && password) void login(email.trim(), password);
      }}
      className="flex flex-col gap-2.5"
    >
      <input
        type="email"
        className="input"
        placeholder="E-posta"
        aria-label="E-posta"
        autoComplete="username"
        autoFocus={autoFocus}
        aria-invalid={!!error || undefined}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <PasswordInput label="Şifre" placeholder="Şifre" autoComplete="current-password" invalid={!!error} value={password} onChange={setPassword} />
      {error && <p className="text-[0.85rem] text-danger" role="alert">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <ForgotHint local={local} />
        <button type="submit" className="btn btn-primary flex-none" disabled={busy || !email.trim() || !password}>
          {busy && <Spinner />} Giriş yap
        </button>
      </div>
    </form>
  );
}

function inviteToken(text: string): string | null {
  const trimmed = text.trim();
  const fromLink = /\/davet\/([A-Za-z0-9_-]+)/.exec(trimmed);
  if (fromLink) return fromLink[1];
  return /^[A-Za-z0-9_-]{16,}$/.test(trimmed) ? trimmed : null;
}

function JoinWithInvite({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(defaultOpen);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const go = (event: FormEvent) => {
    event.preventDefault();
    const token = inviteToken(link);
    if (!token) return setError('Bu bir davet bağlantısına benzemiyor. Davet bağlantısının sonu …/davet/ ile başlayan bir koddur.');
    navigate(`/davet/${token}`);
  };
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2.5 text-[0.92rem] text-ink-2 hover:text-ink">
        <Ticket className="h-4 w-4 text-ink-3" /> Davet bağlantınız mı var?
      </button>
      <div className="unfold" data-open={open}>
        <div inert={!open}>
          <form onSubmit={go} className="flex flex-col gap-2 pt-3 pl-[1.625rem]">
            <p className="text-[0.86rem] leading-relaxed text-ink-3">
              Hesapları takımın sahibi açar: size bir davet bağlantısı ve ilk şifrenizi gönderir. Bağlantıyı buraya yapıştırın.
            </p>
            <div className="flex gap-2">
              <input
                className="input min-w-0 flex-1"
                autoFocus={defaultOpen}
                placeholder="Davet bağlantısı"
                aria-label="Davet bağlantısı"
                aria-invalid={!!error || undefined}
                value={link}
                onChange={(event) => {
                  setLink(event.target.value);
                  setError('');
                }}
              />
              <button type="submit" className="btn btn-outline flex-none" disabled={!link.trim()}>Devam et</button>
            </div>
            {error && <p className="text-[0.84rem] text-danger" role="alert">{error}</p>}
          </form>
        </div>
      </div>
    </div>
  );
}

/** Aynı bilgisayarda ikinci bir takım: ayrı veri klasörü ve ayrı adresle ikinci bir Bellek. */
function NewTeamDialog({ machine, open, onClose }: { machine: NonNullable<AuthState['machine']>; open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const port = machine.port + 1;
  const folder = `${machine.dataDir.replace(/[\\/]+$/, '')}-2`;
  const command = machine.platform === 'win32'
    ? `$env:BELLEK_DATA_DIR="${folder}"; $env:PORT="${port}"; npm start`
    : `BELLEK_DATA_DIR="${folder}" PORT=${port} npm start`;
  const address = `http://localhost:${port}`;

  return (
      <Dialog
        open={open}
        onClose={onClose}
        title="Bu bilgisayarda yeni bir takım"
        description="Her Bellek bir takıma aittir. Yeni takım, verileri ayrı bir klasörde duran ikinci bir Bellek olarak açılır; iki takımın hafızası, kütüphanesi ve hesapları birbirine karışmaz."
        footer={<button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>}
      >
        <ol className="flex flex-col gap-5 text-[0.93rem] leading-relaxed">
          <li className="flex gap-3.5">
            <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-sunken text-[0.8rem] font-semibold">1</span>
            <div className="min-w-0 flex-1">
              <p>Bellek’in proje klasöründe yeni bir terminal açıp şunu çalıştırın:</p>
              <div className="mt-2 flex items-start gap-2 rounded-xl bg-stage p-3 text-stage-ink">
                <code className="min-w-0 flex-1 font-mono text-[0.8rem] leading-relaxed break-all">{command}</code>
                <button
                  type="button"
                  className="grid h-7 w-7 flex-none place-items-center rounded-md text-stage-ink/70 hover:bg-white/10 hover:text-stage-ink"
                  aria-label="Komutu kopyala"
                  title="Kopyala"
                  onClick={async () => {
                    if (await copyText(command)) {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    }
                  }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </li>
          <li className="flex gap-3.5">
            <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-sunken text-[0.8rem] font-semibold">2</span>
            <p className="min-w-0 flex-1">
              <a href={address} target="_blank" rel="noreferrer" className="font-medium text-accent-text underline underline-offset-2">{address.replace('http://', '')}</a> adresini açın; ilk hesabı açan yeni takımın sahibi olur.
            </p>
          </li>
          <li className="flex gap-3.5">
            <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-sunken text-[0.8rem] font-semibold">3</span>
            <p className="min-w-0 flex-1">
              İki takıma aynı anda girebilirsiniz; biri ötekinin oturumunu kapatmaz. Var olan takım {`localhost:${machine.port}`} adresinde çalışmaya devam eder.
            </p>
          </li>
        </ol>
    </Dialog>
  );
}

function NewTeamLink({ machine }: { machine: NonNullable<AuthState['machine']> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2.5 text-[0.92rem] text-ink-2 hover:text-ink">
        <Users className="h-4 w-4 text-ink-3" /> Yeni bir takım mı kuracaksınız?
      </button>
      <NewTeamDialog machine={machine} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * Giriş sayfası (/giris; oturum düşünce açık kalan sayfa da burayı gösterir). Bu cihazda giriş
 * yapılmış hesaplar listelenir; takımın adı giriş yapmadan gösterilmez.
 */
export function LoginScreen({ state }: { state: AuthState }) {
  const [accounts, setAccounts] = useState(rememberedAccounts);
  // Açık satır: hatırlanan bir hesabın kimliği ya da "başka hesap" için `other`.
  const [open, setOpen] = useState<string | null>(null);
  const local = !!state.machine;
  const location = useLocation();

  return (
    <FrontDoor>
      <h1 className="text-[clamp(2.4rem,4.4vw,3.6rem)] leading-[1] font-semibold tracking-[-0.035em]">Giriş yapın</h1>
      <p className="mt-4 text-[1.02rem] leading-relaxed text-ink-2">
        {accounts.length ? 'Bu cihazda daha önce giriş yapılmış hesaplardan birini seçin.' : 'E-posta adresiniz ve şifrenizle girin.'}
      </p>

      <div className="mt-8">
        {accounts.length ? (
          <ul className="-mx-2.5 flex flex-col gap-1">
            {accounts.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                local={local}
                open={open === account.id}
                onOpen={() => setOpen(open === account.id ? null : account.id)}
                onForget={() => {
                  const next = forgetAccount(account.id);
                  setAccounts(next);
                }}
              />
            ))}
            <li className={cx('rounded-2xl transition-[background-color,box-shadow] duration-200', open === 'other' && 'bg-surface shadow-[var(--shadow-pop)] ring-1 ring-line')}>
              <button
                type="button"
                aria-expanded={open === 'other'}
                onClick={() => setOpen(open === 'other' ? null : 'other')}
                className={cx('flex w-full items-center gap-3.5 rounded-2xl px-2.5 py-2.5 text-left', open !== 'other' && 'hover:bg-sunken')}
              >
                <span className="grid h-[42px] w-[42px] flex-none place-items-center rounded-full border border-dashed border-line-strong text-ink-3">
                  <Plus className="h-4 w-4" />
                </span>
                <span className="text-[0.98rem] font-medium">Başka bir hesapla giriş yapın</span>
              </button>
              <div className="unfold" data-open={open === 'other'}>
                <div inert={open !== 'other'}>
                  <div className="px-3 pt-1 pb-3.5">{open === 'other' && <EmailLogin local={local} autoFocus />}</div>
                </div>
              </div>
            </li>
          </ul>
        ) : (
          <EmailLogin local={local} autoFocus />
        )}
      </div>

      <div className="mt-12 flex flex-col gap-3.5 border-t border-line pt-6">
        <JoinWithInvite defaultOpen={location.hash === '#davet'} />
        {state.machine && <NewTeamLink machine={state.machine} />}
      </div>
    </FrontDoor>
  );
}

/** İlk açılış: henüz hiç hesap yok; ana sayfanın kapısında takım kurulur. */
export function SetupIntro({ children }: { children: ReactNode }) {
  return (
    <FrontDoor>
      <h1 className="text-[clamp(2.4rem,4.4vw,3.6rem)] leading-[1] font-semibold tracking-[-0.035em] text-balance">Takımınızı kurun</h1>
      <p className="mt-4 text-[1.02rem] leading-relaxed text-ink-2">
        İlk hesabı açan takımın sahibi olur. Ekip arkadaşlarınızı sonra Ayarlar › Takım’dan eklersiniz.
      </p>
      <div className="mt-8">{children}</div>
    </FrontDoor>
  );
}

/** Ana sayfadaki adımlar: bir markayla çalışmanın baştan sona yolu. Her biri şeridin bir karesi. */
const STEPS: { kind: SceneKind; title: string; body: string }[] = [
  { kind: 'golden', title: 'Tanıtın', body: 'Kişileri, markaları ve ürünleri fotoğraflarıyla bir kez kaydedin. Renkler, yazı tipleri ve ses tonu hafızada durur.' },
  { kind: 'studio', title: 'Üretin', body: 'Sohbette @ ile çağırın; görsel, video ve metin kişinin yüzüne, markanın rengine ve diline uygun çıkar.' },
  { kind: 'botanic', title: 'Hazırlayın', body: 'Her platform için gönderiyi ölçüsü ve metniyle hazırlayın. Paylaşmadan önce Bellek eksikleri söyler.' },
  { kind: 'sea', title: 'Onaylatın', body: 'Müşteriniz hesap açmadan bir bağlantıdan bakar; onaylar ya da düzeltme ister.' },
  { kind: 'night', title: 'Yayınlayın', body: 'Takvim yayın zamanını hatırlatır. Sonuçları girdiğinizde neyin işe yaradığı hafızaya not olur.' },
];

const FACTS: { term: string; detail: string }[] = [
  { term: 'Hafıza, kütüphane, gönderiler', detail: 'Bellek’in çalıştığı bilgisayarda, kendi klasöründe durur. Kodu güncellemek ya da silmek verilere dokunmaz.' },
  { term: 'Yapay zekâ', detail: 'Bellek kendi başına model çalıştırmaz; sizin API anahtarlarınızla, seçtiğiniz sağlayıcılara bağlanır.' },
  { term: 'Yedekler', detail: 'Kendiliğinden alınır; isterseniz harici bir diske ya da bulut klasörüne de kopyalanır.' },
  { term: 'Takım', detail: 'Hesapları takımın sahibi açar; her üyenin kendi şifresi ve yetkileri vardır.' },
];

/**
 * Ana sayfa: oturum yokken `/` adresi. Bellek'in ne olduğunu anlatır ve üç yola açılır: giriş
 * yapmak, davetle katılmak, (bu bilgisayardan açıldıysa) yeni bir takım kurmak. Takıma ait hiçbir
 * bilgi, adı bile, burada görünmez.
 */
export function HomePage({ state }: { state: AuthState }) {
  const navigate = useNavigate();
  const [newTeam, setNewTeam] = useState(false);

  return (
    <div className="h-full overflow-y-auto bg-bg">
      <FilmDefs />
      {/* Koyu masa: baskı sağda, kenarlardan taşar; metin solda, ışığın düştüğü yerde. */}
      <section className="on-stage relative isolate overflow-hidden" aria-labelledby="bellek-baslik">
        <nav className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-4 px-6 pt-6 sm:px-10 lg:px-[clamp(2.5rem,5vw,5rem)] lg:pt-9">
          <span className="flex items-center gap-2.5 text-[0.98rem] font-semibold tracking-[-0.01em]">
            <Logo size={26} /> Bellek
          </span>
          <Link to="/giris" className="rounded-md text-[0.92rem] font-medium text-ink-2 hover:text-ink">Giriş yap</Link>
        </nav>
        <div className="relative h-[clamp(17rem,48vh,27rem)] overflow-hidden lg:absolute lg:inset-0 lg:h-auto">
          <ContactSheet
            seed="Bellek"
            loupe
            className="absolute top-[19%] left-[6%] w-[155%] max-w-none -rotate-[4deg] shadow-[0_40px_80px_-20px_oklch(0_0_0/0.9)] lg:top-[11%] lg:left-[45%] lg:w-[80%]"
          />
          {/* Işık soldan düşer: baskının metne yakın kenarı masanın karanlığına karışır. */}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--bg),transparent_38%)] lg:bg-[linear-gradient(90deg,var(--bg)_34%,transparent_60%)]" />
        </div>
        <div className="relative z-10 px-6 pb-16 sm:px-10 lg:flex lg:min-h-[min(100svh,60rem)] lg:max-w-[44rem] lg:flex-col lg:justify-center lg:px-[clamp(2.5rem,5vw,5rem)] lg:pt-24 lg:pb-24">
          <h1 id="bellek-baslik" className="text-[clamp(3rem,6vw,5.6rem)] leading-[0.94] font-semibold tracking-[-0.045em] text-balance">
            Hafızası olan yaratıcı stüdyo.
          </h1>
          <p className="mt-7 max-w-[36ch] text-[1.1rem] leading-relaxed text-ink-2">
            Kişilerinizi, markalarınızı ve ürünlerinizi bir kez tanıtın. Bellek görselleri, videoları ve gönderileri onlara sadık kalarak üretir;
            takvime yerleştirir, müşterinize onaylatır.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary h-12 px-6 text-[1rem]" onClick={() => navigate('/giris')}>
              Giriş yap
            </button>
            {state.machine ? (
              <button type="button" className="btn btn-outline h-12 px-6 text-[1rem]" onClick={() => setNewTeam(true)}>
                Yeni takım kur
              </button>
            ) : (
              <button type="button" className="btn btn-outline h-12 px-6 text-[1rem]" onClick={() => navigate('/giris#davet')}>
                Davet bağlantım var
              </button>
            )}
          </div>
          {state.machine && (
            <p className="mt-6 text-[0.92rem] text-ink-3">
              Davet mi aldınız?{' '}
              <Link to="/giris#davet" className="text-ink-2 underline underline-offset-2 hover:text-ink">Bağlantıyla katılın</Link>
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="nasil-calisir">
        <div className="mx-auto max-w-[76rem] px-6 py-20 sm:px-10 lg:py-28">
          <h2 id="nasil-calisir" className="max-w-[20ch] text-[clamp(1.9rem,3.2vw,2.8rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            Bir markanın içeriği, baştan sona tek yerde.
          </h2>
          <ol className="mt-12 grid gap-y-7 md:grid-cols-5 md:gap-y-0">
            {STEPS.map((step, index) => (
              <li key={step.kind} className="max-md:flex max-md:items-center max-md:gap-5">
                <FilmFrame kind={step.kind} seed="Bellek" number={index + 1} className="block w-full max-md:w-[42%] max-md:flex-none" />
                <div className="md:mt-5 md:pr-6">
                  <h3 className="text-[1.08rem] font-semibold tracking-[-0.01em]">{step.title}</h3>
                  <p className="mt-1.5 text-[0.93rem] leading-relaxed text-ink-2">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="verileriniz" className="border-t border-line bg-sunken">
        <div className="mx-auto grid max-w-[76rem] gap-10 px-6 py-20 sm:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
          <h2 id="verileriniz" className="max-w-[14ch] text-[clamp(1.9rem,3.2vw,2.8rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            Verileriniz sizde.
          </h2>
          <dl className="divide-y divide-line border-y border-line">
            {FACTS.map((fact) => (
              <div key={fact.term} className="grid gap-1 py-5 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6">
                <dt className="font-medium">{fact.term}</dt>
                <dd className="text-[0.96rem] leading-relaxed text-ink-2">{fact.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[76rem] items-center justify-between gap-4 px-6 py-8 sm:px-10">
          <span className="flex items-center gap-2.5 text-[0.92rem] font-semibold">
            <Logo size={22} /> Bellek
          </span>
          <Link to="/giris" className="text-[0.92rem] font-medium text-ink-2 hover:text-ink">Giriş yap</Link>
        </div>
      </footer>

      {state.machine && <NewTeamDialog machine={state.machine} open={newTeam} onClose={() => setNewTeam(false)} />}
    </div>
  );
}
