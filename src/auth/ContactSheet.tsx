import { useMemo, useState, type ReactNode } from 'react';

/*
  Ana sayfanın sahnesi: masada bir kontakt baskı. Fotoğrafçı çekimi bitirince bütün kareleri
  tek kâğıda basar, beğendiğini yağlı kalemle daire içine alır, lupla yakından bakar; Bellek'in
  arayüzündeki turuncu vurgu bu kalemdir. Kareler burada üretilir: hiçbir gerçek dosya giriş
  yapmamış birine gösterilmez. Her şerit bir çekimdir: aynı sahnenin art arda çekilmiş,
  birbirine çok benzeyen kareleri. Sahneler bilerek soyuttur; odak dışı ışık, hâle ve film rengi
  onları çizimden çok fotoğrafa benzetir.
*/

const W = 150;
const H = 100;
const GAP = 10;
const PAD = 14;
const EDGE = 24;
const PER_STRIP = 6;
const STRIPS = 4;
const STRIP_W = PAD * 2 + PER_STRIP * W + (PER_STRIP - 1) * GAP;
const STRIP_H = H + EDGE * 2;
const STRIP_GAP = 16;
const MARGIN = 24;
const SHEET_W = STRIP_W + MARGIN * 2;
const SHEET_H = STRIPS * STRIP_H + (STRIPS - 1) * STRIP_GAP + MARGIN * 2;

type Rng = () => number;

function hash(text: string): number {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.codePointAt(0)!, 16777619);
  return h >>> 0;
}

function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rng: Rng, min: number, max: number) => min + rng() * (max - min);
const ok = (l: number, c: number, h: number, a = 1) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)}${a < 1 ? ` / ${a.toFixed(2)}` : ''})`;

export type SceneKind = 'golden' | 'night' | 'sea' | 'studio' | 'botanic' | 'blinds';

/** Bir çekimin ortak ayarları; şeridin her karesi bunlardan küçük sapmalarla üretilir. */
interface Shoot {
  kind: SceneKind;
  hue: number;
  accent: number;
  seed: number;
}

type Draw = (shoot: Shoot, rng: Rng, id: string) => ReactNode;

/** Altın saat: güneşe karşı duran birinin arkadan ışık alan silueti. */
const golden: Draw = (s, rng, id) => {
  const sunX = between(rng, 30, 120);
  const sunY = between(rng, 26, 44);
  const x = sunX < 75 ? between(rng, 88, 112) : between(rng, 38, 62);
  const scale = between(rng, 0.95, 1.2);
  const flare = (t: number) => [sunX + (75 - sunX) * t * 2, sunY + (55 - sunY) * t * 2] as const;
  const person = (
    <>
      <ellipse cx={x} cy={46} rx={11.5} ry={14.5} />
      <path d={`M${x - 34},${H + 4} C${x - 30},72 ${x - 16},64 ${x},64 C${x + 16},64 ${x + 30},72 ${x + 34},${H + 4}Z`} />
      <rect x={x - 5} y={56} width={10} height={10} rx={3} />
    </>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ok(0.66, 0.11, 35 + s.hue * 0.05)} />
          <stop offset="0.55" stopColor={ok(0.84, 0.12, 68)} />
          <stop offset="1" stopColor={ok(0.5, 0.1, 32)} />
        </linearGradient>
        <radialGradient id={`${id}-sun`}>
          <stop offset="0" stopColor="oklch(1 0.03 90)" />
          <stop offset="0.25" stopColor="oklch(0.95 0.1 80)" stopOpacity="0.9" />
          <stop offset="1" stopColor="oklch(0.85 0.15 60)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-sky)`} />
      <circle cx={sunX} cy={sunY} r={34} fill={`url(#${id}-sun)`} />
      {[0.35, 0.55, 0.8].map((t, i) => (
        <circle key={i} cx={flare(t)[0]} cy={flare(t)[1]} r={3 + i * 2.5} fill="oklch(0.95 0.08 85)" opacity={0.16 - i * 0.03} filter="url(#cs-soft)" />
      ))}
      <g transform={`translate(${x} ${H}) scale(${scale}) translate(${-x} ${-H})`}>
        {/* Güneşin kenarından taşan ışık: siluetin çevresinde ince, sıcak bir hâle. */}
        <g fill="oklch(0.97 0.08 80)" opacity={0.55} filter="url(#cs-rim)">{person}</g>
        <g fill={ok(0.2, 0.035, 35)} filter="url(#cs-defocus)">{person}</g>
      </g>
      <rect width={W} height={H} fill="oklch(0.95 0.06 75)" opacity={0.07} />
    </>
  );
};

