import type { RecordingSaleChange } from "@vippin/core/domain/recording";
import type { Recording } from "@vippin/core/models/recording";
import type { RecordingInput, RecordingRepository } from "@vippin/core/repositories/recording-repository";

export interface SaveRecordingDeps {
  repository: Pick<RecordingRepository, "create" | "update" | "updateSale">;
  uploadCover: (recordingId: string, file: File) => Promise<string>;
}

/**
 * Salva o formulário da gravação: cria (ou atualiza), ajusta a venda e sobe
 * a capa. `onCreated` roda logo depois do `create`, antes dos passos
 * seguintes: se um deles falhar, a tela guarda a gravação criada e o próximo
 * envio atualiza essa em vez de criar outra.
 */
export async function saveRecording(
  deps: SaveRecordingDeps,
  input: {
    areaId: string;
    /** A gravação que já existe (editando, ou criada numa tentativa anterior). */
    existing: Recording | null;
    fields: RecordingInput;
    sale: RecordingSaleChange | null;
    coverFile: File | null;
    onCreated?: (recording: Recording) => void;
  },
): Promise<Recording> {
  let saved = input.existing
    ? await deps.repository.update(input.existing.id, input.fields)
    : await deps.repository.create(input.areaId, input.fields);
  if (!input.existing) input.onCreated?.(saved);
  if (input.sale) saved = await deps.repository.updateSale(saved.id, input.sale);
  if (input.coverFile) saved = { ...saved, coverPath: await deps.uploadCover(saved.id, input.coverFile) };
  return saved;
}
