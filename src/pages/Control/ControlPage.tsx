import { useMemo, useState, type ReactNode } from "react";
import { ResponsiveCurrency } from "@/components/ui/responsive-currency";
import { useNavigate, useParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import {
    useQuery,
} from "convex/react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import ProgressChart from "@/components/Charts/ProgressChart";
import FamiliaChart from "@/components/Charts/FamiliaChart";
import TopVariancePartidasTable from "@/components/Charts/TopVariancePartidasTable";
import AutorizacionesObraPage from "../AutorizacionesObra/AutorizacionesObraPage";
import ChartConfigModal from "@/components/Charts/ChartConfigModal";
import { useChartConfig } from "@/hooks/useChartConfig";
import { FileText } from "lucide-react";
// import { useAddPartidaModal } from "@/hooks/add-partida-modal";

import { Id } from "convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import styles from "./ControlPage.module.css";

const CHART_PERIODO = "Diario";
const CHART_RANGO_FECHA = "Todo el tiempo";
const pageSpacing = "min-w-0 bg-card px-4 py-5 sm:px-6 sm:py-6 lg:px-8";
const panelPadding = "p-4 md:p-5";

const formatNumber = (amount: number) => {
    return new Intl.NumberFormat('es-MX').format(amount);
};

const toFiniteNumber = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const clamp = (value: number, min: number, max: number) => {
    return Math.min(Math.max(value, min), max);
};

const trimTrailingZero = (value: number) => {
    return value.toFixed(1).replace(/\.0$/, "");
};

const formatCurrencyCompact = (amount: number) => {
    const safeAmount = toFiniteNumber(amount);
    const sign = safeAmount < 0 ? "-" : "";
    const absoluteAmount = Math.abs(safeAmount);

    const compact = absoluteAmount >= 1_000_000
        ? `${sign}$${trimTrailingZero(absoluteAmount / 1_000_000)}M`
        : absoluteAmount >= 1_000
            ? `${sign}$${trimTrailingZero(absoluteAmount / 1_000)}K`
            : `${sign}$${formatNumber(Math.round(absoluteAmount))}`;
    return <ResponsiveCurrency amount={safeAmount} compact={compact} />;
};

type CurrencyMetricProps = {
    amount: number;
    currency?: string;
};

function getCurrencyDisplayParts(amount: number, currency: string) {
    const safeAmount = toFiniteNumber(amount);
    const formatter = new Intl.NumberFormat("es-MX", {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    const parts = formatter.formatToParts(safeAmount);
    const decimalIndex = parts.findIndex((part) => part.type === "decimal");

    if (decimalIndex === -1) {
        return {
            whole: formatter.format(safeAmount),
            fraction: "",
        };
    }

    return {
        whole: parts.slice(0, decimalIndex).map((part) => part.value).join(""),
        fraction: parts.slice(decimalIndex).map((part) => part.value).join(""),
    };
}

function CurrencyMetric({ amount, currency = "MXN" }: CurrencyMetricProps) {
    const { whole, fraction } = getCurrencyDisplayParts(amount, currency);

    return (
        <span className="tabular-nums">
            {whole}
            {fraction ? (
                <span className="ml-1 whitespace-nowrap text-[0.5em] leading-none">
                    {fraction}
                </span>
            ) : null}
        </span>
    );
}

const formatDecimalMetric = (value: number | null) => {
    if (value === null || !Number.isFinite(value)) return "N/D";
    return value.toFixed(2);
};

type ControlMetricCardProps = {
    label: string;
    value: ReactNode;
    tone?: "default" | "danger" | "success";
};

function ControlMetricCard({ label, value, tone = "default" }: ControlMetricCardProps) {
    const toneClass = {
        default: "text-foreground",
        danger: "text-[#802424]",
        success: "text-[#1A5D21]",
    }[tone];

    return (
        <Card className="bg-card shadow-none border border-border rounded-md min-w-0">
            <CardContent className={cn("flex h-full flex-col gap-1.5 text-left", panelPadding)}>
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className={cn(styles.earnedValue, "mt-auto tabular-nums", toneClass)}>
                    {value}
                </p>
            </CardContent>
        </Card>
    );
}


export default function ControlPage() {
    const { proyectoId } = useParams<{ proyectoId: string }>();
    const navigate = useNavigate();
    const currentUser = useQuery(api.users.getCurrentUser);
    const isAdmin = currentUser?.role === "admin";

    // Modal state
    const [activeChartId, setActiveChartId] = useState<string | null>(null);

    // Persistent chart configurations
    const chart1Config = useChartConfig({
        proyectoId: proyectoId as Id<"desarrollos">,
        chartId: "control-chart-1",
        defaultConfig: {
            title: "Gasto Mano de Obra",
            color: "#256A34",
            height: 300,
            familias: [],
        },
    });

    const chart2Config = useChartConfig({
        proyectoId: proyectoId as Id<"desarrollos">,
        chartId: "control-chart-2",
        defaultConfig: {
            title: "Indirectos",
            color: "#10B981",
            height: 300,
            familias: [],
        },
    });

    // Add partida modal
    // const addPartidaModal = useAddPartidaModal();

    // const createPayment = useMutation(api.pagos.create);
    // Fetch current project
    const proyecto = useQuery(api.desarrollos.getById, proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip");

    // Fetch metrics from meticas_presupuesto (same as PresupuestoPage)
    const budgetMetrics = useQuery(
        api.meticas_presupuesto.getByProyecto,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    const currencyInfo = useQuery(
        api.currency_helpers.getProjectDefaultCurrency,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );
    const moneda = currencyInfo?.defaultCurrency || "MXN";

    // Fetch all partidas for the table with pagination
    // const { results: allPartidas } = usePaginatedQuery(
    //     api.partida.getByProjectPaginated,
    //     proyectoId ? { projectId: proyectoId as Id<"desarrollos"> } : "skip",
    //     { initialNumItems: 100 }
    // );

    // Fetch progress chart data
    const progressChartData = useQuery(
        api.transacciones.getProgressChartData,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    const programaObraSchedules = useQuery(
        api.programa_obra.getSchedulesByProyecto,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    const programaObraDetalles = useQuery(
        api.programa_obra.getDetallesByProyecto,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    // Fetch data for chart 1 based on its persisted configuration
    const chart1Data = useQuery(
        api.transacciones.getFamiliaChartData,
        proyectoId && !chart1Config.isLoading
            ? {
                proyecto_id: proyectoId as Id<"desarrollos">,
                partidas: chart1Config.config.partidas,
                familias: chart1Config.config.familias,
                sub_partidas: chart1Config.config.sub_partidas,
            }
            : "skip"
    );


    // Fetch data for chart 2 based on its persisted configuration
    const chart2Data = useQuery(
        api.transacciones.getFamiliaChartData,
        proyectoId && !chart2Config.isLoading
            ? {
                proyecto_id: proyectoId as Id<"desarrollos">,
                partidas: chart2Config.config.partidas,
                familias: chart2Config.config.familias,
                sub_partidas: chart2Config.config.sub_partidas,
            }
            : "skip"
    );

    const topVariancePartidas = useQuery(
        api.transacciones.getTopVariancePartidas,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    // Get current chart config for modal
    const getActiveChartConfig = () => {
        if (activeChartId === "control-chart-1") return chart1Config;
        if (activeChartId === "control-chart-2") return chart2Config;
        return null;
    };

    const activeConfig = getActiveChartConfig();

    const earnedValueMetrics = useMemo(() => {
        const approvedBudget = Math.max(toFiniteNumber(budgetMetrics?.presupuesto_aprobado), 0);
        const actualCost = Math.max(toFiniteNumber(budgetMetrics?.gasto_total), 0);
        const schedules = programaObraSchedules || [];
        const detalles = programaObraDetalles || [];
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
        const earnedValue = approvedBudget * (physicalProgressPercent / 100);
        const cpi = actualCost > 0 ? earnedValue / actualCost : null;
        const remainingBudget = approvedBudget - actualCost;
        const eac = cpi && cpi > 0 ? (actualCost + remainingBudget) / cpi : null;

        return {
            approvedBudget,
            physicalProgressPercent,
            earnedValue,
            actualCost,
            cpi,
            eac,
        };
    }, [budgetMetrics, programaObraSchedules, programaObraDetalles]);

    if (!proyecto || !budgetMetrics || !programaObraSchedules || !programaObraDetalles) {
        return <div className={cn(pageSpacing, "min-h-screen flex items-center justify-center")}>
            <p className="text-muted-foreground">Cargando datos...</p>
        </div>;
    }

    const approvedBudget = toFiniteNumber(budgetMetrics.presupuesto_aprobado);
    const totalSpent = toFiniteNumber(budgetMetrics.gasto_total);
    const remainingBudget = toFiniteNumber(budgetMetrics.por_gastar);
    const progressMetrics = [
        { label: "Gasto", amount: totalSpent },
        { label: "Por ejercer", amount: remainingBudget },
        { label: "Indirectos automáticos", amount: budgetMetrics.indirectos_monto },
        { label: "Honorarios", amount: budgetMetrics.honorarios_monto },
    ];

    return (
        <div className={cn(pageSpacing, styles.page)}>
            <div className="grid min-w-0 gap-6 lg:gap-8">
                <header className="flex flex-col gap-3 text-left sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                        <p className="mb-1 text-sm text-muted-foreground">Proyecto</p>
                        <h1 className="break-words text-2xl text-foreground">{proyecto.nombre}</h1>
                    </div>
                    {isAdmin && (
                        <Button
                            variant="outline"
                            className="shrink-0"
                            onClick={() => navigate(`/proyecto/${proyectoId}/reportes?sections=executive,financial,earned_value,cashflow,variances,program`)}
                        >
                            <FileText className="mr-2 h-4 w-4" />
                            Reporte
                        </Button>
                    )}
                </header>

                <dl aria-label="Resumen del presupuesto" className={cn(styles.budgetMetrics, "grid gap-x-4 gap-y-4 text-left")}>
                    <div className="min-w-0">
                        <dt className="mb-1 text-xs text-muted-foreground">Presupuesto aprobado</dt>
                        <dd className={cn(styles.budgetValue, "text-foreground")}>
                            <CurrencyMetric amount={approvedBudget} currency={moneda} />
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="mb-1 text-xs text-muted-foreground">Gasto total</dt>
                        <dd className="space-y-2">
                            <div className={cn(styles.budgetValue, "text-[#802424]")}>
                                <CurrencyMetric amount={totalSpent} currency={moneda} />
                            </div>
                            <Badge variant="secondary" className="rounded-xl border-border-strong py-1.5 text-[10px] font-normal leading-none text-muted-foreground">
                                Avance {approvedBudget > 0 ? Math.round((totalSpent / approvedBudget) * 100) : 0}%
                            </Badge>
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="mb-1 text-xs text-muted-foreground">Por gastar</dt>
                        <dd className="space-y-2">
                            <div className={cn(styles.budgetValue, "text-[#1A5D21]")}>
                                <CurrencyMetric amount={remainingBudget} currency={moneda} />
                            </div>
                            <Badge variant="secondary" className="rounded-xl border-border-strong py-1.5 text-[10px] font-normal leading-none text-muted-foreground">
                                Pendiente {approvedBudget > 0 ? Math.round((remainingBudget / approvedBudget) * 100) : 0}%
                            </Badge>
                        </dd>
                    </div>
                </dl>

                <section aria-label="Valor ganado" className={cn(styles.earnedMetrics, "grid gap-3 border-t border-border pt-6 lg:pt-8")}>
                    <ControlMetricCard
                        label="Avance físico real"
                        value={`${Math.round(earnedValueMetrics.physicalProgressPercent)}%`}
                    />
                    <ControlMetricCard
                        label="Valor ganado (EV)"
                        value={formatCurrencyCompact(earnedValueMetrics.earnedValue)}
                    />
                    <ControlMetricCard
                        label="Costo real acum. (AC)"
                        value={formatCurrencyCompact(earnedValueMetrics.actualCost)}
                    />
                    <ControlMetricCard
                        label="CPI"
                        value={formatDecimalMetric(earnedValueMetrics.cpi)}
                        tone={earnedValueMetrics.cpi === null ? "default" : earnedValueMetrics.cpi > 1 ? "success" : earnedValueMetrics.cpi < 1 ? "danger" : "default"}
                    />
                    <ControlMetricCard
                        label="EAC (Costo al cierre)"
                        value={earnedValueMetrics.eac === null ? "N/D" : formatCurrencyCompact(earnedValueMetrics.eac)}
                        tone={
                            earnedValueMetrics.eac === null || earnedValueMetrics.approvedBudget <= 0
                                ? "default"
                                : earnedValueMetrics.eac < earnedValueMetrics.approvedBudget
                                    ? "success"
                                    : earnedValueMetrics.eac > earnedValueMetrics.approvedBudget
                                        ? "danger"
                                        : "default"
                        }
                    />
                </section>

                <section aria-label="Evolución del gasto" className={cn("grid min-w-0 gap-4 rounded-md border border-border bg-card", panelPadding)}>
                    <dl className={cn(styles.progressMetrics, "flex flex-wrap gap-x-1 gap-y-3 text-left sm:gap-x-4")}>
                        {progressMetrics.map(({ label, amount }) => (
                            <div key={label} className="flex flex-col justify-between gap-1">
                                <dt className={cn(styles.progressLabel, "text-muted-foreground")}>{label}</dt>
                                <dd className={cn(styles.progressValue, "tabular-nums")}>${formatNumber(Math.round(amount || 0))}</dd>
                            </div>
                        ))}
                    </dl>

                    <ul aria-label="Series del gráfico de gastos" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                        <li className="flex items-center gap-2">
                            <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-[#B6C3D0]" />
                            Gasto Proyectado
                        </li>
                        <li className="flex items-center gap-2">
                            <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-[#93B0C3]" />
                            Gasto Real
                        </li>
                    </ul>

                    <ProgressChart
                        data={progressChartData || []}
                        proyectoId={proyectoId as Id<"desarrollos">}
                        selectedPeriodo={CHART_PERIODO}
                        selectedRangoFecha={CHART_RANGO_FECHA}
                    />
                </section>

                <div className={cn(styles.familyCharts, "grid min-w-0 gap-4")}>
                    {chart1Config.isLoading ? (
                        <div className="flex h-64 items-center justify-center rounded-lg bg-background">
                            <p className="text-muted-foreground">Cargando configuración...</p>
                        </div>
                    ) : (
                        <FamiliaChart
                            chartId="control-chart-1"
                            data={chart1Data?.dataPoints || []}
                            title={chart1Config.config.title}
                            total={chart1Data?.total || 0}
                            color={chart1Config.config.color}
                            height={chart1Config.config.height}
                            partidas={chart1Config.config.partidas}
                            familias={chart1Config.config.familias}
                            sub_partidas={chart1Config.config.sub_partidas}
                            className={panelPadding}
                            onConfigClick={() => setActiveChartId("control-chart-1")}
                        />
                    )}

                    {chart2Config.isLoading ? (
                        <div className="flex h-64 items-center justify-center rounded-lg bg-background">
                            <p className="text-muted-foreground">Cargando configuración...</p>
                        </div>
                    ) : (
                        <FamiliaChart
                            chartId="control-chart-2"
                            data={chart2Data?.dataPoints || []}
                            title={chart2Config.config.title}
                            total={chart2Data?.total || 0}
                            color={chart2Config.config.color}
                            height={chart2Config.config.height}
                            partidas={chart2Config.config.partidas}
                            familias={chart2Config.config.familias}
                            sub_partidas={chart2Config.config.sub_partidas}
                            className={panelPadding}
                            onConfigClick={() => setActiveChartId("control-chart-2")}
                        />
                    )}
                </div>

                <TopVariancePartidasTable
                    rows={topVariancePartidas || []}
                    isLoading={Boolean(proyectoId) && topVariancePartidas === undefined}
                    currency={moneda}
                    className="mt-0 min-w-0"
                />

                <AutorizacionesObraPage embedded />
            </div>

            {/* Persistent Configuration Modal */}
            {activeChartId && activeConfig && proyectoId && (
                <ChartConfigModal
                    isOpen={true}
                    onClose={() => setActiveChartId(null)}
                    proyectoId={proyectoId as Id<"desarrollos">}
                    chartId={activeChartId}
                    currentConfig={activeConfig.config}
                    onSave={activeConfig.saveConfig}
                    onReset={activeConfig.resetConfig}
                />
            )}
        </div>
    );
}
