import { internal } from "../../_generated/api";
import type { Infer } from "convex/values";
import type { MutationCtx } from "../../_generated/server";
import { assertBudgetReady } from "../../budgetImportGuard";
import { feeConceptInputValidator } from "../../feeConceptValidators";
import { validateIndirectosPercentage } from "../../indirectosRules";
import { findProjectDocumentRoot } from "../../projectDocumentFolders";
import { deleteProjectImportHistory } from "../../laborImportHistory";
import { deleteProjectionHistory } from "../../projectionImportHistory";
import { deleteProjectIncomeHistory } from "../../incomeImportHistory";
import { deleteProjectProgramHistory } from "../../programaObraImportHistory";
import { QueryCtx } from "../../_generated/server";
import { Doc } from "../../_generated/dataModel";
import { v, ConvexError } from "convex/values";
import {
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
  getScopedOrganizationId,
  hasAdminAccess,
  hasGlobalAdminAccess,
} from "../../permissions";
import { isValidProjectLocationKey } from "../../project_locations";
import { getHonorariosModo } from "../../honorariosRules";
import { updateHonorariosMonto } from "../../functions";
import {
  feeConfigValidators,
  proposedFeeProject,
  feeConfig,
  feeConfigChanged,
  loadFeeImpactRecords,
  feeImpactScope,
  feeBudgetScenario,
  persistFeeProjectTotals,
  type FeeProposal,
} from "../../projectFeeImpact";
import { mapReadBatches } from "../../queryReads";
import { mutationDef, queryDef } from "../endpointDef";
import {
  calculateOgcFormulaTotals,
  getMonthlyStructureTotal,
  normalizeExchangeRates,
  parseReportDate,
  summarizeProjectPaymentRecords,
  type PnlPeriod,
} from "./pnlHelpers";

export const nullableProjectLocationValidator = v.union(v.string(), v.null());

// Create new project
export const createBudgetProjectRecordArgs = v.object({
        nombre: v.string(),
        descripcion: v.string(),
        image: v.string(),
        ubicacion: v.optional(v.string()),
        status: v.optional(v.string()),
        fecha_creacion: v.optional(v.string()),
        indirectos_porcentaje: v.optional(v.number()),
        honorarios_porcentaje: v.optional(v.number()),
    });

export async function createBudgetProjectRecord(ctx: MutationCtx, args: Infer<typeof createBudgetProjectRecordArgs>) {
        const currentUser = await getCurrentUserOrThrow(ctx);
        if (!hasAdminAccess(currentUser)) {
            throw new Error("Unauthorized: Admin access required");
        }

        if (args.ubicacion && !(await isValidProjectLocationKey(ctx, args.ubicacion))) {
            throw new Error("La ubicación seleccionada no existe");
        }

        const organizationId = getScopedOrganizationId(currentUser);
        validateIndirectosPercentage(args.indirectos_porcentaje);
        const project = await ctx.db.insert("desarrollos", {
            nombre: args.nombre,
            descripcion: args.descripcion,
            image: args.image,
            ...(args.ubicacion ? { ubicacion: args.ubicacion } : {}),
            status: args.status || "Activo",
            fecha_creacion: args.fecha_creacion || new Date().toLocaleDateString("es-MX", {
                day: "2-digit",
                month: "short",
                year: "numeric",
            }),
            ...(args.indirectos_porcentaje !== undefined ? { indirectos_porcentaje: args.indirectos_porcentaje } : {}),
            honorarios_porcentaje: args.honorarios_porcentaje || 0,
            honorarios_monto: 0, // Initial value, will be calculated by triggers
            ...(organizationId ? { organization_id: organizationId } : {}),
        });

        if (organizationId && !currentUser.allowed_desarrollos.includes(project)) {
            await ctx.db.patch(currentUser._id, {
                allowed_desarrollos: [...currentUser.allowed_desarrollos, project],
            });
        }

        return project;
}

// Old tabs must reload instead of silently creating another unbacked budget.
export const createDef = mutationDef({ args: createBudgetProjectRecordArgs, handler: async (ctx) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (!hasAdminAccess(user)) throw new Error("Unauthorized: Admin access required");
    throw new ConvexError("Actualiza la página y confirma el Excel desde Agregar proyecto para conservar su archivo original.");
} });

