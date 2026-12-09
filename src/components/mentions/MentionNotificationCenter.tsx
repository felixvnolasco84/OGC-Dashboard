import NotificationCenter, {
  type NotificationTrigger,
} from "@/components/notifications/NotificationCenter";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ReactNode } from "react";

export type MentionNotificationTrigger = NotificationTrigger;

type MentionNotificationCenterProps = {
  projectId?: Id<"desarrollos">;
  compact?: boolean;
  iconOnly?: boolean;
  renderTrigger?: (trigger: MentionNotificationTrigger) => ReactNode;
};

/**
 * Backwards-compatible entry point. The header instance (no projectId) is
 * the global unified center shared with TareasPage and other entry points.
 */
export default function MentionNotificationCenter(
  props: MentionNotificationCenterProps,
) {
  return <NotificationCenter {...props} global={!props.projectId} />;
}
