import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";
import { feeConceptConfigValidator } from "../feeConceptValidators";
import { budgetFormValidator } from "../budgetImportRules";

export const coreBudgetTables = {
  users: defineTable({
    clerkId: v.string(), // Clerk user ID
    email: v.string(),
    name: v.string(),
    role: v.string(), // "admin", "user", "viewer", "contratista", "finance", "almacenista"
    organization_id: v.optional(v.string()),
    allowed_desarrollos: v.array(v.id("desarrollos")), // Projects user can access
    can_upload_control_documents: v.optional(v.boolean()),
    allowed_sales_projects: v.optional(v.array(v.id("sales_projects"))), // Sales projects user can access
    invitation_status: v.optional(v.string()), // pending, sent, accepted
    invited_at: v.optional(v.number()),
    invitation_url: v.optional(v.string()),
    invited_by: v.optional(v.id("users")),    
    created_at: v.number(),
    last_login: v.optional(v.number()),
    whatsapp_phone: v.optional(v.string()),
    whatsapp_enabled: v.optional(v.boolean()),
    whatsapp_consent_at: v.optional(v.number()),
    whatsapp_consent_by: v.optional(v.id("users")),
    whatsapp_opted_out_at: v.optional(v.number()),
  }).index("by_clerk_id", { fields: ["clerkId"] })
    .index("by_workspace_clerk", ["workspace_id", "clerkId"])
    .index("by_email", { fields: ["email"] })
    .index("by_organization", { fields: ["organization_id"] })
    .index("by_whatsapp_phone", ["whatsapp_phone"]),
  partidas: defineTable({
    nivel: v.number(),
    nombre: v.string(),
    familia: v.string(),
    sub_partida: v.string(),
    partida_nombre: v.optional(v.string()), // Reference to parent partida for nivel 2 & 3
    unidad: v.string(),
    cantidad: v.number(),
    precio_unitario: v.number(),        
    presupuesto_original: v.number(),
    presupuesto_aprobado: v.number(),
    pagado: v.number(),    
    por_gastar: v.optional(v.number()),    
    archivo_origen: v.string(),
    proyecto: v.optional(v.id("desarrollos")),
  })
    .index("by_proyecto", ["proyecto"])
    .index("by_nombre_proyecto", { fields: ["nombre", "proyecto"] })
    .index("by_nombre_familia_proyecto", { fields: ["nombre", "familia", "proyecto"] })
    .index("by_nivel_proyecto", { fields: ["nivel", "proyecto"] })
    .index("by_proyecto_nivel_nombre", { fields: ["proyecto", "nivel", "nombre"] })
    .index("by_proyecto_nivel_partida_familia", { fields: ["proyecto", "nivel", "partida_nombre", "familia"] })
    .index("by_familia", { fields: ["familia"] })
    .index("by_sub_partida", { fields: ["sub_partida"] }),
  desarrollos: defineTable({
    whatsapp_requisiciones_enabled: v.optional(v.boolean()),
    initial_budget_attempt_id: v.optional(v.id("budget_creation_attempts")),
    initial_budget_status: v.optional(v.union(v.literal("incomplete"), v.literal("completed"))),
    nombre: v.string(),
    descripcion: v.string(),
    image: v.string(),
    ubicacion: v.optional(v.string()),
    status: v.optional(v.string()), // Activo, Cancelado, Entregado
    fecha_creacion: v.optional(v.string()),
    indirectos_porcentaje: v.optional(v.number()),
    fee_concepts: v.optional(v.array(feeConceptConfigValidator)),
    indirectos_fecha_inicio: v.optional(v.string()),
    honorarios_porcentaje: v.optional(v.number()), // User-set percentage (e.g., 15 for 15%)
    honorarios_monto: v.optional(v.number()), // Calculated according to honorarios_modo
    honorarios_modo: v.optional(v.union(v.literal("automatico"), v.literal("transacciones"))),
    excluded_partidas_honorarios: v.optional(v.array(v.id("partidas"))),
    moneda_principal: v.optional(v.string()), // Primary currency for project (MXN, USD, EUR) - auto-updated from transactions
    moneda_counts: v.optional(v.array(v.object({ moneda: v.string(), count: v.number() }))),
    organization_id: v.optional(v.string()),
  }).index("by_organization", { fields: ["organization_id"] }),
  budget_creation_attempts: defineTable({
    request_id: v.string(), created_by: v.id("users"), created_by_name: v.string(), organization_id: v.optional(v.string()),
    form: budgetFormValidator, file_name: v.string(), file_hash: v.string(), size: v.number(), content_type: v.string(),
    storage_id: v.optional(v.id("_storage")), manifest_id: v.optional(v.id("_storage")), proyecto: v.optional(v.id("desarrollos")),
    status: v.union(v.literal("pending"), v.literal("processing"), v.literal("failed"), v.literal("completed")),
    row_cursor: v.number(), payment_cursor: v.number(), row_count: v.optional(v.number()), payment_count: v.optional(v.number()),
    partidas_created: v.number(), payments_created: v.number(), created_at: v.number(), updated_at: v.number(),
    error: v.optional(v.string()),
  }).index("by_user_request", ["created_by", "request_id"])
    .index("by_user_created", ["created_by", "created_at"])
    .index("by_organization_created", ["organization_id", "created_at"])
    .index("by_proyecto", ["proyecto"]),
  budget_creation_items: defineTable({
    attempt_id: v.id("budget_creation_attempts"), proyecto: v.id("desarrollos"), source_index: v.number(),
    payment_index: v.optional(v.number()), partida_id: v.id("partidas"), transaccion_id: v.optional(v.id("transacciones")),
    snapshot_json: v.string(),
  })
    .index("by_attempt_row", ["attempt_id", "source_index", "payment_index"])
    .index("by_partida_transaction", ["partida_id", "transaccion_id"])
    .index("by_transaction", ["transaccion_id"]),
  project_locations: defineTable({
    name: v.string(),
    order: v.number(),
    default_key: v.optional(v.string()),
  }).index("by_default_key", { fields: ["default_key"] }),
  sales_projects: defineTable({
    nombre: v.string(),
    descripcion: v.string(),
    image: v.string(),
    status: v.optional(v.string()), // Activo, Cancelado, Entregado
    fecha_creacion: v.optional(v.string()),
    comision_porcentaje: v.optional(v.number()), // Commission percentage for sales
    comision_monto: v.optional(v.number()), // Auto-calculated commission amount
    moneda_principal: v.optional(v.string()), // Primary currency for sales project (MXN, USD, EUR) - auto-updated from transactions
    moneda_counts: v.optional(v.array(v.object({ moneda: v.string(), count: v.number() }))),
    organization_id: v.optional(v.string()),
  }).index("by_organization", { fields: ["organization_id"] }),
  // Sales project line items (similar to partidas but for sales)
  sales_partidas: defineTable({
    nivel: v.number(),
    nombre: v.string(),
    familia: v.string(),
    sub_partida: v.string(),
    partida_nombre: v.optional(v.string()), // Reference to parent partida for nivel 2 & 3
    unidad: v.string(),
    cantidad: v.number(),
    precio_unitario: v.number(),        
    presupuesto_original: v.number(),
    presupuesto_aprobado: v.number(),
    pagado: v.number(),    
    por_gastar: v.optional(v.number()),
    avance: v.optional(v.number()), // Progress percentage (pagado / presupuesto_aprobado * 100)
    archivo_origen: v.string(),
    sales_proyecto: v.optional(v.id("sales_projects")),
  })
    .index("by_sales_proyecto", ["sales_proyecto"])
    .index("by_nombre_sales_proyecto", { fields: ["nombre", "sales_proyecto"] })
    .index("by_nombre_familia_sales_proyecto", { fields: ["nombre", "familia", "sales_proyecto"] })
    .index("by_nivel_sales_proyecto", { fields: ["nivel", "sales_proyecto"] })
    .index("by_sales_proyecto_nivel_nombre", { fields: ["sales_proyecto", "nivel", "nombre"] })
    .index("by_sales_proyecto_nivel_partida_familia", { fields: ["sales_proyecto", "nivel", "partida_nombre", "familia"] }),
  // Parent transaction that holds all payment details and documents
  transacciones: defineTable({
    proyecto: v.id("desarrollos"),
    proveedor_id: v.optional(v.id("proveedores")),
    proveedor: v.optional(v.string()),
    requisicion_id: v.optional(v.id("requisiciones")),
    subcontratista_id: v.optional(v.id("subcontratistas")),
    import_batch_id: v.optional(v.id("transaction_import_batches")),
    labor_import_id: v.optional(v.id("labor_payment_imports")),
    import_source_key: v.optional(v.string()),
    import_signature: v.optional(v.string()),
    monto_total: v.number(), // Total amount of all line items
    fecha: v.string(),
    tipo_pago: v.string(), // efectivo, transferencia, tarjeta, cheque
    moneda: v.string(), // MXN, USD, EUR
    tipo_cambio: v.string(),
    status: v.string(), // Pagado, Por pagar
    categoria: v.optional(v.string()), // anticipo, material, estimacion
    // Bank details (for non-cash payments)
    banco: v.optional(v.string()),
    tarjeta: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    payment_account_id: v.optional(v.id("payment_accounts")),
    numero_transferencia: v.optional(v.string()),
    // General description shared by all payments in this transaction.
    concepto_adicional: v.optional(v.string()),
    // Reference and documents
    codigo_referencia: v.optional(v.string()),
    factura: v.optional(v.string()),
    comprobante: v.optional(v.string()),
    presupuesto_archivo: v.optional(v.string()),
  }).index("by_proyecto", { fields: ["proyecto"] })
    .index("by_proveedor", { fields: ["proveedor_id"] })
    .index("by_proyecto_proveedor", { fields: ["proyecto", "proveedor_id"] })
    .index("by_requisicion", { fields: ["requisicion_id"] })
    .index("by_subcontratista", { fields: ["subcontratista_id"] })
    .index("by_import_batch_source", { fields: ["import_batch_id", "import_source_key"] })
    .index("by_labor_import", { fields: ["labor_import_id"] })
    .index("by_proyecto_import_signature", { fields: ["proyecto", "import_signature"] })
    .index("by_status", { fields: ["status"] })
    .index("by_fecha", { fields: ["fecha"] }),
  
  // Sales transactions for sales projects
  sales_transacciones: defineTable({
    sales_proyecto: v.id("sales_projects"),
    monto_total: v.number(), // Total amount of all line items
    fecha: v.string(),
    tipo_pago: v.string(), // efectivo, transferencia, tarjeta, cheque
    moneda: v.string(), // MXN, USD, EUR
    tipo_cambio: v.string(),
    status: v.string(), // Pagado, Por pagar
    categoria: v.optional(v.string()), // venta, anticipo, pago_final
    // Bank details (for non-cash payments)
    banco: v.optional(v.string()),
    tarjeta: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    numero_transferencia: v.optional(v.string()),
    // Reference and documents
    codigo_referencia: v.optional(v.string()),
    factura: v.optional(v.string()),
    comprobante: v.optional(v.string()),
    presupuesto_archivo: v.optional(v.string()),
    nombre_cliente: v.optional(v.string()),
  })
    .index("by_sales_proyecto_status", { fields: ["sales_proyecto", "status"] })
    .index("by_status", { fields: ["status"] })
    .index("by_fecha", { fields: ["fecha"] }),
  
  // Line items (concepts) that reference a parent transaction
  pagos: defineTable({
    transaccion_id: v.id("transacciones"), // Foreign key to parent transaction
    invoice_item_id: v.optional(v.id("invoice_items")),
    source_description_snapshot: v.optional(v.string()),
    // Optional for historical/custom concepts that cannot be mapped safely to
    // the current project budget. New mapped writes always include this field.
    partida_id: v.optional(v.id("partidas")),
    proyecto_id: v.optional(v.id("desarrollos")),
    concepto: v.optional(v.string()),
    concepto_adicional: v.optional(v.string()), // Legacy line descriptions; new concepts belong to transacciones.
    concepto_normalizado: v.optional(v.string()),
    partida_nombre_snapshot: v.optional(v.string()),
    familia_snapshot: v.optional(v.string()),
    sub_partida_snapshot: v.optional(v.string()),
    classification_status: v.optional(v.union(
      v.literal("mapped"),
      v.literal("custom"),
      v.literal("unresolved"),
    )),
    monto: v.number(), // Individual line item amount
    numero_personas_origen: v.optional(v.number()),
    source_row: v.optional(v.number()),
  }).index("by_transaccion", { fields: ["transaccion_id"] })
    .index("by_invoice_item", { fields: ["invoice_item_id"] })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_proyecto_concepto", { fields: ["proyecto_id", "concepto_normalizado"] }),
  
  // Sales line items that reference a parent sales transaction
  sales_pagos: defineTable({
    sales_transaccion_id: v.id("sales_transacciones"), // Foreign key to parent sales transaction
    sales_partida_id: v.id("sales_partidas"), // Reference to specific sales partida
    monto: v.number(), // Individual line item amount
  }).index("by_sales_transaccion", { fields: ["sales_transaccion_id"] })
    .index("by_sales_partida_id", { fields: ["sales_partida_id"] }),
  
  documentos: defineTable({
    nombre: v.string(),
    descripcion: v.string(),
    image: v.optional(v.string()), // Legacy: Appwrite file ID (kept for backward compatibility)
    storage_id: v.optional(v.id("_storage")), // New: Convex storage ID
    type: v.string(),
    size: v.optional(v.number()), // File size in bytes
    mime_type: v.optional(v.string()),
    sha256: v.optional(v.string()),
    invoice_id: v.optional(v.id("invoice_records")),
    transaccion_id: v.optional(v.id("transacciones")), // References regular transaction
    sales_transaccion_id: v.optional(v.id("sales_transacciones")), // References sales transaction
    proyecto: v.optional(v.id("desarrollos")), // Regular project
    sales_proyecto: v.optional(v.id("sales_projects")), // Sales project
    uploaded_at: v.optional(v.number()), // Timestamp
    folder_id: v.optional(v.id("document_folders")), // Optional folder location in the document library
    folder_assignment: v.optional(v.union(v.literal("automatic"), v.literal("manual"))),
    partida_id: v.optional(v.id("partidas")), // Linked Level 1 Partida for bitacora
    bitacora_id: v.optional(v.union(v.id("documentos"), v.id("bitacora"))), // Parent bitacora entry ID for photos
    comment: v.optional(v.string()), // Comment for bitacora photos
    client_id: v.optional(v.string()), // Stable client-generated ID for offline bitacora attachments
    deleted_at: v.optional(v.number()),
  })
    .index("by_storage", { fields: ["storage_id"] })
    .index("by_invoice", { fields: ["invoice_id"] })
    .index("by_proyecto_uploaded", { fields: ["proyecto", "uploaded_at"] })
    .index("by_sales_proyecto", { fields: ["sales_proyecto"] })
    .index("by_transaccion", { fields: ["transaccion_id"] })
    .index("by_sales_transaccion", { fields: ["sales_transaccion_id"] })
    .index("by_folder_uploaded", { fields: ["folder_id", "uploaded_at"] })
    .index("by_folder_proyecto", { fields: ["folder_id", "proyecto"] })
    .index("by_folder_proyecto_type", { fields: ["folder_id", "proyecto", "type"] })
    .index("by_folder_sales_proyecto", { fields: ["folder_id", "sales_proyecto"] })
    .index("by_folder_sales_proyecto_type", { fields: ["folder_id", "sales_proyecto", "type"] })
    .index("by_folder_type", { fields: ["folder_id", "type"] })
    .index("by_partida_id", { fields: ["partida_id"] })
    .index("by_bitacora_id", { fields: ["bitacora_id"] })
    .index("by_client_id", { fields: ["client_id"] }),

  documentos_historial: defineTable({
    documento_id: v.id("documentos"),
    proyecto: v.optional(v.id("desarrollos")),
    sales_proyecto: v.optional(v.id("sales_projects")),
    storage_id: v.optional(v.id("_storage")),
    image: v.optional(v.string()),
    nombre: v.string(),
    type: v.string(),
    size: v.optional(v.number()),
    mime_type: v.optional(v.string()),
    sha256: v.optional(v.string()),
    replaced_at: v.number(),
    replaced_by_id: v.optional(v.id("users")),
    replaced_by_name: v.optional(v.string()),
  })
    .index("by_documento_replaced", { fields: ["documento_id", "replaced_at"] })
    .index("by_storage", { fields: ["storage_id"] }),
};
