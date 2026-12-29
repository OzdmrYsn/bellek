import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog } from '../ui/Dialog.tsx';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = MAC ? '⌘' : 'Ctrl';

/** "G" ardından basılan harfin götürdüğü sayfa. */
const GO_TO: Record<string, { path: string; label: string }> = {
  b: { path: '/bugun', label: 'Bugün' },
  s: { path: '/', label: 'Stüdyo' },
  h: { path: '/hafiza', label: 'Hafıza' },
  k: { path: '/kutuphane', label: 'Kütüphane' },
  i: { path: '/icerik', label: 'İçerik' },
  t: { path: '/takvim', label: 'Takvim' },
  r: { path: '/sonuclar', label: 'Sonuçlar' },
  d: { path: '/tasarim', label: 'Tasarım' },
  a: { path: '/ayarlar', label: 'Ayarlar' },
  y: { path: '/yenilikler', label: 'Yenilikler' },
};

const SECTIONS: { title: string; items: [string[], string][] }[] = [
  {
    title: 'Genel',
    items: [
      [[MOD, 'K'], 'Ara ve komut çalıştır'],
      [['?'], 'Bu pencere'],
      [['N'], 'Yeni sohbet'],
      ...Object.entries(GO_TO).map(([key, item]) => [['G', key.toLocaleUpperCase('tr-TR')], `${item.label} sayfasına git`] as [string[], string]),
    ],
  },
  {
    title: 'Stüdyo',
    items: [
      [['Enter'], 'Gönder'],
      [['⇧', 'Enter'], 'Yeni satır'],
      [['@'], 'Kişi ya da marka an'],
    ],
  },
  {
    title: 'Kütüphane ve görsel',
    items: [
      [['←', '→'], 'Önceki / sonraki görsel'],
      [['Esc'], 'Kapat'],
      [['⇧', 'tık'], 'Aralık seç'],
      [[MOD, 'tık'], 'Tek tek seç'],
    ],
  },
  {
    title: 'Tasarım editörü',
    items: [
      [[MOD, 'Z'], 'Geri al'],
      [['⇧', MOD, 'Z'], 'Yinele'],
      [[MOD, 'D'], 'Katmanı çoğalt'],
      [['Sil'], 'Katmanı sil'],
      [['↑', '↓', '←', '→'], '1 piksel kaydır (⇧ ile 10)'],
      [['Esc'], 'Seçimi bırak'],
    ],
  },
  {
    title: 'Gönderi',
    items: [[[MOD, 'Enter'], 'Ekip yorumunu gönder']],
  },
];

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex flex-none items-center gap-1">
      {keys.map((key, index) => (
        <kbd key={`${key}${index}`} className="kbd">{key}</kbd>
      ))}
    </span>
  );
}

function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT' || element.isContentEditable;
}

export function openShortcuts(): void {
  window.dispatchEvent(new Event('bellek:kisayollar'));
}

/** Uygulama genelindeki tek tuşluk kısayollar ve yardım penceresi. Yazı yazılırken ya da bir pencere açıkken devre dışıdır. */
export function ShortcutsHost() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const pendingG = useRef(0);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('bellek:kisayollar', show);
    return () => window.removeEventListener('bellek:kisayollar', show);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (document.querySelector('dialog[open]')) return;
      const key = event.key.toLocaleLowerCase('tr-TR');
      // Klavye düzenine göre "?" doğrudan gelir ya da Shift + / olarak görünür.
      if (event.key === '?' || (event.shiftKey && (event.key === '/' || event.code === 'Slash'))) {
        event.preventDefault();
        setOpen(true);
        return;
      }
      if (Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const target = GO_TO[key === 'ı' ? 'i' : key];
        if (target) {
          event.preventDefault();
          navigate(target.path);
        }
        return;
      }
      if (key === 'g') {
        pendingG.current = Date.now();
        return;
      }
      if (key === 'n') {
        event.preventDefault();
        navigate('/');
        // Yazma alanı yüklendikten sonra odaklanır.
        window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="İstek"]')?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  return (
    <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Klavye kısayolları">
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h3 className="mb-2 text-[0.8rem] font-semibold tracking-wide text-ink-3 uppercase">{section.title}</h3>
            <ul className="flex flex-col gap-1.5">
              {section.items.map(([keys, label]) => (
                <li key={label} className="flex items-center justify-between gap-3 text-[0.9rem]">
                  <span className="text-ink-2">{label}</span>
                  <Keys keys={keys} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
