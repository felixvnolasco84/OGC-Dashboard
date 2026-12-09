import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type TimelineActionTone =
  | "neutral"
  | "success"
  | "info"
  | "warning"
  | "danger";

export type TimelineDiffChange = {
  field: string;
  fieldLabel?: string;
  oldValue?: string;
  newValue?: string;
};

export type TimelineAttachment = {
  id: string;
  name: string;
  url?: string | null;
  size?: number | null;
  badge?: string | null;
  onPreview?: () => void;
};

export type TimelineHistoryItem = {
  id: string;
  action: string;
  actionLabel: string;
  tone?: TimelineActionTone;
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  entityBadge?: string;
  entityType?: string;
  actorName: string;
  timestamp: number;
  changes?: TimelineDiffChange[];
  reason?: string;
  customDetails?: ReactNode;
  attachments?: TimelineAttachment[];
  searchText?: string;
};
