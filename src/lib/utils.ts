import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { Id } from "convex/_generated/dataModel";
import {
  formatCurrency as formatCurrencyBase,
  formatCurrencyCompact,
  formatPercentage,
} from "./money";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const desarrollos = [
  {
    id: "torre-i",
    nombre: "Torre I",
  },
  {
    id: "torre-h",
    nombre: "Torre H",
  },
  {
    id: "torre-j",
    nombre: "Torre J",
  },
]

export const families: string[] = [
  "ACERO",
  "AGREGADOS",
  "AIRE_ACONDICIONADO",
  "CANCELERÍA",
  "CARPINTERÍA",
  "CEMENTANTES",
  "CIMBRA",
  "COCINA",
  "CONCRETOS",
  "CONSUMIBLES",
]

export type partida = {
  _id: Id<"partidas">;
  nombre: string;
  familia: string;
  sub_partida: string;
  partida_nombre: string;
  unidad: string;
  cantidad: number;
  precio_unitario: number;
  presupuesto_aprobado: number;
  presupuesto_original: number;
  pagado: number;
}

export function formatNumber(number: number, proyectoId?: string) {
  // Legacy function - kept for backward compatibility
  const isSalesProject = proyectoId === "jh7c61q0zx890z88wz52gejtxx7vcm66";
  return formatCurrencyBase(number, isSalesProject ? "MXN" : "MXN");
}

export function formatCurrency(amount: number, currency: string = "MXN") {
  return formatCurrencyBase(amount, currency);
}

export { formatCurrencyCompact, formatPercentage };
