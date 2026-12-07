import { createPayloadModalStore } from "./create-modal-store";

interface LogEntry {
  _id: string;
  client_id?: string;
  departamento?: string; // Enriched by backend
  categoria: string;
  partida_id: string;
  familias_tags: string[];
  responsable: string;
  fecha: string;
  avance_dia: string;
  comentarios?: string;
  status?: string;
}

type BitacoraOpenData = {
  proyectoId: string;
  mode: "create" | "edit" | "view";
  logEntry?: LogEntry;
  categoria?: string; // Optional category to pre-fill
  fecha?: string; // Optional date to pre-fill (DD/MM/YYYY format)
};

export const useBitacoraModal = createPayloadModalStore(
  {
    mode: "create" as "create" | "edit" | "view",
    proyectoId: undefined as string | undefined,
    logEntry: undefined as LogEntry | undefined,
    categoria: undefined as string | undefined,
    fecha: undefined as string | undefined,
  },
  (data: BitacoraOpenData) => ({
    mode: data.mode,
    proyectoId: data.proyectoId,
    logEntry: data.logEntry,
    categoria: data.categoria,
    fecha: data.fecha,
  }),
);
