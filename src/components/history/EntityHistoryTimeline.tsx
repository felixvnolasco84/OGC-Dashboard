import { useMemo, useState } from "react";
import {
  Clock3,
  Download,
  Eye,
  Loader2,
  Paperclip,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HistoryDiffBadge } from "./HistoryDiffBadge";
import {
  ENTITY_TYPE_LABELS,
  formatHistoryDateInput,
  formatHistoryTimestamp,
} from "./historyFormatters";
import type { TimelineActionTone, TimelineHistoryItem } from "./historyTypes";

const TONE_ICON_CLASS: Record<TimelineActionTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success-muted text-success",
  info: "bg-info-muted text-info",
  warning: "bg-warning-muted text-warning",
  danger: "bg-danger-muted text-danger",
};

type EntityHistoryTimelineProps = {
  items: TimelineHistoryItem[] | undefined;
  loading?: boolean;
  emptyMessage?: string;
  compact?: boolean;
  squareModal?: boolean;
  showEntityFilter?: boolean;
  hideFilters?: boolean;
};

export function EntityHistoryTimeline({
  items,
  loading = false,
  emptyMessage = "Aún no hay movimientos registrados.",
  compact = false,
  squareModal = false,
  showEntityFilter = false,
  hideFilters = false,
}: EntityHistoryTimelineProps) {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [actorFilter, setActorFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const actionOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items ?? []) {
      if (!map.has(item.action)) {
        map.set(item.action, item.actionLabel);
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "es-MX"));
  }, [items]);

  const actorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of items ?? []) {
      if (item.actorName.trim()) set.add(item.actorName.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, "es-MX"));
  }, [items]);

  const entityOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items ?? []) {
      if (item.entityType && !map.has(item.entityType)) {
        map.set(
          item.entityType,
          item.entityBadge || ENTITY_TYPE_LABELS[item.entityType] || item.entityType,
        );
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "es-MX"));
  }, [items]);

  const hasActiveFilters =
    search.trim() !== "" ||
    actionFilter !== "all" ||
    actorFilter !== "all" ||
    entityFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== "";

  const clearFilters = () => {
    setSearch("");
    setActionFilter("all");
    setActorFilter("all");
    setEntityFilter("all");
    setDateFrom("");
    setDateTo("");
  };

  const filteredItems = useMemo(() => {
    const list = items ?? [];
    const term = search.trim().toLowerCase();

    return list.filter((item) => {
      if (actionFilter !== "all" && item.action !== actionFilter) return false;
      if (actorFilter !== "all" && item.actorName.trim() !== actorFilter) return false;
      if (entityFilter !== "all" && item.entityType !== entityFilter) return false;

      if (dateFrom || dateTo) {
        const itemDate = formatHistoryDateInput(item.timestamp);
        if (dateFrom && itemDate < dateFrom) return false;
        if (dateTo && itemDate > dateTo) return false;
      }

      if (term) {
        const haystack = [
          item.title,
          item.subtitle,
          item.actionLabel,
          item.actorName,
          item.reason,
          item.entityBadge,
          item.searchText,
          ...(item.changes ?? []).flatMap((change) => [
            change.fieldLabel || change.field,
            change.oldValue,
            change.newValue,
          ]),
          ...(item.attachments ?? []).map((attachment) => attachment.name),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(term)) return false;
      }

      return true;
    });
  }, [items, search, actionFilter, actorFilter, entityFilter, dateFrom, dateTo]);

  if (loading || items === undefined) {
    return (
      <div className="flex items-center justify-center py-10" role="status" aria-label="Cargando historial">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border border-dashed border-border p-8 text-center">
        <Clock3 className="mx-auto h-5 w-5 text-subtle-foreground" aria-hidden="true" />
        <p className="mt-3 text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  const selectContentProps = squareModal ? { "data-square-modal": "" as const } : {};

  return (
    <div className="space-y-4">
      {!hideFilters && (
        <div
          className="space-y-2 border border-border bg-background p-3"
          data-viewer-readonly-allow="true"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[190px] flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por campo, valor, motivo o usuario..."
                className="h-8 rounded-none pl-8 text-xs"
                aria-label="Buscar en el historial"
              />
            </div>

            {actionOptions.length > 1 && (
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger className="h-8 w-full rounded-none text-xs sm:w-[165px]">
                  <SelectValue placeholder="Tipo de evento" />
                </SelectTrigger>
                <SelectContent {...selectContentProps}>
                  <SelectItem value="all">Todas las acciones</SelectItem>
                  {actionOptions.map(([action, label]) => (
                    <SelectItem key={action} value={action}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {actorOptions.length > 1 && (
              <Select value={actorFilter} onValueChange={setActorFilter}>
                <SelectTrigger className="h-8 w-full rounded-none text-xs sm:w-[165px]">
                  <SelectValue placeholder="Usuario" />
                </SelectTrigger>
                <SelectContent {...selectContentProps}>
                  <SelectItem value="all">Todos los usuarios</SelectItem>
                  {actorOptions.map((actor) => (
                    <SelectItem key={actor} value={actor}>
                      {actor}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {showEntityFilter && entityOptions.length > 1 && (
              <Select value={entityFilter} onValueChange={setEntityFilter}>
                <SelectTrigger className="h-8 w-full rounded-none text-xs sm:w-[160px]">
                  <SelectValue placeholder="Módulo" />
                </SelectTrigger>
                <SelectContent {...selectContentProps}>
                  <SelectItem value="all">Todos los módulos</SelectItem>
                  {entityOptions.map(([entityType, label]) => (
                    <SelectItem key={entityType} value={entityType}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!compact && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <label className="flex items-center gap-1.5">
                  <span>Desde</span>
                  <Input
                    type="date"
                    value={dateFrom}
                    onChange={(event) => setDateFrom(event.target.value)}
                    className="h-7 w-[134px] rounded-none text-xs"
                    aria-label="Fecha desde"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>Hasta</span>
                  <Input
                    type="date"
                    value={dateTo}
                    onChange={(event) => setDateTo(event.target.value)}
                    className="h-7 w-[134px] rounded-none text-xs"
                    aria-label="Fecha hasta"
                  />
                </label>
              </div>
            )}

            <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {hasActiveFilters
                  ? `Mostrando ${filteredItems.length} de ${items.length} movimientos`
                  : `${items.length} movimiento${items.length === 1 ? "" : "s"}`}
              </span>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="h-7 rounded-none px-2 text-xs"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpiar filtros
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No hay movimientos que coincidan con los filtros.
        </div>
      ) : (
        <ol className="divide-y divide-border">
          {filteredItems.map((item) => {
            const Icon = item.icon ?? Clock3;
            const tone = item.tone ?? "neutral";
            return (
              <li
                key={item.id}
                className={cn(
                  "flex gap-3",
                  compact ? "py-3 first:pt-0 last:pb-0" : "py-4 first:pt-0 last:pb-0",
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-none",
                    TONE_ICON_CLASS[tone],
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-foreground break-words">
                        {item.title}
                      </p>
                      {item.entityBadge && (
                        <Badge
                          variant="outline"
                          className="rounded-none px-1.5 py-0 text-2xs font-normal"
                        >
                          {item.entityBadge}
                        </Badge>
                      )}
                    </div>
                    <time className="shrink-0 text-xs text-subtle-foreground tabular-nums">
                      {formatHistoryTimestamp(item.timestamp)}
                    </time>
                  </div>

                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.actorName}
                    {item.subtitle ? ` · ${item.subtitle}` : ""}
                  </p>

                  {item.reason && (
                    <div className="mt-2 border-l-2 border-border bg-card px-3 py-1.5 text-xs text-foreground">
                      {item.reason}
                    </div>
                  )}

                  {item.changes && item.changes.length > 0 && (
                    <div className="mt-2.5 space-y-2">
                      {item.changes.map((change, index) => (
                        <HistoryDiffBadge
                          key={`${item.id}-${change.field}-${index}`}
                          change={change}
                        />
                      ))}
                    </div>
                  )}

                  {item.customDetails}

                  {item.attachments && item.attachments.length > 0 && (
                    <div className="mt-2.5 space-y-1.5" data-viewer-readonly-allow="true">
                      {item.attachments.map((attachment) => (
                        <div
                          key={attachment.id}
                          className="flex flex-wrap items-center justify-between gap-2 border border-border bg-card px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="truncate text-foreground">{attachment.name}</span>
                            {attachment.badge && (
                              <Badge variant="outline" className="rounded-none px-1.5 py-0 text-2xs font-normal">
                                {attachment.badge}
                              </Badge>
                            )}
                            {attachment.size !== null && attachment.size !== undefined && (
                              <span className="shrink-0 text-subtle-foreground tabular-nums">
                                {formatFileSize(attachment.size)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            {attachment.onPreview && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 rounded-none px-2 text-xs"
                                onClick={attachment.onPreview}
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                Ver
                              </Button>
                            )}
                            {attachment.url && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 rounded-none px-2 text-xs"
                                asChild
                              >
                                <a
                                  href={attachment.url}
                                  download={attachment.name}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  Abrir
                                </a>
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
