import { v } from "convex/values";
import { Doc, Id } from "../../_generated/dataModel";
import {
  assertCanWrite,
  checkDesarrolloAccess,
  getScopedOrganizationId,
  hasGlobalAdminAccess,
} from "../../permissions";
import {
  classifyOgcImportDuplicate,
  getOgcImportCompletionStatus,
  isOgcImportLeaseActive,
  isValidOgcImportFile,
} from "../../ogcImportRules";
import { canResumeOgcCapture } from "../../ogcInvoiceRules";
import { isOgcIncome } from "../../ogcClassificationRules";
import { assertIncomeManagementRole } from "../../ingresoRules";
import { mutationDef } from "../endpointDef";
import {
  assertMovementAccess,
  auditMovement,
  buildDuplicateKey,
  buildFinancialKey,
  findActiveDuplicates,
  findCapturedMovement,
  isActiveMovement,
  normalizeDeliveryNoteInput,
  normalizeMovementInput,
  ogcMovementInputValidator,
  type CurrentUser,
} from "./helpers";

export const generateUploadUrlDef = mutationDef({
  handler: async (ctx) => {
    await assertCanWrite(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const assertImportAccess = (importRecord: Doc<"ogc_movimientos_importaciones">, user: CurrentUser) => {
  if (hasGlobalAdminAccess(user)) return;
  const organizationId = getScopedOrganizationId(user);
  const hasAccess = organizationId
    ? importRecord.organization_id === organizationId
    : importRecord.imported_by_id === user._id;
  if (!hasAccess) {
    throw new Error("No tienes acceso a esta importacion.");
  }
};

export const getImportScopeKey = (user: CurrentUser, organizationId?: string) => {
  return organizationId ? `organization:${organizationId}` : `user:${user._id}`;
};

export const startImportDef = mutationDef({
  args: {
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
    file_hash: v.string(),
    total_filas: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const organizationId = getScopedOrganizationId(user);
    const scopeKey = getImportScopeKey(user, organizationId);
    const nombre = args.nombre.trim();
    const fileHash = args.file_hash.trim().toLowerCase();
    if (!nombre) throw new Error("El archivo de importacion requiere nombre.");
    if (!isValidOgcImportFile(nombre, args.size, fileHash)) {
      throw new Error("El archivo de importacion no es un Excel valido o excede el limite permitido.");
    }
    if (!Number.isInteger(args.total_filas) || args.total_filas < 1) throw new Error("La importacion no contiene filas validas.");

    const existing = await ctx.db
      .query("ogc_movimientos_importaciones")
      .withIndex("by_scope_file_hash", (q) => (
        q.eq("scope_key", scopeKey).eq("file_hash", fileHash)
      ))
      .first();

    const existingStorageMetadata = existing?.storage_id
      ? await ctx.storage.getMetadata(existing.storage_id)
      : null;

    if (existing?.status === "completada" && existingStorageMetadata) {
      return {
        id: existing._id,
        needs_upload: false,
        already_completed: true,
        already_in_progress: false,
      };
    }

    if (
      existing && isOgcImportLeaseActive(
        existing.status,
        existing.updated_at || existing.imported_at,
        Date.now()
      )
    ) {
      return {
        id: existing._id,
        needs_upload: !existingStorageMetadata,
        already_completed: false,
        already_in_progress: true,
      };
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(!existingStorageMetadata ? {
          nombre,
          type: args.type.trim() || existing.type,
          size: args.size,
          storage_id: undefined,
        } : {}),
        status: "procesando",
        total_filas: args.total_filas,
        updated_at: Date.now(),
        completed_at: undefined,
      });
      return {
        id: existing._id,
        needs_upload: !existingStorageMetadata,
        already_completed: false,
        already_in_progress: false,
      };
    }

    const id = await ctx.db.insert("ogc_movimientos_importaciones", {
      nombre,
      type: args.type.trim() || "application/octet-stream",
      size: args.size,
      file_hash: fileHash,
      status: "procesando",
      total_filas: args.total_filas,
      movimientos_creados: 0,
      duplicados_omitidos: 0,
      rechazados: 0,
      organization_id: organizationId,
      scope_key: scopeKey,
      imported_by_id: user._id,
      imported_by_name: user.name,
      imported_at: Date.now(),
      updated_at: Date.now(),
    });
    return { id, needs_upload: true, already_completed: false, already_in_progress: false };
  },
});

export const attachImportFileDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos_importaciones"),
    storage_id: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const importRecord = await ctx.db.get(args.id);
    if (!importRecord) throw new Error("Importacion no encontrada.");
    assertImportAccess(importRecord, user);
    if (importRecord.status !== "procesando") throw new Error("La importacion ya no acepta archivos.");
    if (importRecord.storage_id) {
      if (importRecord.storage_id === args.storage_id) return { ok: true };
      throw new Error("La importacion ya tiene un archivo asociado.");
    }

    const metadata = await ctx.storage.getMetadata(args.storage_id);
    if (!metadata) throw new Error("El archivo no existe en Convex Storage.");
    if (metadata.sha256.toLowerCase() !== importRecord.file_hash) {
      throw new Error("El archivo guardado no corresponde al Excel validado.");
    }
    if (metadata.size !== importRecord.size) {
      throw new Error("El tamano del archivo guardado no coincide con el Excel validado.");
    }

    await ctx.db.patch(args.id, {
      storage_id: args.storage_id,
      type: metadata.contentType || importRecord.type,
      size: metadata.size,
      updated_at: Date.now(),
    });
    return { ok: true };
  },
});

