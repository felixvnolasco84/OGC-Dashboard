/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import type { Doc, Id } from "../../_generated/dataModel";
import {
  METRIC_REFERENCES,
  normalizeAssistantSearch,
  validateReferenceRanges,
  type AssistantAnswerStatus,
  type AssistantEvidence,
  type AssistantOverallStatus,
  type AssistantReference,
} from "../../assistantTypes";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
  hasAdminAccess,
} from "../../permissions";
import {
  normalizeCostText,
  parseCostItemReferenceId,
  type CostDimensionKind,
} from "../../costRules";
import { mapReadBatches } from "../../queryReads";

export const MAX_TOOL_CALLS = 4;

export const MAX_PROJECTS = 3;

export const MAX_TOOL_RESULTS = 50;

export type AdminUser = Doc<"users">;

export type ToolResult = {
  data: unknown;
  evidence: AssistantEvidence[];
  statuses?: AssistantOverallStatus[];
  answerStatuses?: AssistantAnswerStatus[];
  limitations?: string[];
  truncated?: boolean;
};

export const toolArgsSchema = z.object({
  project_ids: z.array(z.string()).min(1).max(3),
  person_ids: z.array(z.string()).max(5).optional(),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.array(z.string()).max(8).optional(),
  priorities: z.array(z.string()).max(5).optional(),
  overdue_only: z.boolean().optional(),
  blocked_only: z.boolean().optional(),
  open_only: z.boolean().optional(),
  impact_only: z.boolean().optional(),
  due_within_range: z.boolean().optional(),
  limit: z.number().int().min(1).max(MAX_TOOL_RESULTS).optional(),
}).strict();

export const detailArgsSchema = z.object({
  entity_type: z.enum(["task", "requisition", "rfi"]),
  ids: z.array(z.string()).min(1).max(10),
}).strict();

export const costToolArgsSchema = z.object({
  project_ids: z.array(z.string()).min(1).max(3),
  search: z.string().max(4000).nullable().optional(),
  cost_item_ids: z.array(z.string()).max(10).optional(),
  provider_ids: z.array(z.string()).max(10).optional(),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payment_scope: z.enum(["paid", "pending", "all"]),
  group_by: z.enum(["concept", "family", "partida", "provider", "none"]),
  limit: z.number().int().min(1).max(20),
}).strict();

export const invoiceToolArgsSchema = z.object({
  project_ids: z.array(z.string()).min(1).max(3),
  search: z.string().max(4000).nullable(),
  category_ids: z.array(z.string()).max(10),
  invoice_ids: z.array(z.string()).max(10),
  provider_ids: z.array(z.string()).max(10),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_basis: z.enum(["payment", "invoice"]),
  payment_scope: z.literal("paid"),
  asset_candidates_only: z.boolean(),
  group_by: z.enum(["category", "item", "provider", "month", "project"]),
  limit: z.number().int().min(1).max(20),
}).strict();

export function todayInMexicoCity() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function parseProjectDate(value?: string) {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : undefined;
}

export function normalizeState(value?: string) {
  return normalizeAssistantSearch(value || "");
}

export function taskIsActive(status: string) {
  const value = normalizeState(status);
  return !["completada", "completado", "cancelada", "cancelado"].includes(value);
}

export function requisitionIsActive(requisition: Doc<"requisiciones">) {
  return normalizeState(requisition.status) !== "cancelado" &&
    normalizeState(requisition.status_entrega) !== "completo";
}

export function rfiLabel(rfi: Doc<"rfis">) {
  const revision = rfi.revision_number > 0 ? `.R${rfi.revision_number}` : "";
  return `@${rfi.prefix}-${rfi.number}${revision}`;
}

export function requisitionLabel(id: Id<"requisiciones">) {
  return `@REQ-${String(id).slice(-6).toUpperCase()}`;
}

export function assertAdminUser(user: AdminUser | null): asserts user is AdminUser {
  if (!user || !hasAdminAccess(user)) {
    throw new Error("Unauthorized: Admin access required");
  }
}

