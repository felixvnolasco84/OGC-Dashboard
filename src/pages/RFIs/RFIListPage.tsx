import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { parseEnumParam } from "@/lib/deepLinks";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calendar as CalendarIcon,
  CheckCircle2,
  CircleAlert,
  CircleMinus,
  FileText,
  Filter,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Table2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { TableColumnPicker } from "@/components/Tables/TableColumnPicker";
import { ActiveFilterChips, type ActiveFilterChip } from "@/components/Tables/ActiveFilterChips";
import { ViewModeToggle } from "@/components/Tables/ViewModeToggle";
import { useOptionalTableColumns } from "@/hooks/use-optional-table-columns";
import {
  formatRfiCompactDate,
  formatRfiDueDistance,
  formatRfiRequestedDate,
  RFI_STATUS,
  type RfiDisplayStatus,
} from "./rfiUi";
import { useRfiUserDirectory } from "./useRfiUserDirectory";
import { RfiAssigneePicker } from "./RfiAssigneePicker";
import { RfiDatePicker } from "./RfiDatePicker";
import { RFI_EXTRA_COLUMNS, RfiCompactTableView } from "./RfiCompactTableView";
import { RfiCalendarView } from "./RfiCalendarView";
import RFIDetailPage from "./RFIDetailPage";
import RFINewPage from "./RFINewPage";
import styles from "./rfi-list.module.css";

type RfiTab = "all" | "unread" | "open" | "mine" | "overdue" | "drafts" | "closed";
type RfiSortField = "code" | "due_date" | "created_at";
type RfiSortDirection = "asc" | "desc";
type RfiViewMode = "cards" | "table" | "calendar";
type RfiImpactFilter = "all" | "cost" | "schedule" | "any";

const RFI_TABS: readonly RfiTab[] = ["all", "unread", "open", "mine", "overdue", "drafts", "closed"];
const SORT_VALUES: readonly RfiSortField[] = ["code", "due_date", "created_at"];
const DIR_VALUES: readonly RfiSortDirection[] = ["asc", "desc"];
const VIEW_VALUES: readonly RfiViewMode[] = ["cards", "table", "calendar"];
const IMPACT_VALUES: readonly RfiImpactFilter[] = ["all", "cost", "schedule", "any"];

const VIEW_OPTIONS = [
  { id: "cards" as const, label: "Tarjetas", icon: LayoutGrid },
  { id: "table" as const, label: "Tabla", icon: Table2 },
  { id: "calendar" as const, label: "Calendario", icon: CalendarIcon },
];

const IMPACT_LABELS: Record<RfiImpactFilter, string> = {
  all: "Cualquier impacto",
  any: "Con impacto (costo o programa)",
  cost: "Impacto en costo",
  schedule: "Impacto en programa",
};

const TAB_LABELS: Array<{ id: RfiTab; label: string }> = [
  { id: "all", label: "Total" },
  { id: "unread", label: "Sin leer" },
  { id: "open", label: "Abiertas" },
  { id: "mine", label: "Mi responsabilidad" },
  { id: "overdue", label: "Vencidas" },
  { id: "drafts", label: "Borradores" },
  { id: "closed", label: "Cerradas" },
];

const RFI_MAIN_CELL = cn("min-w-0", styles.mainCell);
const RFI_FIELD_CELL = "min-w-0";
const RFI_ACTION_CELL = cn("flex min-w-0 justify-end", styles.actions);
const RFI_MOBILE_LABEL = cn("mb-1 block text-xs font-medium text-subtle-foreground", styles.fieldLabel);

