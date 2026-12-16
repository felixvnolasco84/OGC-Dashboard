import { defineWorkspaceTable as defineTable } from "./workspaces";
import { v } from "convex/values";
import { laborImportResultValidator, laborImportSourceValidator } from "../laborImportValidators";
import {
  projectionTargetValidator,
  projectionFormatValidator,
  projectionRowValidator,
  projectionResultValidator,
} from "../projectionImportValidators";

export const providersAndImportsTables = {
  proveedores: defineTable({
    razon_social: v.string(),
    razon_social_normalizada: v.optional(v.string()),
    rfc: v.optional(v.string()),
    rfc_normalizado: v.optional(v.string()),
    direccion: v.optional(v.string()),
    nombre_contacto: v.optional(v.string()),
    telefono_contacto: v.optional(v.string()),
    cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    banco: v.optional(v.string()),
    tipo: v.optional(v.union(v.literal("regular"), v.literal("generico"))),
    archived_at: v.optional(v.number()),
    archived_by: v.optional(v.id("users")),
    reactivated_at: v.optional(v.number()),
    reactivated_by: v.optional(v.id("users")),
    merged_into: v.optional(v.id("proveedores")),
    created_by: v.optional(v.id("users")), // User who created this provider
    created_at: v.optional(v.number()), // Timestamp when created
    updated_at: v.optional(v.number()),
    stats_transaction_count: v.optional(v.number()),
    stats_total_amount: v.optional(v.number()),
    stats_project_count: v.optional(v.number()),
    stats_initialized_at: v.optional(v.number()),
    list_search_text: v.optional(v.string()),
    list_is_complete: v.optional(v.boolean()),
    list_is_archived: v.optional(v.boolean()),
    list_is_generic: v.optional(v.boolean()),
  }).index("by_rfc", { fields: ["rfc"] })
    .index("by_rfc_normalizado", { fields: ["rfc_normalizado"] })
    .index("by_razon_social", { fields: ["razon_social"] })
    .index("by_razon_social_normalizada", { fields: ["razon_social_normalizada"] })
    .index("by_archived_at", { fields: ["archived_at"] })
    .index("by_created_by", { fields: ["created_by"] })
    .index("by_stats_transaction_count", { fields: ["stats_transaction_count"] })
    .index("by_stats_project_count", { fields: ["stats_project_count"] })
    .index("by_stats_total_amount", { fields: ["stats_total_amount"] })
    .searchIndex("search_provider_list", {
      searchField: "list_search_text",
      filterFields: ["list_is_complete", "list_is_archived", "list_is_generic"],
    }).searchIndex("search_provider_list_workspace", {
      searchField: "list_search_text",
      filterFields: ["workspace_id", "list_is_complete", "list_is_archived", "list_is_generic"],
    }),

  payment_accounts: defineTable({
    scope_key: v.string(),
    provider_id: v.id("proveedores"),
    alias: v.string(),
    banco: v.string(),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    identity_key: v.string(),
    status: v.union(v.literal("active"), v.literal("pending_review"), v.literal("archived")),
    source: v.union(v.literal("manual"), v.literal("transaction"), v.literal("provider")),
    created_by: v.optional(v.id("users")),
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_scope_provider_key", { fields: ["scope_key", "provider_id", "identity_key"] })
    .index("by_provider", { fields: ["provider_id"] }),

  payment_account_candidates: defineTable({
    scope_key: v.string(),
    source_key: v.string(),
    provider_id: v.optional(v.id("proveedores")),
    source_transaction_id: v.optional(v.id("transacciones")),
    banco: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    reason: v.string(),
    status: v.union(v.literal("pending"), v.literal("resolved"), v.literal("rejected")),
    resolved_account_id: v.optional(v.id("payment_accounts")),
    created_at: v.number(),
    updated_at: v.number(),
  }).index("by_source_key", { fields: ["source_key"] })
    .index("by_scope_status", { fields: ["scope_key", "status"] }),

  provider_project_stats: defineTable({
    provider_id: v.id("proveedores"),
    proyecto_id: v.id("desarrollos"),
    transaction_count: v.number(),
    total_amount: v.number(),
    provider_name_sort: v.string(),
    search_text: v.string(),
    is_complete: v.boolean(),
    is_archived: v.boolean(),
    is_generic: v.boolean(),
    updated_at: v.number(),
  }).index("by_provider_project", { fields: ["provider_id", "proyecto_id"] })
    .index("by_project_name", { fields: ["proyecto_id", "provider_name_sort"] })
    .index("by_project_transaction_count", { fields: ["proyecto_id", "transaction_count"] })
    .index("by_project_total_amount", { fields: ["proyecto_id", "total_amount"] })
    .searchIndex("search_project_provider_list", {
      searchField: "search_text",
      filterFields: ["proyecto_id", "is_complete", "is_archived", "is_generic"],
    }).searchIndex("search_project_provider_list_workspace", {
      searchField: "search_text",
      filterFields: ["workspace_id", "proyecto_id", "is_complete", "is_archived", "is_generic"],
    }),

  transaction_import_batches: defineTable({
    proyecto: v.id("desarrollos"),
    file_name: v.string(),
    file_hash: v.string(),
    status: v.union(
      v.literal("processing"),
      v.literal("completed"),
      v.literal("failed")
    ),
    total_transactions: v.optional(v.number()),
    imported_transactions: v.optional(v.number()),
    failed_transactions: v.optional(v.number()),
    created_by: v.optional(v.id("users")),
    created_at: v.number(),
    updated_at: v.number(),
    completed_at: v.optional(v.number()),
    error: v.optional(v.string()),
  })
    .index("by_proyecto_file_hash", { fields: ["proyecto", "file_hash"] }),

  labor_payment_imports: defineTable({
    proyecto: v.id("desarrollos"),
    source_attempt_id: v.optional(v.id("labor_payment_import_attempts")),
    capture_date: v.string(),
    total_people: v.number(),
    roles: v.array(v.object({
      key: v.string(),
      label: v.string(),
      count: v.number(),
    })),
    source_file_name: v.string(),
    source_file_hash: v.string(),
    source_sheet_name: v.string(),
    source_administration: v.string(),
    source_currency: v.string(),
    source_row_count: v.number(),
    transaction_count: v.number(),
    amount_total: v.number(),
    warnings: v.array(v.string()),
    status: v.union(v.literal("active"), v.literal("superseded")),
    imported_by: v.id("users"),
    imported_at: v.number(),
    superseded_at: v.optional(v.number()),
    superseded_by_user: v.optional(v.id("users")),
    superseded_by_import: v.optional(v.id("labor_payment_imports")),
  }).index("by_proyecto_fecha_estado", { fields: ["proyecto", "capture_date", "status"] })
    .index("by_proyecto_estado_fecha", { fields: ["proyecto", "status", "capture_date"] })
    .index("by_proyecto_file_hash", { fields: ["proyecto", "source_file_hash"] }),

  labor_payment_import_attempts: defineTable({
    proyecto: v.id("desarrollos"),
    request_id: v.string(),
    source: laborImportSourceValidator,
    dates: v.array(v.string()),
    size: v.optional(v.number()),
    content_type: v.optional(v.string()),
    storage_id: v.optional(v.id("_storage")),
    status: v.union(v.literal("processing"), v.literal("completed"), v.literal("unchanged"), v.literal("failed"), v.literal("legacy")),
    imported_by: v.id("users"),
    imported_by_name: v.string(),
    created_at: v.number(),
    completed_at: v.optional(v.number()),
    result: v.optional(laborImportResultValidator),
    error: v.optional(v.string()),
  }).index("by_proyecto_created", { fields: ["proyecto", "created_at"] })
    .index("by_proyecto_request", { fields: ["proyecto", "request_id"] })
    .index("by_proyecto_hash", { fields: ["proyecto", "source.file_hash"] }),

  labor_payment_import_attempt_items: defineTable({
    proyecto: v.id("desarrollos"),
    attempt_id: v.id("labor_payment_import_attempts"),
    transaccion_id: v.id("transacciones"),
    source_key: v.string(),
    source_rows: v.array(v.number()),
    factura: v.string(),
    proveedor: v.string(),
    fecha: v.string(),
    moneda: v.string(),
    monto_total: v.number(),
    outcome: v.union(v.literal("created"), v.literal("updated"), v.literal("unchanged")),
    imported_at: v.number(),
  }).index("by_attempt", { fields: ["attempt_id"] })
    .index("by_transaction", { fields: ["transaccion_id", "imported_at"] })
    .index("by_proyecto", { fields: ["proyecto"] }),
  
  projection_import_attempts: defineTable({
    target: projectionTargetValidator, scope: v.string(), request_id: v.string(), format: v.optional(projectionFormatValidator),
    file_name: v.string(), file_hash: v.optional(v.string()), size: v.optional(v.number()), content_type: v.optional(v.string()),
    storage_id: v.optional(v.id("_storage")), sheet_name: v.optional(v.string()), review_hash: v.optional(v.string()),
    base_revision: v.string(), status: v.union(v.literal("processing"), v.literal("completed"), v.literal("unchanged"), v.literal("failed"), v.literal("legacy")),
    imported_by: v.optional(v.id("users")), imported_by_name: v.string(), created_at: v.number(), completed_at: v.optional(v.number()),
    result: v.optional(projectionResultValidator), error: v.optional(v.string()), legacy_upload_id: v.optional(v.string()),
  }).index("by_scope_created", { fields: ["scope", "created_at"] })
    .index("by_scope_request", { fields: ["scope", "request_id"] })
    .index("by_scope_hash", { fields: ["scope", "file_hash"] }),
  projection_import_items: defineTable({
    scope: v.string(), attempt_id: v.id("projection_import_attempts"), row: projectionRowValidator,
  }).index("by_attempt", { fields: ["attempt_id"] }).index("by_scope", { fields: ["scope"] }),
  projection_import_states: defineTable({
    scope: v.string(), target: projectionTargetValidator, active_attempt_id: v.optional(v.id("projection_import_attempts")),
  }).index("by_scope", { fields: ["scope"] }),

  // Projected transactions from Excel upload (weekly cash flow projections)
  projected_transactions: defineTable({
    proyecto: v.id("desarrollos"),
    partida: v.string(), // Partida name from Excel (e.g., "CIMENTACIÓN", "MUROS_PB")
    week_date: v.number(), // Excel serial date (days since 1/1/1900)
    amount: v.number(), // Projected amount for this week
    position: v.number(), // Week position index (0-based)
    // Upload metadata
    upload_id: v.string(), // Unique ID for each upload batch
    file_name: v.string(),
    sheet_name: v.string(),
    uploaded_at: v.number(), // Timestamp
  })
    .index("by_upload_id", { fields: ["upload_id"] })
    .index("by_proyecto_partida", { fields: ["proyecto", "partida"] })
    .index("by_proyecto_week", { fields: ["proyecto", "week_date"] }),
  
  // Sales projected transactions from Excel upload (weekly cash flow projections)
  sales_projected_transactions: defineTable({
    sales_proyecto: v.id("sales_projects"),
    partida: v.string(), // Partida name from Excel
    week_date: v.number(), // Excel serial date (days since 1/1/1900)
    amount: v.number(), // Projected amount for this week
    position: v.number(), // Week position index (0-based)
    // Upload metadata
    upload_id: v.string(), // Unique ID for each upload batch
    file_name: v.string(),
    sheet_name: v.string(),
    uploaded_at: v.number(), // Timestamp
  })
    .index("by_upload_id", { fields: ["upload_id"] })
    .index("by_sales_proyecto_partida", { fields: ["sales_proyecto", "partida"] })
    .index("by_sales_proyecto_week", { fields: ["sales_proyecto", "week_date"] }),
  
  // Weekly projected totals (aggregated summary of projected_transactions by week)
  weekly_projected_totals: defineTable({
    proyecto: v.id("desarrollos"),
    week_date: v.number(), // Excel serial date (days since 1/1/1900)
    week_date_formatted: v.string(), // Formatted date string (D/M/YYYY)
    weekly_total: v.number(), // Total projected amount for this week across all partidas
    position: v.number(), // Week position index (0-based)
    // Upload metadata
    upload_id: v.string(), // Unique ID linking to source upload
    uploaded_at: v.number(), // Timestamp
  })
    .index("by_proyecto_week", { fields: ["proyecto", "week_date"] })
    .index("by_upload_id", { fields: ["upload_id"] }),
  
  // Sales weekly projected totals (aggregated summary of sales_projected_transactions by week)
  sales_weekly_projected_totals: defineTable({
    sales_proyecto: v.id("sales_projects"),
    week_date: v.number(), // Excel serial date (days since 1/1/1900)
    week_date_formatted: v.string(), // Formatted date string (D/M/YYYY)
    weekly_total: v.number(), // Total projected amount for this week across all partidas
    position: v.number(), // Week position index (0-based)
    // Upload metadata
    upload_id: v.string(), // Unique ID linking to source upload
    uploaded_at: v.number(), // Timestamp
  })
    .index("by_sales_proyecto_week", { fields: ["sales_proyecto", "week_date"] })
    .index("by_upload_id", { fields: ["upload_id"] }),
  
  // Chart configurations per user (for FamiliaChart and other customizable charts)
  chart_configurations: defineTable({
    user_id: v.id("users"), // User who owns this configuration
    proyecto_id: v.union(v.id("desarrollos"), v.id("sales_projects")), // Project this chart belongs to (regular or sales)
    chart_id: v.string(), // Unique identifier for chart instance (e.g., "familia-chart-1")
    title: v.string(), // Chart title
    color: v.string(), // Chart color (hex code)
    height: v.optional(v.number()), // Chart height in pixels
    // Filters
    partidas: v.optional(v.array(v.string())), // Filter by partida names
    familias: v.optional(v.array(v.string())), // Filter by familia names
    sub_partidas: v.optional(v.array(v.string())), // Filter by sub-partida names
    // Metadata
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_proyecto", { fields: ["proyecto_id"] })
    .index("by_user_proyecto_chart", { fields: ["user_id", "proyecto_id", "chart_id"] }),
  chart_configurations_sales: defineTable({
    user_id: v.id("users"), // User who owns this configuration
    proyecto_id: v.id("sales_projects"), // Project this chart belongs to (regular or sales)
    chart_id: v.string(), // Unique identifier for chart instance (e.g., "familia-chart-1")
    title: v.string(), // Chart title
    color: v.string(), // Chart color (hex code)
    height: v.optional(v.number()), // Chart height in pixels
    // Filters
    partidas: v.optional(v.array(v.string())), // Filter by partida names
    familias: v.optional(v.array(v.string())), // Filter by familia names
    sub_partidas: v.optional(v.array(v.string())), // Filter by sub-partida names
    // Metadata
    created_at: v.number(),
    updated_at: v.number(),
  })
    .index("by_proyecto", { fields: ["proyecto_id"] })
    .index("by_user_proyecto_chart", { fields: ["user_id", "proyecto_id", "chart_id"] }),

  // Weekly avance real (user-defined progress percentage per week)
  weekly_avance_real: defineTable({
    proyecto: v.id("desarrollos"),
    week_date: v.number(), // Excel serial date (days since 1/1/1900)
    week_date_formatted: v.string(), // Formatted date string (DD Mon YYYY)
    avance_real: v.number(), // Progress percentage (0-100)
    // Metadata
    updated_at: v.number(), // Last update timestamp
  })
    .index("by_proyecto_week", { fields: ["proyecto", "week_date"] }),
  
  // Bitacora (Construction Log) - Daily reports with partida and familia tags
};
