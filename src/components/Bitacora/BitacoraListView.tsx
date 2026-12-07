import { User, Calendar as CalendarIcon, MessageSquare, MoreVertical, Eye, Edit2, Trash2, FileText } from "lucide-react";
import { Id } from "../../../convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

interface LogEntry {
  _id: Id<"bitacora">;
  departamento?: string; // Enriched by backend
  categoria: string;
  partida_id: Id<"partidas">;
  familias_tags: string[];
  responsable: string;
  fecha: string;
  avance_dia: string;
  comentarios?: string;
  status: string;
  uploaded_at?: number;
  fotos?: { _id: string; storage_id?: string; url?: string | null }[];
  documentos?: { _id: string; nombre: string; url?: string | null }[];
}

interface BitacoraListViewProps {
  logEntries: LogEntry[];
  proyectoId: Id<"desarrollos">;
  onOpenModal: (data: {
    proyectoId: Id<"desarrollos">;
    mode: "create" | "edit" | "view";
    logEntry?: LogEntry;
  }) => void;
}

export default function BitacoraListView({ logEntries, proyectoId, onOpenModal }: BitacoraListViewProps) {
  const deleteLog = useMutation(api.bitacora.deleteLogEntry);
  const [openMenuId, setOpenMenuId] = useState<Id<"bitacora"> | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<Id<"bitacora"> | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleView = (entry: LogEntry) => {
    onOpenModal({
      proyectoId,
      mode: "view",
      logEntry: entry,
    });
  };

  const handleEdit = (entry: LogEntry) => {
    onOpenModal({
      proyectoId,
      mode: "edit",
      logEntry: entry,
    });
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteId) return;
    setIsDeleting(true);
    try {
      await deleteLog({ logId: pendingDeleteId });
      setPendingDeleteId(null);
      toast.success("Entrada eliminada");
    } catch (error) {
      console.error("Error deleting log:", error);
      toast.error("Error al eliminar la entrada");
    } finally {
      setIsDeleting(false);
    }
  };

  const getDepartmentColor = (departamento: string) => {
    const colors: Record<string, string> = {
      Estructura: "bg-info-muted text-info",
      Seguridad: "bg-success-muted text-success",
      Instalaciones: "bg-secondary text-foreground",
      Acabados: "bg-warning-muted text-warning",
      Albañilería: "bg-warning-muted text-warning",
    };
    return colors[departamento] || "bg-muted text-foreground";
  };

  if (logEntries.length === 0) {
    return (
      <EmptyState
        icon={<MessageSquare className="h-7 w-7" aria-hidden="true" />}
        title="No hay entradas"
        description="No se han registrado entradas en la bitácora. Crea la primera entrada para comenzar."
      />
    );
  }

  return (
    <>
    <div className="space-y-4">
      {logEntries.map((entry) => (
        <div
          key={entry._id}
          className="bg-card rounded-lg shadow-sm border border-border p-6 hover:shadow-md transition-shadow"
        >
          <div className="flex items-start justify-between mb-4">
            {/* Header */}
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h3 className="text-xl font-bold text-foreground">{entry.departamento || entry.categoria}</h3>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${getDepartmentColor(entry.departamento || entry.categoria)}`}>
                  {entry.departamento || entry.categoria}
                </span>
              </div>

              <div className="flex items-center gap-6 text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4" />
                  <span>Responsable:</span>
                  <span className="font-medium text-foreground">{entry.responsable}</span>
                </div>
                <div className="flex items-center gap-2">
                  <CalendarIcon className="h-4 w-4" />
                  <span>Fecha:</span>
                  <span className="font-medium text-foreground">{entry.fecha}</span>
                </div>
              </div>
            </div>

            {/* Actions Menu */}
            <div className="relative">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Opciones de entrada"
                aria-expanded={openMenuId === entry._id}
                onClick={() => setOpenMenuId(openMenuId === entry._id ? null : entry._id)}
              >
                <MoreVertical className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </Button>

              {openMenuId === entry._id && (
                <div className="absolute right-0 mt-2 w-48 bg-card rounded-lg shadow-lg border border-border py-1 z-10">
                  <button
                    type="button"
                    onClick={() => {
                      handleView(entry);
                      setOpenMenuId(null);
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-foreground hover:bg-background flex items-center gap-2"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    Ver detalles
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleEdit(entry);
                      setOpenMenuId(null);
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-foreground hover:bg-background flex items-center gap-2"
                  >
                    <Edit2 className="h-4 w-4" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeleteId(entry._id);
                      setOpenMenuId(null);
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-danger hover:bg-danger-muted flex items-center gap-2"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Eliminar
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Comments Section */}
          {entry.comentarios && (
            <div className="mb-4">
              <h4 className="text-sm font-medium text-foreground mb-1">Comentarios</h4>
              <div className="bg-background rounded-lg p-3">
                <p className="text-sm text-muted-foreground">{entry.comentarios}</p>
              </div>
            </div>
          )}

          {/* Daily Progress */}
          <div>
            <h4 className="text-sm font-medium text-foreground mb-2">Avance del día:</h4>
            <div className="bg-background rounded-lg p-4">
              <div className="whitespace-pre-wrap text-sm text-foreground">{entry.avance_dia}</div>
            </div>
          </div>

          {/* Documents */}
          {entry.documentos && entry.documentos.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium text-foreground mb-2">Documentos adjuntos:</h4>
              <div className="flex flex-wrap gap-2">
                {entry.documentos.map((doc) => (
                  <a
                    key={doc._id}
                    href={doc.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm bg-background text-foreground border border-border hover:bg-muted transition-colors"
                  >
                    <FileText className="h-4 w-4" />
                    {doc.nombre}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
    <AlertDialog
      open={pendingDeleteId !== null}
      onOpenChange={(open) => { if (!open && !isDeleting) setPendingDeleteId(null); }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eliminar entrada de bitácora</AlertDialogTitle>
          <AlertDialogDescription>
            ¿Estás seguro de que quieres eliminar esta entrada? Esta acción no se puede deshacer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isDeleting}
            onClick={() => void handleConfirmDelete()}
          >
            {isDeleting ? "Eliminando..." : "Eliminar"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
