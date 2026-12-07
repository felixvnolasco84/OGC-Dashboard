import { createPayloadModalStore } from "./create-modal-store";

type AggregatedDetailsContext = {
  name: string;
  level: number;
  levelLabel: string;
  presupuestoOriginal: number;
  presupuestoAprobado: number;
  pagado: number;
  avance: number;
};

export const useAggregatedDetailsModal = createPayloadModalStore(
  {
    context: undefined as AggregatedDetailsContext | undefined,
  },
  (context: AggregatedDetailsContext) => ({ context }),
  { resetOnClose: false },
);
