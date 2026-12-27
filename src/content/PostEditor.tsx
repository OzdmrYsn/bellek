import {
  AlertTriangle, ArrowLeft, BookmarkPlus, Check, CircleX, Copy, Download, FolderOpen, Hash, History, ImagePlus, Languages, LayoutTemplate,
  MoreHorizontal, Sparkles, Trash2, Wand2, X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { POST_STATUSES, PLATFORMS, getFormat, getPlatform } from '../../shared/platforms.ts';
import { checkReadiness, composedText, summarizeReadiness, type ReadinessItem, type ReadinessTarget } from '../../shared/readiness.ts';
import type { Entity, Post, PostStatus } from '../../shared/types.ts';
import { api, TAB_ID } from '../lib/api.ts';
import { POST_CHANGE, RECONNECTED, type PostChange } from '../lib/live.ts';
import { HASHTAG_LIMIT, cleanHashtags, mergeHashtags } from '../../shared/hashtags.ts';
import { copyText, cx, toLocalInput } from '../lib/format.ts';
import { BestTimeChips } from './BestTimes.tsx';
import { keys, queryClient, useApp, usePost } from '../lib/queries.ts';
import { attempt, pickAssets, toast, useUI } from '../lib/store.ts';
import { can } from '../../shared/permissions.ts';
import { moveToTrash } from '../lib/trash.ts';
import { downloadAsset, useAssetActions } from '../library/actions.ts';
import { MentionInput } from '../studio/MentionInput.tsx';
import { fullCaption, generatePostImage, usePostJobActive } from '../studio/PostCard.tsx';
import { Avatar, Empty, Field, IconButton, Notice, PageLoader, PlatformBadge, Spinner } from '../ui/kit.tsx';
import { Menu } from '../ui/Popover.tsx';
import { BrandCheckPanel } from './BrandCheckPanel.tsx';
import { PostComments } from './PostComments.tsx';
import { DuplicateDialog } from './DuplicateDialog.tsx';
import { TranslateDialog, type PostTranslation } from './TranslateDialog.tsx';
import { ApprovalSection } from './Approval.tsx';
import { SaveTemplateDialog } from './Templates.tsx';
import { RevisionsDialog } from './PostRevisions.tsx';
import { AltTextSection } from './AltText.tsx';
import { HashtagSetPicker } from './HashtagSets.tsx';
import { CarouselSection, ResultsSection, ReviewSection } from './PostExtras.tsx';

const REWRITES: { label: string; instruction: string }[] = [
  { label: 'Güçlendir', instruction: 'Make the first line stop the scroll and tighten everything after it.' },
  { label: 'Kısalt', instruction: 'Cut it to roughly half the length without losing the key message.' },
  { label: 'Daha samimi', instruction: 'Make it warmer and more conversational, like a person talking, not a brand.' },
  { label: 'Daha kurumsal', instruction: 'Make it more polished and professional while staying human.' },
  { label: 'Çağrı ekle', instruction: 'End with one clear, specific call to action.' },
];

function Preview({ post, brand, caption, hashtags }: { post: Post; brand: Entity | null; caption: string; hashtags: string }) {
  const platform = getPlatform(post.platform);
  const format = getFormat(post.platform, post.format);
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const cover = post.assets[Math.min(index, post.assets.length - 1)];
  const long = caption.length > 180;
  const shown = expanded || !long ? caption : `${caption.slice(0, 180).trimEnd()}…`;
  const generating = usePostJobActive(post.id);
  const narrow = format.height / format.width > 1.5;

  return (
    <div className={cx('mx-auto w-full overflow-hidden rounded-[18px] border border-line bg-surface shadow-card', narrow ? 'max-w-[17.5rem]' : 'max-w-[23rem]')}>
      <div className="flex items-center gap-2.5 px-3.5 py-2.5">
        {brand ? <Avatar entity={brand} size={30} /> : <span className="h-[30px] w-[30px] rounded-full bg-sunken" />}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[0.86rem] font-semibold">{brand?.name ?? 'Hesap adı'}</div>
          <div className="text-[0.72rem] text-ink-3">{platform.label} önizlemesi</div>
        </div>
        <MoreHorizontal className="h-4 w-4 text-ink-3" />
      </div>
      <div className="relative bg-sunken" style={{ aspectRatio: `${format.width} / ${format.height}` }}>
        {cover ? (
          cover.kind === 'video' ? (
            <video key={cover.id} src={cover.url} poster={cover.thumbUrl || undefined} controls playsInline className="h-full w-full object-cover" />
          ) : (
            <img key={cover.id} src={cover.url} alt={cover.altText} className="h-full w-full object-cover" />
          )
        ) : (
          <div className={cx('grid h-full w-full place-items-center', generating && 'exposing')}>
            <span className="text-[0.84rem] text-ink-3">{generating ? 'Görsel üretiliyor' : 'Görsel eklenmedi'}</span>
          </div>
        )}
        {post.assets.length > 1 && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1">
            {post.assets.map((asset, i) => (
              <button
                key={asset.id}
                type="button"
                aria-label={`${i + 1}. görsel`}
                onClick={() => setIndex(i)}
                className={cx('h-1.5 w-1.5 rounded-full transition-colors', i === index ? 'bg-white' : 'bg-white/50')}
              />
            ))}
          </div>
        )}
      </div>
      <div className="px-3.5 py-3 text-[0.86rem] leading-[1.5]">
        {caption ? (
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            <span className="font-semibold">{brand?.handle ?? 'hesap'} </span>
            {shown}
            {long && !expanded && (
              <button type="button" className="ml-1 text-ink-3" onClick={() => setExpanded(true)}>
                devamı
              </button>
            )}
          </p>
        ) : (
          <p className="text-ink-3">Metin burada görünecek.</p>
        )}
        {hashtags.trim() && <p className="mt-1.5 text-accent-text [overflow-wrap:anywhere]">{hashtags}</p>}
      </div>
    </div>
  );
}

