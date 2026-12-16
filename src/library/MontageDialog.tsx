import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clapperboard, Music, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Asset, Job, MontageStyle, MusicTrack, SpeechProvider } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { cx, duration } from '../lib/format.ts';
import { queryClient, useApp, useVoices } from '../lib/queries.ts';
import { attempt, toast, useUI } from '../lib/store.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Notice, Segmented, Spinner, Switch } from '../ui/kit.tsx';
import { SizePicker, type SizeValue } from '../ui/SizePicker.tsx';

const STYLES: { value: MontageStyle; label: string; hint: string; still: number }[] = [
  { value: 'plain', label: 'Sade', hint: 'Görseller üçer saniye kalır; videolar olduğu gibi.', still: 3 },
  { value: 'fast', label: 'Hızlı kesme', hint: 'Reels ve TikTok için: görseller 1,5 saniye, videolar en çok 4 saniye.', still: 1.5 },
  { value: 'story', label: 'Hikâye', hint: 'Görseller dörder saniye kalır ve yavaşça yakınlaşır.', still: 4 },
];

interface MontageDialogProps {
  open: boolean;
  onClose: () => void;
  /** Seçim sırasıyla klipler. */
  assets: Asset[];
  onStarted: (job: Job) => void;
}

/** Seçilen video ve görselleri tek videoda birleştirir; seslendirme, altyazı ve logolu kapanış ekleyebilir. */
export function MontageDialog({ open, onClose, assets, onStarted }: MontageDialogProps) {
  const app = useApp();
  const brands = app.entities.filter((e) => e.type === 'brand');
  const voices = useVoices(open);
  const [clips, setClips] = useState<Asset[]>([]);
  const [title, setTitle] = useState('');
  const [size, setSize] = useState<SizeValue>({ aspect: '9:16', width: 1080, height: 1920 });
  const [text, setText] = useState('');
  const [provider, setProvider] = useState<SpeechProvider | ''>('');
  const [voice, setVoice] = useState('');
  const [subtitles, setSubtitles] = useState(true);
  // Konuşmadan altyazı ücretli bir istek: kendiliğinden açılmaz.
  const [listen, setListen] = useState(false);
  const [outro, setOutro] = useState('');
  const [style, setStyle] = useState<MontageStyle>('fast');
  const [hook, setHook] = useState('');
  const [musicId, setMusicId] = useState('');
  const [uploading, setUploading] = useState(false);
  const musicInput = useRef<HTMLInputElement>(null);
  const music = useQuery({ queryKey: ['music'], enabled: open, queryFn: () => api.get<MusicTrack[]>('/api/music') });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClips(assets);
    setTitle('');
    setText('');
    setHook('');
    setListen(false);
    setBusy(false);
    // Yalnızca açılışta sıfırlanır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const options = voices.data ?? [];
  const active = options.find((item) => item.provider === provider) ?? options[0];
  useEffect(() => {
    if (active && !active.voices.some((item) => item.id === voice)) setVoice(active.voices[0]?.id ?? '');
  }, [active, voice]);

  const move = (index: number, step: number) =>
    setClips((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + step, 0, item);
      return next;
    });

  const template = STYLES.find((item) => item.value === style)!;
  const seconds =
    clips.reduce((sum, clip) => sum + (clip.kind === 'video' ? Math.min(clip.duration ?? 0, style === 'fast' ? 4 : Infinity) : template.still), 0) + (outro ? 2.2 : 0);
  const spoken = text.trim().length > 0 && !!active;
  // Seslendirme yoksa altyazı videodaki konuşmadan çıkar (OpenAI anahtarı gerekir).
  const canSubtitle = spoken || app.app.transcribe;

  const uploadMusic = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch('/api/music', { method: 'POST', body: form });
      const body = (await response.json().catch(() => ({}))) as MusicTrack & { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Müzik yüklenemedi.');
      queryClient.setQueryData<MusicTrack[]>(['music'], (list) => [body, ...(list ?? [])]);
      setMusicId(body.id);
      toast(`“${body.name}” müzik kitaplığına eklendi.`, 'ok');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Müzik yüklenemedi.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    const job = await attempt(() =>
      api.post<Job>('/api/generate/montage', {
        assetIds: clips.map((clip) => clip.id),
        width: size.width,
        height: size.height,
        title: title.trim(),
        voiceover: spoken ? { text: text.trim(), provider: active!.provider, voice: voice || undefined } : undefined,
        subtitles: spoken ? subtitles : app.app.transcribe && listen,
        outroBrandId: outro || null,
        style,
        hook: hook.trim() || undefined,
        musicId: musicId || null,
      }),
    );
    setBusy(false);
    if (!job) return;
    useUI.getState().putJobs([job]);
    onStarted(job);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Montaj"
      description="Klipler soldan sağa sırayla birleştirilir; her şey seçtiğiniz boyuta sığdırılır. Şablon, kliplerin süresini ve hareketini belirler."
      footer={
        <>
          <span className="mr-auto text-[0.84rem] text-ink-3">
            {clips.length} klip · yaklaşık {duration(Math.max(1, seconds))}
          </span>
          <button type="button" className="btn btn-outline" onClick={onClose}>Vazgeç</button>
          <button type="button" className="btn btn-accent" disabled={busy || !clips.length || !app.app.ffmpeg} onClick={submit}>
            {busy ? <Spinner /> : <Clapperboard />} Montajı başlat
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {!app.app.ffmpeg && (
          <Notice level="warn">
            Montaj için bu bilgisayarda ffmpeg kurulu olmalı. Terminalde <code className="font-mono text-[0.84rem]">brew install ffmpeg</code> komutuyla kurup Bellek'i yeniden başlatın.
          </Notice>
        )}

        <div>
          <span className="label">Sıra</span>
          <ol className="flex gap-2 overflow-x-auto pb-1">
            {clips.map((clip, index) => (
              <li key={clip.id} className="group/c relative w-[5.5rem] flex-none">
                <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-sunken">
                  <img src={clip.thumbUrl || clip.url} alt="" className="h-full w-full object-cover" />
                  <span className="absolute top-1 left-1 rounded bg-black/65 px-1 font-mono text-[0.68rem] text-white">{index + 1}</span>
                  {clip.kind === 'video' && (
                    <span className="absolute right-1 bottom-1 inline-flex items-center gap-0.5 rounded bg-black/65 px-1 text-[0.68rem] text-white">
                      <Play className="h-2.5 w-2.5 fill-current" /> {duration(clip.duration)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`${index + 1}. klibi çıkar`}
                    onClick={() => setClips((list) => list.filter((item) => item.id !== clip.id))}
                    className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white opacity-0 group-focus-within/c:opacity-100 group-hover/c:opacity-100 max-md:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-1 flex justify-center gap-0.5">
                  <button type="button" className="btn btn-ghost btn-icon btn-sm !h-6 !w-6" aria-label={`${index + 1}. klibi öne al`} disabled={index === 0} onClick={() => move(index, -1)}>
                    <ChevronLeft />
                  </button>
                  <button type="button" className="btn btn-ghost btn-icon btn-sm !h-6 !w-6" aria-label={`${index + 1}. klibi sona doğru taşı`} disabled={index === clips.length - 1} onClick={() => move(index, 1)}>
                    <ChevronRight />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <span className="label">Şablon</span>
          <Segmented<MontageStyle> size="sm" value={style} onChange={setStyle} options={STYLES.map(({ value, label }) => ({ value, label }))} />
          <p className="hint mt-1.5">{template.hint}</p>
        </div>

        <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
          <SizePicker value={size} onChange={setSize} pixelsOnly groups={['Sosyal medya', 'Video']} customHint="Video tam bu ölçüde oluşturulur." />

          <div className="flex flex-col gap-4">
            <Field label="Ad">
              <input className="input" placeholder="Örn. Kış harmanı tanıtımı" value={title} onChange={(event) => setTitle(event.target.value)} />
            </Field>
            <Field label="Açılış yazısı" hint="İlk üç saniyede büyük harflerle görünür; izleyeni durduran cümle.">
              <input className="input" maxLength={120} placeholder="Örn. Yeni sezon geldi" value={hook} onChange={(event) => setHook(event.target.value)} />
            </Field>
            <Field label="Fon müziği" hint="Döngüyle sona kadar sürer; seslendirmenin altında kısılır, sonda yavaşça biter. Lisansı size ait müzik kullanın.">
              <div className="flex gap-2">
                <select className="input min-w-0 flex-1" value={musicId} onChange={(event) => setMusicId(event.target.value)}>
                  <option value="">Müzik yok</option>
                  {(music.data ?? []).map((track) => (
                    <option key={track.id} value={track.id}>{track.name} · {duration(track.duration)}</option>
                  ))}
                </select>
                <button type="button" className="btn btn-outline flex-none" disabled={uploading} onClick={() => musicInput.current?.click()}>
                  {uploading ? <Spinner /> : <Music />} Yükle
                </button>
                <input
                  ref={musicInput}
                  type="file"
                  hidden
                  accept=".mp3,.m4a,.aac,.wav,.ogg,audio/*"
                  onChange={(event) => {
                    void uploadMusic(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </div>
            </Field>
            <Field label="Kapanış" hint="Sona, markanın logosunu taşıyan kısa bir kare eklenir.">
              <select className="input" value={outro} onChange={(event) => setOutro(event.target.value)}>
                <option value="">Kapanış yok</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.id}>{brand.name}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div>
          <Field label="Seslendirme metni" hint={options.length ? 'Boş bırakırsanız kliplerin kendi sesi kalır.' : undefined}>
            <textarea
              className="input"
              rows={3}
              placeholder="Videonun üzerine okunacak metni yazın."
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={!options.length && !voices.isLoading}
              maxLength={4000}
            />
          </Field>
          {!voices.isLoading && !options.length && (
            <p className="hint mt-1.5">Seslendirme için OpenAI ya da Gemini anahtarı ekleyin; Mac'te yerleşik ses de kullanılabilir.</p>
          )}
          {text.trim() && active && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Field label="Ses kaynağı" className="w-48">
                <select className="input" value={active.provider} onChange={(event) => setProvider(event.target.value as SpeechProvider)}>
                  {options.map((item) => (
                    <option key={item.provider} value={item.provider}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Ses" className="w-44">
                <select className="input" value={voice} onChange={(event) => setVoice(event.target.value)}>
                  {active.voices.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          <label className={cx('mt-3 flex items-center gap-2.5 text-[0.9rem]', !canSubtitle && 'opacity-60')}>
            <Switch checked={spoken ? subtitles : canSubtitle && listen} disabled={!canSubtitle} label="Altyazı ekle" onChange={spoken ? setSubtitles : setListen} />
            {spoken ? 'Altyazı ekle (seslendirme metninden)' : 'Altyazı ekle (videodaki konuşmadan)'}
          </label>
          {!spoken && (
            <p className="hint mt-1">
              {app.app.transcribe
                ? 'Seslendirme yoksa videodaki konuşma OpenAI ile yazıya dökülür; ücreti API hesabınıza yazılır.'
                : 'Videodaki konuşmadan altyazı için OpenAI anahtarı ekleyin; ya da seslendirme metni yazın.'}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
