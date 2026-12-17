import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";
import {
  reportArtifactStatusValidator,
  reportDeliveryStatusValidator,
  reportRunStatusValidator,
} from "../dataHygiene";
import {
  assistantAnswerValidator,
  assistantReferenceValidator,
} from "../assistantTypes";

export const contractorsReportsAndAssistantTables = {
  autorizaciones_obra: defineTable({
    proyecto: v.id("desarrollos"),
    seccion: v.string(), // "licencia" | "poliza" | "plan_seguridad" | "tramites"
    status_manual: v.optional(v.string()), // "activo" | "inactivo"
    responsable_id: v.optional(v.id("users")),
    // Licencia fields
    numero_licencia: v.optional(v.string()),
    fecha_emision: v.optional(v.string()), // DD/MM/YYYY
    fecha_vencimiento: v.optional(v.string()), // DD/MM/YYYY
    // Póliza fields
    suma_asegurada: v.optional(v.number()),
    vigencia: v.optional(v.string()), // DD/MM/YYYY
    // Document attachment (single file per section)
    documento_storage_id: v.optional(v.id("_storage")),
    documento_nombre: v.optional(v.string()),
    documento_size: v.optional(v.number()),
    documento_type: v.optional(v.string()),
    documento_uploaded_at: v.optional(v.number()),
  }).index("by_proyecto_seccion", { fields: ["proyecto", "seccion"] }),

  // Autorizaciones de Obra - Trámites (CFE / agua potable items)
  autorizaciones_obra_tramites: defineTable({
    proyecto: v.id("desarrollos"),
    autorizacion_id: v.id("autorizaciones_obra"), // parent tramites section
    servicio: v.string(), // Free text (e.g., "CFE", "OOMSPAAS")
    tramite: v.string(), // Free text (e.g., "Solicitud de suministro")
    estado: v.string(), // "Pendiente" | "Activo"
    // Comprobante attachment
    documento_storage_id: v.optional(v.id("_storage")),
    documento_nombre: v.optional(v.string()),
    documento_size: v.optional(v.number()),
    documento_type: v.optional(v.string()),
    documento_uploaded_at: v.optional(v.number()),
  }).index("by_autorizacion", { fields: ["autorizacion_id"] })
    .index("by_proyecto", { fields: ["proyecto"] }),

  // Autorizaciones de Obra - File replacement history
  autorizaciones_obra_historial: defineTable({
    proyecto: v.id("desarrollos"),
    parent_type: v.string(), // "autorizacion" | "tramite"
    parent_id: v.string(), // _id of autorizaciones_obra or autorizaciones_obra_tramites
    documento_storage_id: v.id("_storage"),
    documento_nombre: v.string(),
    documento_size: v.number(),
    documento_type: v.string(),
    replaced_at: v.number(),
    replaced_by_id: v.optional(v.id("users")),
    replaced_by_name: v.optional(v.string()),
  }).index("by_parent", { fields: ["parent_type", "parent_id"] })
    .index("by_proyecto", { fields: ["proyecto"] }),

  // Contratistas Generales - Main contractors per project (for IMSS/SIROC future use)
  contratistas_generales: defineTable({
    proyecto: v.id("desarrollos"),
    nombre: v.string(), // Company name (e.g., "OGC DEVELOPMENTS SA DE CV")
    responsable_id: v.optional(v.id("users")),
    status_manual: v.optional(v.string()), // "activo" | "inactivo"
    // Contrato (for future IMSS tab)
    contrato_storage_id: v.optional(v.id("_storage")),
    contrato_nombre: v.optional(v.string()),
    contrato_size: v.optional(v.number()),
    contrato_type: v.optional(v.string()),
    contrato_uploaded_at: v.optional(v.number()),
    // SIROC document
    siroc_numero: v.optional(v.string()), // e.g., "C1049546"
    siroc_storage_id: v.optional(v.id("_storage")),
    siroc_nombre: v.optional(v.string()),
    siroc_size: v.optional(v.number()),
    siroc_type: v.optional(v.string()),
    siroc_uploaded_at: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] }),

  // Subcontratistas - Sub-contractors & formalized contracts/OTs linked to a project
  subcontratistas: defineTable({
    proyecto: v.id("desarrollos"),
    contratista_general_id: v.optional(v.id("contratistas_generales")),
    proveedor_id: v.optional(v.id("proveedores")),
    tipo_documento: v.optional(v.union(v.literal("contrato"), v.literal("orden_trabajo"))),
    numero_contrato: v.optional(v.string()),
    nombre: v.string(), // Person/company name
    partida_id: v.optional(v.id("partidas")), // Nivel 1 partida reference
    partida_nombre: v.optional(v.string()), // Denormalized for display
    monto: v.optional(v.number()), // Monto contratado sin IVA
    iva_tipo: v.optional(v.union(v.literal("16"), v.literal("8"), v.literal("exento"))),
    iva_porcentaje: v.optional(v.number()),
    anticipo_porcentaje: v.optional(v.number()),
    anticipo_monto: v.optional(v.number()), // Anticipo sin IVA
    fondo_garantia_porcentaje: v.optional(v.number()),
    retencion_iva_porcentaje: v.optional(v.number()),
    retencion_isr_porcentaje: v.optional(v.number()),
    fecha_inicio: v.optional(v.string()),
    fecha_termino: v.optional(v.string()),
    periodo_estimacion: v.optional(
      v.union(
        v.literal("semanal"),
        v.literal("quincenal"),
        v.literal("mensual"),
        v.literal("por_avance"),
      ),
    ),
    notas: v.optional(v.string()),
    // Initial carry-over for contracts already in progress
    tiene_estimaciones_previas: v.optional(v.boolean()),
    estimaciones_previas_count: v.optional(v.number()),
    estimado_previo_sin_iva: v.optional(v.number()),
    anticipo_previo_amortizado: v.optional(v.number()),
    fg_previo_retenido: v.optional(v.number()),
    pagado_previo_con_iva: v.optional(v.number()),
    status_manual: v.optional(v.string()), // "activo" | "inactivo"
    // Presupuesto file
    presupuesto_storage_id: v.optional(v.id("_storage")),
    presupuesto_nombre: v.optional(v.string()),
    presupuesto_size: v.optional(v.number()),
    presupuesto_type: v.optional(v.string()),
    presupuesto_uploaded_at: v.optional(v.number()),
    // Contrato file
    contrato_storage_id: v.optional(v.id("_storage")),
    contrato_nombre: v.optional(v.string()),
    contrato_size: v.optional(v.number()),
    contrato_type: v.optional(v.string()),
    contrato_uploaded_at: v.optional(v.number()),
    // Catálogo de conceptos (Excel - Fase 2)
    catalogo_storage_id: v.optional(v.id("_storage")),
    catalogo_nombre: v.optional(v.string()),
    catalogo_size: v.optional(v.number()),
    catalogo_type: v.optional(v.string()),
    catalogo_uploaded_at: v.optional(v.number()),
    // SIROC document
    siroc_numero: v.optional(v.string()), // e.g., "A5653203"
    siroc_storage_id: v.optional(v.id("_storage")),
    siroc_nombre: v.optional(v.string()),
    siroc_size: v.optional(v.number()),
    siroc_type: v.optional(v.string()),
    siroc_uploaded_at: v.optional(v.number()),
    created_at: v.optional(v.number()),
    updated_at: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_contratista_general", { fields: ["contratista_general_id"] })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_proveedor", { fields: ["proveedor_id"] }),

  // Órdenes de cambio / adendas sobre contratos de subcontratistas
  contrato_ordenes_cambio: defineTable({
    proyecto: v.id("desarrollos"),
    subcontratista_id: v.id("subcontratistas"),
    numero: v.number(),
    codigo: v.string(),
    titulo: v.string(),
    descripcion: v.optional(v.string()),
    monto_sin_iva: v.number(), // Positivo (aditiva) o negativo (deductiva contractual)
    status: v.union(v.literal("pendiente"), v.literal("aprobada"), v.literal("rechazada")),
    documento_storage_id: v.optional(v.id("_storage")),
    documento_nombre: v.optional(v.string()),
    documento_size: v.optional(v.number()),
    documento_type: v.optional(v.string()),
    creado_por_id: v.id("users"),
    creado_por_name: v.string(),
    revisado_por_id: v.optional(v.id("users")),
    revisado_por_name: v.optional(v.string()),
    revisado_at: v.optional(v.number()),
    nota_revision: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_subcontratista", { fields: ["subcontratista_id"] })
    .index("by_proyecto", { fields: ["proyecto"] }),

  // IMSS configuration per project (manual input)
  imss_configuracion: defineTable({
    proyecto: v.id("desarrollos"),
    costo_total_imss: v.number(), // Base total registrada ante IMSS
  }).index("by_proyecto", { fields: ["proyecto"] }),

  // IMSS pagos de cuota (simplified payment model)
  imss_pagos_cuota: defineTable({
    proyecto: v.id("desarrollos"),
    parent_type: v.string(), // "contratista_general" | "subcontratista"
    parent_id: v.string(), // _id of contratista_general or subcontratista
    cuota_tipo: v.optional(v.string()), // "Mano de Obra" | "Material"
    monto: v.number(),
    // Comprobante file
    comprobante_storage_id: v.optional(v.id("_storage")),
    comprobante_nombre: v.optional(v.string()),
    comprobante_size: v.optional(v.number()),
    comprobante_type: v.optional(v.string()),
    comprobante_uploaded_at: v.optional(v.number()),
    // Soporte file
    soporte_storage_id: v.optional(v.id("_storage")),
    soporte_nombre: v.optional(v.string()),
    soporte_size: v.optional(v.number()),
    soporte_type: v.optional(v.string()),
    soporte_uploaded_at: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_parent", { fields: ["parent_type", "parent_id"] }),

  // Programaciones de reportes financieros por proyecto. Los destinatarios
  // siempre son usuarios de la plataforma; no se admiten correos externos.
  report_subscriptions: defineTable({
    proyecto: v.id("desarrollos"),
    owner_user_id: v.id("users"),
    frequency: v.string(),
    timezone: v.string(),
    local_hour: v.number(),
    local_minute: v.number(),
    day_of_week: v.optional(v.number()),
    day_of_month: v.optional(v.number()),
    sections: v.array(v.string()),
    recipient_user_ids: v.array(v.id("users")),
    active: v.boolean(),
    next_run_at: v.number(),
    lease_until: v.optional(v.number()),
    last_run_at: v.optional(v.number()),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_owner", { fields: ["owner_user_id"] })
    .index("by_active_next_run", { fields: ["active", "next_run_at"] }),

  report_runs: defineTable({
    proyecto: v.id("desarrollos"),
    subscription_id: v.optional(v.id("report_subscriptions")),
    requested_by_user_id: v.id("users"),
    source: v.string(),
    period_start: v.string(),
    period_end: v.string(),
    period_key: v.string(),
    subscription_period_key: v.optional(v.string()),
    sections: v.array(v.string()),
    status: reportRunStatusValidator,
    error: v.optional(v.string()),
    warning: v.optional(v.string()),
    started_at: v.optional(v.number()),
    completed_at: v.optional(v.number()),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_subscription", { fields: ["subscription_id"] })
    .index("by_subscription_period", { fields: ["subscription_period_key"] })
    .index("by_status", { fields: ["status"] }),

  report_artifacts: defineTable({
    proyecto: v.id("desarrollos"),
    run_id: v.id("report_runs"),
    visibility_profile: v.string(),
    storage_id: v.optional(v.id("_storage")),
    snapshot_storage_id: v.optional(v.id("_storage")),
    file_name: v.optional(v.string()),
    size: v.optional(v.number()),
    snapshot_json: v.string(),
    snapshot_hash: v.string(),
    insights_json: v.optional(v.string()),
    ai_provider: v.optional(v.string()),
    ai_model: v.optional(v.string()),
    ai_response_id: v.optional(v.string()),
    input_tokens: v.optional(v.number()),
    output_tokens: v.optional(v.number()),
    status: reportArtifactStatusValidator,
    error: v.optional(v.string()),
    created_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_run_profile", { fields: ["run_id", "visibility_profile"] }),

  report_deliveries: defineTable({
    proyecto: v.id("desarrollos"),
    run_id: v.id("report_runs"),
    artifact_id: v.optional(v.id("report_artifacts")),
    recipient_user_id: v.id("users"),
    recipient_email: v.string(),
    visibility_profile: v.string(),
    status: reportDeliveryStatusValidator,
    attempts: v.number(),
    idempotency_key: v.string(),
    provider_message_id: v.optional(v.string()),
    error: v.optional(v.string()),
    sent_at: v.optional(v.number()),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_run_recipient", { fields: ["run_id", "recipient_user_id"] }),

  assistant_conversations: defineTable({
    owner_user_id: v.id("users"),
    title: v.string(),
    project_ids: v.array(v.id("desarrollos")),
    created_at: v.number(),
    updated_at: v.number(),
    archived_at: v.optional(v.number()),
  }).index("by_owner_updated", { fields: ["owner_user_id", "updated_at"] })
    .index("by_owner_archived", { fields: ["owner_user_id", "archived_at"] }),

  assistant_messages: defineTable({
    conversation_id: v.id("assistant_conversations"),
    owner_user_id: v.id("users"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    references: v.array(assistantReferenceValidator),
    status: v.union(
      v.literal("pending"),
      v.literal("complete"),
      v.literal("failed"),
    ),
    client_request_id: v.optional(v.string()),
    reply_to_message_id: v.optional(v.id("assistant_messages")),
    answer: v.optional(assistantAnswerValidator),
    model: v.optional(v.string()),
    response_id: v.optional(v.string()),
    input_tokens: v.optional(v.number()),
    output_tokens: v.optional(v.number()),
    tool_names: v.optional(v.array(v.string())),
    duration_ms: v.optional(v.number()),
    error: v.optional(v.string()),
    error_code: v.optional(v.string()),
    created_at: v.number(),
  }).index("by_conversation_created", { fields: ["conversation_id", "created_at"] })
    .index("by_owner_request", { fields: ["owner_user_id", "client_request_id"] })
    .index("by_reply", { fields: ["reply_to_message_id"] }),
};
