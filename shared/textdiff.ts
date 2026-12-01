// İki metin arasındaki farkı kelime düzeyinde çıkarır (en uzun ortak alt dizi).
// Sürüm geçmişinde “ne değişti” göstermek için; boşluklar da korunur ki metin
// aynen yeniden kurulabilsin.

export interface DiffPart {
  type: 'same' | 'add' | 'del';
  text: string;
}

/** Bundan büyük karşılaştırmalarda ayrıntılı fark yerine bütün metin değişmiş sayılır. */
const MAX_CELLS = 1_500_000;

function tokens(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function push(parts: DiffPart[], type: DiffPart['type'], text: string): void {
  if (!text) return;
  const last = parts[parts.length - 1];
  if (last?.type === type) last.text += text;
  else parts.push({ type, text });
}

/** `before` metninden `after` metnine giden değişiklikler. */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  // Ortak baş ve son ayrı tutulur; çoğu düzenleme ortada küçük bir değişikliktir.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const parts: DiffPart[] = [];
  push(parts, 'same', a.slice(0, start).join(''));

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if ((midA.length + 1) * (midB.length + 1) > MAX_CELLS) {
    push(parts, 'del', midA.join(''));
    push(parts, 'add', midB.join(''));
  } else {
    const rows = midA.length + 1;
    const cols = midB.length + 1;
    const table = new Uint32Array(rows * cols);
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        table[i * cols + j] = midA[i] === midB[j]
          ? table[(i + 1) * cols + j + 1] + 1
          : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        push(parts, 'same', midA[i]);
        i++;
        j++;
      } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
        push(parts, 'del', midA[i++]);
      } else {
        push(parts, 'add', midB[j++]);
      }
    }
    while (i < midA.length) push(parts, 'del', midA[i++]);
    while (j < midB.length) push(parts, 'add', midB[j++]);
  }

  push(parts, 'same', a.slice(endA).join(''));
  return tidy(parts);
}

/**
 * Değişikliklerin arasında kalan tek kelimelik ortak parçalar (“bir”, “ve”) farkı
 * okunmaz kılar; bunlar iki tarafa da katılır ve değişiklik tek blok olarak görünür.
 */
function tidy(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    push(out, 'del', removed);
    push(out, 'add', added);
    removed = '';
    added = '';
  };
  parts.forEach((part, index) => {
    if (part.type === 'del') removed += part.text;
    else if (part.type === 'add') added += part.text;
    else {
      const between = (removed || added) && index < parts.length - 1;
      const words = part.text.split(/\s+/).filter(Boolean);
      const weak = words.length < 2 && part.text.replace(/\s/g, '').length < 6;
      if (between && weak) {
        removed += part.text;
        added += part.text;
      } else {
        flush();
        push(out, 'same', part.text);
      }
    }
  });
  flush();
  return out;
}

/** Farkı özetler: eklenen ve silinen kelime sayısı (boşluklar sayılmaz). */
export function diffStats(parts: DiffPart[]): { added: number; removed: number } {
  const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
  return parts.reduce(
    (sum, part) => ({
      added: sum.added + (part.type === 'add' ? words(part.text) : 0),
      removed: sum.removed + (part.type === 'del' ? words(part.text) : 0),
    }),
    { added: 0, removed: 0 },
  );
}
