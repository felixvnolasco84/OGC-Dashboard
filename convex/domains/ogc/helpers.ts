import { v } from "convex/values";
import {
  type MutationCtx,
  type QueryCtx,
} from "../../_generated/server";
import { Doc, Id } from "../../_generated/dataModel";
import { mapReadBatches } from "../../queryReads";
import {
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
  getScopedOrganizationId,
  hasGlobalAdminAccess,
} from "../../permissions";
import { appendOgcInvoiceDuplicateKey, normalizeOgcInvoiceReference } from "../../ogcInvoiceRules";
import { normalizeOgcClassification } from "../../ogcClassificationRules";

export type OgcMovement = Doc<"ogc_movimientos">;

export type CurrentUser = Awaited<ReturnType<typeof getCurrentUserOrThrow>>;

export type NormalizedMovement = Pick<
  OgcMovement,
  "tipo" | "categoria" | "monto" | "fecha" | "moneda"
> & {
  descripcion?: string;
  tipo_cambio?: number;
  proyecto?: Id<"desarrollos">;
  factura_referencia?: string;
};

export const ACTIVE_STATUSES = new Set([undefined, "activo"]);

export const deliveryNoteStatusValidator = v.union(v.literal("parcial"), v.literal("completa"));

export const deliveryNoteDocumentValidator = v.object({
  storage_id: v.id("_storage"),
  nombre: v.string(),
  type: v.string(),
  size: v.number(),
  uploaded_at: v.number(),
});

export const invoiceProofValidator = v.object({
  storage_id: v.id("_storage"),
  nombre: v.string(),
  type: v.string(),
  size: v.number(),
  uploaded_at: v.number(),
});

export const MAX_INVOICE_PROOF_SIZE = 20 * 1024 * 1024;

export const acceptedInvoiceProofName = /\.(pdf|jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i;

export const ogcMovementInputValidator = v.object({
  tipo: v.string(),
  categoria: v.string(),
  monto: v.number(),
  fecha: v.string(),
  descripcion: v.optional(v.string()),
  moneda: v.string(),
  tipo_cambio: v.optional(v.number()),
  proyecto: v.optional(v.id("desarrollos")),
  archivo_origen: v.optional(v.string()),
  fila_origen: v.optional(v.number()),
  captura_token: v.optional(v.string()),
  factura_referencia: v.optional(v.string()),
  nota_recepcion_status: v.optional(deliveryNoteStatusValidator),
  nota_recepcion_storage_id: v.optional(v.id("_storage")),
  nota_recepcion_nombre: v.optional(v.string()),
  nota_recepcion_type: v.optional(v.string()),
  nota_recepcion_size: v.optional(v.number()),
  nota_recepcion_uploaded_at: v.optional(v.number()),
  nota_recepcion_documentos: v.optional(v.array(deliveryNoteDocumentValidator)),
});

export const normalizeCategoria = (value: string) => {
  return value.trim().toUpperCase() || "OTROS";
};

export const normalizeCurrency = (value?: string) => {
  const currency = (value || "MXN").trim().toUpperCase();
  return ["MXN", "USD", "EUR"].includes(currency) ? currency : "MXN";
};

export const normalizeDate = (value: string) => {
  const trimmed = value.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split("-");
    return `${day}/${month}/${year}`;
  }

  const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (!match) return trimmed;

  const day = match[1].padStart(2, "0");
  const month = match[2].padStart(2, "0");
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  return `${day}/${month}/${year}`;
};

export const isValidDate = (value: string) => {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return false;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(year, month - 1, day);

  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
};

export const normalizeExchangeRate = (value?: number) => {
  return Number.isFinite(value) && value! > 0 ? Number(value) : undefined;
};

export const normalizeLookupText = (value?: string) => {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
};

export const buildFinancialKey = (movement: NormalizedMovement, organizationId?: string) => {
  const projectKey = movement.proyecto ? String(movement.proyecto) : "empresa";
  const amountKey = Math.round(Math.abs(movement.monto) * 100);
  const exchangeRateKey = movement.tipo_cambio ? movement.tipo_cambio.toFixed(6) : "default";

  return [
    organizationId || "global",
    projectKey,
    movement.tipo,
    normalizeCategoria(movement.categoria),
    amountKey,
    movement.fecha,
    normalizeCurrency(movement.moneda),
    exchangeRateKey,
    normalizeLookupText(movement.descripcion),
  ].join("|");
};

export const buildDuplicateKey = (movement: NormalizedMovement, organizationId?: string) =>
  appendOgcInvoiceDuplicateKey(buildFinancialKey(movement, organizationId), movement.tipo, movement.factura_referencia);

