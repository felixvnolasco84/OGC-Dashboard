import { v } from "convex/values";
import {
  assertCanWrite,
  checkDesarrolloAccess,
  hasGlobalAdminAccess,
} from "../../permissions";
import { normalizeOgcInvoiceReference } from "../../ogcInvoiceRules";
import { isOgcIncome, normalizeOgcClassification } from "../../ogcClassificationRules";
import { assertIncomeManagementRole } from "../../ingresoRules";
import { mutationDef } from "../endpointDef";
import {
  MAX_INVOICE_PROOF_SIZE,
  acceptedInvoiceProofName,
  assertMovementAccess,
  auditMovement,
  buildDuplicateKey,
  findActiveDuplicate,
  invoiceProofValidator,
  isActiveMovement,
  normalizeMovementInput,
  type OgcMovement,
} from "./helpers";

/** Operator-only repair, with a reviewed source and optimistic concurrency checks. */
export const recategorizeFromSourceDef = mutationDef({
  args: {
    actor_id: v.id("users"),
    source_file: v.string(),
    source_hash: v.string(),
    dry_run: v.optional(v.boolean()),
    corrections: v.array(v.object({
      id: v.id("ogc_movimientos"),
      expected: v.object({
        tipo: v.string(), categoria: v.string(), monto: v.number(), fecha: v.string(),
        moneda: v.string(), descripcion: v.optional(v.string()),
        proyecto: v.optional(v.id("desarrollos")), fila_origen: v.optional(v.number()),
        updated_at: v.optional(v.number()),
      }),
      tipo: v.string(), categoria: v.string(), source_rows: v.array(v.number()),
    })),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actor_id);
    if (!actor || !hasGlobalAdminAccess(actor)) throw new Error("La reparación requiere un administrador global.");
    if (!/^[a-f0-9]{64}$/i.test(args.source_hash) || !args.source_file.trim()) throw new Error("Fuente inválida.");
    if (args.corrections.length > 100 || new Set(args.corrections.map(c => c.id)).size !== args.corrections.length) {
      throw new Error("El lote debe tener hasta 100 movimientos únicos.");
    }
    const planned = [];
    for (const correction of args.corrections) {
      const before = await ctx.db.get(correction.id);
      if (!before || !isActiveMovement(before) || before.archivo_origen !== args.source_file) {
        throw new Error(`Movimiento fuera de la fuente: ${correction.id}`);
      }
      for (const field of ["monto", "fecha", "moneda", "descripcion", "proyecto", "fila_origen"] as const) {
        if (before[field] !== correction.expected[field]) throw new Error(`El movimiento cambió: ${correction.id} (${field})`);
      }
      if (!correction.source_rows.length || correction.source_rows.some(row => !Number.isInteger(row) || row < 2)) {
        throw new Error("La corrección requiere las filas del Excel que la respaldan.");
      }
      const classification = normalizeOgcClassification({ tipo: correction.tipo, categoria: correction.categoria });
      if (!classification.tipo || classification.tipo !== correction.tipo || classification.categoria !== correction.categoria) {
        throw new Error("Clasificación de destino inválida.");
      }
      if (classification.tipo !== "ingreso" && (before.factura_referencia || before.factura_comprobante)) {
        throw new Error(`El movimiento tiene evidencia de factura: ${correction.id}`);
      }
      if (before.tipo === classification.tipo && before.categoria === classification.categoria) continue;
      for (const field of ["tipo", "categoria", "updated_at"] as const) {
        if (before[field] !== correction.expected[field]) throw new Error(`El movimiento cambió: ${correction.id} (${field})`);
      }
      const after = { ...before, tipo: classification.tipo, categoria: classification.categoria };
      planned.push({ before, after, sourceRows: correction.source_rows });
    }
    if (args.dry_run === false) {
      for (const { before, after, sourceRows } of planned) {
        await ctx.db.patch(before._id, {
          tipo: after.tipo, categoria: after.categoria,
          duplicate_key: buildDuplicateKey(after, before.organization_id),
          updated_by_id: actor._id, updated_by_name: actor.name, updated_at: Date.now(),
        });
        const saved = await ctx.db.get(before._id);
        if (saved) await auditMovement(ctx, {
          movimiento_id: before._id, action: "recategorized", user: actor,
          organization_id: before.organization_id, before, after: saved,
          reason: `Recategorización según ${args.source_file}, filas ${sourceRows.join(", ")}; SHA-256 ${args.source_hash}`,
        });
      }
    }
    return {
      dryRun: args.dry_run !== false,
      count: planned.length,
      corrections: planned.map(({ before, after }) => ({
        id: before._id, before: { tipo: before.tipo, categoria: before.categoria },
        after: { tipo: after.tipo, categoria: after.categoria }, monto: before.monto,
      })),
    };
  },
});

