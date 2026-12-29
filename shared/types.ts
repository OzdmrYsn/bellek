// Sunucu ile arayüzün ortak sözleşmesi. API'den dönen her şey buradaki tiplerle konuşur.

import type { Permission } from './permissions.ts';

export type ID = string;

// ───────────────────────── Medya ─────────────────────────

export type AssetKind = 'image' | 'video';
export type AssetSource = 'upload' | 'generated' | 'crop' | 'design';

export interface Asset {
  id: ID;
  kind: AssetKind;
  source: AssetSource;
  filename: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  title: string | null;
  /** Görseli göremeyenler için kısa açıklama; gönderiyle paylaşılır. */
  altText: string;
  prompt: string | null;
  model: string | null;
  provider: string | null;
  params: Record<string, unknown> | null;
  parentId: ID | null;
  jobId: ID | null;
  /** Dosyayı üreten ya da yükleyen üye; hesaplardan önceki kayıtlarda boş olabilir. */
  userId: ID | null;
  favorite: boolean;
  tags: string[];
  createdAt: string;
  deletedAt: string | null;
  url: string;
  thumbUrl: string;
  /** Bu görseli referans olarak kullanan varlıklar. */
  entityIds: ID[];
}

// ───────────────────────── Hafıza ─────────────────────────

export type EntityType = 'person' | 'brand' | 'product' | 'style' | 'place';

export type BrandColorRole = 'primary' | 'secondary' | 'accent' | 'neutral' | 'background' | 'text';

export interface BrandColor {
  name: string;
  hex: string;
  role: BrandColorRole;
}

/** Marka kiti. Diğer varlık türleri bu alanların yalnızca bir kısmını kullanır. */
export interface EntityData {
  // marka
  tagline?: string;
  industry?: string;
  audience?: string;
  tone?: string;
  values?: string;
  colors?: BrandColor[];
  fonts?: { heading?: string; body?: string };
  hashtags?: string[];
  dos?: string;
  donts?: string;
  website?: string;
  socials?: Partial<Record<PlatformId, string>>;
  emoji?: 'none' | 'light' | 'rich';
  /** Müşteriyle anlaşılan aylık gönderi sayısı (0 = paket yok). */
  monthlyPosts?: number;
  // kişi
  role?: string;
  // ürün
  category?: string;
  price?: string;
}

export type EntityAssetRole = 'reference' | 'logo' | 'example';

export interface Entity {
  id: ID;
  type: EntityType;
  name: string;
  handle: string;
  description: string;
  /** Yapay zekânın referans fotoğraflardan çıkardığı görünüm / üslup profili. */
  profile: string;
  data: EntityData;
  avatarAssetId: ID | null;
  avatarUrl: string | null;
  /** Kart önizlemesi için ilk birkaç referansın küçük görselleri. */
  previewUrls: string[];
  pinned: boolean;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface EntityAsset extends Asset {
  role: EntityAssetRole;
  position: number;
  note: string | null;
}

export interface EntityDetail extends Entity {
  assets: EntityAsset[];
  memories: Memory[];
  /** Bu varlıkla üretilmiş son çıktılar. */
  generations: Asset[];
}

export type MemoryCategory = 'fact' | 'preference' | 'style' | 'rule';

/** Hafıza kaydı içe aktarmanın sonucu. */
export interface EntityKitImport {
  entity: Entity;
  /** Kayda bağlanan dosya sayısı (kütüphanede zaten olanlar dahil). */
  files: number;
  /** Okunamayan ya da arşivde bulunmayan dosyalar. */
  skipped: number;
  memories: number;
  /** Aynı adlı bir kayıt olduğu için adın sonuna sayı eklendiyse. */
  renamed: boolean;
}

export interface Memory {
  id: ID;
  content: string;
  category: MemoryCategory;
  entityId: ID | null;
  source: 'manual' | 'auto';
  pinned: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ───────────────────────── Sohbet ─────────────────────────

export type ChatMode = 'auto' | 'text' | 'image' | 'video' | 'post';

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'job'; jobId: ID }
  | { type: 'post'; postId: ID }
  | { type: 'memory'; memoryId: ID; content: string }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; text: string; action?: 'settings' };

export interface MessageOptions {
  textModel?: string;
  /** Birden fazla model seçilirse aynı istem yan yana karşılaştırılır. */
  imageModels?: string[];
  videoModel?: string;
  aspect?: string;
  count?: number;
  duration?: number;
  resolution?: string;
  quality?: string;
  /** Tam piksel boyutu; verilirse oran bundan türetilir ve çıktı bu ölçüye getirilir. */
  width?: number;
  height?: number;
  /** İstemi hafızadaki bilgilerle zenginleştir. */
  enhance?: boolean;
  /** Video için önce referanslardan bir anahtar kare üret. */
  keyframe?: boolean;
}

