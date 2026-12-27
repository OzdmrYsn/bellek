/*
  Türkiye'de içerik takvimini ilgilendiren günler. Dinî günler Ümmülkura takvimiyle hesaplanır;
  Diyanet'in ilan ettiği tarihten bir gün oynayabilir, bu yüzden "yaklaşık" işaretlidir.
*/

export interface SpecialDay {
  /** YYYY-AA-GG */
  date: string;
  name: string;
  /** resmî tatil, anma (kutlama ya da kampanya dili uygun değil), ticari, genel */
  kind: 'holiday' | 'memorial' | 'commercial' | 'day';
  approximate?: boolean;
}

const FIXED: [number, number, string, SpecialDay['kind']][] = [
  [1, 1, 'Yılbaşı', 'holiday'],
  [2, 14, 'Sevgililer Günü', 'commercial'],
  [3, 8, 'Dünya Kadınlar Günü', 'day'],
  [3, 18, 'Çanakkale Zaferi ve Şehitleri Anma Günü', 'memorial'],
  [4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı', 'holiday'],
  [5, 1, 'Emek ve Dayanışma Günü', 'holiday'],
  [5, 19, 'Atatürk’ü Anma, Gençlik ve Spor Bayramı', 'holiday'],
  [6, 5, 'Dünya Çevre Günü', 'day'],
  [7, 15, 'Demokrasi ve Millî Birlik Günü', 'memorial'],
  [8, 30, 'Zafer Bayramı', 'holiday'],
  [10, 1, 'Dünya Kahve Günü', 'day'],
  [10, 4, 'Hayvanları Koruma Günü', 'day'],
  [10, 29, 'Cumhuriyet Bayramı', 'holiday'],
  [11, 10, 'Atatürk’ü Anma Günü', 'memorial'],
  [11, 11, '11.11 indirim günü', 'commercial'],
  [11, 24, 'Öğretmenler Günü', 'day'],
  [12, 31, 'Yılbaşı gecesi', 'commercial'],
];

const key = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** Ayın n. haftagünü (0 = pazar). */
function nth(year: number, month: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
const RELIGIOUS: Record<string, [string, SpecialDay['kind']]> = {
  '9/1': ['Ramazan başlangıcı', 'day'],
  '10/1': ['Ramazan Bayramı', 'holiday'],
  '12/10': ['Kurban Bayramı', 'holiday'],
};

const cache = new Map<number, SpecialDay[]>();

export function specialDays(year: number): SpecialDay[] {
  const known = cache.get(year);
  if (known) return known;
  const days: SpecialDay[] = FIXED.map(([month, day, name, kind]) => ({ date: key(year, month, day), name, kind }));
  days.push(
    { date: key(year, 5, nth(year, 5, 0, 2)), name: 'Anneler Günü', kind: 'commercial' },
    { date: key(year, 6, nth(year, 6, 0, 3)), name: 'Babalar Günü', kind: 'commercial' },
    // ABD Şükran Günü'nün (kasımın 4. perşembesi) ertesi günü.
    { date: key(year, 11, nth(year, 11, 4, 4) + 1), name: 'Black Friday', kind: 'commercial' },
  );
  for (let at = Date.UTC(year, 0, 1); new Date(at).getUTCFullYear() === year; at += 86400000) {
    const parts = hijri.formatToParts(at);
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    const found = RELIGIOUS[`${part('month')}/${part('day')}`];
    if (found) days.push({ date: new Date(at).toISOString().slice(0, 10), name: found[0], kind: found[1], approximate: true });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  cache.set(year, days);
  return days;
}

/** İki tarih (dahil) arasındaki özel günler. */
export function specialDaysBetween(from: string, to: string): SpecialDay[] {
  const out: SpecialDay[] = [];
  const last = Math.min(Number(to.slice(0, 4)), Number(from.slice(0, 4)) + 3);
  for (let year = Number(from.slice(0, 4)); year <= last; year++) out.push(...specialDays(year).filter((day) => day.date >= from && day.date <= to));
  return out;
}
