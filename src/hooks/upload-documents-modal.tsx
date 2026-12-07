import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useUploadDocumentsModal = createPayloadModalStore(
  {
    transactionId: undefined as Id<"transacciones"> | undefined,
    projectId: undefined as Id<"desarrollos"> | undefined,
  },
  (data?: {
    transactionId?: Id<"transacciones">;
    projectId?: Id<"desarrollos">;
  }) => ({
    transactionId: data?.transactionId,
    projectId: data?.projectId,
  }),
);