// Update project
export const loadReviewedFeeRecords = async (ctx: QueryCtx, project: Doc<"desarrollos">, user: Doc<"users">) => {
    const records = await loadFeeImpactRecords(ctx, project);
    records.movements = records.movements.filter(m => hasGlobalAdminAccess(user) || !m.organization_id || m.organization_id === getScopedOrganizationId(user));
    return records;
};

export const inspectFeeImpact = async (ctx: QueryCtx, project: Doc<"desarrollos">, proposal: FeeProposal, user: Doc<"users">) => {
    const records = await loadReviewedFeeRecords(ctx, project, user);
    const proposed = proposedFeeProject(project, proposal, records);
    const expectedImpact = await feeImpactScope(project, proposed, records);
    const dates = [...records.transactions, ...records.movements].map(r => parseReportDate(r.fecha)).filter((d): d is Date => Boolean(d));
    const start = dates.length ? new Date(Math.min(...dates.map(d => d.getTime()))) : new Date(2026, 9, 1);
    const end = dates.length ? new Date(Math.max(...dates.map(d => d.getTime()))) : new Date(2026, 9, 1);
    end.setHours(23, 59, 59, 999);
    const period: PnlPeriod = { year: start.getFullYear(), cutoffMonth: 12, start, end, currentMonthKey: "" };
    const rates = normalizeExchangeRates();
    const evaluate = (p: Doc<"desarrollos">) => {
        const payments = summarizeProjectPaymentRecords(p, period, rates, { ...records, metrics: null });
        const totals = calculateOgcFormulaTotals(p, period, rates, records.movements, payments);
        const monthly = Object.fromEntries(Object.entries(totals.monthlyOgcMovements).map(([key, month]) => [key, {
            baseHonorarios: month.baseHonorarios,
            baseIndirectos: month.baseIndirectos,
            honorarios: month.honorarios,
            indirectosAutomaticos: month.indirectosAutomaticos,
            indirectosHistoricos: month.indirectos - month.indirectosAutomaticos,
            indirectos: month.indirectos,
            costoHistorico: month.indirectosLegacyCosto,
            costosReales: month.structureBreakdown.indirectos_reales || 0,
            saldoIndirectos: month.indirectos - month.indirectosLegacyCosto - (month.structureBreakdown.indirectos_reales || 0),
            ebitda: month.honorarios + month.indirectos - month.indirectosLegacyCosto - getMonthlyStructureTotal(month),
        }]));
        return { baseHonorarios: payments.baseHonorarios, baseIndirectos: payments.baseIndirectos,
            honorarios: totals.honorarios, indirectosAutomaticos: payments.indirectosAutomaticos,
            indirectosHistoricos: totals.indirectos - payments.indirectosAutomaticos, indirectos: totals.indirectos,
            costoHistorico: totals.indirectosLegacyCosto, costosReales: totals.costosRealesIndirectos,
            saldoIndirectos: totals.saldoIndirectos, ebitda: totals.ebitda, monthly };
    };
    const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return {
        status: "ready" as const, expectedImpact,
        beforeConfig: feeConfig(project), afterConfig: feeConfig(proposed),
        budgetCurrency: project.moneda_principal || "MXN", rates,
        beforeBudget: feeBudgetScenario(project, records, false),
        afterBudget: feeBudgetScenario(proposed, records, feeConfigChanged(project, proposed)),
        beforePnl: evaluate(project), afterPnl: evaluate(proposed),
        period: { start: dates.length ? iso(start) : null, end: dates.length ? iso(end) : null },
        counts: { transactions: records.transactions.length, payments: records.pagos.length,
            paid: records.transactions.filter(t => t.status === "Pagado").length,
            invalidDates: records.transactions.filter(t => !parseReportDate(t.fecha)).length },
        currencies: [...new Set(records.transactions.map(t => t.moneda || "MXN"))].sort(),
    };
};

