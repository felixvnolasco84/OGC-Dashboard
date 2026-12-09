import { type RefObject } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useRequisicionHistoryModal } from "../../hooks/requisicion-history-modal";
import { Clock, FileText, CheckCircle, AlertCircle, Trash2, Edit, Plus, Package, ArrowRight, ClipboardCheck, RotateCcw, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import MentionText from "@/components/mentions/MentionText";
import type { StoredMention } from "@/components/mentions/mentionTypes";
import { EntityHistoryTimeline } from "@/components/history/EntityHistoryTimeline";
import type { TimelineActionTone, TimelineHistoryItem } from "@/components/history/historyTypes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Type for history entry
interface HistoryEntry {
  _id: Id<"requisicion_history">;
  proyecto: Id<"desarrollos">;
  requisicion_id: Id<"requisiciones">;
  action: string;
  field_changed?: string;
  old_value?: string;
  new_value?: string;
  comentario?: string;
  mentioned_users?: StoredMention[];
  documento_ids?: Id<"requisicion_documentos">[];
  documentos?: Array<{ nombre: string; type: string; size: number; categoria?: string; url: string | null }>;
  changed_by_id: Id<"users">;
  changed_by_name: string;
  created_at: number;
  requisicion?: {
    _id: Id<"requisiciones">;
    tipo: string;
    status: string;
    status_entrega?: string;
    solicitante_nombre: string;
    fecha_solicitud: string;
  } | null;
}

interface HistoryDocumentDetail {
  nombre: string;
  type?: string;
  size?: number;
  categoria?: string;
}

function HistoryCommentAndDocuments({ entry, data }: { entry: HistoryEntry; data: Record<string, unknown> | null }) {
  const comentario = entry.comentario || (data?.comentario as string | undefined);
  const documentos = entry.documentos?.length ? entry.documentos : data?.documentos as HistoryDocumentDetail[] | undefined;

  if (!comentario && (!documentos || documentos.length === 0)) return null;

  return (
    <div className="space-y-2 border-t border-border pt-2">
      {comentario && (
        <div>
          <span className="text-subtle-foreground">Comentario:</span>{" "}
          <span className="text-foreground">
            <MentionText text={comentario} mentionedUsers={entry.mentioned_users} />
          </span>
        </div>
      )}
      {documentos && documentos.length > 0 && (
        <div className="space-y-1">
          <span className="text-subtle-foreground">Documentos:</span>
          {documentos.map((doc, index) => (
            <div key={`${doc.nombre}-${index}`} className="flex items-center gap-2 text-foreground">
              <FileText className="h-3 w-3 text-info" aria-hidden="true" />
              {"url" in doc && typeof doc.url === "string" ? (
                <a href={doc.url} target="_blank" rel="noopener noreferrer" className="text-info underline">
                  {doc.categoria === "nota_remision" ? "Nota de remisión · " : ""}{doc.nombre}
                </a>
              ) : (
                <span>{doc.nombre}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Safe JSON parse helper
function tryParseJSON(str: string | undefined): Record<string, unknown> | null {
  if (!str) return null;
  try {
    const parsed = JSON.parse(str);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

// Action type config
const actionConfigs: Record<string, { icon: LucideIcon; tone: TimelineActionTone; label: string }> = {
  created: { icon: Plus, tone: "success", label: "Nueva Requisición" },
  updated: { icon: Edit, tone: "info", label: "Requisición Actualizada" },
  status_changed: { icon: CheckCircle, tone: "neutral", label: "Estado de Pago" },
  status_entrega_changed: { icon: Package, tone: "info", label: "Estado de Entrega" },
  cancelled: { icon: AlertCircle, tone: "danger", label: "Requisición Cancelada" },
  deleted: { icon: Trash2, tone: "danger", label: "Requisición Eliminada" },
  document_added: { icon: FileText, tone: "info", label: "Documento Adjuntado" },
  remission_photos_added: { icon: FileText, tone: "info", label: "Notas de remisión agregadas" },
  document_removed: { icon: FileText, tone: "warning", label: "Documento Eliminado" },
  reviewed: { icon: ClipboardCheck, tone: "warning", label: "Revisión Realizada" },
  onsite_payment_requested: { icon: Clock, tone: "warning", label: "Pago en obra solicitado" },
  resubmitted: { icon: RotateCcw, tone: "info", label: "Re-enviada para Revisión" },
};

// Format field names for display
const FIELD_LABELS: Record<string, string> = {
  tipo: "Tipo",
  descripcion: "Descripción",
  proveedor: "Proveedor",
  proveedor_id: "Proveedor",
  fecha_entrega: "Fecha de entrega",
  items: "Materiales / Items",
  status: "Estado de pago",
  status_entrega: "Estado de entrega",
  status_revision: "Aprobación",
};

function formatMonto(val: unknown): string {
  if (typeof val === "number") return `$${val.toLocaleString("es-MX")}`;
  return String(val ?? "");
}

function tipoBadgeClass(tipo: string) {
  return tipo === "material" ? "bg-info-muted text-info" : "bg-secondary text-foreground";
}

// --- Render helpers for each action type ---

function CreatedDetails({ entry }: { entry: HistoryEntry }) {
  const data = tryParseJSON(entry.new_value);
  if (!data) return null;

  const tipo = data.tipo as string | undefined;
  const solicitante = data.solicitante as string | undefined;
  const itemsCount = data.items_count as number | undefined;
  const familias = data.familias as string[] | undefined;
  const totalMonto = data.total_monto as number | undefined;
  const descripcion = data.descripcion as string | undefined;
  const fechaSolicitud = data.fecha_solicitud as string | undefined;

  return (
    <div className="mt-2 p-3 bg-card border border-border text-xs space-y-2 text-left">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
        {tipo && (
          <div>
            <span className="text-subtle-foreground">Tipo:</span>{" "}
            <span className={cn("px-1.5 py-0.5 rounded-none font-medium capitalize", tipoBadgeClass(tipo))}>
              {tipo}
            </span>
          </div>
        )}
        {solicitante && (
          <div>
            <span className="text-subtle-foreground">Solicitante:</span>{" "}
            <span className="text-foreground font-medium">{solicitante}</span>
          </div>
        )}
        {fechaSolicitud && (
          <div>
            <span className="text-subtle-foreground">Fecha:</span>{" "}
            <span className="text-foreground">{fechaSolicitud}</span>
          </div>
        )}
        {itemsCount !== undefined && (
          <div>
            <span className="text-subtle-foreground">Items:</span>{" "}
            <span className="text-foreground">{itemsCount}</span>
          </div>
        )}
      </div>
      {familias && familias.length > 0 && (
        <div>
          <span className="text-subtle-foreground">Familias:</span>{" "}
          <span className="text-foreground">{familias.join(", ")}</span>
        </div>
      )}
      {totalMonto !== undefined && totalMonto > 0 && (
        <div>
          <span className="text-subtle-foreground">Monto total:</span>{" "}
          <span className="text-foreground font-medium">{formatMonto(totalMonto)}</span>
        </div>
      )}
      {descripcion && (
        <div>
          <span className="text-subtle-foreground">Descripción:</span>{" "}
          <span className="text-foreground">{descripcion}</span>
        </div>
      )}
    </div>
  );
}

function DeletedDetails({ entry }: { entry: HistoryEntry }) {
  const data = tryParseJSON(entry.old_value);
  if (!data) return null;

  const tipo = data.tipo as string | undefined;
  const solicitante = data.solicitante_nombre as string | undefined;
  const status = data.status as string | undefined;
  const statusRevision = data.status_revision as string | undefined;
  const statusEntrega = data.status_entrega as string | undefined;
  const fechaSolicitud = data.fecha_solicitud as string | undefined;
  const itemsCount = data.items_count as number | undefined;
  const documentosCount = data.documentos_count as number | undefined;
  const totalMonto = data.total_monto as number | undefined;

  return (
    <div className="mt-2 p-3 bg-card border border-danger-border text-xs space-y-2 text-left">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
        {tipo && (
          <div>
            <span className="text-subtle-foreground">Tipo:</span>{" "}
            <span className="text-foreground font-medium capitalize">{tipo}</span>
          </div>
        )}
        {solicitante && (
          <div>
            <span className="text-subtle-foreground">Solicitante:</span>{" "}
            <span className="text-foreground font-medium">{solicitante}</span>
          </div>
        )}
        {fechaSolicitud && (
          <div>
            <span className="text-subtle-foreground">Fecha:</span>{" "}
            <span className="text-foreground">{fechaSolicitud}</span>
          </div>
        )}
        {status && (
          <div>
            <span className="text-subtle-foreground">Pago:</span>{" "}
            <span className="text-foreground">{status}</span>
          </div>
        )}
        {statusRevision && (
          <div>
            <span className="text-subtle-foreground">Revisión:</span>{" "}
            <span className="text-foreground">{statusRevision}</span>
          </div>
        )}
        {statusEntrega && (
          <div>
            <span className="text-subtle-foreground">Entrega:</span>{" "}
            <span className="text-foreground">{statusEntrega}</span>
          </div>
        )}
        {itemsCount !== undefined && (
          <div>
            <span className="text-subtle-foreground">Items:</span>{" "}
            <span className="text-foreground">{itemsCount}</span>
          </div>
        )}
        {documentosCount !== undefined && (
          <div>
            <span className="text-subtle-foreground">Documentos:</span>{" "}
            <span className="text-foreground">{documentosCount}</span>
          </div>
        )}
      </div>
      {totalMonto !== undefined && totalMonto > 0 && (
        <div>
          <span className="text-subtle-foreground">Monto total:</span>{" "}
          <span className="text-foreground font-medium">{formatMonto(totalMonto)}</span>
        </div>
      )}
    </div>
  );
}

function StatusChangeDetails({ entry }: { entry: HistoryEntry }) {
  const oldData = tryParseJSON(entry.old_value);
  const newData = tryParseJSON(entry.new_value);

  const statusField = entry.action === "status_entrega_changed" ? "status_entrega" : "status";
  const oldStatus = oldData ? (oldData[statusField] as string) : entry.old_value;
  const newStatus = newData ? (newData[statusField] as string) : entry.new_value;
  const solicitante = (oldData?.solicitante || newData?.solicitante) as string | undefined;
  const tipo = (oldData?.tipo || newData?.tipo) as string | undefined;

  return (
    <div className="mt-2 p-3 bg-card border border-border text-xs space-y-2 text-left">
      {(solicitante || tipo) && (
        <div className="flex items-center gap-2 pb-2 border-b border-border">
          {tipo && (
            <span className={cn("px-1.5 py-0.5 rounded-none font-medium capitalize", tipoBadgeClass(tipo))}>
              {tipo}
            </span>
          )}
          {solicitante && (
            <span className="text-muted-foreground">de <span className="font-medium">{solicitante}</span></span>
          )}
        </div>
      )}
      <p className="font-medium text-muted-foreground">{FIELD_LABELS[statusField]}</p>
      <div className="flex items-center gap-2">
        <span className="px-2 py-0.5 rounded-none bg-danger-muted text-danger line-through">{oldStatus}</span>
        <ArrowRight className="w-3 h-3 text-subtle-foreground" aria-hidden="true" />
        <span className="px-2 py-0.5 rounded-none bg-success-muted text-success font-medium">{newStatus}</span>
      </div>
      <HistoryCommentAndDocuments entry={entry} data={newData} />
    </div>
  );
}

function UpdatedFieldDetails({ entry }: { entry: HistoryEntry }) {
  const fieldLabel = FIELD_LABELS[entry.field_changed || ""] || entry.field_changed || "Campo";
  const isItems = entry.field_changed === "items";

  return (
    <div className="mt-2 p-3 bg-card border border-border text-xs space-y-2 text-left">
      <div className="text-muted-foreground font-medium mb-1">{fieldLabel}</div>
      {isItems ? (
        <div className="space-y-2">
          {entry.old_value && (
            <div>
              <span className="text-subtle-foreground text-2xs uppercase tracking-wide">Antes:</span>
              <div className="mt-1 space-y-0.5">
                {entry.old_value.split("; ").map((item, i) => (
                  <div key={i} className="text-danger line-through pl-2 border-l-2 border-danger-border">{item}</div>
                ))}
              </div>
            </div>
          )}
          {entry.new_value && (
            <div>
              <span className="text-subtle-foreground text-2xs uppercase tracking-wide">Ahora:</span>
              <div className="mt-1 space-y-0.5">
                {entry.new_value.split("; ").map((item, i) => (
                  <div key={i} className="text-success font-medium pl-2 border-l-2 border-success-border">{item}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          {entry.old_value && (
            <span className="px-2 py-0.5 rounded-none bg-danger-muted text-danger line-through">{entry.old_value}</span>
          )}
          <ArrowRight className="w-3 h-3 text-subtle-foreground flex-shrink-0" aria-hidden="true" />
          {entry.new_value && (
            <span className="px-2 py-0.5 rounded-none bg-success-muted text-success font-medium">{entry.new_value}</span>
          )}
        </div>
      )}
    </div>
  );
}

interface ReviewItemDetail {
  familia: string;
  sub_partida?: string;
  cantidad_solicitada: number;
  cantidad_aprobada?: number;
  unidad: string;
  monto?: number;
  status_revision?: string;
  nota_item?: string;
}

function ReviewedDetails({ entry }: { entry: HistoryEntry }) {
  const data = tryParseJSON(entry.new_value);
  if (!data) return null;

  const statusRevision = data.status_revision as string | undefined;
  const notaRevision = data.nota_revision as string | undefined;
  const solicitante = data.solicitante as string | undefined;
  const tipo = data.tipo as string | undefined;
  const itemsApproved = data.items_approved as number | undefined;
  const itemsRejected = data.items_rejected as number | undefined;
  const itemsTotal = data.items_total as number | undefined;
  const items = data.items as ReviewItemDetail[] | undefined;

  return (
    <div className="mt-2 p-3 bg-card border border-border text-xs space-y-3 text-left">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {tipo && (
            <span className={cn("px-1.5 py-0.5 rounded-none font-medium capitalize", tipoBadgeClass(tipo))}>
              {tipo}
            </span>
          )}
          {solicitante && (
            <span className="text-muted-foreground">de <span className="font-medium">{solicitante}</span></span>
          )}
        </div>
        {statusRevision && (
          <span className={cn(
            "px-2 py-0.5 rounded-none font-medium",
            statusRevision === "Aprobada" ? "bg-success-muted text-success" :
            statusRevision === "Parcialmente Aprobada" ? "bg-warning-muted text-warning" :
            "bg-danger-muted text-danger"
          )}>
            {statusRevision}
          </span>
        )}
      </div>

      {itemsTotal !== undefined && (
        <div className="flex items-center gap-3 text-xs">
          <span className="text-muted-foreground">{itemsTotal} items</span>
          {itemsApproved !== undefined && itemsApproved > 0 && (
            <span className="text-success font-medium">✓ {itemsApproved} aprobado{itemsApproved !== 1 ? "s" : ""}</span>
          )}
          {itemsRejected !== undefined && itemsRejected > 0 && (
            <span className="text-danger font-medium">✕ {itemsRejected} rechazado{itemsRejected !== 1 ? "s" : ""}</span>
          )}
        </div>
      )}

      {items && items.length > 0 && (
        <div className="space-y-1 border-t border-border pt-2">
          {items.map((item, i) => (
            <div key={i} className={cn(
              "flex items-center gap-2 py-1 px-2 rounded-none",
              item.status_revision === "aprobado" ? "bg-success-muted" :
              item.status_revision === "rechazado" ? "bg-danger-muted" : ""
            )}>
              <span className={cn(
                "text-2xs font-medium w-16 flex-shrink-0",
                item.status_revision === "aprobado" ? "text-success" :
                item.status_revision === "rechazado" ? "text-danger" : "text-muted-foreground"
              )}>
                {item.status_revision === "aprobado" ? "✓ Aprobado" :
                 item.status_revision === "rechazado" ? "✕ Rechazado" : "Pendiente"}
              </span>
              <span className="text-foreground flex-1 truncate">
                {item.familia}{item.sub_partida ? ` > ${item.sub_partida}` : ""}
              </span>
              <span className="text-muted-foreground whitespace-nowrap">
                {item.cantidad_solicitada} {item.unidad}
              </span>
              {item.status_revision === "aprobado" && item.cantidad_aprobada !== undefined &&
               item.cantidad_aprobada !== item.cantidad_solicitada && (
                <span className="text-warning font-medium whitespace-nowrap">
                  → {item.cantidad_aprobada} {item.unidad}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {notaRevision && (
        <div className="p-2 bg-background border border-border text-foreground italic">
          "{notaRevision}"
        </div>
      )}
      <HistoryCommentAndDocuments entry={entry} data={data} />
    </div>
  );
}

function ResubmittedDetails({ entry }: { entry: HistoryEntry }) {
  const oldData = tryParseJSON(entry.old_value);
  if (!oldData) return null;

  const previousStatus = oldData.previous_status_revision as string | undefined;
  const notaRevision = oldData.nota_revision as string | undefined;
  const solicitante = oldData.solicitante as string | undefined;
  const tipo = oldData.tipo as string | undefined;

  return (
    <div className="mt-2 p-3 bg-card border border-border text-xs space-y-2 text-left">
      {(solicitante || tipo) && (
        <div className="flex items-center gap-2 pb-2 border-b border-border">
          {tipo && (
            <span className={cn("px-1.5 py-0.5 rounded-none font-medium capitalize", tipoBadgeClass(tipo))}>
              {tipo}
            </span>
          )}
          {solicitante && (
            <span className="text-muted-foreground">de <span className="font-medium">{solicitante}</span></span>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        {previousStatus && (
          <span className="px-2 py-0.5 rounded-none bg-danger-muted text-danger line-through">{previousStatus}</span>
        )}
        <ArrowRight className="w-3 h-3 text-subtle-foreground" aria-hidden="true" />
        <span className="px-2 py-0.5 rounded-none bg-warning-muted text-warning font-medium">Pendiente de revisión</span>
      </div>
      {notaRevision && (
        <p className="text-muted-foreground italic">Nota anterior: "{notaRevision}"</p>
      )}
    </div>
  );
}

function RequisicionEntryDetails({ entry }: { entry: HistoryEntry }) {
  const payment = entry.action === "onsite_payment_requested" ? tryParseJSON(entry.new_value) : null;

  return (
    <>
      {entry.action === "created" && <CreatedDetails entry={entry} />}
      {entry.action === "deleted" && <DeletedDetails entry={entry} />}
      {(entry.action === "status_changed" || entry.action === "status_entrega_changed" || entry.action === "cancelled") && (
        <StatusChangeDetails entry={entry} />
      )}
      {entry.action === "updated" && <UpdatedFieldDetails entry={entry} />}
      {entry.action === "document_added" && entry.new_value && (
        <div className="mt-2 p-2 bg-card border border-border text-xs flex items-center gap-2 text-left">
          <FileText className="w-3 h-3 text-info" aria-hidden="true" />
          <span className="text-foreground">{entry.new_value}</span>
        </div>
      )}
      {entry.action === "remission_photos_added" && (
        <div className="mt-2 space-y-2 text-xs">
          <p className="text-muted-foreground">{entry.new_value}</p>
          <HistoryCommentAndDocuments entry={entry} data={null} />
        </div>
      )}
      {entry.action === "reviewed" && <ReviewedDetails entry={entry} />}
      {payment && (
        <div className="mt-2 border border-border bg-card p-3 text-sm">
          Importe: <strong>${Number(payment.importe).toLocaleString("es-MX")} MXN</strong>
          <p>Motivo: {String(payment.motivo || "")}</p>
        </div>
      )}
      {entry.action === "resubmitted" && <ResubmittedDetails entry={entry} />}
      {"requisicion" in entry && entry.requisicion && (
        <div className="mt-2 p-2 bg-card border border-border">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={cn("px-2 py-0.5 text-xs font-medium capitalize", tipoBadgeClass(entry.requisicion.tipo))}>
                {entry.requisicion.tipo}
              </span>
              <span className="text-xs text-muted-foreground">
                {entry.requisicion.solicitante_nombre}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className={cn(
                "px-2 py-0.5 text-xs",
                entry.requisicion.status === "Pagado"
                  ? "bg-success-muted text-success"
                  : entry.requisicion.status === "Cancelado"
                    ? "bg-danger-muted text-danger"
                    : "bg-muted text-muted-foreground"
              )}>
                {entry.requisicion.status}
              </span>
              <span className="text-xs text-subtle-foreground">
                {entry.requisicion.fecha_solicitud}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function RequisicionHistoryModal({ returnFocusRef }: { returnFocusRef?: RefObject<HTMLButtonElement> }) {
  const { isOpen, proyectoId, requisicionId, mode, close } = useRequisicionHistoryModal();
  const currentUser = useQuery(api.users.getCurrentUser);

  const allHistory = useQuery(
    api.requisicion_history.getRecentWithDetails,
    isOpen && mode === "all" && proyectoId && currentUser
      ? { proyecto: proyectoId, limit: 50, user_id: currentUser._id, user_role: currentUser.role }
      : "skip"
  );

  const singleHistory = useQuery(
    api.requisicion_history.getByRequisicion,
    isOpen && mode === "single" && requisicionId && currentUser
      ? { requisicion_id: requisicionId, user_id: currentUser._id, user_role: currentUser.role }
      : "skip"
  );

  const history = mode === "all" ? allHistory : singleHistory;
  const timelineItems: TimelineHistoryItem[] | undefined = history?.map((entry: HistoryEntry) => {
    const cfg = actionConfigs[entry.action] ?? {
      icon: Clock,
      tone: "neutral" as const,
      label: entry.action,
    };
    const title =
      entry.action === "updated" && entry.field_changed
        ? `${cfg.label} — ${FIELD_LABELS[entry.field_changed] || entry.field_changed}`
        : cfg.label;

    return {
      id: entry._id,
      action: entry.action,
      actionLabel: cfg.label,
      tone: cfg.tone,
      icon: cfg.icon,
      title,
      actorName: entry.changed_by_name,
      timestamp: entry.created_at,
      customDetails: <RequisicionEntryDetails entry={entry} />,
      searchText: [
        entry.old_value,
        entry.new_value,
        entry.comentario,
        entry.requisicion?.solicitante_nombre,
        entry.requisicion?.tipo,
        entry.requisicion?.status,
      ]
        .filter(Boolean)
        .join(" "),
    };
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent data-square-modal=""
        onCloseAutoFocus={(event) => {
          if (mode === "all" && returnFocusRef?.current?.isConnected) {
            event.preventDefault();
            returnFocusRef.current.focus({ preventScroll: true });
          }
        }}
        className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-0 overflow-hidden rounded-none bg-card p-0 shadow-xl"
      >
        <DialogHeader className="border-b border-border p-6 pr-14">
          <DialogTitle className="text-lg font-semibold text-foreground">
            {mode === "all" ? "Historial de Requisiciones" : "Historial de Cambios"}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {mode === "all"
              ? "Todos los cambios realizados en requisiciones"
              : "Cambios realizados en esta requisición"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6">
          <EntityHistoryTimeline
            items={timelineItems}
            loading={!history}
            squareModal
            emptyMessage="No hay cambios registrados"
          />
        </div>

        <DialogFooter className="border-t border-border p-4">
          <Button type="button" variant="secondary" className="rounded-none" onClick={close}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