export const updateDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos"),
    patch: v.object({
      tipo: v.optional(v.string()),
      categoria: v.optional(v.string()),
      monto: v.optional(v.number()),
      fecha: v.optional(v.string()),
      descripcion: v.optional(v.string()),
      moneda: v.optional(v.string()),
      tipo_cambio: v.optional(v.number()),
      proyecto: v.optional(v.union(v.id("desarrollos"), v.null())),
    }),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const before = await ctx.db.get(args.id);
    if (!before) throw new Error("Movimiento no encontrado.");
    await assertMovementAccess(ctx, before, user);
    if (isOgcIncome(before)) assertIncomeManagementRole(user);
    if (!isActiveMovement(before)) throw new Error("Solo se pueden editar movimientos activos.");

    const projectPatch = "proyecto" in args.patch
      ? args.patch.proyecto === null ? undefined : args.patch.proyecto
      : before.proyecto;

    if (projectPatch) {
      const hasAccess = await checkDesarrolloAccess(ctx, projectPatch);
      if (!hasAccess) throw new Error("No tienes acceso a la obra seleccionada.");
    }

    const normalized = normalizeMovementInput({
      tipo: args.patch.tipo ?? before.tipo,
      categoria: args.patch.categoria ?? before.categoria,
      monto: args.patch.monto ?? before.monto,
      fecha: args.patch.fecha ?? before.fecha,
      descripcion: args.patch.descripcion ?? before.descripcion,
      moneda: args.patch.moneda ?? before.moneda,
      tipo_cambio: args.patch.tipo_cambio ?? before.tipo_cambio,
      proyecto: projectPatch,
      factura_referencia: before.factura_referencia,
    });
    if (!normalized) throw new Error("Movimiento invalido.");
    if (isOgcIncome(normalized)) assertIncomeManagementRole(user);
    if (before.factura_comprobante && normalized.tipo !== "ingreso") {
      throw new Error("Quita el comprobante de factura antes de cambiar el ingreso a costo.");
    }

    const organizationId = before.organization_id;
    const duplicateKey = buildDuplicateKey(normalized, organizationId);
    const duplicate = await findActiveDuplicate(ctx, duplicateKey, args.id);
    if (duplicate) {
      throw new Error("Ya existe un movimiento activo con los mismos datos.");
    }

    await ctx.db.patch(args.id, {
      ...normalized,
      duplicate_key: duplicateKey,
      updated_by_id: user._id,
      updated_by_name: user.name,
      updated_at: Date.now(),
    });

    const after = await ctx.db.get(args.id);
    if (after) {
      await auditMovement(ctx, {
        movimiento_id: args.id,
        action: "updated",
        reason: args.reason,
        user,
        organization_id: before.organization_id,
        before,
        after,
      });
    }

    return { ok: true };
  },
});

export const setInvoiceEvidenceDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos"),
    referencia: v.string(),
    comprobante: v.optional(invoiceProofValidator),
    remove_comprobante: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const before = await ctx.db.get(args.id);
    if (!before) throw new Error("Movimiento no encontrado.");
    await assertMovementAccess(ctx, before, user);
    assertIncomeManagementRole(user);
    if (!isActiveMovement(before) || before.tipo !== "ingreso") {
      throw new Error("Solo se puede vincular una factura a un ingreso OGC activo.");
    }
    if (args.comprobante && args.remove_comprobante) {
      throw new Error("No se puede agregar y quitar el comprobante a la vez.");
    }

    const referencia = normalizeOgcInvoiceReference(args.referencia);
    if (referencia && referencia.length > 120) throw new Error("La referencia no puede exceder 120 caracteres.");
    const currentProof = before.factura_comprobante;
    const proof = args.remove_comprobante ? undefined : args.comprobante || currentProof;
    if (proof && !referencia) throw new Error("El comprobante requiere folio o referencia.");

    let verifiedProof: OgcMovement["factura_comprobante"] = proof;
    if (args.comprobante) {
      const name = args.comprobante.nombre.trim();
      const metadata = await ctx.storage.getMetadata(args.comprobante.storage_id);
      const contentType = metadata?.contentType || args.comprobante.type;
      const expectedType = name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/";
      if (!name || !acceptedInvoiceProofName.test(name) || !metadata ||
        metadata.size <= 0 || metadata.size > MAX_INVOICE_PROOF_SIZE ||
        metadata.size !== args.comprobante.size ||
        !(expectedType === "application/pdf" ? contentType === "application/pdf" : contentType.startsWith("image/"))) {
        throw new Error("El comprobante debe ser PDF o imagen de hasta 20 MB.");
      }
      verifiedProof = {
        storage_id: args.comprobante.storage_id,
        nombre: name,
        type: contentType,
        size: metadata.size,
        uploaded_at: Date.now(),
      };
    }

    const duplicateKey = buildDuplicateKey({ ...before, factura_referencia: referencia }, before.organization_id);
    if (await findActiveDuplicate(ctx, duplicateKey, args.id)) {
      throw new Error("Ya existe un ingreso activo con los mismos datos y referencia.");
    }

    await ctx.db.patch(args.id, {
      factura_referencia: referencia,
      factura_comprobante: verifiedProof,
      duplicate_key: duplicateKey,
      updated_by_id: user._id,
      updated_by_name: user.name,
      updated_at: Date.now(),
    });
    if (currentProof && currentProof.storage_id !== verifiedProof?.storage_id) {
      await ctx.db.insert("financial_document_history", {
        parent_type: "ogc_factura_comprobante",
        parent_id: String(args.id),
        proyecto: before.proyecto,
        organization_id: before.organization_id,
        storage_id: currentProof.storage_id,
        nombre: currentProof.nombre,
        type: currentProof.type,
        size: currentProof.size,
        referencia: before.factura_referencia,
        replaced_at: Date.now(),
        replaced_by_id: user._id,
        replaced_by_name: user.name,
      });
    }
    const after = await ctx.db.get(args.id);
    if (after) await auditMovement(ctx, {
      movimiento_id: args.id,
      action: "invoice_evidence_updated",
      user,
      organization_id: before.organization_id,
      before,
      after,
    });
    return { ok: true };
  },
});

