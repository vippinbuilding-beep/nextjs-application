import type { MemberEvent } from "@vippin/core/models/member-event";
import type {
  MemberEventInput,
  MemberEventRepository,
} from "@vippin/core/repositories/member-event-repository";

export const COVER_FAILED_MESSAGE = "Evento salvo, mas a capa não subiu. Envie de novo pela edição.";

/**
 * Creates or updates the event, then uploads the cover. Once the event exists,
 * a cover failure is only a warning: the event is returned, so the form never
 * creates it again (and members never get a second notice).
 */
export async function saveMemberEvent(
  repository: Pick<MemberEventRepository, "create" | "update" | "uploadCover">,
  input: { areaId: string; event: MemberEvent | null; data: MemberEventInput; coverFile: File | null }
): Promise<{ saved: MemberEvent; coverFailed: boolean }> {
  const saved = input.event
    ? await repository.update(input.event.id, input.data)
    : await repository.create(input.areaId, input.data);
  if (!input.coverFile) return { saved, coverFailed: false };
  try {
    return { saved: await repository.uploadCover(saved.id, input.coverFile), coverFailed: false };
  } catch {
    return { saved, coverFailed: true };
  }
}