export interface Mention {
  entityId: ID;
  handle: string;
}

export interface Usage {
  input: number;
  output: number;
}

export type MessageStatus = 'streaming' | 'done' | 'error' | 'stopped';

export interface Message {
  id: ID;
  conversationId: ID;
  role: 'user' | 'assistant';
  content: string;
  parts: MessagePart[];
  mode: ChatMode;
  mentions: Mention[];
  attachments: ID[];
  options: MessageOptions;
  model: string | null;
  status: MessageStatus;
  error: string | null;
  usage: Usage | null;
  createdAt: string;
}

export interface Conversation {
  id: ID;
  title: string;
  pinned: boolean;
  /** Sohbete sabitlenen marka: her istekte bağlama eklenir. */
  brandId: ID | null;
  /** Sohbeti başlatan üye. */
  userId: ID | null;
  preview: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
  jobs: Job[];
  posts: Post[];
  /** Mesajlarda geçen ekler ve üretimler. */
  assets: Asset[];
}

// ───────────────────────── Üretim işleri ─────────────────────────

export type JobType = 'image' | 'video';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled';

export interface JobRef {
  assetId: ID;
  label: string;
  entityId?: ID;
}

export type JobOp = 'generate' | 'inpaint' | 'remove-bg' | 'upscale' | 'montage';

/**
 * Kısa video şablonu: `plain` görseller üçer saniye; `fast` hızlı kesme (görseller 1,5 sn,
 * videolar en çok 4 sn); `story` görseller dörder saniye, yavaşça yakınlaşarak.
 */
export type MontageStyle = 'plain' | 'fast' | 'story';

export interface MontageSpec {
  /** Sırayla birleştirilecek video ve görseller. */
  assetIds: ID[];
  width: number;
  height: number;
  voiceover?: { text: string; provider: SpeechProvider; voice?: string };
  /** Seslendirme varsa metinden; yoksa videodaki konuşmadan (OpenAI ile yazıya dökülür). */
  subtitles?: boolean;
  /** Sona logolu kapanış eklenecek marka. */
  outroBrandId?: ID | null;
  title?: string;
  style?: MontageStyle;
  /** İlk saniyelerde videonun üstünde büyük harflerle duran açılış yazısı. */
  hook?: string;
  /** Takımın müzik kitaplığından fon müziği. */
  musicId?: ID | null;
}

/** Takımın montajlarda kullandığı müzik dosyası. */
export interface MusicTrack {
  id: ID;
  name: string;
  duration: number;
  size: number;
  url: string;
  createdAt: string;
}

export type SpeechProvider = 'local' | 'openai' | 'google';

export interface JobInput {
  /** Varsayılan: 'generate'. */
  op?: JobOp;
  /** Düzenleme ve araç işlerinde kaynak görsel. */
  sourceAssetId?: ID;
  /** Bölge düzenlemede maske dosyasının adı (veri klasöründe). */
  maskFile?: string;
  montage?: MontageSpec;
  /** Çıktının getirileceği tam piksel boyutu. */
  width?: number;
  height?: number;
  /** Modele giden nihai istem. */
  prompt: string;
  /** Kullanıcının yazdığı özgün istek. */
  userPrompt?: string;
  aspect: string;
  count: number;
  refs: JobRef[];
  entityIds: ID[];
  duration?: number;
  resolution?: string;
  quality?: string;
  /** Video: ilk kare olarak kullanılacak görsel. */
  startAssetId?: ID;
  /** Video: referanslardan önce bir anahtar kare üret. */
  keyframe?: boolean;
  keyframeModel?: string;
}

