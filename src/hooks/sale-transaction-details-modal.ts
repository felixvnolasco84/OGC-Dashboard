import { Id } from "../../convex/_generated/dataModel";
import { createIdModalStore } from "./create-modal-store";

export const useSaleTransactionDetailsModal = createIdModalStore<
  "transactionId",
  Id<"sales_transacciones">
>("transactionId", null);
