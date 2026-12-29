import { useQueryClient } from '@tanstack/react-query';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router';
import { InviteScreen, SetupScreen, Splash, WelcomeScreen } from './auth/AuthScreens.tsx';
import { HomePage, LoginScreen } from './auth/Home.tsx';
import { PostEditorRoute } from './content/PostEditor.tsx';
import { PostsPage } from './content/PostsPage.tsx';
import { CampaignReviewPage } from './content/CampaignReviewPage.tsx';
import { ReviewPage } from './content/ReviewPage.tsx';
import { PortalPage } from './content/PortalPage.tsx';
import { rememberAccount } from './lib/accounts.ts';
import { authKey, useAuth } from './lib/auth.ts';
import { useLive } from './lib/live.ts';
import { useBootstrap } from './lib/queries.ts';
import { dayKey } from './lib/format.ts';
import { applyTheme, useUI } from './lib/store.ts';
import { AssetPickerHost } from './library/AssetPicker.tsx';
import { LibraryPage } from './library/LibraryPage.tsx';
import { Lightbox } from './library/Lightbox.tsx';
import { PeopleDialogHost } from './library/PeopleDialog.tsx';
import { EntityPage } from './memory/EntityPage.tsx';
import { MemoryPage } from './memory/MemoryPage.tsx';
import { CommandPalette } from './shell/CommandPalette.tsx';
import { Shell } from './shell/Shell.tsx';
import { StudioPage } from './studio/StudioPage.tsx';
import { ConfirmHost } from './ui/Dialog.tsx';
import { PageLoader, Spinner, Toasts } from './ui/kit.tsx';

const TodayPage = lazy(() => import('./content/TodayPage.tsx'));
const CalendarPage = lazy(() => import('./content/CalendarPage.tsx'));
const DesignsPage = lazy(() => import('./design/DesignsPage.tsx'));
const DesignEditorPage = lazy(() => import('./design/DesignEditor.tsx'));
const SettingsPage = lazy(() => import('./settings/SettingsPage.tsx'));
const WhatsNewPage = lazy(() => import('./shell/WhatsNew.tsx'));
const BrandGuidePage = lazy(() => import('./memory/BrandGuide.tsx'));
const MonthlyReportPage = lazy(() => import('./content/MonthlyReport.tsx'));
const ResultsPage = lazy(() => import('./content/ResultsPage.tsx'));

/** Onay bağlantıları oturum ve uygulama verisi gerektirmez; kabuğun dışında açılır. */
export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  // Kampanya onayı: tek bağlantı, kampanyanın bütün gönderileri.
  const campaignToken = matchPath('/onay/kampanya/:token', location.pathname)?.params.token;
  if (campaignToken) return <CampaignReviewPage token={campaignToken} />;
  const token = matchPath('/onay/:token', location.pathname)?.params.token;
  if (token) return <ReviewPage token={token} />;
  // Müşteri portalı: markanın paylaşılan gönderileri, hesapsız (isteğe bağlı şifreyle).
  const portal = matchPath('/portal/:token', location.pathname)?.params.token;
  if (portal) return <PortalPage token={portal} />;
  // Davet bağlantısı: giriş yapılınca ana sayfaya dönülür, ilk giriş adımı oradan sürer.
  const invite = matchPath('/davet/:token', location.pathname)?.params.token;
  if (invite) return <InviteScreen token={invite} onDone={() => navigate('/', { replace: true })} />;
  return <Studio />;
}