export const voidMovementDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const before = await ctx.db.get(args.id);
    if (!before) throw new Error("Movimiento no encontrado.");
    await assertMovementAccess(ctx, before, user);
    if (isOgcIncome(before)) assertIncomeManagementRole(user);
    if (!isActiveMovement(before)) throw new Error("Este movimiento ya no esta activo.");

    const reason = args.reason.trim();
    if (!reason) throw new Error("Captura un motivo de anulacion.");

    await ctx.db.patch(args.id, {
      status: "anulado",
      void_reason: reason,
      voided_by_id: user._id,
      voided_by_name: user.name,
      voided_at: Date.now(),
      updated_by_id: user._id,
      updated_by_name: user.name,
      updated_at: Date.now(),
    });

    const after = await ctx.db.get(args.id);
    if (after) {
      await auditMovement(ctx, {
        movimiento_id: args.id,
        action: "voided",
        reason,
        user,
        organization_id: before.organization_id,
        before,
        after,
      });
    }

    return { ok: true };
  },
});

export const reconcileDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos"),
    reconciled: v.boolean(),
    reference: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const before = await ctx.db.get(args.id);
    if (!before) throw new Error("Movimiento no encontrado.");
    await assertMovementAccess(ctx, before, user);
    if (isOgcIncome(before)) assertIncomeManagementRole(user);
    if (!isActiveMovement(before)) throw new Error("Solo se pueden conciliar movimientos activos.");

    await ctx.db.patch(args.id, {
      reconciled: args.reconciled,
      reconciliation_reference: args.reconciled ? args.reference?.trim() || undefined : undefined,
      reconciliation_note: args.reconciled ? args.note?.trim() || undefined : undefined,
      reconciled_by_id: args.reconciled ? user._id : undefined,
      reconciled_by_name: args.reconciled ? user.name : undefined,
      reconciled_at: args.reconciled ? Date.now() : undefined,
      updated_by_id: user._id,
      updated_by_name: user.name,
      updated_at: Date.now(),
    });

    const after = await ctx.db.get(args.id);
    if (after) {
      await auditMovement(ctx, {
        movimiento_id: args.id,
        action: args.reconciled ? "reconciled" : "unreconciled",
        user,
        organization_id: before.organization_id,
        before,
        after,
      });
    }

    return { ok: true };
  },
});

export const markDuplicateDef = mutationDef({
  args: {
    id: v.id("ogc_movimientos"),
    duplicate_of: v.optional(v.id("ogc_movimientos")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    const before = await ctx.db.get(args.id);
    if (!before) throw new Error("Movimiento no encontrado.");
    await assertMovementAccess(ctx, before, user);
    if (isOgcIncome(before)) assertIncomeManagementRole(user);
    if (!isActiveMovement(before)) throw new Error("Este movimiento ya no esta activo.");

    if (args.duplicate_of) {
      if (args.duplicate_of === args.id) throw new Error("Un movimiento no puede duplicarse contra si mismo.");
      const original = await ctx.db.get(args.duplicate_of);
      if (!original) throw new Error("Movimiento original no encontrado.");
      await assertMovementAccess(ctx, original, user);
    }

    await ctx.db.patch(args.id, {
      status: "duplicado",
      duplicate_of: args.duplicate_of,
      updated_by_id: user._id,
      updated_by_name: user.name,
      updated_at: Date.now(),
    });

    const after = await ctx.db.get(args.id);
    if (after) {
      await auditMovement(ctx, {
        movimiento_id: args.id,
        action: "marked_duplicate",
        reason: args.reason,
        user,
        organization_id: before.organization_id,
        before,
        after,
      });
    }

    return { ok: true };
  },
});
