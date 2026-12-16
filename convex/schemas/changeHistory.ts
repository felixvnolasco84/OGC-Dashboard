import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";

export const entityHistoryTypeValidator = v.union(
  v.literal("partida"),
  v.literal("transaccion"),
  v.literal("ingreso"),
  v.literal("proveedor"),
  v.literal("plano"),
  v.literal("sales_partida"),
  v.literal("sales_transaccion"),
);

export const entityHistoryActionValidator = v.union(
  v.literal("created"),
  v.literal("updated"),
  v.literal("deleted"),
  v.literal("status_changed"),
  v.literal("file_replaced"),
  v.literal("moved"),
  v.literal("archived"),
  v.literal("reactivated"),
  v.literal("merged"),
  v.literal("annotation_created"),
  v.literal("annotation_resolved"),
  v.literal("annotation_reopened"),
  v.literal("annotation_deleted"),
);

export const entityHistoryChangeValidator = v.object({
  field: v.string(),
  old_value: v.optional(v.string()),
  new_value: v.optional(v.string()),
});

export const changeHistoryTables = {
  entity_change_history: defineTable({
    entity_type: entityHistoryTypeValidator,
    entity_id: v.string(),
    entity_label: v.optional(v.string()),
    proyecto: v.optional(v.id("desarrollos")),
    sales_proyecto: v.optional(v.id("sales_projects")),
    organization_id: v.optional(v.string()),
    action: entityHistoryActionValidator,
    changes: v.optional(v.array(entityHistoryChangeValidator)),
    reason: v.optional(v.string()),
    actor_id: v.id("users"),
    actor_name: v.string(),
    created_at: v.number(),
  })
    .index("by_entity_created", { fields: ["entity_type", "entity_id", "created_at"] })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_sales_proyecto_created", { fields: ["sales_proyecto", "created_at"] })
    .index("by_actor_created", { fields: ["actor_id", "created_at"] }),

  financial_document_history: defineTable({
    parent_type: v.union(
      v.literal("ogc_factura_comprobante"),
      v.literal("ingreso_documento"),
    ),
    parent_id: v.string(),
    ingreso_id: v.optional(v.id("ingresos")),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
    referencia: v.optional(v.string()),
    replaced_at: v.number(),
    replaced_by_id: v.id("users"),
    replaced_by_name: v.string(),
  })
    .index("by_parent_replaced", { fields: ["parent_type", "parent_id", "replaced_at"] })
    .index("by_ingreso_replaced", { fields: ["ingreso_id", "replaced_at"] })
    .index("by_storage", { fields: ["storage_id"] }),
};
