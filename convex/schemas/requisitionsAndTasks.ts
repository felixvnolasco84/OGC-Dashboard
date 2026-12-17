import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";
import { taskEmailDeliveryStatusValidator } from "../dataHygiene";
import { storedMentionValidator } from "./mentions";
import { draftFields } from "../mcpRequisitionInputs";

export const requisitionsAndTasksTables = {
  requisiciones: defineTable({
    proyecto: v.id("desarrollos"),
    folio: v.optional(v.string()),
    folio_normalizado: v.optional(v.string()),
    tipo: v.string(), // "material" | "equipo" | "estimacion"
    solicitante_id: v.id("users"),
    solicitante_nombre: v.string(), // Cached user name
    proveedor_id: v.optional(v.id("proveedores")),
    subcontratista_id: v.optional(v.id("subcontratistas")),
    partida_id: v.optional(v.id("partidas")),
    estimacion: v.optional(v.object({
      tipo: v.union(
        v.literal("anticipo"),
        v.literal("avance"),
        v.literal("deductiva"),
        v.literal("finiquito"),
      ),
      numero: v.number(),
      codigo: v.string(),
      periodo_inicio: v.optional(v.string()),
      periodo_fin: v.optional(v.string()),
      importe_bruto_sin_iva: v.number(),
      amortizacion_porcentaje: v.number(),
      amortizacion_monto: v.number(),
      fondo_garantia_porcentaje: v.number(),
      fondo_garantia_monto: v.number(),
      devolucion_fg_monto: v.optional(v.number()),
      deductivas_monto: v.number(),
      deductivas_concepto: v.optional(v.string()),
      subtotal: v.number(),
      iva_tipo: v.union(v.literal("16"), v.literal("8"), v.literal("exento")),
      iva_porcentaje: v.number(),
      iva_monto: v.number(),
      retencion_iva_monto: v.optional(v.number()),
      retencion_isr_monto: v.optional(v.number()),
      neto_a_pagar: v.number(),
      amortizacion_ajustada_por_id: v.optional(v.id("users")),
      amortizacion_ajustada_por_nombre: v.optional(v.string()),
      amortizacion_ajuste_nota: v.optional(v.string()),
      excede_contrato: v.optional(v.boolean()),
      excede_presupuesto: v.optional(v.boolean()),
    })),
    fecha_solicitud: v.string(), // DD/MM/YYYY - When submitted
    fecha_entrega: v.optional(v.string()), // DD/MM/YYYY - Requested delivery date
    descripcion: v.optional(v.string()), // Comments/notes
    status: v.string(), // En proceso, Pagado, Cancelado (payment status)
    status_entrega: v.optional(v.string()), // Pendiente, Parcial, Completo (delivery status)
    pago_confirmado: v.optional(v.object({ beneficiario: v.string(), importe: v.number() })),
    recibido_por_nombre: v.optional(v.string()),
    // Review / approval workflow
    status_revision: v.optional(v.string()), // "Pendiente de revisión" | "Aprobada" | "Parcialmente Aprobada" | "Rechazada"
    nota_revision: v.optional(v.string()), // Required note for partial/reject
    nota_revision_mentioned_users: v.optional(v.array(storedMentionValidator)),
    revisado_por_id: v.optional(v.id("users")),
    revisado_por_nombre: v.optional(v.string()),
    revisado_at: v.optional(v.number()),
    pago_obra: v.optional(v.object({
      importe: v.number(),
      motivo: v.string(),
      solicitado_por_id: v.id("users"),
      solicitado_por_nombre: v.string(),
      solicitado_at: v.number(),
      estado: v.union(v.literal("pendiente"), v.literal("pagado"), v.literal("cancelada")),
    })),
    // Metadata
    created_at: v.number(),
    updated_at: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_folio", ["folio"])
    .index("by_proyecto_folio_normalizado", ["proyecto", "folio_normalizado"])
    .index("by_proyecto_folio", ["proyecto", "folio"])
    .index("by_proveedor", { fields: ["proveedor_id"] })
    .index("by_subcontratista", ["subcontratista_id"])
    .index("by_proyecto_partida", ["proyecto", "partida_id"])
    .index("by_solicitante", { fields: ["solicitante_id"] })
    .index("by_status", { fields: ["status"] })
    .index("by_proyecto_status", { fields: ["proyecto", "status"] })
    .index("by_proyecto_status_entrega", { fields: ["proyecto", "status_entrega"] })
    .index("by_proyecto_status_revision", { fields: ["proyecto", "status_revision"] })
    .index("by_proyecto_created", ["proyecto", "created_at"])
    .index("by_proyecto_pago_created", ["proyecto", "status", "created_at"])
    .index("by_proyecto_revision_created", ["proyecto", "status_revision", "created_at"])
    .index("by_proyecto_entrega_created", ["proyecto", "status_entrega", "created_at"])
    .index("by_proyecto_solicitante_created", ["proyecto", "solicitante_id", "created_at"]),

  mcp_requisition_drafts: defineTable({
    actor: v.id("users"),
    clientId: v.string(),
    projectId: v.id("desarrollos"),
    proofHash: v.string(),
    expiresAt: v.number(),
    form: v.optional(v.object(draftFields)),
    preview: v.optional(v.string()),
    createdRequisition: v.optional(v.id("requisiciones")),
    folio: v.optional(v.string()),
    fingerprint: v.optional(v.string()),
    estado: v.optional(v.union(v.literal("pendiente"), v.literal("sustituido"), v.literal("descartado"),
      v.literal("confirmado"), v.literal("repeticion"))),
    confirmadoAt: v.optional(v.number()),
    previo: v.optional(v.object({ requisicion_id: v.id("requisiciones"), folio: v.string() })),
  }).index("by_actor", ["actor"])
    .index("by_fingerprint_estado", ["actor", "clientId", "projectId", "fingerprint", "estado", "confirmadoAt"]),
  
  requisicion_folio_sequences: defineTable({
    proyecto: v.id("desarrollos"),
    prefix: v.string(),
    last_number: v.number(),
  }).index("by_proyecto", ["proyecto"])
    .index("by_prefix", ["prefix"]),

  // Requisicion line items - Materials/equipment requested
  requisicion_items: defineTable({
    requisicion_id: v.id("requisiciones"),
    partida_id: v.id("partidas"), // Level 1 reference (required)
    familia: v.string(), // Level 2 name (required)
    sub_partida: v.optional(v.string()), // Level 3 name or custom text
    cantidad: v.number(),
    unidad: v.string(), // Editable unit (defaults from budget)
    monto: v.optional(v.number()), // Optional estimated amount
    // Review fields
    status_revision: v.optional(v.string()), // "pendiente" | "aprobado" | "rechazado"
    cantidad_aprobada: v.optional(v.number()), // Approved qty (may differ from cantidad)
    nota_item: v.optional(v.string()), // Optional per-item reviewer note
  }).index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_partida", { fields: ["partida_id"] }),
  
  // Requisicion documents - Attached support files
  requisicion_documentos: defineTable({
    requisicion_id: v.id("requisiciones"),
    proyecto: v.id("desarrollos"),
    categoria: v.optional(v.string()),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
    uploaded_at: v.number(),
    uploaded_by_id: v.id("users"),
    uploaded_by_name: v.string(),
  }).index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_storage_id", { fields: ["storage_id"] }),
  
  // Requisicion history - Tracks all changes to requisiciones
  requisicion_history: defineTable({
    proyecto: v.id("desarrollos"),
    requisicion_id: v.id("requisiciones"),
    action: v.string(), // "created" | "updated" | "status_changed" | "status_entrega_changed" | "cancelled" | "deleted" | "document_added" | "document_removed"
    field_changed: v.optional(v.string()), // Which field changed (for updates)
    old_value: v.optional(v.string()), // Previous value (JSON stringified)
    new_value: v.optional(v.string()), // New value (JSON stringified)
    comentario: v.optional(v.string()),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(storedMentionValidator)),
    documento_ids: v.optional(v.array(v.id("requisicion_documentos"))),
    changed_by_id: v.id("users"),
    changed_by_name: v.string(),
    created_at: v.number(),
  })
    .index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_changed_by", { fields: ["changed_by_id"] }),
  
  // Requisicion read status - Tracks when users last viewed requisicion changes per project
  requisicion_read_status: defineTable({
    user_id: v.id("users"),
    proyecto: v.id("desarrollos"),
    last_read_at: v.number(), // Timestamp of last viewed
  }).index("by_user_proyecto", { fields: ["user_id", "proyecto"] }),

  // Requisicion comments - Collaborative comment thread separate from state history
  requisicion_comments: defineTable({
    requisicion_id: v.id("requisiciones"),
    proyecto: v.id("desarrollos"),
    user_id: v.id("users"),
    user_name: v.string(),
    comment: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(storedMentionValidator)),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
    revision: v.optional(v.number()), // Legacy comments start at revision 1
  }).index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_user", { fields: ["user_id"] }),

  // Notification events - Parent record for system notifications
  notification_events: defineTable({
    proyecto: v.id("desarrollos"),
    requisicion_id: v.optional(v.id("requisiciones")),
    type: v.string(),
    subject: v.string(),
    message: v.optional(v.string()),
    actor_id: v.id("users"),
    actor_name: v.string(),
    channel: v.string(),
    status: v.string(), // pending, sent, partial, failed, no_recipients
    recipient_count: v.number(),
    sent_count: v.number(),
    failed_count: v.number(),
    created_at: v.number(),
    sent_at: v.optional(v.number()),
    source_history_id: v.optional(v.id("requisicion_history")),
    whatsapp_result: v.optional(v.string()),
  })
    .index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_actor", { fields: ["actor_id"] })
    .index("by_status", { fields: ["status"] })
    .index("by_source_channel", ["source_history_id", "channel"]),

  // Notification deliveries - One row per recipient and channel
  notification_deliveries: defineTable({
    notification_event_id: v.id("notification_events"),
    proyecto: v.id("desarrollos"),
    requisicion_id: v.optional(v.id("requisiciones")),
    recipient_user_id: v.optional(v.id("users")),
    recipient_name: v.string(),
    recipient_email: v.string(),
    channel: v.string(), // email, in_app, sms, whatsapp, etc.
    recipient_phone: v.optional(v.string()),
    attempt_count: v.optional(v.number()),
    attempt_token: v.optional(v.string()),
    next_attempt_at: v.optional(v.number()),
    queued_at: v.optional(v.number()),
    claimed_at: v.optional(v.number()),
    accepted_at: v.optional(v.number()),
    delivered_at: v.optional(v.number()),
    provider_read_at: v.optional(v.number()),
    provider_error: v.optional(v.string()),
    status: v.string(), // pending, sent, failed, read
    provider_message_id: v.optional(v.string()),
    error: v.optional(v.string()),
    created_at: v.number(),
    sent_at: v.optional(v.number()),
    read_at: v.optional(v.number()),
  }).index("by_event", { fields: ["notification_event_id"] })
    .index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_recipient_proyecto_channel_status", { fields: ["recipient_user_id", "proyecto", "channel", "status"] })
    .index("by_recipient_channel_created", { fields: ["recipient_user_id", "channel", "created_at"] })
    .index("by_status", { fields: ["status"] })
    .index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_provider_message", ["provider_message_id"]),

  // Receipts may arrive before Make returns the provider message ID.
  whatsapp_receipts: defineTable({
    provider_message_id: v.string(), phone: v.string(), status: v.string(),
    occurred_at: v.number(), error: v.optional(v.string()), expires_at: v.number(),
  }).index("by_message", ["provider_message_id"]).index("by_expiry", ["expires_at"]),

  // Tareas - Project task assignment and follow-up
  tareas: defineTable({
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    tipo: v.optional(v.union(v.literal("tarea"), v.literal("minuta"))),
    origen: v.optional(v.union(v.literal("usuario"), v.literal("sistema"))),
    week_start: v.optional(v.string()),
    parent_task: v.optional(v.id("tareas")),
    position: v.optional(v.number()),
    titulo: v.string(),
    descripcion: v.optional(v.string()),
    asignados: v.array(v.id("users")),
    partidas: v.optional(v.array(v.id("partidas"))),
    created_by_id: v.optional(v.id("users")),
    created_by_name: v.string(),
    status: v.string(), // Pendiente, En progreso, Bloqueada, Completada, Cancelada
    prioridad: v.string(), // Baja, Media, Alta, Urgente
    fecha_limite: v.optional(v.string()), // YYYY-MM-DD
    categoria: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
    completed_at: v.optional(v.number()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_organization", { fields: ["organization_id"] })
    .index("by_organization_week_tipo", { fields: ["organization_id", "week_start", "tipo"] })
    .index("by_parent_task", { fields: ["parent_task"] })
    .index("by_status_fecha_limite", { fields: ["status", "fecha_limite"] })
    .index("by_created_by", { fields: ["created_by_id"] }),

  tarea_comments: defineTable({
    tarea_id: v.id("tareas"),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    user_id: v.id("users"),
    user_name: v.string(),
    comment: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(storedMentionValidator)),
    created_at: v.number(),
    updated_at: v.optional(v.number()),
    revision: v.optional(v.number()), // Legacy comments start at revision 1
  }).index("by_tarea", { fields: ["tarea_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_organization", { fields: ["organization_id"] })
    .index("by_user", { fields: ["user_id"] }),

  tarea_history: defineTable({
    tarea_id: v.id("tareas"),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    action: v.string(),
    field_changed: v.optional(v.string()),
    old_value: v.optional(v.string()),
    new_value: v.optional(v.string()),
    source_comment_id: v.optional(v.id("tarea_comments")),
    changed_by_id: v.optional(v.id("users")),
    changed_by_name: v.string(),
    created_at: v.number(),
  }).index("by_tarea", { fields: ["tarea_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_organization", { fields: ["organization_id"] })
    .index("by_changed_by", { fields: ["changed_by_id"] }),

  tarea_read_status: defineTable({
    user_id: v.id("users"),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    last_read_at: v.number(),
  }).index("by_user_proyecto", { fields: ["user_id", "proyecto"] })
    .index("by_user_organization", { fields: ["user_id", "organization_id"] }),

  tarea_notification_reads: defineTable({
    user_id: v.id("users"),
    tarea_history_id: v.id("tarea_history"),
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    read_at: v.number(),
  }).index("by_user_history", { fields: ["user_id", "tarea_history_id"] })
    .index("by_user_proyecto", { fields: ["user_id", "proyecto"] })
    .index("by_user_organization", { fields: ["user_id", "organization_id"] }),

  task_email_deliveries: defineTable({
    tarea_id: v.id("tareas"),
    type: v.string(),
    recipient_user_id: v.id("users"),
    recipient_email: v.string(),
    actor_id: v.optional(v.id("users")),
    subject: v.string(),
    status: taskEmailDeliveryStatusValidator, // sending, sent, failed
    dedupe_key: v.string(),
    attempt_count: v.number(),
    provider_message_id: v.optional(v.string()),
    error: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
    sent_at: v.optional(v.number()),
  }).index("by_task", { fields: ["tarea_id"] })
    .index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_status", { fields: ["status"] })
    .index("by_dedupe_key", { fields: ["dedupe_key"] }),

  // RFIs - Formal requests for information
  rfis: defineTable({
    proyecto: v.id("desarrollos"),
    number: v.number(),
    prefix: v.string(),
    revision_number: v.number(),
    previous_revision_id: v.optional(v.id("rfis")),
    subject: v.string(),
    background: v.optional(v.string()),
    question: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("pending_manager_review"),
      v.literal("open"),
      v.literal("closed"),
    ),
    creator_id: v.id("users"),
    received_from_id: v.optional(v.id("users")),
    rfi_manager_id: v.optional(v.id("users")),
    assignee_ids: v.array(v.id("users")),
    required_assignee_ids: v.array(v.id("users")),
    distribution_user_ids: v.array(v.id("users")),
    due_date: v.optional(v.string()),
    location: v.optional(v.string()),
    drawing_number: v.optional(v.string()),
    spec_section: v.optional(v.string()),
    partida_id: v.optional(v.id("partidas")),
    familia: v.optional(v.string()),
    sub_partida: v.optional(v.string()),
    project_stage: v.optional(v.string()),
    cost_impact: v.union(
      v.literal("yes"),
      v.literal("unknown"),
      v.literal("no"),
      v.literal("na"),
    ),
    cost_impact_amount: v.optional(v.number()),
    schedule_impact: v.union(
      v.literal("yes"),
      v.literal("unknown"),
      v.literal("no"),
      v.literal("na"),
    ),
    schedule_impact_days: v.optional(v.number()),
    is_private: v.boolean(),
    created_at: v.number(),
    updated_at: v.number(),
    opened_at: v.optional(v.number()),
    closed_at: v.optional(v.number()),
  })
    .index("by_proyecto_number", { fields: ["proyecto", "number", "revision_number"] })
    .index("by_proyecto_status", { fields: ["proyecto", "status"] })
    .index("by_status_due_date", { fields: ["status", "due_date"] })
    .index("by_previous_revision", { fields: ["previous_revision_id"] })
    .index("by_manager", { fields: ["rfi_manager_id"] })
    .index("by_due_date", { fields: ["due_date"] })
    .index("by_partida_id", { fields: ["partida_id"] }),

  rfi_number_sequences: defineTable({
    proyecto: v.id("desarrollos"),
    last_number: v.number(),
    updated_at: v.number(),
  }).index("by_proyecto", { fields: ["proyecto"] }),

  rfi_responses: defineTable({
    rfi_id: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    author_id: v.id("users"),
    author_name: v.string(),
    body: v.string(),
    mentioned_user_ids: v.optional(v.array(v.id("users"))),
    mentioned_users: v.optional(v.array(storedMentionValidator)),
    is_official: v.boolean(),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_rfi_official", { fields: ["rfi_id", "is_official"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_author", { fields: ["author_id"] }),

  rfi_attachments: defineTable({
    rfi_id: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    response_id: v.optional(v.id("rfi_responses")),
    history_id: v.optional(v.id("rfi_history")),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
    uploaded_by_id: v.id("users"),
    uploaded_at: v.number(),
  }).index("by_rfi", { fields: ["rfi_id"] })
    .index("by_response", { fields: ["response_id"] })
    .index("by_history", { fields: ["history_id"] })
    .index("by_proyecto", { fields: ["proyecto"] }),

  rfi_history: defineTable({
    rfi_id: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    action: v.string(),
    field_changed: v.optional(v.string()),
    old_value: v.optional(v.string()),
    new_value: v.optional(v.string()),
    actor_id: v.id("users"),
    actor_name: v.string(),
    created_at: v.number(),
  }).index("by_rfi", { fields: ["rfi_id"] })
    .index("by_proyecto", { fields: ["proyecto"] })
    .index("by_actor", { fields: ["actor_id"] }),

  rfi_read_status: defineTable({
    rfi_id: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    user_id: v.id("users"),
    last_read_at: v.number(),
  }).index("by_rfi_user", { fields: ["rfi_id", "user_id"] })
    .index("by_user_proyecto", { fields: ["user_id", "proyecto"] }),

  in_app_notifications: defineTable({
    module: v.union(v.literal("rfis"), v.literal("planos")),
    event_type: v.string(),
    proyecto: v.id("desarrollos"),
    source_entity_id: v.string(),
    source_item_id: v.optional(v.string()),
    source_sub_id: v.optional(v.string()),
    target_title: v.string(),
    title: v.string(),
    excerpt: v.optional(v.string()),
    recipient_user_id: v.id("users"),
    actor_id: v.optional(v.id("users")),
    actor_name: v.string(),
    dedupe_key: v.optional(v.string()),
    created_at: v.number(),
    read_at: v.optional(v.number()),
  })
    .index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_recipient_project", { fields: ["recipient_user_id", "proyecto"] })
    .index("by_recipient_read", { fields: ["recipient_user_id", "read_at"] })
    .index("by_recipient_project_read", { fields: ["recipient_user_id", "proyecto", "read_at"] })
    .index("by_recipient_entity", { fields: ["recipient_user_id", "module", "source_entity_id"] })
    .index("by_source_entity", { fields: ["module", "source_entity_id"] })
    .index("by_dedupe_key", { fields: ["dedupe_key"] }),

  rfi_email_deliveries: defineTable({
    rfi_id: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    type: v.string(),
    recipient_user_id: v.id("users"),
    recipient_email: v.string(),
    actor_id: v.optional(v.id("users")),
    subject: v.string(),
    status: taskEmailDeliveryStatusValidator,
    dedupe_key: v.string(),
    attempt_count: v.number(),
    provider_message_id: v.optional(v.string()),
    error: v.optional(v.string()),
    created_at: v.number(),
    updated_at: v.number(),
    sent_at: v.optional(v.number()),
  })
    .index("by_rfi", { fields: ["rfi_id"] })
    .index("by_recipient", { fields: ["recipient_user_id"] })
    .index("by_status", { fields: ["status"] })
    .index("by_dedupe_key", { fields: ["dedupe_key"] }),

  // Planos arquitectónicos, anotaciones, conversaciones y menciones por proyecto.
};
