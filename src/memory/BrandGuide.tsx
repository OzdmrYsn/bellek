import { ArrowLeft, Printer } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { PLATFORMS } from '../../shared/platforms.ts';
import type { BrandColor, BrandColorRole, EntityDetail } from '../../shared/types.ts';
import { useEntity } from '../lib/queries.ts';
import { PageLoader } from '../ui/kit.tsx';

const ROLE_LABEL: Record<BrandColorRole, string> = {
  primary: 'Ana', secondary: 'İkincil', accent: 'Vurgu', neutral: 'Nötr', background: 'Zemin', text: 'Metin',
};

const EMOJI_LABEL = { none: 'Emoji kullanılmaz.', light: 'Emoji az ve yerinde kullanılır.', rich: 'Emoji rahatça kullanılır.' } as const;

function hexToRgb(hex: string): string {
  const value = hex.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return '';
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)).join(', ');
}

/** Rengin üzerinde okunacak yazının rengi (göreli parlaklığa göre). */
function inkOn(hex: string): string {
  const value = hex.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return '#111';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111111' : '#ffffff';
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="guide-block mt-10 break-inside-avoid">
      <h2 className="mb-3 border-b border-black/10 pb-2 text-[0.78rem] font-semibold tracking-[0.12em] text-black/50 uppercase">{title}</h2>
      {children}
    </section>
  );
}

function Swatch({ color }: { color: BrandColor }) {
  return (
    <div className="break-inside-avoid overflow-hidden rounded-xl border border-black/10">
      <div className="flex h-24 items-end p-3" style={{ background: color.hex, color: inkOn(color.hex) }}>
        <span className="text-[0.8rem] font-semibold">{ROLE_LABEL[color.role]}</span>
      </div>
      <div className="px-3 py-2.5 text-[0.82rem]">
        <p className="font-semibold">{color.name || ROLE_LABEL[color.role]}</p>
        <p className="font-mono text-black/60">{color.hex.toUpperCase()}</p>
        {hexToRgb(color.hex) && <p className="font-mono text-black/45">RGB {hexToRgb(color.hex)}</p>}
      </div>
    </div>
  );
}

function Text({ label, value }: { label: string; value?: string }) {
  if (!value?.trim()) return null;
  return (
    <div className="break-inside-avoid">
      <p className="text-[0.8rem] font-semibold text-black/50">{label}</p>
      <p className="mt-0.5 text-[0.98rem] leading-relaxed whitespace-pre-wrap">{value}</p>
    </div>
  );
}

