import { Branch } from "./kelin-vaz-art";

type Mountain = { points: string; fill: string; grain?: boolean };

// Montanhas da capa no pé da página: um trio à esquerda (tinta e vermelho) e
// outro à direita (taupe e ardósia), com a estrada subindo entre eles. Cores de
// --kv-art-* (claro/escuro) em `.tokens` do módulo CSS.
const LEFT_MOUNTAINS: Mountain[] = [
  { points: "-40,200 40,110 120,200", fill: "var(--kv-art-ink)" },
  { points: "40,200 150,60 260,200", fill: "var(--kv-art-red)", grain: true },
  { points: "200,200 270,115 340,200", fill: "var(--kv-art-ink)", grain: true },
];
const RIGHT_MOUNTAINS: Mountain[] = [
  { points: "60,200 130,110 200,200", fill: "var(--kv-art-taupe)", grain: true },
  { points: "140,200 260,50 380,200", fill: "var(--kv-art-slate)", grain: true },
  { points: "320,200 380,125 440,200", fill: "var(--kv-art-taupe)" },
];

// Caixa do <svg> de um ramo (base em 0,0 crescendo para cima, ~150 de altura).
const BRANCH_VIEWBOX = "-50 -175 110 185";

function Mountains({ items, grainId }: { items: Mountain[]; grainId: string }) {
  return (
    <>
      <defs>
        <pattern id={grainId} width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="2" r="0.8" fill="rgb(var(--kv-art-grain) / 0.28)" />
          <circle cx="4.5" cy="4.5" r="0.6" fill="rgb(var(--kv-art-grain) / 0.2)" />
        </pattern>
      </defs>
      {items.map((m) => (
        <g key={m.points}>
          <polygon points={m.points} fill={m.fill} />
          {m.grain && <polygon points={m.points} fill={`url(#${grainId})`} />}
        </g>
      ))}
    </>
  );
}

/**
 * Elementos da capa espalhados pelo perfil da Kelin (no lugar da antiga faixa):
 * o sol no alto à direita, ramos de folhas saindo das bordas e as montanhas com
 * a estrada no pé da página. Fica atrás do conteúdo (-z-10 dentro do `isolate`
 * do LayoutBackground) e só nas margens, para não passar sob texto. Estático.
 */
export function KelinVazScatteredArt() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* Sol com o anel pontilhado; no celular sai meio pela borda direita. */}
      <svg
        viewBox="0 0 120 120"
        className="absolute top-16 -right-14 size-36 sm:top-20 sm:right-[3%] sm:size-48 lg:right-[6%]"
      >
        <circle cx="60" cy="60" r="42" fill="var(--kv-art-sun)" />
        <circle
          cx="60"
          cy="60"
          r="53"
          fill="none"
          stroke="var(--kv-art-sun)"
          strokeWidth="1.6"
          strokeDasharray="1.5 4"
        />
      </svg>

      {/* Ramo cinza no alto à esquerda, como no topo da capa (só com margem livre). */}
      <svg
        viewBox={BRANCH_VIEWBOX}
        className="absolute top-40 -left-10 hidden h-60 xl:block 2xl:left-[3%]"
      >
        <Branch transform="rotate(24)" stroke="var(--kv-art-stone)" strokeWidth={2} />
      </svg>

      {/* Ramo vermelho na borda direita, no meio da página. */}
      <svg
        viewBox={BRANCH_VIEWBOX}
        className="absolute top-[48%] -right-16 h-52 sm:-right-8 sm:h-72 xl:right-[2%]"
      >
        <Branch transform="rotate(-16)" stroke="var(--kv-art-red)" strokeWidth={1.8} />
      </svg>

      {/* Ramo de tinta preenchido, mais abaixo à esquerda (só com margem livre). */}
      <svg
        viewBox={BRANCH_VIEWBOX}
        className="absolute top-[64%] -left-10 hidden h-56 xl:block 2xl:left-[3%]"
      >
        <Branch
          transform="rotate(12)"
          stroke="var(--kv-art-ink)"
          fill="var(--kv-art-ink)"
          strokeWidth={1.6}
        />
      </svg>

      {/* Montanhas e a estrada no pé da página. */}
      <div className="absolute inset-x-0 bottom-0 flex h-24 items-end justify-between sm:h-36">
        <svg viewBox="0 0 340 200" preserveAspectRatio="xMinYMax meet" className="h-full">
          <Mountains items={LEFT_MOUNTAINS} grainId="kv-grain-left" />
        </svg>
        <svg viewBox="0 0 220 200" preserveAspectRatio="xMidYMax meet" className="hidden h-full md:block">
          <polygon points="100,20 120,20 220,200 0,200" fill="var(--kv-art-road)" />
          <line
            x1="110"
            y1="26"
            x2="110"
            y2="200"
            stroke="var(--kv-art-dash)"
            strokeWidth="3"
            strokeDasharray="10 9"
          />
        </svg>
        <svg viewBox="0 0 440 200" preserveAspectRatio="xMaxYMax meet" className="h-full">
          <Mountains items={RIGHT_MOUNTAINS} grainId="kv-grain-right" />
        </svg>
      </div>
    </div>
  );
}
