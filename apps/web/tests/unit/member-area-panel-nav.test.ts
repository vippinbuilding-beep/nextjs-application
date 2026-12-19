import assert from "node:assert/strict";
import { test } from "node:test";
import { activePanelTab, MEMBER_AREA_PANEL_TABS, panelSection } from "@/lib/member-area/panel-nav";

// Pedido do dono (19/12/2026): navegar pelo painel da área por abas, sem rolar
// uma página longa nem voltar para achar eventos e vídeos.
test("panel tabs resolve the active section", () => {
  assert.equal(activePanelTab("/painel/membros", null), "geral");
  assert.equal(activePanelTab("/painel/membros", "canais"), "canais");
  assert.equal(activePanelTab("/painel/membros", "xyz"), "geral");
  assert.equal(activePanelTab("/painel/membros/eventos", null), "eventos");
  assert.equal(activePanelTab("/painel/membros/eventos/novo", null), "eventos");
  assert.equal(activePanelTab("/painel/membros/videos/123", "planos"), "videos");
  assert.equal(activePanelTab("/painel/produtos", null), null);
  assert.equal(panelSection(undefined), "geral");
  assert.deepEqual(MEMBER_AREA_PANEL_TABS.map((tab) => tab.id), ["geral", "planos", "canais", "membros", "eventos", "videos"]);
});

test("every tab link resolves back to its own tab", () => {
  for (const tab of MEMBER_AREA_PANEL_TABS) {
    const url = new URL(tab.href, "https://vippin.test");
    assert.equal(activePanelTab(url.pathname, url.searchParams.get("aba")), tab.id, tab.href);
  }
});

test("only the four sections are valid in ?aba=", () => {
  for (const aba of ["eventos", "videos", "Planos", "", " planos"]) assert.equal(panelSection(aba), "geral", aba);
  for (const aba of ["geral", "planos", "canais", "membros"]) assert.equal(panelSection(aba), aba);
  assert.equal(activePanelTab("/painel/membrosx", "planos"), null);
  assert.equal(activePanelTab("/painel", "planos"), null);
});