export const previewFeeImpactDef = queryDef({
    args: { id: v.id("desarrollos"), ...feeConfigValidators, refresh: v.optional(v.number()) },
    handler: async (ctx, args) => {
        const { id } = args;
        const proposal: FeeProposal = { honorarios_porcentaje: args.honorarios_porcentaje,
            honorarios_modo: args.honorarios_modo, indirectos_porcentaje: args.indirectos_porcentaje,
            excluded_partidas_honorarios: args.excluded_partidas_honorarios, fee_concepts: args.fee_concepts };
        try {
            const user = await getCurrentUserOrThrow(ctx);
            if (!hasAdminAccess(user) || !(await checkDesarrolloAccess(ctx, id))) throw new Error("No tienes permiso para revisar este proyecto.");
            const project = await ctx.db.get(id);
            if (!project) throw new Error("El proyecto ya no existe.");
            return await inspectFeeImpact(ctx, project, proposal, user);
        } catch (error) {
            return { status: "error" as const, message: error instanceof Error ? error.message : "No se pudo calcular el impacto completo." };
        }
    },
});

// Financial saves explicitly rebuild their derived totals from the reviewed
// snapshot. Per-row triggers would reread the entire history for each root.
export const updateDef = mutationDef({
    args: {
        id: v.id("desarrollos"),
        nombre: v.optional(v.string()),
        descripcion: v.optional(v.string()),
        image: v.optional(v.string()),
        ubicacion: v.optional(nullableProjectLocationValidator),
        status: v.optional(v.string()),
        fecha_creacion: v.optional(v.string()),
        indirectos_porcentaje: v.optional(v.number()),
        honorarios_porcentaje: v.optional(v.number()),
        excluded_partidas_honorarios: v.optional(v.array(v.id("partidas"))),
        honorarios_modo: v.optional(v.union(v.literal("automatico"), v.literal("transacciones"))),
        fee_concepts: v.optional(v.array(feeConceptInputValidator)),
        expected_impact: v.optional(v.string()),
        expected_fields: v.optional(v.object({
            nombre: v.optional(v.union(v.string(), v.null())),
            descripcion: v.optional(v.union(v.string(), v.null())),
            status: v.optional(v.union(v.string(), v.null())),
            ubicacion: v.optional(v.union(v.string(), v.null())),
        })),
    },
    handler: async (ctx, args) => {
        const { id, expected_impact, expected_fields, ...rest } = args;
        const currentUser = await getCurrentUserOrThrow(ctx);
        if (!hasAdminAccess(currentUser)) {
            throw new Error("Unauthorized: Admin access required");
        }

        const hasAccess = await checkDesarrolloAccess(ctx, id);
        if (!hasAccess) {
            throw new Error("Unauthorized: Project belongs to another organization");
        }

        await assertBudgetReady(ctx, id);
        const existing = await ctx.db.get(id);
        if (!existing) throw new Error("El proyecto ya no existe.");
        for (const [field, expected] of Object.entries(expected_fields || {})) {
            if (expected !== undefined && (existing[field as keyof typeof expected_fields] ?? null) !== expected) {
                throw new Error(`El campo ${field} cambió mientras editabas. Revisa los valores actuales; tu borrador se conserva.`);
            }
        }

        if (
            rest.ubicacion !== undefined &&
            rest.ubicacion !== null &&
            !(await isValidProjectLocationKey(ctx, rest.ubicacion))
        ) {
            throw new Error("La ubicación seleccionada no existe");
        }

        const updateData = Object.fromEntries(
            Object.entries(rest)
                .filter(([, value]) => value !== undefined)
                .map(([key, value]) => [key, key === "ubicacion" && value === null ? undefined : value])
        );
        validateIndirectosPercentage(args.indirectos_porcentaje);
        const proposal: FeeProposal = {
            honorarios_porcentaje: args.honorarios_porcentaje,
            honorarios_modo: args.honorarios_modo,
            indirectos_porcentaje: args.indirectos_porcentaje,
            excluded_partidas_honorarios: args.excluded_partidas_honorarios,
            fee_concepts: args.fee_concepts,
        };
        const records = expected_impact || Object.values(proposal).some(value => value !== undefined)
            ? await loadReviewedFeeRecords(ctx, existing, currentUser) : undefined;
        const proposed = proposedFeeProject(existing, proposal, records);
        const financialChanged = feeConfigChanged(existing, proposed);
        if (financialChanged || expected_impact) {
            if (!expected_impact) throw new Error("Revisa el impacto financiero antes de guardar.");
            // A reviewed financial proposal must not silently become a no-op after
            // another user applies it, possibly together with different settings.
            const scope = await feeImpactScope(existing, proposed, records!);
            if (scope !== expected_impact) throw new Error("El impacto cambió mientras lo revisabas. Revisa la actualización antes de guardar.");
        }
        if (args.fee_concepts !== undefined) updateData.fee_concepts = proposed.fee_concepts;
        await ctx.db.patch(id, updateData);
        if (financialChanged) await persistFeeProjectTotals(ctx, existing, proposed, records!);
        if (args.nombre !== undefined) {
            const root = await findProjectDocumentRoot(ctx, id);
            if (root) await ctx.db.patch(root._id, { nombre: args.nombre, updated_at: Date.now() });
        }
    },
});