export const completeImportDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos_importaciones"),
    duplicados_omitidos: v.number(),
    rechazados: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const importRecord = await ctx.db.get(args.id);
    if (!importRecord) throw new Error("Importacion no encontrada.");
    assertImportAccess(importRecord, user);
    if (!importRecord.storage_id) throw new Error("La importacion no tiene un archivo asociado.");

    const movements = await ctx.db
      .query("ogc_movimientos")
      .withIndex("by_importacion", (q) => q.eq("importacion_id", args.id))
      .collect();
    const duplicates = Math.max(0, Math.floor(args.duplicados_omitidos));
    const rejected = Math.max(0, Math.floor(args.rechazados));
    const status = getOgcImportCompletionStatus({
      totalRows: importRecord.total_filas,
      linkedMovements: movements.length,
      skippedDuplicates: duplicates,
      rejectedRows: rejected,
    });

    await ctx.db.patch(args.id, {
      status,
      movimientos_creados: movements.length,
      duplicados_omitidos: duplicates,
      rechazados: rejected,
      updated_at: Date.now(),
      completed_at: Date.now(),
    });
    return { ok: true, status };
  },
});

export const failImportDef = mutationDef({
  args: { id: v.id("ogc_movimientos_importaciones") },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const importRecord = await ctx.db.get(args.id);
    if (!importRecord) return { ok: true };
    assertImportAccess(importRecord, user);
    const movements = await ctx.db
      .query("ogc_movimientos")
      .withIndex("by_importacion", (q) => q.eq("importacion_id", args.id))
      .collect();
    await ctx.db.patch(args.id, {
      status: "parcial",
      movimientos_creados: movements.length,
      updated_at: Date.now(),
      completed_at: Date.now(),
    });
    return { ok: true };
  },
});

