// Ramo de folhas da capa de "Uma vida que faz sentido" redesenhado em SVG.
// Decorativo (aria-hidden pelo <svg> que o contém); cores das variáveis do módulo CSS.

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
