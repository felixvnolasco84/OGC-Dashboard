import { Id } from "../../convex/_generated/dataModel";
import { createFormModalStore } from "./create-modal-store";

type SalesProjectFormData = {
  nombre: string;
  descripcion: string;
  status: string;
  comision_porcentaje: number;
};

const initialFormData: SalesProjectFormData = {
  nombre: "",
  descripcion: "",
  status: "Activo",
  comision_porcentaje: 0,
};

export const useEditSalesProjectModal = createFormModalStore({
  initialExtra: {
    projectId: null as Id<"sales_projects"> | null,
  },
  initialFormData,
  onOpen: (projectId: Id<"sales_projects">) => ({ projectId }),
});