/** Gece: odak dışı şehir ışıkları ve geçen arabaların izleri. */
const night: Draw = (s, rng, id) => {
  const palette = [s.accent, s.accent + 120, 75];
  return (
    <>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ok(0.16, 0.05, 280)} />
          <stop offset="1" stopColor={ok(0.1, 0.03, 250)} />
        </linearGradient>
        {palette.map((hue, i) => (
          <radialGradient key={i} id={`${id}-disc-${i}`}>
            <stop offset="0" stopColor={ok(0.8, 0.14, hue)} stopOpacity="0.45" />
            <stop offset="0.82" stopColor={ok(0.85, 0.15, hue)} stopOpacity="0.7" />
            <stop offset="1" stopColor={ok(0.9, 0.12, hue)} stopOpacity="0.95" />
          </radialGradient>
        ))}
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-bg)`} />
      <g filter="url(#cs-soft)">
        {Array.from({ length: 16 }, (_, i) => (
          <circle key={i} cx={between(rng, -5, W + 5)} cy={between(rng, 5, 70)} r={between(rng, 4, 15)} fill={`url(#${id}-disc-${i % 3})`} opacity={between(rng, 0.45, 0.95)} />
        ))}
      </g>
      <g filter="url(#cs-streak)">
        {Array.from({ length: 4 }, (_, i) => (
          <rect key={i} x={between(rng, -40, 30)} y={between(rng, 76, 92)} width={between(rng, 90, 170)} height={between(rng, 0.8, 1.8)} fill={ok(0.85, 0.16, i % 2 ? 25 : 80)} opacity={0.85} />
        ))}
      </g>
    </>
  );
};

/** Deniz: ufukta alçak güneş, suda parıltı, ince bir pus. */
const sea: Draw = (s, rng, id) => {
  const horizon = between(rng, 52, 62);
  const sunX = between(rng, 45, 105);
  return (
    <>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ok(0.72, 0.05, 235)} />
          <stop offset="1" stopColor={ok(0.9, 0.07, 55 + s.hue * 0.03)} />
        </linearGradient>
        <linearGradient id={`${id}-water`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ok(0.6, 0.06, 225)} />
          <stop offset="1" stopColor={ok(0.32, 0.06, 240)} />
        </linearGradient>
      </defs>
      <rect width={W} height={horizon} fill={`url(#${id}-sky)`} />
      <rect y={horizon} width={W} height={H - horizon} fill={`url(#${id}-water)`} />
      <circle cx={sunX} cy={horizon - 4} r={16} fill="oklch(0.97 0.07 80)" opacity={0.55} filter="url(#cs-defocus)" />
      <circle cx={sunX} cy={horizon - 3} r={5} fill="oklch(0.99 0.04 90)" />
      <polygon points={`0,${horizon} 0,${horizon - 4} 22,${horizon - 6} 40,${horizon - 2} 52,${horizon}`} fill={ok(0.4, 0.04, 240)} opacity={0.7} filter="url(#cs-soft)" />
      <g fill="oklch(0.98 0.06 85)" filter="url(#cs-soft)">
        {Array.from({ length: 34 }, (_, i) => {
          const depth = rng();
          return (
            <ellipse
              key={i}
              cx={sunX + between(rng, -1, 1) * (4 + depth * 26)}
              cy={horizon + 2 + depth * (H - horizon - 4)}
              rx={1.5 + depth * 6}
              ry={0.5 + depth * 0.7}
              opacity={between(rng, 0.4, 0.95) * (1 - depth * 0.4)}
            />
          );
        })}
      </g>
      <rect y={horizon - 5} width={W} height={8} fill="white" opacity={0.28} filter="url(#cs-defocus)" />
    </>
  );
};

