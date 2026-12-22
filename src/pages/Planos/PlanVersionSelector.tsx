import { ChevronDown, Check, GitCompare, History, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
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
import type { CompareMode } from "@/components/documents/PdfAndImageViewer";
import { formatDateTime } from "@/lib/format";
import type { PlanoRevisionItem } from "./planosTypes";

type PlanVersionSelectorProps = {
  currentRevisionLabel?: string;
  currentFileName: string;
  currentUpdatedAt: number;
  revisions?: PlanoRevisionItem[];
  selectedRevisionId: string | null; // null = current (vigente)
  compareRevisionId: string | null;
  canManage: boolean;
  onSelectRevision: (revisionId: string | null) => void;
  onStartCompare: (revisionId: string) => void;
  onOpenUploadRevision: () => void;
};

export function PlanVersionSelector({
  currentRevisionLabel,
  currentFileName,
  currentUpdatedAt,
  revisions,
  selectedRevisionId,
  compareRevisionId,
  canManage,
  onSelectRevision,
  onStartCompare,
  onOpenUploadRevision,
}: PlanVersionSelectorProps) {
  const archivedList = revisions || [];
  const selectedArchived = selectedRevisionId
    ? archivedList.find((rev) => rev._id === selectedRevisionId)
    : undefined;
  const activeButtonLabel = selectedArchived
    ? `${selectedArchived.revision ? `Rev. ${selectedArchived.revision}` : "Archivada"} · Solo lectura`
    : currentRevisionLabel
      ? `Rev. ${currentRevisionLabel} · Vigente`
      : "Vigente";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-viewer-readonly-allow="true"
          className="h-11 max-w-[16rem] gap-1.5 rounded-sm border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-none lg:h-9"
          title="Seleccionar versión del plano"
        >
          <History className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <span className="truncate">{activeButtonLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)] rounded-sm"
        data-viewer-readonly-allow="true"
      >
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Versiones del plano
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem
            data-viewer-readonly-allow="true"
            className="flex items-start justify-between gap-2 py-2.5"
            onSelect={() => onSelectRevision(null)}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium text-foreground">
                  {currentRevisionLabel ? `Rev. ${currentRevisionLabel}` : "Versión actual"}
                </span>
                <Badge variant="outline" className="rounded-sm border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-medium text-success">
                  Vigente
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{currentFileName}</p>
              <p className="text-[11px] text-subtle-foreground">{formatDateTime(currentUpdatedAt)}</p>
            </div>
            {selectedRevisionId === null && (
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
            )}
          </DropdownMenuItem>
        </DropdownMenuGroup>

        {archivedList.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              Archivadas ({archivedList.length})
            </DropdownMenuLabel>
            <div className="max-h-60 overflow-y-auto">
              {archivedList.map((rev) => {
                const isActive = selectedRevisionId === rev._id;
                const isComparing = compareRevisionId === rev._id;
                return (
                  <DropdownMenuItem
                    key={rev._id}
                    data-viewer-readonly-allow="true"
                    className="flex items-start justify-between gap-2 py-2.5"
                    onSelect={() => onSelectRevision(rev._id)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {rev.revision ? `Rev. ${rev.revision}` : "Revisión anterior"}
                        </span>
                        <span className="text-[10px] uppercase tracking-wide text-subtle-foreground">
                          Archivada
                        </span>
                        {isComparing && (
                          <Badge variant="outline" className="rounded-sm px-1.5 py-0 text-[10px]">
                            Comparando
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{rev.nombre_archivo}</p>
                      <p className="text-[11px] text-subtle-foreground">
                        {formatDateTime(rev.replaced_at)}
                        {rev.replaced_by_name ? ` · ${rev.replaced_by_name}` : ""}
                      </p>
                      {rev.nota && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-foreground">{rev.nota}</p>
                      )}
                    </div>
                    {isActive && (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground" aria-hidden="true" />
                    )}
                  </DropdownMenuItem>
                );
              })}
            </div>
          </>
        )}

        {(archivedList.length > 0 || canManage) && <DropdownMenuSeparator />}
        {archivedList.length > 0 && (
          <DropdownMenuItem
            data-viewer-readonly-allow="true"
            className="min-h-10 gap-2"
            onSelect={() => onStartCompare(compareRevisionId || selectedRevisionId || archivedList[0]._id)}
          >
            <GitCompare className="h-4 w-4" aria-hidden="true" />
            Comparar con versión vigente
          </DropdownMenuItem>
        )}
        {canManage && (
          <DropdownMenuItem
            className="min-h-10 gap-2"
            onSelect={onOpenUploadRevision}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Subir nueva revisión
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type PlanRevisionBannerProps = {
  revisions: PlanoRevisionItem[];
  selectedArchived?: PlanoRevisionItem;
  compareRevision?: PlanoRevisionItem;
  compareMode: CompareMode;
  compareOpacity: number;
  onExitArchived: () => void;
  onStartCompare: (revisionId: string) => void;
  onChangeCompareRevision: (revisionId: string) => void;
  onChangeCompareMode: (mode: CompareMode) => void;
  onChangeCompareOpacity: (opacity: number) => void;
  onExitCompare: () => void;
};

export function PlanRevisionBanner({
  revisions,
  selectedArchived,
  compareRevision,
  compareMode,
  compareOpacity,
  onExitArchived,
  onStartCompare,
  onChangeCompareRevision,
  onChangeCompareMode,
  onChangeCompareOpacity,
  onExitCompare,
}: PlanRevisionBannerProps) {
  if (compareRevision) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted px-4 py-2.5 text-xs"
        data-viewer-readonly-allow="true"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
            Comparando con vigente
          </span>
          <Select value={compareRevision._id} onValueChange={onChangeCompareRevision}>
            <SelectTrigger className="h-8 w-44 rounded-sm border-border bg-card text-xs shadow-none">
              <SelectValue placeholder="Revisión anterior" />
            </SelectTrigger>
            <SelectContent>
              {revisions.map((rev) => (
                <SelectItem key={rev._id} value={rev._id}>
                  {rev.revision ? `Rev. ${rev.revision}` : "Anterior"} · {rev.nombre_archivo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="inline-flex rounded-sm border border-border bg-card p-0.5">
            <button
              type="button"
              onClick={() => onChangeCompareMode("diff")}
              className={`rounded-sm px-2 py-1 text-[11px] font-medium ${compareMode === "diff" ? "bg-muted text-foreground" : "text-subtle-foreground"}`}
            >
              Diff color
            </button>
            <button
              type="button"
              onClick={() => onChangeCompareMode("overlay")}
              className={`rounded-sm px-2 py-1 text-[11px] font-medium ${compareMode === "overlay" ? "bg-muted text-foreground" : "text-subtle-foreground"}`}
            >
              Superponer
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-subtle-foreground">
            <span>Intensidad</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={compareOpacity}
              onChange={(event) => onChangeCompareOpacity(Number(event.target.value))}
              className="h-1.5 w-24 accent-foreground"
            />
          </label>
          {compareMode === "diff" && (
            <span className="inline-flex flex-wrap items-center gap-2 text-[11px] text-subtle-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: "#DC2626" }} />
                Anterior
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: "#2563EB" }} />
                Vigente
              </span>
              <span>Oscuro: Sin cambios</span>
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExitCompare}
          className="h-8 gap-1 rounded-sm border-border bg-card text-xs shadow-none"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Salir de comparación
        </Button>
      </div>
    );
  }

  if (selectedArchived) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2.5 text-xs"
        data-viewer-readonly-allow="true"
      >
        <p className="text-foreground">
          Estás consultando una versión archivada{" "}
          <strong>{selectedArchived.revision ? `(Rev. ${selectedArchived.revision})` : ""}</strong>{" "}
          reemplazada el {formatDateTime(selectedArchived.replaced_at)}. Modo solo lectura.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onStartCompare(selectedArchived._id)}
            className="h-8 gap-1.5 rounded-sm border-border bg-card text-xs shadow-none"
          >
            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
            Comparar con vigente
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onExitArchived}
            className="h-8 rounded-sm text-xs shadow-none"
          >
            Volver a vigente
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
