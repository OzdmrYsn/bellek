import { ZipArchive } from 'archiver';
import fs from 'node:fs';
import type { Writable } from 'node:stream';
import { getPlatform } from '../shared/platforms.ts';
import type { Asset, ConversationDetail, Job, Message, Post } from '../shared/types.ts';
import { assetFilePath, getAssetRow, getAssets } from './storage.ts';

// Bir sohbetin okunabilir dökümü: tek bir Markdown dosyası (görseller Bellek'e bağlantı)
// ya da görsellerin yanında durduğu bir ZIP (her yerde açılır).

function stamp(iso: string): string {
  return new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function extOf(asset: Asset): string {
  const fromName = asset.filename.match(/\.([a-z0-9]{2,5})$/i)?.[1];
  return (fromName ?? (asset.kind === 'video' ? 'mp4' : 'jpg')).toLowerCase();
}

/** Markdown'da görselin adresi: ZIP'te yanındaki dosya, tek dosyada Bellek'teki bağlantı. */
type Locate = (asset: Asset) => string;

function mediaLine(asset: Asset, locate: Locate): string {
  const label = (asset.title || asset.prompt || asset.filename).replace(/[[\]\n]/g, ' ').slice(0, 80);
  return asset.kind === 'video' ? `[▶ ${label}](${locate(asset)})` : `![${label}](${locate(asset)})`;
}

function jobBlock(job: Job, locate: Locate): string[] {
  const kind = job.type === 'video' ? 'Video' : 'Görsel';
  const lines = [`**${kind} · ${job.modelLabel}**`];
  if (job.status === 'succeeded') {
    const assets = job.assets.filter((asset) => !asset.deletedAt);
    lines.push(assets.length ? assets.map((asset) => mediaLine(asset, locate)).join('\n') : '_Çıktılar çöp kutusuna taşınmış._');
  } else if (job.status === 'failed') lines.push(`_Üretilemedi: ${job.error ?? 'bilinmeyen hata'}_`);
  else if (job.status === 'canceled') lines.push('_Durduruldu._');
  else lines.push('_Dışa aktarılırken hâlâ sürüyordu._');
  if (job.input.prompt) lines.push('', `> İstem: ${job.input.prompt.replace(/\s+/g, ' ')}`);
  return lines;
}

function postBlock(post: Post, locate: Locate): string[] {
  const platform = getPlatform(post.platform);
  const lines = [`**Gönderi · ${platform.label}${post.title ? ` · ${post.title}` : ''}**`, ''];
  for (const line of post.caption.split('\n')) lines.push(`> ${line}`);
  if (post.hashtags.length) lines.push('>', `> ${post.hashtags.join(' ')}`);
  for (const asset of post.assets.filter((item) => !item.deletedAt)) lines.push('', mediaLine(asset, locate));
  return lines;
}

function messageBlock(message: Message, detail: ConversationDetail, authorName: string, locate: Locate): string[] {
  const jobs = new Map(detail.jobs.map((job) => [job.id, job]));
  const posts = new Map(detail.posts.map((post) => [post.id, post]));
  const assets = new Map(detail.assets.map((asset) => [asset.id, asset]));
  const lines = [`### ${message.role === 'user' ? authorName : 'Bellek'} · ${stamp(message.createdAt)}`, ''];
  if (message.role === 'user') {
    if (message.content) lines.push(message.content, '');
    for (const id of message.attachments) {
      const asset = assets.get(id);
      if (asset && !asset.deletedAt) lines.push(mediaLine(asset, locate), '');
    }
    return lines;
  }
  for (const part of message.parts) {
    if (part.type === 'text') lines.push(part.text, '');
    else if (part.type === 'job') {
      const job = jobs.get(part.jobId);
      if (job) lines.push(...jobBlock(job, locate), '');
    } else if (part.type === 'post') {
      const post = posts.get(part.postId);
      if (post && !post.deletedAt) lines.push(...postBlock(post, locate), '');
    } else if (part.type === 'memory') lines.push(`> Hafızaya eklendi: ${part.content}`, '');
    else if (part.type === 'notice') lines.push(`> Not: ${part.text}`, '');
  }
  if (message.status === 'error' && message.error && !message.parts.some((part) => part.type === 'notice')) lines.push(`> Hata: ${message.error}`, '');
  return lines;
}

export function conversationMarkdown(detail: ConversationDetail, authorName: string, locate: Locate): string {
  const first = detail.messages[0]?.createdAt ?? detail.createdAt;
  const last = detail.messages[detail.messages.length - 1]?.createdAt ?? detail.updatedAt;
  const lines = [
    `# ${detail.title || 'Adsız sohbet'}`,
    '',
    `_Bellek sohbeti · ${authorName} · ${stamp(first)}${last !== first ? ` – ${stamp(last)}` : ''} · ${detail.messages.length} mesaj_`,
    '',
    '---',
    '',
  ];
  for (const message of detail.messages) lines.push(...messageBlock(message, detail, authorName, locate));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

/** Sohbette geçen bütün dosyalar: ekler, üretimler, gönderi görselleri. */
function conversationAssets(detail: ConversationDetail): Asset[] {
  const ids = new Set<string>();
  for (const message of detail.messages) for (const id of message.attachments) ids.add(id);
  for (const job of detail.jobs) for (const id of job.assetIds) ids.add(id);
  for (const post of detail.posts) for (const id of post.assetIds) ids.add(id);
  return getAssets([...ids]).filter((asset) => !asset.deletedAt);
}

export function slugify(text: string): string {
  return (
    text
      .toLocaleLowerCase('tr-TR')
      .replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c as 'ç'] ?? c)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'sohbet'
  );
}

/** Markdown ve sohbette geçen bütün görsel/videolar tek ZIP içinde akıtılır. */
export async function writeConversationZip(detail: ConversationDetail, authorName: string, output: Writable): Promise<void> {
  const assets = conversationAssets(detail);
  const names = new Map(assets.map((asset, index) => [asset.id, `medya/${String(index + 1).padStart(3, '0')}-${asset.id}.${extOf(asset)}`]));
  const markdown = conversationMarkdown(detail, authorName, (asset) => names.get(asset.id) ?? asset.url);
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const done = new Promise<void>((resolve, reject) => {
    archive.on('error', reject);
    output.on('finish', resolve);
    output.on('close', resolve);
    output.on('error', reject);
  });
  archive.pipe(output);
  // İndirme yarıda kesilirse arşiv durdurulur; yoksa istek sonsuza dek bekler ve dosyalar açık kalır.
  output.on('close', () => {
    if (!(output as Writable & { writableFinished?: boolean }).writableFinished) archive.abort();
  });
  archive.append(markdown, { name: `${slugify(detail.title || 'sohbet')}.md` });
  for (const asset of assets) {
    const row = getAssetRow(asset.id);
    const file = row ? assetFilePath(row) : '';
    if (file && fs.existsSync(file)) archive.file(file, { name: names.get(asset.id)! });
  }
  void archive.finalize().catch(() => undefined);
  await done;
}
