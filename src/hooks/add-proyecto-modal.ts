import type { ProjectLocationKey } from "@/lib/project-locations";
import { createFormModalStore } from "./create-modal-store";

type ProyectoFormData = {
  nombre: string;
  descripcion: string;
  excel: File | null;
  honorarios_porcentaje: number;
  indirectos_porcentaje?: number;
  ubicacion?: ProjectLocationKey;
};

const initialFormData: ProyectoFormData = {
  nombre: "",
  descripcion: "",
  excel: null,
  honorarios_porcentaje: 0,
  ubicacion: undefined,
};

export const useAddProyectoModal = createFormModalStore({
  initialExtra: {},
  initialFormData,
  onOpen: () => ({}),
});
