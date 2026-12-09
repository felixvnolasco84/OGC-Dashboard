import { isBitacoraDocument, isTransactionDocument } from "./transactionDocumentRules";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation } from "./functions";
import { v } from "convex/values";
import { syncSalesPartidasInternal } from "./sales_partidas_sync";
import { mapReadBatches } from "./queryReads";
import { assertSalesProjectAccess, enrichDocumentUrl } from "./documentos";
import { assertCanWrite, getCurrentUserOrThrow, hasAdminAccess, hasGlobalAdminAccess } from "./permissions";
import { diffFields, recordEntityHistory } from "./changeHistory";
import {
    canonicalTransactionStatus,
    normalizeCostCurrency,
    normalizeCostText,
    parseCostDate,
} from "./costRules";
import {
    TABLE_PAGE_SIZE_MAX,
    TABLE_PAGE_SIZE_MIN,
    fechaSortValue,
    includesSearch,
} from "./domains/transacciones/tableFilterHelpers";

// Create a new sales transaction with line items
export const createSalesTransaction = mutation({
    args: {
        sales_proyecto: v.id("sales_projects"),
        nombre_cliente: v.string(),
        monto_total: v.number(),
        fecha: v.string(),
        tipo_pago: v.string(),
        moneda: v.string(),
        tipo_cambio: v.string(),
        status: v.string(),
        categoria: v.optional(v.string()),
        banco: v.optional(v.string()),
        tarjeta: v.optional(v.string()),
        numero_cuenta: v.optional(v.string()),
        numero_transferencia: v.optional(v.string()),
        codigo_referencia: v.optional(v.string()),
        factura: v.optional(v.string()),
        comprobante: v.optional(v.string()),
        presupuesto_archivo: v.optional(v.string()),
        lineItems: v.array(
            v.object({
                sales_partida_id: v.id("sales_partidas"),
                monto: v.number(),
            })
        ),
    },
    handler: async (ctx, args) => {
        const actor = await assertCanWrite(ctx);
        await assertSalesProjectAccess(ctx, args.sales_proyecto);
        const { lineItems, ...transactionData } = args;

        // Create the parent transaction
        const transactionId = await ctx.db.insert("sales_transacciones", transactionData);

        // Create all line items (pagos)
        const pagoPromises = lineItems.map((item) =>
            ctx.db.insert("sales_pagos", {
                sales_transaccion_id: transactionId,
                sales_partida_id: item.sales_partida_id,
                monto: item.monto,
            })
        );

        await Promise.all(pagoPromises);

        // Sync partidas to update pagado and por_gastar fields
        await syncSalesPartidasInternal(ctx, args.sales_proyecto);

        await recordEntityHistory(ctx, {
            entity_type: "sales_transaccion",
            entity_id: String(transactionId),
            entity_label: args.nombre_cliente || args.factura || "Transacción de venta",
            sales_proyecto: args.sales_proyecto,
            action: "created",
            changes: diffFields(
                {},
                transactionData,
                ["nombre_cliente", "monto_total", "moneda", "fecha", "status", "tipo_pago", "factura"],
            ),
            actor,
        });

        return transactionId;
    },
});


// Get all transactions with project name, line items count, and documents count
export const getAllWithDetails = query({
    args: {},
    handler: async (ctx) => {
        const transactions = await ctx.db
            .query("sales_transacciones")
            .order("desc")
            .collect();

        const projectIds = Array.from(new Set(transactions.map((tx) => tx.sales_proyecto)));
        const [projects, lineItemGroups, documentGroups] = await Promise.all([
            mapReadBatches(
                projectIds,
                (id): Promise<Doc<"sales_projects"> | null> => ctx.db.get(id),
            ),
            mapReadBatches(
                transactions,
                (tx): Promise<Doc<"sales_pagos">[]> =>
                    ctx.db
                        .query("sales_pagos")
                        .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", tx._id))
                        .collect(),
            ),
            mapReadBatches(
                transactions,
                (tx): Promise<Doc<"documentos">[]> =>
                    ctx.db
                        .query("documentos")
                        .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", tx._id))
                        .collect(),
            ),
        ]);
        const projectById = new Map(
            projects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
        );

        const transactionsWithDetails = transactions.map((transaction, index) => ({
            ...transaction,
            proyectoNombre: projectById.get(String(transaction.sales_proyecto))?.nombre,
            lineItemsCount: lineItemGroups[index].length,
            documentsCount: documentGroups[index].filter(isTransactionDocument).length,
        }));

        return transactionsWithDetails;
    },
});

