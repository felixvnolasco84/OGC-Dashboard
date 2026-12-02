import { useWorkAccess, useWorkMutation } from "./useWorkAccess";
import { DocumentActions } from "./DocumentActions";
import { useState, useCallback, useRef, useMemo, useId } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import {
  ChevronUp,
  ChevronDown,
  FileText,
  Plus,
  Loader2,
  MoreHorizontal,
  Download,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { StatusDot, ResponsableSelector } from "./PermisosYLegalTab";

// ============================================================
// Types
// ============================================================

interface SubcontratistaRow {
  _id: Id<"subcontratistas">;
  proyecto: Id<"desarrollos">;
  nombre: string;
  partida_id?: Id<"partidas">;
  partida_nombre?: string;
  monto?: number;
  status_manual?: string;
  presupuesto_storage_id?: Id<"_storage">;
  presupuesto_nombre?: string;
  presupuesto_uploaded_at?: number;
  presupuesto_url?: string | null;
  contrato_storage_id?: Id<"_storage">;
  contrato_nombre?: string;
  contrato_uploaded_at?: number;
  contrato_url?: string | null;
}

interface PartidaNivel1 {
  _id: Id<"partidas">;
  nombre: string;
}

interface HistorialEntry {
  _id: string;
  documento_nombre: string;
  documento_type: string;
  documento_size: number;
  replaced_at: number;
  replaced_by_name?: string;
  url?: string | null;
}

const contractColumns = "lg:grid-cols-[2.25rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(5.5rem,0.8fr)_2.25rem] lg:gap-x-3";
const statusTarget = "relative after:absolute after:-inset-3.5 lg:after:-inset-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const fieldLabel = "mb-1 block text-xs font-medium text-muted-foreground lg:sr-only";

// ============================================================
// Helpers
// ============================================================

function formatFileDate(timestamp?: number): string {
  if (!timestamp) return "";
  const d = new Date(timestamp);
  return `Subido el ${d.getDate()} de ${d.toLocaleString("es-MX", { month: "long" })} del ${d.getFullYear()}`;
}

function formatCurrencyMXN(amount?: number): string {
  if (amount === undefined || amount === null) return "";
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(amount);
}

// ============================================================
// Sub-components
// ============================================================

/** File cell for presupuesto or contrato columns — with replace, delete & history */
function FileCell({
  nombre,
  uploadedAt,
  url,
  onUpload,
  onDelete,
  uploading,
  placeholder,
  documentLabel,
  parentType,
  parentId,
}: {
  nombre?: string;
  uploadedAt?: number;
  url?: string | null;
  onUpload: (file: File) => void;
  onDelete?: () => void;
  uploading: boolean;
  placeholder?: string;
  documentLabel: string;
  parentType: string;
  parentId: string;
}) {
  const canManage = useWorkAccess();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [showHistory, setShowHistory] = useState(false);

  const historial = useQuery(
    api.autorizaciones_obra.getHistorial,
    parentId ? { parent_type: parentType, parent_id: parentId } : "skip"
  );

  return (
    <div className="max-lg:[&_button]:min-h-11">
      <input
        disabled={!canManage || uploading}
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && canManage && !uploading) onUpload(f);
          if (fileInputRef.current) fileInputRef.current.value = "";
        }}
      />
      <input
        disabled={!canManage || uploading}
        ref={replaceInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && canManage && !uploading) onUpload(f);
          if (replaceInputRef.current) replaceInputRef.current.value = "";
        }}
      />
      {nombre ? (
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <a
              href={url || "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 max-w-full items-center gap-1.5 text-sm text-foreground hover:text-muted-foreground"
            >
              <FileText className="w-4 h-4 text-disabled-foreground shrink-0" />
              <span className="min-w-0 truncate font-medium">{nombre}</span>
            </a>
            <DocumentActions
              nombre={nombre}
              context={`${documentLabel}: ${nombre}`}
              uploading={uploading}
              onChooseFile={() => replaceInputRef.current?.click()}
              onDelete={onDelete}
              onToggleHistory={historial?.length ? () => setShowHistory((open) => !open) : undefined}
              historyOpen={showHistory}
            />
          </div>
          {uploadedAt && (
            <span className="mt-0.5 text-xs text-muted-foreground">
              {formatFileDate(uploadedAt)}
            </span>
          )}
          {showHistory && historial && historial.length > 0 && (
            <div className="mt-2 border border-border rounded p-2 bg-background">
              <div className="text-xs font-medium text-muted-foreground mb-1">Historial de archivos</div>
              {historial.map((h: HistorialEntry) => (
                <div key={h._id} className="flex flex-wrap items-center gap-2 py-1 text-xs text-muted-foreground">
                  <FileText className="w-3 h-3 shrink-0" />
                  <a
                    href={h.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline truncate max-w-[120px]"
                  >
                    {h.documento_nombre}
                  </a>
                  <span className="shrink-0 text-disabled-foreground">
                    {new Date(h.replaced_at).toLocaleDateString("es-MX")}
                  </span>
                  {h.replaced_by_name && (
                    <span className="shrink-0 text-disabled-foreground">por {h.replaced_by_name}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {!canManage && <span className="text-sm text-muted-foreground">{placeholder || "Por confirmar"}</span>}
          <DocumentActions
            context={documentLabel}
            uploading={uploading}
            onChooseFile={() => fileInputRef.current?.click()}
          />
        </div>
      )}
    </div>
  );
}

/** Row action menu (three dots) — using DropdownMenu */
function RowActionMenu({
  sub,
  onDelete,
}: {
  sub: SubcontratistaRow;
  onDelete: () => void;
}) {
  const canManage = useWorkAccess();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="quiet"
          size="icon"
          className="h-11 w-11 lg:h-9 lg:w-9"
          aria-label={`Acciones de ${sub.nombre || "subcontratista"}`}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-48" align="end">
        {sub.presupuesto_url && (
          <DropdownMenuItem asChild>
            <a
              href={sub.presupuesto_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar presupuesto
            </a>
          </DropdownMenuItem>
        )}
        {sub.contrato_url && (
          <DropdownMenuItem asChild>
            <a
              href={sub.contrato_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar contrato
            </a>
          </DropdownMenuItem>
        )}
        {(sub.presupuesto_url || sub.contrato_url) && <DropdownMenuSeparator />}
        <DropdownMenuItem
          disabled={!canManage}
          className="text-red-600 focus:text-red-600 focus:bg-red-50 cursor-pointer"
          onClick={onDelete}
        >
          <Trash2 className="w-3.5 h-3.5" />
          Eliminar subcontratista
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Single subcontratista row */
function SubcontratistaTableRow({
  sub,
  partidas,
  onUpdate,
  onDelete,
  onUploadPresupuesto,
  onUploadContrato,
  onDeletePresupuesto,
  onDeleteContrato,
  uploadingField,
}: {
  sub: SubcontratistaRow;
  partidas: PartidaNivel1[];
  onUpdate: (fields: Record<string, unknown>) => void;
  onDelete: () => void;
  onUploadPresupuesto: (file: File) => void;
  onUploadContrato: (file: File) => void;
  onDeletePresupuesto: () => void;
  onDeleteContrato: () => void;
  uploadingField: "presupuesto" | "contrato" | null;
}) {
  const canManage = useWorkAccess();
  const [editNombre, setEditNombre] = useState(sub.nombre);
  const [editMonto, setEditMonto] = useState<string | null>(null);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const rowId = useId();
  const documentsId = rowId + "-documentos";

  return (
    <div className={cn(
      "grid min-w-0 grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1fr)_auto] items-center gap-y-2 rounded-sm border border-border bg-card p-2 lg:items-start lg:gap-y-0 lg:px-3",
      contractColumns
    )}>
      <div className="col-start-1 row-start-1 flex h-11 w-11 items-center justify-center lg:h-9 lg:w-9">
        <StatusDot
          status={sub.status_manual}
          className={statusTarget}
          onToggle={() =>
            onUpdate({
              status_manual: sub.status_manual === "activo" ? "inactivo" : "activo",
            })
          }
        />
      </div>

      <Input
        disabled={!canManage}
        aria-label="Subcontratista"
        className="col-span-2 col-start-2 row-start-1 h-11 min-w-0 border-transparent px-1 font-semibold shadow-none hover:border-border-strong focus:border-border-strong disabled:opacity-100 lg:col-span-1 lg:h-9 lg:px-2"
        value={editNombre}
        onChange={(e) => setEditNombre(e.target.value)}
        onBlur={() => {
          if (editNombre !== sub.nombre && editNombre.trim()) {
            onUpdate({ nombre: editNombre.trim() });
          }
        }}
        placeholder="Nombre del subcontratista"
      />

      <div className="col-span-2 col-start-1 row-start-2 min-w-0 pl-1 pr-1.5 lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:p-0">
        <label htmlFor={rowId + "-partida"} className={fieldLabel}>Partida</label>
        <Select
          disabled={!canManage}
          value={sub.partida_id || ""}
          onValueChange={(val) => {
            const selected = partidas.find((p) => p._id === val);
            if (selected) {
              onUpdate({ partida_id: selected._id, partida_nombre: selected.nombre });
            }
          }}
        >
          <SelectTrigger
            id={rowId + "-partida"}
            className="h-11 gap-1 px-2 text-base shadow-none disabled:opacity-100 [&>svg]:shrink-0 lg:h-9 lg:border-transparent lg:text-sm lg:hover:border-border-strong"
          >
            <SelectValue placeholder="Sin partida">
              {sub.partida_nombre || "Sin partida"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {partidas.map((p) => (
              <SelectItem key={p._id} value={p._id}>
                {p.nombre}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="col-span-2 col-start-3 row-start-2 min-w-0 pl-1.5 pr-1 lg:col-span-1 lg:col-start-6 lg:row-start-1 lg:p-0">
        <label htmlFor={rowId + "-monto"} className={fieldLabel}>Monto</label>
        <Input
          id={rowId + "-monto"}
          inputMode="decimal"
          disabled={!canManage}
          className="h-11 px-2 text-right tabular-nums shadow-none disabled:opacity-100 lg:h-9 lg:border-transparent lg:hover:border-border-strong"
          value={editMonto ?? formatCurrencyMXN(sub.monto)}
          onChange={(e) => setEditMonto(e.target.value)}
          onBlur={() => {
            const num = parseFloat((editMonto ?? "").replace(/[^0-9.]/g, ""));
            if (!isNaN(num) && num !== sub.monto) {
              onUpdate({ monto: num });
            }
            setEditMonto(null);
          }}
          placeholder="$0.00"
        />
      </div>

      <div className="col-start-4 row-start-1 lg:col-start-7">
        <RowActionMenu sub={sub} onDelete={onDelete} />
      </div>

      <Button
        type="button"
        variant="quiet"
        size="sm"
        className="col-span-full h-11 justify-between border-t border-border px-1 text-sm lg:hidden"
        aria-expanded={documentsOpen}
        aria-controls={documentsId}
        onClick={() => setDocumentsOpen((open) => !open)}
      >
        {documentsOpen ? "Ocultar documentos" : "Ver documentos"}
        {documentsOpen ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
      </Button>

      <div
        id={documentsId}
        className={cn(
          "col-span-full min-w-0 gap-3 px-1 pb-1 sm:grid-cols-2 lg:contents",
          documentsOpen ? "grid" : "hidden"
        )}
      >
        <div className="min-w-0 rounded-sm bg-muted/40 p-2 lg:col-start-4 lg:row-start-1 lg:bg-transparent lg:p-0">
          <span className={fieldLabel}>Presupuesto</span>
          <FileCell
            nombre={sub.presupuesto_nombre}
            uploadedAt={sub.presupuesto_uploaded_at}
            url={sub.presupuesto_url}
            onUpload={onUploadPresupuesto}
            onDelete={sub.presupuesto_nombre ? onDeletePresupuesto : undefined}
            uploading={uploadingField === "presupuesto"}
            documentLabel="Presupuesto"
            parentType="subcontratista_presupuesto"
            parentId={sub._id}
          />
        </div>
        <div className="min-w-0 rounded-sm bg-muted/40 p-2 lg:col-start-5 lg:row-start-1 lg:bg-transparent lg:p-0">
          <span className={fieldLabel}>Contrato</span>
          <FileCell
            nombre={sub.contrato_nombre}
            uploadedAt={sub.contrato_uploaded_at}
            url={sub.contrato_url}
            onUpload={onUploadContrato}
            onDelete={sub.contrato_nombre ? onDeleteContrato : undefined}
            uploading={uploadingField === "contrato"}
            documentLabel="Contrato"
            parentType="subcontratista_contrato"
            parentId={sub._id}
          />
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Main Tab Component
// ============================================================

export default function PresupuestosContratosTab({ proyectoId }: { proyectoId: string }) {
  const canManage = useWorkAccess();
  const [expanded, setExpanded] = useState(false);
  const sectionId = useId();
  const [uploadingSubId, setUploadingSubId] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<"presupuesto" | "contrato" | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal state for adding new subcontratista
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalNombre, setModalNombre] = useState("");
  const [modalCgId, setModalCgId] = useState<string>("");
  const [modalNewCgName, setModalNewCgName] = useState("");
  const [modalCreating, setModalCreating] = useState(false);
  const [showNewCgInput, setShowNewCgInput] = useState(false);

  // Queries
  const subcontratistas = useQuery(
    api.subcontratistas.getByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );
  const contratistasGenerales = useQuery(
    api.subcontratistas.getContratistasGeneralesByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );
  const allUsers = useQuery(api.autorizaciones_obra.getAllUsers, canManage ? {} : "skip");
  const allPartidas = useQuery(
    api.partida.getByNivel,
    proyectoId ? { proyecto: proyectoId as Id<"desarrollos">, nivel: 1 } : "skip"
  );

  // Section header from autorizaciones_obra
  const secciones = useQuery(
    api.autorizaciones_obra.getByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );
  const sectionHeader = useMemo(() => {
    return secciones?.find((s) => s.seccion === "contratos_subcontratistas");
  }, [secciones]);

  // Mutations
  const createSub = useWorkMutation(api.subcontratistas.createSubcontratista);
  const updateSub = useWorkMutation(api.subcontratistas.updateSubcontratista);
  const deleteSub = useWorkMutation(api.subcontratistas.deleteSubcontratista);
  const attachPresupuesto = useWorkMutation(api.subcontratistas.attachPresupuesto);
  const attachContrato = useWorkMutation(api.subcontratistas.attachContrato);
  const removePresupuesto = useWorkMutation(api.subcontratistas.removePresupuesto);
  const removeContrato = useWorkMutation(api.subcontratistas.removeContrato);
  const generateUploadUrl = useWorkMutation(api.subcontratistas.generateUploadUrl);
  const createCg = useWorkMutation(api.subcontratistas.createContratistaGeneral);
  const ensureSeccion = useWorkMutation(api.autorizaciones_obra.ensureSeccion);
  const updateStatus = useWorkMutation(api.autorizaciones_obra.updateStatus);
  const updateResponsable = useWorkMutation(api.autorizaciones_obra.updateResponsable);

  // Derived data
  const subs = (subcontratistas || []) as SubcontratistaRow[];
  const cgs = contratistasGenerales || [];
  const users = allUsers || [];
  const partidas: PartidaNivel1[] = useMemo(() => {
    if (!allPartidas) return [];
    // Deduplicate by nombre (nivel 1 can have dups)
    const seen = new Set<string>();
    return allPartidas
      .filter((p) => {
        if (seen.has(p.nombre)) return false;
        seen.add(p.nombre);
        return true;
      })
      .map((p) => ({ _id: p._id, nombre: p.nombre }));
  }, [allPartidas]);

  // Progress bar calculations
  const totalSubs = subs.length;
  const assignedSubs = subs.filter((s) => s.status_manual === "activo").length;
  const pendingContratos = subs.filter(
    (s) => s.presupuesto_storage_id && !s.contrato_storage_id
  ).length;

  // ============================================================
  // Handlers
  // ============================================================

  const ensureSectionHeader = useCallback(async () => {
    if (sectionHeader) return sectionHeader._id;
    return await ensureSeccion({
      proyecto: proyectoId as Id<"desarrollos">,
      seccion: "contratos_subcontratistas",
    });
  }, [sectionHeader, ensureSeccion, proyectoId]);

  const handleToggleSectionStatus = useCallback(async () => {
    try {
      const id = await ensureSectionHeader();
      const current = sectionHeader?.status_manual;
      await updateStatus({
        id,
        status_manual: current === "activo" ? "inactivo" : "activo",
      });
    } catch (err) {
      console.error("Error updating section status:", err);
      toast.error("Error al actualizar estado");
    }
  }, [ensureSectionHeader, sectionHeader, updateStatus]);

  const handleUpdateSectionResponsable = useCallback(
    async (userId: Id<"users"> | undefined) => {
      try {
        const id = await ensureSectionHeader();
        await updateResponsable({ id, responsable_id: userId });
      } catch (err) {
        console.error("Error updating responsable:", err);
        toast.error("Error al asignar responsable");
      }
    },
    [ensureSectionHeader, updateResponsable]
  );

  const openAddModal = useCallback(() => {
    setModalNombre("");
    setModalCgId("");
    setModalNewCgName("");
    setShowNewCgInput(false);
    setShowAddModal(true);
  }, []);

  const handleModalCreate = useCallback(async () => {
    if (!proyectoId) return;
    setModalCreating(true);
    try {
      let cgId: Id<"contratistas_generales"> | undefined;

      // Create new CG if user chose to
      if (showNewCgInput && modalNewCgName.trim()) {
        cgId = await createCg({
          proyecto: proyectoId as Id<"desarrollos">,
          nombre: modalNewCgName.trim(),
        });
        toast.success(`Contratista general "${modalNewCgName.trim()}" creado`);
      } else if (modalCgId) {
        cgId = modalCgId as Id<"contratistas_generales">;
      }

      await createSub({
        proyecto: proyectoId as Id<"desarrollos">,
        nombre: modalNombre.trim(),
        contratista_general_id: cgId,
      });
      toast.success("Subcontratista creado");
      setShowAddModal(false);
    } catch (err) {
      console.error("Error creating subcontratista:", err);
      toast.error("Error al crear subcontratista");
    } finally {
      setModalCreating(false);
    }
  }, [proyectoId, modalNombre, modalCgId, showNewCgInput, modalNewCgName, createSub, createCg]);

  const handleUpdateSubcontratista = useCallback(
    async (id: Id<"subcontratistas">, fields: Record<string, unknown>) => {
      try {
        await updateSub({
          id,
          nombre: fields.nombre as string | undefined,
          partida_id: fields.partida_id as Id<"partidas"> | undefined,
          partida_nombre: fields.partida_nombre as string | undefined,
          monto: fields.monto as number | undefined,
          status_manual: fields.status_manual as string | undefined,
        });
      } catch (err) {
        console.error("Error updating subcontratista:", err);
        toast.error("Error al actualizar subcontratista");
      }
    },
    [updateSub]
  );

  const handleDeleteSubcontratista = useCallback(
    async (id: Id<"subcontratistas">) => {
      try {
        await deleteSub({ id });
        toast.success("Subcontratista eliminado");
        setConfirmDeleteId(null);
      } catch (err) {
        console.error("Error deleting subcontratista:", err);
        toast.error("Error al eliminar subcontratista");
      }
    },
    [deleteSub]
  );

  const handleDeleteFile = useCallback(
    async (subId: Id<"subcontratistas">, field: "presupuesto" | "contrato") => {
      try {
        if (field === "presupuesto") {
          await removePresupuesto({ id: subId });
        } else {
          await removeContrato({ id: subId });
        }
        toast.success("Documento eliminado");
      } catch (err) {
        console.error("Error removing file:", err);
        toast.error("Error al eliminar documento");
      }
    },
    [removePresupuesto, removeContrato]
  );

  const handleUploadFile = useCallback(
    async (
      subId: Id<"subcontratistas">,
      file: File,
      field: "presupuesto" | "contrato"
    ) => {
      setUploadingSubId(subId);
      setUploadingField(field);
      try {
        const uploadUrl = await generateUploadUrl();
        const result = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!result.ok) throw new Error("Failed to upload file");
        const { storageId } = await result.json();

        if (field === "presupuesto") {
          await attachPresupuesto({
            id: subId,
            storage_id: storageId,
            nombre: file.name,
            size: file.size,
            type: file.type,
          });
        } else {
          await attachContrato({
            id: subId,
            storage_id: storageId,
            nombre: file.name,
            size: file.size,
            type: file.type,
          });
        }
        toast.success("Documento adjuntado");
      } catch (err) {
        console.error("Error uploading file:", err);
        toast.error("Error al subir documento");
      } finally {
        setUploadingSubId(null);
        setUploadingField(null);
      }
    },
    [generateUploadUrl, attachPresupuesto, attachContrato]
  );

  // ============================================================
  // Render
  // ============================================================

  return (
    <div className="space-y-3 pt-4 text-left text-foreground sm:pt-6">
      <p className="text-sm text-muted-foreground">
        Control financiero y formalización con proveedores y subcontratistas
      </p>

      <section className="rounded-sm border border-border bg-card">
        <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6">
          <div className="flex items-center gap-1.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center">
              <StatusDot
                status={sectionHeader?.status_manual}
                onToggle={handleToggleSectionStatus}
                className={statusTarget}
              />
            </div>
            <h3 className="min-w-0 flex-1">
              <Button
                type="button"
                variant="quiet"
                size="bare"
                className="min-h-11 w-full justify-between gap-3 whitespace-normal py-1 pr-2 text-left text-base font-semibold leading-snug text-foreground"
                aria-expanded={expanded}
                aria-controls={sectionId}
                onClick={() => setExpanded((open) => !open)}
              >
                <span>Contratos firmados con subcontratistas principales</span>
                {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              </Button>
            </h3>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 lg:max-w-sm">
            <div className="min-w-0 max-w-full flex-1 break-words [&>button]:min-h-11 [&>button]:justify-start [&>button]:px-2">
              <ResponsableSelector
                currentId={sectionHeader?.responsable_id}
                currentName={sectionHeader?.responsable?.name}
                users={users}
                onSelect={handleUpdateSectionResponsable}
              />
            </div>
            {canManage && (
              <Button
                type="button"
                variant="choice"
                size="sm"
                className="h-11 gap-1.5 px-2.5 text-sm"
                aria-label="Agregar subcontratista"
                onClick={openAddModal}
              >
                <Plus aria-hidden="true" />
                Agregar
              </Button>
            )}
          </div>

          {totalSubs > 0 && (
            <div className="col-span-full space-y-2 border-t border-border px-1 pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                <span className="text-muted-foreground">
                  <span className="font-semibold tabular-nums text-foreground">
                    {assignedSubs} de {totalSubs}
                  </span>{" "}
                  contratistas asignados
                </span>
                {pendingContratos > 0 && (
                  <span className="text-warning">
                    {pendingContratos} contrato{pendingContratos > 1 ? "s" : ""} por firmar
                  </span>
                )}
              </div>
              <Progress
                value={(assignedSubs / totalSubs) * 100}
                className="h-1.5 bg-muted [&>div]:bg-success"
                aria-label="Contratistas asignados"
                aria-valuetext={assignedSubs + " de " + totalSubs + " contratistas asignados"}
              />
            </div>
          )}
        </div>

        <div id={sectionId} hidden={!expanded}>
          {expanded && (
            <div className="space-y-2 border-t border-border bg-muted/30 p-2 sm:p-4">
              <div className={cn("hidden px-3 pb-1 text-xs font-medium text-muted-foreground lg:grid", contractColumns)}>
                <span className="text-center">Estado</span>
                <span>Subcontratista</span>
                <span>Partida</span>
                <span>Presupuesto</span>
                <span>Contrato</span>
                <span className="pr-2 text-right">Monto</span>
                <span />
              </div>

              {/* Rows */}
              {subs.map((sub) => (
                <div key={sub._id}>
                  <SubcontratistaTableRow
                    sub={sub}
                    partidas={partidas}
                    onUpdate={(fields) =>
                      handleUpdateSubcontratista(sub._id, fields)
                    }
                    onDelete={() => setConfirmDeleteId(sub._id)}
                    onUploadPresupuesto={(file) =>
                      handleUploadFile(sub._id, file, "presupuesto")
                    }
                    onUploadContrato={(file) =>
                      handleUploadFile(sub._id, file, "contrato")
                    }
                    onDeletePresupuesto={() =>
                      handleDeleteFile(sub._id, "presupuesto")
                    }
                    onDeleteContrato={() =>
                      handleDeleteFile(sub._id, "contrato")
                    }
                    uploadingField={
                      uploadingSubId === sub._id ? uploadingField : null
                    }
                  />
                  {/* Delete confirmation */}
                  {confirmDeleteId === sub._id && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border border-red-100 bg-red-50 px-4 py-2 text-sm">
                      <span className="text-red-700">
                        ¿Eliminar a {sub.nombre || "este subcontratista"}?
                      </span>
                      <button
                        disabled={!canManage}
                        className="text-red-600 font-medium hover:text-red-800"
                        onClick={() => handleDeleteSubcontratista(sub._id)}
                      >
                        Confirmar
                      </button>
                      <button
                        className="text-muted-foreground hover:text-foreground"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {subs.length === 0 && (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  {subcontratistas === undefined ? "Cargando subcontratistas…" : "No hay subcontratistas registrados"}
                </div>
              )}

              {canManage && (
                <Button
                  type="button"
                  variant="quiet"
                  size="sm"
                  className="min-h-11 w-full justify-start border border-dashed border-border-strong text-sm"
                  onClick={openAddModal}
                >
                  <Plus aria-hidden="true" />
                  Agregar Subcontratista
                </Button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* =============== Add Subcontratista Modal =============== */}
      <Dialog open={canManage && showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Agregar Subcontratista</DialogTitle>
            <DialogDescription>
              Ingresa los datos del subcontratista y asócialo a un contratista general.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Nombre */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                Nombre del subcontratista
              </label>
              <Input
                disabled={!canManage}
                value={modalNombre}
                onChange={(e) => setModalNombre(e.target.value)}
                placeholder="Ej. Alberto Sánchez de Haro"
                className="text-sm"
              />
            </div>

            {/* Contratista General */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                Contratista General
              </label>
              {!showNewCgInput ? (
                <div className="space-y-2">
                  <Select
                    disabled={!canManage}
                    value={modalCgId}
                    onValueChange={(val) => setModalCgId(val)}
                  >
                    <SelectTrigger className="text-sm">
                      <SelectValue placeholder="Seleccionar contratista general">
                        {cgs.find((c) => c._id === modalCgId)?.nombre || "Seleccionar contratista general"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {cgs.map((cg) => (
                        <SelectItem key={cg._id} value={cg._id}>
                          {cg.nombre}
                        </SelectItem>
                      ))}
                      {cgs.length === 0 && (
                        <div className="px-2 py-1.5 text-xs text-disabled-foreground">
                          No hay contratistas generales
                        </div>
                      )}
                    </SelectContent>
                  </Select>
                  <button
                    disabled={!canManage}
                    type="button"
                    className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setShowNewCgInput(true);
                      setModalCgId("");
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Crear nuevo contratista general
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Input
                    disabled={!canManage}
                    value={modalNewCgName}
                    onChange={(e) => setModalNewCgName(e.target.value)}
                    placeholder="Nombre del nuevo contratista general"
                    className="text-sm"
                  />
                  <button
                    disabled={!canManage}
                    type="button"
                    className="text-sm text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setShowNewCgInput(false);
                      setModalNewCgName("");
                    }}
                  >
                    Seleccionar uno existente
                  </button>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <button
              type="button"
              className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
              onClick={() => setShowAddModal(false)}
              disabled={modalCreating}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="px-4 py-2 text-sm bg-inverse text-on-color hover:bg-inverse disabled:opacity-50 rounded-sm"
              onClick={handleModalCreate}
              disabled={!canManage || (modalCreating || (!modalNombre.trim()))}
            >
              {modalCreating ? (
                <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
              ) : null}
              Crear Subcontratista
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