export const validateBulkCreateDef = mutationDef({
  args: {
    movimientos: v.array(ogcMovementInputValidator),
    allow_repeated_rows: v.optional(v.boolean()),
    file_hash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const organizationId = getScopedOrganizationId(user);
    const scopeKey = getImportScopeKey(user, organizationId);
    const validRows: number[] = [];
    const duplicateRows: number[] = [];
    const rejectedRows: number[] = [];
    const existingRows: number[] = [];
    const pendingDuplicateKeys = new Set<string>();
    const pendingTokens = new Set<string>();
    const fileHash = args.file_hash?.trim().toLowerCase();
    const existingImport = fileHash && /^[a-f0-9]{64}$/.test(fileHash)
      ? await ctx.db
        .query("ogc_movimientos_importaciones")
        .withIndex("by_scope_file_hash", (q) => (
          q.eq("scope_key", scopeKey).eq("file_hash", fileHash)
        ))
        .first()
      : null;
    const importedMovements = existingImport && existingImport.status !== "completada"
      ? await ctx.db.query("ogc_movimientos")
        .withIndex("by_importacion", (q) => q.eq("importacion_id", existingImport._id))
        .collect()
      : [];
    const importedByRow = new Map(importedMovements.map((movement) => [movement.fila_origen, movement]));

    for (const [index, item] of args.movimientos.entries()) {
      const row = item.fila_origen ?? index + 1;
      if (fileHash && item.captura_token) {
        rejectedRows.push(row);
        continue;
      }
      const normalized = normalizeMovementInput(item);

      if (!normalized) {
        rejectedRows.push(row);
        continue;
      }
      if (isOgcIncome(normalized)) assertIncomeManagementRole(user);

      if (normalized.proyecto) {
        const hasAccess = await checkDesarrolloAccess(ctx, normalized.proyecto);
        if (!hasAccess) {
          throw new Error("No tienes acceso a una de las obras seleccionadas.");
        }
      }

      const duplicateKey = buildDuplicateKey(normalized, organizationId);
      const importedRow = existingImport && item.fila_origen != null ? importedByRow.get(item.fila_origen) : undefined;
      if (importedRow) {
        await assertMovementAccess(ctx, importedRow, user);
        if (isActiveMovement(importedRow)) {
          validRows.push(row);
          existingRows.push(row);
        } else {
          rejectedRows.push(row);
        }
        continue;
      }
      if (item.captura_token) {
        if (pendingTokens.has(item.captura_token)) {
          rejectedRows.push(row);
          continue;
        }
        pendingTokens.add(item.captura_token);
        const captured = await findCapturedMovement(ctx, item.captura_token, user);
        if (captured) {
          if (canResumeOgcCapture(isActiveMovement(captured), buildFinancialKey(captured, captured.organization_id), buildFinancialKey(normalized, organizationId))) {
            validRows.push(row);
            existingRows.push(row);
          } else {
            rejectedRows.push(row);
          }
          continue;
        }
      }
      const duplicates = await findActiveDuplicates(ctx, duplicateKey);
      const duplicateDisposition = classifyOgcImportDuplicate(
        duplicates.map((movement) => ({
          importacionId: movement.importacion_id ? String(movement.importacion_id) : undefined,
          filaOrigen: movement.fila_origen,
        })),
        existingImport?.status !== "completada" ? String(existingImport?._id || "") || undefined : undefined,
        item.fila_origen
      );
      const isDatabaseDuplicate = duplicateDisposition === "external_duplicate" ||
        (existingImport?.status === "completada" && duplicates.length > 0);
      if (isDatabaseDuplicate || (!args.allow_repeated_rows && pendingDuplicateKeys.has(duplicateKey))) {
        duplicateRows.push(row);
      } else {
        pendingDuplicateKeys.add(duplicateKey);
        validRows.push(row);
      }
    }

    return { validRows, duplicateRows, rejectedRows, existingRows };
  },
});

