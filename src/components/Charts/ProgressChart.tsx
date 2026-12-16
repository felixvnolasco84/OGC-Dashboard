import React from "react";
import { AxisOptions, Chart } from "react-charts";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import {
    excelSerialToIsoDate,
    parseProjectDate,
    toIsoDate,
} from "../../../convex/reportingUtils";
import { formatCurrencyCompact } from "@/lib/format";
// import { Settings } from "lucide-react";
// import { Button } from "@/components/ui/button";
// import { useWeeklyAvanceModal } from "@/hooks/weekly-avance-modal";
// import WeeklyAvanceModal from "@/components/modals/weekly-avance-modal";

interface ChartDataPoint {
    date: string;
    gastoProgramado?: number;
    gastoTotal?: number;
    avanceReal?: number;
}

interface ProjectedSeriesPoint {
    date: string;
    amount: number;
}

interface ProgressChartProps {
    data: ChartDataPoint[];
    proyectoId?: Id<"desarrollos"> | Id<"sales_projects">;
    projectedSeries?: ProjectedSeriesPoint[];
    emptyProjectedMessage?: string;
    height?: number;
    selectedPeriodo?: string; // "Diario", "Semanal", "Mensual"
    selectedRangoFecha?: string; // "Ultimos 7 dias", "Ultimos 30 dias", etc.
    isSalesProject?: boolean; // Flag to indicate if this is a sales project
}

// Data structure that matches react-charts expected format
type ReactChartsDataPoint = {
    primary: Date;
    secondary: number;
};

type ReactChartsSeries = {
    label: string;
    data: ReactChartsDataPoint[];
};

const projectedColor = "#B6C3D0";
const realColor = "#93B0C3";
const toSafeId = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "-");