/** Stüdyo: düz fonda cam küreler, yumuşak tepe ışığı ve gölge. */
const studio: Draw = (s, rng, id) => {
  const x = 75 + between(rng, -14, 14);
  const r = between(rng, 17, 23);
  const cy = 62 - r * 0.4;
  const second = rng() > 0.45;
  const sx = x + (rng() > 0.5 ? 1 : -1) * (r + between(rng, 8, 14));
  const sr = r * between(rng, 0.42, 0.55);
  const sphere = (cx: number, cyy: number, rr: number, key: string) => (
    <g key={key}>
      <ellipse cx={cx + rr * 0.35} cy={cyy + rr * 0.95} rx={rr * 1.15} ry={rr * 0.22} fill="black" opacity={0.32} filter="url(#cs-defocus)" />
      <circle cx={cx} cy={cyy} r={rr} fill={`url(#${id}-ball)`} />
      <ellipse cx={cx - rr * 0.38} cy={cyy - rr * 0.42} rx={rr * 0.28} ry={rr * 0.18} fill="white" opacity={0.75} filter="url(#cs-soft)" transform={`rotate(-30 ${cx - rr * 0.38} ${cyy - rr * 0.42})`} />
      <path d={`M${cx - rr * 0.7},${cyy + rr * 0.55} A${rr},${rr} 0 0 0 ${cx + rr * 0.7},${cyy + rr * 0.55}`} fill="none" stroke="white" strokeOpacity={0.25} strokeWidth={rr * 0.12} filter="url(#cs-soft)" />
    </g>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${id}-fond`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ok(0.8, 0.05, s.hue)} />
          <stop offset="0.7" stopColor={ok(0.7, 0.06, s.hue + 10)} />
          <stop offset="1" stopColor={ok(0.62, 0.06, s.hue + 16)} />
        </linearGradient>
        <radialGradient id={`${id}-spot`} cx="0.5" cy="0.32" r="0.55">
          <stop offset="0" stopColor="white" stopOpacity="0.45" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-ball`} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor={ok(0.92, 0.06, s.accent)} />
          <stop offset="0.45" stopColor={ok(0.62, 0.15, s.accent)} />
          <stop offset="1" stopColor={ok(0.26, 0.09, s.accent)} />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-fond)`} />
      <rect width={W} height={H} fill={`url(#${id}-spot)`} />
      {second && sphere(sx, 62 - sr * 0.4 + (r - sr) * 0.6, sr, 'b')}
      {sphere(x, cy, r, 'a')}
    </>
  );
};

