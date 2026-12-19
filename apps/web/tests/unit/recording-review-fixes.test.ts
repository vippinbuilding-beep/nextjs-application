// Regressões da revisão do PR #48 (gravações), nas regras puras.
import { test } from "node:test";
import assert from "node:assert/strict";

const {
  RECORDING_CHARGE_DESCRIPTION,
  RECORDING_COVER_URL_TTL_SECONDS,
  canReplaceRecordingVideo,
  isRecordingCoverPath,
  planRecordingPurchaseReversal,
  planRecordingSaleChange,
  recordingReversalFromEvent,
  recordingVideoUrlTtlSeconds,
  shouldCheckRecordingCharge,
} = await import("@vippin/core/domain/recording");
const { saveRecording } = await import("@/lib/recordings/save-recording");

test("descrição do Pix da gravação só tem ASCII", () => {
  // Bug: "Gravação — Vippin" tinha travessão, a AbacatePay recusava e nenhum Pix de gravação era gerado.
  assert.match(RECORDING_CHARGE_DESCRIPTION, /^[\x20-\x7E]+$/);
});

test("signed URL do vídeo dura a sessão de quem assiste", () => {
  // Bug: a URL valia 120 s e o vídeo travava por volta dos 2 minutos ou ao pular para frente.
  assert.ok(recordingVideoUrlTtlSeconds(undefined) >= 6 * 3600);
  assert.ok(recordingVideoUrlTtlSeconds(90 * 60) >= 6 * 3600);
  assert.ok(recordingVideoUrlTtlSeconds(5 * 3600) >= 2 * 5 * 3600);
  assert.equal(RECORDING_COVER_URL_TTL_SECONDS, 120);
});

test("vídeo de gravação pronta pode ser trocado enquanto não está publicada", () => {
  // Bug: "Trocar vídeo" numa gravação pronta sempre dava "O vídeo já está pronto.".
  assert.equal(canReplaceRecordingVideo({ status: "ready", published: false }), true);
  assert.equal(canReplaceRecordingVideo({ status: "failed", published: false }), true);
  assert.equal(canReplaceRecordingVideo({ status: "ready", published: true }), false);
});

test("estorno e disputa de compra de gravação cortam o acesso e o repasse", () => {
  // Bug: checkout.refunded/disputed/lost de gravação eram ignorados; o comprador seguia com acesso e o criador recebia.
  assert.equal(recordingReversalFromEvent("checkout.refunded"), "refunded");
  assert.equal(recordingReversalFromEvent("checkout.disputed"), "disputed");
  assert.equal(recordingReversalFromEvent("checkout.lost"), "lost");
  assert.equal(recordingReversalFromEvent("transparent.completed"), null);

  const paid = { status: "paid", transferStatus: "pending" } as const;
  assert.deepEqual(planRecordingPurchaseReversal(paid, "refunded"),
    { status: "refunded", transferStatus: "refunded", alertSentTransfer: false });
  assert.deepEqual(planRecordingPurchaseReversal(paid, "disputed"),
    { status: "disputed", transferStatus: "held", alertSentTransfer: false });
  assert.deepEqual(planRecordingPurchaseReversal({ status: "disputed", transferStatus: "held" }, "lost"),
    { status: "refunded", transferStatus: "refunded", alertSentTransfer: false });
  // Repasse já enviado: não some do histórico, vira alerta para cobrar do criador.
  assert.deepEqual(planRecordingPurchaseReversal({ status: "paid", transferStatus: "sent" }, "refunded"),
    { status: "refunded", transferStatus: "sent", alertSentTransfer: true });
  // Repetido ou compra que nunca foi paga: nada muda.
  assert.equal(planRecordingPurchaseReversal({ status: "refunded", transferStatus: "refunded" }, "refunded"), null);
  assert.equal(planRecordingPurchaseReversal({ status: "disputed", transferStatus: "held" }, "disputed"), null);
  assert.equal(planRecordingPurchaseReversal({ status: "pending", transferStatus: "pending" }, "refunded"), null);
});

test("compra expirada do nosso lado continua sendo conferida na AbacatePay", () => {
  // Bug: depois de virar `expired`, o Pix pago no último segundo era descartado sem consultar o gateway.
  assert.equal(shouldCheckRecordingCharge({ status: "expired", abacateChargeId: "ch_1" }), true);
  assert.equal(shouldCheckRecordingCharge({ status: "pending", abacateChargeId: "ch_1" }), true);
  assert.equal(shouldCheckRecordingCharge({ status: "expired", abacateChargeId: null }), false);
  assert.equal(shouldCheckRecordingCharge({ status: "paid", abacateChargeId: "ch_1" }), false);
  assert.equal(shouldCheckRecordingCharge({ status: "refunded", abacateChargeId: "ch_1" }), false);
});

test("salvar sem os campos de venda na tela não tira a gravação de venda", () => {
  // Bug: criador sem data de nascimento editava só o título e a gravação saía de venda sem aviso.
  const current = { forSale: true, priceCents: 2990 };
  assert.equal(planRecordingSaleChange({ saleFieldsVisible: false, current, forSale: true, priceCents: null }), null);
  assert.equal(planRecordingSaleChange({ saleFieldsVisible: true, current, forSale: true, priceCents: 2990 }), null);
  assert.deepEqual(planRecordingSaleChange({ saleFieldsVisible: true, current, forSale: true, priceCents: 3990 }),
    { forSale: true, priceCents: 3990 });
  assert.deepEqual(planRecordingSaleChange({ saleFieldsVisible: true, current, forSale: false, priceCents: null }),
    { forSale: false, priceCents: null });
  assert.equal(planRecordingSaleChange({ saleFieldsVisible: true, current: null, forSale: false, priceCents: null }), null);
});

test("passo que falha depois do create não gera rascunho duplicado no reenvio", async () => {
  // Bug: se a venda ou a capa falhava depois do create, enviar de novo criava uma segunda gravação (`titulo-2`).
  const calls: string[] = [];
  const recording = { id: "rec-1", forSale: false } as never;
  let saleFails = true;
  const deps = {
    repository: {
      async create() { calls.push("create"); return recording; },
      async update(id: string) { calls.push(`update:${id}`); return recording; },
      async updateSale(id: string) {
        calls.push(`sale:${id}`);
        if (saleFails) throw new Error("falhou");
        return recording;
      },
    },
    async uploadCover() { return "path"; },
  };
  let created = null;
  const base = {
    areaId: "area", fields: { title: "Aula" }, sale: { forSale: true, priceCents: 2990 }, coverFile: null,
    onCreated: (r: never) => { created = r; },
  };
  await assert.rejects(saveRecording(deps, { ...base, existing: null }));
  assert.equal(created, recording);
  saleFails = false;
  await saveRecording(deps, { ...base, existing: created });
  assert.deepEqual(calls, ["create", "sale:rec-1", "update:rec-1", "sale:rec-1"]);
});

test("capa só é aceita no caminho da própria gravação", () => {
  // Bug: `cover_path` era salvo antes do upload; agora a confirmação valida o caminho enviado.
  const ok = "c1/r1/cover-0f8e2b1a-1111-2222-3333-444455556666.png";
  assert.equal(isRecordingCoverPath(ok, "c1", "r1"), true);
  assert.equal(isRecordingCoverPath(ok, "c1", "r2"), false);
  assert.equal(isRecordingCoverPath("c1/r1/video.mp4", "c1", "r1"), false);
  assert.equal(isRecordingCoverPath("c1/r1/cover-../x.png", "c1", "r1"), false);
  assert.equal(isRecordingCoverPath(null, "c1", "r1"), false);
});
