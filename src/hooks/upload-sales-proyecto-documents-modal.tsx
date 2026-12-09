import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

type OpenSalesProyectoDocumentsOptions =
  | Id<"sales_transacciones">
  | {
      transactionId?: Id<"sales_transacciones">;
      folderId?: Id<"document_folders">;
      files?: File[];
    };

export const useUploadSalesProyectoDocumentsModal = createPayloadModalStore(
  {
    salesProyectoId: undefined as Id<"sales_projects"> | undefined,
    transactionId: undefined as Id<"sales_transacciones"> | undefined,
    folderId: undefined as Id<"document_folders"> | undefined,
    initialFiles: [] as File[],
  },
  (
    salesProyectoId?: Id<"sales_projects">,
    options?: OpenSalesProyectoDocumentsOptions,
  ) =>
    typeof options === "string"
      ? {
          salesProyectoId,
          transactionId: options,
          folderId: undefined,
          initialFiles: [],
        }
      : {
          salesProyectoId,
          transactionId: options?.transactionId,
          folderId: options?.folderId,
          initialFiles: options?.files ?? [],
        },
);
