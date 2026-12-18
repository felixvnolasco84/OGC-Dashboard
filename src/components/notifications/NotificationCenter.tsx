import {
  Component,
  createRef,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
} from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router";
import { Bell, CheckCheck, MessageSquare, Search } from "lucide-react";
import { toast } from "sonner";
import type { Id } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDateTime as formatDisplayDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  useNotificationCenter,
  type NotificationCenterFilter,
} from "@/hooks/use-notification-center";

type FeedItem = {
  id: string;
  source: "mention" | "legacy_mention" | "in_app" | "tarea" | "requisicion";
  source_id: string;
  kind: "mention" | "activity";
  module: string;
  module_label: string;
  event_type: string;
  proyecto?: Id<"desarrollos">;
  proyecto_nombre?: string;
  entity_id: string;
  target_title: string;
  action_text: string;
  excerpt?: string;
  context_label?: string;
  target_url: string;
  actor_name: string;
  created_at: number;
  read_at?: number;
  is_unread: boolean;
};

type UnreadSummary = {
  total: number;
  mentions: number;
  byModule: Record<string, number>;
};

export type NotificationTrigger = {
  onOpen: () => void;
  unreadCount: number | undefined;
  triggerRef: RefObject<HTMLButtonElement>;
};

type NotificationCenterProps = {
  projectId?: Id<"desarrollos">;
  compact?: boolean;
  iconOnly?: boolean;
  /** Global instance shares open/filter state with other entry points. */
  global?: boolean;
  renderTrigger?: (trigger: NotificationTrigger) => ReactNode;
};

const FILTERS: Array<{ id: NotificationCenterFilter; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "unread", label: "Sin leer" },
  { id: "mentions", label: "Menciones" },
  { id: "tareas", label: "Tareas" },
  { id: "rfis", label: "RFIs" },
  { id: "requisiciones", label: "Requisiciones" },
  { id: "planos", label: "Planos" },
];

function formatDateTime(timestamp: number) {
  return formatDisplayDateTime(timestamp, { includeYear: false });
}

function matchesFilter(item: FeedItem, filter: NotificationCenterFilter) {
  switch (filter) {
    case "all":
      return true;
    case "unread":
      return item.is_unread;
    case "mentions":
      return item.kind === "mention";
    default:
      return item.module === filter;
  }
}

function DefaultNotificationTrigger({
  triggerRef,
  onClick,
  unreadCount,
  compact,
  iconOnly,
}: {
  triggerRef: RefObject<HTMLButtonElement>;
  onClick: () => void;
  unreadCount: number | undefined;
  compact?: boolean;
  iconOnly?: boolean;
}) {
  return (
    <Button
      ref={triggerRef}
      type="button"
      variant="outline"
      onClick={onClick}
      className={cn(
        "relative gap-2 rounded-sm border-border bg-card font-normal text-subtle-foreground shadow-none",
        iconOnly
          ? "h-8 w-8 p-0"
          : compact
            ? "h-11 px-4"
            : "h-14 px-5 text-base",
      )}
      data-viewer-readonly-allow="true"
      aria-label={iconOnly ? "Notificaciones" : undefined}
      title={iconOnly ? "Notificaciones" : undefined}
    >
      <Bell className="h-4 w-4" />
      {!iconOnly && "Notificaciones"}
      {(unreadCount || 0) > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-sm bg-success px-1.5 text-xs font-medium text-on-color">
          {(unreadCount || 0) > 9 ? "9+" : unreadCount}
        </span>
      )}
    </Button>
  );
}

class NotificationCenterErrorBoundary extends Component<
  {
    notificationProps: NotificationCenterProps;
    children: ReactNode;
  },
  { hasError: boolean }
> {
  private triggerRef = createRef<HTMLButtonElement>();

  constructor(props: {
    notificationProps: NotificationCenterProps;
    children: ReactNode;
  }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(
      "[NotificationCenter] Error en el centro de notificaciones:",
      error,
      errorInfo,
    );
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      const { renderTrigger, compact, iconOnly } = this.props.notificationProps;
      if (renderTrigger) {
        return renderTrigger({
          onOpen: this.handleRetry,
          unreadCount: undefined,
          triggerRef: this.triggerRef,
        });
      }
      return (
        <DefaultNotificationTrigger
          triggerRef={this.triggerRef}
          onClick={this.handleRetry}
          unreadCount={undefined}
          compact={compact}
          iconOnly={iconOnly}
        />
      );
    }
    return this.props.children;
  }
}

export default function NotificationCenter(props: NotificationCenterProps) {
  return (
    <NotificationCenterErrorBoundary
      key={props.projectId ?? "global"}
      notificationProps={props}
    >
      <ScopedNotificationCenter {...props} />
    </NotificationCenterErrorBoundary>
  );
}