function Studio() {
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const theme = useUI((state) => state.theme);
  const auth = useAuth();
  const user = auth.data?.user ?? null;
  // Açılış verisi yalnızca oturum açık, ilk giriş adımı tamam ve şifre üyenin kendi şifresiyse istenir.
  const pending = !!user && (!user.onboarded || user.mustChangePassword);
  const allowed = !!user && !pending;
  const boot = useBootstrap(allowed);
  useLive(allowed && !!boot.data);

  useEffect(() => applyTheme(theme), [theme]);

  // Giriş yapan hesap bu cihazda hatırlanır: çıkınca ana sayfada tek tıkla seçilebilir.
  const remembered = allowed ? user : null;
  useEffect(() => {
    if (remembered) void rememberAccount(remembered);
  }, [remembered?.id, remembered?.name, remembered?.avatarUrl]);

  // Günün ilk açılışı Bugün ekranıyla başlar; sonra "/" yine Stüdyo'dur. Markası olmayan yeni
  // kurulumda gösterilecek iş yoktur, Stüdyo açılır.
  const opened = useRef(false);
  const ready = allowed && !!boot.data;
  useEffect(() => {
    if (!ready || opened.current) return;
    opened.current = true;
    if (location.pathname !== '/' || !boot.data?.entities.some((entity) => entity.type === 'brand')) return;
    try {
      const today = dayKey(new Date());
      if (localStorage.getItem('bellek:bugun') === today) return;
      localStorage.setItem('bellek:bugun', today);
      navigate('/bugun', { replace: true });
    } catch {
      // Saklama kapalıysa her açılışta yönlendirmek yerine Stüdyo'da kalınır.
    }
  }, [ready]);

  // Oturum sonradan düşerse (süresi doldu, hesap kapatıldı) giriş ekranına dön.
  useEffect(() => {
    const onExpired = () => void client.invalidateQueries({ queryKey: authKey });
    window.addEventListener('bellek:oturum', onExpired);
    return () => window.removeEventListener('bellek:oturum', onExpired);
  }, [client]);

  if (auth.data && !user) {
    return (
      <>
        {auth.data.setup ? (
          <SetupScreen state={auth.data} />
        ) : location.pathname === '/' ? (
          <HomePage state={auth.data} />
        ) : (
          // Giriş sayfası; oturum bir sayfadayken düştüyse de burası açılır ve girince o sayfaya dönülür.
          <LoginScreen state={auth.data} />
        )}
        <Toasts />
      </>
    );
  }
  if (auth.data && user && pending) {
    return (
      <>
        <WelcomeScreen state={auth.data} />
        <Toasts />
      </>
    );
  }

  if (!boot.data) {
    if (auth.isError || boot.isError) {
      return (
        <Splash>
          <h1 className="mt-5 text-lg font-semibold">Sunucuya ulaşılamıyor</h1>
          <p className="mt-1.5 text-[0.93rem] leading-relaxed text-ink-2">
            Bellek sunucusu çalışmıyor olabilir. Terminalde <code className="meta">npm run dev</code> komutunun açık olduğundan emin olun.
          </p>
          <button
            type="button"
            className="btn btn-primary mt-5"
            onClick={() => {
              void auth.refetch();
              void boot.refetch();
            }}
          >
            Yeniden dene
          </button>
        </Splash>
      );
    }
    return (
      <Splash>
        <Spinner className="mt-6 text-ink-3" />
      </Splash>
    );
  }

  return (
    <>
      <Routes>
        {/* Kılavuz yazdırılmak için kabuğun dışında, tam sayfa açılır. */}
        <Route path="hafiza/:id/kilavuz" element={<Suspense fallback={<PageLoader />}><BrandGuidePage /></Suspense>} />
        <Route path="hafiza/:id/rapor" element={<Suspense fallback={<PageLoader />}><MonthlyReportPage /></Suspense>} />
        <Route element={<Shell />}>
          <Route index element={<StudioPage />} />
          <Route path="c/:id" element={<StudioPage />} />
          <Route path="hafiza" element={<MemoryPage />} />
          <Route path="hafiza/:id" element={<EntityPage />} />
          <Route path="kutuphane" element={<LibraryPage />} />
          <Route path="icerik" element={<PostsPage />} />
          <Route path="icerik/:id" element={<PostEditorRoute />} />
          <Route path="sonuclar" element={<Suspense fallback={<PageLoader />}><ResultsPage /></Suspense>} />
          <Route path="bugun" element={<Suspense fallback={<PageLoader />}><TodayPage /></Suspense>} />
          <Route path="takvim" element={<Suspense fallback={<PageLoader />}><CalendarPage /></Suspense>} />
          <Route path="tasarim" element={<Suspense fallback={<PageLoader />}><DesignsPage /></Suspense>} />
          <Route path="tasarim/:id" element={<Suspense fallback={<PageLoader />}><DesignEditorPage /></Suspense>} />
          <Route path="ayarlar/:section?" element={<Suspense fallback={<PageLoader />}><SettingsPage /></Suspense>} />
          <Route path="yenilikler" element={<Suspense fallback={<PageLoader />}><WhatsNewPage /></Suspense>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Lightbox />
      <AssetPickerHost />
      <PeopleDialogHost />
      <CommandPalette />
      <ConfirmHost />
      <Toasts />
    </>
  );
}