// Get transactions by project with line items and documents count
export const getByProyectoWithDetails = query({
    args: {
        proyecto_id: v.id("sales_projects"),
    },
    handler: async (ctx, args) => {
        const transactions = await ctx.db
            .query("sales_transacciones")
            .withIndex("by_sales_proyecto_status", (q) => q.eq("sales_proyecto", args.proyecto_id))
            .order("desc")
            .collect();

        // For each transaction, count related data and get partida info
        const transactionsWithDetails = await Promise.all(
            transactions.map(async (transaction) => {
                // Get line items with partida details
                const lineItems = await ctx.db
                    .query("sales_pagos")
                    .withIndex("by_sales_transaccion", (q) =>
                        q.eq("sales_transaccion_id", transaction._id)
                    )
                    .collect();

                // Get partida names for display
                const partidaNames: string[] = [];
                for (const item of lineItems) {
                    const partida = await ctx.db.get(item.sales_partida_id);
                    if (partida) {
                        partidaNames.push(partida.partida_nombre || partida.familia || "Sin nombre");
                    }
                }

                // Get documents with URLs
                const documents = await ctx.db
                    .query("documentos")
                    .withIndex("by_sales_transaccion", (q) =>
                        q.eq("sales_transaccion_id", transaction._id)
                    )
                    .collect();

                // Get URL for the first document (factura)
                let firstDocumentUrl: string | null = null;
                const firstDoc = documents.find(isTransactionDocument);
                if (firstDoc) {
                    if (firstDoc.storage_id) {
                        firstDocumentUrl = await ctx.storage.getUrl(firstDoc.storage_id);
                    } else if (firstDoc.image) {
                        firstDocumentUrl = firstDoc.image;
                    }
                }

                // Count documents
                const documentsCount = documents.filter(isTransactionDocument).length;

                return {
                    ...transaction,
                    lineItemsCount: lineItems.length,
                    documentsCount,
                    partidaNames: partidaNames.slice(0, 3), // First 3 partida names
                    documentUrl: firstDocumentUrl, // URL to open the document
                };
            })
        );

        return transactionsWithDetails;
    },
});

// Delete transaction and all its line items
export const deleteTransaction = mutation({
    args: {
        id: v.id("sales_transacciones"),
    },
    handler: async (ctx, args) => {
        const actor = await assertCanWrite(ctx);
        const existingTransaction = await ctx.db.get(args.id);
        if (!existingTransaction) {
            throw new Error("Transaction not found");
        }
        await assertSalesProjectAccess(ctx, existingTransaction.sales_proyecto);

        // Store the project ID for sync later
        const projectId = existingTransaction.sales_proyecto;

        await recordEntityHistory(ctx, {
            entity_type: "sales_transaccion",
            entity_id: String(args.id),
            entity_label: existingTransaction.nombre_cliente || existingTransaction.factura || "Transacción de venta",
            sales_proyecto: projectId,
            action: "deleted",
            changes: diffFields(
                existingTransaction,
                {},
                ["nombre_cliente", "monto_total", "moneda", "fecha", "status", "factura"],
            ),
            actor,
        });

        // Delete all line items (pagos) associated with this transaction
        const lineItems = await ctx.db
            .query("sales_pagos")
            .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", args.id))
            .collect();

        for (const item of lineItems) {
            await ctx.db.delete(item._id);
        }

        // Delete associated documents
        const documents = await ctx.db
            .query("documentos")
            .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", args.id))
            .collect();

        for (const doc of documents) {
            if (isBitacoraDocument(doc)) await ctx.db.patch(doc._id, { sales_transaccion_id: undefined });
            else await ctx.db.delete(doc._id);
        }

        // Delete the transaction
        await ctx.db.delete(args.id);

        // Sync partidas to update pagado and por_gastar fields
        await syncSalesPartidasInternal(ctx, projectId);
    },
});


