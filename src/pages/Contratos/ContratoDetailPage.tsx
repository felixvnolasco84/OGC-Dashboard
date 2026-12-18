import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import ContractFormModal from "@/components/modals/ContractFormModal";
import EstimacionReviewDialog from "@/components/modals/EstimacionReviewDialog";
import EstimacionPaymentDialog from "@/components/modals/EstimacionPaymentDialog";
import RequisicionModal from "@/components/modals/RequisicionModal";
import { AutorizacionesFileCell } from "@/pages/AutorizacionesObra/AutorizacionesFileCell";
import { useRequisicionModal } from "@/hooks/nueva-requisicion-modal";
import { useTransactionDetailsModal } from "@/hooks/transaction-details-modal";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { parseEnumParam } from "@/lib/deepLinks";
import { appRoutes } from "@/lib/deepLinks";
import { DOCUMENT_UPLOAD_RULE, uploadFileToConvexStorage } from "@/lib/attachments";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { isRequisicionApproved } from "../../../convex/requisicionStateRules";

const CONTRACT_TABS = ["estimaciones", "pagos", "ordenes", "documentos"] as const;
const OC_FILTERS = ["todas", "pendiente", "aprobada", "rechazada"] as const;

const sectionTab =
  "min-h-11 whitespace-normal rounded-none border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-4";