export default function RFIListPage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const activeTab = parseEnumParam(searchParams.get("tab"), RFI_TABS, "all");
  const urlSearchQuery = searchParams.get("q") || "";
  const responsableFilter = searchParams.get("responsable") || "all";
  const partidaFilter = searchParams.get("partida") || "all";
  const impactoFilter = parseEnumParam(searchParams.get("impacto"), IMPACT_VALUES, "all");
  const sortField = parseEnumParam(searchParams.get("sort"), SORT_VALUES, "code");
  const sortDirection = parseEnumParam(searchParams.get("dir"), DIR_VALUES, "desc");
  const viewMode = parseEnumParam(searchParams.get("view"), VIEW_VALUES, "cards");
  const [search, setSearch] = useState(urlSearchQuery);
  const [showFilters, setShowFilters] = useState(
    () =>
      Boolean(
        responsableFilter !== "all" ||
          partidaFilter !== "all" ||
          impactoFilter !== "all",
      ),
  );
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
  const [quickSubject, setQuickSubject] = useState("");
  const [quickQuestion, setQuickQuestion] = useState("");
  const [quickAssigneeIds, setQuickAssigneeIds] = useState<Id<"users">[]>([]);
  const [quickDueDate, setQuickDueDate] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [selectedRfiId, setSelectedRfiId] = useState<Id<"rfis"> | null>(
    null,
  );
  const [sheetMode, setSheetMode] = useState<"detail" | "edit">("detail");
  const [sheetBusy, setSheetBusy] = useState(false);
  const questionInputRef = useRef<HTMLInputElement>(null);
  const invalidRfiToastRef = useRef<string | null>(null);
  const extraColumns = useOptionalTableColumns(RFI_EXTRA_COLUMNS, {
    storageKey: "rfi-compact-table",
  });

  useEffect(() => {
    setSearch((current) => (current === urlSearchQuery ? current : urlSearchQuery));
  }, [urlSearchQuery]);

  const handleTabChange = (nextTab: RfiTab) => {
    updateParams({ tab: nextTab === "all" ? null : nextTab }, { replace: true });
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    updateParams({ q: value.trim() ? value : null }, { replace: true });
  };

  const projectId = proyectoId as Id<"desarrollos"> | undefined;
  const project = useQuery(
    api.desarrollos.getById,
    projectId ? { id: projectId } : "skip",
  );
  const rfis = useQuery(
    api.rfis.listByProject,
    projectId ? { proyecto: projectId } : "skip",
  );
  const formOptions = useQuery(
    api.rfis.getFormOptions,
    projectId ? { proyecto: projectId } : "skip",
  );
  const createRfi = useMutation(api.rfis.create);
  const requestedRfiId = searchParams.get("rfi");

  useEffect(() => {
    if (!requestedRfiId) {
      invalidRfiToastRef.current = null;
      setSelectedRfiId(null);
      return;
    }
    if (!rfis) return;
    const match = rfis.find((item) => item._id === requestedRfiId);
    if (match) {
      invalidRfiToastRef.current = null;
      setSelectedRfiId(match._id);
      return;
    }
    setSelectedRfiId(null);
    if (invalidRfiToastRef.current !== requestedRfiId) {
      invalidRfiToastRef.current = requestedRfiId;
      toast.error("No se encontró la RFI o no tienes permiso para verla.");
    }
    updateParams({ rfi: null }, { replace: true });
  }, [requestedRfiId, rfis, updateParams]);
  const { users: projectUsers, usersById } = useRfiUserDirectory(
    formOptions?.users,
  );
  const partidasById = useMemo(
    () =>
      new Map(
        (formOptions?.partidas || []).map((partida) => [
          String(partida._id),
          partida,
        ]),
      ),
    [formOptions?.partidas],
  );

  const openRfiDetail = (
    rfiId: Id<"rfis">,
    mode: "detail" | "edit" = "detail",
    options?: { replace?: boolean },
  ) => {
    setSelectedRfiId(rfiId);
    setSheetMode(mode);
    updateParams({ rfi: rfiId }, { replace: options?.replace ?? false });
  };

  const closeRfiSheet = () => {
    setSelectedRfiId(null);
    setSheetMode("detail");
    updateParams({ rfi: null }, { replace: true });
  };

  const counts = useMemo(() => {
    const items = rfis || [];
    return {
      all: items.length,
      unread: items.filter((rfi) => rfi.is_unread).length,
      open: items.filter(
        (rfi) =>
          rfi.status === "open" ||
          rfi.status === "pending_manager_review",
      ).length,
      mine: items.filter((rfi) => rfi.is_my_responsibility).length,
      overdue: items.filter((rfi) => rfi.derived_status === "overdue").length,
      drafts: items.filter((rfi) => rfi.status === "draft").length,
      closed: items.filter((rfi) => rfi.status === "closed").length,
    };
  }, [rfis]);

  const filteredRfis = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const filtered = (rfis || []).filter((rfi) => {
      const matchesTab =
        activeTab === "all"
          ? true
          : activeTab === "unread"
            ? rfi.is_unread
          : activeTab === "open"
            ? rfi.status === "open" ||
              rfi.status === "pending_manager_review"
            : activeTab === "mine"
              ? rfi.is_my_responsibility
              : activeTab === "overdue"
                ? rfi.derived_status === "overdue"
                : activeTab === "drafts"
                  ? rfi.status === "draft"
                  : rfi.status === "closed";

      const managerName = rfi.manager
        ? usersById.get(rfi.manager._id)?.name ?? rfi.manager.name
        : "";
      const assigneeNames = rfi.assignees
        .map((person) => usersById.get(person._id)?.name ?? person.name)
        .join(" ");
      const partidaName = rfi.partida_id
        ? partidasById.get(String(rfi.partida_id))?.nombre || ""
        : "";
      const matchesSearch =
        !normalizedSearch ||
        rfi.code.toLowerCase().includes(normalizedSearch) ||
        rfi.subject.toLowerCase().includes(normalizedSearch) ||
        rfi.question.toLowerCase().includes(normalizedSearch) ||
        rfi.location?.toLowerCase().includes(normalizedSearch) ||
        partidaName.toLowerCase().includes(normalizedSearch) ||
        rfi.familia?.toLowerCase().includes(normalizedSearch) ||
        rfi.sub_partida?.toLowerCase().includes(normalizedSearch) ||
        managerName.toLowerCase().includes(normalizedSearch) ||
        assigneeNames.toLowerCase().includes(normalizedSearch);

      const matchesResponsable =
        responsableFilter === "all" ||
        rfi.manager?._id === responsableFilter ||
        rfi.assignees.some((person) => person._id === responsableFilter);

      const matchesPartida =
        partidaFilter === "all" || String(rfi.partida_id ?? "") === partidaFilter;

      const matchesImpacto =
        impactoFilter === "all" ||
        (impactoFilter === "cost" && rfi.cost_impact === "yes") ||
        (impactoFilter === "schedule" && rfi.schedule_impact === "yes") ||
        (impactoFilter === "any" && (rfi.cost_impact === "yes" || rfi.schedule_impact === "yes"));

      return matchesTab && matchesSearch && matchesResponsable && matchesPartida && matchesImpacto;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      let comparison = 0;
      if (sortField === "code") {
        comparison = a.number - b.number || a.revision_number - b.revision_number;
      } else if (sortField === "created_at") {
        comparison = (a.created_at || 0) - (b.created_at || 0);
      } else {
        const aDue = a.due_date ? Date.parse(`${a.due_date}T00:00:00`) : Number.POSITIVE_INFINITY;
        const bDue = b.due_date ? Date.parse(`${b.due_date}T00:00:00`) : Number.POSITIVE_INFINITY;
        if (aDue === bDue) {
          comparison = a.number - b.number || a.revision_number - b.revision_number;
        } else if (!Number.isFinite(aDue)) {
          return 1;
        } else if (!Number.isFinite(bDue)) {
          return -1;
        } else {
          comparison = aDue - bDue;
        }
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });

    return sorted;
  }, [
    activeTab,
    impactoFilter,
    partidaFilter,
    partidasById,
    responsableFilter,
    rfis,
    search,
    sortDirection,
    sortField,
    usersById,
  ]);

  const clearAllFilters = () => {
    setSearch("");
    updateParams(
      {
        tab: null,
        q: null,
        responsable: null,
        partida: null,
        impacto: null,
        sort: null,
        dir: null,
      },
      { replace: true },
    );
  };

  const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];
    if (activeTab !== "all") {
      const label = TAB_LABELS.find((t) => t.id === activeTab)?.label || activeTab;
      chips.push({
        id: "tab",
        label: `Vista: ${label}`,
        onRemove: () => updateParams({ tab: null }, { replace: true }),
      });
    }
    if (search.trim()) {
      chips.push({
        id: "search",
        label: `Búsqueda: ${search.trim()}`,
        onRemove: () => handleSearchChange(""),
      });
    }
    if (responsableFilter !== "all") {
      const userLabel = usersById.get(responsableFilter)?.name || "Responsable";
      chips.push({
        id: "responsable",
        label: `Responsable: ${userLabel}`,
        onRemove: () => updateParams({ responsable: null }, { replace: true }),
      });
    }
    if (partidaFilter !== "all") {
      const partidaLabel = partidasById.get(partidaFilter)?.nombre || "Partida";
      chips.push({
        id: "partida",
        label: `Partida: ${partidaLabel}`,
        onRemove: () => updateParams({ partida: null }, { replace: true }),
      });
    }
    if (impactoFilter !== "all") {
      chips.push({
        id: "impacto",
        label: IMPACT_LABELS[impactoFilter],
        onRemove: () => updateParams({ impacto: null }, { replace: true }),
      });
    }
    return chips;
  }, [activeTab, search, responsableFilter, usersById, partidaFilter, partidasById, impactoFilter, updateParams]);

  const resetQuickCreate = () => {
    setQuickSubject("");
    setQuickQuestion("");
    setQuickAssigneeIds([]);
    setQuickDueDate("");
    setIsQuickCreateOpen(false);
  };

  const startQuickCreate = () => {
    setQuickSubject("");
    setQuickQuestion("");
    setQuickAssigneeIds([]);
    setQuickDueDate("");
    setIsQuickCreateOpen(true);
  };

  const handleQuickCreate = async () => {
    if (!projectId || isCreating) return;
    const subject = quickSubject.trim();
    const question = quickQuestion.trim();
    if (!subject) {
      toast.error("Agrega el asunto de la RFI");
      return;
    }
    if (!question) {
      toast.error("Agrega la pregunta de la RFI");
      questionInputRef.current?.focus();
      return;
    }

    setIsCreating(true);
    try {
      const rfiId = await createRfi({
        proyecto: projectId,
        subject,
        question,
        assignee_ids: quickAssigneeIds,
        required_assignee_ids: [],
        distribution_user_ids: [],
        due_date: quickDueDate || undefined,
        cost_impact: "unknown",
        schedule_impact: "unknown",
        is_private: false,
        submit_for_review: false,
      });
      toast.success("Borrador creado. Completa los detalles de la RFI.");
      resetQuickCreate();
      openRfiDetail(rfiId, "edit");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo crear el borrador de la RFI",
      );
    } finally {
      setIsCreating(false);
    }
  };

  if (!projectId) {
    return <RfiError message="No se identificó el proyecto." />;
  }

  if (project === undefined || rfis === undefined || formOptions === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-card">
        <Loader2
          className="h-8 w-8 animate-spin text-subtle-foreground"
          aria-label="Cargando RFIs"
        />
      </div>
    );
  }

  if (!project) {
    return <RfiError message="El proyecto no existe o no tienes acceso." />;
  }

  return (
    <main className="min-h-screen bg-card text-left">
      <header className="border-b border-border px-4 py-8 sm:px-6 lg:px-16">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm text-muted-foreground">Proyecto</p>
            <h1 className="mt-1 text-3xl font-normal text-foreground">
              RFIs {project.nombre}
            </h1>
          </div>
          {formOptions.can_create && (
            <Button
              type="button"
              variant="outline"
              onClick={startQuickCreate}
              size="action"
              disabled={isQuickCreateOpen}
              className="rounded-sm border-border bg-card font-normal text-muted-foreground shadow-none hover:bg-card hover:text-muted-foreground"
            >
              <Plus className="h-5 w-5 text-muted-foreground" />
              Nueva RFI
            </Button>
          )}
        </div>
      </header>

      <div className={cn("space-y-8 px-4 py-8 sm:px-6 lg:px-16", styles.surface)}>
        <nav
          className={cn("grid gap-x-2 border-b border-border", styles.filters)}
          aria-label="Vistas del registro RFI"
        >
          {TAB_LABELS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-viewer-readonly-allow="true"
              onClick={() => handleTabChange(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={cn(
                "flex min-h-11 min-w-0 items-center justify-between gap-1 border-b-2 border-transparent px-1 py-2 text-left text-sm text-muted-foreground",
                activeTab === tab.id &&
                  "border-foreground text-foreground",
              )}
            >
              <span>{tab.label}</span>
              <span className="shrink-0 px-1 text-xs text-muted-foreground">
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </nav>

        <div data-viewer-readonly-allow="true" className="space-y-3 rounded-sm border border-border bg-card p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <label htmlFor="rfi-list-search" className="relative block min-w-0 flex-1">
              <span className="sr-only">Buscar RFI</span>
              <Search
                className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
                aria-hidden="true"
              />
              <Input
                id="rfi-list-search"
                value={search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Buscar RFI por código, asunto, pregunta o responsable"
                className="h-11 rounded-none border-border bg-card pl-10 text-sm font-normal text-foreground shadow-none placeholder:text-muted-foreground focus-visible:ring-ring"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={showFilters ? "default" : "outline"}
                size="sm"
                aria-expanded={showFilters}
                onClick={() => setShowFilters((prev) => !prev)}
                className="h-11 rounded-none px-3 text-sm"
              >
                <Filter className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Filtros
              </Button>
              <Select
                value={sortField}
                onValueChange={(value) =>
                  updateParams({ sort: value === "code" ? null : value }, { replace: true })
                }
              >
                <SelectTrigger aria-label="Ordenar RFIs" className="h-11 w-44 rounded-none">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="code">Orden: Código</SelectItem>
                  <SelectItem value="due_date">Orden: Vencimiento</SelectItem>
                  <SelectItem value="created_at">Orden: Fecha solicitud</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={sortDirection === "asc" ? "Orden ascendente" : "Orden descendente"}
                onClick={() =>
                  updateParams(
                    { dir: sortDirection === "asc" ? null : "asc" },
                    { replace: true },
                  )
                }
                className="h-11 w-11 rounded-none"
              >
                {sortDirection === "asc" ? (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
              {viewMode === "table" && (
                <TableColumnPicker
                  columns={RFI_EXTRA_COLUMNS}
                  isVisible={extraColumns.isVisible}
                  onToggle={extraColumns.toggle}
                  onReset={extraColumns.reset}
                  hasOverrides={extraColumns.hasOverrides}
                  className="h-11 text-sm"
                />
              )}
              <ViewModeToggle
                value={viewMode}
                onChange={(nextView) =>
                  updateParams({ view: nextView === "cards" ? null : nextView }, { replace: true })
                }
                options={VIEW_OPTIONS}
                ariaLabel="Vista de RFIs"
                className="h-11"
              />
            </div>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-3">
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="rfi-filter-responsable" className="text-xs font-medium text-muted-foreground">
                  Responsable
                </label>
                <Select
                  value={responsableFilter}
                  onValueChange={(value) =>
                    updateParams({ responsable: value === "all" ? null : value }, { replace: true })
                  }
                >
                  <SelectTrigger id="rfi-filter-responsable" className="h-10 rounded-none">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los responsables</SelectItem>
                    {projectUsers.map((person) => (
                      <SelectItem key={person._id} value={person._id}>
                        {person.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="rfi-filter-partida" className="text-xs font-medium text-muted-foreground">
                  Partida
                </label>
                <Select
                  value={partidaFilter}
                  onValueChange={(value) =>
                    updateParams({ partida: value === "all" ? null : value }, { replace: true })
                  }
                >
                  <SelectTrigger id="rfi-filter-partida" className="h-10 rounded-none">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas las partidas</SelectItem>
                    {(formOptions.partidas || []).map((partida) => (
                      <SelectItem key={partida._id} value={partida._id}>
                        {partida.nombre}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="rfi-filter-impacto" className="text-xs font-medium text-muted-foreground">
                  Impacto
                </label>
                <Select
                  value={impactoFilter}
                  onValueChange={(value) =>
                    updateParams({ impacto: value === "all" ? null : value }, { replace: true })
                  }
                >
                  <SelectTrigger id="rfi-filter-impacto" className="h-10 rounded-none">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="any">Con impacto (costo o programa)</SelectItem>
                    <SelectItem value="cost">Impacto en costo</SelectItem>
                    <SelectItem value="schedule">Impacto en programa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <ActiveFilterChips chips={activeFilterChips} onClearAll={clearAllFilters} />
        </div>

        <section aria-label="Tabla de RFIs" className="bg-card">
          {viewMode === "cards" && (
            <>
              <div className={cn("items-center gap-5 px-8 pb-2 text-base text-muted-foreground", styles.grid, styles.columnHeaders)}>
                <span>RFI</span>
                <span>Solicita</span>
                <span>Responsable</span>
                <span>Adjunto</span>
                <span>Vencimiento</span>
                <span>Status</span>
                <span />
              </div>

          {isQuickCreateOpen && (
            <div className="py-1">
              <div
                className={cn(
                  "grid min-h-[112px] items-center gap-5 rounded-[4px] border border-ring bg-card px-4 py-4",
                  styles.grid, styles.row,
                )}
              >
                <div className={RFI_MAIN_CELL}>
                  <span className={RFI_MOBILE_LABEL}>RFI</span>
                  <Input
                    autoFocus
                    value={quickSubject}
                    disabled={isCreating}
                    onChange={(event) => setQuickSubject(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        questionInputRef.current?.focus();
                      }
                      if (event.key === "Escape") resetQuickCreate();
                    }}
                    placeholder="Asunto de la RFI"
                    className="h-7 border-transparent bg-transparent px-1 text-sm font-medium text-foreground shadow-none hover:border-border focus-visible:border-border focus-visible:ring-0"
                  />
                  <Input
                    ref={questionInputRef}
                    value={quickQuestion}
                    disabled={isCreating}
                    onChange={(event) => setQuickQuestion(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleQuickCreate();
                      }
                      if (event.key === "Escape") resetQuickCreate();
                    }}
                    placeholder="¿Qué información necesitas?"
                    className="mt-1 h-7 border-transparent bg-transparent px-1 text-xs text-muted-foreground shadow-none hover:border-border focus-visible:border-border focus-visible:ring-0"
                  />
                </div>
                <div className={RFI_FIELD_CELL}>
                  <span className={RFI_MOBILE_LABEL}>Solicita</span>
                  <p className="text-sm text-foreground">
                    {formOptions.current_user.name}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Nueva solicitud</p>
                </div>
                <div className={RFI_FIELD_CELL}>
                  <span className={RFI_MOBILE_LABEL}>Responsable</span>
                  <RfiAssigneePicker
                    users={projectUsers}
                    value={quickAssigneeIds}
                    disabled={isCreating}
                    onChange={setQuickAssigneeIds}
                    className="h-8 border-transparent bg-transparent px-0 hover:bg-transparent"
                  />
                </div>
                <div className={RFI_FIELD_CELL}>
                  <span className={RFI_MOBILE_LABEL}>Adjunto</span>
                  <span className="text-sm text-muted-foreground">Sin adjunto</span>
                </div>
                <div className={RFI_FIELD_CELL}>
                  <span className={RFI_MOBILE_LABEL}>Vencimiento</span>
                  <RfiDatePicker
                    value={quickDueDate}
                    disabled={isCreating}
                    onChange={setQuickDueDate}
                    className="h-8 border-transparent bg-transparent px-0 hover:bg-transparent"
                  />
                </div>
                <div className={RFI_FIELD_CELL}>
                  <span className={RFI_MOBILE_LABEL}>Status</span>
                  <RfiStatusBadge label="Borrador" color="hsl(var(--subtle-foreground))" muted />
                </div>
                <div className={cn(RFI_ACTION_CELL, "items-center gap-1")}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={resetQuickCreate}
                    disabled={isCreating}
                    className="h-11 w-11 text-subtle-foreground hover:bg-muted hover:text-muted-foreground"
                    aria-label="Cancelar nueva RFI"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => void handleQuickCreate()}
                    disabled={isCreating}
                    className="h-11 w-11 text-subtle-foreground hover:bg-muted hover:text-muted-foreground"
                    aria-label="Crear borrador y continuar"
                  >
                    {isCreating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-0">
            {filteredRfis.map((rfi) => {
              const displayStatus = rfi.derived_status as RfiDisplayStatus;
              const status = RFI_STATUS[displayStatus] || RFI_STATUS.open;
              const managerName = rfi.manager
                ? usersById.get(rfi.manager._id)?.name ?? rfi.manager.name
                : "Sin responsable";
              const assignedNames = rfi.assignees.map(
                (person) => usersById.get(person._id)?.name ?? person.name,
              );
              const creatorName = rfi.creator
                ? usersById.get(rfi.creator._id)?.name ?? rfi.creator.name
                : "Usuario sin nombre";
              const responsibleNames = Array.from(
                new Set(
                  [managerName, ...assignedNames].filter(
                    (name) => name && name !== "Sin responsable",
                  ),
                ),
              ).slice(0, 3);
              const referencedPartida = rfi.partida_id
                ? partidasById.get(String(rfi.partida_id))
                : undefined;
              const reference = [
                referencedPartida?.nombre,
                rfi.familia,
                rfi.sub_partida,
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <div key={rfi._id} className="group py-1">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    onClick={() => openRfiDetail(rfi._id, "detail")}
                    data-unread={rfi.is_unread ? "true" : undefined}
                    className={cn(
                      "grid min-h-[112px] w-full items-center gap-5 rounded-[4px] border border-border bg-card px-4 py-4 text-left transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20",
                      rfi.is_unread && "border-info-border bg-info-muted/30",
                      styles.grid, styles.row,
                    )}
                  >
                    <div className={RFI_MAIN_CELL}>
                      <span className={RFI_MOBILE_LABEL}>RFI</span>
                      <p className="flex items-center gap-2 truncate text-sm text-muted-foreground">
                        {rfi.is_unread && (
                          <span className="flex shrink-0 items-center gap-1.5 text-xs text-info">
                            <span className="h-2 w-2 rounded-full bg-info" aria-hidden="true" />
                            Sin leer
                          </span>
                        )}
                        {rfi.code}
                      </p>
                      <p className={cn("mt-1 text-base font-medium text-foreground", styles.subject)}>
                        {rfi.subject}
                      </p>
                      <p className="mt-1 truncate text-xs uppercase text-muted-foreground">
                        {reference || project.nombre}
                      </p>
                    </div>
                    <div className={RFI_FIELD_CELL}>
                      <span className={RFI_MOBILE_LABEL}>Solicita</span>
                      <p className="truncate text-base text-muted-foreground">
                        {creatorName}
                      </p>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        Solicitado el {formatRfiRequestedDate(rfi.created_at)}
                      </p>
                    </div>
                    <div className={RFI_FIELD_CELL}>
                      <span className={RFI_MOBILE_LABEL}>Responsable</span>
                      <AvatarStack names={responsibleNames} />
                    </div>
                    <div className={RFI_FIELD_CELL}>
                      <span className={RFI_MOBILE_LABEL}>Adjunto</span>
                      {rfi.first_attachment ? (
                        <div className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                          <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{rfi.first_attachment.nombre}</span>
                          {rfi.attachment_count > 1 && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              +{rfi.attachment_count - 1}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">Sin adjunto</span>
                      )}
                    </div>
                    <div className={RFI_FIELD_CELL}>
                      <span className={RFI_MOBILE_LABEL}>Vencimiento</span>
                      <p
                        className={cn(
                          "text-base text-muted-foreground",
                          displayStatus === "overdue" && "text-danger",
                        )}
                      >
                        {formatRfiCompactDate(rfi.due_date)}
                      </p>
                      <p className="mt-1 text-xs text-foreground">
                        {formatRfiDueDistance(rfi.due_date)}
                      </p>
                    </div>
                    <div className={RFI_FIELD_CELL}>
                      <span className={RFI_MOBILE_LABEL}>Status</span>
                      <RfiStatusBadge
                        label={status.label}
                        color={status.color}
                        muted={status.color === "hsl(var(--subtle-foreground))"}
                      />
                    </div>
                    <div className={cn(RFI_ACTION_CELL, "items-center")}>
                      <ArrowRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
            </>
          )}

          {viewMode === "table" && filteredRfis.length > 0 && (
            <RfiCompactTableView
              rfis={filteredRfis}
              projectName={project.nombre}
              usersById={usersById}
              partidasById={partidasById}
              isColumnVisible={extraColumns.isVisible}
              onOpenRfi={(rfiId) => openRfiDetail(rfiId, "detail")}
            />
          )}

          {viewMode === "calendar" && (
            <RfiCalendarView
              rfis={filteredRfis}
              onOpenRfi={(rfiId) => openRfiDetail(rfiId, "detail")}
            />
          )}

          {filteredRfis.length === 0 && !isQuickCreateOpen && viewMode !== "calendar" && (
            <div className="flex min-h-32 items-center justify-center px-6 text-sm text-muted-foreground">
              No hay RFIs con los filtros actuales.
            </div>
          )}

          {formOptions.can_create && !isQuickCreateOpen && (
            <div className="px-4 py-2 sm:px-8">
              <button
                type="button"
                onClick={startQuickCreate}
                className="flex h-6 items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar RFI
              </button>
            </div>
          )}
        </section>
      </div>

      <Sheet
        open={Boolean(selectedRfiId)}
        onOpenChange={(open) => {
          if (!open && !sheetBusy) {
            closeRfiSheet();
          }
        }}
      >
        <SheetContent
          side="right"
          onEscapeKeyDown={(event) => { if (sheetBusy) event.preventDefault(); }}
          onInteractOutside={(event) => { if (sheetBusy) event.preventDefault(); }}
          className="w-full overflow-y-auto rounded-l-[4px] border border-ring bg-card p-0 text-foreground sm:max-w-[632px]"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>
              {sheetMode === "detail" ? "Detalle de RFI" : "Editar RFI"}
            </SheetTitle>
            <SheetDescription>
              {sheetMode === "detail"
                ? "Consulta la información, respuestas e historial de la RFI."
                : "Actualiza responsables, fecha, pregunta y referencias de la RFI."}
            </SheetDescription>
          </SheetHeader>
          {selectedRfiId && sheetMode === "detail" ? (
            <RFIDetailPage
              embedded
              projectIdOverride={projectId}
              rfiIdOverride={selectedRfiId}
              onBusyChange={setSheetBusy}
              onEdit={() => setSheetMode("edit")}
              onDeleted={closeRfiSheet}
            />
          ) : selectedRfiId ? (
            <RFINewPage
              embedded
              projectIdOverride={projectId}
              rfiIdOverride={selectedRfiId}
              onBusyChange={setSheetBusy}
              onCancel={() => setSheetMode("detail")}
              onSaved={() => setSheetMode("detail")}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </main>
  );
}

function AvatarStack({ names }: { names: string[] }) {
  if (names.length === 0) {
    return <span className="text-sm text-muted-foreground">Sin responsable</span>;
  }

  return (
    <div className="flex -space-x-2" aria-label={names.join(", ")}>
      {names.map((name, index) => (
        <span
          key={name}
          title={name}
          className={cn(
            "flex h-12 w-12 items-center justify-center rounded-full border-2 border-on-color text-base text-muted-foreground",
            index % 2 === 0 ? "bg-disabled" : "bg-muted",
          )}
        >
          {name.trim().charAt(0).toUpperCase()}
        </span>
      ))}
    </div>
  );
}

function RfiStatusBadge({
  label,
  color,
  muted = false,
}: {
  label: string;
  color: string;
  muted?: boolean;
}) {
  const isPositive = color === "hsl(var(--status-success))";
  return (
    <span
      className="inline-flex h-12 min-w-[132px] items-center justify-center gap-2 rounded-[4px] border bg-card px-4 text-sm"
      style={{ borderColor: muted ? "hsl(var(--border))" : color, color: muted ? "hsl(var(--muted-foreground))" : color }}
    >
      {isPositive ? (
        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
      ) : (
        <CircleMinus className="h-5 w-5 text-subtle-foreground" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

function RfiError({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-card px-4">
      <div className="max-w-md text-center">
        <CircleAlert
          className="mx-auto h-10 w-10 text-destructive"
          aria-hidden="true"
        />
        <h1 className="mt-4 text-xl font-medium text-foreground">
          No se pudo abrir RFIs
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}