/** Makro: yaprakların arasından bir çiçek; ön ve arka plan odak dışı. */
const botanic: Draw = (s, rng, id) => {
  const fx = between(rng, 50, 100);
  const fy = between(rng, 38, 62);
  const petals = 7;
  const turn = between(rng, 0, 50);
  return (
    <>
      <defs>
        <radialGradient id={`${id}-bg`} cx="0.6" cy="0.4" r="0.9">
          <stop offset="0" stopColor={ok(0.62, 0.11, 125)} />
          <stop offset="1" stopColor={ok(0.22, 0.06, 160)} />
        </radialGradient>
        <radialGradient id={`${id}-petal`} cx="0.5" cy="0.9" r="1">
          <stop offset="0" stopColor={ok(0.55, 0.17, s.accent)} />
          <stop offset="1" stopColor={ok(0.86, 0.09, s.accent + 10)} />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-bg)`} />
      <g filter="url(#cs-defocus)">
        {Array.from({ length: 7 }, (_, i) => (
          <circle key={i} cx={between(rng, 0, W)} cy={between(rng, 0, H)} r={between(rng, 3, 9)} fill="oklch(0.95 0.08 100)" opacity={between(rng, 0.2, 0.55)} />
        ))}
        <ellipse cx={between(rng, 0, 40)} cy={between(rng, 70, 100)} rx={34} ry={12} fill={ok(0.4, 0.12, 140)} transform={`rotate(${between(rng, -40, -10)} 20 85)`} />
      </g>
      <g filter="url(#cs-soft)">
        {Array.from({ length: petals }, (_, i) => (
          <ellipse key={i} cx={fx} cy={fy - 11} rx={6.5} ry={12} fill={`url(#${id}-petal)`} transform={`rotate(${turn + (360 / petals) * i} ${fx} ${fy})`} opacity={0.95} />
        ))}
        <circle cx={fx} cy={fy} r={4.2} fill={ok(0.78, 0.15, 85)} />
      </g>
      <ellipse cx={between(rng, 110, 150)} cy={between(rng, 0, 30)} rx={30} ry={10} fill={ok(0.35, 0.1, 145)} opacity={0.85} filter="url(#cs-defocus)" transform="rotate(25 130 15)" />
    </>
  );
};