// Batch size for paginated deletes to avoid hitting read limits
export const BATCH_SIZE = 100;

// Delete project and all related data (cascade delete)
// Uses rawMutation to bypass triggers and avoid timeout during bulk deletes
// Deletes in batches to avoid hitting the 4096 read limit
export const deleteProjectDef = mutationDef({
    args: {
        id: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        const currentUser = await getCurrentUserOrThrow(ctx);
        if (!hasAdminAccess(currentUser)) {
            throw new Error("Unauthorized: Admin access required");
        }

        const hasAccess = await checkDesarrolloAccess(ctx, args.id);
        if (!hasAccess) {
            throw new Error("Unauthorized: Project belongs to another organization");
        }

        // Verify the project exists
        const project = await ctx.db.get(args.id);
        if (!project) {
            throw new Error("Project not found");
        }

        let deletedPagos = 0;
        let deletedTransacciones = 0;
        let deletedPartidas = 0;
        let deletedDocumentos = 0;
        let deletedMeticas = 0;
        let deletedProjectedTransactions = 0;
        let deletedWeeklyTotals = 0;
        let deletedBitacora = 0;
        let deletedPhotoComments = 0;
        let deletedReportSubscriptions = 0;
        let deletedReportRuns = 0;
        let deletedReportArtifacts = 0;
        let deletedReportDeliveries = 0;
        const appwriteFileIds: string[] = [];

        // 1. Delete pagos in batches (paginate to avoid too many reads)
        // First get transacciones in bounded batches (all batch docs are deleted before the next take)
        let transaccionesCursor = await ctx.db
            .query("transacciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (transaccionesCursor.length > 0) {
            const pagosGroups = await mapReadBatches(
                transaccionesCursor,
                (transaccion): Promise<Doc<"pagos">[]> =>
                    ctx.db
                        .query("pagos")
                        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaccion._id))
                        .collect(),
            );
            const pagosToDelete = pagosGroups.flat();
            await mapReadBatches(pagosToDelete, (pago) => ctx.db.delete(pago._id));
            deletedPagos += pagosToDelete.length;

            await mapReadBatches(transaccionesCursor, (t) => ctx.db.delete(t._id));
            deletedTransacciones += transaccionesCursor.length;

            transaccionesCursor = await ctx.db
                .query("transacciones")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 2. Delete documentos in batches (and collect file IDs)
        let documentosCursor = await ctx.db
            .query("documentos")
            .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (documentosCursor.length > 0) {
            for (const doc of documentosCursor) {
                if (doc.image) appwriteFileIds.push(doc.image);
            }
            const commentGroups = await mapReadBatches(
                documentosCursor,
                (doc): Promise<Doc<"photo_comments">[]> =>
                    ctx.db
                        .query("photo_comments")
                        .withIndex("by_photo", (q) => q.eq("photo_id", doc._id))
                        .collect(),
            );
            const commentsToDelete = commentGroups.flat();
            await mapReadBatches(commentsToDelete, (comment) => ctx.db.delete(comment._id));
            deletedPhotoComments += commentsToDelete.length;

            await mapReadBatches(documentosCursor, (doc) => ctx.db.delete(doc._id));
            deletedDocumentos += documentosCursor.length;

            documentosCursor = await ctx.db
                .query("documentos")
                .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 3. Delete partidas in batches
        let partidasCursor = await ctx.db
            .query("partidas")
            .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (partidasCursor.length > 0) {
            await mapReadBatches(partidasCursor, (p) => ctx.db.delete(p._id));
            deletedPartidas += partidasCursor.length;

            partidasCursor = await ctx.db
                .query("partidas")
                .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 4. Delete bitacora entries in batches
        let bitacoraCursor = await ctx.db
            .query("bitacora")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (bitacoraCursor.length > 0) {
            await mapReadBatches(bitacoraCursor, (b) => ctx.db.delete(b._id));
            deletedBitacora += bitacoraCursor.length;

            bitacoraCursor = await ctx.db
                .query("bitacora")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 5. Delete meticas_presupuesto (usually just one per project)
        const meticas = await ctx.db
            .query("meticas_presupuesto")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .collect();
        await mapReadBatches(meticas, (m) => ctx.db.delete(m._id));
        deletedMeticas += meticas.length;

        // 6. Delete projected_transactions in batches
        let projectedCursor = await ctx.db
            .query("projected_transactions")
            .withIndex("by_proyecto_partida", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (projectedCursor.length > 0) {
            await mapReadBatches(projectedCursor, (pt) => ctx.db.delete(pt._id));
            deletedProjectedTransactions += projectedCursor.length;

            projectedCursor = await ctx.db
                .query("projected_transactions")
                .withIndex("by_proyecto_partida", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 7. Delete weekly_projected_totals in batches
        let weeklyCursor = await ctx.db
            .query("weekly_projected_totals")
            .withIndex("by_proyecto_week", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);

        while (weeklyCursor.length > 0) {
            await mapReadBatches(weeklyCursor, (wt) => ctx.db.delete(wt._id));
            deletedWeeklyTotals += weeklyCursor.length;

            weeklyCursor = await ctx.db
                .query("weekly_projected_totals")
                .withIndex("by_proyecto_week", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        // 8. Delete financial report history and its Convex Storage files.
        // Deliveries reference artifacts/runs, so remove them first.
        let reportDeliveries = await ctx.db
            .query("report_deliveries")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);
        while (reportDeliveries.length > 0) {
            for (const delivery of reportDeliveries) {
                await ctx.db.delete(delivery._id);
                deletedReportDeliveries++;
            }
            reportDeliveries = await ctx.db
                .query("report_deliveries")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        let reportArtifacts = await ctx.db
            .query("report_artifacts")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);
        while (reportArtifacts.length > 0) {
            for (const artifact of reportArtifacts) {
                if (artifact.storage_id) await ctx.storage.delete(artifact.storage_id);
                if (artifact.snapshot_storage_id) {
                    await ctx.storage.delete(artifact.snapshot_storage_id);
                }
                await ctx.db.delete(artifact._id);
                deletedReportArtifacts++;
            }
            reportArtifacts = await ctx.db
                .query("report_artifacts")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        let reportRuns = await ctx.db
            .query("report_runs")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);
        while (reportRuns.length > 0) {
            for (const run of reportRuns) {
                await ctx.db.delete(run._id);
                deletedReportRuns++;
            }
            reportRuns = await ctx.db
                .query("report_runs")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        let reportSubscriptions = await ctx.db
            .query("report_subscriptions")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .take(BATCH_SIZE);
        while (reportSubscriptions.length > 0) {
            for (const subscription of reportSubscriptions) {
                await ctx.db.delete(subscription._id);
                deletedReportSubscriptions++;
            }
            reportSubscriptions = await ctx.db
                .query("report_subscriptions")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
                .take(BATCH_SIZE);
        }

        await deleteProjectImportHistory(ctx, args.id);
        await deleteProjectionHistory(ctx, { kind: "expense", project_id: args.id });
        await deleteProjectIncomeHistory(ctx, args.id);
        await deleteProjectProgramHistory(ctx, args.id);
        const budgetAttempts = await ctx.db.query("budget_creation_attempts").withIndex("by_proyecto", q => q.eq("proyecto", args.id)).collect();
        for (const attempt of budgetAttempts) await ctx.scheduler.runAfter(0, internal.budgetCreationHistory.purgeDeleted, { attempt_id: attempt._id });

        // 9. Finally, delete the proyecto itself
        await ctx.db.delete(args.id);

        return {
            success: true,
            deletedPartidas,
            deletedPagos,
            deletedTransacciones,
            deletedDocumentos,
            deletedMeticas,
            deletedProjectedTransactions,
            deletedWeeklyTotals,
            deletedBitacora,
            deletedPhotoComments,
            deletedReportSubscriptions,
            deletedReportRuns,
            deletedReportArtifacts,
            deletedReportDeliveries,
            appwriteFileIds,
        };
    },
});

// Manually recalculate honorarios monto for a proyecto
export const recalculateHonorariosMontoDef = mutationDef({
    args: {
        id: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        // Verify the project exists
        const project = await ctx.db.get(args.id);
        if (!project) {
            throw new Error("Project not found");
        }

        await updateHonorariosMonto(ctx, String(args.id));
        const updatedProject = await ctx.db.get(args.id);

        return {
            honorarios_porcentaje: project.honorarios_porcentaje || 0,
            honorarios_monto: updatedProject?.honorarios_monto || 0,
            honorarios_modo: getHonorariosModo(project.honorarios_modo),
        };
    },
});

// Recalculate honorarios monto for all projects (useful for bulk updates)
export const recalculateAllHonorariosMontoDef = mutationDef({
    args: {},
    handler: async (ctx) => {
        // Get all projects
        const allProjects = await ctx.db.query("desarrollos").collect();
        
        const results = [];
        
        for (const project of allProjects) {
            await updateHonorariosMonto(ctx, String(project._id));
            const updatedProject = await ctx.db.get(project._id);

            results.push({
                projectId: project._id,
                projectName: project.nombre,
                honorarios_porcentaje: project.honorarios_porcentaje || 0,
                honorarios_monto: updatedProject?.honorarios_monto || 0,
                honorarios_modo: getHonorariosModo(project.honorarios_modo),
            });
        }

        return {
            success: true,
            projectsUpdated: results.length,
            results,
        };
    },
});

// Debug query to check HONORARIOS partida and gasto_total breakdown
export const debugHonorariosPartidaDef = queryDef({
    args: {
        id: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        // Get the project
        const project = await ctx.db.get(args.id);
        if (!project) {
            throw new Error("Project not found");
        }

        // Get all nivel 1 partidas for this project
        const nivel1Partidas = await ctx.db
            .query("partidas")
            .withIndex("by_proyecto_nivel_nombre", (q) =>
                q.eq("proyecto", args.id).eq("nivel", 1)
            )
            .collect();

        // Find the HONORARIOS partida with case-insensitive matching
        const honorariosPartida = nivel1Partidas.find((p) => 
            p.nombre.toLowerCase() === "honorarios"
        );

        // Calculate sum of all nivel 1 partidas' pagado
        const sumPagadoNivel1 = nivel1Partidas.reduce(
            (sum, p) => sum + (p.pagado || 0),
            0
        );

        // Get metrics from meticas_presupuesto table
        const metrics = await ctx.db
            .query("meticas_presupuesto")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .first();

        // Get all transactions to calculate base gasto
        const allTransactions = await ctx.db
            .query("transacciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.id))
            .collect();

        const totalFromTransactions = allTransactions.reduce(
            (sum, t) => sum + (t.monto_total || 0),
            0
        );

        return {
            project: {
                id: project._id,
                nombre: project.nombre,
                honorarios_porcentaje: project.honorarios_porcentaje,
                honorarios_monto: project.honorarios_monto,
            },
            honorariosPartida: honorariosPartida ? {
                id: honorariosPartida._id,
                nombre: honorariosPartida.nombre,
                pagado: honorariosPartida.pagado,
                presupuesto_aprobado: honorariosPartida.presupuesto_aprobado,
                por_gastar: honorariosPartida.por_gastar,
            } : null,
            nivel1PartidasCount: nivel1Partidas.length,
            sumPagadoNivel1,
            metrics: metrics ? {
                gasto_total: metrics.gasto_total,
                presupuesto_aprobado: metrics.presupuesto_aprobado,
                por_gastar: metrics.por_gastar,
            } : null,
            totalFromTransactions,
            expectedGastoTotal: totalFromTransactions + (project.honorarios_monto || 0),
            diagnosis: {
                honorariosPartidaExists: !!honorariosPartida,
                honorariosPartidaPagadoMatchesMonto: honorariosPartida?.pagado === project.honorarios_monto,
                metricsGastoMatchesSumPagado: metrics?.gasto_total === sumPagadoNivel1,
            }
        };
    },
});
