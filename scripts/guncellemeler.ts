// GUNCELLEMELER.md dosyasını uygulamadaki Yenilikler ekranının kaynağından üretir.
// Kullanım: npm run guncellemeler   (yalnızca denetim: npm run guncellemeler -- --denetle)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHANGELOG, CHANGE_KIND_LABEL, type ChangeKind } from '../shared/changelog.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TARGET = path.join(ROOT, 'GUNCELLEMELER.md');

const ORDER: ChangeKind[] = ['new', 'improved', 'fixed'];

export function renderChangelog(): string {
  const lines = [
    '# Güncellemeler',
    '',
    'Bu dosya `shared/changelog.ts` dosyasından üretilir; uygulamada aynı içerik **Yenilikler** ekranında görünür. Elle düzenlemeyin, `npm run guncellemeler` çalıştırın.',
    '',
  ];
  for (const entry of CHANGELOG) {
    lines.push(`## ${entry.date} · ${entry.title}`, '');
    if (entry.summary) lines.push(entry.summary, '');
    for (const kind of ORDER) {
      const items = entry.items.filter((item) => item.kind === kind);
      if (!items.length) continue;
      lines.push(`### ${CHANGE_KIND_LABEL[kind]}`, '');
      for (const item of items) lines.push(`- **${item.title}** — ${item.body}`);
      lines.push('');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = renderChangelog();
  if (process.argv.includes('--denetle')) {
    const current = fs.existsSync(TARGET) ? fs.readFileSync(TARGET, 'utf8') : '';
    if (current !== text) {
      console.error('GUNCELLEMELER.md güncel değil. "npm run guncellemeler" çalıştırın.');
      process.exit(1);
    }
  } else {
    fs.writeFileSync(TARGET, text);
    console.log(`GUNCELLEMELER.md yazıldı (${CHANGELOG.length} sürüm).`);
  }
}