export async function currentAdmin(ctx: Parameters<typeof getCurrentUserOrThrow>[0]) {
  const user = await getCurrentUserOrThrow(ctx);
  assertAdminUser(user);
  return user;
}

export async function getUserBySubject(ctx: { db: any }, subject: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", subject))
    .first() as AdminUser | null;
}

export async function assertProjectAccess(
  ctx: { db: any },
  user: AdminUser,
  projectId: Id<"desarrollos">,
) {
  const project = await ctx.db.get(projectId) as Doc<"desarrollos"> | null;
  if (!project || !canUserAccessDesarrollo(user, project)) {
    throw new Error("No tienes acceso al proyecto referenciado");
  }
  return project;
}

export function normalizeId<Table extends "desarrollos" | "users" | "tareas" | "requisiciones" | "rfis" | "proveedores" | "invoice_cost_categories" | "invoice_records">(
  ctx: { db: any },
  table: Table,
  value: string,
) {
  const id = ctx.db.normalizeId(table, value);
  if (!id) throw new Error("La referencia contiene un identificador inválido");
  return id as Id<Table>;
}

export function partidaDimensionLabel(
  partida: Doc<"partidas">,
  kind: Exclude<CostDimensionKind, "provider">,
) {
  if (kind === "concept") return String(partida.sub_partida || "").trim();
  if (kind === "family") return String(partida.familia || "").trim();
  return String(partida.nivel === 1 ? partida.nombre : partida.partida_nombre || "").trim();
}

