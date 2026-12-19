/**
 * Tabs of the creator panel for the member area: sections of /painel/membros
 * (chosen by `?aba=`) plus the events and videos pages.
 */
export type MemberAreaPanelSection = "geral" | "planos" | "canais" | "membros";
export type MemberAreaPanelTab = MemberAreaPanelSection | "eventos" | "videos";

const SECTIONS: readonly MemberAreaPanelSection[] = ["geral", "planos", "canais", "membros"];

export const MEMBER_AREA_PANEL_TABS: readonly { id: MemberAreaPanelTab; label: string; href: string }[] = [
  { id: "geral", label: "Geral", href: "/painel/membros" },
  { id: "planos", label: "Planos", href: "/painel/membros?aba=planos" },
  { id: "canais", label: "Canais", href: "/painel/membros?aba=canais" },
  { id: "membros", label: "Membros", href: "/painel/membros?aba=membros" },
  { id: "eventos", label: "Eventos", href: "/painel/membros/eventos" },
  { id: "videos", label: "Vídeos", href: "/painel/membros/videos" },
];

/** Section of /painel/membros from `?aba=`; unknown or missing → "geral". */
export function panelSection(aba: string | null | undefined): MemberAreaPanelSection {
  return SECTIONS.includes(aba as MemberAreaPanelSection) ? (aba as MemberAreaPanelSection) : "geral";
}

/** Active tab for the current page (events/videos also cover their sub-pages). */
export function activePanelTab(pathname: string, aba: string | null | undefined): MemberAreaPanelTab | null {
  if (pathname.startsWith("/painel/membros/eventos")) return "eventos";
  if (pathname.startsWith("/painel/membros/videos")) return "videos";
  if (pathname === "/painel/membros") return panelSection(aba);
  return null;
}