export default function ContratoDetailPage() {
  const { proyectoId, contratoId } = useParams<{
    proyectoId: string;
    contratoId: string;
  }>();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const activeTab = parseEnumParam(searchParams.get("tab"), CONTRACT_TABS, "estimaciones");

  const currentUser = useQuery(api.users.getCurrentUser);
  const proyecto = useQuery(
    api.desarrollos.getById,
    proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const detail = useQuery(
    api.subcontratistas.getContractDetail,
    contratoId ? { id: contratoId as Id<"subcontratistas"> } : "skip",
  );

  const requisicionModal = useRequisicionModal();
  const openTransactionDetails = useTransactionDetailsModal((s) => s.onOpen);

  const generateDocUrl = useMutation(api.subcontratistas.generateContractDocumentUploadUrl);
  const attachPresupuesto = useMutation(api.subcontratistas.attachPresupuesto);
  const attachContrato = useMutation(api.subcontratistas.attachContrato);
  const attachCatalogo = useMutation(api.subcontratistas.attachCatalogo);
  const removePresupuesto = useMutation(api.subcontratistas.removePresupuesto);
  const removeContrato = useMutation(api.subcontratistas.removeContrato);
  const removeCatalogo = useMutation(api.subcontratistas.removeCatalogo);

  const generateOcUploadUrl = useMutation(api.requisiciones.generateOrdenCambioUploadUrl);
  const createOrdenCambio = useMutation(api.requisiciones.createOrdenCambio);
  const reviewOrdenCambio = useMutation(api.requisiciones.reviewOrdenCambio);
  const deleteOrdenCambio = useMutation(api.requisiciones.deleteOrdenCambio);

  const [editOpen, setEditOpen] = useState(false);
  const [reviewReqId, setReviewReqId] = useState<Id<"requisiciones"> | null>(null);
  const [reviewMode, setReviewMode] = useState<"review" | "adjust_amortizacion">("review");
  const [paymentReqId, setPaymentReqId] = useState<Id<"requisiciones"> | null>(null);

  const [ocFilter, setOcFilter] = useState<(typeof OC_FILTERS)[number]>("todas");
  const [newOcOpen, setNewOcOpen] = useState(false);
  const [ocTitulo, setOcTitulo] = useState("");
  const [ocDesc, setOcDesc] = useState("");
  const [ocTipoSign, setOcTipoSign] = useState<"aditiva" | "deductiva">("aditiva");
  const [ocMonto, setOcMonto] = useState(0);
  const [ocFile, setOcFile] = useState<File | null>(null);
  const [isSavingOc, setIsSavingOc] = useState(false);

  const [rejectOcId, setRejectOcId] = useState<Id<"contrato_ordenes_cambio"> | null>(null);
  const [rejectOcNota, setRejectOcNota] = useState("");
  const [busyOcId, setBusyOcId] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  const [previewState, setPreviewState] = useState<{
    open: boolean;
    items: PreviewDocumentItem[];
    index: number;
  }>({ open: false, items: [], index: 0 });

  const isAdmin = currentUser?.role === "admin";
  const isContractor = currentUser?.role === "contratista";
  const returnPath = isContractor ? appRoutes.requisiciones(proyectoId!) : appRoutes.control(proyectoId!, { autorizaciones: "presupuestos" });
  const returnLabel = isContractor ? "Requisiciones" : "Presupuestos y contratos";
  const isReviewUser = currentUser?.role === "admin" || currentUser?.role === "finance";
  const canCreateEstimacion =
    currentUser?.role === "admin" ||
    currentUser?.role === "user" ||
    currentUser?.role === "contratista";
  const canCreateOc = currentUser?.role === "admin" || currentUser?.role === "user";

  const filteredOrdenes = useMemo(() => {
    if (!detail?.ordenesCambio) return [];
    if (ocFilter === "todas") return detail.ordenesCambio;
    return detail.ordenesCambio.filter((oc) => oc.status === ocFilter);
  }, [detail?.ordenesCambio, ocFilter]);

  const allEstimationDocs = useMemo(() => {
    if (!detail?.estimaciones) return [];
    return detail.estimaciones.flatMap((est) =>
      est.documentos.map((doc) => ({
        ...doc,
        estimacionCodigo: est.estimacion?.codigo ?? est.folio ?? "",
        estimacionFecha: est.fecha_solicitud,
      })),
    );
  }, [detail?.estimaciones]);

  if (detail === undefined || !proyecto) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-card">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (detail === null || detail.contract.proyecto !== proyectoId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-card p-6 text-center">
        <p className="text-base font-medium text-foreground">No se encontró el contrato</p>
        <Button asChild variant="outline" className="rounded-none">
          <Link to={returnPath}>
            Volver a {returnLabel.toLowerCase()}
          </Link>
        </Button>
      </div>
    );
  }

  const { contract, partida, summary, estimaciones, ordenesCambio, transacciones } = detail;
  const pctEst = Math.min(100, Math.max(0, summary.porcentajeEstimado));
  const canEstimateContract = Boolean(contract.partida_id && (contract.monto ?? 0) > 0);

  const handleUploadContractDoc = async (
    file: File,
    field: "presupuesto" | "contrato" | "catalogo",
  ) => {
    setUploadingField(field);
    try {
      const { storageId, contentType } = await uploadFileToConvexStorage(
        file,
        () => generateDocUrl({ id: contract._id }),
        DOCUMENT_UPLOAD_RULE,
      );
      const args = {
        id: contract._id,
        storage_id: storageId,
        nombre: file.name,
        size: file.size,
        type: contentType,
      };
      if (field === "presupuesto") await attachPresupuesto(args);
      else if (field === "contrato") await attachContrato(args);
      else await attachCatalogo(args);
      toast.success("Documento actualizado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al subir documento");
    } finally {
      setUploadingField(null);
    }
  };

  const handleCreateOc = async () => {
    if (!ocTitulo.trim()) {
      toast.error("Indica el título de la orden de cambio.");
      return;
    }
    if (!Number.isFinite(ocMonto) || ocMonto <= 0) {
      toast.error("Ingresa un monto sin IVA mayor a cero.");
      return;
    }
    setIsSavingOc(true);
    try {
      let docMeta:
        | {
            documento_storage_id: Id<"_storage">;
            documento_nombre: string;
            documento_size: number;
            documento_type: string;
          }
        | undefined;
      if (ocFile) {
        const uploaded = await uploadFileToConvexStorage(
          ocFile,
          () => generateOcUploadUrl({ subcontratista_id: contract._id }),
          DOCUMENT_UPLOAD_RULE,
        );
        docMeta = {
          documento_storage_id: uploaded.storageId,
          documento_nombre: ocFile.name,
          documento_size: ocFile.size,
          documento_type: uploaded.contentType,
        };
      }
      await createOrdenCambio({
        subcontratista_id: contract._id,
        titulo: ocTitulo.trim(),
        descripcion: ocDesc.trim() || undefined,
        monto_sin_iva: ocTipoSign === "deductiva" ? -ocMonto : ocMonto,
        ...docMeta,
      });
      toast.success("Orden de cambio registrada");
      setNewOcOpen(false);
      setOcTitulo("");
      setOcDesc("");
      setOcMonto(0);
      setOcTipoSign("aditiva");
      setOcFile(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo crear la orden de cambio.");
    } finally {
      setIsSavingOc(false);
    }
  };

  const handleApproveOc = async (id: Id<"contrato_ordenes_cambio">) => {
    setBusyOcId(id);
    try {
      await reviewOrdenCambio({ id, status: "aprobada" });
      toast.success("Orden de cambio aprobada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al aprobar");
    } finally {
      setBusyOcId(null);
    }
  };

  const handleRejectOc = async () => {
    if (!rejectOcId || !rejectOcNota.trim()) {
      toast.error("Indica el motivo del rechazo.");
      return;
    }
    setBusyOcId(rejectOcId);
    try {
      await reviewOrdenCambio({
        id: rejectOcId,
        status: "rechazada",
        nota_revision: rejectOcNota.trim(),
      });
      toast.success("Orden de cambio rechazada");
      setRejectOcId(null);
      setRejectOcNota("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al rechazar");
    } finally {
      setBusyOcId(null);
    }
  };

  const openDocumentPreview = (items: PreviewDocumentItem[], index: number) => {
    setPreviewState({ open: true, items, index });
  };

  const pendingOcCount = ordenesCambio.filter((oc) => oc.status === "pendiente").length;

  return (
    <div className="min-h-screen bg-card text-left text-foreground">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 xl:px-10">
        {/* Top navigation + actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Link
              to={returnPath}
              data-viewer-readonly-allow="true"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {proyecto.nombre} · {returnLabel}
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="rounded-none font-mono text-xs">
                {contract.numero_contrato || "CTO"}
              </Badge>
              <Badge variant="secondary" className="rounded-none text-xs">
                {contract.tipo_documento === "orden_trabajo" ? "Orden de trabajo" : "Contrato"}
              </Badge>
              {partida && (
                <Badge variant="outline" className="rounded-none text-xs">
                  {partida.nombre}
                </Badge>
              )}
            </div>
            <h1 className="text-2xl font-medium tracking-tight text-foreground">
              {contract.nombre}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOpen(true)}
                className="h-10 rounded-none"
              >
                <Pencil className="mr-1.5 h-4 w-4" />
                Editar términos
              </Button>
            )}
            {canCreateEstimacion && (
              <Button
                type="button"
                disabled={!canEstimateContract}
                onClick={() =>
                  requisicionModal.onOpen(
                    {
                      projectId: proyectoId as Id<"desarrollos">,
                      initialTipo: "estimacion",
                      initialContratoId: contract._id,
                    },
                    "create",
                  )
                }
                className="h-10 rounded-none"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Nueva estimación
              </Button>
            )}
          </div>
        </div>

        {!canEstimateContract && (
          <div className="border border-warning-border bg-warning-muted px-4 py-3 text-xs text-warning">
            Este contrato requiere una partida vinculada y monto sin IVA mayor a cero antes de levantar estimaciones. Usa <strong>Editar términos</strong> para formalizarlo.
          </div>
        )}

        {/* Hero Financial Summary + Carátula Acumulada (Buildpeer-inspired) */}
        <section className="grid gap-6 border border-border bg-card p-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
          {/* Left: Contracted amount, progress & terms */}
          <div className="flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-2xs uppercase tracking-wider text-muted-foreground">
                    Total contratado s/IVA
                  </p>
                  <p className="mt-1 text-2xl font-medium tabular-nums text-foreground">
                    {formatCurrency(summary.montoVigente)}
                  </p>
                  <p className="mt-0.5 text-2xs text-muted-foreground tabular-nums">
                    Original {formatCurrency(summary.montoOriginal)}
                    {summary.ordenesCambioAprobadas !== 0 && (
                      <>
                        {" · OC "}
                        <span
                          className={
                            summary.ordenesCambioAprobadas > 0 ? "text-warning" : "text-success"
                          }
                        >
                          {summary.ordenesCambioAprobadas > 0 ? "+" : ""}
                          {formatCurrency(summary.ordenesCambioAprobadas)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div>
                  <p className="text-2xs uppercase tracking-wider text-muted-foreground">
                    Estimado acumulado
                  </p>
                  <p className="mt-1 text-xl font-medium tabular-nums text-foreground">
                    {formatCurrency(summary.estimadoAcumulado)}
                  </p>
                  <p className="mt-0.5 text-2xs text-muted-foreground tabular-nums">
                    {summary.porcentajeEstimado.toFixed(2)}% del contrato
                  </p>
                </div>

                <div>
                  <p className="text-2xs uppercase tracking-wider text-muted-foreground">
                    Por estimar
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-xl font-medium tabular-nums",
                      summary.saldoPorEstimar < 0 ? "text-danger" : "text-foreground",
                    )}
                  >
                    {formatCurrency(summary.saldoPorEstimar)}
                  </p>
                  <p className="mt-0.5 text-2xs text-muted-foreground tabular-nums">
                    Total c/IVA {formatCurrency(summary.totalConIva)}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Progress value={pctEst} className="h-2 bg-muted [&>div]:bg-foreground" />
                <div className="flex flex-wrap justify-between gap-2 text-2xs text-muted-foreground tabular-nums">
                  <span>
                    Anticipo por amortizar:{" "}
                    <strong className="text-foreground">
                      {formatCurrency(summary.anticipoPorAmortizar)}
                    </strong>
                  </span>
                  <span>
                    FG retenido:{" "}
                    <strong className="text-foreground">
                      {formatCurrency(summary.fgRetenido)}
                    </strong>
                  </span>
                  <span>
                    Pagado c/IVA:{" "}
                    <strong className="text-foreground">
                      {formatCurrency(summary.pagadoTotalConIva)} (
                      {summary.porcentajePagado.toFixed(1)}%)
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">Vigencia</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {contract.fecha_inicio || contract.fecha_termino
                    ? `${contract.fecha_inicio || "—"} a ${contract.fecha_termino || "—"}`
                    : "Sin definir"}
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">
                  Período estimación
                </dt>
                <dd className="mt-1 font-medium capitalize text-foreground">
                  {(contract.periodo_estimacion || "quincenal").replace("_", " ")}
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">Anticipo</dt>
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {summary.effectiveAmortizacionPct.toFixed(2)}% (
                  {formatCurrency(summary.anticipoBase)})
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">
                  Fondo de garantía
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {summary.fondoGarantiaPct}%
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">IVA</dt>
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {summary.ivaPorcentaje === 0 ? "Exento (0%)" : `${summary.ivaPorcentaje}%`}
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-muted-foreground">
                  Presupuesto partida
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {partida ? formatCurrency(partida.presupuesto_aprobado) : "—"}
                </dd>
              </div>
            </dl>
          </div>

          {/* Right: Carátula Acumulada */}
          <div className="border border-border bg-muted/20 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Carátula acumulada (en sistema)
              </p>
              {estimaciones[0]?.estimacion && (
                <Badge variant="outline" className="rounded-none text-2xs">
                  Última: {estimaciones[0].estimacion.codigo}
                </Badge>
              )}
            </div>

            <div className="divide-y divide-border text-xs">
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">Estimado autorizado (sin IVA)</span>
                <span className="font-medium tabular-nums">
                  {formatCurrency(summary.estimadoAutorizadoSistema)}
                </span>
              </div>
              {summary.anticipoAutorizadoSistema > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">+ Anticipo autorizado (sin IVA)</span>
                  <span className="tabular-nums">
                    {formatCurrency(summary.anticipoAutorizadoSistema)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">− Amortización acumulada</span>
                <span className="tabular-nums">
                  −{formatCurrency(summary.amortizacionSistema)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">− Fondo de garantía retenido</span>
                <span className="tabular-nums">−{formatCurrency(summary.fgRetenidoSistema)}</span>
              </div>
              {summary.fgDevueltoSistema > 0 && (
                <div className="flex justify-between py-2 text-success">
                  <span>+ Devolución fondo de garantía</span>
                  <span className="tabular-nums">
                    +{formatCurrency(summary.fgDevueltoSistema)}
                  </span>
                </div>
              )}
              {summary.deductivasAcumuladas > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">− Deductivas aplicadas</span>
                  <span className="tabular-nums">
                    −{formatCurrency(summary.deductivasAcumuladas)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">+ IVA acumulado</span>
                <span className="tabular-nums">{formatCurrency(summary.ivaAutorizadoAcumulado)}</span>
              </div>
              {summary.retencionIvaSistema > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">− Retención IVA</span>
                  <span className="tabular-nums">
                    −{formatCurrency(summary.retencionIvaSistema)}
                  </span>
                </div>
              )}
              {summary.retencionIsrSistema > 0 && (
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">− Retención ISR</span>
                  <span className="tabular-nums">
                    −{formatCurrency(summary.retencionIsrSistema)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2 font-medium text-foreground">
                <span>Total autorizado</span>
                <span className="tabular-nums">
                  {formatCurrency(summary.totalAutorizadoSistemaConIva)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">Pagado en sistema</span>
                <span className="tabular-nums text-success">
                  ({formatCurrency(summary.pagadoSistemaConIva)})
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between border-t-2 border-foreground pt-3">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Por pagar
              </span>
              <span className="text-xl font-semibold tabular-nums text-foreground">
                {formatCurrency(summary.porPagar)}
              </span>
            </div>
          </div>
        </section>

        {/* 4 Tabs: Estimaciones | Pagos y Facturas | Órdenes de cambio | Documentos */}
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            const next = parseEnumParam(value, CONTRACT_TABS, "estimaciones");
            updateParams(
              { tab: next === "estimaciones" ? null : next },
              { replace: true },
            );
          }}
        >
          <TabsList
            data-viewer-readonly-allow="true"
            className="flex h-auto w-full flex-wrap justify-start rounded-none border-b border-border bg-transparent p-0"
          >
            <TabsTrigger value="estimaciones" data-viewer-readonly-allow="true" className={sectionTab}>
              Estimaciones ({estimaciones.length})
            </TabsTrigger>
            <TabsTrigger value="pagos" data-viewer-readonly-allow="true" className={sectionTab}>
              Pagos y facturas ({transacciones.length})
            </TabsTrigger>
            <TabsTrigger value="ordenes" data-viewer-readonly-allow="true" className={sectionTab}>
              Órdenes de cambio ({ordenesCambio.length})
              {pendingOcCount > 0 && (
                <Badge className="ml-1.5 rounded-none bg-warning-muted text-warning text-2xs">
                  {pendingOcCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="documentos" data-viewer-readonly-allow="true" className={sectionTab}>
              Documentos
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Estimaciones */}
          <TabsContent value="estimaciones" className="pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <p className="text-xs text-muted-foreground">
                {contract.tiene_estimaciones_previas || summary.estimacionesPreviasCount > 0
                  ? `Incluye ${summary.estimacionesPreviasCount} estimación(es) previa(s) de carga inicial por ${formatCurrency(summary.estimadoPrevioSinIva)}.`
                  : "Todas las estimaciones ligadas a este contrato."}
              </p>
              {canCreateEstimacion && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!canEstimateContract}
                  onClick={() =>
                    requisicionModal.onOpen(
                      {
                        projectId: proyectoId as Id<"desarrollos">,
                        initialTipo: "estimacion",
                        initialContratoId: contract._id,
                      },
                      "create",
                    )
                  }
                  className="rounded-none"
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Nueva estimación
                </Button>
              )}
            </div>

            {estimaciones.length === 0 ? (
              <div className="border border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">
                Aún no hay estimaciones registradas para este contrato.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border">
                <Table className="w-full min-w-[54rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>No.</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Período</TableHead>
                      <TableHead className="text-right">Importe s/IVA</TableHead>
                      <TableHead className="text-right">Amort.</TableHead>
                      <TableHead className="text-right">FG</TableHead>
                      <TableHead className="text-right">Neto c/IVA</TableHead>
                      <TableHead>Estatus</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {estimaciones.map((req) => {
                      const est = req.estimacion;
                      if (!est) return null;
                      const approved = isRequisicionApproved(req);
                      const isPartialPaid =
                        req.status !== "Pagado" && (req.pagado_estimacion ?? 0) > 0;
                      return (
                        <TableRow key={req._id}>
                          <TableCell className="font-mono text-xs font-medium">
                            <button
                              type="button"
                              data-viewer-readonly-allow="true"
                              className="hover:underline"
                              onClick={() =>
                                requisicionModal.onOpen(
                                  {
                                    projectId: proyectoId as Id<"desarrollos">,
                                    requisicionId: req._id,
                                  },
                                  "view",
                                )
                              }
                            >
                              {est.codigo}
                            </button>
                          </TableCell>
                          <TableCell className="capitalize text-xs">{est.tipo}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {est.periodo_inicio && est.periodo_fin
                              ? `${est.periodo_inicio} – ${est.periodo_fin}`
                              : req.fecha_solicitud}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {formatCurrency(est.importe_bruto_sin_iva)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                            {est.amortizacion_monto > 0
                              ? formatCurrency(est.amortizacion_monto)
                              : "—"}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                            {est.fondo_garantia_monto > 0
                              ? formatCurrency(est.fondo_garantia_monto)
                              : est.devolucion_fg_monto
                                ? `+${formatCurrency(est.devolucion_fg_monto)}`
                                : "—"}
                          </TableCell>
                          <TableCell className="text-right text-xs font-medium tabular-nums">
                            {formatCurrency(est.neto_a_pagar)}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "rounded-none text-2xs",
                                  req.status === "Cancelado"
                                    ? "border-danger-border bg-danger-muted text-danger"
                                    : req.status === "Pagado"
                                      ? "border-success-border bg-success-muted text-success"
                                      : req.status_revision === "Rechazada"
                                        ? "border-danger-border bg-danger-muted text-danger"
                                        : approved
                                          ? est.neto_a_pagar <= 0
                                            ? "border-success-border bg-success-muted text-success"
                                            : "border-warning-border bg-warning-muted text-warning"
                                          : "border-border bg-muted text-muted-foreground",
                                )}
                              >
                                {req.status === "Cancelado"
                                  ? "Cancelada"
                                  : req.status === "Pagado"
                                    ? req.tiene_factura
                                      ? "Pagada · factura ✓"
                                      : "Pagada"
                                    : isPartialPaid
                                      ? "Pago parcial"
                                      : req.status_revision === "Rechazada"
                                        ? "Rechazada"
                                        : approved
                                          ? est.neto_a_pagar <= 0
                                            ? "Aplicada"
                                            : "Autorizada · por pagar"
                                          : "Por revisar"}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                data-viewer-readonly-allow="true"
                                onClick={() =>
                                  requisicionModal.onOpen(
                                    {
                                      projectId: proyectoId as Id<"desarrollos">,
                                      requisicionId: req._id,
                                    },
                                    "view",
                                  )
                                }
                                className="h-8 rounded-none px-2 text-xs"
                              >
                                Ver
                              </Button>
                              {isReviewUser &&
                                req.status !== "Cancelado" &&
                                req.status_revision === "Pendiente de revisión" && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setReviewMode("review");
                                    setReviewReqId(req._id);
                                  }}
                                  className="h-8 rounded-none px-2 text-xs"
                                >
                                  Revisar
                                </Button>
                              )}
                              {isReviewUser &&
                                approved &&
                                req.status !== "Pagado" &&
                                req.status !== "Cancelado" &&
                                est.neto_a_pagar > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => setPaymentReqId(req._id)}
                                  className="h-8 rounded-none px-2 text-xs"
                                >
                                  Registrar pago
                                </Button>
                              )}
                              {req.pagos_vinculados[0] && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  data-viewer-readonly-allow="true"
                                  onClick={() =>
                                    openTransactionDetails(req.pagos_vinculados[0]._id)
                                  }
                                  className="h-8 rounded-none px-2 text-xs"
                                >
                                  {req.pagos_vinculados.length > 1
                                    ? `Pagos (${req.pagos_vinculados.length})`
                                    : "Pago"}
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* TAB 2: Pagos y Facturas */}
          <TabsContent value="pagos" className="pt-4">
            {transacciones.length === 0 ? (
              <div className="border border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">
                No hay pagos registrados vinculados a estimaciones de este contrato.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border">
                <Table className="w-full min-w-[46rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Estimación</TableHead>
                      <TableHead>Concepto / Método</TableHead>
                      <TableHead>Factura y Comprobante</TableHead>
                      <TableHead className="text-right">Monto pagado</TableHead>
                      <TableHead className="text-right">Detalle</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transacciones.map((tx) => {
                      const previewItems: PreviewDocumentItem[] = tx.documentos.map((d) => ({
                        id: d._id,
                        name: d.nombre,
                        url: d.url,
                        mimeType: d.mime_type,
                        type: d.type,
                        size: d.size,
                      }));
                      return (
                        <TableRow key={tx._id}>
                          <TableCell className="text-xs">{tx.fecha}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {tx.estimacion_codigo || "Directo"}
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium text-foreground">
                              {tx.concepto_adicional || tx.categoria || "Pago"}
                            </p>
                            <p className="text-muted-foreground capitalize">
                              {tx.tipo_pago}
                              {tx.codigo_referencia ? ` · Ref. ${tx.codigo_referencia}` : ""}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="flex flex-wrap gap-1.5">
                              {tx.documentos.map((doc, idx) => (
                                <button
                                  key={doc._id}
                                  type="button"
                                  data-viewer-readonly-allow="true"
                                  onClick={() => openDocumentPreview(previewItems, idx)}
                                  className="inline-flex items-center gap-1 border border-border bg-muted/40 px-2 py-1 text-2xs hover:bg-muted"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span className="max-w-[140px] truncate">{doc.nombre}</span>
                                </button>
                              ))}
                              {tx.documentos.length === 0 && tx.factura && (
                                <Badge variant="outline" className="rounded-none text-2xs">
                                  <Receipt className="mr-1 h-3 w-3" />
                                  {tx.factura}
                                </Badge>
                              )}
                              {tx.documentos.length === 0 && !tx.factura && (
                                <span className="text-muted-foreground">Sin factura adjunta</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right text-xs font-medium tabular-nums">
                            {formatCurrency(tx.monto_total, tx.moneda)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-viewer-readonly-allow="true"
                              onClick={() => openTransactionDetails(tx._id)}
                              className="h-8 rounded-none px-2 text-xs"
                            >
                              <ExternalLink className="mr-1 h-3 w-3" />
                              Ver transacción
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* TAB 3: Órdenes de Cambio */}
          <TabsContent value="ordenes" className="space-y-4 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "todas", label: "Todas" },
                    { id: "pendiente", label: "Por autorizar" },
                    { id: "aprobada", label: "Aprobadas" },
                    { id: "rechazada", label: "Rechazadas" },
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    variant={ocFilter === item.id ? "default" : "outline"}
                    size="sm"
                    data-viewer-readonly-allow="true"
                    onClick={() => setOcFilter(item.id)}
                    className="h-8 rounded-none text-xs"
                  >
                    {item.label}
                  </Button>
                ))}
              </div>

              {canCreateOc && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setNewOcOpen(true)}
                  className="rounded-none"
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Nueva orden de cambio
                </Button>
              )}
            </div>

            {filteredOrdenes.length === 0 ? (
              <div className="border border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">
                No hay órdenes de cambio en esta vista.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border">
                <Table className="w-full min-w-[44rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Folio</TableHead>
                      <TableHead>Concepto</TableHead>
                      <TableHead>Soporte</TableHead>
                      <TableHead>Estatus</TableHead>
                      <TableHead className="text-right">Monto s/IVA</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredOrdenes.map((oc) => (
                      <TableRow key={oc._id}>
                        <TableCell className="font-mono text-xs font-medium">
                          {oc.codigo}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium text-foreground">{oc.titulo}</p>
                          {oc.descripcion && (
                            <p className="text-muted-foreground">{oc.descripcion}</p>
                          )}
                          {oc.nota_revision && (
                            <p className="mt-0.5 text-warning">Nota: {oc.nota_revision}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {oc.documento_url ? (
                            <a
                              href={oc.documento_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-foreground hover:underline"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {oc.documento_nombre || "Archivo"}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-none text-2xs capitalize",
                              oc.status === "aprobada"
                                ? "border-success-border bg-success-muted text-success"
                                : oc.status === "rechazada"
                                  ? "border-danger-border bg-danger-muted text-danger"
                                  : "border-warning-border bg-warning-muted text-warning",
                            )}
                          >
                            {oc.status === "pendiente" ? "Por autorizar" : oc.status}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right text-xs font-medium tabular-nums",
                            oc.monto_sin_iva >= 0 ? "text-warning" : "text-success",
                          )}
                        >
                          {oc.monto_sin_iva >= 0 ? "+" : ""}
                          {formatCurrency(oc.monto_sin_iva)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {isReviewUser && oc.status === "pendiente" && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={busyOcId === oc._id}
                                  onClick={() => handleApproveOc(oc._id)}
                                  className="h-8 rounded-none px-2 text-xs"
                                >
                                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                  Aprobar
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={busyOcId === oc._id}
                                  onClick={() => {
                                    setRejectOcId(oc._id);
                                    setRejectOcNota("");
                                  }}
                                  className="h-8 rounded-none border-danger-border px-2 text-xs text-danger"
                                >
                                  <XCircle className="mr-1 h-3.5 w-3.5" />
                                  Rechazar
                                </Button>
                              </>
                            )}
                            {isAdmin && oc.status !== "aprobada" && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={async () => {
                                  try {
                                    await deleteOrdenCambio({ id: oc._id });
                                    toast.success("Orden de cambio eliminada");
                                  } catch (error) {
                                    toast.error(
                                      error instanceof Error
                                        ? error.message
                                        : "No se pudo eliminar la orden de cambio.",
                                    );
                                  }
                                }}
                                className="h-8 w-8 rounded-none text-destructive"
                                aria-label="Eliminar orden de cambio"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* TAB 4: Documentos */}
          <TabsContent value="documentos" className="space-y-6 pt-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="border border-border p-4">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Presupuesto ligado</p>
                <AutorizacionesFileCell
                  nombre={contract.presupuesto_nombre}
                  uploadedAt={contract.presupuesto_uploaded_at}
                  url={contract.presupuesto_url}
                  onUpload={(f) => handleUploadContractDoc(f, "presupuesto")}
                  onDelete={
                    isAdmin && contract.presupuesto_nombre
                      ? async () => {
                          try {
                            await removePresupuesto({ id: contract._id });
                            toast.success("Presupuesto eliminado");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "No se pudo eliminar.");
                          }
                        }
                      : undefined
                  }
                  uploading={uploadingField === "presupuesto"}
                  documentLabel="Presupuesto"
                  parentType="subcontratista_presupuesto"
                  parentId={contract._id}
                  formatDateLabel={(ts) =>
                    ts ? new Date(ts).toLocaleDateString("es-MX") : ""
                  }
                />
              </div>

              <div className="border border-border p-4">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Contrato firmado</p>
                <AutorizacionesFileCell
                  nombre={contract.contrato_nombre}
                  uploadedAt={contract.contrato_uploaded_at}
                  url={contract.contrato_url}
                  onUpload={(f) => handleUploadContractDoc(f, "contrato")}
                  onDelete={
                    isAdmin && contract.contrato_nombre
                      ? async () => {
                          try {
                            await removeContrato({ id: contract._id });
                            toast.success("Contrato eliminado");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "No se pudo eliminar.");
                          }
                        }
                      : undefined
                  }
                  uploading={uploadingField === "contrato"}
                  documentLabel="Contrato"
                  parentType="subcontratista_contrato"
                  parentId={contract._id}
                  formatDateLabel={(ts) =>
                    ts ? new Date(ts).toLocaleDateString("es-MX") : ""
                  }
                />
              </div>

              <div className="border border-border p-4">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Catálogo de conceptos (Excel · Fase 2)
                </p>
                <AutorizacionesFileCell
                  nombre={contract.catalogo_nombre}
                  uploadedAt={contract.catalogo_uploaded_at}
                  url={contract.catalogo_url}
                  onUpload={(f) => handleUploadContractDoc(f, "catalogo")}
                  onDelete={
                    isAdmin && contract.catalogo_nombre
                      ? async () => {
                          try {
                            await removeCatalogo({ id: contract._id });
                            toast.success("Catálogo eliminado");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "No se pudo eliminar.");
                          }
                        }
                      : undefined
                  }
                  uploading={uploadingField === "catalogo"}
                  documentLabel="Catálogo de conceptos"
                  parentType="subcontratista_catalogo"
                  parentId={contract._id}
                  formatDateLabel={(ts) =>
                    ts ? new Date(ts).toLocaleDateString("es-MX") : ""
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Soportes de estimaciones (Excel, generadores, fotos)
              </h3>
              {allEstimationDocs.length === 0 ? (
                <p className="border border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                  No hay archivos adjuntos en estimaciones todavía.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {allEstimationDocs.map((doc) => (
                    <a
                      key={doc._id}
                      href={doc.url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 border border-border p-3 text-xs hover:bg-muted/40"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {doc.categoria === "estimacion_excel" ? (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{doc.nombre}</p>
                          <p className="text-2xs text-muted-foreground">
                            {doc.estimacionCodigo} · {doc.estimacionFecha}
                          </p>
                        </div>
                      </div>
                      <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Nueva Orden de Cambio Dialog */}
      <Dialog open={newOcOpen} onOpenChange={(next) => !isSavingOc && setNewOcOpen(next)}>
        <DialogContent data-square-modal="" className="max-w-lg rounded-none bg-card">
          <DialogHeader className="text-left">
            <DialogTitle>Nueva orden de cambio</DialogTitle>
            <DialogDescription>
              Ajuste contractual al monto de {contract.nombre}. Queda pendiente hasta su aprobación por Control o Finanzas.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-left">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOcTipoSign("aditiva")}
                className={cn(
                  "rounded-none",
                  ocTipoSign === "aditiva" && "border-warning-border bg-warning-muted text-warning",
                )}
              >
                + Aditiva (incremento)
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOcTipoSign("deductiva")}
                className={cn(
                  "rounded-none",
                  ocTipoSign === "deductiva" && "border-success-border bg-success-muted text-success",
                )}
              >
                − Deductiva (reducción)
              </Button>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Título / concepto *</Label>
              <Input
                value={ocTitulo}
                onChange={(e) => setOcTitulo(e.target.value)}
                placeholder="Ej. Reubicación de salidas por cambio de layout"
                className="rounded-none"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Monto sin IVA *</Label>
              <MoneyInput value={ocMonto} onChange={setOcMonto} className="rounded-none" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Descripción / justificación</Label>
              <Textarea
                value={ocDesc}
                onChange={(e) => setOcDesc(e.target.value)}
                className="min-h-16 rounded-none"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Soporte (opcional)</Label>
              <label className="flex h-10 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{ocFile?.name || "Adjuntar archivo (PDF, Excel, foto)"}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept={DOCUMENT_UPLOAD_RULE.accept}
                  onChange={(e) => setOcFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setNewOcOpen(false)}
              disabled={isSavingOc}
              className="rounded-none"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleCreateOc}
              disabled={isSavingOc}
              className="rounded-none"
            >
              {isSavingOc && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Registrar orden de cambio
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject OC Dialog */}
      <Dialog open={Boolean(rejectOcId)} onOpenChange={(next) => !next && setRejectOcId(null)}>
        <DialogContent data-square-modal="" className="max-w-md rounded-none bg-card">
          <DialogHeader className="text-left">
            <DialogTitle>Rechazar orden de cambio</DialogTitle>
            <DialogDescription>Indica el motivo del rechazo.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectOcNota}
            onChange={(e) => setRejectOcNota(e.target.value)}
            placeholder="Motivo del rechazo..."
            className="min-h-20 rounded-none"
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectOcId(null)}
              className="rounded-none"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleRejectOc}
              className="rounded-none bg-danger text-on-color hover:bg-danger"
            >
              Confirmar rechazo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ContractFormModal
        open={editOpen}
        onOpenChange={setEditOpen}
        proyectoId={proyectoId as Id<"desarrollos">}
        projectName={proyecto.nombre}
        initialContract={contract}
      />

      <EstimacionReviewDialog
        open={Boolean(reviewReqId)}
        onOpenChange={(next) => !next && setReviewReqId(null)}
        requisicionId={reviewReqId}
        mode={reviewMode}
      />

      <EstimacionPaymentDialog
        open={Boolean(paymentReqId)}
        onOpenChange={(next) => !next && setPaymentReqId(null)}
        requisicionId={paymentReqId}
      />

      <DocumentPreviewDialog
        open={previewState.open}
        onOpenChange={(open) => setPreviewState((curr) => ({ ...curr, open }))}
        items={previewState.items}
        initialIndex={previewState.index}
      />

      <RequisicionModal />
    </div>
  );
}