/** Denetim maddesinin götürdüğü alan. */
const TARGET_ID: Record<ReadinessTarget, string> = {
  caption: 'gonderi-metni',
  hashtags: 'gonderi-etiketleri',
  media: 'gonderi-medya',
  alt: 'alt-metin-baslik',
  date: 'gonderi-tarihi',
  review: 'gonderi-onay',
  approval: 'gonderi-ekip-onayi',
};

function goToTarget(target: ReadinessTarget): void {
  const element = document.getElementById(TARGET_ID[target]);
  if (!element) return;
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // Başlığa işaret ediyorsa bölümünün, kapsayıcıya işaret ediyorsa kendisinin ilk denetimi odaklanır.
  const scope = /^H[1-6]$/.test(element.tagName) ? element.closest('section') : element;
  const focusable = element.matches('input, textarea, select')
    ? element
    : scope?.querySelector<HTMLElement>('textarea:not(:disabled), input:not(:disabled), button:not(:disabled):not(.hidden)');
  focusable?.focus({ preventScroll: true });
}

const LEVEL_ICON = {
  ok: <Check className="h-2.5 w-2.5" strokeWidth={3.5} />,
  warn: <AlertTriangle className="h-2.5 w-2.5" strokeWidth={3} />,
  block: <X className="h-2.5 w-2.5" strokeWidth={3.5} />,
};
const LEVEL_TONE = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  block: 'bg-danger-soft text-danger',
};
const LEVEL_TEXT = { ok: 'Tamam', warn: 'Uyarı', block: 'Engel' };

/**
 * Yayın öncesi denetim: platformun reddedeceği (engel) ve gözden geçirilmesi gereken (uyarı)
 * noktalar. Yazılan ama henüz kaydedilmemiş metin ve etiketler de hesaba katılır.
 */