export default function ProgressChart({
    data,
    proyectoId,
    projectedSeries,
    emptyProjectedMessage = "No hay totales semanales proyectados cargados para las obras seleccionadas.",
    height = 320,
    selectedPeriodo = "Diario",
    selectedRangoFecha = "Ultimos 30 dias",
    isSalesProject = false
}: ProgressChartProps) {
    const reactId = React.useId();
    const gradientIdPrefix = React.useMemo(() => `progress-chart-${toSafeId(reactId)}`, [reactId]);
    const projectedGradientId = `${gradientIdPrefix}-projected`;
    const realGradientId = `${gradientIdPrefix}-real`;
    const showFutureProjections = !isSalesProject && selectedRangoFecha === "Todo el tiempo";
    const usesExternalProjectedSeries = projectedSeries !== undefined;

    // Query weekly projected totals if proyectoId is provided (only for regular projects)
    const projectedData = useQuery(
        api.weekly_projected_totals.getCumulativeTotals,
        proyectoId && !isSalesProject && !usesExternalProjectedSeries
            ? { proyecto: proyectoId as Id<"desarrollos"> }
            : "skip"
    );

    // Query weekly avance real data (only for regular projects)
    const weeklyAvanceData = useQuery(
        api.weekly_avance_real.getByProyecto,
        proyectoId && !isSalesProject && !usesExternalProjectedSeries
            ? { proyecto: proyectoId as Id<"desarrollos"> }
            : "skip"
    );

    // Query project info for modal
    // const proyecto = useQuery(
    //     api.desarrollos.getById,
    //     proyectoId ? { id: proyectoId } : "skip"
    // );

    // Modal hook
    // const weeklyAvanceModal = useWeeklyAvanceModal();

    // Helper: Get date range based on filter
    const getDateRangeFilter = React.useMemo(() => {
        const now = new Date();
        now.setHours(12, 0, 0, 0);
        
        // The actual series and historical ranges end today.
        if (selectedRangoFecha === "Todo el tiempo") {
            return { startDate: null, endDate: now };
        }

        const daysMap: { [key: string]: number } = {
            "Ultimos 7 dias": 7,
            "Ultimos 30 dias": 30,
            "Ultimos 60 dias": 60,
            "Ultimos 90 dias": 90,
            "Ultimos 180 dias": 180,
            "Ultimos 365 dias": 365,
        };

        const days = daysMap[selectedRangoFecha] || 30;
        const startDate = new Date(now);
        startDate.setDate(startDate.getDate() - days);

        return { startDate, endDate: now };
    }, [selectedRangoFecha]);

    // State for zoom range
    const [dateRange] = React.useState<{ start: Date | null; end: Date | null }>({
        start: null,
        end: null,
    });

    // Use real data if available, otherwise check for projected data, finally fall back to mock
    const rawData = React.useMemo(() => {
        if (data.length > 0) return data;
        if (projectedSeries && projectedSeries.length > 0) return [];
        if (projectedData && projectedData.length > 0) return [];
        return [];
    }, [data, projectedData, projectedSeries]);

    // Helper to parse date string to Date object
    const parseDateFromLabel = (dateLabel: string | undefined): Date => {
        const iso = parseProjectDate(dateLabel);
        return iso ? new Date(`${iso}T12:00:00`) : new Date(Number.NaN);
    };

    const { chartData, spendingByDate } = React.useMemo(() => {
        const actualDataMap = new Map<string, number>();
        rawData.forEach((point) => {
            const normalizedDate = parseProjectDate(point.date);
            if (!normalizedDate || parseDateFromLabel(normalizedDate) > getDateRangeFilter.endDate) return;
            const amount = point.gastoTotal ?? 0;
            const previous = actualDataMap.get(normalizedDate);
            // Transactions arrive in chronological order, with the closing balance last for each day.
            actualDataMap.set(normalizedDate, isSalesProject && previous !== undefined
                ? Math.max(previous, amount)
                : amount);
        });

        // Process weekly avance real data
        // const avanceRealMap = new Map<string, number>();
        // if (weeklyAvanceData && weeklyAvanceData.length > 0) {
        //     weeklyAvanceData.forEach((avanceRecord) => {
        //         // Convert Excel serial date to the same format used in the chart
        //         const dateLabel = excelDateToString(avanceRecord.week_date);
        //         avanceRealMap.set(dateLabel, avanceRecord.avance_real);
        //     });
        // }

        const projections = usesExternalProjectedSeries
            ? (projectedSeries ?? []).flatMap((projection) => {
                const date = parseProjectDate(projection.date);
                return date ? [{ date, amount: projection.amount }] : [];
            })
            : (projectedData ?? []).flatMap((projection) => {
                const date = excelSerialToIsoDate(projection.week_date);
                return date ? [{ date, amount: projection.cumulative_total }] : [];
            });

        // Carry both balances forward before any display filters or chart-only points are applied.
        const spendingByDate = new Map<string, { real: number; projected: number | null }>();
        if (!isSalesProject) {
            const projectedHistory = new Map<string, number>(projections.map(({ date, amount }) => [date, amount]));
            const spendingDates = new Set([...actualDataMap.keys(), ...projectedHistory.keys()]);
            let real = 0;
            let projected = projectedHistory.size > 0 ? 0 : null;
            for (const date of [...spendingDates].sort()) {
                real = actualDataMap.get(date) ?? real;
                projected = projectedHistory.get(date) ?? projected;
                spendingByDate.set(date, { real, projected });
            }
        }

        const projectedDataMap = new Map<string, number>();
        if (projections.length > 0) {
            const filteredProjections = projections.filter(({ date }) => {
                const projDate = parseDateFromLabel(date);
                if (!showFutureProjections && projDate > getDateRangeFilter.endDate) {
                    return false;
                }
                // If startDate is set, also filter by it
                if (getDateRangeFilter.startDate && projDate < getDateRangeFilter.startDate) {
                    return false;
                }
                return true;
            });

            // Apply period aggregation if needed
            let dataToUse = filteredProjections;

            if (selectedPeriodo === "Semanal") {
                // Weekly data is already aggregated, just use it
                dataToUse = filteredProjections;
            } else if (selectedPeriodo === "Mensual") {
                // Group by month
                const monthlyMap = new Map<string, typeof filteredProjections[0]>();
                filteredProjections.forEach((projection) => {
                    const monthKey = projection.date.slice(0, 7);

                    // Keep the last week of each month (highest cumulative)
                    const existing = monthlyMap.get(monthKey);
                    if (!existing || projection.amount > existing.amount) {
                        monthlyMap.set(monthKey, projection);
                    }
                });
                dataToUse = Array.from(monthlyMap.values());
            }
            // For "Diario", we use weekly data as-is since it's the finest granularity we have

            // Store projected data in separate map
            dataToUse.forEach(({ date, amount }) => {
                projectedDataMap.set(date, amount);
            });
        }

        // Combine all datasets: create unified date set
        const allDates = new Set([
            ...actualDataMap.keys(),
            ...projectedDataMap.keys(),
            // ...avanceRealMap.keys()
        ]);

        const dataMap = new Map<string, ChartDataPoint>();
        allDates.forEach(date => {
            const actualAmount = actualDataMap.get(date);
            const projectedAmount = projectedDataMap.get(date);
            // const weeklyAvance = avanceRealMap.get(date);

            dataMap.set(date, {
                date: date,
                gastoProgramado: projectedAmount || 0,
                gastoTotal: actualAmount || 0,
                // avanceReal: weeklyAvance || actualData?.avanceReal || 0,
            });
        });

        // Real data already ends today. Projections follow the selected range above.
        const allData = Array.from(dataMap.values());

        const chartData = allData.filter((point) => {
            const pointDate = parseDateFromLabel(point.date);
            // If startDate is set, also filter by it
            if (getDateRangeFilter.startDate && pointDate < getDateRangeFilter.startDate) {
                return false;
            }
            return true;
        });
        return { chartData, spendingByDate };
    }, [rawData, projectedData, projectedSeries, usesExternalProjectedSeries, weeklyAvanceData, selectedPeriodo, getDateRangeFilter, isSalesProject, showFutureProjections]);

    // Transform data for react-charts format
    const transformedDataWithOrder = React.useMemo(() => {
        if (chartData.length === 0) return { series: [] as ReactChartsSeries[], isRealLarger: false };

        const parseDateString = (dateStr: string | undefined): Date => {
            return parseDateFromLabel(dateStr);
        };

        // Filter out any data points with invalid dates first
        const validData = chartData.filter((d) =>
            Boolean(parseProjectDate(d.date)));

        // Sort data by date to prevent vertical spikes
        const sortedData = [...validData].sort((a, b) => {
            const dateA = parseDateString(a.date);
            const dateB = parseDateString(b.date);
            return dateA.getTime() - dateB.getTime();
        });

        // Filter by date range if set
        const filteredData = sortedData.filter((d) => {
            if (!dateRange.start || !dateRange.end) return true;
            const date = parseDateString(d.date);
            return date >= dateRange.start && date <= dateRange.end;
        });

        // Gasto Proyectado (Light blue area) - from weekly projected totals
        const proyectadoData = filteredData
            .filter(d => (d.gastoProgramado || 0) > 0)
            .map((d) => ({
                primary: parseDateString(d.date),
                secondary: d.gastoProgramado || 0,
            }));

        // Gasto Real (Darker blue area) - actual spending from transactions
        const realData = filteredData
            .filter(d => (d.gastoTotal || 0) > 0)
            .map((d) => ({
                primary: parseDateString(d.date),
                secondary: d.gastoTotal || 0,
            }));

        // Find the overall max date from both series to extend shorter series
        const allDataPoints = [...proyectadoData, ...realData];
        let overallMaxDate: Date | undefined = undefined;
        let latestHistoricalDate: Date | undefined;
        for (const d of allDataPoints) {
            if (!overallMaxDate || d.primary > overallMaxDate) {
                overallMaxDate = d.primary;
            }
            if (d.primary <= getDateRangeFilter.endDate && (!latestHistoricalDate || d.primary > latestHistoricalDate)) {
                latestHistoricalDate = d.primary;
            }
        }

        // Extend proyectadoData to the max date if it ends earlier
        // This prevents the "floating" appearance where one series ends before the other
        if (proyectadoData.length > 0 && overallMaxDate !== undefined) {
            const lastProyectado = proyectadoData[proyectadoData.length - 1];
            const maxDate = overallMaxDate;
            if (lastProyectado.primary.getTime() < maxDate.getTime()) {
                // Add a point at the max date with the last known value to extend the area
                proyectadoData.push({
                    primary: maxDate,
                    secondary: lastProyectado.secondary,
                });
            }
        }

        // Extend the actual series only across historical points.
        if (realData.length > 0 && latestHistoricalDate !== undefined) {
            const lastReal = realData[realData.length - 1];
            if (lastReal.primary < latestHistoricalDate) {
                realData.push({
                    primary: latestHistoricalDate,
                    secondary: lastReal.secondary,
                });
            }
        }

        // Calculate max values for each series to determine render order
        const maxProyectado = proyectadoData.length > 0 
            ? Math.max(...proyectadoData.map(d => d.secondary)) 
            : 0;
        const maxReal = realData.length > 0 
            ? Math.max(...realData.map(d => d.secondary)) 
            : 0;

        // Build series array with larger series first (rendered in back)
        // This ensures the smaller series overlays the larger one properly
        const series: ReactChartsSeries[] = [];

        if (maxProyectado >= maxReal) {
            // Proyectado is larger or equal - render it first (back)
            if (proyectadoData.length > 0) {
                series.push({
                    label: 'Gasto Proyectado',
                    data: proyectadoData,
                });
            }
            if (realData.length > 0) {
                series.push({
                    label: 'Gasto Real',
                    data: realData,
                });
            }
        } else {
            // Real is larger - render it first (back)
            if (realData.length > 0) {
                series.push({
                    label: 'Gasto Real',
                    data: realData,
                });
            }
            if (proyectadoData.length > 0) {
                series.push({
                    label: 'Gasto Proyectado',
                    data: proyectadoData,
                });
            }
        }

        // Avance % (Dashed line)
        const avanceData = filteredData
            .filter(d => d.avanceReal !== undefined && d.avanceReal > 0)
            .map((d) => ({
                primary: parseDateString(d.date),
                secondary: d.avanceReal || 0,
            }));

        if (avanceData.length > 0) {
            series.push({
                label: 'Avance %',
                data: avanceData,
            });
        }

        // Return series with color order info
        return {
            series,
            isRealLarger: maxReal > maxProyectado
        };
    }, [chartData, dateRange.start, dateRange.end, getDateRangeFilter.endDate]);

    // Extract series and color order from transformed data
    const transformedData = transformedDataWithOrder.series;
    const isRealLarger = transformedDataWithOrder.isRealLarger;

    // Dynamic colors based on series order - larger series gets lighter color (back), smaller gets darker (front)
    const chartColors = React.useMemo(() => {
        if (isRealLarger) {
            // Real is larger (rendered first/back) - Real gets light, Proyectado gets dark
            return [realColor, projectedColor];
        } else {
            // Proyectado is larger or equal (rendered first/back) - Proyectado gets light, Real gets dark
            return [projectedColor, realColor];
        }
    }, [isRealLarger]);

    // Calculate the actual date range from all series data
    const dateRangeBounds = React.useMemo(() => {
        if (transformedData.length === 0) return { min: undefined, max: undefined };
        
        let minDate: Date | undefined;
        let maxDate: Date | undefined;
        
        transformedData.forEach(series => {
            series.data.forEach(point => {
                if (!minDate || point.primary < minDate) {
                    minDate = point.primary;
                }
                if (!maxDate || point.primary > maxDate) {
                    maxDate = point.primary;
                }
            });
        });
        
        return { min: minDate, max: maxDate };
    }, [transformedData]);

    const primaryAxis = React.useMemo<AxisOptions<ReactChartsDataPoint>>(
        () => ({
            getValue: (datum) => datum.primary,
            scaleType: 'time',
            showGrid: true,
            // Set explicit min/max to prevent empty space at chart edges
            min: dateRangeBounds.min,
            max: dateRangeBounds.max,
            padBandRange: false,
        }),
        [dateRangeBounds]
    );

    const secondaryAxes = React.useMemo<AxisOptions<ReactChartsDataPoint>[]>(
        () => {
            return [
                {
                    getValue: (datum) => datum.secondary,
                    scaleType: 'linear',
                    elementType: "area",
                    stacked: false,
                    showGrid: false,
                    showDatumElements: false, // Hide data point markers for cleaner look
                    min: 0, // Always start Y-axis from 0
                    // Let react-charts auto-calculate the max from all series data
                    formatters: {
                        scale: (value: number) => {
                            if (value >= 1000000) {
                                return `$${(value / 1000000).toFixed(1)}M`;
                            } else if (value >= 1000) {
                                return `$${(value / 1000).toFixed(0)}K`;
                            }
                            return new Intl.NumberFormat('es-MX', {
                                style: 'currency',
                                currency: 'MXN',
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 0,
                            }).format(value);
                        },
                        tooltip: (value: number) => {
                            return new Intl.NumberFormat('es-MX', {
                                style: 'currency',
                                currency: 'MXN',
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 0,
                            }).format(value);
                        },
                    },
                },
            ];
        },
        [transformedData]
    );

    // const handleOpenAvanceModal = () => {
    //     if (proyectoId && proyecto) {
    //         weeklyAvanceModal.onOpen({
    //             proyectoId,
    //             proyectoNombre: proyecto.nombre,
    //         });
    //     }
    // };

    return (
        <div className="w-full h-full relative flex flex-col items-end space-y-2">
            {/* Configure Avance Button */}
            {/* {proyectoId && (
                <Button
                    variant="outline"
                    size="icon"
                    onClick={handleOpenAvanceModal}
                    className="bg-card hover:bg-background"
                >
                    <Settings className="h-4 w-4" />
                </Button>
            )} */}

            {/* Info message when no projected data */}
            {proyectoId && !usesExternalProjectedSeries && (!projectedData || projectedData.length === 0) && (
                <div className="absolute top-12 left-1/2 transform -translate-x-1/2 z-40 px-4 py-2 bg-warning-muted border border-warning-border rounded-md text-xs text-warning">
                    ℹ️ No hay totales semanales proyectados cargados. Carga los datos desde la página de Admin.
                </div>
            )}
            {usesExternalProjectedSeries && projectedSeries.length === 0 && data.length > 0 && (
                <div className="absolute top-12 left-1/2 transform -translate-x-1/2 z-40 px-4 py-2 bg-warning-muted border border-warning-border rounded-md text-xs text-warning">
                    ℹ️ {emptyProjectedMessage}
                </div>
            )}

            {/* Show empty state if no data */}
            {transformedData.length === 0 ? (
                <div className="w-full flex items-center justify-center" style={{ height: `${height}px` }}>
                    <div className="text-center text-subtle-foreground">
                        <p className="text-sm">No hay datos disponibles para mostrar</p>
                    </div>
                </div>
            ) : (
                <div
                    className="w-full pointer-events-none relative progress-chart-container"
                    style={{
                        height: `${height}px`,
                        background: 'hsl(var(--card))'
                    }}
                >
                    <style>
                        {`
                            .progress-chart-container .Axis .domain,
                            .progress-chart-container .Axis .domainAndTicks > .tick line {
                                stroke: transparent !important;
                            }

                            .progress-chart-container .Axis .grid line {
                                stroke: hsl(var(--border)) !important;
                                stroke-width: 1;
                            }

                            .progress-chart-container .Axis text.tickLabel {
                                fill: hsl(var(--muted-foreground)) !important;
                                font-size: 12px !important;
                                font-weight: 400;
                            }

                            .progress-chart-container svg path {
                                transition: none;
                            }
                        `}
                    </style>

                    <div className="pointer-events-auto w-full h-full">
                        <Chart
                            options={{
                                data: transformedData,
                                primaryAxis,
                                secondaryAxes,
                                // Dynamic colors based on series order - larger series in back gets lighter color
                                defaultColors: chartColors,
                                getSeriesStyle: (series) => {
                                    const isProjected = series.label === 'Gasto Proyectado';
                                    const seriesColor = isProjected ? projectedColor : realColor;
                                    const gradientId = isProjected ? projectedGradientId : realGradientId;

                                    return {
                                        color: seriesColor,
                                        area: {
                                            fill: `url(#${gradientId})`,
                                            opacity: 1,
                                            stroke: "none",
                                        },
                                        line: {
                                            stroke: "transparent",
                                            strokeWidth: 0,
                                        },
                                    };
                                },
                                dark: false,
                                interactionMode: "primary",
                                renderSVG: () => (
                                    <defs>
                                        <linearGradient id={projectedGradientId} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor={projectedColor} stopOpacity="0.52" />
                                            <stop offset="45%" stopColor={projectedColor} stopOpacity="0.36" />
                                            <stop offset="78%" stopColor={projectedColor} stopOpacity="0.24" />
                                            <stop offset="100%" stopColor={projectedColor} stopOpacity="0.16" />
                                        </linearGradient>
                                        <linearGradient id={realGradientId} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor={realColor} stopOpacity="0.58" />
                                            <stop offset="45%" stopColor={realColor} stopOpacity="0.42" />
                                            <stop offset="78%" stopColor={realColor} stopOpacity="0.30" />
                                            <stop offset="100%" stopColor={realColor} stopOpacity="0.20" />
                                        </linearGradient>
                                    </defs>
                                ),
                                
                                tooltip: {
                                    show: true,
                                    align: 'auto',
                                    render: ({ focusedDatum }) => {
                                        if (!focusedDatum) return null;

                                        const date = focusedDatum.primaryValue as Date;
                                        const dateStr = date.toLocaleDateString('es-MX', {
                                            day: '2-digit',
                                            month: 'short',
                                            year: 'numeric'
                                        });

                                        const cutoff = toIsoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
                                        const seriesData: Array<{ label: string; value: number | null; color: string }> = [];
                                        let total: number | null = 0;

                                        if (!isSalesProject) {
                                            const spending = cutoff && spendingByDate.get(cutoff);
                                            if (!spending) return null;

                                            total = date > getDateRangeFilter.endDate ? null : spending.real;
                                            seriesData.push(
                                                { label: 'Proyectado acumulado', value: spending.projected, color: projectedColor },
                                                { label: 'Real acumulado', value: total, color: realColor },
                                            );
                                        } else {
                                            for (const label of ['Gasto Proyectado', 'Gasto Real']) {
                                                const series = transformedData.find(s => s.label === label);
                                                let value = 0;
                                                if (series) {
                                                    let closestPointIndex = 0;
                                                    let minDiff = Math.abs(series.data[0].primary.getTime() - date.getTime());
                                                    series.data.forEach((point, index) => {
                                                        const diff = Math.abs(point.primary.getTime() - date.getTime());
                                                        if (diff < minDiff) {
                                                            minDiff = diff;
                                                            closestPointIndex = index;
                                                        }
                                                    });

                                                    const closestPoint = series.data[closestPointIndex];
                                                    const daysDiff = minDiff / (1000 * 60 * 60 * 24);
                                                    value = daysDiff <= 7 ? closestPoint.secondary : 0;
                                                    if (label === 'Gasto Real') total = value;
                                                    if (value > 0 && closestPointIndex > 0) {
                                                        value -= series.data[closestPointIndex - 1].secondary;
                                                    }
                                                }
                                                seriesData.push({ label, value, color: label === 'Gasto Proyectado' ? projectedColor : realColor });
                                            }
                                        }

                                        return (
                                            <div style={{ minWidth: '200px' }}>
                                                {/* Header chips */}
                                                <div style={{
                                                    fontSize: '12px',
                                                    fontWeight: '500',
                                                    width: 'fit-content',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    marginBottom: '4px',
                                                }}>
                                                    <time dateTime={cutoff ?? undefined} style={{
                                                        padding: '8px',
                                                        borderRadius: '2px',
                                                        background: 'hsl(var(--muted-foreground))',
                                                        color: 'hsl(var(--on-color))',
                                                        width: 'fit-content',
                                                    }}>
                                                        {dateStr}
                                                    </time>
                                                    {total !== null && <div style={{
                                                        padding: '8px',
                                                        borderRadius: '2px',
                                                        background: 'hsl(var(--muted))',
                                                        color: 'hsl(var(--foreground))',
                                                        width: 'fit-content',
                                                    }}>
                                                        {formatCurrencyCompact(total)}
                                                    </div>}
                                                </div>

                                                {/* Series breakdown */}
                                                <div style={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '6px',
                                                    padding: '8px',
                                                    borderRadius: '2px',
                                                    background: 'hsl(var(--card))',
                                                    border: '1px solid hsl(var(--border))',
                                                    boxShadow: '0px 3px 6px hsl(var(--overlay) / 0.1)',
                                                    color: 'hsl(var(--muted-foreground))',
                                                }}>
                                                    {seriesData.map((item) => (
                                                        <div key={item.label} style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'space-between',
                                                            gap: '12px',
                                                            fontSize: '12px',
                                                        }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                <span aria-hidden="true" style={{
                                                                    width: '8px',
                                                                    height: '8px',
                                                                    flexShrink: 0,
                                                                    borderRadius: '50%',
                                                                    backgroundColor: item.color,
                                                                }} />
                                                                <span>{item.label}</span>
                                                            </div>
                                                            <span style={{ fontWeight: '500' }}>
                                                                {item.value === null ? 'Sin datos' : formatCurrencyCompact(item.value)}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    }
                                },
                            }}
                        />
                    </div>
                </div>
            )}

            {/* Weekly Avance Modal */}
            {/* <WeeklyAvanceModal /> */}
        </div>
    );
}
