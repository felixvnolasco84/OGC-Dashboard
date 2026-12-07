import { Id } from "../../convex/_generated/dataModel";
import { createOpenCloseModalStore } from "./create-modal-store";

export const useReviewRequisicionModal = createOpenCloseModalStore(
  { requisicionId: null as Id<"requisiciones"> | null },
  (requisicionId: Id<"requisiciones">) => ({ requisicionId }),
);