function ReadinessList({ items }: { items: ReadinessItem[] }) {
  const summary = summarizeReadiness(items);
  const order = { block: 0, warn: 1, ok: 2 };
  const sorted = [...items].sort((a, b) => order[a.level] - order[b.level]);
  return (
    <section id="yayin-denetimi" aria-labelledby="yayin-denetimi-baslik" className="mx-auto mt-5 w-full max-w-[23rem] scroll-mt-4">
      <h3 id="yayin-denetimi-baslik" className="mb-2 flex items-center justify-between gap-2 text-[0.84rem] font-semibold">
        Yayın öncesi denetim
        <span className={cx('rounded-full px-2 py-0.5 text-[0.74rem] font-semibold', summary.blocks ? LEVEL_TONE.block : summary.warns ? LEVEL_TONE.warn : LEVEL_TONE.ok)}>
          {summary.label}
        </span>
      </h3>
      <ul className="flex flex-col gap-0.5">
        {sorted.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!item.target}
              onClick={() => item.target && goToTarget(item.target)}
              className={cx(
                'flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left text-[0.84rem] leading-snug enabled:hover:bg-surface',
                item.level === 'ok' ? 'text-ink-3' : 'text-ink',
              )}
            >
              <span className={cx('mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full', LEVEL_TONE[item.level])} aria-label={LEVEL_TEXT[item.level]} role="img">
                {LEVEL_ICON[item.level]}
              </span>
              {item.text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Editörde yerel tutulan, başkasıyla çakışabilecek metin alanları (sunucudaki adlarıyla). */
type TextField = 'title' | 'caption' | 'hashtags' | 'imagePrompt' | 'notes';
const TEXT_FIELDS: TextField[] = ['title', 'caption', 'hashtags', 'imagePrompt', 'notes'];
const FIELD_LABEL: Record<TextField, string> = {
  title: 'başlığını', caption: 'metnini', hashtags: 'etiketlerini', imagePrompt: 'görsel tarifini', notes: 'notlarını',
};

function serverText(post: Post): Record<TextField, string> {
  return { title: post.title, caption: post.caption, hashtags: post.hashtags.join(' '), imagePrompt: post.imagePrompt, notes: post.notes };
}

/** Sunucunun kaydedeceği biçim: başlık kırpılır, etiketler düzene sokulur. */
function normalizeField(field: TextField, value: unknown): string {
  if (field === 'title') return String(value ?? '').trim().slice(0, 160);
  if (field === 'hashtags') return cleanHashtags(value).join(' ');
  return String(value ?? '');
}

function joinTurkish(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ve ${items[items.length - 1]}`;
}

interface Conflict {
  by: string | null;
  fields: TextField[];
  remote: Post;
}

/** Her gönderi ayrı bir editör örneği alır; bir gönderinin bekleyen işleri ötekine karışmaz. */
export function PostEditorRoute() {
  const { id } = useParams();
  return <PostEditorPage key={id} />;
}

export function PostEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const app = useApp();
  const query = usePost(id);
  const post = query.data;
  const act = useAssetActions();
  const openLightbox = useUI((s) => s.openLightbox);
  const generating = usePostJobActive(id ?? '');

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [prompt, setPrompt] = useState('');
  const [notes, setNotes] = useState('');
  const [custom, setCustom] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [adapting, setAdapting] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [templating, setTemplating] = useState(false);
  const [history, setHistory] = useState(false);
  const loaded = useRef<string | null>(null);
  const timer = useRef(0);
  const pendingPatch = useRef<Record<string, unknown>>({});
  // Eşzamanlı düzenleme: sunucudaki metnin bu editörün bildiği son hâli (`base`), yolda
  // olan kayıtlar (alan başına sayaç), son gönderilen değerler ve çakışan alanlar.
  const base = useRef<Record<TextField, string> | null>(null);
  const inFlight = useRef(new Map<string, number>());
  const sentValue = useRef<Partial<Record<TextField, string>>>({});
  const saveSeq = useRef(0);
  const lastSeq = useRef<Record<string, number>>({});
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const conflictRef = useRef<Conflict | null>(null);
  conflictRef.current = conflict;
  const local = useRef<Record<TextField, string>>({ title, caption, hashtags, imagePrompt: prompt, notes });
  local.current = { title, caption, hashtags, imagePrompt: prompt, notes };
  const members = useRef(app.team.members);
  members.current = app.team.members;
  const meId = useRef(app.me.id);
  meId.current = app.me.id;

  const setLocal = (field: TextField, value: string) => {
    if (field === 'title') setTitle(value);
    else if (field === 'caption') setCaption(value);
    else if (field === 'hashtags') setHashtags(value);
    else if (field === 'imagePrompt') setPrompt(value);
    else setNotes(value);
  };

  const replaceConflict = (next: Conflict | null) => {
    conflictRef.current = next;
    setConflict(next);
  };

  /** Bir alan başka yoldan (yapay zekâ, geri dönüş) yazıldıysa o alandaki bekleyen yazı ve çakışma biter. */
  const settle = (field: TextField) => {
    delete pendingPatch.current[field];
    const current = conflictRef.current;
    if (current?.fields.includes(field)) {
      const fields = current.fields.filter((item) => item !== field);
      replaceConflict(fields.length ? { ...current, fields } : null);
    }
  };

  // Metin alanları yerelde tutulur; gönderi ilk yüklendiğinde bir kez doldurulur.
  useEffect(() => {
    if (!post || loaded.current === post.id) return;
    loaded.current = post.id;
    setTitle(post.title);
    setCaption(post.caption);
    setHashtags(post.hashtags.join(' '));
    setPrompt(post.imagePrompt);
    setNotes(post.notes);
    base.current = serverText(post);
    replaceConflict(null);
  }, [post]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Kaydeder; gönderilen metin alanları için sunucunun bildiği hâl güncellenir. */
  const save = async (patch: Record<string, unknown>): Promise<Post | null> => {
    if (!id) return null;
    const seq = ++saveSeq.current;
    const sent = Object.keys(patch);
    for (const key of sent) {
      inFlight.current.set(key, (inFlight.current.get(key) ?? 0) + 1);
      lastSeq.current[key] = seq;
      if (TEXT_FIELDS.includes(key as TextField)) sentValue.current[key as TextField] = normalizeField(key as TextField, patch[key]);
    }
    const next = await attempt(() => api.patch<Post>(`/api/posts/${id}`, patch));
    for (const key of sent) {
      const left = (inFlight.current.get(key) ?? 1) - 1;
      if (left > 0) inFlight.current.set(key, left);
      else inFlight.current.delete(key);
    }
    if (next) {
      queryClient.setQueryData(keys.post(id), next);
      const text = serverText(next);
      // Sıra dışı gelen eski bir yanıt, daha yeni bir kaydın bilgisini ezmesin.
      if (base.current) for (const field of TEXT_FIELDS) if (sent.includes(field) && lastSeq.current[field] === seq) base.current[field] = text[field];
    } else {
      // Kaydedilemeyen yazı kaybolmasın: yerine daha yenisi beklemiyorsa geri konur, sonraki kayıtta yeniden denenir.
      for (const field of TEXT_FIELDS) if (sent.includes(field) && !(field in pendingPatch.current)) pendingPatch.current[field] = patch[field];
    }
    return next ?? null;
  };

  /** Bekleyenleri kaydeder. Çakışma çözülene kadar çakışan alanlar bekletilir; `force` (sayfadan çıkış) hepsini yazar. */
  const flush = async (force = false) => {
    window.clearTimeout(timer.current);
    let patch = pendingPatch.current;
    pendingPatch.current = {};
    const held = !force ? conflictRef.current?.fields ?? [] : [];
    if (held.length) {
      pendingPatch.current = Object.fromEntries(Object.entries(patch).filter(([key]) => held.includes(key as TextField)));
      patch = Object.fromEntries(Object.entries(patch).filter(([key]) => !held.includes(key as TextField)));
    }
    if (!id || !Object.keys(patch).length) {
      if (held.length) setSaveState('idle');
      return;
    }
    setSaveState('saving');
    const next = await save(patch);
    setSaveState(next && !Object.keys(pendingPatch.current).length ? 'saved' : 'idle');
  };

  /**
   * Sunucudan gelen hâli editöre katar: dokunmadığımız alanlar sessizce güncellenir;
   * bizim de kaydedilmemiş ya da yolda olan yazımız olan alanlarda seçim istenir.
   */
  const absorb = (remote: Post, by: string | null) => {
    if (!base.current) return;
    const incoming = serverText(remote);
    const busy = (field: TextField) => (inFlight.current.get(field) ?? 0) > 0;
    const changed = TEXT_FIELDS.filter((field) => {
      if (incoming[field] === base.current![field]) return false;
      // Yoldaki kendi kaydımız sunucuya yazılmış ve başka bir olayla gelmiş: değişiklik değil.
      // Kendi yazdığımızla aynıysa da çakışacak bir şey yok.
      if ((busy(field) && incoming[field] === sentValue.current[field]) || incoming[field] === normalizeField(field, local.current[field])) {
        base.current![field] = incoming[field];
        return false;
      }
      return true;
    });
    if (!changed.length) return;
    const dirty = (field: TextField) => field in pendingPatch.current || busy(field);
    const clean = changed.filter((field) => !dirty(field));
    const clash = changed.filter(dirty);
    for (const field of clean) {
      setLocal(field, incoming[field]);
      base.current[field] = incoming[field];
    }
    if (clash.length) {
      replaceConflict({ by, remote, fields: [...new Set([...(conflictRef.current?.fields ?? []), ...clash])] });
    } else if (clean.length) {
      const what = joinTurkish(clean.map((field) => FIELD_LABEL[field]));
      const name = members.current.find((member) => member.id === by)?.name;
      const text = !by
        ? `Bu gönderinin ${what} başka bir yerden güncellendi.`
        : by === meId.current
          ? `Bu gönderinin ${what} başka bir sekmede güncellendi.`
          : `${name ?? 'Bir takım arkadaşınız'} bu gönderinin ${what} güncelledi.`;
      toast(text, 'info', { label: 'Sürüm geçmişi', run: () => setHistory(true) });
    }
  };
  const absorbRef = useRef(absorb);
  absorbRef.current = absorb;

  useEffect(() => {
    const onChange = (event: Event) => {
      const { post: remote, by, tab } = (event as CustomEvent<PostChange>).detail;
      if (remote.id !== id) return;
      // Kendi sekmemizin yankısı. Sekme kimliği herkese gider; yalnızca kendi hesabımızla birlikte geçerli.
      if (tab && tab === TAB_ID && by === meId.current) return;
      absorbRef.current(remote, by);
    };
    // Canlı bağlantı koptuysa arada kaçan değişiklikler yeniden okunur.
    const onReconnect = () => {
      if (!id) return;
      void api.get<Post>(`/api/posts/${id}`).then((fresh) => {
        queryClient.setQueryData(keys.post(id), fresh);
        absorbRef.current(fresh, null);
      }).catch(() => undefined);
    };
    window.addEventListener(POST_CHANGE, onChange);
    window.addEventListener(RECONNECTED, onReconnect);
    return () => {
      window.removeEventListener(POST_CHANGE, onChange);
      window.removeEventListener(RECONNECTED, onReconnect);
    };
  }, [id]);

  /** Çakışmada karşı tarafın metnini al: yerel yazı bırakılır, onunki sunucuda da kalır. */
  const takeTheirs = () => {
    const current = conflictRef.current;
    if (!current || !base.current) return;
    const theirs = serverText(current.remote);
    const patch: Record<string, unknown> = {};
    for (const field of current.fields) {
      setLocal(field, theirs[field]);
      base.current[field] = theirs[field];
      delete pendingPatch.current[field];
      patch[field] = theirs[field];
    }
    replaceConflict(null);
    // Bizim yolda olan bir kaydımız onunkinin üstüne düşmüş olabilir; onunkini açıkça yaz.
    pendingPatch.current = { ...pendingPatch.current, ...patch };
    void flush();
  };

  /** Çakışmada kendi metnini kaydet: onun yazdığı sürüm geçmişinde kalır. */
  const keepMine = () => {
    const current = conflictRef.current;
    if (!current || !base.current) return;
    const theirs = serverText(current.remote);
    const patch: Record<string, unknown> = {};
    for (const field of current.fields) {
      base.current[field] = theirs[field];
      patch[field] = local.current[field];
    }
    replaceConflict(null);
    pendingPatch.current = { ...pendingPatch.current, ...patch };
    void flush();
    toast('Sizin metniniz kaydedildi; diğer sürüm “Sürüm geçmişi”nde duruyor.', 'ok', { label: 'Sürüm geçmişi', run: () => setHistory(true) });
  };

  const queue = (patch: Record<string, unknown>) => {
    // `data` alt alanları (kareler, sonuçlar) birbirini ezmesin diye ayrıca birleştirilir.
    const data = patch.data ? { ...(pendingPatch.current.data as object | undefined), ...(patch.data as object) } : pendingPatch.current.data;
    pendingPatch.current = { ...pendingPatch.current, ...patch, ...(data ? { data } : {}) };
    setSaveState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 650);
  };

  // Sayfadan çıkarken bekleyen değişiklikleri kaydet (çakışma çözülmemişse de; öteki sürüm geçmişte kalır).
  useEffect(() => () => void flush(true), [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchNow = async (patch: Record<string, unknown>) => {
    await save(patch);
  };

  if (query.isLoading) return <PageLoader />;
  if (!post) {
    return (
      <Empty className="pt-28" title="Gönderi bulunamadı" body="Silinmiş olabilir. Çöp kutusuna Ayarlar → Veri bölümünden ulaşabilirsiniz." action={<Link to="/icerik" className="btn btn-primary">İçeriğe dön</Link>} />
    );
  }

  const platform = getPlatform(post.platform);
  const brands = app.entities.filter((e) => e.type === 'brand');
  const brand = brands.find((b) => b.id === post.brandId) ?? null;
  const tagList = cleanHashtags(hashtags);
  const total = composedText(caption, tagList).length;
  const hasText = app.models.some((m) => m.model.kind === 'text');
  const over = total > platform.captionLimit;
  const readiness = checkReadiness({ ...post, caption, hashtags: tagList, requireApproval: app.settings.workflow.internalApproval });
  const readinessSummary = summarizeReadiness(readiness);
  const showResults = post.status === 'published' || Object.keys(post.data.metrics ?? {}).length > 0;
  const canEdit = can(app.me, 'content.edit');
  const canAi = canEdit && can(app.me, 'studio.generate');

  const rewrite = async (label: string, instruction: string) => {
    setAiBusy(label);
    const previous = caption;
    const result = await attempt(() => api.post<{ caption: string }>(`/api/posts/${post.id}/caption`, { instruction, draft: caption }));
    setAiBusy(null);
    if (!result) return;
    setCaption(result.caption);
    // Önce bekleyen elle yazılanlar kaydedilir; yapay zekânın metni sürüm geçmişinde ayrı bir sürüm olur
    // ve bu alandaki bekleyen yazıyı ya da çakışmayı geçersiz kılar.
    await flush();
    settle('caption');
    await patchNow({ caption: result.caption, textSource: 'ai' });
    toast('Metin yeniden yazıldı.', 'ok', {
      label: 'Geri al',
      run: () => {
        setCaption(previous);
        queue({ caption: previous });
      },
    });
  };

  const suggestTags = async () => {
    setAiBusy('tags');
    const result = await attempt(() => api.post<{ hashtags: string[] }>(`/api/posts/${post.id}/hashtags`, { draft: caption }));
    setAiBusy(null);
    if (!result) return;
    const merged = mergeHashtags(hashtags, result.hashtags);
    setHashtags(merged.value);
    if (merged.dropped) toast(`Gönderide en fazla ${HASHTAG_LIMIT} etiket olabilir; ${merged.dropped} öneri eklenmedi.`, 'info');
    // Yapay zekânın önerdiği etiketler de sürüm geçmişinde ayrı bir sürüm olur.
    await flush();
    settle('hashtags');
    await patchNow({ hashtags: merged.value, textSource: 'ai' });
  };

  const addMedia = async () => {
    const ids = await pickAssets({ title: 'Gönderiye medya ekle', multiple: true });
    if (ids.length) await patchNow({ assetIds: [...post.assetIds, ...ids] });
  };

  const generate = async () => {
    await flush();
    const fresh = queryClient.getQueryData<Post>(keys.post(post.id)) ?? post;
    await generatePostImage(fresh);
  };

  /** Çeviri bu gönderinin yerine yazılır: yapay zekâ sürümü olarak kaydedilir, geri alınabilir. */
  const applyTranslation = async (translation: PostTranslation, label: string) => {
    const before = { title, caption, hashtags };
    const tags = translation.hashtags.join(' ');
    setTitle(translation.title);
    setCaption(translation.caption);
    setHashtags(tags);
    await flush();
    settle('title');
    settle('caption');
    settle('hashtags');
    const data: Record<string, unknown> = {};
    if (translation.headline !== undefined) data.headline = translation.headline;
    if (translation.subline !== undefined) data.subline = translation.subline;
    if (translation.slides) data.slides = translation.slides;
    await patchNow({ title: translation.title, caption: translation.caption, hashtags: tags, textSource: 'ai', ...(Object.keys(data).length ? { data } : {}) });
    toast(`Gönderi ${label.toLocaleLowerCase('tr-TR')} diline çevrildi.`, 'ok', {
      label: 'Geri al',
      run: () => {
        setTitle(before.title);
        setCaption(before.caption);
        setHashtags(before.hashtags);
        queue({ title: before.title, caption: before.caption, hashtags: before.hashtags });
      },
    });
  };

  const duplicate = async () => {
    await flush();
    const created = await attempt(() => api.post<Post>(`/api/posts/${post.id}/duplicate`, {}), 'Kopya oluşturuldu.');
    if (!created) return;
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    navigate(`/icerik/${created.id}`);
  };

  const remove = async () => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ['posts'] });
    const moved = await moveToTrash({
      kind: 'post', id: post.id, message: 'Gönderi çöp kutusuna taşındı.',
      remove: () => api.del(`/api/posts/${post.id}`), onRestored: refresh,
    });
    if (!moved) return;
    refresh();
    navigate('/icerik');
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 flex-none items-center gap-2 border-b border-line px-4">
        <Link to="/icerik" className="btn btn-ghost btn-sm">
          <ArrowLeft /> İçerik
        </Link>
        <span className="flex-1" />
        {readinessSummary.blocks > 0 && post.status !== 'published' && (
          <button
            type="button"
            className="flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-1 text-[0.78rem] font-semibold text-danger"
            title="Yayın öncesi denetimi göster"
            onClick={() => document.getElementById('yayin-denetimi')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <CircleX className="h-3.5 w-3.5" /> {readinessSummary.blocks} engel
          </button>
        )}
        <span className="flex items-center gap-1.5 text-[0.8rem] text-ink-3" aria-live="polite">
          {saveState === 'saving' && <><Spinner className="!h-3 !w-3" /> Kaydediliyor</>}
          {saveState === 'saved' && <><Check className="h-3.5 w-3.5 text-ok" /> Kaydedildi</>}
        </span>
        <button type="button" className="btn btn-outline btn-sm" onClick={async () => (await copyText(fullCaption({ caption, hashtags: hashtags.split(/\s+/).filter(Boolean) }))) && toast('Metin ve etiketler kopyalandı.', 'ok')}>
          <Copy /> Metni kopyala
        </button>
        <Menu
          trigger={(props) => (
            <IconButton label="Diğer" size="sm" {...props}>
              <MoreHorizontal />
            </IconButton>
          )}
          items={[
            { label: 'Çoğalt', icon: <Copy />, onSelect: () => void duplicate(), hidden: !canEdit },
            { label: 'Başka platforma uyarla…', icon: <Wand2 />, onSelect: () => setAdapting(true), hidden: !canEdit },
            { label: 'Başka dile çevir…', icon: <Languages />, onSelect: () => setTranslating(true), hidden: !canAi || !hasText },
            // Şablon sunucudaki kopyadan alınır; bekleyen son düzenlemeler önce kaydedilir.
            { label: 'Şablon olarak kaydet…', icon: <BookmarkPlus />, onSelect: () => void flush().then(() => setTemplating(true)), hidden: !canEdit },
            // Geçmiş sunucudan okunur; bekleyen son yazılanlar önce kaydedilir ki en yeni sürüm görünsün.
            { label: 'Sürüm geçmişi…', icon: <History />, onSelect: () => void flush().then(() => setHistory(true)) },
            'divider',
            { label: 'Medyayı indir', icon: <Download />, onSelect: () => post.assets.forEach(downloadAsset), hidden: !post.assets.length },
            { label: 'Tasarımı düzenle', icon: <LayoutTemplate />, onSelect: () => navigate(`/tasarim/${post.designId}`), hidden: !post.designId },
            { label: post.designId ? 'Görselden yeni tasarım' : 'Tasarım editöründe aç', icon: <LayoutTemplate />, onSelect: () => post.assets[0] && void act.toDesign(post.assets[0]), hidden: post.assets[0]?.kind !== 'image' || !canEdit },
            'divider',
            { label: 'Çöp kutusuna taşı', icon: <Trash2 />, danger: true, onSelect: () => void remove(), hidden: !can(app.me, 'content.delete') },
          ]}
        />
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_27rem]">
        <div className="min-h-0 overflow-y-auto">
          {!canEdit && (
            <div className="mx-auto w-full max-w-[44rem] px-6 pt-6 max-md:px-4">
              <Notice>Bu gönderiyi yalnızca görüntüleyebilirsiniz; değiştirmek için “İçerik hazırlayabilir” yetkisi gerekir.</Notice>
            </div>
          )}
          {conflict && (
            <div className="mx-auto w-full max-w-[44rem] px-6 pt-6 max-md:px-4" role="alert">
              <Notice level="warn">
                <p className="font-semibold text-ink">
                  {conflict.by && conflict.by === app.me.id
                    ? 'Bu gönderi başka bir sekmede değiştirildi.'
                    : `${app.team.members.find((member) => member.id === conflict.by)?.name ?? 'Bir takım arkadaşınız'} siz yazarken bu gönderinin ${joinTurkish(conflict.fields.map((field) => FIELD_LABEL[field]))} değiştirdi.`}
                </p>
                <p className="mt-1 text-ink-2">Sizin yazdıklarınız henüz kaydedilmedi; hangisinin kalacağını seçin. Kendinizinkini kaydederseniz onun metni sürüm geçmişinde durur; onunkini alırsanız kaydedilmemiş yazdıklarınız silinir.</p>
                <details className="mt-2 text-ink-2">
                  <summary className="cursor-pointer select-none">Onun yazdığını göster</summary>
                  <div className="mt-2 flex flex-col gap-2">
                    {conflict.fields.map((field) => (
                      <p key={field} className="rounded-lg bg-surface px-3 py-2 text-[0.86rem] whitespace-pre-wrap text-ink">
                        {serverText(conflict.remote)[field] || <span className="text-ink-3">(boş)</span>}
                      </p>
                    ))}
                  </div>
                </details>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary btn-sm" onClick={keepMine}>Benimkini kaydet</button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={takeTheirs}>Onunkini al</button>
                </div>
              </Notice>
            </div>
          )}
          <fieldset disabled={!canEdit} className="m-0 mx-auto flex w-full max-w-[44rem] min-w-0 flex-col gap-6 border-0 px-6 py-6 max-md:px-4">
            <input
              className="-mx-2 w-[calc(100%+1rem)] rounded-lg bg-transparent px-2 py-1 text-[1.5rem] font-semibold tracking-[-0.02em] outline-none placeholder:text-ink-3 hover:bg-sunken focus:bg-sunken"
              placeholder="Gönderi başlığı (yalnızca sizin için)"
              aria-label="Başlık"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                queue({ title: event.target.value });
              }}
            />

            <div className="grid gap-3.5 sm:grid-cols-3">
              <Field label="Platform">
                <select className="input" value={post.platform} onChange={(event) => void patchNow({ platform: event.target.value, format: getPlatform(event.target.value).formats[0].id })}>
                  {PLATFORMS.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Biçim">
                <select className="input" value={post.format} onChange={(event) => void patchNow({ format: event.target.value })}>
                  {platform.formats.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Marka">
                <select className="input" value={post.brandId ?? ''} onChange={(event) => void patchNow({ brandId: event.target.value || null })}>
                  <option value="">Marka yok</option>
                  {brands.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </Field>
            </div>

            <div>
              <div className="mb-1.5 flex items-end justify-between">
                <span className="label !mb-0">Metin</span>
                <span className={cx('meta', over && '!text-danger')} title={tagList.length ? 'Etiketlerle birlikte; platform ikisini tek metin olarak sayar.' : undefined}>
                  {total} / {platform.captionLimit}{tagList.length > 0 && ' · etiketlerle'}
                </span>
              </div>
              <textarea
                id="gonderi-metni"
                className="input min-h-44"
                rows={8}
                aria-label="Gönderi metni"
                aria-invalid={over}
                placeholder="Gönderi metnini yazın ya da aşağıdan yapay zekâya yazdırın."
                value={caption}
                onChange={(event) => {
                  setCaption(event.target.value);
                  queue({ caption: event.target.value });
                }}
              />
              <div className={cx('mt-2 flex flex-wrap items-center gap-1.5', !canAi && 'hidden')}>
                <Wand2 className="h-4 w-4 flex-none text-ink-3" />
                {REWRITES.map((item) => (
                  <button key={item.label} type="button" className="chip !h-7" disabled={!!aiBusy || !hasText} onClick={() => void rewrite(item.label, item.instruction)}>
                    {aiBusy === item.label && <Spinner className="!h-3 !w-3" />}
                    {caption.trim() || item.label !== 'Güçlendir' ? item.label : 'Yaz'}
                  </button>
                ))}
                <form
                  className="flex min-w-48 flex-1 gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (custom.trim()) void rewrite('custom', custom.trim()).then(() => setCustom(''));
                  }}
                >
                  <input className="input !h-7 !rounded-full !text-[0.82rem]" placeholder="Kendi yönergeniz: “bayram temalı yap”" aria-label="Yeniden yazma yönergesi" value={custom} onChange={(event) => setCustom(event.target.value)} disabled={!hasText} />
                  {custom.trim() && (
                    <button type="submit" className="btn btn-primary btn-sm !h-7 !rounded-full" disabled={!!aiBusy}>
                      {aiBusy === 'custom' ? <Spinner /> : 'Uygula'}
                    </button>
                  )}
                </form>
              </div>
              {!hasText && canAi && <p className="hint mt-1.5">Yapay zekâ araçları için Ayarlar'dan bir metin modeli bağlayın.</p>}
            </div>

            <div>
              <div className="mb-1.5 flex items-end justify-between">
                <span className="label !mb-0">Etiketler</span>
                <span className="flex items-center gap-1">
                  <HashtagSetPicker
                    brand={brand}
                    current={hashtags}
                    canEdit={canEdit}
                    onAdd={(tags) => {
                      const merged = mergeHashtags(hashtags, tags);
                      setHashtags(merged.value);
                      queue({ hashtags: merged.value });
                      if (merged.dropped) toast(`Gönderide en fazla ${HASHTAG_LIMIT} etiket olabilir; ${merged.dropped} etiket eklenmedi.`, 'info');
                    }}
                  />
                  <button type="button" className={cx('btn btn-ghost btn-sm !h-7', !canAi && 'hidden')} disabled={!!aiBusy || !hasText} onClick={suggestTags}>
                    {aiBusy === 'tags' ? <Spinner /> : <Hash />} Öner
                  </button>
                </span>
              </div>
              <input
                id="gonderi-etiketleri"
                className="input"
                aria-label="Etiketler"
                placeholder="#etiket #ekleyin"
                value={hashtags}
                onChange={(event) => {
                  setHashtags(event.target.value);
                  queue({ hashtags: event.target.value });
                }}
              />
            </div>

            <div id="gonderi-medya" className="scroll-mt-4">
              <div className="mb-2 flex items-end justify-between">
                <span className="label !mb-0">Medya</span>
                <button type="button" className={cx('btn btn-ghost btn-sm !h-7', !canEdit && 'hidden')} onClick={addMedia}>
                  <FolderOpen /> Kütüphaneden ekle
                </button>
              </div>
              {(post.assets.length > 0 || generating) && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {post.assets.map((asset, index) => (
                    <span key={asset.id} className="group/m relative h-24 w-24 overflow-hidden rounded-xl bg-sunken">
                      <button type="button" className="block h-full w-full" onClick={() => openLightbox(post.assetIds, index)} aria-label="Büyüt">
                        <img src={asset.thumbUrl || asset.url} alt="" className="h-full w-full object-cover" />
                      </button>
                      {canEdit && <button
                        type="button"
                        aria-label="Gönderiden çıkar"
                        onClick={() => void patchNow({ assetIds: post.assetIds.filter((x) => x !== asset.id) })}
                        className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white opacity-0 group-hover/m:opacity-100 focus-visible:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>}
                    </span>
                  ))}
                  {generating && <span className="exposing grid h-24 w-24 place-items-center rounded-xl text-[0.74rem] text-ink-2">Üretiliyor</span>}
                </div>
              )}
              <div className="rounded-xl border border-line bg-surface focus-within:border-line-strong">
                <MentionInput
                  ariaLabel="Görsel istemi"
                  value={prompt}
                  onChange={(value) => {
                    setPrompt(value);
                    queue({ imagePrompt: value });
                  }}
                  entities={app.entities}
                  minHeight={72}
                  maxHeight={200}
                  menuSide="top"
                  placeholder="Görseli anlatın. Kişi ya da logo referansı için @ ile anın."
                  className="px-3.5 pt-3 pb-1 text-[0.93rem] leading-relaxed"
                />
                <div className="flex items-center justify-between gap-2 p-2">
                  <span className="hint pl-1.5">
                    {getFormat(post.platform, post.format).aspect} · {brand ? `${brand.name} paleti eklenir` : 'marka seçilmedi'}
                  </span>
                  <button type="button" className={cx('btn btn-accent btn-sm', !canAi && 'hidden')} disabled={!prompt.trim() || generating} onClick={generate}>
                    {generating ? <Spinner /> : post.assets.length ? <Sparkles /> : <ImagePlus />}
                    {post.assets.length ? 'Yeni görsel üret' : 'Görseli üret'}
                  </button>
                </div>
              </div>
            </div>

            <AltTextSection post={post} canEdit={canEdit} canAi={canAi && hasText} />

            <CarouselSection post={post} brand={brand} hasText={hasText} queue={queue} flush={flush} />

            {canEdit && post.status !== 'published' && <BestTimeChips post={post} onPick={(scheduledAt) => void patchNow({ scheduledAt })} />}

            <div className="grid gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
              <Field label="Yayın tarihi" hint="Tarih verince gönderi takvime düşer.">
                <input
                  id="gonderi-tarihi"
                  type="datetime-local"
                  className="input"
                  value={toLocalInput(post.scheduledAt)}
                  onChange={(event) => void patchNow({ scheduledAt: event.target.value ? new Date(event.target.value).toISOString() : null })}
                />
              </Field>
              <Field label="Durum" hint={showResults ? undefined : '“Yayınlandı” yapınca sonuç alanları açılır.'}>
                <select className="input" value={post.status} onChange={(event) => void patchNow({ status: event.target.value as PostStatus })}>
                  {POST_STATUSES.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Sorumlu" hint="Atanan üyeye bildirim gider.">
                <select className="input" value={post.assigneeId ?? ''} onChange={(event) => void patchNow({ assigneeId: event.target.value || null })}>
                  <option value="">Atanmadı</option>
                  {app.team.members.map((member) => (
                    <option key={member.id} value={member.id}>{member.id === app.me.id ? `${member.name} (siz)` : member.name}</option>
                  ))}
                </select>
              </Field>
            </div>

            {showResults && <ResultsSection post={post} queue={queue} flush={flush} hasText={hasText} />}

            <ApprovalSection post={post} flush={flush} required={app.settings.workflow.internalApproval} />

            <ReviewSection post={post} local={app.app.local} flush={flush} blocked={app.settings.workflow.internalApproval && post.approval?.status !== 'approved'} />

            <Field label="Ekip notu">
              <textarea
                className="input"
                rows={2}
                placeholder="Onay bekleyenler, bağlantılar, hatırlatmalar…"
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  queue({ notes: event.target.value });
                }}
              />
            </Field>
          </fieldset>
          <div className="mx-auto w-full max-w-[44rem] px-6 pb-12 max-md:px-4">
            <PostComments postId={post.id} />
          </div>
          <DuplicateDialog post={post} open={adapting} onClose={() => setAdapting(false)} canAdapt={canAi && hasText} />
          <TranslateDialog
            post={post}
            draft={{ title, caption, hashtags }}
            open={translating}
            onClose={() => setTranslating(false)}
            flush={() => flush()}
            onApply={applyTranslation}
          />
          <SaveTemplateDialog post={post} open={templating} onClose={() => setTemplating(false)} />
          <RevisionsDialog
            post={post}
            open={history}
            onClose={() => setHistory(false)}
            canEdit={canEdit}
            onRestored={(next) => {
              if (next.id !== id) return;
              // Geri dönüş bütün yazı alanlarını yazar: bekleyen yazılar ve çakışmalar biter, öncekiler geçmişte kalır.
              window.clearTimeout(timer.current);
              const rest = { ...pendingPatch.current };
              for (const key of [...TEXT_FIELDS, 'textSource']) delete rest[key];
              pendingPatch.current = rest;
              const text = serverText(next);
              for (const field of TEXT_FIELDS) setLocal(field, text[field]);
              base.current = text;
              replaceConflict(null);
              queryClient.setQueryData(keys.post(next.id), next);
              if (Object.keys(rest).length) void flush();
            }}
          />
        </div>

        <aside className="min-h-0 overflow-y-auto border-l border-line bg-sunken px-6 py-7 max-lg:border-t max-lg:border-l-0">
          <div className="mb-4 flex items-center justify-center gap-2 text-[0.82rem] text-ink-3">
            <PlatformBadge platform={post.platform} /> {platform.label} · {getFormat(post.platform, post.format).label}
          </div>
          <Preview post={post} brand={brand} caption={caption} hashtags={hashtags} />
          <ReadinessList items={readiness} />
          <BrandCheckPanel
            post={post}
            brand={brand}
            caption={caption}
            hashtags={hashtags}
            canAi={canAi && hasText}
            canEdit={canEdit}
            onApply={(next, source) => {
              setCaption(next);
              if (source === 'ai') {
                void flush().then(() => {
                  settle('caption');
                  return patchNow({ caption: next, textSource: 'ai' });
                });
              }
              else queue({ caption: next });
            }}
          />
        </aside>
      </div>
    </div>
  );
}
