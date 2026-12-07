import { Id } from "../../convex/_generated/dataModel";
import { createIdModalStore } from "./create-modal-store";

export const useTransactionConceptosModal = createIdModalStore<
  "transactionId",
  Id<"transacciones">
>("transactionId", null);
