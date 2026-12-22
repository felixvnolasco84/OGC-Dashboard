import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";
import { planoAnotacionStatusValidator, planoStatusValidator } from "../dataHygiene";
import { programImportResultValidator, programImportSourceValidator } from "../programaObraImportValidators";
import { storedMentionValidator } from "./mentions";

export const planosAndProgramaObraTables = {
  plano_carpetas: defineTable({
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
    created_by_id: v.id("users"),
    created_by_name: v.string(),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
  })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] }),

  planos: defineTable({
    proyecto: v.id("desarrollos"),
    carpeta_id: v.optional(v.id("plano_carpetas")),
    ruta_relativa: v.optional(v.string()),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    titulo: v.string(),
    numero: v.optional(v.string()),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
    status: planoStatusValidator,
    type: v.string(),
    size: v.number(),
    uploaded_by_id: v.id("users"),
    uploaded_by_name: v.string(),
    annotation_count: v.optional(v.number()),
    open_annotation_count: v.optional(v.number()),
    comment_count: v.optional(v.number()),
    deleting_at: v.optional(v.number()),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
  })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_carpeta", { fields: ["carpeta_id"] })
    .index("by_uploaded_by", { fields: ["uploaded_by_id"] }),

  plano_revisiones: defineTable({
    plano_id: v.id("planos"),
    proyecto: v.id("desarrollos"),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    revision: v.optional(v.string()),
    type: v.string(),
    size: v.number(),
    nota: v.optional(v.string()),
    replaced_at: v.number(),
    replaced_by_id: v.optional(v.id("users")),
    replaced_by_name: v.optional(v.string()),
  })
    .index("by_plano_replaced", { fields: ["plano_id", "replaced_at"] })
    .index("by_storage", { fields: ["storage_id"] }),

  plano_anotaciones: defineTable({
    plano_id: v.id("planos"),
    proyecto: v.id("desarrollos"),
    pagina: v.number(),
    tipo: v.union(
      v.literal("pin"),
      v.literal("rectangle"),
      v.literal("cloud"),
      v.literal("freehand"),
      v.literal("arrow"),
      v.literal("text"),
      v.literal("measurement_line"),
      v.literal("measurement_area"),
    ),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    end_x: v.optional(v.number()),
    end_y: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    puntos: v.optional(v.array(v.object({
      x: v.number(),
      y: v.number(),
    }))),
    color: v.optional(v.string()),
    label: v.optional(v.string()),
    link_count: v.optional(v.number()),
    measure_value: v.optional(v.number()),
    measure_unit: v.optional(v.string()),
    revision_creada: v.optional(v.string()),
    revision_storage_id: v.optional(v.id("_storage")),
    comentario: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(v.object({
      user_id: v.id("users"),
      name: v.string(),
      email: v.string(),
      start: v.optional(v.number()),
      end: v.optional(v.number()),
      label: v.optional(v.string()),
    }))),
    status: planoAnotacionStatusValidator,
    created_by_id: v.id("users"),
    created_by_name: v.string(),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
    resolved_at: v.optional(v.number()),
    resolved_by_id: v.optional(v.id("users")),
    deleting_at: v.optional(v.number()),
  })
    .index("by_plano_pagina", { fields: ["plano_id", "pagina"] })
    .index("by_plano_revision_storage", { fields: ["plano_id", "revision_storage_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_created_by", { fields: ["created_by_id"] }),

  plano_vistas: defineTable({
    plano_id: v.id("planos"),
    proyecto: v.id("desarrollos"),
    user_id: v.id("users"),
    user_name: v.string(),
    revision: v.optional(v.string()),
    storage_id: v.id("_storage"),
    viewed_at: v.number(),
  })
    .index("by_plano_user", { fields: ["plano_id", "user_id"] })
    .index("by_plano_viewed", { fields: ["plano_id", "viewed_at"] })
    .index("by_proyecto", { fields: ["proyecto"] }),

  plano_anotacion_vinculos: defineTable({
    proyecto: v.id("desarrollos"),
    plano_id: v.id("planos"),
    anotacion_id: v.id("plano_anotaciones"),
    target_type: v.union(
      v.literal("tarea"),
      v.literal("rfi"),
      v.literal("plano"),
      v.literal("documento"),
      v.literal("foto"),
    ),
    target_id: v.string(),
    target_page: v.optional(v.number()),
    storage_id: v.optional(v.id("_storage")),
    caption: v.optional(v.string()),
    created_by_id: v.id("users"),
    created_by_name: v.string(),
    created_at: v.number(),
  })
    .index("by_anotacion", { fields: ["anotacion_id"] })
    .index("by_plano", { fields: ["plano_id"] })
    .index("by_proyecto_target", { fields: ["proyecto", "target_type", "target_id"] }),

  plano_calibraciones: defineTable({
    plano_id: v.id("planos"),
    proyecto: v.id("desarrollos"),
    pagina: v.number(),
    point_a: v.object({ x: v.number(), y: v.number() }),
    point_b: v.object({ x: v.number(), y: v.number() }),
    aspect_ratio: v.number(),
    known_distance: v.number(),
    unit: v.union(
      v.literal("m"),
      v.literal("cm"),
      v.literal("mm"),
      v.literal("ft"),
    ),
    updated_by_id: v.id("users"),
    updated_by_name: v.string(),
    updated_at: v.number(),
  })
    .index("by_plano_pagina", { fields: ["plano_id", "pagina"] })
    .index("by_plano", { fields: ["plano_id"] }),

  modelos_3d: defineTable({
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
    formato: v.union(
      v.literal("ifc"),
      v.literal("glb"),
      v.literal("gltf"),
      v.literal("obj"),
      v.literal("rvt"),
      v.literal("skp"),
    ),
    provider: v.union(v.literal("native_3d"), v.literal("aps")),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    size: v.number(),
    external_urn: v.optional(v.string()),
    translation_status: v.union(
      v.literal("ready"),
      v.literal("processing"),
      v.literal("failed"),
    ),
    uploaded_by_id: v.id("users"),
    uploaded_by_name: v.string(),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
  })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] }),

  plano_comentarios: defineTable({
    plano_id: v.id("planos"),
    anotacion_id: v.optional(v.id("plano_anotaciones")),
    proyecto: v.id("desarrollos"),
    user_id: v.id("users"),
    user_name: v.string(),
    comentario: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(v.object({
      user_id: v.id("users"),
      name: v.string(),
      email: v.string(),
      start: v.optional(v.number()),
      end: v.optional(v.number()),
      label: v.optional(v.string()),
    }))),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
    revision: v.optional(v.number()), // Legacy comments start at revision 1
  }).index("by_plano", { fields: ["plano_id"] })
    .index("by_anotacion", { fields: ["anotacion_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_user", { fields: ["user_id"] }),

  plano_mention_notifications: defineTable({
    proyecto: v.id("desarrollos"),
    plano_id: v.id("planos"),
    anotacion_id: v.optional(v.id("plano_anotaciones")),
    comentario_id: v.optional(v.id("plano_comentarios")),
    recipient_user_id: v.id("users"),
    actor_id: v.id("users"),
    actor_name: v.string(),
    comment_excerpt: v.string(),
    created_at: v.number(),
    read_at: v.optional(v.number()),
  }).index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_recipient_project", { fields: ["recipient_user_id", "proyecto"] })
    .index("by_recipient_read", { fields: ["recipient_user_id", "read_at"] })
    .index("by_recipient_project_read", { fields: ["recipient_user_id", "proyecto", "read_at"] })
    .index("by_comment", { fields: ["comentario_id"] })
    .index("by_annotation", { fields: ["anotacion_id"] })
    .index("by_plano", { fields: ["plano_id"] }),

  mention_notifications: defineTable({
    module: v.union(
      v.literal("planos"),
      v.literal("tareas"),
      v.literal("rfis"),
      v.literal("bitacora_foto"),
      v.literal("programa_obra"),
      v.literal("requisiciones"),
    ),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    source_entity_id: v.string(),
    source_comment_id: v.string(),
    source_sub_id: v.optional(v.string()),
    target_title: v.string(),
    recipient_user_id: v.id("users"),
    actor_id: v.id("users"),
    actor_name: v.string(),
    comment_excerpt: v.string(),
    created_at: v.number(),
    read_at: v.optional(v.number()),
  }).index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_recipient_project", { fields: ["recipient_user_id", "proyecto"] })
    .index("by_recipient_read", { fields: ["recipient_user_id", "read_at"] })
    .index("by_recipient_project_read", { fields: ["recipient_user_id", "proyecto", "read_at"] })
    .index("by_source_comment", { fields: ["module", "source_comment_id"] })
    .index("by_source_entity", { fields: ["module", "source_entity_id"] }),
  
  // Programa de Obra - Scheduling data per nivel 1 partida
  programa_obra_config: defineTable({
    proyecto: v.id("desarrollos"), enabled: v.boolean(), version: v.number(),
    weekdays: v.array(v.number()), holidays: v.array(v.string()),
  }).index("by_proyecto", ["proyecto"]),
  programa_obra_fronts: defineTable({
    proyecto: v.id("desarrollos"), name: v.string(), archived: v.boolean(),
  }).index("by_proyecto", ["proyecto"]),
  programa_obra_permissions: defineTable({
    proyecto: v.id("desarrollos"), user_id: v.id("users"),
    plan: v.boolean(), accept: v.boolean(), exceptions: v.boolean(),
  }).index("by_proyecto_user", ["proyecto", "user_id"]),
  programa_obra_activities: defineTable({
    proyecto: v.id("desarrollos"), detalle_id: v.id("programa_obra_detalle"),
    front_id: v.id("programa_obra_fronts"), name: v.string(),
    progress: v.number(), share: v.number(), mandatory: v.boolean(), archived: v.boolean(),
    archived_by_import: v.optional(v.boolean()),
    responsible_id: v.optional(v.id("users")),
    current_start: v.optional(v.string()), current_finish: v.optional(v.string()),
    actual_start: v.optional(v.string()), actual_finish: v.optional(v.string()),
    progress_as_of: v.optional(v.string()),
    forecast_finish: v.optional(v.string()), requires_review: v.boolean(),
    accepted_at: v.optional(v.number()), accepted_by: v.optional(v.id("users")),
    review_incident: v.optional(v.string()), dates_need_review: v.optional(v.boolean()),
  }).index("by_proyecto", ["proyecto"]).index("by_detalle", ["detalle_id"]),
  programa_obra_dependencies: defineTable({
    proyecto: v.id("desarrollos"), predecessor_id: v.id("programa_obra_activities"),
    successor_id: v.id("programa_obra_activities"),
    kind: v.union(v.literal("FS"), v.literal("SS"), v.literal("FF")),
    lag_days: v.number(), lag_unit: v.union(v.literal("working"), v.literal("natural")),
  }).index("by_proyecto", ["proyecto"]).index("by_successor", ["successor_id"]),
  programa_obra_requirements: defineTable({
    proyecto: v.id("desarrollos"), activity_id: v.id("programa_obra_activities"),
    description: v.string(), category: v.union(v.literal("materials"), v.literal("plans"), v.literal("permits"), v.literal("equipment"), v.literal("crew"), v.literal("technical")),
    stage: v.union(v.literal("start"), v.literal("finish")), blocking: v.boolean(), resolved: v.boolean(),
    responsible_id: v.id("users"), due_date: v.string(), evidence: v.optional(v.string()),
    source_type: v.optional(v.union(v.literal("requisicion"), v.literal("rfi"), v.literal("plano"), v.literal("documento"))),
    source_id: v.optional(v.string()), resolved_by: v.optional(v.id("users")), resolved_at: v.optional(v.number()),
  }).index("by_proyecto", ["proyecto"]).index("by_activity", ["activity_id"]),
  programa_obra_exceptions: defineTable({
    proyecto: v.id("desarrollos"), activity_id: v.id("programa_obra_activities"),
    old_progress: v.number(), progress: v.number(), execution_date: v.optional(v.string()),
    actual_start: v.optional(v.string()), actual_finish: v.optional(v.string()),
    reason: v.string(), blockers_json: v.string(), version: v.number(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    requested_by: v.id("users"), requested_at: v.number(),
    decided_by: v.optional(v.id("users")), decided_at: v.optional(v.number()), decision_reason: v.optional(v.string()),
  }).index("by_proyecto", ["proyecto"]),
  programa_obra_events: defineTable({
    proyecto: v.id("desarrollos"), activity_id: v.optional(v.id("programa_obra_activities")),
    type: v.string(), actor_id: v.id("users"), actor_name: v.string(),
    created_at: v.number(), execution_date: v.optional(v.string()), reason: v.string(), payload_json: v.string(),
  }).index("by_proyecto", ["proyecto"]).index("by_activity", ["activity_id"]),
  programa_obra_revisions: defineTable({
    proyecto: v.id("desarrollos"), kind: v.union(v.literal("baseline"), v.literal("reschedule"), v.literal("import")),
    actor_id: v.id("users"), created_at: v.number(), reason: v.string(), version: v.number(), snapshot_json: v.string(),
    import_attempt_id: v.optional(v.id("programa_obra_import_attempts")),
  })
    .index("by_proyecto_kind", ["proyecto", "kind"]),
  programa_obra_import_attempts: defineTable({
    proyecto: v.id("desarrollos"), request_id: v.string(),
    source: v.optional(programImportSourceValidator), size: v.optional(v.number()), content_type: v.optional(v.string()),
    storage_id: v.optional(v.id("_storage")), confirmation_hash: v.optional(v.string()),
    row_count: v.optional(v.number()),
    status: v.union(v.literal("processing"), v.literal("completed"), v.literal("unchanged"), v.literal("failed"), v.literal("legacy")),
    imported_by: v.id("users"), imported_by_name: v.string(), created_at: v.number(), completed_at: v.optional(v.number()),
    result: v.optional(programImportResultValidator), error: v.optional(v.string()),
    revision_id: v.optional(v.id("programa_obra_revisions")),
  }).index("by_proyecto_created", ["proyecto", "created_at"])
    .index("by_proyecto_request", ["proyecto", "request_id"])
    .index("by_proyecto_hash", ["proyecto", "source.file_hash"]),
  programa_obra_import_reviews: defineTable({
    proyecto: v.id("desarrollos"), attempt_id: v.id("programa_obra_import_attempts"),
    kind: v.union(v.literal("confirmed"), v.literal("applied")), snapshot_json: v.string(),
  }).index("by_proyecto", ["proyecto"]).index("by_attempt_kind", ["attempt_id", "kind"]),
  programa_obra_import_items: defineTable({
    proyecto: v.id("desarrollos"), attempt_id: v.id("programa_obra_import_attempts"),
    target_key: v.string(), name: v.string(),
    kind: v.union(v.literal("row"), v.literal("activity_effect"), v.literal("archive_effect")),
    outcome: v.union(v.literal("created"), v.literal("updated"), v.literal("unchanged")),
    // An ordinal in the reviewed data is not a physical Excel row coordinate.
    review_index: v.optional(v.number()), row_json: v.optional(v.string()),
    before_json: v.optional(v.string()), after_json: v.string(),
    effect_reason: v.optional(v.string()), imported_at: v.number(),
  }).index("by_attempt", ["attempt_id"])
    .index("by_proyecto_target", ["proyecto", "target_key"]),
  programa_obra: defineTable({
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"), // Nivel 1 partida reference
    fecha_inicio: v.optional(v.string()), // Activity start date (DD/MM/YYYY)
    fecha_fin: v.optional(v.string()), // Activity end date (DD/MM/YYYY)
    anticipo_fecha: v.optional(v.string()), // Anticipo date
    anticipo_porcentaje: v.optional(v.number()), // Anticipo %
    suministro_fecha: v.optional(v.string()), // Material/equipment delivery date
    finiquito_fecha: v.optional(v.string()), // Finiquito date
    finiquito_porcentaje: v.optional(v.number()), // Finiquito %
    anticipo_recordatorio_dias: v.optional(v.number()),
    suministro_recordatorio_dias: v.optional(v.number()),
    finiquito_recordatorio_dias: v.optional(v.number()),
    peso: v.optional(v.number()), // Weight (0-100%)
    orden: v.optional(v.number()), // Row order from Excel upload
    archived: v.optional(v.boolean()),
  })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_proyecto_partida", { fields: ["proyecto", "partida_id"] }),

  // Manual decisions for matching program milestones with their operational evidence.
  programa_obra_hito_links: defineTable({
    proyecto: v.id("desarrollos"),
    programa_obra_id: v.id("programa_obra"),
    partida_id: v.id("partidas"),
    hito: v.union(
      v.literal("anticipo"),
      v.literal("suministro"),
      v.literal("finiquito")
    ),
    source_type: v.union(v.literal("transaccion"), v.literal("requisicion")),
    transaccion_id: v.optional(v.id("transacciones")),
    requisicion_id: v.optional(v.id("requisiciones")),
    decision: v.union(v.literal("confirmed"), v.literal("rejected")),
    decided_by_id: v.id("users"),
    decided_by_name: v.string(),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_programa_hito", { fields: ["programa_obra_id", "hito"] })
    .index("by_transaccion", { fields: ["transaccion_id"] })
    .index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_partida_id", { fields: ["partida_id"] }),
  
  // Programa de Obra - Ponderación (complexity weight) per familia/sub-partida
  programa_obra_ponderacion: defineTable({
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"), // The nivel 2 or nivel 3 partida
    parent_partida_nombre: v.string(), // Parent nivel 1 partida name
    peso: v.number(), // Weight (0-100%)
  })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_proyecto_parent", { fields: ["proyecto", "parent_partida_nombre"] }),
  
  // Programa de Obra - Detalle (child schedule items: familia nivel 2, subpartida nivel 3)
  programa_obra_detalle: defineTable({
    proyecto: v.id("desarrollos"),
    programa_obra_id: v.id("programa_obra"), // parent schedule record
    nivel: v.number(), // 2 (familia) or 3 (subpartida)
    partida: v.string(), // parent partida name (for lookups)
    familia: v.string(), // familia name
    subpartida: v.optional(v.string()), // only for nivel 3
    fecha_inicio: v.optional(v.string()), // DD/MM/YYYY
    fecha_fin: v.optional(v.string()),
    anticipo_fecha: v.optional(v.string()),
    anticipo_porcentaje: v.optional(v.number()),
    suministro_fecha: v.optional(v.string()),
    finiquito_fecha: v.optional(v.string()),
    finiquito_porcentaje: v.optional(v.number()),
    peso: v.optional(v.number()),
    avance_porcentaje: v.optional(v.number()), // Avance real % (0-100)
    actual_start: v.optional(v.string()),
    actual_finish: v.optional(v.string()),
    progress_as_of: v.optional(v.string()),
    orden: v.optional(v.number()), // Row order from Excel upload
    tiempo_extra_cantidad: v.optional(v.number()), // Extension amount
    tiempo_extra_unidad: v.optional(v.string()), // "dias" | "semanas" | "meses"
    archived: v.optional(v.boolean()),
  })
    .index("by_programa_obra", { fields: ["programa_obra_id"] })
    .index("by_proyecto_partida_familia", { fields: ["proyecto", "partida", "familia"] }),

  // Programa de Obra - Historial de cambios del avance real por familia
  programa_obra_avance_historial: defineTable({
    proyecto: v.id("desarrollos"),
    detalle_id: v.id("programa_obra_detalle"),
    partida: v.string(),
    familia: v.string(),
    old_value: v.optional(v.number()),
    new_value: v.number(),
    old_actual_start: v.optional(v.string()), actual_start: v.optional(v.string()),
    old_actual_finish: v.optional(v.string()), actual_finish: v.optional(v.string()),
    old_progress_as_of: v.optional(v.string()),
    changed_by_id: v.optional(v.id("users")),
    changed_by_name: v.optional(v.string()),
    created_at: v.number(),
    execution_date: v.optional(v.string()),
    reason: v.optional(v.string()),
  })
    .index("by_detalle", { fields: ["detalle_id"] })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] }),

  // Programa de Obra - Comentarios per partida/familia with date ranges
  programa_obra_comentarios: defineTable({
    proyecto: v.id("desarrollos"),
    // Reference: either a programa_obra (level 0) or programa_obra_detalle (level 1)
    parent_type: v.string(), // "partida" | "familia"
    parent_id: v.string(), // _id of programa_obra or programa_obra_detalle
    comentario: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(storedMentionValidator)),
    fecha_inicio: v.string(), // DD/MM/YYYY
    fecha_fin: v.string(), // DD/MM/YYYY
    created_by_id: v.optional(v.id("users")),
    created_by_name: v.optional(v.string()),
    created_at: v.number(),
    revision: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_parent", { fields: ["parent_type", "parent_id"] })
    .index("by_proyecto_parent", { fields: ["proyecto", "parent_type", "parent_id"] }),

  // Programa de Obra - Avance real per sub-partida (nivel 3)
  avance_real: defineTable({
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"), // Nivel 3 partida reference
    porcentaje: v.number(), // Avance real % (0-100)
    fecha: v.optional(v.string()), // Date of the avance entry
    updated_at: v.number(), // Timestamp
  })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_proyecto_partida", { fields: ["proyecto", "partida_id"] }),

  // Autorizaciones de Obra - Section records (licencia, poliza, plan_seguridad, tramites)
};