export const getTransactionById = query({
    args: {
        id: v.id("sales_transacciones"),
    },
    handler: async (ctx, args) => {
        const transaction = await ctx.db.get(args.id);
        if (!transaction) {
            return null;
        }
        await assertSalesProjectAccess(ctx, transaction.sales_proyecto);

        // Get all line items for this transaction
        const lineItems = await ctx.db
            .query("sales_pagos")
            .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", args.id))
            .collect();

        // Enrich lineItems with partida information
        const enrichedLineItems = await Promise.all(
            lineItems.map(async (item) => {
                const partida = await ctx.db.get(item.sales_partida_id);
                return {
                    ...item,
                    partida,
                };
            })
        );

        // Get associated documents with URLs
        const documents = await ctx.db
            .query("documentos")
            .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", args.id))
            .collect();
        const enrichedDocuments = await mapReadBatches(
            documents.filter(isTransactionDocument),
            (doc) => enrichDocumentUrl(ctx, doc),
        );

        return {
            ...transaction,
            lineItems: enrichedLineItems,
            documents: enrichedDocuments,
        };
    },
});

// Get progress chart data for a sales project (cumulative spending over time)
export const getProgressChartData = query({
    args: {
        proyecto_id: v.id("sales_projects"),
    },
    handler: async (ctx, args) => {
        // Get all sales partidas for the project to calculate total budget
        const partidas = await ctx.db
            .query("sales_partidas")
            .withIndex("by_sales_proyecto_nivel_nombre", (q) => q.eq("sales_proyecto", args.proyecto_id))
            .collect();

        const totalPresupuestoAprobado = partidas.reduce(
            (sum, p) => sum + (p.presupuesto_aprobado || 0),
            0
        );

        // Get all sales transactions for the project sorted by date (ascending)
        const transactions = await ctx.db
            .query("sales_transacciones")
            .withIndex("by_sales_proyecto_status", (q) => q.eq("sales_proyecto", args.proyecto_id))
            .collect();

        // Sort transactions by date (handle both DD/MM/YYYY and YYYY-MM-DD formats)
        const sortedTransactions = transactions.sort((a, b) => {
            const parseDate = (dateStr: string | undefined) => {
                if (!dateStr) return 0;

                // Handle "DD/MM/YYYY" format
                if (dateStr.includes('/')) {
                    const parts = dateStr.split('/').map(Number);
                    if (parts.length !== 3) return 0;
                    const [day, month, year] = parts;
                    return new Date(year, month - 1, day).getTime();
                }

                // Handle "YYYY-MM-DD" format (ISO)
                if (dateStr.includes('-')) {
                    const parts = dateStr.split('-').map(Number);
                    if (parts.length !== 3) return 0;
                    const [year, month, day] = parts;
                    return new Date(year, month - 1, day).getTime();
                }

                return 0;
            };
            return parseDate(a.fecha) - parseDate(b.fecha);
        });

        // Create cumulative data points
        const dataPoints: Array<{
            date: string;
            gastoProgramado: number;
            gastoTotal: number;
            avanceReal: number;
        }> = [];

        let cumulativeGasto = 0;

        for (let i = 0; i < sortedTransactions.length; i++) {
            const transaction = sortedTransactions[i];

            // Skip transactions without a valid date
            if (!transaction.fecha || typeof transaction.fecha !== 'string') {
                console.warn('Sales transaction missing fecha:', transaction._id);
                continue;
            }

            // Only count "Pagado" or "Cobrado" transactions for sales
            if (transaction.status === "Pagado" || transaction.status === "Cobrado") {
                cumulativeGasto += transaction.monto_total;
            }

            // Calculate programmed spending (linear projection from 0 to total budget)
            const progress = (i + 1) / sortedTransactions.length;
            const gastoProgramado = totalPresupuestoAprobado * progress;

            // Calculate real progress percentage
            const avanceReal = totalPresupuestoAprobado > 0
                ? (cumulativeGasto / totalPresupuestoAprobado) * 100
                : 0;

            // Format date as "DD Mon YYYY" with full year for better compatibility
            let day: string, month: string, year: string;

            if (transaction.fecha.includes('/')) {
                // Format: "DD/MM/YYYY"
                const parts = transaction.fecha.split('/');
                if (parts.length !== 3) {
                    console.warn('Invalid fecha format (expected DD/MM/YYYY):', transaction.fecha);
                    continue;
                }
                [day, month, year] = parts;
            } else if (transaction.fecha.includes('-')) {
                // Format: "YYYY-MM-DD"
                const parts = transaction.fecha.split('-');
                if (parts.length !== 3) {
                    console.warn('Invalid fecha format (expected YYYY-MM-DD):', transaction.fecha);
                    continue;
                }
                [year, month, day] = parts;
            } else {
                console.warn('Invalid fecha format (unknown format):', transaction.fecha);
                continue;
            }

            const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
            const monthName = monthNames[parseInt(month, 10) - 1] || 'Ene';
            const dateLabel = `${day} ${monthName} ${year}`;

            dataPoints.push({
                date: dateLabel,
                gastoProgramado,
                gastoTotal: cumulativeGasto,
                avanceReal,
            });
        }

        return dataPoints;
    },
});

