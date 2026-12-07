import type { ForwardRefExoticComponent, RefAttributes } from "react";
import {
  BookCheck,
  BookDashed,
  Bookmark,
  ChartArea,
  ChartBar,
  ChartGantt,
  File,
  FileQuestion,
  FileText,
  PanelsTopLeft,
  type LucideProps,
} from "lucide-react";

export interface ProjectMenuItem {
  id: string;
  label: string;
  path: string;
  disabled: boolean;
  icon: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

export const projectMenuItems: ProjectMenuItem[] = [
  { id: "presupuesto", label: "Presupuesto", path: "presupuesto", disabled: false, icon: ChartBar },
  { id: "control", label: "Control", path: "control", disabled: false, icon: ChartArea },
  { id: "reportes", label: "Reportes", path: "reportes", disabled: false, icon: FileText },
  { id: "programa", label: "Programa", path: "programa", disabled: false, icon: ChartGantt },
  { id: "bitacora", label: "Bitácora", path: "bitacora", disabled: false, icon: BookCheck },
  { id: "requisiciones", label: "Requisiciones", path: "requisiciones", disabled: false, icon: BookDashed },
  { id: "rfis", label: "RFIs", path: "rfis", disabled: false, icon: FileQuestion },
  { id: "planos", label: "Planos", path: "planos", disabled: false, icon: PanelsTopLeft },
  { id: "documentos", label: "Documentos", path: "documentos", disabled: false, icon: File },
  { id: "transacciones", label: "Transacciones", path: "transacciones", disabled: false, icon: BookDashed },
];

export const userProjectMenuItems = projectMenuItems.filter(
  (item) => item.id !== "reportes",
);

export const contratistaMenuItems: ProjectMenuItem[] = [
  { id: "bitacora", label: "Bit\u00e1cora", path: "bitacora", disabled: false, icon: Bookmark },
  { id: "requisiciones", label: "Requisiciones", path: "requisiciones", disabled: false, icon: Bookmark },
  { id: "rfis", label: "RFIs", path: "rfis", disabled: false, icon: FileQuestion },
  { id: "planos", label: "Planos", path: "planos", disabled: false, icon: PanelsTopLeft },
];

export const financeMenuItems: ProjectMenuItem[] = [
  { id: "requisiciones", label: "Requisiciones", path: "requisiciones", disabled: false, icon: Bookmark },
  { id: "rfis", label: "RFIs", path: "rfis", disabled: false, icon: FileQuestion },
  { id: "planos", label: "Planos", path: "planos", disabled: false, icon: PanelsTopLeft },
];

export const almacenistaMenuItems: ProjectMenuItem[] = [
  { id: "requisiciones", label: "Requisiciones", path: "requisiciones", disabled: false, icon: Bookmark },
];

export const viewerMenuItems: ProjectMenuItem[] = [
  { id: "presupuesto", label: "Presupuesto", path: "presupuesto", disabled: false, icon: ChartBar },
  { id: "control", label: "Control", path: "control", disabled: false, icon: ChartArea },
  { id: "programa", label: "Programa", path: "programa", disabled: false, icon: ChartGantt },
  { id: "bitacora", label: "Bit\u00e1cora", path: "bitacora", disabled: false, icon: BookCheck },
  { id: "rfis", label: "RFIs", path: "rfis", disabled: false, icon: FileQuestion },
  { id: "planos", label: "Planos", path: "planos", disabled: false, icon: PanelsTopLeft },
];

export function getProjectMenuItemsForRole(role?: string): ProjectMenuItem[] {
  switch (role) {
    case "contratista":
      return contratistaMenuItems;
    case "finance":
      return financeMenuItems;
    case "almacenista":
      return almacenistaMenuItems;
    case "viewer":
      return viewerMenuItems;
    case "admin":
      return projectMenuItems;
    default:
      return userProjectMenuItems;
  }
}

export function getFirstMenuItemForRole(role?: string): string {
  if (role === "contratista") return "bitacora";
  if (role === "finance" || role === "almacenista") return "requisiciones";
  return "presupuesto";
}