export async function validateReferences(
  ctx: { db: any },
  user: AdminUser,
  text: string,
  references: AssistantReference[],
) {
  const sorted = validateReferenceRanges(text, references);
  const projectIds = new Set<string>();
  for (const reference of sorted) {
    if (reference.type === "project") {
      const projectId = normalizeId(ctx, "desarrollos", reference.id);
      const project = await assertProjectAccess(ctx, user, projectId);
      if (reference.project_id !== String(projectId)) {
        throw new Error("La referencia de proyecto fue modificada");
      }
      if (reference.label !== `@${project.nombre}`) {
        throw new Error("La etiqueta de proyecto ya no coincide con el registro");
      }
      projectIds.add(String(projectId));
      continue;
    }

    const projectId = normalizeId(ctx, "desarrollos", reference.project_id);
    await assertProjectAccess(ctx, user, projectId);
    projectIds.add(String(projectId));

    if (reference.type === "person") {
      const personId = normalizeId(ctx, "users", reference.id);
      const person = await ctx.db.get(personId) as Doc<"users"> | null;
      if (!person || !canUserAccessDesarrollo(person, await ctx.db.get(projectId))) {
        throw new Error("La persona referenciada no pertenece al contexto disponible");
      }
      if (reference.label !== `@${person.name.trim()}`) {
        throw new Error("La etiqueta de persona ya no coincide con el registro");
      }
      continue;
    }

    if (reference.type === "metric") {
      const metric = METRIC_REFERENCES.find((item) => item.id === reference.id);
      if (!metric || reference.label !== metric.label) {
        throw new Error("El indicador referenciado no es válido");
      }
      continue;
    }

    if (reference.type === "provider") {
      const providerId = normalizeId(ctx, "proveedores", reference.id);
      const provider = await ctx.db.get(providerId) as Doc<"proveedores"> | null;
      const usedInProject = provider && await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto_proveedor", (q: any) =>
          q.eq("proyecto", projectId).eq("proveedor_id", providerId)
        )
        .first();
      if (!provider || !usedInProject || reference.label !== `@${provider.razon_social.trim()}`) {
        throw new Error("El proveedor referenciado no es válido para este proyecto");
      }
      continue;
    }

    if (reference.type === "cost_item") {
      const parsedCostItem = parseCostItemReferenceId(reference.id);
      if (!parsedCostItem) throw new Error("El concepto de costo referenciado no es válido");
      const partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q: any) => q.eq("proyecto", projectId))
        .collect() as Doc<"partidas">[];
      const labels = partidas
        .map((partida) => partidaDimensionLabel(partida, parsedCostItem.kind))
        .filter((label) => label && normalizeCostText(label) === parsedCostItem.normalized);
      if (parsedCostItem.kind === "concept") {
        const historical = await ctx.db
          .query("pagos")
          .withIndex("by_proyecto_concepto", (q: any) =>
            q.eq("proyecto_id", projectId).eq("concepto_normalizado", parsedCostItem.normalized)
          )
          .take(1);
        if (historical[0]?.concepto) labels.push(historical[0].concepto);
      }
      if (!labels.includes(reference.label.slice(1))) {
        throw new Error("El concepto de costo referenciado ya no coincide con el proyecto");
      }
      continue;
    }

    if (reference.type === "invoice_category") {
      const categoryId = normalizeId(ctx, "invoice_cost_categories", reference.id);
      const category = await ctx.db.get(categoryId) as Doc<"invoice_cost_categories"> | null;
      const project = await ctx.db.get(projectId) as Doc<"desarrollos"> | null;
      const organizationId = project?.organization_id || user.organization_id;
      const usedInProject = category ? (
        await Promise.all(
          (["approved", "overridden", "proposed"] as const).map((classificationStatus) =>
            ctx.db
              .query("invoice_items")
              .withIndex("by_category_status", (q: any) =>
                q.eq("category_id", categoryId).eq("classification_status", classificationStatus)
              )
              .take(100)
          )
        )
      ).flat() : [];
      const invoiceIds = Array.from(new Set(usedInProject.map((item) => item.invoice_id)));
      const invoices = await mapReadBatches(
        invoiceIds,
        (id): Promise<Doc<"invoice_records"> | null> => ctx.db.get(id)
      );
      const belongsToApprovedInvoice = invoices.some(
        (invoice) => invoice?.proyecto === projectId && invoice.status === "approved"
      );
      if (!category || !category.active || category.organization_id !== organizationId || !belongsToApprovedInvoice || reference.label !== `@${category.label}`) {
        throw new Error("La categoría de factura referenciada no es válida para este proyecto");
      }
      continue;
    }

    if (reference.type === "invoice") {
      const invoiceId = normalizeId(ctx, "invoice_records", reference.id);
      const invoice = await ctx.db.get(invoiceId) as Doc<"invoice_records"> | null;
      const invoiceLabel = invoice?.folio || invoice?.uuid || String(invoiceId).slice(-8).toUpperCase();
      if (!invoice || invoice.proyecto !== projectId || invoice.status !== "approved" || reference.label !== `@Factura ${invoiceLabel}`) {
        throw new Error("La factura referenciada no es válida para este proyecto");
      }
      continue;
    }

    if (reference.type === "task") {
      const id = normalizeId(ctx, "tareas", reference.id);
      const entity = await ctx.db.get(id) as Doc<"tareas"> | null;
      if (!entity || entity.proyecto !== projectId || reference.label !== `@${entity.titulo}`) {
        throw new Error("La tarea referenciada no es válida para este proyecto");
      }
      continue;
    }

    if (reference.type === "requisition") {
      const id = normalizeId(ctx, "requisiciones", reference.id);
      const entity = await ctx.db.get(id) as Doc<"requisiciones"> | null;
      if (!entity || entity.proyecto !== projectId || reference.label !== requisitionLabel(id)) {
        throw new Error("La requisición referenciada no es válida para este proyecto");
      }
      continue;
    }

    const id = normalizeId(ctx, "rfis", reference.id);
    const entity = await ctx.db.get(id) as Doc<"rfis"> | null;
    if (!entity || entity.proyecto !== projectId || reference.label !== rfiLabel(entity)) {
      throw new Error("La RFI referenciada no es válida para este proyecto");
    }
  }
  if (projectIds.size > MAX_PROJECTS) {
    throw new Error("Puedes consultar hasta tres proyectos por mensaje");
  }
  return { references: sorted, explicitProjectIds: [...projectIds] };
}
