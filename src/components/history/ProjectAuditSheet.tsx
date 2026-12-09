import { useMemo } from "react";
import { useQuery } from "convex/react";
import { History } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { mapEntityHistoryEntries } from "./EntityChangeHistoryPanel";
import { EntityHistoryTimeline } from "./EntityHistoryTimeline";

export function ProjectAuditSheet({
  open,
  onOpenChange,
  proyectoId,
  salesProyectoId,
  projectName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proyectoId?: Id<"desarrollos">;
  salesProyectoId?: Id<"sales_projects">;
  projectName?: string;
}) {
  const obraRows = useQuery(
    api.changeHistory.getProjectAuditHistory,
    open && proyectoId ? { proyecto: proyectoId, limit: 200 } : "skip",
  );
  const salesRows = useQuery(
    api.changeHistory.getSalesProjectAuditHistory,
    open && !proyectoId && salesProyectoId
      ? { sales_proyecto: salesProyectoId, limit: 200 }
      : "skip",
  );

  const rows = proyectoId ? obraRows : salesRows;
  const items = useMemo(
    () =>
      rows
        ? mapEntityHistoryEntries(rows, { includeEntityBadge: true })
        : undefined,
    [rows],
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-left">
            <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Auditoría del proyecto
          </SheetTitle>
          <SheetDescription className="text-left">
            {projectName
              ? `Registro consolidado de cambios en ${projectName}.`
              : "Registro consolidado de cambios del proyecto."}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6">
          {open && (
            <EntityHistoryTimeline
              items={items}
              loading={rows === undefined}
              showEntityFilter
              emptyMessage="Aún no hay cambios auditados en este proyecto."
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
export default ProjectAuditSheet;
