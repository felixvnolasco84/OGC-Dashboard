import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useUploadSalesProjectTransactionsModal = createPayloadModalStore(
  {
    salesProyectoId: null as Id<"sales_projects"> | null,
    salesProyectoNombre: null as string | null,
  },
  (salesProyectoId: Id<"sales_projects">, salesProyectoNombre: string) => ({
    salesProyectoId,
    salesProyectoNombre,
  }),
);
