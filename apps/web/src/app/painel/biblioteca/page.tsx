import { redirect } from "next/navigation";

/**
 * A biblioteca de produtos digitais saiu junto com aulas e documentos. Links
 * antigos (notificações, favoritos) caem nos pedidos, onde ficam as compras.
 */
export default function LegacyLibraryPage() {
  redirect("/my-orders");
}
