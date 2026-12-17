import { useWorkAccess, useWorkMutation } from "./useWorkAccess";
import { AutorizacionesFileCell } from "./AutorizacionesFileCell";
import { useState, useCallback, useMemo, useId } from "react";
import { Link } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { appRoutes } from "@/lib/deepLinks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ChevronUp,
  ChevronDown,
  Plus,
  MoreHorizontal,
  Download,
  Trash2,
  ExternalLink,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { StatusDot, ResponsableSelector } from "./PermisosYLegalTab";
import ContractFormModal, { type ContractModalInitialData } from "@/components/modals/ContractFormModal";
import type { ContractSummary } from "../../../convex/estimacionRules";

interface EnrichedContractRow extends ContractModalInitialData {
  _id: Id<"subcontratistas">;
  proyecto: Id<"desarrollos">;
  status_manual?: string;
  presupuesto_storage_id?: Id<"_storage">;
  presupuesto_uploaded_at?: number;
  presupuesto_url?: string | null;
  contrato_storage_id?: Id<"_storage">;
  contrato_uploaded_at?: number;
  contrato_url?: string | null;
  summary: ContractSummary;
  estimacionesCount: number;
  pendingEstimacionesCount: number;
  ordenesCambioCount: number;
  pendingOrdenesCambioCount: number;
  partida?: {
    _id: Id<"partidas">;
    nombre: string;
    presupuesto_original: number;
    presupuesto_aprobado: number;
    pagado: number;
  } | null;
}

const contractColumns =
  "lg:grid-cols-[2.25rem_minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)_auto] lg:gap-x-3";
const statusTarget =
  "relative after:absolute after:-inset-3.5 lg:after:-inset-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const fieldLabel = "mb-1 block text-xs font-medium text-muted-foreground lg:sr-only";

function formatFileDate(timestamp?: number): string {
  if (!timestamp) return "";
  const d = new Date(timestamp);
  return `Subido el ${d.getDate()} de ${d.toLocaleString("es-MX", { month: "long" })} del ${d.getFullYear()}`;
}

function formatCurrencyMXN(amount?: number): string {
  if (amount === undefined || amount === null) return "$0.00";
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(amount);
}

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
  return (
    <AutorizacionesFileCell
      nombre={nombre}
      uploadedAt={uploadedAt}
      url={url}
      onUpload={onUpload}
      onDelete={onDelete}
      uploading={uploading}
      placeholder={placeholder}
      documentLabel={documentLabel}
      parentType={parentType}
      parentId={parentId}
      formatDateLabel={formatFileDate}
      containerClassName="max-lg:[&_button]:min-h-11"
      nameClassName="min-w-0 truncate font-medium"
    />
  );
}