/** Jaluzi: sıva duvara pencereden düşen çizgili gün ışığı ve bir bitkinin gölgesi. */
const blinds: Draw = (s, rng, id) => {
  const angle = between(rng, -32, -18);
  const left = between(rng, 10, 45);
  return (
    <>
      <defs>
        <linearGradient id={`${id}-wall`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={ok(0.78, 0.045, 60 + s.hue * 0.04)} />
          <stop offset="1" stopColor={ok(0.6, 0.05, 50)} />
        </linearGradient>
        <clipPath id={`${id}-window`}>
          <polygon points={`${left},8 ${left + 70},0 ${left + 92},${H} ${left + 14},${H}`} />
        </clipPath>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-wall)`} />
      <g clipPath={`url(#${id}-window)`} filter="url(#cs-soft)">
        {Array.from({ length: 14 }, (_, i) => (
          <rect key={i} x={-30} y={i * 8} width={W + 60} height={4.6} fill="oklch(0.97 0.07 82)" opacity={0.78} transform={`rotate(${angle} 75 50)`} />
        ))}
      </g>
      <g fill={ok(0.3, 0.04, 50)} opacity={0.22} filter="url(#cs-defocus)">
        {Array.from({ length: 5 }, (_, i) => (
          <ellipse key={i} cx={left + 60 + i * 6} cy={30 + i * 9} rx={11} ry={4} transform={`rotate(${-40 + i * 18} ${left + 60 + i * 6} ${30 + i * 9})`} />
        ))}
      </g>
    </>
  );
};

const DRAW: Record<SceneKind, Draw> = { golden, night, sea, studio, botanic, blinds };
const KINDS: SceneKind[] = ['golden', 'night', 'sea', 'studio', 'botanic', 'blinds'];

interface Frame {
  key: string;
  x: number;
  y: number;
  number: number;
  delay: number;
  /** Aynı sahnede kadraj farkı: biraz yakın, biraz kaymış. */
  framing: string;
  body: ReactNode;
}

function buildSheet(seed: string): { frames: Frame[]; strips: number[] } {
  const rng = mulberry32(hash(seed || 'Bellek'));
  const kinds = [...KINDS].sort(() => rng() - 0.5).slice(0, STRIPS);
  // İnsan her baskıda olsun: kontakt baskının en tanıdık karesi portredir.
  if (!kinds.includes('golden')) kinds[0] = 'golden';
  const frames: Frame[] = [];
  const strips: number[] = [];
  kinds.forEach((kind, s) => {
    const y = MARGIN + s * (STRIP_H + STRIP_GAP);
    strips.push(y);
    const shoot: Shoot = { kind, hue: between(rng, 0, 360), accent: between(rng, 0, 360), seed: Math.floor(rng() * 1e9) };
    for (let f = 0; f < PER_STRIP; f++) {
      const frameRng = mulberry32(shoot.seed + f * 7919);
      const id = `cs-${s}-${f}`;
      const zoom = between(frameRng, 1, 1.2);
      const framing = `translate(${W / 2} ${H / 2}) scale(${zoom.toFixed(3)}) translate(${(-W / 2 + between(frameRng, -6, 6)).toFixed(1)} ${(-H / 2 + between(frameRng, -4, 4)).toFixed(1)})`;
      frames.push({
        key: id,
        x: MARGIN + PAD + f * (W + GAP),
        y: y + EDGE,
        number: s * PER_STRIP + f + 1,
        delay: 0.15 + (s * PER_STRIP + f) * 0.045 + between(rng, 0, 0.25),
        framing,
        body: DRAW[kind](shoot, frameRng, id),
      });
    }
  });
  return { frames, strips };
}

/** Karenin fotoğraf katmanları: objektif, film rengi, kenar kararması. */
function Photo({ frame, vignette = true }: { frame: Pick<Frame, 'framing' | 'body'>; vignette?: boolean }) {
  return (
    <>
      <g filter="url(#cs-lens)">
        <g transform={frame.framing || undefined}>{frame.body}</g>
      </g>
      <rect width={W} height={H} fill="url(#cs-grade)" style={{ mixBlendMode: 'soft-light' }} />
      {vignette && <rect width={W} height={H} fill="url(#cs-vignette)" />}
    </>
  );
}

/** Tek bir kare: film şeridinin bir parçası, kenar numarasıyla. Adımları anlatan şerit için. */
export function FilmFrame({ kind, seed, number, className }: { kind: SceneKind; seed: string; number: number; className?: string }) {
  const body = useMemo(() => {
    const rng = mulberry32(hash(`${seed}-${kind}`));
    const shoot: Shoot = { kind, hue: between(rng, 0, 360), accent: between(rng, 0, 360), seed: Math.floor(rng() * 1e9) };
    return DRAW[kind](shoot, mulberry32(shoot.seed), `ff-${kind}-${number}`);
  }, [kind, seed, number]);
  const width = W + GAP;
  return (
    <span className={`relative block ${className ?? ''}`} aria-hidden="true">
    <svg viewBox={`0 0 ${width} ${STRIP_H}`} className="block w-full" focusable="false">
      <rect width={width} height={STRIP_H} className="fill-[oklch(0.2_0.006_60)]" />
      {Array.from({ length: Math.ceil(width / 20) }, (_, i) => (
        <g key={i} className="fill-[oklch(0.115_0_0)]">
          <rect x={4 + i * 20} y={3} width={10} height={8} rx={1.6} />
          <rect x={4 + i * 20} y={STRIP_H - 11} width={10} height={8} rx={1.6} />
        </g>
      ))}
      <text x={GAP / 2 + W - 22} y={EDGE - 4} className="fill-[oklch(0.74_0.05_75)] font-mono" fontSize="7.5">▸{number}</text>
      <text x={GAP / 2 + 4} y={EDGE - 4} className="fill-[oklch(0.74_0.05_75)] font-mono" fontSize="7.5" letterSpacing="0.6">BELLEK 400</text>
      <svg x={GAP / 2} y={EDGE} width={W} height={H} viewBox={`0 0 ${W} ${H}`} overflow="hidden">
        <Photo frame={{ framing: '', body }} />
      </svg>
    </svg>
      <span className="film-grain pointer-events-none absolute inset-0" />
    </span>
  );
}

/** Yağlı kalemle çizilmiş, ucu biraz taşan bir daire. */
function pencilLoop(x: number, y: number, rng: Rng): string {
  const cx = x + W / 2;
  const cy = y + H / 2;
  const rx = W / 2 + 14;
  const ry = H / 2 + 13;
  const start = between(rng, -2.4, -1.8);
  const sweep = Math.PI * 2 + between(rng, 0.35, 0.6);
  const steps = 26;
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = start + (sweep * i) / steps;
    const wobble = 1 + Math.sin(angle * 3 + rng()) * 0.025 + (i / steps) * 0.05;
    return [cx + Math.cos(angle) * rx * wobble, cy + Math.sin(angle) * ry * wobble];
  });
  // Catmull-Rom → Bézier: noktalardan geçen yumuşak bir el çizgisi.
  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

