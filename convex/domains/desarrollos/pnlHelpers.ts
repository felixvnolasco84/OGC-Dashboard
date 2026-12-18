import {
  currentFeeConcepts,
  feeChargesAtRate,
  createFeeSourceLookup,
  isActiveFeeConcept,
  replacesIndirectIncomeCategory,
} from "../../feeConceptRules";
import {
  isAutomaticIndirectos,
  isIndirectosPartida,
  indirectosCharge,
  getFeeExcludedPartidaIds,
  isEligibleFeePayment,
} from "../../indirectosRules";
import { getBudgetIndirectos } from "../../indirectosBudget";
import { calculatePresupuestoMetrics } from "../../presupuestoRules";
import { QueryCtx } from "../../_generated/server";
import { Doc } from "../../_generated/dataModel";
import { v } from "convex/values";
import {
  getCurrentUserOrThrow,
  getScopedOrganizationId,
  getUserDesarrollos,
  hasGlobalAdminAccess,
} from "../../permissions";
import { isValidProjectLocationKey } from "../../project_locations";
import { isHonorariosPartida } from "../../honorariosRules";
import { type FeeImpactRecords } from "../../projectFeeImpact";
import {
  getOgcInformativeKey,
  isDispHonorarios,
  isOgcIncome,
  normalizeOgcClassification,
} from "../../ogcClassificationRules";
import { NO_PROJECT_LOCATION, matchesProjectLocation } from "../../../src/lib/project-locations";
import { mapReadBatches } from "../../queryReads";

export const normalizeReportLabel = (value?: string) => {
    return (value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
};

export const matchesAnyReportLabel = (value: string | undefined, labels: string[]) => {
    const normalized = normalizeReportLabel(value);
    return labels.some((label) => normalized.includes(label));
};

export const INDIRECTOS_LABELS = [
    "indirectos",
    "indirecto",
    "general conditions",
    "general condition",
    "condiciones generales",
    "condicion general",
    "viaticos",
    "viatico",
];

export const STRUCTURE_COST_GROUPS = [
    { key: "nomina", label: "NÓMINA", labels: ["nomina", "residente", "residentes", "sueldos"] },
    { key: "transporte", label: "TRANSPORTE", labels: ["transporte"] },
    { key: "impuestos", label: "IMPUESTOS", labels: ["impuestos", "imss", "isn", "infonavit", "cargas sociales"] },
    { key: "renta", label: "RENTA", labels: ["renta"] },
];

export const OGC_STRUCTURE_COST_GROUPS = [
    ...STRUCTURE_COST_GROUPS.filter(() => false),
    { key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS", labels: ["indirectos", "indirecto"] },
    { key: "nomina", label: "NOMINA", labels: ["nomina", "residente", "residentes", "sueldos"] },
    { key: "cargas_sociales", label: "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)", labels: ["impuestos", "imss", "isn", "infonavit", "cargas sociales"] },
    { key: "transporte", label: "TRANSPORTE", labels: ["transporte"] },
    { key: "renta", label: "RENTA", labels: ["renta"] },
    { key: "otros", label: "OTROS", labels: ["otros", "administracion", "administrativo"] },
];

export type OgcMovement = Doc<"ogc_movimientos">;

export type PnlQueryArgs = {
    periodYear?: number;
    cutoffMonth?: number;
    usdToMxn?: number;
    eurToMxn?: number;
};

export type PnlPeriod = {
    year: number;
    cutoffMonth: number;
    start: Date;
    end: Date;
    currentMonthKey: string;
    accumulated?: boolean;
};

export type ExchangeRates = {
    USD: number;
    EUR: number;
};

export type MonthlyOgcMovementSummary = {
    honorarios: number;
    indirectos: number;
    indirectosLegacyCosto: number;
    costosDirectosObra: number;
    baseHonorarios: number;
    baseIndirectos: number;
    indirectosAutomaticos: number;
    structureBreakdown: Record<string, number>;
    informativeBreakdown: { siroc: number; ivaRetenciones: number };
};

export const toFiniteNumber = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

export const clamp = (value: number, min: number, max: number) => {
    return Math.min(Math.max(value, min), max);
};

export const normalizeMovementCategory = (value?: string) => normalizeReportLabel(value).replace(/\s+/g, " ");

export const matchesMovementGroup = (movement: Pick<OgcMovement, "categoria" | "descripcion">, labels: string[]) => {
    const categoria = normalizeMovementCategory(movement.categoria);
    const descripcion = normalizeMovementCategory(movement.descripcion);
    return labels.some((label) => {
        const normalizedLabel = normalizeMovementCategory(label);
        return categoria.includes(normalizedLabel) || descripcion.includes(normalizedLabel);
    });
};

export const getMovementGroupKey = (movement: Pick<OgcMovement, "categoria" | "descripcion" | "proyecto">) => {
    // Assigned OGC expenses belong to the project's real indirect costs. Keep
    // their original category in the ledger; corporate expenses retain its split.
    if (movement.proyecto) return "indirectos_reales";
    if (normalizeMovementCategory(movement.categoria) === "indirectos") return "indirectos_reales";
    const category = normalizeMovementCategory(movement.categoria);
    const explicitGroup = OGC_STRUCTURE_COST_GROUPS.find(group => normalizeMovementCategory(group.label) === category);
    if (explicitGroup) return explicitGroup.key;
    return OGC_STRUCTURE_COST_GROUPS.find((group) => matchesMovementGroup(movement, group.labels))?.key || "otros";
};

export const createReportDate = (year: number, month: number, day: number) => {
    const parsed = new Date(year, month - 1, day);
    if (
        parsed.getFullYear() !== year ||
        parsed.getMonth() !== month - 1 ||
        parsed.getDate() !== day
    ) {
        return null;
    }
    return parsed;
};

export const parseReportDate = (date?: string) => {
    if (!date) return null;

    const trimmedDate = date.trim();
    const isoDateMatch = trimmedDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoDateMatch) {
        const [, year, month, day] = isoDateMatch.map(Number);
        return createReportDate(year, month, day);
    }

    const dayFirstMatch = trimmedDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dayFirstMatch) {
        const [, day, month, year] = dayFirstMatch.map(Number);
        return createReportDate(year, month, day);
    }

    const parsed = new Date(trimmedDate);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
};