// Get chart data for sales - supports filtering by partida names, familia names, and sub-partida names
export const getFamiliaChartData = query({
    args: {
        proyecto_id: v.id("sales_projects"),
        familia: v.optional(v.string()), // Made optional for flexibility
        partidas: v.optional(v.array(v.string())), // Filter by specific partida names
        familias: v.optional(v.array(v.string())), // Filter by specific familia names
        sub_partidas: v.optional(v.array(v.string())), // Filter by specific sub-partida names
    },
    handler: async (ctx, args) => {
        // Get all sales partidas for this project
        const partidas = await ctx.db
            .query("sales_partidas")
            .withIndex("by_sales_proyecto_nivel_nombre", (q) => q.eq("sales_proyecto", args.proyecto_id))
            .collect();

        // Apply filters based on provided criteria
        let filteredPartidas = partidas;

        // Filter by partida names (nivel 1)
        if (args.partidas && args.partidas.length > 0) {
            filteredPartidas = filteredPartidas.filter(p =>
                args.partidas!.includes(p.nombre) ||
                args.partidas!.includes(p.partida_nombre || "")
            );
        }

        // Filter by familia names
        if (args.familias && args.familias.length > 0) {
            filteredPartidas = filteredPartidas.filter(p => args.familias!.includes(p.familia));
        } else if (args.familia) {
            // Backward compatibility: use single familia if provided
            filteredPartidas = filteredPartidas.filter(p => p.familia === args.familia);
        }

        // Filter by sub-partida names
        if (args.sub_partidas && args.sub_partidas.length > 0) {
            filteredPartidas = filteredPartidas.filter(p => args.sub_partidas!.includes(p.sub_partida));
        }

        const partidaIds = filteredPartidas.map(p => p._id);

        if (partidaIds.length === 0) {
            return { dataPoints: [], total: 0 };
        }

        // Get all sales pagos for these partidas
        const allPagos: Array<{
            monto: number;
            transaction: {
                fecha: string;
                status: string;
            };
        }> = [];

        for (const partidaId of partidaIds) {
            const pagos = await ctx.db
                .query("sales_pagos")
                .withIndex("by_sales_partida_id", (q) => q.eq("sales_partida_id", partidaId))
                .collect();

            for (const pago of pagos) {
                const transaction = await ctx.db.get(pago.sales_transaccion_id);
                if (transaction && (transaction.status === "Pagado" || transaction.status === "Cobrado")) {
                    allPagos.push({
                        monto: pago.monto,
                        transaction,
                    });
                }
            }
        }

        // Sort by transaction date (handle both DD/MM/YYYY and YYYY-MM-DD formats)
        const sortedPagos = allPagos.sort((a, b) => {
            const parseDate = (dateStr: string) => {
                // Handle "DD/MM/YYYY" format
                if (dateStr.includes('/')) {
                    const [day, month, year] = dateStr.split('/').map(Number);
                    return new Date(year, month - 1, day).getTime();
                }
                // Handle "YYYY-MM-DD" format (ISO)
                if (dateStr.includes('-')) {
                    const [year, month, day] = dateStr.split('-').map(Number);
                    return new Date(year, month - 1, day).getTime();
                }
                return 0;
            };
            return parseDate(a.transaction.fecha) - parseDate(b.transaction.fecha);
        });

        // Create cumulative data points
        const dataPoints: Array<{
            date: string;
            monto: number;
        }> = [];

        let cumulativeMonto = 0;

        for (let i = 0; i < sortedPagos.length; i++) {
            const pago = sortedPagos[i];
            cumulativeMonto += pago.monto;

            // Preserve the year so the chart cannot merge or interleave different years.
            let day: string, month: string, year: string;

            if (pago.transaction.fecha.includes('/')) {
                // Format: "DD/MM/YYYY"
                [day, month, year] = pago.transaction.fecha.split('/');
            } else {
                // Format: "YYYY-MM-DD"
                [year, month, day] = pago.transaction.fecha.split('-');
            }

            const dateLabel = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;

            dataPoints.push({
                date: dateLabel,
                monto: cumulativeMonto,
            });
        }

        return {
            dataPoints,
            total: cumulativeMonto,
        };
    },
});