export const bulkCreateDef = mutationDef({
  args: {
    movimientos: v.array(ogcMovementInputValidator),
    importacion_id: v.optional(v.id("ogc_movimientos_importaciones")),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const organizationId = getScopedOrganizationId(user);
    const importRecord = args.importacion_id ? await ctx.db.get(args.importacion_id) : null;
    if (args.importacion_id && !importRecord) throw new Error("Importacion no encontrada.");
    if (importRecord) {
      assertImportAccess(importRecord, user);
      if (importRecord.status !== "procesando" || !importRecord.storage_id) {
        throw new Error("La importacion no esta lista para recibir movimientos.");
      }
    }
    const ids: Id<"ogc_movimientos">[] = [];
    const rowResults: Array<{ row: number; id: Id<"ogc_movimientos">; disposition: "created" | "already_imported"; has_comprobante: boolean; comprobante_nombre?: string; comprobante_size?: number; factura_referencia?: string }> = [];
    const existingImportRows = args.importacion_id
      ? await ctx.db.query("ogc_movimientos")
        .withIndex("by_importacion", (q) => q.eq("importacion_id", args.importacion_id))
        .collect()
      : [];
    const existingByRow = new Map(existingImportRows.flatMap((movement) => (
      movement.fila_origen == null
        ? []
        : [[movement.fila_origen, { id: movement._id, has_comprobante: Boolean(movement.factura_comprobante), comprobante_nombre: movement.factura_comprobante?.nombre, comprobante_size: movement.factura_comprobante?.size, active: isActiveMovement(movement), factura_referencia: movement.factura_referencia }] as const]
    )));
    const pendingTokens = new Set<string>();
    const now = Date.now();
    let skippedDuplicates = 0;
    let alreadyImported = 0;
    let rejected = 0;

    for (const [index, item] of args.movimientos.entries()) {
      const row = item.fila_origen ?? index + 1;
      if ((args.importacion_id && item.captura_token) ||
        (item.captura_token && pendingTokens.has(item.captura_token))) {
        rejected += 1;
        continue;
      }
      if (item.captura_token) pendingTokens.add(item.captura_token);
      const normalized = normalizeMovementInput(item);
      if (!normalized) {
        rejected += 1;
        continue;
      }
      if (isOgcIncome(normalized)) assertIncomeManagementRole(user);

      if (normalized.proyecto) {
        const hasAccess = await checkDesarrolloAccess(ctx, normalized.proyecto);
        if (!hasAccess) {
          throw new Error("No tienes acceso a una de las obras seleccionadas.");
        }
      }

      const existingRow = args.importacion_id ? existingByRow.get(row) : undefined;
      if (existingRow) {
        const storedMovement = await ctx.db.get(existingRow.id);
        if (!storedMovement) {
          rejected += 1;
          continue;
        }
        await assertMovementAccess(ctx, storedMovement, user);
        if (isOgcIncome(storedMovement)) assertIncomeManagementRole(user);
        if (!existingRow.active) {
          rejected += 1;
          continue;
        }
        alreadyImported += 1;
        rowResults.push({ row, id: existingRow.id, disposition: "already_imported", has_comprobante: existingRow.has_comprobante, comprobante_nombre: existingRow.comprobante_nombre, comprobante_size: existingRow.comprobante_size, factura_referencia: existingRow.factura_referencia });
        continue;
      }

      const duplicateKey = buildDuplicateKey(normalized, organizationId);
      const captured = await findCapturedMovement(ctx, item.captura_token, user);
      if (captured) {
        if (!canResumeOgcCapture(isActiveMovement(captured), buildFinancialKey(captured, captured.organization_id), buildFinancialKey(normalized, organizationId))) {
          rejected += 1;
          continue;
        }
        alreadyImported += 1;
        rowResults.push({ row, id: captured._id, disposition: "already_imported", has_comprobante: Boolean(captured.factura_comprobante), comprobante_nombre: captured.factura_comprobante?.nombre, comprobante_size: captured.factura_comprobante?.size, factura_referencia: captured.factura_referencia });
        continue;
      }
      const duplicates = await findActiveDuplicates(ctx, duplicateKey);
      const duplicateDisposition = classifyOgcImportDuplicate(
        duplicates.map((movement) => ({
          importacionId: movement.importacion_id ? String(movement.importacion_id) : undefined,
          filaOrigen: movement.fila_origen,
        })),
        args.importacion_id ? String(args.importacion_id) : undefined,
        item.fila_origen
      );
      if (duplicateDisposition !== "create") {
        if (duplicateDisposition === "already_imported") {
          alreadyImported += 1;
          const resumed = duplicates.find((movement) => (
            movement.importacion_id === args.importacion_id && movement.fila_origen === item.fila_origen
          ));
          if (resumed) rowResults.push({ row, id: resumed._id, disposition: "already_imported", has_comprobante: Boolean(resumed.factura_comprobante), comprobante_nombre: resumed.factura_comprobante?.nombre, comprobante_size: resumed.factura_comprobante?.size, factura_referencia: resumed.factura_referencia });
        } else {
          skippedDuplicates += 1;
        }
        continue;
      }

      const deliveryNote = normalizeDeliveryNoteInput(item);
      const id = await ctx.db.insert("ogc_movimientos", {
        ...normalized,
        archivo_origen: importRecord?.nombre || item.archivo_origen,
        fila_origen: item.fila_origen,
        importacion_id: args.importacion_id,
        captura_token: item.captura_token,
        ...deliveryNote,
        status: "activo",
        duplicate_key: duplicateKey,
        reconciled: false,
        organization_id: organizationId,
        created_by_id: user._id,
        created_by_name: user.name,
        created_at: now,
      });

      const after = await ctx.db.get(id);
      if (after) {
        await auditMovement(ctx, {
          movimiento_id: id,
          action: "created",
          user,
          organization_id: organizationId,
          after,
        });
      }

      ids.push(id);
      rowResults.push({ row, id, disposition: "created", has_comprobante: false, factura_referencia: normalized.factura_referencia });
      if (args.importacion_id) existingByRow.set(row, { id, has_comprobante: false, comprobante_nombre: undefined, comprobante_size: undefined, active: true, factura_referencia: normalized.factura_referencia });
    }

    if (args.importacion_id) {
      await ctx.db.patch(args.importacion_id, { updated_at: Date.now() });
    }

    return { created: ids.length, ids, rowResults, skippedDuplicates, alreadyImported, rejected };
  },
});
