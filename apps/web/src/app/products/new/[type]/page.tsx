import { redirect } from "next/navigation";

/**
 * Antes havia um passo para escolher o tipo (aula, documento, físico). Só
 * existe produto físico agora: links antigos caem direto no formulário.
 */
export default function LegacyNewProductTypePage() {
  redirect("/products/new");
}