function Guide({ entity }: { entity: EntityDetail }) {
  const d = entity.data;
  const logos = entity.assets.filter((asset) => asset.role === 'logo');
  const examples = entity.assets.filter((asset) => asset.role !== 'logo').slice(0, 6);
  const notes = entity.memories.filter((memory) => memory.enabled).slice(0, 12);
  const socials = Object.entries(d.socials ?? {}).filter(([, value]) => value);
  const headingFont = d.fonts?.heading;
  const bodyFont = d.fonts?.body;

  return (
    <article className="mx-auto max-w-[52rem] px-10 py-12 max-sm:px-5" style={{ fontFamily: bodyFont ? `"${bodyFont}", var(--font-sans)` : undefined }}>
      <header className="flex flex-wrap items-center gap-6 border-b border-black/10 pb-8">
        {logos[0] ? (
          <img src={logos[0].url} alt={`${entity.name} logosu`} className="h-20 max-w-[14rem] object-contain" />
        ) : entity.avatarUrl ? (
          <img src={entity.avatarUrl} alt="" className="h-20 w-20 rounded-2xl object-cover" />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-[0.78rem] font-semibold tracking-[0.12em] text-black/45 uppercase">Marka kılavuzu</p>
          <h1 className="mt-1 text-[2.4rem] leading-tight font-semibold tracking-[-0.02em]" style={{ fontFamily: headingFont ? `"${headingFont}", var(--font-sans)` : undefined }}>
            {entity.name}
          </h1>
          {d.tagline && <p className="mt-1 text-[1.1rem] text-black/65">{d.tagline}</p>}
        </div>
      </header>

      {(entity.description || d.industry || d.audience || d.values) && (
        <Block title="Kim">
          <div className="grid gap-5 sm:grid-cols-2">
            <Text label="Hakkında" value={entity.description} />
            <Text label="Sektör" value={d.industry} />
            <Text label="Hedef kitle" value={d.audience} />
            <Text label="Değerler" value={d.values} />
          </div>
        </Block>
      )}

      {d.colors && d.colors.length > 0 && (
        <Block title="Renkler">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
            {d.colors.map((color, index) => <Swatch key={`${color.hex}${index}`} color={color} />)}
          </div>
        </Block>
      )}

      {(headingFont || bodyFont) && (
        <Block title="Yazı tipleri">
          <div className="grid gap-6 sm:grid-cols-2">
            {headingFont && (
              <div className="break-inside-avoid">
                <p className="text-[0.8rem] font-semibold text-black/50">Başlık · {headingFont}</p>
                <p className="mt-1 text-[2rem] leading-tight font-semibold" style={{ fontFamily: `"${headingFont}", var(--font-sans)` }}>Aa Bb Çç Ğğ İı Şş</p>
              </div>
            )}
            {bodyFont && (
              <div className="break-inside-avoid">
                <p className="text-[0.8rem] font-semibold text-black/50">Metin · {bodyFont}</p>
                <p className="mt-1 text-[1rem] leading-relaxed" style={{ fontFamily: `"${bodyFont}", var(--font-sans)` }}>
                  Hızlı kahverengi tilki tembel köpeğin üzerinden atlar. 0123456789
                </p>
              </div>
            )}
          </div>
          <p className="mt-3 text-[0.8rem] text-black/45">Yazı tipi bu bilgisayarda kurulu değilse benzer bir yazı tipiyle gösterilir.</p>
        </Block>
      )}

      {(d.tone || d.emoji) && (
        <Block title="Ses ve üslup">
          <Text label="Ton" value={d.tone} />
          {d.emoji && <p className="mt-3 text-[0.95rem]">{EMOJI_LABEL[d.emoji]}</p>}
        </Block>
      )}

      {(d.dos || d.donts) && (
        <Block title="Kurallar">
          <div className="grid gap-4 sm:grid-cols-2">
            {d.dos && (
              <div className="break-inside-avoid rounded-xl bg-[#e9f6ee] p-4">
                <p className="text-[0.8rem] font-semibold text-[#1d7a45]">✓ Her zaman</p>
                <p className="mt-1 text-[0.95rem] leading-relaxed whitespace-pre-wrap">{d.dos}</p>
              </div>
            )}
            {d.donts && (
              <div className="break-inside-avoid rounded-xl bg-[#fbecec] p-4">
                <p className="text-[0.8rem] font-semibold text-[#b3261e]">✕ Asla</p>
                <p className="mt-1 text-[0.95rem] leading-relaxed whitespace-pre-wrap">{d.donts}</p>
              </div>
            )}
          </div>
          {notes.length > 0 && (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-[0.93rem] leading-relaxed">
              {notes.map((note) => <li key={note.id}>{note.content}</li>)}
            </ul>
          )}
        </Block>
      )}

      {(d.hashtags?.length || socials.length || d.website) && (
        <Block title="Sosyal medya">
          {d.hashtags && d.hashtags.length > 0 && <p className="text-[0.98rem]"><span className="font-semibold">İmza etiketleri: </span>{d.hashtags.join(' ')}</p>}
          {d.website && <p className="mt-2 text-[0.98rem]"><span className="font-semibold">Web: </span>{d.website}</p>}
          {socials.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-[0.95rem]">
              {socials.map(([platform, value]) => (
                <li key={platform}><span className="font-semibold">{PLATFORMS.find((p) => p.id === platform)?.label ?? platform}: </span>{value}</li>
              ))}
            </ul>
          )}
        </Block>
      )}

      {(logos.length > 1 || examples.length > 0) && (
        <Block title="Görseller">
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-2">
            {[...logos.slice(1), ...examples].map((asset) => (
              <img key={asset.id} src={asset.thumbUrl || asset.url} alt="" className="aspect-square w-full break-inside-avoid rounded-xl border border-black/10 object-cover" />
            ))}
          </div>
        </Block>
      )}

      {entity.profile && (
        <Block title="Görsel dil">
          <p className="text-[0.95rem] leading-relaxed">{entity.profile}</p>
        </Block>
      )}

      <footer className="mt-12 border-t border-black/10 pt-4 text-[0.78rem] text-black/40">
        Bellek’te tutulan marka kitinden {new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })} tarihinde hazırlandı.
      </footer>
    </article>
  );
}

/** Marka kitinin yazdırılabilir, paylaşılabilir tek sayfası. */
export default function BrandGuidePage() {
  const { id } = useParams();
  const query = useEntity(id);
  const entity = query.data;

  useEffect(() => {
    if (entity) document.title = `${entity.name} · Marka kılavuzu`;
    return () => {
      document.title = 'Bellek';
    };
  }, [entity]);

  if (query.isLoading) return <PageLoader />;
  if (!entity || entity.deletedAt) {
    return <p className="p-10 text-center text-ink-2">Marka bulunamadı. <Link to="/hafiza" className="underline">Hafızaya dön</Link></p>;
  }

  return (
    <div className="brand-guide min-h-dvh overflow-y-auto bg-white text-[#111]">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-black/10 bg-white/90 px-4 py-2.5 backdrop-blur print:hidden">
        <Link to={`/hafiza/${entity.id}`} className="btn btn-ghost btn-sm !text-[#111]">
          <ArrowLeft /> {entity.name}
        </Link>
        <span className="flex-1" />
        <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <Printer /> Yazdır ya da PDF kaydet
        </button>
      </div>
      <Guide entity={entity} />
    </div>
  );
}
