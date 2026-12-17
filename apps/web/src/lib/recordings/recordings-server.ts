// STUB: replaced by backend branch
import "server-only";

import type {
  PublicRecording,
  Recording,
  RecordingAccess,
} from "@vippin/core/models/recording";

export async function getRecordingAccess(
  recordingId: string,
  userId: string | null
): Promise<RecordingAccess> {
  void recordingId;
  void userId;
  throw new Error("not implemented");
}

export async function getRecordingForViewer(
  creatorSlug: string,
  recordingSlug: string
): Promise<{
  recording: Recording | null;
  publicRecording: PublicRecording;
  access: RecordingAccess;
} | null> {
  void creatorSlug;
  void recordingSlug;
  throw new Error("not implemented");
}
