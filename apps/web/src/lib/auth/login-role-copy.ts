import { Heart, Rocket, type LucideIcon } from "lucide-react";

import type { AuthRole } from "@/lib/auth/login-url";

export const LOGIN_ROLE_COPY: Record<
  AuthRole,
  { icon: LucideIcon; badge: string; description: string; action: string }
> = {
  creator: {
    icon: Rocket,
    badge: "Perfil de criador",
    description:
      "Crie sua página em um minuto e comece a vender seus produtos.",
    action: "Entrar como criador",
  },
  consumer: {
    icon: Heart,
    badge: "Perfil de consumidor",
    description:
      "Compre dos criadores que você admira e acompanhe seus pedidos.",
    action: "Entrar como consumidor",
  },
};
