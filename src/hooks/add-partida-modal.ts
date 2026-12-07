import { Id } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

type AddPartidaContext = {
  proyecto: Id<"desarrollos">;
  projectName?: string;
};

export const useAddPartidaModal = createPayloadModalStore(
  {
    partidaContext: undefined as AddPartidaContext | undefined,
  },
  (partidaContext: AddPartidaContext) => ({ partidaContext }),
);