export const normalizeMovementInput = (item: {
  tipo: string;
  categoria: string;
  monto: number;
  fecha: string;
  descripcion?: string;
  moneda?: string;
  tipo_cambio?: number;
  proyecto?: Id<"desarrollos">;
  factura_referencia?: string;
}) => {
  const fecha = normalizeDate(item.fecha);
  const monto = Math.abs(item.monto);
  const moneda = normalizeCurrency(item.moneda);
  const { tipo, categoria } = normalizeOgcClassification(item);
  const facturaReferencia = normalizeOgcInvoiceReference(item.factura_referencia);

  if (!tipo || !Number.isFinite(monto) || monto === 0 || !isValidDate(fecha) ||
    (facturaReferencia && (tipo !== "ingreso" || facturaReferencia.length > 120))) {
    return null;
  }

  return {
    tipo,
    categoria,
    monto,
    fecha,
    descripcion: item.descripcion?.trim() || undefined,
    moneda,
    tipo_cambio: moneda === "MXN" ? undefined : normalizeExchangeRate(item.tipo_cambio),
    proyecto: item.proyecto,
    factura_referencia: facturaReferencia,
  };
};

export const normalizeDeliveryNoteInput = (item: {
  nota_recepcion_status?: "parcial" | "completa";
  nota_recepcion_storage_id?: Id<"_storage">;
  nota_recepcion_nombre?: string;
  nota_recepcion_type?: string;
  nota_recepcion_size?: number;
  nota_recepcion_uploaded_at?: number;
  nota_recepcion_documentos?: Array<{
    storage_id: Id<"_storage">;
    nombre: string;
    type: string;
    size: number;
    uploaded_at: number;
  }>;
}) => {
  const explicitDocuments = item.nota_recepcion_documentos || [];
  const hasAnyNoteField = Boolean(
    item.nota_recepcion_status ||
    item.nota_recepcion_storage_id ||
    item.nota_recepcion_nombre ||
    item.nota_recepcion_type ||
    item.nota_recepcion_size ||
    item.nota_recepcion_uploaded_at ||
    explicitDocuments.length > 0
  );

  if (!hasAnyNoteField) return {};

  const legacyDocument = item.nota_recepcion_storage_id && item.nota_recepcion_nombre?.trim()
    ? [{
      storage_id: item.nota_recepcion_storage_id,
      nombre: item.nota_recepcion_nombre.trim(),
      type: item.nota_recepcion_type?.trim() || "application/octet-stream",
      size: Number.isFinite(item.nota_recepcion_size) && item.nota_recepcion_size! >= 0 ? item.nota_recepcion_size : 0,
      uploaded_at: Number.isFinite(item.nota_recepcion_uploaded_at) ? item.nota_recepcion_uploaded_at! : Date.now(),
    }]
    : [];

  const documents = explicitDocuments.length > 0 ? explicitDocuments : legacyDocument;

  if (!item.nota_recepcion_status || documents.length === 0) {
    throw new Error("La nota de recepcion requiere archivo y estado.");
  }

  const normalizedDocuments = documents.map((document) => {
    const name = document.nombre.trim();
    const size = Number(document.size);
    const uploadedAt = Number(document.uploaded_at);
    if (!name) throw new Error("Cada documento de recepcion requiere nombre.");

    return {
      storage_id: document.storage_id,
      nombre: name,
      type: document.type?.trim() || "application/octet-stream",
      size: Number.isFinite(size) && size >= 0 ? size : 0,
      uploaded_at: Number.isFinite(uploadedAt) ? uploadedAt : Date.now(),
    };
  });

  const primaryDocument = normalizedDocuments[0];

  return {
    nota_recepcion_status: item.nota_recepcion_status,
    nota_recepcion_storage_id: primaryDocument.storage_id,
    nota_recepcion_nombre: primaryDocument.nombre,
    nota_recepcion_type: primaryDocument.type,
    nota_recepcion_size: primaryDocument.size,
    nota_recepcion_uploaded_at: primaryDocument.uploaded_at,
    nota_recepcion_documentos: normalizedDocuments,
  };
};

export const isActiveMovement = (movement: Pick<OgcMovement, "status">) => {
  return ACTIVE_STATUSES.has(movement.status);
};

export const serializeMovement = (movement: OgcMovement) => {
  return JSON.stringify(movement);
};

export const assertMovementAccess = async (ctx: QueryCtx | MutationCtx, movement: OgcMovement, user: CurrentUser) => {
  if (hasGlobalAdminAccess(user)) return;

  const organizationId = getScopedOrganizationId(user);
  if (!movement.proyecto) {
    if (movement.organization_id === organizationId) return;
    throw new Error("No tienes acceso a este movimiento.");
  }

  if (movement.organization_id && movement.organization_id !== organizationId) {
    throw new Error("No tienes acceso a este movimiento.");
  }

  const hasAccess = await checkDesarrolloAccess(ctx, movement.proyecto);
  if (!hasAccess) {
    throw new Error("No tienes acceso a este movimiento.");
  }
};

export const auditMovement = async (
  ctx: MutationCtx,
  args: {
    movimiento_id: Id<"ogc_movimientos">;
    action: string;
    user: Pick<CurrentUser, "_id" | "name">;
    organization_id?: string;
    reason?: string;
    before?: OgcMovement;
    after?: OgcMovement;
  }
) => {
  await ctx.db.insert("ogc_movimientos_audit", {
    movimiento_id: args.movimiento_id,
    action: args.action,
    reason: args.reason?.trim() || undefined,
    before_json: args.before ? serializeMovement(args.before) : undefined,
    after_json: args.after ? serializeMovement(args.after) : undefined,
    actor_id: args.user._id,
    actor_name: args.user.name,
    organization_id: args.organization_id,
    created_at: Date.now(),
  });
};

