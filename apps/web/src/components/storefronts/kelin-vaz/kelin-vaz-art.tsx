// Elementos da capa de "Uma vida que faz sentido" redesenhados em SVG:
// marca da autora, ramos de folhas, sol e a paisagem com montanhas e estrada.
// Tudo decorativo (aria-hidden), cores vindas das variáveis do módulo CSS.

import { Fragment } from "react";

const LEAF = "M0 0 C 9 -11, 27 -11, 36 0 C 27 11, 9 11, 0 0 Z M2 0 L 33 0";
const LEAVES: Array<[number, number, number]> = [
  [2, -22, -125],
  [4, -40, -55],
  [7, -64, -128],
  [10, -84, -52],
  [15, -108, -130],
  [19, -126, -50],
  [24, -150, -78],
];

/** Ramo com folhas em traço, base em (0,0) crescendo para cima (~150 de altura). */
export function Branch({
  transform,
  stroke,
  fill = "none",
  strokeWidth = 2,
}: {
  transform?: string;
  stroke: string;
  fill?: string;
  strokeWidth?: number;
}) {
  return (
    <g transform={transform} stroke={stroke} fill={fill} strokeWidth={strokeWidth}>
      <path d="M0 0 C 4 -40, 10 -90, 24 -150" fill="none" />
      {LEAVES.map(([x, y, r]) => (
        <path key={`${x}-${y}`} d={LEAF} transform={`translate(${x} ${y}) rotate(${r})`} />
      ))}
    </g>
  );
}

/** Losango da marca "Kelin Vaz". */
export function KelinMark({
  className,
  outer = "var(--kv-red)",
  inner = "var(--kv-ink)",
}: {
  className?: string;
  outer?: string;
  inner?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.5 L21.5 12 L12 21.5 L2.5 12 Z" fill="none" stroke={outer} strokeWidth={2.6} />
      <path d="M12 7.5 L16.5 12 L12 16.5" fill="none" stroke={inner} strokeWidth={2.6} />
    </svg>
  );
}

const MOUNTAINS: Array<{ points: string; fill: string; grain?: "k" | "w" }> = [
  { points: "-20,300 70,190 160,300", fill: "var(--kv-ink)" },
  { points: "120,300 270,70 420,300", fill: "var(--kv-red)", grain: "k" },
  { points: "340,300 440,160 540,300", fill: "var(--kv-ink)", grain: "w" },
  { points: "650,300 750,150 850,300", fill: "var(--kv-taupe)", grain: "k" },
  { points: "760,300 920,50 1080,300", fill: "var(--kv-slate)", grain: "k" },
  { points: "1020,300 1120,170 1220,300", fill: "var(--kv-taupe)" },
];

/** Paisagem da capa: sol, montanhas pontilhadas, estrada e a pessoa caminhando. */
export function Landscape({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1200 420"
      preserveAspectRatio="xMidYMax slice"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <pattern id="kv-grain-w" width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.9" fill="#fff" opacity="0.55" />
          <circle cx="5" cy="4.5" r="0.6" fill="#fff" opacity="0.35" />
        </pattern>
        <pattern id="kv-grain-k" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="2" r="0.8" fill="#000" opacity="0.3" />
          <circle cx="4.5" cy="4.5" r="0.6" fill="#000" opacity="0.22" />
        </pattern>
      </defs>
      <circle cx="600" cy="120" r="74" fill="var(--kv-sun)" />
      <circle
        cx="600"
        cy="120"
        r="84"
        fill="none"
        stroke="var(--kv-sun)"
        strokeWidth="2.5"
        strokeDasharray="2 5"
      />
      {MOUNTAINS.map((m) => (
        <Fragment key={m.points}>
          <polygon points={m.points} fill={m.fill} />
          {m.grain && <polygon points={m.points} fill={`url(#kv-grain-${m.grain})`} />}
        </Fragment>
      ))}
      <rect x="-20" y="300" width="1240" height="140" fill="var(--kv-paper)" />
      <polygon points="586,300 614,300 800,430 400,430" fill="var(--kv-road)" />
      <line
        x1="600"
        y1="306"
        x2="600"
        y2="430"
        stroke="var(--kv-paper)"
        strokeWidth="4"
        strokeDasharray="14 12"
      />
      <g transform="translate(676 328)" fill="var(--kv-ink)">
        <circle cx="8" cy="5" r="5" />
        <path d="M2 12 Q8 9 14 12 L16 36 L12 36 L11 52 L7 52 L6 36 L1 36 Z" />
      </g>
      <Branch transform="translate(300 400) scale(0.75) rotate(-8)" stroke="var(--kv-stone)" />
      <Branch transform="translate(940 430) scale(1.05) rotate(10)" stroke="var(--kv-red)" />
    </svg>
  );
}

/** Ícones dos três pilares do subtítulo: equilíbrio, propósito, leveza. */
export function PillarIcon({ kind }: { kind: "equilibrio" | "proposito" | "leveza" }) {
  if (kind === "equilibrio") {
    return (
      <svg viewBox="0 0 56 56" className="size-14" aria-hidden="true">
        <polygon points="6,46 28,10 50,46" fill="var(--kv-red)" />
        <line x1="6" y1="46" x2="50" y2="46" stroke="var(--kv-paper)" strokeWidth="2" />
      </svg>
    );
  }
  if (kind === "proposito") {
    return (
      <svg viewBox="0 0 56 56" className="size-14" aria-hidden="true">
        <circle cx="28" cy="28" r="18" fill="var(--kv-sun)" />
        <circle
          cx="28"
          cy="28"
          r="23"
          fill="none"
          stroke="var(--kv-sun)"
          strokeWidth="1.6"
          strokeDasharray="2 4"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="-20 -160 64 170" className="size-14" aria-hidden="true">
      <Branch stroke="var(--kv-paper)" strokeWidth={3} />
    </svg>
  );
}
