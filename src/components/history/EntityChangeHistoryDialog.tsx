import { History } from "lucide-react";
import type { EntityHistoryType } from "../../../convex/changeHistory";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EntityChangeHistoryPanel } from "./EntityChangeHistoryPanel";

export function EntityChangeHistoryDialog({
  open,
  onOpenChange,
  title,
  subtitle,
  entityType,
  entityId,
  currency = "MXN",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  entityType: EntityHistoryType;
  entityId: string;
  currency?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-square-modal="" className="flex max-h-[85vh] max-w-2xl flex-col gap-0 overflow-hidden rounded-none border-border bg-card p-0">
        <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-lg font-medium text-foreground">
            <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </DialogTitle>
          <DialogDescription>
            {subtitle || "Línea de tiempo de modificaciones registradas."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {open && (
            <EntityChangeHistoryPanel
              entityType={entityType}
              entityId={entityId}
              currency={currency}
              squareModal
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
