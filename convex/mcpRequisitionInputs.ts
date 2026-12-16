import { v } from "convex/values";

const line = v.object({
  partida_id: v.string(),
  familia_id: v.optional(v.string()),
  insumo_id: v.optional(v.string()),
  descripcion: v.optional(v.string()),
  cantidad: v.number(),
  unidad: v.optional(v.string()),
  precio_unitario_mxn: v.optional(v.number()),
});

export const draftFields = {
  tipo: v.union(v.literal("material"), v.literal("equipo")),
  fecha_entrega: v.optional(v.string()),
  descripcion: v.optional(v.string()),
  items: v.array(line),
};

export const catalogFields = {
  obra_id: v.string(),
  partida_id: v.optional(v.string()),
  familia_id: v.optional(v.string()),
  buscar: v.optional(v.string()),
  cursor: v.optional(v.string()),
  limite: v.optional(v.number()),
};

export const trackingFilters = {
  obras: v.optional(v.array(v.string())),
  desde: v.optional(v.string()),
  hasta: v.optional(v.string()),
  folio: v.optional(v.string()),
  revision: v.optional(v.string()),
  pago: v.optional(v.string()),
  entrega: v.optional(v.string()),
  pendiente_operativo: v.optional(v.string()),
};

const draftProof = { borrador_id: v.string(), clave: v.string() };
export const draftCommand = v.union(v.literal("confirmar"), v.literal("descartar"), v.literal("repetir"));

export const receiptRequest = v.object({
  actor: v.string(),
  orgId: v.optional(v.string()),
  consulta: v.object({ herramienta: v.literal("estado_borrador_requisicion"), clientId: v.string(), ...draftProof }),
});

export const writeRequest = v.object({
  actor: v.string(),
  orgId: v.optional(v.string()),
  clientId: v.string(),
  scopes: v.array(v.string()),
  consulta: v.union(
    v.object({ herramienta: v.literal("preparar_requisicion"), obra_id: v.string(), ...draftFields }),
    v.object({
      herramienta: v.union(v.literal("confirmar_requisicion"), v.literal("descartar_requisicion"),
        v.literal("repetir_requisicion"), v.literal("estado_borrador_requisicion")),
      ...draftProof,
    }),
  ),
});
