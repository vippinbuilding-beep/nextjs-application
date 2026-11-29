import { Lora, Montserrat } from "next/font/google";

// Montserrat pesada para os títulos em caixa alta (como na capa) e Lora itálico
// para as citações. Carregadas só nas páginas desta vitrine.
export const kelinSans = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--kv-font-sans",
  display: "swap",
});

export const kelinSerif = Lora({
  subsets: ["latin"],
  weight: ["400", "500"],
  style: ["italic"],
  variable: "--kv-font-serif",
  display: "swap",
});

export const kelinFontVariables = `${kelinSans.variable} ${kelinSerif.variable}`;
