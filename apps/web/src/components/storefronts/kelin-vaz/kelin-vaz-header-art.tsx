import { Fragment } from "react";

import { Branch } from "./kelin-vaz-art";

// Montanhas da capa, da esquerda para a direita (fundo para frente). As cores
// vêm de --kv-art-* (claro/escuro) em `.tokens` do módulo CSS.
const MOUNTAINS: Array<{ points: string; fill: string; grain?: boolean }> = [
  { points: "-20,165 60,95 140,165", fill: "var(--kv-art-ink)" },
  { points: "90,165 210,48 330,165", fill: "var(--kv-art-red)", grain: true },
  { points: "270,165 350,80 430,165", fill: "var(--kv-art-ink)", grain: true },
  { points: "760,165 840,75 920,165", fill: "var(--kv-art-taupe)", grain: true },
  { points: "850,165 980,44 1110,165", fill: "var(--kv-art-slate)", grain: true },
  { points: "1060,165 1140,90 1220,165", fill: "var(--kv-art-taupe)" },
];

/**
 * Faixa no topo do perfil da Kelin com a paisagem da capa redesenhada: sol,
 * montanhas pontilhadas, a estrada saindo da faixa e ramos de folhas nas
 * bordas. Decorativa; o avatar do cabeçalho sobrepõe a borda de baixo.
 */
export function KelinVazHeaderArt() {
  return (
    <div aria-hidden className="bg-muted relative h-36 overflow-hidden rounded-3xl sm:h-48">
      <svg
        viewBox="0 0 1200 240"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 size-full"
      >
        <defs>
          <pattern id="kv-header-grain" width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="2" r="0.8" fill="rgb(var(--kv-art-grain) / 0.28)" />
            <circle cx="4.5" cy="4.5" r="0.6" fill="rgb(var(--kv-art-grain) / 0.2)" />
          </pattern>
        </defs>
        <circle cx="600" cy="96" r="38" fill="var(--kv-art-sun)" />
        <circle
          cx="600"
          cy="96"
          r="45"
          fill="none"
          stroke="var(--kv-art-sun)"
          strokeWidth="2"
          strokeDasharray="2 5"
        />
        {MOUNTAINS.map((m) => (
          <Fragment key={m.points}>
            <polygon points={m.points} fill={m.fill} />
            {m.grain && <polygon points={m.points} fill="url(#kv-header-grain)" />}
          </Fragment>
        ))}
        <polygon points="592,165 608,165 720,240 480,240" fill="var(--kv-art-road)" />
        <line
          x1="600"
          y1="169"
          x2="600"
          y2="240"
          stroke="var(--kv-art-dash)"
          strokeWidth="3"
          strokeDasharray="9 8"
        />
        <Branch transform="translate(430 250) scale(0.66) rotate(-10)" stroke="var(--kv-art-stone)" strokeWidth={2.4} />
        <Branch transform="translate(770 252) scale(0.74) rotate(12)" stroke="var(--kv-art-red)" strokeWidth={2.4} />
      </svg>
    </div>
  );
}
