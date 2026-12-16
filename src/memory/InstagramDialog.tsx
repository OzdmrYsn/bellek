import { AudioLines, Camera, Check, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { can } from '../../shared/permissions.ts';
import type { EntityDetail, InstagramImport, VoiceLearning } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { keys, queryClient, useApp } from '../lib/queries.ts';
import { toast } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Notice, Segmented, Spinner } from '../ui/kit.tsx';

const LIMITS = ['12', '24', '50'] as const;

function Option({ checked, onChange, title, hint }: { checked: boolean; onChange: (next: boolean) => void; title: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-[0.92rem]">
      <input type="checkbox" className="mt-[0.22rem] accent-[var(--accent)]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <span className="block leading-snug">{title}</span>
        <span className="block text-[0.8rem] leading-snug text-ink-3">{hint}</span>
      </span>
    </label>
  );
}

function Line({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Check className="mt-[0.2rem] h-4 w-4 flex-none text-ok" />
      <span>{children}</span>
    </li>
  );
}

/**
 * Markanın Instagram hesabını içe aktarır: profil, gönderilerin görselleri, istenirse
 * "yayınlandı" kayıtları (sonuçlarıyla) ve yapay zekâyla marka kimliği ile ses tonu.
 */
export function InstagramDialog({ entity, open, onClose, onVoice }: { entity: EntityDetail; open: boolean; onClose: () => void; onVoice: (voice: VoiceLearning) => void }) {
  const app = useApp();
  const canPosts = can(app.me, 'content.edit');
  const canLearn = can(app.me, 'studio.generate') && app.models.some((m) => m.model.kind === 'text');
  const [handle, setHandle] = useState('');
  const [limit, setLimit] = useState<(typeof LIMITS)[number]>('24');
  const [posts, setPosts] = useState(true);
  const [videos, setVideos] = useState(false);
  const [learn, setLearn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InstagramImport | null>(null);

  useEffect(() => {
    if (!open) return;
    setHandle(entity.data.socials?.instagram ?? '');
    setResult(null);
    setBusy(false);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const run = async () => {
    setBusy(true);
    try {
      const body = await api.post<InstagramImport>(`/api/entities/${entity.id}/instagram`, {
        handle, limit: Number(limit), posts: canPosts && posts, videos, learn: canLearn && learn,
      });
      queryClient.setQueryData(keys.entity(entity.id), body.entity);
      void queryClient.invalidateQueries({ queryKey: keys.bootstrap });
      void queryClient.invalidateQueries({ queryKey: ['assets'] });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      setResult(body);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Instagram hesabı okunamadı.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!app.app.instagram) {
    return (
      <Dialog open={open} onClose={onClose} size="sm" title="Instagram’dan tanı" footer={<button type="button" className="btn btn-outline" onClick={onClose}>Kapat</button>}>
        <Notice
          action={can(app.me, 'settings.manage') ? <Link to="/ayarlar/entegrasyonlar" className="btn btn-outline btn-sm" onClick={onClose}>Bağla</Link> : undefined}
        >
          {can(app.me, 'settings.manage')
            ? 'Önce Ayarlar › Entegrasyonlar’dan Instagram’ı bağlayın. Ajansınızın Instagram işletme hesabının anahtarı yeter; marka hesaplarına ayrıca giriş gerekmez.'
            : 'Instagram henüz bağlanmamış. Takım yöneticinizden Ayarlar › Entegrasyonlar’dan bağlamasını isteyin.'}
        </Notice>
      </Dialog>
    );
  }

  const profile = result?.profile;
  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      size="md"
      title="Instagram’dan tanı"
      description="Markanın herkese açık Instagram hesabı okunur. Boş alanlar doldurulur; elle girdiklerinize dokunulmaz."
      footer={
        result ? (
          <>
            {result.voice && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onVoice(result.voice!);
                  onClose();
                }}
              >
                <AudioLines /> Ses tonu önerilerini gör
              </button>
            )}
            <button type="button" className={result.voice ? 'btn btn-outline' : 'btn btn-primary'} onClick={onClose}>Kapat</button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Vazgeç</button>
            <button type="button" className="btn btn-primary" disabled={busy || !handle.trim()} onClick={() => void run()}>
              {busy ? <Spinner /> : <Camera />} {busy ? 'Hesap okunuyor…' : 'İçe aktar'}
            </button>
          </>
        )
      }
    >
      {result && profile ? (
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-[1rem] font-semibold">
              @{profile.username}
              {profile.name && <span className="font-normal text-ink-2"> · {profile.name}</span>}
            </p>
            <p className="text-[0.86rem] text-ink-3">
              {[
                profile.followers !== null && `${profile.followers.toLocaleString('tr-TR')} takipçi`,
                profile.mediaCount !== null && `${profile.mediaCount.toLocaleString('tr-TR')} gönderi`,
                profile.website,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
          <ul className="flex flex-col gap-1.5 text-[0.92rem]">
            <Line>Son {result.media} gönderi okundu; {result.assets} görsel markaya “Örnek” olarak bağlandı.</Line>
            {result.logo && <Line>Profil fotoğrafı logo olarak eklendi.</Line>}
            {result.posts.created + result.posts.updated > 0 && (
              <Line>
                {result.posts.created > 0 && `${result.posts.created} gönderi İçerik’e “yayınlandı” olarak eklendi`}
                {result.posts.created > 0 && result.posts.updated > 0 && ', '}
                {result.posts.updated > 0 && `${result.posts.updated} gönderinin beğeni ve yorum sayısı güncellendi`}.{' '}
                <Link to={`/sonuclar?marka=${entity.id}`} className="text-accent-text underline underline-offset-2" onClick={onClose}>Sonuçlar</Link>
              </Line>
            )}
            {result.analyzed && <Line>Yapay zekâ markayı tanıdı: sektör, hedef kitle, değerler ve renkler gibi boş alanlar dolduruldu.</Line>}
            {result.voice && <Line>Ses tonu önerileri hazır; hangilerini alacağınızı siz seçin.</Line>}
          </ul>
          {result.failed.length > 0 && (
            <Notice level="warn">
              <p className="flex items-center gap-1.5 font-medium"><CircleAlert className="h-4 w-4" /> Bazı parçalar alınamadı</p>
              <ul className="mt-1 flex flex-col gap-0.5 text-[0.84rem] [overflow-wrap:anywhere]">
                {result.failed.slice(0, 6).map((item) => <li key={item}>{item}</li>)}
              </ul>
            </Notice>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Instagram hesabı" hint="Kullanıcı adı ya da profil bağlantısı. İşletme veya içerik üreticisi hesabı olmalı.">
            <input
              className="input"
              autoFocus
              placeholder="@acmekahve"
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && handle.trim() && !busy && void run()}
            />
          </Field>
          <div>
            <span className="label">Kaç gönderi</span>
            <Segmented<(typeof LIMITS)[number]> size="sm" value={limit} onChange={setLimit} options={LIMITS.map((value) => ({ value, label: `Son ${value}` }))} />
          </div>
          <div className="flex flex-col gap-2.5">
            {canPosts && (
              <Option
                checked={posts}
                onChange={setPosts}
                title="Gönderileri İçerik’e “yayınlandı” olarak ekle"
                hint="Beğeni ve yorum sayılarıyla; Sonuçlar ve aylık rapor dolar. Yeniden aktarınca çoğalmaz, sayılar güncellenir."
              />
            )}
            <Option checked={videos} onChange={setVideos} title="Videoların kendisini de indir" hint="Kapalıysa Reels ve videolardan yalnız kapak görseli alınır; daha hızlıdır." />
            {canLearn && (
              <Option
                checked={learn}
                onChange={setLearn}
                title="Yapay zekâ markayı tanısın"
                hint="Biyografi, açıklamalar ve görsellerden sektör, hedef kitle, renkler, görsel üslup ve ses tonu çıkarılır."
              />
            )}
          </div>
          {busy && <p className="hint">Gönderiler ve görseller indiriliyor{canLearn && learn ? ', ardından marka inceleniyor' : ''}. Bir dakika kadar sürebilir.</p>}
        </div>
      )}
    </Dialog>
  );
}