function RowActionMenu({
  sub,
  proyectoId,
  onEdit,
  onDelete,
}: {
  sub: EnrichedContractRow;
  proyectoId: string;
  onEdit: () => void;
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
          aria-label={`Acciones de ${sub.nombre || "contrato"}`}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52" align="end">
        <DropdownMenuItem asChild>
          <Link
            to={appRoutes.contrato(proyectoId, sub._id)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Abrir ficha del contrato
          </Link>
        </DropdownMenuItem>
        {canManage && (
          <DropdownMenuItem onClick={onEdit} className="flex items-center gap-2 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" />
            Editar términos
          </DropdownMenuItem>
        )}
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
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!canManage}
          className="text-destructive focus:text-destructive focus:bg-danger-muted cursor-pointer"
          onClick={onDelete}
        >
          <Trash2 className="w-3.5 h-3.5" />
          Eliminar contrato
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SubcontratistaTableRow({
  sub,
  proyectoId,
  onToggleStatus,
  onEdit,
  onDelete,
  onUploadPresupuesto,
  onUploadContrato,
  onDeletePresupuesto,
  onDeleteContrato,
  uploadingField,
}: {
  sub: EnrichedContractRow;
  proyectoId: string;
  onToggleStatus: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onUploadPresupuesto: (file: File) => void;
  onUploadContrato: (file: File) => void;
  onDeletePresupuesto: () => void;
  onDeleteContrato: () => void;
  uploadingField: "presupuesto" | "contrato" | null;
}) {
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const rowId = useId();
  const documentsId = rowId + "-documentos";
  const pctEst = Math.min(100, Math.max(0, sub.summary.porcentajeEstimado));

  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-y-2 rounded-sm border border-border bg-card p-3 lg:items-start lg:gap-y-2",
        contractColumns,
      )}
    >
      <div className="col-start-1 row-start-1 flex h-11 w-11 items-center justify-center lg:h-9 lg:w-9">
        <StatusDot
          status={sub.status_manual}
          className={statusTarget}
          onToggle={onToggleStatus}
        />
      </div>

      {/* Contractor + Contract code + terms summary */}
      <div className="col-start-2 row-start-1 min-w-0 pr-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {sub.numero_contrato && (
            <Badge variant="outline" className="rounded-none text-2xs font-mono">
              {sub.numero_contrato}
            </Badge>
          )}
          <Link
            to={appRoutes.contrato(proyectoId, sub._id)}
            data-viewer-readonly-allow="true"
            className="min-w-0 truncate text-sm font-medium text-foreground hover:underline"
          >
            {sub.nombre}
          </Link>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>
            {sub.tipo_documento === "orden_trabajo" ? "OT" : "Contrato"} · IVA{" "}
            {sub.summary.ivaPorcentaje}%
          </span>
          {sub.summary.effectiveAmortizacionPct > 0 && (
            <span>· Ant. {sub.summary.effectiveAmortizacionPct.toFixed(1)}%</span>
          )}
          {sub.summary.fondoGarantiaPct > 0 && (
            <span>· FG {sub.summary.fondoGarantiaPct}%</span>
          )}
          {sub.pendingEstimacionesCount > 0 && (
            <Badge className="rounded-none bg-warning-muted text-warning text-2xs">
              {sub.pendingEstimacionesCount} est. por revisar
            </Badge>
          )}
        </div>
      </div>

      {/* Partida */}
      <div className="col-span-2 col-start-1 row-start-2 min-w-0 pl-1 pr-1.5 lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:p-0">
        <span className={fieldLabel}>Partida</span>
        <p className="truncate text-sm text-foreground">
          {sub.partida?.nombre || sub.partida_nombre || "Sin partida"}
        </p>
        {sub.partida?.presupuesto_aprobado ? (
          <p className="text-2xs text-muted-foreground tabular-nums">
            Presup. {formatCurrencyMXN(sub.partida.presupuesto_aprobado)}
          </p>
        ) : null}
      </div>

      {/* Financial summary */}
      <div className="col-span-full row-start-3 min-w-0 space-y-1.5 border-t border-border pt-2 lg:col-span-1 lg:col-start-6 lg:row-start-1 lg:border-t-0 lg:pt-0">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">Contratado s/IVA</span>
          <span className="font-medium text-foreground tabular-nums">
            {formatCurrencyMXN(sub.summary.montoVigente)}
          </span>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-2xs text-muted-foreground tabular-nums">
            <span>Est. {formatCurrencyMXN(sub.summary.estimadoAcumulado)}</span>
            <span>{sub.summary.porcentajeEstimado.toFixed(1)}%</span>
          </div>
          <Progress value={pctEst} className="h-1.5 bg-muted [&>div]:bg-foreground" />
        </div>
        <div className="flex flex-wrap justify-between gap-x-3 text-2xs text-muted-foreground tabular-nums">
          <span>Ant. pend: {formatCurrencyMXN(sub.summary.anticipoPorAmortizar)}</span>
          <span>FG: {formatCurrencyMXN(sub.summary.fgRetenido)}</span>
          <span>Pagado c/IVA: {formatCurrencyMXN(sub.summary.pagadoTotalConIva)}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="col-start-3 row-start-1 flex items-center gap-1 lg:col-start-7">
        <Button
          asChild
          variant="outline"
          size="sm"
          className="hidden h-9 rounded-none text-xs sm:inline-flex"
        >
          <Link to={appRoutes.contrato(proyectoId, sub._id)} data-viewer-readonly-allow="true">
            Ver contrato
          </Link>
        </Button>
        <RowActionMenu
          sub={sub}
          proyectoId={proyectoId}
          onEdit={onEdit}
          onDelete={onDelete}
        />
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
          documentsOpen ? "grid" : "hidden",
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

