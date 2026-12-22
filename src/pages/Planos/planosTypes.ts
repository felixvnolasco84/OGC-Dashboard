import type { Doc } from "../../../convex/_generated/dataModel";

export type PlanoListItem = Doc<"planos"> & {
  url: string | null;
  annotation_count: number;
  open_annotation_count: number;
  comment_count: number;
};

export type PlanoFolder = Doc<"plano_carpetas"> & {
  plan_count: number;
};

export type PlanoAnnotation = Doc<"plano_anotaciones"> & {
  comment_count: number;
};

export type PlanoComment = Doc<"plano_comentarios"> & {
  can_manage?: boolean;
};

export type PlanoRevisionItem = Doc<"plano_revisiones"> & {
  url: string | null;
};

export type PlanoViewItem = Doc<"plano_vistas"> & {
  is_current_revision: boolean;
};

export type PlanoCalibrationItem = Doc<"plano_calibraciones">;

export type MeasureUnit = "m" | "cm" | "mm" | "ft";

export type PlanoLinkTargetType = "tarea" | "rfi" | "plano" | "documento" | "foto";

export type PlanoAnnotationLinkItem = Doc<"plano_anotacion_vinculos"> & {
  resolved: {
    exists: boolean;
    title: string;
    subtitle?: string;
    status?: string;
    url: string | null;
    mime_type: string | null;
  };
};

export type MentionableUser = {
  _id: Doc<"users">["_id"];
  clerkId: string;
  name: string;
  email: string;
  role: string;
  identity_incomplete: boolean;
};

export type CommentMentionDraft = {
  user_id: Doc<"users">["_id"];
  start: number;
  end: number;
  label: string;
};

export type PlanoMentionNotification = Doc<"plano_mention_notifications"> & {
  plano_titulo: string;
  proyecto_nombre: string;
  pagina?: number;
  is_unread: boolean;
};

export type PlanoDetail = Doc<"planos"> & {
  url: string | null;
  annotations: PlanoAnnotation[];
  comments: PlanoComment[];
};

export type AnnotationTool =
  | "select"
  | "pin"
  | "rectangle"
  | "cloud"
  | "arrow"
  | "freehand"
  | "text"
  | "calibrate"
  | "measure_line"
  | "measure_area";

export type AnnotationDraft = {
  pagina: number;
  tipo: Exclude<
    AnnotationTool,
    "select" | "calibrate" | "measure_line" | "measure_area"
  > | "measurement_line" | "measurement_area";
  x?: number;
  y?: number;
  end_x?: number;
  end_y?: number;
  width?: number;
  height?: number;
  puntos?: Array<{ x: number; y: number }>;
  color?: string;
  label?: string;
  measure_value?: number;
  measure_unit?: MeasureUnit;
};

export type Modelo3DItem = Doc<"modelos_3d"> & {
  url: string | null;
};

export const ANNOTATION_COLORS: Array<{ hex: string; label: string }> = [
  { hex: "#DC2626", label: "Rojo obra" },
  { hex: "#2563EB", label: "Azul revisión" },
  { hex: "#D97706", label: "Ámbar alerta" },
  { hex: "#16A34A", label: "Verde aprobado" },
  { hex: "#EFA3E7", label: "Magenta" },
  { hex: "#7C3AED", label: "Morado" },
  { hex: "#0891B2", label: "Cian" },
];

export const DEFAULT_ANNOTATION_COLOR = "#DC2626";