export const getTopVariancePartidas = query({
    args: {
        proyecto_id: v.id("sales_projects"),
    },
    handler: async (ctx, args) => {
        const partidas = await ctx.db
            .query("sales_partidas")
            .withIndex("by_nivel_sales_proyecto", (q) => q.eq("nivel", 1).eq("sales_proyecto", args.proyecto_id))
            .collect();

        return partidas
            .map((partida) => {
                const presupuesto = Number.isFinite(partida.presupuesto_aprobado) ? partida.presupuesto_aprobado : 0;
                const pagado = Number.isFinite(partida.pagado) ? partida.pagado : 0;
                const varianza = pagado - presupuesto;
                const avance = presupuesto > 0 ? (pagado / presupuesto) * 100 : null;

                return {
                    id: partida._id,
                    partida: partida.nombre?.trim() || "Sin partida",
                    presupuesto,
                    pagado,
                    varianza,
                    avance,
                };
            })
            .sort((a, b) => {
                const varianceDiff = Math.abs(b.varianza) - Math.abs(a.varianza);
                if (varianceDiff !== 0) return varianceDiff;
                return a.partida.localeCompare(b.partida, "es");
            })
            .slice(0, 5);
    },
});

const salesTableFilterFields = {
    search: v.optional(v.string()),
    minAmount: v.optional(v.number()),
    maxAmount: v.optional(v.number()),
    dateFrom: v.optional(v.string()),
    dateTo: v.optional(v.string()),
    status: v.optional(v.string()),
    tipoPago: v.optional(v.string()),
    categoria: v.optional(v.string()),
    moneda: v.optional(v.string()),
    missingDocuments: v.optional(v.boolean()),
    page: v.number(),
    pageSize: v.number(),
    sortField: v.union(v.literal("fecha"), v.literal("monto_total")),
    sortDirection: v.union(v.literal("asc"), v.literal("desc")),
};

type SalesTableFilterArgs = {
    search?: string;
    minAmount?: number;
    maxAmount?: number;
    dateFrom?: string;
    dateTo?: string;
    status?: string;
    tipoPago?: string;
    categoria?: string;
    moneda?: string;
    missingDocuments?: boolean;
    page: number;
    pageSize: number;
    sortField: "fecha" | "monto_total";
    sortDirection: "asc" | "desc";
};

