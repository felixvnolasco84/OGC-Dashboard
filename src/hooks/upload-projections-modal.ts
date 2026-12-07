import { Id } from "../../convex/_generated/dataModel";
import { createIdModalStore } from "./create-modal-store";

export const useUploadProjectionsModal = createIdModalStore<
  "proyectoId",
  Id<"desarrollos">
>("proyectoId", null);
