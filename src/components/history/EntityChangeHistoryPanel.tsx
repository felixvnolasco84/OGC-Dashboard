import { useMemo } from "react";
import { useQuery } from "convex/react";
import {
  Archive,
  CheckCircle2,
  Clock3,
  FilePlus2,
  GitMerge,
  MessageSquare,
  MoveRight,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { EntityHistoryAction, EntityHistoryType } from "../../../convex/changeHistory";
import { EntityHistoryTimeline } from "./EntityHistoryTimeline";
import {
  ENTITY_ACTION_LABELS,
  ENTITY_TYPE_LABELS,
  formatEntityFieldLabel,
  formatEntityFieldValue,
} from "./historyFormatters";
import type { TimelineHistoryItem } from "./historyTypes";

const ACTION_ICONS: Record<EntityHistoryAction, LucideIcon> = {
  created: FilePlus2,
  updated: Pencil,
  deleted: Trash2,
  status_changed: RefreshCw,
  file_replaced: RefreshCw,
  moved: MoveRight,
  archived: Archive,
  reactivated: RotateCcw,
  merged: GitMerge,
  annotation_created: MessageSquare,
  annotation_resolved: CheckCircle2,
  annotation_reopened: RotateCcw,
  annotation_deleted: Trash2,
};

export function mapEntityHistoryEntries(
  rows: Array<{
    _id: string;
    entity_type: EntityHistoryType;
    entity_id: string;
    entity_label?: string;
    action: EntityHistoryAction;
    changes?: Array<{ field: string; old_value?: string; new_value?: string }>;
    reason?: string;
    actor_name: string;
    created_at: number;
  }>,
  options?: { currency?: string; includeEntityBadge?: boolean },
): TimelineHistoryItem[] {
  const currency = options?.currency || "MXN";

  return rows.map((row) => {
    const actionMeta = ENTITY_ACTION_LABELS[row.action] ?? {
      label: row.action,
      tone: "neutral" as const,
    };
    const Icon = ACTION_ICONS[row.action] ?? Clock3;
    const entityLabel = ENTITY_TYPE_LABELS[row.entity_type] ?? row.entity_type;

    return {
      id: row._id,
      action: row.action,
      actionLabel: actionMeta.label,
      tone: actionMeta.tone,
      icon: Icon,
      title: row.entity_label
        ? `${actionMeta.label}: ${row.entity_label}`
        : actionMeta.label,
      entityBadge: options?.includeEntityBadge ? entityLabel : undefined,
      entityType: row.entity_type,
      actorName: row.actor_name,
      timestamp: row.created_at,
      reason: row.reason,
      changes: row.changes?.map((change) => ({
        field: change.field,
        fieldLabel: formatEntityFieldLabel(row.entity_type, change.field),
        oldValue:
          change.old_value !== undefined
            ? formatEntityFieldValue(row.entity_type, change.field, change.old_value, currency)
            : undefined,
        newValue:
          change.new_value !== undefined
            ? formatEntityFieldValue(row.entity_type, change.field, change.new_value, currency)
            : undefined,
      })),
    };
  });
}

export function EntityChangeHistoryPanel({
  entityType,
  entityId,
  currency = "MXN",
  compact = false,
  squareModal = false,
  emptyMessage = "Aún no hay cambios registrados.",
}: {
  entityType: EntityHistoryType;
  entityId: string;
  currency?: string;
  compact?: boolean;
  squareModal?: boolean;
  emptyMessage?: string;
}) {
  const rows = useQuery(api.changeHistory.getEntityHistory, {
    entity_type: entityType,
    entity_id: entityId,
  });

  const items = useMemo(
    () => (rows ? mapEntityHistoryEntries(rows, { currency }) : undefined),
    [currency, rows],
  );

  return (
    <EntityHistoryTimeline
      items={items}
      loading={rows === undefined}
      compact={compact}
      squareModal={squareModal}
      emptyMessage={emptyMessage}
    />
  );
}
