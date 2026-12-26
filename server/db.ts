import { DatabaseSync, type StatementSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDirs, paths } from './config.ts';

type Param = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

let db: DatabaseSync | null = null;
let statements = new Map<string, StatementSync>();

/** Şema sürümleri sırayla uygulanır; uygulanmış bir sürüm asla değiştirilmez. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE assets (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    width INTEGER,
    height INTEGER,
    duration REAL,
    sha256 TEXT NOT NULL,
    path TEXT NOT NULL,
    thumb TEXT,
    title TEXT,
    prompt TEXT,
    model TEXT,
    provider TEXT,
    params TEXT,
    parent_id TEXT,
    job_id TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX assets_created ON assets(created_at DESC);
  CREATE INDEX assets_sha ON assets(sha256);
  CREATE INDEX assets_job ON assets(job_id);

  CREATE TABLE entities (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    handle TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    profile TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}',
    avatar_asset_id TEXT,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE UNIQUE INDEX entities_handle ON entities(handle) WHERE deleted_at IS NULL;

  CREATE TABLE entity_assets (
    entity_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'reference',
    position INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entity_id, asset_id)
  );
  CREATE INDEX entity_assets_asset ON entity_assets(asset_id);

  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'fact',
    entity_id TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    source_message_id TEXT,
    pinned INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX memories_entity ON memories(entity_id);

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    brand_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX conversations_updated ON conversations(updated_at DESC);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    parts TEXT NOT NULL DEFAULT '[]',
    mode TEXT NOT NULL DEFAULT 'auto',
    mentions TEXT NOT NULL DEFAULT '[]',
    attachments TEXT NOT NULL DEFAULT '[]',
    options TEXT NOT NULL DEFAULT '{}',
    model TEXT,
    status TEXT NOT NULL DEFAULT 'done',
    error TEXT,
    usage TEXT,
    seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX messages_conversation ON messages(conversation_id, seq);

  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    model_label TEXT NOT NULL DEFAULT '',
    input TEXT NOT NULL DEFAULT '{}',
    asset_ids TEXT NOT NULL DEFAULT '[]',
    external_id TEXT,
    external_meta TEXT,
    progress REAL,
    stage TEXT,
    error TEXT,
    conversation_id TEXT,
    message_id TEXT,
    post_id TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX jobs_status ON jobs(status);
  CREATE INDEX jobs_message ON jobs(message_id);
  CREATE INDEX jobs_conversation ON jobs(conversation_id);

  CREATE TABLE posts (
    id TEXT PRIMARY KEY,
    brand_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT 'instagram',
    format TEXT NOT NULL DEFAULT 'portrait',
    caption TEXT NOT NULL DEFAULT '',
    hashtags TEXT NOT NULL DEFAULT '[]',
    asset_ids TEXT NOT NULL DEFAULT '[]',
    image_prompt TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    scheduled_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    design_id TEXT,
    conversation_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX posts_scheduled ON posts(scheduled_at);

  CREATE TABLE designs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    doc TEXT NOT NULL DEFAULT '{}',
    asset_id TEXT,
    post_id TEXT,
    brand_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE cache (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE usage_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    kind TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    units INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX usage_ts ON usage_log(ts);
  `,
  // v2 — kampanyalar, kaydırmalı gönderiler, sonuç ölçümleri ve onay bağlantıları.
  `
  ALTER TABLE posts ADD COLUMN campaign_id TEXT;
  ALTER TABLE posts ADD COLUMN data TEXT NOT NULL DEFAULT '{}';
  CREATE INDEX posts_campaign ON posts(campaign_id);

  CREATE TABLE campaigns (
    id TEXT PRIMARY KEY,
    brand_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    brief TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE reviews (
    token TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewer TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX reviews_post ON reviews(post_id);
  `,
  // v3 — hesaplar, oturumlar, takım yetkileri ve etkinlik günlüğü.
  // Tek bir çalışma alanı vardır: sahip takımı kurar, üyeleri e-posta ve şifreyle
  // kendisi açar. Profil resmi yedeklerle birlikte taşınsın diye veritabanında durur.
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'member',
    permissions TEXT NOT NULL DEFAULT '[]',
    password_hash TEXT NOT NULL,
    avatar BLOB,
    avatar_at TEXT,
    onboarded_at TEXT,
    disabled_at TEXT,
    last_seen_at TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX users_email ON users(email);

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX sessions_token ON sessions(token_hash);
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX activity_ts ON activity(ts);

  ALTER TABLE conversations ADD COLUMN user_id TEXT;
  CREATE INDEX conversations_user ON conversations(user_id);
  `,
  // v4 — davet bağlantısı ve ilk girişte yeni şifre, üye başına harcama sınırı,
  // harcamanın, işlerin ve kütüphane dosyalarının kime ait olduğu.
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN invite_token TEXT;
  ALTER TABLE users ADD COLUMN monthly_limit REAL;
  CREATE UNIQUE INDEX users_invite ON users(invite_token) WHERE invite_token IS NOT NULL;

  ALTER TABLE usage_log ADD COLUMN user_id TEXT;
  CREATE INDEX usage_user ON usage_log(user_id, ts);
  ALTER TABLE jobs ADD COLUMN user_id TEXT;
  ALTER TABLE assets ADD COLUMN user_id TEXT;
  CREATE INDEX assets_user ON assets(user_id);

  -- Eski kayıtlar: sohbetten üretilenler sohbetin sahibine yazılır.
  UPDATE jobs SET user_id = (SELECT c.user_id FROM conversations c WHERE c.id = jobs.conversation_id)
   WHERE conversation_id IS NOT NULL;
  UPDATE assets SET user_id = (SELECT j.user_id FROM jobs j WHERE j.id = assets.job_id) WHERE job_id IS NOT NULL;
  -- Tek hesap varsa geri kalan her şey onundur. Hiç hesap yoksa kurulumda sahibe devredilir.
  UPDATE jobs SET user_id = (SELECT id FROM users LIMIT 1) WHERE user_id IS NULL AND (SELECT COUNT(*) FROM users) = 1;
  UPDATE assets SET user_id = (SELECT id FROM users LIMIT 1) WHERE user_id IS NULL AND (SELECT COUNT(*) FROM users) = 1;
  UPDATE usage_log SET user_id = (SELECT id FROM users LIMIT 1) WHERE user_id IS NULL AND (SELECT COUNT(*) FROM users) = 1;
  `,
  // v5 — kişiye özel bildirimler ve yayın zamanı gelen gönderilerin bir kez duyurulması.
  `
  CREATE TABLE notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    link TEXT,
    created_at TEXT NOT NULL,
    read_at TEXT
  );
  CREATE INDEX notifications_user ON notifications(user_id, created_at DESC);

  -- Hangi yayın zamanı için duyuru yapıldı; tarih değişirse gönderi yeniden duyurulur.
  ALTER TABLE posts ADD COLUMN due_announced TEXT;
  `,
  // v6 — takımın kayıtlı istemleri (istem kütüphanesi).
  `
  CREATE TABLE prompts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'auto',
    user_id TEXT,
    use_count INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX prompts_usage ON prompts(use_count DESC, updated_at DESC);
  `,
  // v7 — gönderilerde takım içi yorumlar.
  `
  CREATE TABLE post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT,
    body TEXT NOT NULL,
    mentions TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX post_comments_post ON post_comments(post_id, created_at);
  `,
  // v8 — kütüphane koleksiyonları. Bir dosya birden fazla koleksiyonda olabilir;
  // koleksiyonu silmek dosyalara dokunmaz.
  `
  CREATE TABLE collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    user_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE collection_assets (
    collection_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (collection_id, asset_id)
  );
  CREATE INDEX collection_assets_asset ON collection_assets(asset_id);
  `,
  // v9 — algısal parmak izi: benzer ve neredeyse aynı görselleri bulmak için. Eski
  // dosyalar açılışta arka planda doldurulur.
  `
  ALTER TABLE assets ADD COLUMN phash TEXT;
  `,
  // v10 — gönderi şablonları: tekrar eden biçimlerin (haftanın ürünü, müşteri yorumu…) iskeleti.
  `
  CREATE TABLE post_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    user_id TEXT,
    use_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // v11 — gönderinin sorumlusu: işi kimin bitireceği.
  `
  ALTER TABLE posts ADD COLUMN assignee_id TEXT;
  CREATE INDEX posts_assignee ON posts(assignee_id);
  `,
  // v12 — kampanya onay bağlantısı: tek bağlantı, kampanyanın bütün gönderileri.
  `
  CREATE TABLE campaign_reviews (
    token TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX campaign_reviews_campaign ON campaign_reviews(campaign_id);
  `,
  // v13 — kampanya onayının gönderi kayıtları kampanya bağlantısına bağlanır; gönderilerin kendi
  // belirteçleri müşteriye hiç gitmez, bağlantı kapanınca erişim tek hamlede biter.
  `
  ALTER TABLE reviews ADD COLUMN campaign_token TEXT;
  CREATE INDEX reviews_campaign ON reviews(campaign_token);
  `,
  // v14 — gönderinin yazı alanlarının sürüm geçmişi: başlık, metin, etiketler, görsel tarifi ve notların son 20 hâli.
  // Aynı kişinin aynı sekmede art arda yazdıkları on dakikalık tek bir sürümde birleşir.
  `
  CREATE TABLE post_revisions (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    hashtags TEXT NOT NULL DEFAULT '[]',
    image_prompt TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'edit',
    user_id TEXT,
    tab TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX post_revisions_post ON post_revisions(post_id, updated_at);
  `,
  // v15 — görsellerin alt metni (ekran okuyucular ve platformların erişilebilirlik alanı için).
  `
  ALTER TABLE assets ADD COLUMN alt_text TEXT NOT NULL DEFAULT '';
  `,
  // v16 — etiket setleri: sık kullanılan etiket grupları, isteğe bağlı olarak bir markaya ait.
  `
  CREATE TABLE hashtag_sets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    brand_id TEXT,
    user_id TEXT,
    use_count INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX hashtag_sets_brand ON hashtag_sets(brand_id);
  `,
  // v17 — bekleyen müşteri onayı için hatırlatmanın gönderildiği an (bir kez hatırlatılır).
  `
  ALTER TABLE reviews ADD COLUMN reminded_at TEXT;
  `,
  // v18 — üyenin kapattığı bildirim türleri (JSON dizi); güvenlik ve giriş uyarıları kapatılamaz.
  `
  ALTER TABLE users ADD COLUMN muted_notifications TEXT NOT NULL DEFAULT '[]';
  `,
  // v19 — ekip içi onay (JSON) ve yeni "İçerik onaylayabilir" yetkisi. Önceki bütün yetkilere
  // sahip üyeler (Yönetici rolü) yeni yetkiyi de alır; rolleri değişmiş görünmesin.
  `
  ALTER TABLE posts ADD COLUMN approval TEXT;
  UPDATE users SET permissions = json_insert(permissions, '$[#]', 'content.approve')
   WHERE role <> 'owner' AND json_valid(permissions) AND json_array_length(permissions) >= 15
     AND NOT EXISTS (SELECT 1 FROM json_each(users.permissions) WHERE value = 'content.approve');
  `,
  // v20 — müşteri portalı: marka başına kalıcı, isteğe bağlı şifreli bağlantı; portal oturumları
  // ve müşteriyle ekibin gönderi altındaki yazışması (ekibin iç yorumlarından ayrı).
  `
  CREATE TABLE portals (
    id TEXT PRIMARY KEY,
    brand_id TEXT NOT NULL UNIQUE REFERENCES entities(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE TABLE portal_sessions (
    key_hash TEXT PRIMARY KEY,
    portal_id TEXT NOT NULL REFERENCES portals(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE client_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL DEFAULT '',
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX client_comments_post ON client_comments(post_id, created_at);
  `,
  // v21 — montajlar için takımın müzik kitaplığı (dosyalar medya klasöründe, music/ altında).
  `
  CREATE TABLE music (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    file TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    duration REAL NOT NULL DEFAULT 0,
    user_id TEXT,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );
  `,
  // v22 — rakip takibi: markanın izlediği Instagram hesapları, gönderileri ve günlük takipçi sayısı.
  `
  CREATE TABLE competitors (
    id TEXT PRIMARY KEY,
    brand_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    followers INTEGER,
    avatar BLOB,
    error TEXT,
    checked_at TEXT,
    tried_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (brand_id, username)
  );
  CREATE TABLE competitor_posts (
    competitor_id TEXT NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
    media_id TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    posted_at TEXT NOT NULL,
    likes INTEGER,
    comments INTEGER,
    thumb BLOB,
    PRIMARY KEY (competitor_id, media_id)
  );
  CREATE INDEX competitor_posts_date ON competitor_posts(posted_at);
  CREATE TABLE competitor_stats (
    competitor_id TEXT NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    followers INTEGER NOT NULL,
    PRIMARY KEY (competitor_id, day)
  );
  `,
];

function handle(): DatabaseSync {
  if (!db) throw new Error('Veritabanı açık değil');
  return db;
}

function clean(value: unknown): Param {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'string') return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

function statement(sql: string): StatementSync {
  let stmt = statements.get(sql);
  if (!stmt) {
    stmt = handle().prepare(sql);
    statements.set(sql, stmt);
  }
  return stmt;
}

export function run(sql: string, ...params: unknown[]): { changes: number } {
  const result = statement(sql).run(...params.map(clean));
  return { changes: Number(result.changes) };
}

export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return statement(sql).get(...params.map(clean)) as T | undefined;
}

export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return statement(sql).all(...params.map(clean)) as T[];
}

export function exec(sql: string): void {
  handle().exec(sql);
}

let depth = 0;

/** Eşzamanlı işlem. İç içe çağrılar en dıştaki işleme katılır. */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  handle().exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const result = fn();
    handle().exec('COMMIT');
    return result;
  } catch (error) {
    handle().exec('ROLLBACK');
    throw error;
  } finally {
    depth--;
  }
}