export const normalizePnlPeriod = (args: PnlQueryArgs = {}): PnlPeriod => {
    const now = new Date();
    const year = Number.isInteger(args.periodYear) ? args.periodYear! : now.getFullYear();
    const requestedMonth = Number.isInteger(args.cutoffMonth) ? args.cutoffMonth! : now.getMonth() + 1;
    const cutoffMonth = Math.min(Math.max(requestedMonth, 1), 12);

    return {
        year,
        cutoffMonth,
        start: new Date(year, 0, 1, 0, 0, 0, 0),
        end: new Date(year, cutoffMonth, 0, 23, 59, 59, 999),
        currentMonthKey: `${year}-${cutoffMonth}`,
    };
};

export const normalizeExchangeRates = (args: PnlQueryArgs = {}): ExchangeRates => ({
    USD: Number.isFinite(args.usdToMxn) && args.usdToMxn! > 0 ? args.usdToMxn! : 17,
    EUR: Number.isFinite(args.eurToMxn) && args.eurToMxn! > 0 ? args.eurToMxn! : 18.5,
});

export const parseExchangeRate = (value?: string | number) => {
    const parsed = typeof value === "number" ? value : Number(String(value || "").replace(",", "."));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

export const convertToMxn = (
    amount: number,
    currency?: string,
    exchangeRate?: string | number,
    rates: ExchangeRates = { USD: 17, EUR: 18.5 }
) => {
    const normalizedCurrency = (currency || "MXN").trim().toUpperCase();
    const safeAmount = Number.isFinite(amount) ? amount : 0;

    if (normalizedCurrency === "USD") {
        return safeAmount * (parseExchangeRate(exchangeRate) || rates.USD);
    }

    if (normalizedCurrency === "EUR") {
        return safeAmount * (parseExchangeRate(exchangeRate) || rates.EUR);
    }

    return safeAmount;
};

export const isDateWithinPeriod = (date: Date | null, period: PnlPeriod) => {
    if (!date) return false;
    return (period.accumulated || date.getTime() >= period.start.getTime()) && date.getTime() <= period.end.getTime();
};

export const isDateOnOrBeforeCutoff = (date: Date | null, period: PnlPeriod) => {
    if (!date) return false;
    return date.getTime() <= period.end.getTime();
};

export const emptyStructureBreakdownMap = () => {
    return OGC_STRUCTURE_COST_GROUPS.reduce((acc, group) => {
        acc[group.key] = 0;
        return acc;
    }, {} as Record<string, number>);
};

export const createEmptyMonthlySummary = (): MonthlyOgcMovementSummary => ({
    honorarios: 0,
    indirectos: 0,
    indirectosLegacyCosto: 0,
    costosDirectosObra: 0,
    baseHonorarios: 0,
    baseIndirectos: 0,
    indirectosAutomaticos: 0,
    structureBreakdown: emptyStructureBreakdownMap(),
    informativeBreakdown: { siroc: 0, ivaRetenciones: 0 },
});

export const addMonthlyAmount = (
    monthly: Record<string, MonthlyOgcMovementSummary>,
    monthKey: string | null,
    updater: (summary: MonthlyOgcMovementSummary) => void
) => {
    if (!monthKey) return;
    monthly[monthKey] = monthly[monthKey] || createEmptyMonthlySummary();
    updater(monthly[monthKey]);
};

export const mergeMonthlySummaries = (
    target: Record<string, MonthlyOgcMovementSummary>,
    source: Record<string, MonthlyOgcMovementSummary>
) => {
    Object.entries(source).forEach(([monthKey, sourceSummary]) => {
        target[monthKey] = target[monthKey] || createEmptyMonthlySummary();
        target[monthKey].baseHonorarios += sourceSummary.baseHonorarios;
        target[monthKey].baseIndirectos += sourceSummary.baseIndirectos;
        target[monthKey].indirectosAutomaticos += sourceSummary.indirectosAutomaticos;
        target[monthKey].honorarios += sourceSummary.honorarios;
        target[monthKey].indirectos += sourceSummary.indirectos;
        target[monthKey].indirectosLegacyCosto += sourceSummary.indirectosLegacyCosto || 0;
        target[monthKey].costosDirectosObra += sourceSummary.costosDirectosObra || 0;
        target[monthKey].informativeBreakdown.siroc += sourceSummary.informativeBreakdown?.siroc || 0;
        target[monthKey].informativeBreakdown.ivaRetenciones += sourceSummary.informativeBreakdown?.ivaRetenciones || 0;
        Object.entries(sourceSummary.structureBreakdown || {}).forEach(([key, amount]) => {
            target[monthKey].structureBreakdown[key] = (target[monthKey].structureBreakdown[key] || 0) + amount;
        });
    });
};

export const getMonthlyStructureTotal = (summary?: MonthlyOgcMovementSummary) => {
    if (!summary) return 0;
    return Object.values(summary.structureBreakdown || {}).reduce((sum, amount) => sum + (amount || 0), 0);
};

export const getAccessibleOgcMovements = async (ctx: QueryCtx, proyectos: Doc<"desarrollos">[]) => {
    const user = await getCurrentUserOrThrow(ctx);
    const organizationId = getScopedOrganizationId(user);
    const projectIds = new Set(proyectos.map((proyecto) => proyecto._id as string));

    let movements: Doc<"ogc_movimientos">[];
    if (hasGlobalAdminAccess(user)) {
        const [activeMovements, legacyMovements] = await Promise.all([
            ctx.db.query("ogc_movimientos").withIndex("by_status_created", (q) => q.eq("status", "activo")).collect(),
            ctx.db.query("ogc_movimientos").withIndex("by_status_created", (q) => q.eq("status", undefined)).collect(),
        ]);
        movements = [...activeMovements, ...legacyMovements];
    } else {
        const [orgMovements, projectMovementGroups] = await Promise.all([
            organizationId
                ? ctx.db
                    .query("ogc_movimientos")
                    .withIndex("by_organization_created", (q) => q.eq("organization_id", organizationId))
                    .collect()
                : Promise.resolve([] as Doc<"ogc_movimientos">[]),
            mapReadBatches(
                proyectos,
                (proyecto): Promise<Doc<"ogc_movimientos">[]> =>
                    ctx.db
                        .query("ogc_movimientos")
                        .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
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

    return movements.filter((movement) => {
        if (movement.status && movement.status !== "activo") return false;
        if (isDispHonorarios(movement)) return false;
        if (hasGlobalAdminAccess(user)) return true;
        if (!movement.proyecto) return movement.organization_id === organizationId;
        if (movement.organization_id && movement.organization_id !== organizationId) return false;
        return projectIds.has(movement.proyecto as string);
    });
};

export const summarizeOgcMovements = (movements: OgcMovement[], period: PnlPeriod, rates: ExchangeRates, proyecto?: Doc<"desarrollos">) => {
    return movements.reduce(
        (acc, movement) => {
            // Dispersions are excluded from every report calculation, including
            // fee-impact previews which use their own unfiltered record snapshot.
            if (isDispHonorarios(movement)) return acc;
            const parsedDate = parseReportDate(movement.fecha);
            if (!isDateWithinPeriod(parsedDate, period)) return acc;

            if (movement.status && movement.status !== "activo") return acc;

            const amount = Math.abs(convertToMxn(movement.monto || 0, movement.moneda, movement.tipo_cambio, rates));
            const monthKey = parsedDate ? `${parsedDate.getFullYear()}-${parsedDate.getMonth() + 1}` : null;

            const classification = normalizeOgcClassification(movement);
            if (!classification.tipo) return acc;
            if (classification.tipo === "informativo") {
                const key = getOgcInformativeKey(classification.categoria);
                if (key) {
                    acc.informativeBreakdown[key] += amount;
                    addMonthlyAmount(acc.monthly, monthKey, summary => {
                        summary.informativeBreakdown[key] += amount;
                    });
                }
                return acc;
            }
            if (classification.tipo === "ingreso") {
                // Only project payment percentages generate P&L honorarios.
                // Other OGC income stays available in the ledger and collected income.
                if (!matchesAnyReportLabel(movement.categoria, INDIRECTOS_LABELS)) return acc;
                if (proyecto && (isAutomaticIndirectos(proyecto, movement.fecha) || replacesIndirectIncomeCategory(proyecto.fee_concepts, movement.categoria, movement.fecha))) return acc;
                acc.indirectos += amount;
                acc.indirectosLegacyCosto += amount;
                addMonthlyAmount(acc.monthly, monthKey, (summary) => {
                    summary.indirectos += amount;
                    summary.indirectosLegacyCosto += amount;
                });
                acc.hasIncomeMovements = true;
            } else {
                const groupKey = getMovementGroupKey(movement);
                acc.structureBreakdown[groupKey] = (acc.structureBreakdown[groupKey] || 0) + amount;
                acc.costosEstructura += amount;
                acc.hasStructureMovements = true;

                addMonthlyAmount(acc.monthly, monthKey, (summary) => {
                    summary.structureBreakdown[groupKey] =
                        (summary.structureBreakdown[groupKey] || 0) + amount;
                });
            }

            return acc;
        },
        {
            honorarios: 0,
            indirectos: 0,
            indirectosLegacyCosto: 0,
            costosEstructura: 0,
            structureBreakdown: emptyStructureBreakdownMap(),
            informativeBreakdown: { siroc: 0, ivaRetenciones: 0 },
            monthly: {} as Record<string, MonthlyOgcMovementSummary>,
            hasIncomeMovements: false,
            hasStructureMovements: false,
        }
    );
};

export const getControlPhysicalProgressPercent = async (ctx: QueryCtx, proyectoId: Doc<"desarrollos">["_id"]) => {
    const [schedules, detalles] = await Promise.all([
        ctx.db
            .query("programa_obra")
            .withIndex("by_proyecto_partida", (q) => q.eq("proyecto", proyectoId))
            .collect(),
        ctx.db
            .query("programa_obra_detalle")
            .withIndex("by_proyecto_partida_familia", (q) => q.eq("proyecto", proyectoId))
            .collect(),
    ]);

    const scheduleProgress = schedules.map((schedule) => {
        const childDetails = detalles.filter((detalle) => detalle.programa_obra_id === schedule._id);
        const familiaDetails = childDetails.filter((detalle) => detalle.nivel === 2);
        const detailsForProgress = familiaDetails.length > 0 ? familiaDetails : childDetails;
        const progressDetails = detailsForProgress.filter((detalle) => Number.isFinite(detalle.avance_porcentaje));
        const totalChildWeight = progressDetails.reduce((sum, detalle) => sum + Math.max(toFiniteNumber(detalle.peso), 0), 0);
        const progress = totalChildWeight > 0
            ? progressDetails.reduce((sum, detalle) => (
                sum + clamp(toFiniteNumber(detalle.avance_porcentaje), 0, 100) * Math.max(toFiniteNumber(detalle.peso), 0)
            ), 0) / totalChildWeight
            : progressDetails.length > 0
                ? progressDetails.reduce((sum, detalle) => sum + clamp(toFiniteNumber(detalle.avance_porcentaje), 0, 100), 0) / progressDetails.length
                : 0;

        return {
            progress: clamp(progress, 0, 100),
            weight: Math.max(toFiniteNumber(schedule.peso), 0),
        };
    });

    const totalScheduleWeight = scheduleProgress.reduce((sum, item) => sum + item.weight, 0);
    const physicalProgressPercent = scheduleProgress.length === 0
        ? 0
        : totalScheduleWeight > 0
            ? scheduleProgress.reduce((sum, item) => sum + item.progress * item.weight, 0) / totalScheduleWeight
            : scheduleProgress.reduce((sum, item) => sum + item.progress, 0) / scheduleProgress.length;

    return physicalProgressPercent / 100;
};

export const calculateAverageMonthlyExpense = (
    transactions: Doc<"transacciones">[],
    period: PnlPeriod,
    rates: ExchangeRates
) => {
    const monthlyExpenses = transactions
        .filter((transaction) => transaction.status === "Pagado")
        .reduce((totals, transaction) => {
            const parsedDate = parseReportDate(transaction.fecha);
            if (!parsedDate || !isDateOnOrBeforeCutoff(parsedDate, period)) return totals;

            const monthKey = `${parsedDate.getFullYear()}-${parsedDate.getMonth() + 1}`;
            const amount = Math.abs(
                convertToMxn(transaction.monto_total || 0, transaction.moneda, transaction.tipo_cambio, rates)
            );
            totals.set(monthKey, (totals.get(monthKey) || 0) + amount);
            return totals;
        }, new Map<string, number>());

    if (monthlyExpenses.size === 0) return 0;

    const totalExpenses = Array.from(monthlyExpenses.values()).reduce((sum, amount) => sum + amount, 0);
    return totalExpenses / monthlyExpenses.size;
};

export const getProjectCollectedIncomeBreakdown = async (
    ctx: QueryCtx,
    proyectoId: Doc<"desarrollos">["_id"],
    period: PnlPeriod,
    rates: ExchangeRates,
    ogcMovements: OgcMovement[] = []
) => {
    const ingresos = await ctx.db
        .query("ingresos")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId))
        .collect();

    const ogcIngresos = ogcMovements.filter(isOgcIncome);
    const records = [
        ...ingresos.map((ingreso) => ({
            id: String(ingreso._id),
            source: "ingresos" as const,
            fecha: ingreso.fecha,
            descripcion: ingreso.descripcion,
            montoOriginal: Math.abs(ingreso.monto || 0),
            moneda: (ingreso.moneda || "MXN").trim().toUpperCase(),
            tipoCambio: (ingreso.moneda || "MXN").trim().toUpperCase() === "USD"
                ? rates.USD
                : (ingreso.moneda || "MXN").trim().toUpperCase() === "EUR"
                    ? rates.EUR
                    : 1,
            montoMxn: Math.abs(convertToMxn(ingreso.monto || 0, ingreso.moneda, undefined, rates)),
            agregadoPor: ingreso.added_by_name,
        })),
        ...ogcIngresos.map((movement) => {
            const moneda = (movement.moneda || "MXN").trim().toUpperCase();
            const tipoCambio = moneda === "USD"
                ? parseExchangeRate(movement.tipo_cambio) || rates.USD
                : moneda === "EUR"
                    ? parseExchangeRate(movement.tipo_cambio) || rates.EUR
                    : 1;

            return {
                id: String(movement._id),
                source: "ogc" as const,
                fecha: movement.fecha,
                descripcion: movement.descripcion,
                montoOriginal: Math.abs(movement.monto || 0),
                moneda,
                tipoCambio,
                montoMxn: Math.abs(convertToMxn(movement.monto || 0, movement.moneda, movement.tipo_cambio, rates)),
                agregadoPor: movement.created_by_name,
            };
        }),
    ]
        .map((record) => ({
            ...record,
            includedInCutoff: isDateOnOrBeforeCutoff(parseReportDate(record.fecha), period),
        }))
        .sort((a, b) => (parseReportDate(b.fecha)?.getTime() || 0) - (parseReportDate(a.fecha)?.getTime() || 0));

    return {
        records,
        total: records
            .filter((record) => record.includedInCutoff)
            .reduce((sum, record) => sum + record.montoMxn, 0),
    };
};

export type ProjectPaymentRecords = Pick<FeeImpactRecords, "partidas" | "transactions" | "pagos"> & {
    metrics: Doc<"meticas_presupuesto"> | null;
};

export const loadProjectPaymentRecords = async (
    ctx: QueryCtx,
    proyecto: Doc<"desarrollos">,
    period: PnlPeriod,
    includeAllPayments = false,
): Promise<ProjectPaymentRecords> => {
    const [metrics, partidas, transactions] = await Promise.all([
        ctx.db
            .query("meticas_presupuesto")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
            .first(),
        ctx.db
            .query("partidas")
            .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
        ctx.db
            .query("transacciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
    ]);

    // WIP budget costs need lifetime payments; report charges follow their scope.
    const paymentTransactions = includeAllPayments
        ? transactions
        : transactions.filter(t => isDateWithinPeriod(parseReportDate(t.fecha), period));
    const pagos = (await mapReadBatches(
        paymentTransactions,
        (t): Promise<Doc<"pagos">[]> =>
            ctx.db.query("pagos").withIndex("by_transaccion", q => q.eq("transaccion_id", t._id)).collect(),
    )).flat();
    return { metrics, partidas, transactions, pagos };
};

export const summarizeProjectPaymentRecords = (
    proyecto: Doc<"desarrollos">, period: PnlPeriod, rates: ExchangeRates,
    records: ProjectPaymentRecords,
) => {
    const pagosByTransaction = new Map<string, Doc<"pagos">[]>();
    for (const pago of records.pagos) {
        const key = String(pago.transaccion_id);
        const group = pagosByTransaction.get(key) || [];
        group.push(pago);
        pagosByTransaction.set(key, group);
    }
    const { partidas, transactions, metrics } = records;
    const concepts = currentFeeConcepts(proyecto.fee_concepts, partidas);
    const feeSource = createFeeSourceLookup(concepts, partidas);
    const partidasById = new Map(partidas.map((partida) => [partida._id as string, partida]));
    const excludedPartidaIds = getFeeExcludedPartidaIds(partidas, proyecto.excluded_partidas_honorarios);

    // P&L and profitability always use the percentage, independently of the budget mode.
    const honorariosRate = Math.max(toFiniteNumber(proyecto.honorarios_porcentaje), 0) / 100;
    const summary = {
        metrics,
        honorarios: 0,
        indirectos: 0,
        indirectosLegacyCosto: 0,
        totalPagado: 0,
        baseHonorarios: 0,
        baseIndirectos: 0,
        indirectosAutomaticos: 0,
        costosDirectosObra: 0,
        monthly: {} as Record<string, MonthlyOgcMovementSummary>,
    };

    const periodTransactions = transactions.filter((transaction) => {
        return isDateWithinPeriod(parseReportDate(transaction.fecha), period);
    });

    for (const transaction of periodTransactions) {
        const parsedDate = parseReportDate(transaction.fecha);
        const monthKey = parsedDate ? `${parsedDate.getFullYear()}-${parsedDate.getMonth() + 1}` : null;
        const pagos = pagosByTransaction.get(String(transaction._id)) || [];

        for (const pago of pagos) {
            const partida = partidasById.get(pago.partida_id as string);
            const amount = Math.abs(convertToMxn(pago.monto || 0, transaction.moneda, transaction.tipo_cambio, rates));

            if (!partida || amount === 0) continue;

            const isHonorariosPayment = isHonorariosPartida(partida);

            if (transaction.status !== "Pagado") continue;
            summary.totalPagado += amount;

            const configuredCharges = feeChargesAtRate(concepts, transaction.fecha, amount);
            const configuredHonorarios = proyecto.fee_concepts?.find(c => c.concepto === "honorarios" && isActiveFeeConcept(c, transaction.fecha));
            for (const charge of configuredCharges) {
                if (charge.config.concepto === "honorarios") {
                    summary.honorarios += charge.monto; summary.baseHonorarios += charge.base;
                    addMonthlyAmount(summary.monthly, monthKey, monthly => { monthly.honorarios += charge.monto; monthly.baseHonorarios += charge.base; });
                } else {
                    summary.indirectos += charge.monto; summary.indirectosAutomaticos += charge.monto; summary.baseIndirectos += charge.base;
                    addMonthlyAmount(summary.monthly, monthKey, monthly => { monthly.indirectos += charge.monto; monthly.indirectosAutomaticos += charge.monto; monthly.baseIndirectos += charge.base; });
                }
            }
            if (isEligibleFeePayment(partida, excludedPartidaIds)) {
                if (!configuredHonorarios) {
                    summary.baseHonorarios += amount;
                    addMonthlyAmount(summary.monthly, monthKey, monthly => { monthly.baseHonorarios += amount; });
                }
                if (isAutomaticIndirectos(proyecto, transaction.fecha)) {
                    summary.baseIndirectos += amount;
                    const charge = indirectosCharge(amount, proyecto);
                    summary.indirectosAutomaticos += charge;
                    summary.indirectos += charge;
                    addMonthlyAmount(summary.monthly, monthKey, monthly => { monthly.indirectos += charge; monthly.indirectosAutomaticos += charge; monthly.baseIndirectos += amount; });
                }
                const calculatedHonorarios = configuredHonorarios ? 0 : amount * honorariosRate;
                summary.honorarios += calculatedHonorarios;
                addMonthlyAmount(summary.monthly, monthKey, (monthlySummary) => {
                    monthlySummary.honorarios += calculatedHonorarios;
                });
            }

            if (isHonorariosPayment || feeSource(partida, transaction.fecha)) {
                continue;
            }

            if (isIndirectosPartida(partida)) {
                if (isAutomaticIndirectos(proyecto, transaction.fecha)) continue;
                summary.indirectos += amount;
                summary.indirectosLegacyCosto += amount;
                addMonthlyAmount(summary.monthly, monthKey, (monthlySummary) => {
                    monthlySummary.indirectos += amount;
                    monthlySummary.indirectosLegacyCosto += amount;
                });
                continue;
            }

            // Project payments remain project costs. OGC structure is sourced only
            // from active ogc_movimientos to avoid mixing or duplicating costs.
            summary.costosDirectosObra += amount;
            addMonthlyAmount(summary.monthly, monthKey, (monthlySummary) => {
                monthlySummary.costosDirectosObra += amount;
            });
        }
    }

    return summary;
};

export const getOgcFormulaTotals = async (
    ctx: QueryCtx,
    proyecto: Doc<"desarrollos">,
    period: PnlPeriod,
    rates: ExchangeRates,
    ogcMovements: OgcMovement[] = [],
    records?: ProjectPaymentRecords,
) => {
    const projectPaymentSummary = summarizeProjectPaymentRecords(
        proyecto, period, rates, records ?? await loadProjectPaymentRecords(ctx, proyecto, period),
    );
    return calculateOgcFormulaTotals(proyecto, period, rates, ogcMovements, projectPaymentSummary);
};

export const calculateOgcFormulaTotals = (
    proyecto: Doc<"desarrollos">, period: PnlPeriod, rates: ExchangeRates,
    ogcMovements: OgcMovement[], projectPaymentSummary: ReturnType<typeof summarizeProjectPaymentRecords>,
) => {
    const movementSummary = summarizeOgcMovements(ogcMovements, period, rates, proyecto);
    const monthlyOgcMovements = {} as Record<string, MonthlyOgcMovementSummary>;
    mergeMonthlySummaries(monthlyOgcMovements, projectPaymentSummary.monthly);
    mergeMonthlySummaries(monthlyOgcMovements, movementSummary.monthly);

    const honorarios = projectPaymentSummary.honorarios;
    const indirectos = projectPaymentSummary.indirectos + movementSummary.indirectos;
    const ingresosOgc = honorarios + indirectos;
    const mergedStructureBreakdown = OGC_STRUCTURE_COST_GROUPS.map((group) => ({
        key: group.key,
        label: group.label,
        amount: movementSummary.structureBreakdown[group.key] || 0,
    }));
    const costosDirectosObra = projectPaymentSummary.costosDirectosObra;
    const costosEstructuraOgc = movementSummary.costosEstructura;
    const indirectosLegacyCosto = projectPaymentSummary.indirectosLegacyCosto + movementSummary.indirectosLegacyCosto;
    const costosRealesIndirectos = movementSummary.structureBreakdown.indirectos_reales || 0;
    const saldoIndirectos = indirectos - indirectosLegacyCosto - costosRealesIndirectos;
    const costosEstructuraMasIndirectos = costosEstructuraOgc + indirectosLegacyCosto;
    const margenBruto = ingresosOgc - costosDirectosObra - costosEstructuraOgc;
    const ebitda = ingresosOgc - costosEstructuraMasIndirectos;

    return {
        metrics: projectPaymentSummary.metrics,
        indirectosLegacyCosto,
        costosRealesIndirectos,
        saldoIndirectos,
        honorarios,
        indirectos,
        ingresosOgc,
        costosDirectosObra,
        costosEstructuraAsignadaOgc: costosEstructuraOgc,
        costosEstructuraOgc,
        costosEstructuraMasIndirectos,
        margenBruto,
        ebitda,
        estructuraPercent: ingresosOgc > 0 ? costosEstructuraOgc / ingresosOgc : 0,
        ebitdaMargin: ingresosOgc > 0 ? ebitda / ingresosOgc : 0,
        margenBrutoPercent: ingresosOgc > 0 ? margenBruto / ingresosOgc : 0,
        structureBreakdown: mergedStructureBreakdown,
        hasOgcIncomeMovements: movementSummary.hasIncomeMovements,
        hasOgcStructureMovements: movementSummary.hasStructureMovements,
        monthlyOgcMovements,
    };
};

export const getWipFormulaTotals = async (
    ctx: QueryCtx,
    proyecto: Doc<"desarrollos">,
    formulaTotals: Awaited<ReturnType<typeof getOgcFormulaTotals>>,
    period: PnlPeriod,
    rates: ExchangeRates,
    ogcMovements: OgcMovement[],
    records: ProjectPaymentRecords,
) => {
    const presupuesto = formulaTotals.metrics?.presupuesto_aprobado || 0;
    let costoReal = formulaTotals.metrics?.gasto_total || 0;
    if ((proyecto.indirectos_porcentaje !== undefined || proyecto.fee_concepts?.length)) {
        costoReal = calculatePresupuestoMetrics(records.partidas, proyecto.honorarios_monto, await getBudgetIndirectos(ctx, proyecto, records, false)).gasto_total;
    }
    const collectedIncome = await getProjectCollectedIncomeBreakdown(ctx, proyecto._id, period, rates, ogcMovements);
    const pagado = collectedIncome.total;
    const avance = await getControlPhysicalProgressPercent(ctx, proyecto._id);
    const valorGanado = avance * presupuesto;
    const restante = presupuesto - costoReal;
    const cpi = costoReal > 0 ? valorGanado / costoReal : 0;
    const eac = cpi > 0 ? (costoReal + restante) / cpi : 0;
    const varianza = eac > 0 ? presupuesto - eac : 0;
    const saldo = pagado - costoReal;
    const averageMonthlyExpense = calculateAverageMonthlyExpense(records.transactions, period, rates);
    const averageWeeklyExpense = averageMonthlyExpense * 12 / 52;
    const runway = saldo > 0 && averageWeeklyExpense > 0 ? saldo / averageWeeklyExpense : 0;

    return {
        presupuesto,
        costoReal,
        avance,
        valorGanado,
        restante,
        eac,
        varianza,
        cpi,
        pagado,
        ingresosBreakdown: collectedIncome.records,
        saldo,
        runway,
        averageMonthlyExpense,
    };
};

export const pnlQueryArgs = {
    periodYear: v.optional(v.number()),
    cutoffMonth: v.optional(v.number()),
    usdToMxn: v.optional(v.number()),
    eurToMxn: v.optional(v.number()),
    locationKey: v.optional(v.string()),
};

export const getPnlLocationProjects = async (ctx: QueryCtx, locationKey?: string) => {
    const accessibleProjects = await getUserDesarrollos(ctx);
    if (
        locationKey &&
        locationKey !== NO_PROJECT_LOCATION &&
        !(await isValidProjectLocationKey(ctx, locationKey))
    ) {
        throw new Error("La ubicación seleccionada no existe");
    }

    const projects = locationKey
        ? accessibleProjects.filter((project) => matchesProjectLocation(project.ubicacion, locationKey))
        : accessibleProjects;

    return { accessibleProjects, projects };
};

export const getPnlLocationScope = async (ctx: QueryCtx, locationKey?: string) => {
    const { accessibleProjects, projects } = await getPnlLocationProjects(ctx, locationKey);
    const accessibleMovements = await getAccessibleOgcMovements(ctx, accessibleProjects);

    if (!locationKey) {
        return { projects, ogcMovements: accessibleMovements };
    }

    const projectIds = new Set(projects.map((project) => String(project._id)));
    const ogcMovements = accessibleMovements.filter(
        (movement) => !movement.proyecto || projectIds.has(String(movement.proyecto)),
    );

    return { projects, ogcMovements };
};