async function getAccessibleSalesProjects(ctx: QueryCtx): Promise<Doc<"sales_projects">[]> {
    const user = await getCurrentUserOrThrow(ctx);
    if (hasGlobalAdminAccess(user)) {
        return await ctx.db.query("sales_projects").collect();
    }
    const allowedIds = user.allowed_sales_projects || [];
    if (hasAdminAccess(user) && user.organization_id) {
        const [orgProjects, allowedProjects] = await Promise.all([
            ctx.db
                .query("sales_projects")
                .withIndex("by_organization", (q) => q.eq("organization_id", user.organization_id))
                .collect(),
            mapReadBatches(allowedIds, (id) => ctx.db.get(id)),
        ]);
        const byId = new Map<string, Doc<"sales_projects">>();
        for (const project of [...orgProjects, ...allowedProjects]) {
            if (project) byId.set(project._id, project);
        }
        return Array.from(byId.values());
    }
    const allowedProjects = await mapReadBatches(allowedIds, (id) => ctx.db.get(id));
    return allowedProjects.filter((project): project is Doc<"sales_projects"> => project !== null);
}

async function filterAndPaginateSalesTransactions(
    ctx: QueryCtx,
    transactions: Doc<"sales_transacciones">[],
    args: SalesTableFilterArgs,
    projectsById: ReadonlyMap<Id<"sales_projects">, Doc<"sales_projects">>,
) {
    const search = normalizeCostText(args.search);
    const preDocFiltered = transactions.filter((tx) => {
        if (search) {
            const projectName = projectsById.get(tx.sales_proyecto)?.nombre;
            const matches =
                includesSearch(projectName, search) ||
                includesSearch(tx.factura, search) ||
                includesSearch(tx.codigo_referencia, search) ||
                includesSearch(tx.tipo_pago, search) ||
                includesSearch(tx.categoria, search) ||
                includesSearch(tx.nombre_cliente, search) ||
                includesSearch(tx.banco, search);
            if (!matches) return false;
        }
        if (args.minAmount != null && Number.isFinite(args.minAmount) && tx.monto_total < args.minAmount) {
            return false;
        }
        if (args.maxAmount != null && Number.isFinite(args.maxAmount) && tx.monto_total > args.maxAmount) {
            return false;
        }
        const txYmd = parseCostDate(tx.fecha);
        if (args.dateFrom && (!txYmd || txYmd < args.dateFrom)) return false;
        if (args.dateTo && (!txYmd || txYmd > args.dateTo)) return false;
        if (args.status && canonicalTransactionStatus(tx.status) !== canonicalTransactionStatus(args.status)) {
            return false;
        }
        if (args.tipoPago && tx.tipo_pago?.toLowerCase() !== args.tipoPago.toLowerCase()) return false;
        if (args.categoria && tx.categoria?.toLowerCase() !== args.categoria.toLowerCase()) return false;
        if (args.moneda && normalizeCostCurrency(tx.moneda) !== normalizeCostCurrency(args.moneda)) {
            return false;
        }
        return true;
    });

    let filtered = preDocFiltered;
    if (args.missingDocuments !== undefined) {
        const docGroups = await mapReadBatches(preDocFiltered, (tx) =>
            ctx.db
                .query("documentos")
                .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", tx._id))
                .collect(),
        );
        filtered = preDocFiltered.filter((_, index) => {
            const count = docGroups[index].filter(isTransactionDocument).length;
            return args.missingDocuments ? count === 0 : count > 0;
        });
    }

    filtered.sort((a, b) => {
        const comparison = args.sortField === "monto_total"
            ? a.monto_total - b.monto_total
            : fechaSortValue(a.fecha) - fechaSortValue(b.fecha);
        return args.sortDirection === "asc" ? comparison : -comparison;
    });

    const pageSize = Math.min(Math.max(Math.trunc(args.pageSize), TABLE_PAGE_SIZE_MIN), TABLE_PAGE_SIZE_MAX);
    const page = Math.max(Math.trunc(args.page), 1);
    const total = filtered.length;
    const matchedAmount = filtered.reduce((sum, tx) => sum + tx.monto_total, 0);
    const totalPages = Math.max(Math.ceil(total / pageSize), 1);
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const [lineItemGroups, documentGroups] = await Promise.all([
        mapReadBatches(pageRows, (tx) =>
            ctx.db
                .query("sales_pagos")
                .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", tx._id))
                .collect(),
        ),
        mapReadBatches(pageRows, (tx) =>
            ctx.db
                .query("documentos")
                .withIndex("by_sales_transaccion", (q) => q.eq("sales_transaccion_id", tx._id))
                .collect(),
        ),
    ]);

    const items = pageRows.map((tx, index) => {
        const docsCount = documentGroups[index].filter(isTransactionDocument).length;
        const conceptsCount = lineItemGroups[index].length;
        return {
            ...tx,
            proyectoNombre: projectsById.get(tx.sales_proyecto)?.nombre,
            conceptosCount: conceptsCount,
            lineItemsCount: conceptsCount,
            documentosCount: docsCount,
            documentsCount: docsCount,
        };
    });

    return {
        items,
        total,
        matchedAmount,
        page: safePage,
        pageSize,
        totalPages,
    };
}