/**
 * Karelerin ortak filtreleri. Sayfada bir kez yer alır; kontakt baskı, lup ve film şeridi
 * aynı tanımları kullanır.
 */
export function FilmDefs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <defs>
        {/* Objektif: hafif yumuşaklık ve parlak yerlerin çevresine taşan hâle (film halasyonu). */}
        <filter id="cs-lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.7" result="soft" />
          <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="glow" />
          <feComponentTransfer in="glow" result="bloom">
            <feFuncR type="linear" slope="0.38" />
            <feFuncG type="linear" slope="0.34" />
            <feFuncB type="linear" slope="0.3" />
          </feComponentTransfer>
          <feBlend in="soft" in2="bloom" mode="screen" />
        </filter>
        <filter id="cs-soft" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
        <filter id="cs-defocus" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
        <filter id="cs-rim" x="-30%" y="-30%" width="160%" height="160%">
          <feMorphology operator="dilate" radius="1.4" />
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <filter id="cs-streak" x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="1.4 0.7" />
        </filter>
        {/* Film rengi: sol üstten sıcak ışık, sağ altta serin gölge. */}
        <linearGradient id="cs-grade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.95 0.05 75)" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="oklch(0.3 0.05 250)" stopOpacity="0.34" />
        </linearGradient>
        <radialGradient id="cs-vignette" cx="0.5" cy="0.5" r="0.72">
          <stop offset="0.58" stopColor="black" stopOpacity="0" />
          <stop offset="1" stopColor="black" stopOpacity="0.45" />
        </radialGradient>
      </defs>
    </svg>
  );
}

const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;

/** Lup: seçilen karenin ortasını büyütür. Çerçevesi metal, camı parlak, altına gölge düşer. */
function Loupe({ frame }: { frame: Frame }) {
  // Lup karenin biraz sağ altına oturur; kalemin dairesi kenarından görünmeye devam eder.
  const size = W * 1.18;
  const cx = frame.x + W * 0.62;
  const cy = frame.y + H * 0.66;
  const view = 84;
  return (
    <div
      className="loupe loupe-arrive absolute"
      style={{ left: pct(cx - size / 2, SHEET_W), top: pct(cy - size / 2, SHEET_H), width: pct(size, SHEET_W), aspectRatio: '1' }}
    >
      <div className="loupe-glass">
        <svg viewBox={`${W / 2 - view / 2} ${H / 2 - view / 2} ${view} ${view}`} className="h-full w-full" focusable="false">
          <Photo frame={frame} vignette={false} />
        </svg>
        <span className="film-grain pointer-events-none absolute inset-0" />
      </div>
    </div>
  );
}