export const findActiveDuplicates = async (
  ctx: MutationCtx,
  duplicateKey: string,
  exceptId?: Id<"ogc_movimientos">
) => {
  const matches = await ctx.db
    .query("ogc_movimientos")
    .withIndex("by_duplicate_key", (q) => q.eq("duplicate_key", duplicateKey))
    .collect();

  return matches.filter((movement) => movement._id !== exceptId && isActiveMovement(movement));
};

export const findActiveDuplicate = async (
  ctx: MutationCtx,
  duplicateKey: string,
  exceptId?: Id<"ogc_movimientos">
) => {
  return (await findActiveDuplicates(ctx, duplicateKey, exceptId))[0];
};

export const findCapturedMovement = async (ctx: MutationCtx, token: string | undefined, user: CurrentUser) => {
  if (!token) return null;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)) {
    throw new Error("Token de captura inválido.");
  }
  const movement = await ctx.db.query("ogc_movimientos")
    .withIndex("by_captura_token", (q) => q.eq("captura_token", token))
    .first();
  if (!movement) return null;
  if (movement.created_by_id !== user._id) throw new Error("Token de captura ya utilizado.");
  await assertMovementAccess(ctx, movement, user);
  return movement;
};

export async function loadVisibleOgcMovements(
  ctx: QueryCtx,
  user: CurrentUser,
  includeInactive: boolean,
) {
  let movements: Doc<"ogc_movimientos">[];
  if (hasGlobalAdminAccess(user)) {
    movements = includeInactive
      ? await ctx.db.query("ogc_movimientos").withIndex("by_created_at").order("desc").collect()
      : (
          await Promise.all([
            ctx.db
              .query("ogc_movimientos")
              .withIndex("by_status_created", (q) => q.eq("status", "activo"))
              .order("desc")
              .collect(),
            ctx.db
              .query("ogc_movimientos")
              .withIndex("by_status_created", (q) => q.eq("status", undefined))
              .order("desc")
              .collect(),
          ])
        ).flat();
  } else {
    const [orgMovements, projectMovementGroups] = await Promise.all([
      user.organization_id
        ? ctx.db
            .query("ogc_movimientos")
            .withIndex("by_organization_created", (q) => q.eq("organization_id", user.organization_id))
            .order("desc")
            .collect()
        : Promise.resolve([] as Doc<"ogc_movimientos">[]),
      mapReadBatches(
        user.allowed_desarrollos,
        (projectId): Promise<Doc<"ogc_movimientos">[]> =>
          ctx.db
            .query("ogc_movimientos")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", projectId))
            .collect(),
      ),
    ]);
    const byId = new Map<string, Doc<"ogc_movimientos">>();
    for (const movement of orgMovements) byId.set(String(movement._id), movement);
    for (const group of projectMovementGroups) {
      for (const movement of group) byId.set(String(movement._id), movement);
    }
    movements = Array.from(byId.values());
  }

  const allowedIds = new Set(user.allowed_desarrollos.map((id) => id as string));
  return movements
    .filter((movement) => includeInactive || isActiveMovement(movement))
    .filter((movement) => {
      if (hasGlobalAdminAccess(user)) return true;
      if (user.organization_id && movement.organization_id === user.organization_id) return true;
      if (!movement.proyecto) return false;
      return allowedIds.has(movement.proyecto as string);
    })
    .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
}

export async function enrichOgcMovements(ctx: QueryCtx, movements: readonly Doc<"ogc_movimientos">[]) {
  const importIds = Array.from(
    new Set(movements.flatMap((movement) => (movement.importacion_id ? [movement.importacion_id] : []))),
  );
  const imports = await mapReadBatches(
    importIds,
    (id): Promise<Doc<"ogc_movimientos_importaciones"> | null> => ctx.db.get(id),
  );
  const validImports = imports.filter(
    (importRecord): importRecord is Doc<"ogc_movimientos_importaciones"> => importRecord !== null,
  );
  const importById = new Map(
    validImports.map((importRecord) => [String(importRecord._id), importRecord] as const),
  );
  const storageUrls = await mapReadBatches(
    validImports,
    (importRecord) => (importRecord.storage_id ? ctx.storage.getUrl(importRecord.storage_id) : Promise.resolve(null)),
  );
  const importUrlById = new Map(
    validImports.map((importRecord, idx) => [String(importRecord._id), storageUrls[idx]] as const),
  );

  return movements.map((movement) => {
    const importRecord = movement.importacion_id
      ? importById.get(String(movement.importacion_id))
      : undefined;
    if (!importRecord) return movement;

    return {
      ...movement,
      importacion: {
        _id: importRecord._id,
        nombre: importRecord.nombre,
        type: importRecord.type,
        size: importRecord.size,
        imported_at: importRecord.imported_at,
        imported_by_name: importRecord.imported_by_name,
        url: importUrlById.get(String(importRecord._id)) || null,
      },
    };
  });
}
