import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

type UploadProyectoDocumentsModalOptions = {
  files?: File[];
  folderId?: Id<"document_folders">;
  transactionId?: Id<"transacciones">;
};

export const useUploadProyectoDocumentsModal = createPayloadModalStore(
  {
    proyectoId: undefined as Id<"desarrollos"> | undefined,
    transactionId: undefined as Id<"transacciones"> | undefined,
    folderId: undefined as Id<"document_folders"> | undefined,
    initialFiles: [] as File[],
  },
  (
    proyectoId: Id<"desarrollos">,
    options: UploadProyectoDocumentsModalOptions = {},
  ) => ({
    proyectoId,
    transactionId: options.transactionId,
    folderId: options.folderId,
    initialFiles: options.files || [],
  }),
);