export default function PresupuestosContratosTab({ proyectoId }: { proyectoId: string }) {
  const canManage = useWorkAccess();
  const [expanded, setExpanded] = useState(true);
  const sectionId = useId();
  const [uploadingSubId, setUploadingSubId] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<"presupuesto" | "contrato" | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<ContractModalInitialData | null>(null);

  const proyecto = useQuery(
    api.desarrollos.getById,
    proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const contractsSummary = useQuery(
    api.subcontratistas.getContractsSummaryByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const allUsers = useQuery(api.autorizaciones_obra.getAllUsers, canManage ? {} : "skip");
  const secciones = useQuery(
    api.autorizaciones_obra.getByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const sectionHeader = useMemo(
    () => secciones?.find((s) => s.seccion === "contratos_subcontratistas"),
    [secciones],
  );

  const updateSub = useWorkMutation(api.subcontratistas.updateSubcontratista);
  const deleteSub = useWorkMutation(api.subcontratistas.deleteSubcontratista);
  const attachPresupuesto = useMutation(api.subcontratistas.attachPresupuesto);
  const attachContrato = useMutation(api.subcontratistas.attachContrato);
  const removePresupuesto = useWorkMutation(api.subcontratistas.removePresupuesto);
  const removeContrato = useWorkMutation(api.subcontratistas.removeContrato);
  const generateUploadUrl = useMutation(api.subcontratistas.generateContractDocumentUploadUrl);
  const ensureSeccion = useWorkMutation(api.autorizaciones_obra.ensureSeccion);
  const updateStatus = useWorkMutation(api.autorizaciones_obra.updateStatus);
  const updateResponsable = useWorkMutation(api.autorizaciones_obra.updateResponsable);

  const subs = (contractsSummary?.contracts || []) as EnrichedContractRow[];
  const users = allUsers || [];

  const totalSubs = subs.length;
  const assignedSubs = subs.filter((s) => s.status_manual === "activo").length;
  const pendingContratos = subs.filter(
    (s) => s.presupuesto_storage_id && !s.contrato_storage_id,
  ).length;
  const totalContratado = subs.reduce((sum, s) => sum + s.summary.montoVigente, 0);
  const totalEstimado = subs.reduce((sum, s) => sum + s.summary.estimadoAcumulado, 0);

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
    } catch {
      toast.error("Error al actualizar estado");
    }
  }, [ensureSectionHeader, sectionHeader, updateStatus]);

  const handleUpdateSectionResponsable = useCallback(
    async (userId: Id<"users"> | undefined) => {
      try {
        const id = await ensureSectionHeader();
        await updateResponsable({ id, responsable_id: userId });
      } catch {
        toast.error("Error al asignar responsable");
      }
    },
    [ensureSectionHeader, updateResponsable],
  );

  const handleToggleRowStatus = useCallback(
    async (sub: EnrichedContractRow) => {
      try {
        await updateSub({
          id: sub._id,
          status_manual: sub.status_manual === "activo" ? "inactivo" : "activo",
        });
      } catch {
        toast.error("Error al actualizar estado del contrato");
      }
    },
    [updateSub],
  );

  const handleDeleteSubcontratista = useCallback(
    async (id: Id<"subcontratistas">) => {
      try {
        await deleteSub({ id });
        toast.success("Contrato eliminado");
        setConfirmDeleteId(null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Error al eliminar contrato");
      }
    },
    [deleteSub],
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
      } catch {
        toast.error("Error al eliminar documento");
      }
    },
    [removePresupuesto, removeContrato],
  );

  const handleUploadFile = useCallback(
    async (subId: Id<"subcontratistas">, file: File, field: "presupuesto" | "contrato") => {
      setUploadingSubId(subId);
      setUploadingField(field);
      try {
        const uploadUrl = await generateUploadUrl({ id: subId });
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
      } catch {
        toast.error("Error al subir documento");
      } finally {
        setUploadingSubId(null);
        setUploadingField(null);
      }
    },
    [generateUploadUrl, attachPresupuesto, attachContrato],
  );

  return (
    <div className="space-y-3 pt-4 text-left text-foreground sm:pt-6">
      <p className="text-sm text-muted-foreground">
        Control financiero, formalización de contratos y seguimiento de estimaciones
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
                className="min-h-11 w-full justify-between gap-3 whitespace-normal py-1 pr-2 text-left text-base leading-snug text-foreground"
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
                aria-label="Nuevo contrato"
                onClick={() => {
                  setEditingContract(null);
                  setContractModalOpen(true);
                }}
              >
                <Plus aria-hidden="true" />
                Nuevo contrato
              </Button>
            )}
          </div>

          {totalSubs > 0 && (
            <div className="col-span-full space-y-2 border-t border-border px-1 pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                <span className="text-muted-foreground">
                  <span className="tabular-nums text-foreground">
                    {assignedSubs} de {totalSubs}
                  </span>{" "}
                  contratos activos · Contratado{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatCurrencyMXN(totalContratado)}
                  </span>{" "}
                  · Estimado{" "}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatCurrencyMXN(totalEstimado)}
                  </span>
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
                aria-label="Contratos activos"
                aria-valuetext={`${assignedSubs} de ${totalSubs} contratos activos`}
              />
            </div>
          )}
        </div>

        <div id={sectionId} hidden={!expanded}>
          {expanded && (
            <div className="space-y-2 border-t border-border bg-muted/30 p-2 sm:p-4">
              <div
                className={cn(
                  "hidden px-3 pb-1 text-xs font-medium text-muted-foreground lg:grid",
                  contractColumns,
                )}
              >
                <span className="text-center">Estado</span>
                <span>Contratista / Contrato</span>
                <span>Partida</span>
                <span>Presupuesto</span>
                <span>Contrato firmado</span>
                <span>Avance y control</span>
                <span />
              </div>

              {subs.map((sub) => (
                <div key={sub._id}>
                  <SubcontratistaTableRow
                    sub={sub}
                    proyectoId={proyectoId}
                    onToggleStatus={() => handleToggleRowStatus(sub)}
                    onEdit={() => {
                      setEditingContract(sub);
                      setContractModalOpen(true);
                    }}
                    onDelete={() => setConfirmDeleteId(sub._id)}
                    onUploadPresupuesto={(file) =>
                      handleUploadFile(sub._id, file, "presupuesto")
                    }
                    onUploadContrato={(file) => handleUploadFile(sub._id, file, "contrato")}
                    onDeletePresupuesto={() => handleDeleteFile(sub._id, "presupuesto")}
                    onDeleteContrato={() => handleDeleteFile(sub._id, "contrato")}
                    uploadingField={uploadingSubId === sub._id ? uploadingField : null}
                  />
                  {confirmDeleteId === sub._id && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border border-danger-border bg-danger-muted px-4 py-2 text-sm">
                      <span className="text-danger">
                        ¿Eliminar a {sub.nombre || "este contrato"}?
                      </span>
                      <button
                        type="button"
                        disabled={!canManage}
                        className="text-danger font-medium hover:underline"
                        onClick={() => handleDeleteSubcontratista(sub._id)}
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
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
                  {contractsSummary === undefined
                    ? "Cargando contratos…"
                    : "No hay contratos registrados"}
                </div>
              )}

              {canManage && (
                <Button
                  type="button"
                  variant="quiet"
                  size="sm"
                  className="min-h-11 w-full justify-start border border-dashed border-border-strong text-sm"
                  onClick={() => {
                    setEditingContract(null);
                    setContractModalOpen(true);
                  }}
                >
                  <Plus aria-hidden="true" />
                  Nuevo contrato
                </Button>
              )}
            </div>
          )}
        </div>
      </section>

      <ContractFormModal
        open={contractModalOpen}
        onOpenChange={setContractModalOpen}
        proyectoId={proyectoId as Id<"desarrollos">}
        projectName={proyecto?.nombre}
        initialContract={editingContract}
      />
    </div>
  );
}
