// STUB: replaced by backend branch
import type { RecordingRepository } from "@vippin/core/repositories/recording-repository";

function notImplemented(): never {
  throw new Error("not implemented");
}

export const recordingRepository: RecordingRepository = {
  listByArea: async () => notImplemented(),
  listPublishedByArea: async () => notImplemented(),
  getById: async () => notImplemented(),
  getBySlug: async () => notImplemented(),
  getPublishedByEvent: async () => notImplemented(),
  create: async () => notImplemented(),
  update: async () => notImplemented(),
  updateSale: async () => notImplemented(),
  listComments: async () => notImplemented(),
  addComment: async () => notImplemented(),
  deleteComment: async () => notImplemented(),
  getRatingSummary: async () => notImplemented(),
  rate: async () => notImplemented(),
  listMyPurchases: async () => notImplemented(),
};
