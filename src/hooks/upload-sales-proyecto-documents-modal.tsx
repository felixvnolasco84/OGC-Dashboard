import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useUploadSalesProyectoDocumentsModal = createPayloadModalStore(
  {
    salesProyectoId: undefined as Id<"sales_projects"> | undefined,
    transactionId: undefined as Id<"sales_transacciones"> | undefined,
  },
  (
    salesProyectoId: Id<"sales_projects">,
    transactionId?: Id<"sales_transacciones">,
  ) => ({
    salesProyectoId,
    transactionId,
  }),
);
