import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

export const useTransactionDocumentosModal = createPayloadModalStore(
  {
    transactionId: null as Id<"transacciones"> | null,
    invoiceId: null as Id<"invoice_records"> | null,
  },
  (
    transactionId: Id<"transacciones">,
    invoiceId?: Id<"invoice_records">,
  ) => ({
    transactionId,
    invoiceId: invoiceId || null,
  }),
);
