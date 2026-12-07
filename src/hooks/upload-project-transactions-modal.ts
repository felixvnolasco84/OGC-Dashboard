import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useUploadProjectTransactionsModal = createPayloadModalStore(
  {
    proyectoId: null as Id<"desarrollos"> | null,
    proyectoNombre: null as string | null,
  },
  (proyectoId: Id<"desarrollos">, proyectoNombre: string) => ({
    proyectoId,
    proyectoNombre,
  }),
);