export function now(): string {
  return new Date().toISOString();
}

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** Zamana göre sıralanabilen kısa kimlik: ön ek + zaman damgası + rastgele kuyruk. */
export function newId(prefix: string): string {
  let time = Date.now();
  let stamp = '';
  for (let i = 0; i < 9; i++) {
    stamp = ALPHABET[time % 32] + stamp;
    time = Math.floor(time / 32);
  }
  const bytes = crypto.randomBytes(8);
  let tail = '';
  for (const byte of bytes) tail += ALPHABET[byte % 32];
  return `${prefix}_${stamp}${tail}`;
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function userVersion(): number {
  const row = handle().prepare('PRAGMA user_version').get() as { user_version: number };
  return Number(row.user_version);
}

export function schemaVersion(): number {
  return userVersion();
}

export function isOpen(): boolean {
  return db !== null;
}

export function closeDb(): void {
  if (!db) return;
  statements = new Map();
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // Kapanışta denetim noktası alınamazsa WAL dosyası bir sonraki açılışta işlenir.
  }
  db.close();
  db = null;
}

/** Tutarlı bir anlık kopya üretir; veritabanı kullanımdayken de güvenlidir. */
export function snapshotTo(file: string): void {
  if (fs.existsSync(file)) fs.rmSync(file);
  handle().exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
}

export function integrityCheck(): boolean {
  try {
    const row = handle().prepare('PRAGMA quick_check').get() as Record<string, unknown> | undefined;
    return !!row && Object.values(row)[0] === 'ok';
  } catch {
    return false;
  }
}

export interface OpenResult {
  created: boolean;
  migratedFrom: number | null;
}

export function openDb(): OpenResult {
  ensureDirs();
  const existed = fs.existsSync(paths.db);
  db = new DatabaseSync(paths.db);
  statements = new Map();
  // WAL + FULL: işlem tamamlandı dendiği anda veri diske yazılmıştır; elektrik
  // kesilse bile onaylanmış kayıt kaybolmaz.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  const current = userVersion();
  let migratedFrom: number | null = null;
  if (current < MIGRATIONS.length) {
    if (existed && current > 0) {
      // Şema değişmeden önce mevcut hâlin kopyasını al.
      migratedFrom = current;
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      snapshotTo(path.join(paths.backups, `bellek-${stamp}-surum${current}.db`));
    }
    for (let version = current; version < MIGRATIONS.length; version++) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(MIGRATIONS[version]);
        db.exec(`PRAGMA user_version = ${version + 1}`);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  }
  return { created: !existed, migratedFrom };
}
