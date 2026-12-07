import { createFormModalStore } from "./create-modal-store";

type SalesProjectFormData = {
  nombre: string;
  descripcion: string;
  comision_porcentaje: number;
  excel: File | null;
};

const initialFormData: SalesProjectFormData = {
  nombre: "",
  descripcion: "",
  comision_porcentaje: 0,
  excel: null,
};

export const useAddSalesProjectModal = createFormModalStore({
  initialExtra: {},
  initialFormData,
  onOpen: () => ({}),
});
