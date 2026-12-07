import { Doc, Id } from "../../convex/_generated/dataModel";
import {
  createHierarchicalPaymentModalStore,
  type HierarchicalFamilia,
  type HierarchicalPartida,
  type HierarchicalSubPartida,
} from "./create-payment-modal-store";

type AddPaymentContext = {
  projectId: Id<"sales_projects">;
  relatedPartida?: Doc<"sales_partidas">; // Optional: auto-prefill based on nivel
};

export type SubPartidaItem = HierarchicalSubPartida<Id<"sales_partidas">>;

export type FamiliaItem = HierarchicalFamilia<Id<"sales_partidas">> & {
  isDirect: boolean; // True if familia has no sub-partidas and is a direct payment
};

export type PartidaItem = HierarchicalPartida<Id<"sales_partidas">, FamiliaItem>;

export const useAddPaymentModal = createHierarchicalPaymentModalStore<
  AddPaymentContext,
  Id<"sales_partidas">,
  FamiliaItem,
  PartidaItem
>({
  includeIsDirect: true,
  resetChildrenOnSelect: false,
});