export const listTableBySalesProyecto = query({
    args: {
        sales_proyecto_id: v.id("sales_projects"),
        ...salesTableFilterFields,
    },
    handler: async (ctx, args) => {
        await assertSalesProjectAccess(ctx, args.sales_proyecto_id);
        const project = await ctx.db.get(args.sales_proyecto_id);
        const projectsById = new Map(project ? [[project._id, project]] : []);
        const transactions = await ctx.db
            .query("sales_transacciones")
            .withIndex("by_sales_proyecto_status", (q) => q.eq("sales_proyecto", args.sales_proyecto_id))
            .collect();
        return filterAndPaginateSalesTransactions(ctx, transactions, args, projectsById);
    },
});

export const listTableGlobal = query({
    args: {
        sales_proyecto_id: v.optional(v.id("sales_projects")),
        ...salesTableFilterFields,
    },
    handler: async (ctx, args) => {
        if (args.sales_proyecto_id) {
            await assertSalesProjectAccess(ctx, args.sales_proyecto_id);
            const project = await ctx.db.get(args.sales_proyecto_id);
            const projectsById = new Map(project ? [[project._id, project]] : []);
            const transactions = await ctx.db
                .query("sales_transacciones")
                .withIndex("by_sales_proyecto_status", (q) => q.eq("sales_proyecto", args.sales_proyecto_id!))
                .collect();
            return filterAndPaginateSalesTransactions(ctx, transactions, args, projectsById);
        }

        const accessibleProjects = await getAccessibleSalesProjects(ctx);
        const projectsById = new Map(accessibleProjects.map((project) => [project._id, project]));
        if (accessibleProjects.length === 0) {
            return {
                items: [],
                total: 0,
                matchedAmount: 0,
                page: 1,
                pageSize: Math.min(Math.max(Math.trunc(args.pageSize), TABLE_PAGE_SIZE_MIN), TABLE_PAGE_SIZE_MAX),
                totalPages: 1,
            };
        }

        const user = await getCurrentUserOrThrow(ctx);
        const transactions = hasGlobalAdminAccess(user)
            ? await ctx.db.query("sales_transacciones").collect()
            : (
                await mapReadBatches(accessibleProjects, (project) =>
                    ctx.db
                        .query("sales_transacciones")
                        .withIndex("by_sales_proyecto_status", (q) => q.eq("sales_proyecto", project._id))
                        .collect(),
                )
            ).flat();

        const scopedTransactions = transactions.filter((tx) => projectsById.has(tx.sales_proyecto));
        return filterAndPaginateSalesTransactions(ctx, scopedTransactions, args, projectsById);
    },
});
