import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery } from "convex/react";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { useWorkspaceStorageKey } from "@/lib/workspace-context";
import {
  parseBooleanParam,
  parseEnumParam,
  parseIntParam,
} from "@/lib/deepLinks";
import { MoreHorizontal, ScrollText, Settings2, Upload } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { buildPnlSummary, buildProfitabilitySummary, type PnlProjectSummary, type ProfitabilityProjectSummary } from "../../../convex/domains/desarrollos/pnlSummary";
import { buildControlSummary, type ControlProjectSummary } from "../../../convex/domains/desarrollos/controlSummary";
import { isDispHonorarios } from "../../../convex/ogcClassificationRules";
import { OgcMovementsUploadModal } from "@/components/modals/ogc-movements-upload-modal";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBackgroundReady } from "@/hooks/use-background-ready";
import {
  ALL_PROJECT_LOCATIONS,
  DEFAULT_PROJECT_LOCATIONS,
  NO_PROJECT_LOCATION,
  NO_PROJECT_LOCATION_LABEL,
  matchesProjectLocation,
} from "@/lib/project-locations";
import { cn } from "@/lib/utils";
import { AnnualPnlSummaryTables } from "./AnnualPnlSummaryTables";
import { MonthlyPnlTable } from "./MonthlyPnlTable";
import { OgcLedgerDialog } from "./OgcLedgerDialog";
import {
  buildMonthlyDataNote,
  buildMonthlyRows,
  buildMonths,
  buildPeriodLabel,
  isValidTaxRate,
  readTaxSettings,
  safeDivide,
  safeNumber,
} from "./pnlCalculations";
import { formatMetricCurrency } from "./pnlFormatters";
import { PnlMetricCard, PnlMetricsGrid } from "./PnlMetrics";
import { PnlSettingsDialog } from "./PnlSettingsDialog";
import {
  DEFAULT_EUR_TO_MXN,
  DEFAULT_TAX_SETTINGS,
  DEFAULT_USD_TO_MXN,
  MONTH_LABELS,
  PNL_TABS,
  TAX_SETTINGS_STORAGE_KEY,
  type ControlQueryParams,
  type ControlSummary,
  type DesarrolloOption,
  type OgcLedgerMovement,
  type PnlQueryParams,
  type PnlSummary,
  type PnlTab,
  type ProfitabilitySummary,
  type TaxSettings,
} from "./pnlTypes";
import { ControlTabView } from "./ControlTabView";
import { ProjectProfitabilityView } from "./ProjectProfitabilityView";
import { WorkInProgressView } from "./WorkInProgressView";
import { toast } from "sonner";

const PNL_TAB_IDS = ["pnl", "wip", "profitability", "control"] as const;

