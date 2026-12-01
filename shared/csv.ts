// Küçük, bağımsız CSV okuyucu ve yazıcı (RFC 4180). Excel ve Google E-Tablolar'ın
// ürettiği dosyaları okur: tırnaklı alanlar, alan içinde satır sonu, BOM, virgül
// ya da noktalı virgül ayırıcı (Türkçe Excel noktalı virgül kullanır).

export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const char of firstLine) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char in counts) counts[char as keyof typeof counts]++;
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return (count > 0 ? best : ',') as ',' | ';' | '\t';
}

export function parseCsv(input: string, delimiter = detectDelimiter(input)): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Tamamen boş satırlar atılır.
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/**
 * Hücre =, +, -, @ ile başlayan bir metinse Excel onu formül sanıp çalıştırabilir
 * (ör. bir gönderi başlığı “=HYPERLINK(…)”). Başına ' konur; içe aktarırken `unguard`
 * geri alır. Zaten ' ile başlayan metin de işaretlenir ki gidiş-dönüşte kaybolmasın.
 * Sayılar olduğu gibi kalır.
 */
function guard(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return typeof value === 'string' && /^[=+\-@\t\r']/.test(text) ? `'${text}` : text;
}

/** `guard`ın eklediği tek kesme işaretini kaldırır. */
export function unguard(text: string): string {
  return /^'[=+\-@\t\r']/.test(text) ? text.slice(1) : text;
}

function quote(value: unknown, delimiter: string): string {
  const text = guard(value);
  // Virgül, noktalı virgül ya da sekme içeren hücre, ayırıcı ne olursa olsun tırnağa alınır:
  // Türkçe Excel dosyayı “;” ile böler; hücrenin ortasındaki “;=…” yeni bir hücre (ve formül) olmasın.
  return /["\r\n,;\t]/.test(text) || text.includes(delimiter) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Excel'in Türkçe karakterleri doğru açması için başa BOM eklenir. */
export function toCsv(rows: unknown[][], delimiter = ','): string {
  return `﻿${rows.map((cells) => cells.map((cell) => quote(cell, delimiter)).join(delimiter)).join('\r\n')}\r\n`;
}