function ScopedNotificationCenter({
  projectId,
  compact,
  iconOnly,
  global,
  renderTrigger,
}: NotificationCenterProps) {
  const navigate = useNavigate();
  const store = useNotificationCenter();
  const [localOpen, setLocalOpen] = useState(false);
  const [localFilter, setLocalFilter] =
    useState<NotificationCenterFilter>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const open = global ? store.open : localOpen;
  const filter = global ? store.filter : localFilter;
  const setOpen = global ? store.setOpen : setLocalOpen;
  const setFilter = global ? store.setFilter : setLocalFilter;

  const scopeArgs = projectId ? { proyecto: projectId } : {};
  const summary = useQuery(api.notifications.getUnreadSummary, scopeArgs) as
    | UnreadSummary
    | undefined;
  const feed = useQuery(
    api.notifications.getFeed,
    open ? { ...scopeArgs, limit: 100 } : "skip",
  ) as FeedItem[] | undefined;
  const markItemRead = useMutation(api.notifications.markItemRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const filtered = useMemo(() => {
    if (!feed) return undefined;
    const term = search.trim().toLowerCase();
    return feed.filter((item) => {
      if (!matchesFilter(item, filter)) return false;
      if (!term) return true;
      return [
        item.target_title,
        item.actor_name,
        item.action_text,
        item.excerpt,
        item.proyecto_nombre,
        item.module_label,
      ].some((value) => value?.toLowerCase().includes(term));
    });
  }, [feed, filter, search]);

  const countFor = (id: NotificationCenterFilter) => {
    if (!summary) return 0;
    if (id === "all" || id === "unread") return summary.total;
    if (id === "mentions") return summary.mentions;
    return summary.byModule[id] ?? 0;
  };

  const handleOpenItem = (item: FeedItem) => {
    if (item.is_unread) {
      void markItemRead({ source: item.source, source_id: item.source_id }).catch(
        (error: unknown) => {
          toast.error(
            error instanceof Error
              ? error.message
              : "No fue posible marcar la notificación como leída",
          );
        },
      );
    }
    setOpen(false);
    navigate(item.target_url);
  };

  const handleMarkAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const markFilter =
        filter === "all" || filter === "unread" ? "all" : filter;
      await markAllRead({ ...scopeArgs, filter: markFilter });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No fue posible marcar las notificaciones como leídas",
      );
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = summary?.total;

  return (
    <>
      {renderTrigger ? (
        renderTrigger({ onOpen: () => setOpen(true), unreadCount, triggerRef })
      ) : (
        <DefaultNotificationTrigger
          triggerRef={triggerRef}
          onClick={() => setOpen(true)}
          unreadCount={unreadCount}
          compact={compact}
          iconOnly={iconOnly}
        />
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          className="w-full overflow-y-auto sm:max-w-md"
          onCloseAutoFocus={(event) => {
            if (!triggerRef.current) return;
            event.preventDefault();
            triggerRef.current.focus();
          }}
        >
          <SheetHeader>
            <div className="flex items-start justify-between gap-4 pr-8">
              <div>
                <SheetTitle>
                  {projectId ? "Notificaciones del proyecto" : "Notificaciones"}
                </SheetTitle>
                <SheetDescription>
                  Menciones, tareas, RFIs, requisiciones y planos en un solo lugar.
                </SheetDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 gap-1.5 rounded-sm px-2.5 text-xs shadow-none"
                disabled={busy || !summary || summary.total === 0}
                onClick={() => void handleMarkAll()}
                data-viewer-readonly-allow="true"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Marcar todas como leídas
              </Button>
            </div>
          </SheetHeader>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {FILTERS.map((item) => {
              const count = countFor(item.id);
              return (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={filter === item.id ? "default" : "outline"}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                  data-viewer-readonly-allow="true"
                >
                  {item.label}
                  {count > 0 && item.id !== "all" && (
                    <span className="rounded-sm bg-success px-1 text-[10px] text-on-color">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>

          <div className="relative mt-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar notificaciones"
              placeholder="Buscar notificaciones"
              className="h-9 rounded-sm border-border bg-card pl-9 text-foreground shadow-none placeholder:text-subtle-foreground"
              data-viewer-readonly-allow="true"
            />
          </div>

          <div className="mt-6 space-y-3">
            {filtered === undefined ? (
              <div className="py-10 text-center text-sm text-disabled-foreground">
                Cargando notificaciones...
              </div>
            ) : filtered.length === 0 ? (
              <div className="border border-dashed border-border p-8 text-center">
                <MessageSquare className="mx-auto h-7 w-7 text-disabled-foreground" />
                <p className="mt-3 text-sm font-medium text-foreground">
                  Sin notificaciones
                </p>
                <p className="mt-1 text-sm text-disabled-foreground">
                  Los avisos que recibas aparecerán aquí.
                </p>
              </div>
            ) : (
              filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className={cn(
                    "w-full border p-4 text-left hover:bg-muted/40",
                    item.is_unread
                      ? "border-info-border bg-info-muted/40"
                      : "border-border bg-card",
                  )}
                  data-viewer-readonly-allow="true"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "mt-1 h-2 w-2 shrink-0 rounded-sm",
                        item.is_unread ? "bg-success" : "bg-border",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="mb-1.5 flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className="rounded-sm px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
                        >
                          {item.module_label}
                        </Badge>
                        {item.kind === "mention" && (
                          <Badge
                            variant="outline"
                            className="rounded-sm px-1.5 py-0 text-[11px] font-normal text-info"
                          >
                            @Mención
                          </Badge>
                        )}
                      </span>
                      <span className="block text-sm text-foreground">
                        <strong>{item.actor_name}</strong> {item.action_text}{" "}
                        <strong>{item.target_title}</strong>
                      </span>
                      {item.excerpt && (
                        <span className="mt-1 line-clamp-3 block text-sm leading-5 text-muted-foreground">
                          {item.excerpt}
                        </span>
                      )}
                      <span className="mt-2 block text-xs text-disabled-foreground">
                        {!projectId &&
                          item.proyecto_nombre &&
                          `${item.proyecto_nombre} · `}
                        {item.context_label && `${item.context_label} · `}
                        {formatDateTime(item.created_at)}
                      </span>
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