export default function ProfitAndLossPage() {
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const defaultYear = useMemo(() => new Date().getFullYear(), []);
  const defaultMonth = useMemo(() => new Date().getMonth() + 1, []);
  const defaultLocation = DEFAULT_PROJECT_LOCATIONS[0].key;

  const activeTab: PnlTab = parseEnumParam(searchParams.get("tab"), PNL_TAB_IDS, "pnl");
  const periodYear = parseIntParam(searchParams.get("year"), 2000, 2100, defaultYear);
  const cutoffMonth = parseIntParam(searchParams.get("month"), 1, 12, defaultMonth);
  const ledgerOpen = parseBooleanParam(searchParams.get("ledger"));
  const urlLocation = searchParams.get("location");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const toolsTriggerRef = useRef<HTMLButtonElement>(null);
  const [isOgcUploadOpen, setIsOgcUploadOpen] = useState(false);
  const [ledgerPrefetchFailed, setLedgerPrefetchFailed] = useState(false);
  const [usdToMxn, setUsdToMxn] = useState(DEFAULT_USD_TO_MXN);
  const [eurToMxn, setEurToMxn] = useState(DEFAULT_EUR_TO_MXN);
  const taxSettingsKey = useWorkspaceStorageKey(TAX_SETTINGS_STORAGE_KEY);
  const [taxSettings, setTaxSettings] = useState(() => readTaxSettings(taxSettingsKey));

  const proyectos = useQuery(api.desarrollos.getAll) as DesarrolloOption[] | undefined;
  const projectLocations = useQuery(api.project_locations.list);

  const validLocations = useMemo(() => {
    const keys = new Set<string>([ALL_PROJECT_LOCATIONS, NO_PROJECT_LOCATION, defaultLocation]);
    for (const loc of projectLocations || []) {
      keys.add(loc.key);
    }
    return keys;
  }, [defaultLocation, projectLocations]);

  const locationFilter =
    urlLocation && (!projectLocations || validLocations.has(urlLocation))
      ? urlLocation
      : defaultLocation;

  useEffect(() => {
    if (!projectLocations || !urlLocation) return;
    if (!validLocations.has(urlLocation)) {
      updateParams({ location: null }, { replace: true });
    }
  }, [projectLocations, updateParams, urlLocation, validLocations]);

  const pnlQueryParams = useMemo<PnlQueryParams>(
    () => ({
      periodYear,
      cutoffMonth,
      usdToMxn,
      eurToMxn,
      ...(locationFilter === ALL_PROJECT_LOCATIONS
        ? {}
        : { locationKey: locationFilter }),
    }),
    [periodYear, cutoffMonth, usdToMxn, eurToMxn, locationFilter],
  );
  const controlQueryParams = useMemo<ControlQueryParams>(
    () => ({
      usdToMxn,
      eurToMxn,
      ...(locationFilter === ALL_PROJECT_LOCATIONS
        ? {}
        : { locationKey: locationFilter }),
    }),
    [usdToMxn, eurToMxn, locationFilter],
  );
  const ogcExchangeRates = useMemo(
    () => ({ USD: usdToMxn, EUR: eurToMxn }),
    [usdToMxn, eurToMxn],
  );

  const isProfitabilityTab = activeTab === "wip" || activeTab === "profitability";
  const pnlScope = useQuery(
    api.desarrollos.getPnlSummaryScope,
    activeTab === "pnl" ? pnlQueryParams : isProfitabilityTab ? { ...pnlQueryParams, accumulated: true } : "skip",
  );
  const pnlProjectRequests = useMemo(() => Object.fromEntries(
    (activeTab === "pnl" ? pnlScope?.projectIds ?? [] : []).map(projectId => [
      projectId,
      { query: api.desarrollos.getPnlProjectSummary, args: { ...pnlQueryParams, projectId } },
    ]),
  ), [activeTab, pnlScope, pnlQueryParams]);
  const pnlProjectResults = useQueries(pnlProjectRequests);
  const pnlSummary = useMemo<PnlSummary | undefined>(() => {
    if (!pnlScope || activeTab !== "pnl") return undefined;
    const projects: PnlProjectSummary[] = [];
    for (const projectId of pnlScope.projectIds) {
      const result = pnlProjectResults[projectId];
      if (result instanceof Error) throw result;
      if (!result) return undefined;
      projects.push(result);
    }
    return buildPnlSummary(pnlScope, projects);
  }, [activeTab, pnlScope, pnlProjectResults]);
  const profitabilityProjectRequests = useMemo(() => Object.fromEntries(
    (isProfitabilityTab ? pnlScope?.projectIds ?? [] : []).map(projectId => [
      projectId,
      { query: api.desarrollos.getProfitabilityProjectSummary, args: { ...pnlQueryParams, projectId } },
    ]),
  ), [isProfitabilityTab, pnlScope, pnlQueryParams]);
  const profitabilityProjectResults = useQueries(profitabilityProjectRequests);
  const profitabilitySummary = useMemo<ProfitabilitySummary | undefined>(() => {
    if (!pnlScope || !isProfitabilityTab) return undefined;
    const projects: ProfitabilityProjectSummary[] = [];
    for (const projectId of pnlScope.projectIds) {
      const result = profitabilityProjectResults[projectId];
      if (result instanceof Error) throw result;
      if (!result) return undefined;
      projects.push(result);
    }
    return buildProfitabilitySummary(pnlScope, projects);
  }, [isProfitabilityTab, pnlScope, profitabilityProjectResults]);
  const controlScope = useQuery(
    api.desarrollos.getControlSummaryScope,
    activeTab === "control" ? controlQueryParams : "skip",
  );
  const controlProjectRequests = useMemo(() => Object.fromEntries(
    (activeTab === "control" ? controlScope ?? [] : []).map(projectId => [
      projectId,
      { query: api.desarrollos.getControlProjectSummary, args: { ...controlQueryParams, projectId } },
    ]),
  ), [activeTab, controlScope, controlQueryParams]);
  const controlProjectResults = useQueries(controlProjectRequests);
  const controlSummary = useMemo<ControlSummary | undefined>(() => {
    if (!controlScope || activeTab !== "control") return undefined;
    const projects: ControlProjectSummary[] = [];
    for (const projectId of controlScope) {
      const result = controlProjectResults[projectId];
      if (result instanceof Error) throw result;
      if (!result) return undefined;
      projects.push(result);
    }
    return buildControlSummary(projects);
  }, [activeTab, controlScope, controlProjectResults]);
  const prepareLedger = useBackgroundReady(
    proyectos !== undefined &&
      projectLocations !== undefined &&
      (activeTab === "pnl"
        ? pnlSummary !== undefined
        : activeTab === "control"
          ? controlSummary !== undefined
          : profitabilitySummary !== undefined),
  );
  const shouldLoadLedger = ledgerOpen || (prepareLedger && !ledgerPrefetchFailed);
  const ledgerRequests = useMemo(
    (): Parameters<typeof useQueries>[0] =>
      shouldLoadLedger
        ? { ledger: { query: api.ogc_movimientos.getAll, args: { includeInactive: true } } }
        : {},
    [shouldLoadLedger],
  );
  const ledgerResult = useQueries(ledgerRequests).ledger as OgcLedgerMovement[] | Error | undefined;
  const ledgerFailed = ledgerResult instanceof Error;
  const ogcMovements = ledgerFailed ? undefined : ledgerResult;
  useEffect(() => {
    if (ledgerFailed) setLedgerPrefetchFailed(true);
    else if (ogcMovements) setLedgerPrefetchFailed(false);
  }, [ledgerFailed, ogcMovements]);

  const ledgerProjects = useMemo(
    () =>
      (proyectos || []).filter((project) =>
        matchesProjectLocation(project.ubicacion, locationFilter),
      ),
    [locationFilter, proyectos],
  );
  const ledgerMovements = useMemo(() => {
    if (!ogcMovements) return undefined;

    const projectIds = new Set(ledgerProjects.map((project) => String(project._id)));
    return ogcMovements.filter(
      (movement) =>
        !isDispHonorarios(movement) &&
        (locationFilter === ALL_PROJECT_LOCATIONS ||
          !movement.proyecto ||
          projectIds.has(String(movement.proyecto))),
    );
  }, [ledgerProjects, locationFilter, ogcMovements]);

  const months = useMemo(
    () => buildMonths(periodYear, cutoffMonth),
    [periodYear, cutoffMonth],
  );
  const periodLabel = buildPeriodLabel(periodYear, cutoffMonth);
  const currentMonthLabel = `${MONTH_LABELS[cutoffMonth - 1]} ${periodYear}`;
  const ingresosYtd = safeNumber(pnlSummary?.totals.ingresosOgc);
  const estructuraYtd = safeNumber(pnlSummary?.totals.costosEstructuraMasIndirectos);
  const ebitdaYtd = safeNumber(pnlSummary?.totals.ebitda);
  const rows = useMemo(
    () => buildMonthlyRows(months, pnlSummary, taxSettings),
    [months, pnlSummary, taxSettings],
  );
  const monthlyDataNote = useMemo(
    () => buildMonthlyDataNote(months, pnlSummary),
    [months, pnlSummary],
  );

  const applyTaxSettings = (nextSettings: TaxSettings) => {
    setTaxSettings(nextSettings);
    try {
      window.localStorage.setItem(
        taxSettingsKey,
        JSON.stringify(nextSettings),
      );
    } catch {
      toast.error("No se pudieron guardar los impuestos en este navegador.");
    }
  };

  const updateTaxSetting = (key: keyof TaxSettings, value: number) => {
    if (!isValidTaxRate(value)) return;
    applyTaxSettings({ ...taxSettings, [key]: value });
  };

  const handleTabChange = (nextTab: PnlTab) => {
    updateParams({ tab: nextTab === "pnl" ? null : nextTab }, { replace: true });
  };

  const handlePeriodYearChange = (nextYear: number) => {
    updateParams(
      { year: nextYear === defaultYear ? null : String(nextYear) },
      { replace: true },
    );
  };

  const handleCutoffMonthChange = (nextMonth: number) => {
    updateParams(
      { month: nextMonth === defaultMonth ? null : String(nextMonth) },
      { replace: true },
    );
  };

  const handleLocationChange = (nextLocation: string) => {
    updateParams(
      { location: nextLocation === defaultLocation ? null : nextLocation },
      { replace: true },
    );
  };

  const handleLedgerOpenChange = (open: boolean) => {
    updateParams({ ledger: open ? "1" : null }, { replace: !open });
  };

  const resetSettings = () => {
    setUsdToMxn(DEFAULT_USD_TO_MXN);
    setEurToMxn(DEFAULT_EUR_TO_MXN);
    applyTaxSettings(DEFAULT_TAX_SETTINGS);
    updateParams(
      { year: null, month: null, location: null },
      { replace: true },
    );
  };

  const focusToolsTrigger = (event: Event) => {
    event.preventDefault();
    toolsTriggerRef.current?.focus();
  };

  if (proyectos === undefined || projectLocations === undefined) {
    return (
      <div className="bg-card px-4 sm:px-6 xl:px-12 py-6 min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Cargando datos...</p>
      </div>
    );
  }

  return (
    <div className="bg-card px-4 sm:px-6 xl:px-12 py-6">
      <OgcMovementsUploadModal
        open={isOgcUploadOpen}
        onOpenChange={setIsOgcUploadOpen}
        exchangeRates={ogcExchangeRates}
        periodYear={periodYear}
        cutoffMonth={cutoffMonth}
      />
      <PnlSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onCloseAutoFocus={focusToolsTrigger}
        periodLabel={periodLabel}
        periodYear={periodYear}
        cutoffMonth={cutoffMonth}
        usdToMxn={usdToMxn}
        eurToMxn={eurToMxn}
        taxSettings={taxSettings}
        onPeriodYearChange={handlePeriodYearChange}
        onCutoffMonthChange={handleCutoffMonthChange}
        onUsdToMxnChange={setUsdToMxn}
        onEurToMxnChange={setEurToMxn}
        onTaxSettingChange={updateTaxSetting}
        onReset={resetSettings}
      />
      <OgcLedgerDialog
        movements={ledgerMovements}
        loadFailed={ledgerFailed}
        proyectos={ledgerProjects}
        open={ledgerOpen}
        onOpenChange={handleLedgerOpenChange}
        onCloseAutoFocus={focusToolsTrigger}
      />
      <div className="max-w-full mx-auto space-y-6">
        <div className="border-b border-border-strong">
          <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end md:justify-between">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2 md:gap-x-8">
              {PNL_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-viewer-readonly-allow="true"
                  onClick={() => handleTabChange(tab.id)}
                  className={cn(
                    "pb-4 text-base text-muted-foreground border-b-2 transition-colors",
                    activeTab === tab.id
                      ? "border-foreground text-foreground"
                      : "border-transparent hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 pb-3 md:w-auto">
              <Select value={locationFilter} onValueChange={handleLocationChange}>
                <SelectTrigger
                  aria-label="Filtrar Profit & Loss por ubicación"
                  size="action"
                  className="w-full min-w-52 rounded-none bg-card text-foreground md:w-60"
                >
                  <SelectValue placeholder="Todas las ubicaciones" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PROJECT_LOCATIONS}>
                    Todas las ubicaciones
                  </SelectItem>
                  {projectLocations.map((location) => (
                    <SelectItem key={location.key} value={location.key}>
                      {location.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NO_PROJECT_LOCATION}>
                    {NO_PROJECT_LOCATION_LABEL}
                  </SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                onClick={() => setIsOgcUploadOpen(true)}
                size="action"
              >
                <Upload className="h-4 w-4" />
                Cargar movimientos
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={toolsTriggerRef}
                    type="button"
                    variant="outline"
                    size="actionIcon"
                    aria-label="Herramientas de P&L"
                    title="Herramientas de P&L"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-60"
                  onCloseAutoFocus={(event) => {
                    if (settingsOpen || ledgerOpen) event.preventDefault();
                  }}
                >
                  <DropdownMenuLabel>Consultar</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => handleLedgerOpenChange(true)}>
                    <ScrollText aria-hidden="true" />
                    Movimientos OGC
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Configuración</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                    <Settings2 aria-hidden="true" />
                    Configurar P&L
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {activeTab === "pnl" ? (
          pnlSummary === undefined ? (
            <p className="py-12 text-muted-foreground">Cargando datos...</p>
          ) : (
            <>
              <PnlMetricsGrid columns={3}>
                <PnlMetricCard
                  label="Ingresos OGC YTD"
                  value={formatMetricCurrency(ingresosYtd)}
                  badge={periodLabel}
                />
                <PnlMetricCard
                  label="Estructura YTD"
                  value={formatMetricCurrency(estructuraYtd)}
                  badge={`${(safeDivide(estructuraYtd, ingresosYtd) * 100).toFixed(1)}% de ingresos`}
                />
                <PnlMetricCard
                  label="EBITDA YTD"
                  value={formatMetricCurrency(ebitdaYtd)}
                  badge={`${(pnlSummary.totals.ebitdaMargin * 100).toFixed(1)}% de margen`}
                  valueClassName={ebitdaYtd >= 0 ? "text-success" : "text-danger"}
                />
              </PnlMetricsGrid>

              <div className="space-y-8 border-t border-border-strong pt-6 sm:pt-8">
                <MonthlyPnlTable
                  months={months}
                  rows={rows}
                  highlightedMonthIndex={months.length - 1}
                  periodLabel={periodLabel}
                  dataQualityNote={monthlyDataNote}
                />
                <AnnualPnlSummaryTables
                  totals={pnlSummary.totals}
                  periodSubtitle={`Acumulado ${periodLabel}`}
                />
              </div>
            </>
          )
        ) : activeTab === "control" ? (
          controlSummary === undefined ? (
            <p className="py-12 text-muted-foreground">Cargando datos...</p>
          ) : (
            <ControlTabView summary={controlSummary} />
          )
        ) : profitabilitySummary === undefined ? (
          <p className="py-12 text-muted-foreground">Cargando datos...</p>
        ) : activeTab === "wip" ? (
          <WorkInProgressView
            summary={profitabilitySummary}
            periodLabel={periodLabel}
            periodYear={periodYear}
            cutoffMonth={cutoffMonth}
            exchangeRates={ogcExchangeRates}
          />
        ) : (
          <ProjectProfitabilityView
            summary={profitabilitySummary}
            currentMonthLabel={currentMonthLabel}
          />
        )}
      </div>
    </div>
  );
}