export interface Job {
  id: ID;
  type: JobType;
  status: JobStatus;
  provider: string;
  model: string;
  modelLabel: string;
  input: JobInput;
  assetIds: ID[];
  assets: Asset[];
  progress: number | null;
  stage: string | null;
  error: string | null;
  conversationId: ID | null;
  messageId: ID | null;
  postId: ID | null;
  /** İşi başlatan (ya da en son yeniden deneyen) üye; harcama ona yazılır. */
  userId: ID | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

// ───────────────────────── İçerik ─────────────────────────

export type PlatformId = 'instagram' | 'tiktok' | 'x' | 'linkedin' | 'facebook' | 'youtube';
export type PostStatus = 'idea' | 'draft' | 'scheduled' | 'published';

export interface Slide {
  headline: string;
  body: string;
}

export interface PostMetrics {
  reach?: number;
  likes?: number;
  comments?: number;
  saves?: number;
  shares?: number;
  clicks?: number;
}

export interface PostData {
  /** Tasarım düzeninde görselin üzerine yazılacak kısa başlık. */
  headline?: string;
  subline?: string;
  /** Kaydırmalı gönderinin kareleri. */
  slides?: Slide[];
  /** Yayın sonrası elle girilen sonuçlar. */
  metrics?: PostMetrics;
  /** Dışarıdan içe aktarılan gönderinin kaynağı; yeniden aktarımda aynı gönderi güncellenir. */
  source?: { kind: 'instagram'; id: string; url: string };
  /** Müşterinin portaldan gönderdiği istek; ekip gönderiyi değiştirse de özgün hâli kalır. */
  request?: { name: string; title: string; body: string; date: string | null; at: string };
}

/** Yayınlanmış gönderilerin sayılarını Instagram'dan güncellemenin özeti. */
export interface MetricsSync {
  updated: number;
  /** Metni aynı olduğu için Instagram'daki karşılığına bağlanan gönderiler. */
  linked: number;
  failed: string[];
}

export type ReviewStatus = 'pending' | 'approved' | 'changes';

export interface PostReview {
  /** Tek gönderilik bağlantının anahtarı; kampanya bağlantısıyla sorulduysa boş. */
  token: string;
  /** Karar kampanya onay bağlantısından geliyor. */
  campaign: boolean;
  status: ReviewStatus;
  reviewer: string;
  comment: string;
  createdAt: string;
  decidedAt: string | null;
}

export interface Campaign {
  id: ID;
  brandId: ID | null;
  title: string;
  brief: string;
  platforms: PlatformId[];
  /** Görseller hazır olunca uygulanacak tasarım düzeni; boşsa uygulanmaz. */
  template: string;
  postCount: number;
  createdAt: string;
}

/** Kampanya onay sayfası: kampanyanın her gönderisi kendi onay belirteciyle. */
export interface CampaignReviewView {
  title: string;
  brandName: string | null;
  /** Gönderilerin kendi onay belirteçleri dışarı verilmez; kararlar kampanya belirteci ve gönderi kimliğiyle verilir. */
  items: { postId: ID; view: ReviewView }[];
}

/** Kampanya için açık onay bağlantısı; yoksa `null`. */
export interface CampaignReviewLink {
  token: string;
  createdAt: string;
}

/** Onay sayfasında dışarıya açılan, gönderinin sınırlı görünümü. */
export interface ReviewView {
  review: PostReview;
  post: {
    title: string;
    platform: PlatformId;
    format: string;
    caption: string;
    hashtags: string[];
    scheduledAt: string | null;
    media: { url: string; kind: AssetKind; alt: string }[];
  };
  brandName: string | null;
}

/** Müşteri portalında gönderi altındaki yazışma: müşterinin yorumları ve ekibin yanıtları. */
export interface ClientComment {
  id: ID;
  postId: ID;
  /** Müşterinin yazdığı ad ya da yanıtlayan üyenin adı. */
  authorName: string;
  /** Ekipten bir üyenin yanıtı. */
  fromTeam: boolean;
  body: string;
  createdAt: string;
}

/** Markanın müşteri portalı (ekibin gördüğü); kapalıysa `null`. */
export interface PortalInfo {
  token: string;
  hasPassword: boolean;
  createdAt: string;
  lastSeenAt: string | null;
}

/** Portalda müşterinin gördüğü gönderi: yalnızca paylaşılacak kadarı. */
export interface PortalPost {
  id: ID;
  title: string;
  platform: PlatformId;
  format: string;
  caption: string;
  hashtags: string[];
  scheduledAt: string | null;
  status: PostStatus;
  media: { url: string; kind: AssetKind; alt: string }[];
  review: { status: ReviewStatus; reviewer: string; comment: string; decidedAt: string | null } | null;
  comments: ClientComment[];
}

export interface PortalView {
  brand: { name: string; logoUrl: string | null };
  posts: PortalPost[];
  requests: PortalRequest[];
}

/** Müşterinin portaldan gönderdiği istek ve son durumu. */
export interface PortalRequest {
  id: ID;
  name: string;
  title: string;
  body: string;
  /** İstenen gün, YYYY-AA-GG. */
  date: string | null;
  createdAt: string;
  status: 'received' | 'planned' | 'published';
}

/** Ekip içi onay: müşteriye gitmeden önce takımdan bir onaylayanın kararı. */
export type ApprovalStatus = 'pending' | 'approved' | 'changes';

export interface PostApproval {
  status: ApprovalStatus;
  requestedBy: ID | null;
  requestedAt: string | null;
  decidedBy: ID | null;
  decidedAt: string | null;
  /** İsteyenin açıklaması ya da karar verenin notu. */
  note: string;
  /** Onaylandıktan sonra metin ya da medya değişti; yeniden onay bekliyor. */
  reopened?: boolean;
}

export interface Post {
  id: ID;
  /** Takım içi yorum sayısı. */
  commentCount: number;
  /** İşi bitirecek üye; yoksa `null`. */
  assigneeId: ID | null;
  brandId: ID | null;
  campaignId: ID | null;
  data: PostData;
  review: PostReview | null;
  /** Ekip içi onay; hiç istenmediyse `null`. */
  approval: PostApproval | null;
  title: string;
  platform: PlatformId;
  format: string;
  caption: string;
  hashtags: string[];
  assetIds: ID[];
  assets: Asset[];
  imagePrompt: string;
  status: PostStatus;
  scheduledAt: string | null;
  notes: string;
  designId: ID | null;
  conversationId: ID | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** Bu ay paketi dolmayan marka. */
export interface QuotaBehind {
  brandId: ID;
  name: string;
  quota: number;
  missing: number;
}

/** Bugün ekranı: her bölüm yapılacak bir iş türü. */
export interface TodayView {
  today: Post[];
  tomorrow: Post[];
  overdue: Post[];
  requests: Post[];
  changes: Post[];
  approvals: Post[];
  waiting: Post[];
  /** Son sözü müşterinin söylediği yazışmalar. */
  replies: { post: Post; author: string; body: string; at: string }[];
  quotas: QuotaBehind[];
}

// ───────────────────────── Tasarım ─────────────────────────

export interface LayerBase {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  hidden?: boolean;
  locked?: boolean;
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  assetId: ID;
  fit: 'cover' | 'contain';
  /** Kırpma içinde odak noktası (0–1). */
  focusX: number;
  focusY: number;
  radius: number;
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  font: string;
  size: number;
  weight: number;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  uppercase: boolean;
  /** Metnin arkasındaki dolgu; boşsa yok. */
  background: string;
  padding: number;
  radius: number;
  shadow: boolean;
}

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  shape: 'rect' | 'ellipse';
  fill: string;
  /** Verilirse fill → fill2 doğrusal geçiş çizilir. */
  fill2: string;
  angle: number;
  radius: number;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

export interface DesignDoc {
  background: string;
  layers: Layer[];
}

export interface Design {
  id: ID;
  name: string;
  width: number;
  height: number;
  doc: DesignDoc;
  /** Son dışa aktarımın kütüphanedeki kaydı. */
  assetId: ID | null;
  thumbUrl: string | null;
  postId: ID | null;
  brandId: ID | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ───────────────────────── Sağlayıcılar ve ayarlar ─────────────────────────

export type ProviderKind = 'anthropic' | 'openai' | 'google' | 'fal' | 'openai-compatible' | 'mock';
export type ModelKind = 'text' | 'image' | 'video';

export interface ModelOptions {
  /** fal: referans görsel verildiğinde kullanılacak uç nokta. */
  editEndpoint?: string;
  /** fal video: ilk kareden video. */
  imageEndpoint?: string;
  /** fal video: referans görsellerden video. */
  refEndpoint?: string;
  /** Her isteğe eklenecek ham parametreler. */
  extra?: Record<string, unknown>;
}

export interface ModelConfig {
  id: string;
  label: string;
  kind: ModelKind;
  /** Metin modeli görsel girdisi okuyabiliyor mu. */
  vision?: boolean;
  /** Tek istekte gönderilebilecek en fazla referans görsel. 0: desteklemiyor. */
  maxRefs?: number;
  /** Video: desteklenen süreler (sn). */
  durations?: number[];
  aspects?: string[];
  note?: string;
  enabled: boolean;
  custom?: boolean;
  options?: ModelOptions;
  /** Katalogdaki bilinen liste fiyatı; yoksa kullanıcı girer. */
  price?: ModelPrice;
}

/** ABD doları. Metin: 1 milyon belirteç başına; görsel: adet başına; video: saniye başına. */
export interface ModelPrice {
  input?: number;
  output?: number;
  unit?: number;
}

export interface BudgetSettings {
  /** Aylık tahmini harcama sınırı (USD); null ise sınır yok. */
  monthlyLimit: number | null;
  /** "saglayici:model" → kullanıcının girdiği fiyat. */
  prices: Record<string, ModelPrice>;
}

export interface UsageReport {
  rows: UsageRow[];
  /** Fiyatı bilinen kalemler için bu ayın tahmini harcaması. */
  monthSpend: number;
  /** Fiyatı girilmediği için hesaba katılamayan modeller. */
  unpriced: string[];
  budget: BudgetSettings;
  /** Geçerli fiyatlar (katalog + kullanıcı). */
  prices: Record<string, ModelPrice>;
  /** Kim ne kadar harcadı. */
  members: UsageMember[];
}

export interface UsageMember {
  /** `null`: hesaplar açılmadan önceki kayıtlar. */
  userId: ID | null;
  /** Seçilen aralıktaki istek sayısı ve tahmini tutar. */
  requests: number;
  cost: number;
  /** Bu ayın tahmini harcaması ve varsa kişisel sınırı. */
  monthSpend: number;
  limit: number | null;
}

export interface ProviderInfo {
  id: string;
  kind: ProviderKind;
  name: string;
  description: string;
  baseUrl: string;
  enabled: boolean;
  builtin: boolean;
  hasKey: boolean;
  keyHint: string;
  needsKey: boolean;
  keyUrl: string;
  models: ModelConfig[];
}

export interface ModelRef {
  /** "saglayici:model" biçiminde tam kimlik. */
  ref: string;
  providerId: string;
  providerName: string;
  model: ModelConfig;
}

export interface Defaults {
  text: string | null;
  /** Başlık, hafıza özeti gibi küçük işler için hızlı model. */
  utility: string | null;
  image: string | null;
  video: string | null;
}

export interface BackupSettings {
  intervalHours: number;
  keep: number;
  mirrorDir: string;
}

export interface GenerationSettings {
  aspect: string;
  count: number;
  refsPerEntity: number;
  enhance: boolean;
  autoMemory: boolean;
  videoDuration: number;
}

/** Takımın çalışma düzeni. */
export interface WorkflowSettings {
  /** Müşteri onay bağlantısı ancak ekip onayından sonra açılır. */
  internalApproval: boolean;
}

export interface Settings {
  workflow: WorkflowSettings;
  defaults: Defaults;
  backup: BackupSettings;
  generation: GenerationSettings;
  /** Her isteğe eklenen kalıcı yönerge (ör. "her zaman sen diye hitap et"). */
  customInstructions: string;
  budget: BudgetSettings;
  onboarded: boolean;
}

/** Geçmiş gönderilerden çıkarılan marka sesi; kaydedilmez, kullanıcı seçtiklerini uygular. */
export interface VoiceLearning {
  postCount: number;
  /** Modelin okuduğu gönderi sayısı (en fazla 80). */
  sampleCount: number;
  averageLength: number;
  emoji: 'none' | 'light' | 'rich';
  hashtags: { tag: string; count: number }[];
  tone: string;
  dos: string;
  donts: string;
  notes: string[];
}

// ───────────────────────── Bağlantılar (Google Drive, Instagram) ─────────────────────────

export interface DriveStatus {
  /** İstemci kimliği ve gizli anahtarı girilmiş. */
  configured: boolean;
  connected: boolean;
  /** Bağlı Google hesabının e-postası. */
  account: string | null;
  clientIdHint: string;
  /** Google Cloud'daki OAuth istemcisine eklenecek yönlendirme adresi. */
  redirectUri: string;
}

export interface InstagramStatus {
  connected: boolean;
  /** Anahtarın bağlı olduğu, takımın kendi Instagram işletme hesabı. */
  username: string | null;
  page: string | null;
}

export interface ConnectionsStatus {
  drive: DriveStatus;
  instagram: InstagramStatus;
}

export interface DriveUpload {
  uploaded: number;
  folderUrl: string;
  failed: { assetId: string; error: string }[];
}

/** Instagram'dan markaya aktarmanın özeti. */
export interface InstagramImport {
  profile: { username: string; name: string; biography: string; website: string; followers: number | null; mediaCount: number | null };
  /** Okunan gönderi sayısı. */
  media: number;
  /** Kütüphaneye alınıp markaya bağlanan dosya sayısı. */
  assets: number;
  logo: boolean;
  posts: { created: number; updated: number };
  /** Yapay zekâ kimlik alanlarını doldurdu. */
  analyzed: boolean;
  /** Ses tonu önerileri; kaydedilmez, kullanıcı seçer. */
  voice: VoiceLearning | null;
  failed: string[];
  entity: EntityDetail;
}

export interface MemorySuggestion {
  content: string;
  category: MemoryCategory;
}

export interface SpeechOption {
  provider: SpeechProvider;
  label: string;
  voices: { id: string; label: string }[];
}

export interface BackupFile {
  name: string;
  size: number;
  createdAt: string;
  reason: string;
}

export interface BackupStatus {
  dataDir: string;
  dbSize: number;
  mediaSize: number;
  mediaCount: number;
  lastBackupAt: string | null;
  lastMirrorAt: string | null;
  mirrorDir: string;
  mirrorError: string | null;
  integrity: 'ok' | 'error' | 'unknown';
  backups: BackupFile[];
}

/** Google Drive'a günlük otomatik yedek. */
export interface DriveBackupStatus {
  connected: boolean;
  enabled: boolean;
  lastAt: string | null;
  error: string | null;
  /** Süren iş; `total` 0 iken hazırlanıyor. */
  running: { kind: 'backup' | 'restore'; done: number; total: number } | null;
  restoreError: string | null;
}

export interface DriveBackupCopy {
  id: string;
  createdAt: string;
  size: number;
}

// ───────────────────────── Rakip takibi ─────────────────────────

export interface Competitor {
  id: ID;
  username: string;
  name: string;
  avatarUrl: string | null;
  followers: number | null;
  /** Son 30 günde (takip daha yeniyse başlangıçtan beri) takipçi değişimi. */
  followersChange: number | null;
  /** Son 7 günde paylaşılan gönderi. */
  lastWeek: number;
  /** Son 28 günün haftalık ortalaması. */
  perWeek: number;
  /** Son 28 günün gönderi başına beğeni + yorum ortalaması. */
  avgEngagement: number | null;
  checkedAt: string | null;
  error: string | null;
}

export interface CompetitorPost {
  id: string;
  competitorId: ID;
  username: string;
  caption: string;
  kind: 'image' | 'video' | 'carousel';
  url: string;
  postedAt: string;
  /** Hesap beğeni sayısını gizlediyse boş. */
  likes: number | null;
  comments: number | null;
  thumbUrl: string | null;
}

export interface CompetitorsView {
  competitors: Competitor[];
  /** Son 30 günün gönderileri, en yeniden eskiye. */
  posts: CompetitorPost[];
}

export interface Bootstrap {
  app: { name: string; version: string; dataDir: string; mock: boolean; ffmpeg: boolean; local: boolean; fal: boolean; transcribe: boolean; drive: boolean; instagram: boolean };
  settings: Settings;
  providers: ProviderInfo[];
  models: ModelRef[];
  entities: Entity[];
  conversations: Conversation[];
  counts: { assets: number; entities: number; memories: number; posts: number; trash: number };
  backup: { lastBackupAt: string | null; integrity: BackupStatus['integrity'] };
  me: Me;
  team: { name: string; members: TeamMember[] };
  /** Oturumdaki üyenin bu ayki tahmini harcaması ve kişisel sınırı. */
  spend: { month: number; limit: number | null };
}

export interface UsageRow {
  day: string;
  provider: string;
  model: string;
  kind: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Görsel: adet. Video: saniye. */
  units: number;
  /** Fiyat biliniyorsa tahmini tutar (USD). */
  cost: number | null;
}

export interface TrashItem {
  kind: 'asset' | 'entity' | 'conversation' | 'post' | 'memory' | 'design';
  id: ID;
  title: string;
  thumbUrl: string | null;
  deletedAt: string;
}

export interface SearchResult {
  kind: 'conversation' | 'entity' | 'asset' | 'post' | 'memory' | 'prompt' | 'template' | 'hashtagSet';
  id: ID;
  title: string;
  subtitle: string;
  thumbUrl: string | null;
  /** Kayıtlı istemin metni ya da etiket setinin etiketleri: seçilince kullanılır. */
  payload?: string;
  /** Kayıtlı istemin kipi. */
  mode?: ChatMode;
}

// ───────────────────────── Entegrasyonlar ─────────────────────────

export type IntegrationType = 'webhook';

export type IntegrationStatus = 'active' | 'inactive' | 'error';

export interface WebhookConfig {
  url: string;
  secret?: string;
  events: IntegrationEvent[];
}

export type IntegrationConfig = WebhookConfig;

export type IntegrationEvent =
  | 'post.created'
  | 'post.updated'
  | 'post.deleted'
  | 'post.due'
  | 'post.approved'
  | 'post.changes-requested'
  | 'job.completed'
  | 'job.failed'
  | 'asset.created'
  | 'asset.deleted'
  | 'entity.created'
  | 'entity.updated';

export interface Integration {
  id: ID;
  type: IntegrationType;
  name: string;
  config: IntegrationConfig;
  status: IntegrationStatus;
  lastError: string | null;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationInput {
  type: IntegrationType;
  name: string;
  config: IntegrationConfig;
}

export interface IntegrationPatch {
  name?: string;
  config?: Partial<IntegrationConfig>;
  status?: IntegrationStatus;
}

export interface IntegrationDelivery {
  integrationId: ID;
  event: IntegrationEvent;
  status: 'sent' | 'failed';
  error: string | null;
  attemptedAt: string;
}

// ───────────────────────── Canlı olaylar (SSE) ─────────────────────────

export interface NormalizedBox {
  /** Görsele göre 0–1 arası. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectedPerson extends NormalizedBox {
  label: string;
  /** Kişinin görünen tüm gövdesi; `x,y,w,h` ise yüz ve omuzları alan portre kadrajıdır. */
  body?: NormalizedBox;
  /** Yüzün kendisi; arayüz işaretini buraya koyar. */
  face?: NormalizedBox;
}

export interface PeopleDetection {
  people: DetectedPerson[];
  /** local: bu bilgisayarda bulundu · model: yapay zekâ modeli buldu · none: otomatik bulma kullanılamıyor. */
  method: 'local' | 'model' | 'none';
}

export interface FalCatalogItem {
  endpointId: string;
  name: string;
  category: string;
  description: string;
  group: string;
  groupLabel: string;
  thumbnailUrl: string;
  date: string;
}

// ───────────────────────── Canlı olaylar (SSE) ─────────────────────────

export type ServerEvent =
  | { type: 'hello'; at: string }
  /** `offset`: parçanın bu ekten önceki uzunluğu. Ekler bu sayede sırasız ya da yinelenmiş gelse de doğru yere yazılır. */
  | { type: 'message.delta'; conversationId: ID; messageId: ID; partIndex: number; offset: number; text: string }
  | { type: 'message.pending'; conversationId: ID; messageId: ID; label: string | null }
  | { type: 'message.updated'; conversationId: ID; message: Message }
  | { type: 'job.updated'; job: Job }
  /** `by` ve `tab`: düzenlemeyi yapan üye ve sekmesi (yalnızca elle güncellemede); açık editörler çakışmayı buradan anlar. */
  | { type: 'post.updated'; post: Post; by?: ID | null; tab?: string | null }
  | { type: 'conversation.updated'; conversation: Conversation }
  | { type: 'memory.changed' }
  | { type: 'entity.changed'; entityId: ID }
  | { type: 'asset.changed' }
  | { type: 'integration.changed' }
  | { type: 'team.changed' }
  | { type: 'notification.new'; notification: AppNotification }
  | { type: 'notification.read'; userId: ID }
  | { type: 'prompts.changed' }
  | { type: 'hashtagSets.changed' }
  | { type: 'collections.changed' }
  | { type: 'templates.changed' }
  | { type: 'comments.changed'; postId: ID }
  | { type: 'backup.done'; at: string };

// ───────────────────────── Gönderi şablonları ─────────────────────────

/** Bir gönderinin yeniden kullanılabilir iskeleti; medya ve tarih taşınmaz. */
export interface PostTemplate {
  id: ID;
  name: string;
  platform: PlatformId;
  format: string;
  title: string;
  caption: string;
  hashtags: string[];
  imagePrompt: string;
  notes: string;
  brandId: ID | null;
  data: PostData;
  userId: ID | null;
  useCount: number;
  createdAt: string;
  updatedAt: string;
}

// ───────────────────────── Benzer görseller ─────────────────────────

/** Görsel ve algısal parmak izi farkı (0: aynı, 64: tamamen farklı). */
export interface SimilarAsset extends Asset {
  distance: number;
}

/** Kütüphanede hiçbir yerde kullanılmayan eski dosyalar (temizlik önerisi). */
export interface UnusedReport {
  items: (Asset & { inChat: boolean })[];
  /** Ölçüte uyan bütün dosyalar (liste en fazla 500 gösterir). */
  total: number;
  bytes: number;
  /** Yalnızca bir sohbette görünen dosya sayısı (sohbettekiler dahil edilmediyse listede yoktur). */
  chatOnly: number;
  days: number;
}

export interface DuplicateReport {
  /** Neredeyse aynı dosya grupları; her grubun ilki en eskisidir. */
  groups: Asset[][];
  /** Karşılaştırılan dosya sayısı. */
  scanned: number;
  /** Parmak izi henüz çıkarılmamış dosya sayısı (arka planda dolduruluyor). */
  pending: number;
  /** Gönderide, tasarımda ya da hafızada kullanılan dosyalar; silinmek üzere önerilmez. */
  inUse: ID[];
}

// ───────────────────────── Koleksiyonlar ─────────────────────────

export interface Collection {
  id: ID;
  name: string;
  description: string;
  userId: ID | null;
  /** Çöpte olmayan dosya sayısı. */
  assetCount: number;
  /** Kart önizlemesi için son eklenen birkaç dosyanın küçük görseli. */
  previewUrls: string[];
  createdAt: string;
  updatedAt: string;
}

// ───────────────────────── Kayıtlı istemler ─────────────────────────

/** Takımın tekrar tekrar kullandığı bir istem; @anmalar metnin içinde kalır. */
/** Sık kullanılan etiket grubu; `brandId` verilirse o markanın gönderilerinde öne çıkar. */
export interface HashtagSet {
  id: ID;
  name: string;
  tags: string[];
  brandId: ID | null;
  userId: ID | null;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedPrompt {
  id: ID;
  title: string;
  body: string;
  /** Eklenince seçilecek kip; `auto` ise kip değişmez. */
  mode: ChatMode;
  userId: ID | null;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ───────────────────────── Bildirimler ─────────────────────────

export type NotificationKind = 'review' | 'review.reminder' | 'approval' | 'report' | 'job.failed' | 'job.done' | 'budget' | 'post.due' | 'member.joined' | 'comment' | 'digest' | 'safety' | 'login' | 'assigned';

/** Gönderide takım içi yorum. */
export interface PostComment {
  id: ID;
  postId: ID;
  userId: ID | null;
  body: string;
  /** Anılan üyeler; onlara bildirim gider. */
  mentions: ID[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Gönderi metninin bir sürümü. `original`: geçmiş tutulmaya başlamadan önceki hâli;
 * `edit`: elle düzenleme; `ai`: yapay zekânın yazdığı ya da önerisi uygulanan metin;
 * `restore`: eski bir sürüme dönüş.
 */
export type RevisionSource = 'original' | 'edit' | 'ai' | 'restore';

export interface PostRevision {
  id: ID;
  postId: ID;
  title: string;
  caption: string;
  hashtags: string[];
  imagePrompt: string;
  notes: string;
  source: RevisionSource;
  userId: ID | null;
  createdAt: string;
  /** Aynı kişinin art arda düzenlemeleri tek sürümde birleşir; son yazıldığı an. */
  updatedAt: string;
  /** Gönderinin şimdiki metniyle aynı mı. */
  current: boolean;
}

/** Kişiye özel bildirim. (`Notification` adı tarayıcının yerleşik sınıfıyla çakışmasın diye.) */
export interface AppNotification {
  id: ID;
  userId: ID;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Tıklanınca gidilecek uygulama içi yol. */
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationList {
  items: AppNotification[];
  unread: number;
}

// ───────────────────────── Hesaplar ve takım ─────────────────────────

/** Sahip takımı kuran hesaptır ve her yetkiye sahiptir; üyelerin yetkileri tek tek verilir. */
export type UserRole = 'owner' | 'member';

/** Oturum açmış kullanıcının kendisi. */
export interface Me {
  id: ID;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: UserRole;
  /** Geçerli yetkiler; sahipte katalogdaki her şey. */
  permissions: Permission[];
  /** İlk girişteki ad ve profil resmi adımı tamamlandı mı. */
  onboarded: boolean;
  /** Şifreyi yönetici belirledi: üye kendi şifresini koymadan stüdyoya giremez. */
  mustChangePassword: boolean;
  createdAt: string;
  /** İlk girişini tamamladığı an; davet edilen üyede hesabın açılışından sonra olabilir. */
  onboardedAt: string | null;
}

/** Davet bağlantısının açtığı karşılama: kim, hangi takıma. */
export interface InviteInfo {
  teamName: string;
  email: string;
  name: string;
}

export interface AuthState {
  /** Henüz hiç hesap yok: ilk hesap (takım sahibi) oluşturulmalı. */
  setup: boolean;
  /**
   * İlk hesabın nereden açılabileceği. `open`: bu tarayıcıdan; `code`: kurulum
   * koduyla (BELLEK_PASSWORD); `local-only`: yalnızca Bellek'in çalıştığı bilgisayardan.
   */
  setupMode: 'open' | 'code' | 'local-only';
  user: Me | null;
  /** Yalnızca oturum açıkken dolu; giriş yapmamış birine takımın adı söylenmez. */
  teamName: string;
  /**
   * İstek Bellek'in çalıştığı bilgisayardan geldiyse bu kurulumun yeri; ana sayfada yeni bir
   * takım kurma yolunu göstermek için. Ağdaki başka bir cihaza hiç gönderilmez.
   */
  machine: { dataDir: string; port: number; platform: string } | null;
}

export interface SetupInput {
  teamName: string;
  name: string;
  email: string;
  password: string;
  code?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface TeamMember {
  id: ID;
  name: string;
  avatarUrl: string | null;
  role: UserRole;
  // Aşağıdakiler yalnızca takımı yönetebilenlere gönderilir.
  email?: string;
  permissions?: Permission[];
  onboarded?: boolean;
  disabled?: boolean;
  lastSeenAt?: string | null;
  createdAt?: string;
  /** Aylık kişisel harcama sınırı (ABD doları); `null` ise sınırsız. */
  monthlyLimit?: number | null;
  /** Henüz giriş yapmamış üyenin davet bağlantısının yolu (`/davet/…`). */
  invitePath?: string | null;
}

export interface TeamAccess {
  /** Sunucu yalnızca bu bilgisayardan erişilebilir durumda mı. */
  local: boolean;
  /** Takım arkadaşlarının girebileceği adresler. */
  urls: string[];
}

export interface Team {
  name: string;
  members: TeamMember[];
  access?: TeamAccess;
}

export interface MemberInput {
  email: string;
  password: string;
  name?: string;
  permissions: Permission[];
  monthlyLimit?: number | null;
}

export interface MemberPatch {
  name?: string;
  email?: string;
  permissions?: Permission[];
  disabled?: boolean;
  /** Verilirse şifre sıfırlanır, açık oturumları kapanır ve üye ilk girişte yeni şifre belirler. */
  password?: string;
  monthlyLimit?: number | null;
}

export interface SessionInfo {
  id: ID;
  current: boolean;
  device: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface ActivityEntry {
  id: number;
  at: string;
  userId: ID | null;
  userName: string;
  action: string;
  summary: string;
}
