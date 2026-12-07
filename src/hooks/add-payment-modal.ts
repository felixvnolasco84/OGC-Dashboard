import { Doc, Id } from "../../convex/_generated/dataModel";
import {
  createHierarchicalPaymentModalStore,
  type HierarchicalFamilia,
  type HierarchicalPartida,
  type HierarchicalSubPartida,
} from "./create-payment-modal-store";

type AddPaymentContext = {
  projectId: Id<"desarrollos">;
  relatedPartida?: Doc<"partidas">; // Optional: auto-prefill based on nivel
};

export type SubPartidaItem = HierarchicalSubPartida<Id<"partidas">>;
export type FamiliaItem = HierarchicalFamilia<Id<"partidas">>;
export type PartidaItem = HierarchicalPartida<Id<"partidas">, FamiliaItem>;

export const useAddPaymentModal = createHierarchicalPaymentModalStore<
  AddPaymentContext,
  Id<"partidas">,
  FamiliaItem,
  PartidaItem
>({
  includeIsDirect: false,
  resetChildrenOnSelect: true,
});