export function ContactSheet({ seed, className, loupe = false }: { seed: string; className?: string; loupe?: boolean }) {
  const { frames, strips } = useMemo(() => buildSheet(seed), [seed]);
  // Seçilen kare her açılışta değişir; kırpılan telefon görünümünde de görünsün diye üst iki
  // şeridin baştan ikinci ya da üçüncü karesi.
  const [pick] = useState(() => {
    const candidates = frames.filter((frame) => frame.y < MARGIN + 2 * (STRIP_H + STRIP_GAP) && [2, 3].includes(((frame.number - 1) % PER_STRIP) + 1));
    return candidates[Math.floor(Math.random() * candidates.length)] ?? frames[8];
  });
  // Fareyle bir karenin üstüne gelince lup oraya kayar.
  const [focus, setFocus] = useState(pick);
  const loop = useMemo(() => pencilLoop(pick.x, pick.y, mulberry32(hash(seed) ^ pick.number)), [pick, seed]);

  // Baskı tek bir sabit katmanda bir kez çizilir; hareket yalnızca üstündeki hafif örtülerde,
  // kalemde ve lupta olur. Filtreli kareler her animasyon karesinde yeniden hesaplanmaz.
  return (
    <div className={className} style={{ aspectRatio: `${SHEET_W} / ${SHEET_H}` }} aria-hidden="true">
      <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} className="absolute inset-0 h-full w-full [will-change:transform]" focusable="false">
        <rect width={SHEET_W} height={SHEET_H} className="fill-[oklch(0.115_0_0)]" />
        {strips.map((y, s) => (
          <g key={y}>
            <rect x={MARGIN} y={y} width={STRIP_W} height={STRIP_H} className="fill-[oklch(0.2_0.006_60)]" />
            {Array.from({ length: Math.floor(STRIP_W / 20) }, (_, i) => (
              <g key={i} className="fill-[oklch(0.115_0_0)]">
                <rect x={MARGIN + 6 + i * 20} y={y + 3} width={10} height={8} rx={1.6} />
                <rect x={MARGIN + 6 + i * 20} y={y + STRIP_H - 11} width={10} height={8} rx={1.6} />
              </g>
            ))}
            <text x={MARGIN + PAD} y={y + EDGE - 4} className="fill-[oklch(0.74_0.05_75)] font-mono" fontSize="7.5" letterSpacing="0.6">
              BELLEK 400
            </text>
            {Array.from({ length: PER_STRIP }, (_, f) => {
              const n = s * PER_STRIP + f + 1;
              const x = MARGIN + PAD + f * (W + GAP);
              return (
                <g key={f} className="fill-[oklch(0.74_0.05_75)] font-mono" fontSize="7.5">
                  <text x={x + W - 22} y={y + EDGE - 4}>▸{n}</text>
                  <text x={x + W / 2 - 6} y={y + STRIP_H - 13 + 9}>{n}A</text>
                </g>
              );
            })}
          </g>
        ))}

        {frames.map((frame) => (
          <svg key={frame.key} x={frame.x} y={frame.y} width={W} height={H} viewBox={`0 0 ${W} ${H}`} overflow="hidden">
            <Photo frame={frame} />
          </svg>
        ))}
      </svg>
      {/* Tanecik: bir kez çizilen küçük bir doku, baskının üstüne döşenir. */}
      <span className="film-grain pointer-events-none absolute inset-0" />

      {/* Banyo: her kare karanlıktan, kendi zamanında belirir. Örtüler fareyi de yakalar. */}
      {frames.map((frame) => (
        <span
          key={frame.key}
          className="contact-develop absolute bg-[oklch(0.2_0.006_60)]"
          onPointerEnter={loupe ? () => setFocus(frame) : undefined}
          onPointerDown={loupe ? () => setFocus(frame) : undefined}
          style={{
            // Örtü kareden bir tık taşar: kenarda yarım piksellik ışık sızmasın.
            left: pct(frame.x - 0.8, SHEET_W),
            top: pct(frame.y - 0.8, SHEET_H),
            width: pct(W + 1.6, SHEET_W),
            height: pct(H + 1.6, SHEET_H),
            animationDelay: `${frame.delay.toFixed(2)}s`,
          }}
        />
      ))}

      <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} className="pointer-events-none absolute inset-0 h-full w-full [will-change:transform]" focusable="false">
        {/* Kalem: elle çizilmiş eğri; mumsu dokuyu üstteki ince, açık ikinci çizgi verir. */}
        <g>
          <path d={loop} pathLength={1} className="contact-pencil" fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <path d={loop} pathLength={1} className="contact-pencil" fill="none" stroke="white" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round" transform="translate(-0.8 -1)" />
        </g>
      </svg>

      {loupe && (
        <div className="pointer-events-none absolute inset-0">
          <Loupe frame={focus} />
        </div>
      )}
    </div>
  );
}
