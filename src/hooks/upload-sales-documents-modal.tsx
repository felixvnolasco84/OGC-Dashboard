import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useUploadSalesDocumentsModal = createPayloadModalStore(
  {
    transactionId: undefined as Id<"sales_transacciones"> | undefined,
    projectId: undefined as Id<"sales_projects"> | undefined,
  },
  (data?: {
    transactionId?: Id<"sales_transacciones">;
    projectId?: Id<"sales_projects">;
  }) => ({
    transactionId: data?.transactionId,
    projectId: data?.projectId,
  }),
);
