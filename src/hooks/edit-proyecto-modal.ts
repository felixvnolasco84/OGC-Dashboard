import { Id } from "../../convex/_generated/dataModel";
import { createIdModalStore } from "./create-modal-store";

export const useEditProyectoModal = createIdModalStore<
  "proyectoId",
  Id<"desarrollos">,
  undefined
>("proyectoId", undefined);
