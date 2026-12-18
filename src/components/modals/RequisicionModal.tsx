import { Plus, Trash2, Upload, Loader2, Check, CalendarIcon, FileText, ExternalLink, Package, Clock, Eye, Download, MessageSquare } from "lucide-react";
import { useRequisicionModal, RequisicionItem, SubPartidaItem } from "../../hooks/nueva-requisicion-modal";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { appRoutes } from "@/lib/deepLinks";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import { useState, useRef, useEffect, useMemo, Fragment } from "react";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { hasRoleAccess, projectModuleRoles } from "@/lib/access-roles";
import {
  EstimacionFormSection,
  type ContractSummaryOption,
  type EstimacionFormState,
} from "./EstimacionFormSection";
import { calculateEstimacionBreakdown } from "../../../convex/estimacionRules";
import { DOCUMENT_UPLOAD_RULE, formatFileSize, uploadFileToConvexStorage, validateAttachmentFiles } from "@/lib/attachments";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Label } from "../ui/label";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Id } from "../../../convex/_generated/dataModel";
import { useUser } from "@clerk/clerk-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Progress } from "../ui/progress";
import { Separator } from "../ui/separator";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { buildRequestedRequisicionItems } from "@/lib/requisicion-draft";
import CommentThread, { type CommentExitGuard } from "@/components/comments/CommentThread";
import MentionText from "@/components/mentions/MentionText";
import type { MentionableUser } from "@/components/mentions/mentionTypes";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { es } from "date-fns/locale";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "../ui/sheet";

export default function RequisicionModal() {
  const { user } = useUser();
  const {
    isOpen,
    onClose,
    context,
    mode,
    tipo,
    selectedPartida,
    items,
    proveedor_id,
    fecha_entrega,
    descripcion,
    status,
    solicitante_nombre,
    fecha_solicitud,
    setTipo,
    setSelectedPartida,
    // setProveedorId,
    setFechaEntrega,
    setDescripcion,
    setStatus,
    prefillForm,
    addItem,
    removeItem,
    updateItem,
    addSubPartida,
    removeSubPartida,
    updateSubPartida,
  } = useRequisicionModal();

  const createRequisicion = useMutation(api.requisiciones.create);
  const updateRequisicion = useMutation(api.requisiciones.update);
  const createEstimacion = useMutation(api.requisiciones.createEstimacion);
  const updateEstimacion = useMutation(api.requisiciones.updateEstimacion);
  const addDocument = useMutation(api.requisiciones.addDocument);
  const deleteDocument = useMutation(api.requisiciones.deleteDocument);
  const generateUploadUrl = useMutation(api.requisiciones.generateUploadUrl);
  const markNotificationsRead = useMutation(api.requisicion_history.markRequisicionNotificationsRead);
  const addComment = useMutation(api.requisiciones.addComment);
  const editComment = useMutation(api.requisiciones.editComment);
  const deleteComment = useMutation(api.requisiciones.deleteComment);
  const online = useConvexConnectionState().isWebSocketConnected;
  const currentUser = useQuery(api.users.getCurrentUser);

  // Fetch requisicion data for edit/view modes
  const requisicionData = useQuery(
    api.requisiciones.getById,
    context?.requisicionId ? { id: context.requisicionId } : "skip"
  );
  const hasCommentsTab =
    (mode === "view" || mode === "edit") && Boolean(context?.requisicionId);
  const commentsQuery = useQuery(
    api.requisiciones.getComments,
    hasCommentsTab && context?.requisicionId
      ? { requisicion_id: context.requisicionId }
      : "skip",
  );
  const mentionableUsers = useQuery(
    api.mentions.getMentionableUsers,
    hasCommentsTab && context?.requisicionId
      ? { requisicion_id: context.requisicionId }
      : "skip",
  ) as MentionableUser[] | undefined;
  const [activeTab, setActiveTab] = useState<"detail" | "comments">("detail");
  const commentExitGuardRef: CommentExitGuard = useRef(null);
  const runWithCommentExitGuard = (action: () => void) => {
    if (commentExitGuardRef.current) commentExitGuardRef.current(action);
    else action();
  };
  useEffect(() => {
    if (!isOpen) setActiveTab("detail");
  }, [isOpen, context?.requisicionId]);
  const lastReadId = useRef<string | null>(null);
  useEffect(() => {
    const id = isOpen && (mode === "view" || mode === "edit") ? requisicionData?._id : undefined;
    if (!id || lastReadId.current === id) return;
    lastReadId.current = id;
    void markNotificationsRead({ requisicion_id: id }).catch(() => { lastReadId.current = null; });
  }, [isOpen, mode, requisicionData?._id, markNotificationsRead]);
  useEffect(() => { if (!isOpen) lastReadId.current = null; }, [isOpen]);

  // Fetch partidas (nivel 1) for the project
  const partidas = useQuery(
    api.partida.getByNivel,
    context?.projectId ? { proyecto: context.projectId, nivel: 1 } : "skip"
  );

  // Fetch all partidas for cascading selects
  const allPartidas = useQuery(
    api.partida.getByProject,
    context?.projectId ? { projectId: context.projectId } : "skip"
  );

  // Track the current item being edited for sub-partida query
  const [currentFamiliaForSubPartidas, setCurrentFamiliaForSubPartidas] = useState<{ partida: string; familia: string } | null>(null);

  // Fetch sub-partidas dynamically based on selected partida and familia
  const subPartidasQuery = useQuery(
    api.partida.getDistinctSubPartidasByFamilia,
    currentFamiliaForSubPartidas && context?.projectId
      ? {
        partidaNombre: currentFamiliaForSubPartidas.partida,
        familia: currentFamiliaForSubPartidas.familia,
        projectId: context.projectId,
      }
      : "skip"
  );

  // Fetch proveedores
  // const proveedores = useQuery(api.proveedores.getAll);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [isUploadingDocument, setIsUploadingDocument] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [documentToDelete, setDocumentToDelete] = useState<Id<"requisicion_documentos"> | null>(null);
  const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const previewItems = useMemo<PreviewDocumentItem[]>(
    () =>
      (requisicionData?.documentos || []).map((doc) => ({
        id: doc._id,
        name: doc.nombre,
        url: doc.url,
        mimeType: doc.type,
        size: doc.size,
        subtitle: doc.categoria === "nota_remision" ? "Nota de remisión" : undefined,
      })),
    [requisicionData?.documentos],
  );

  // Fetch contratos when creating/editing an estimation
  const contractsSummary = useQuery(
    api.subcontratistas.getContractsSummaryByProyecto,
    isOpen && tipo === "estimacion" && context?.projectId
      ? { proyecto_id: context.projectId }
      : "skip",
  );

  const [estimacionState, setEstimacionState] = useState<EstimacionFormState>({
    partidaId: "",
    subcontratistaId: "",
    estimacionTipo: "avance",
    periodoInicio: "",
    periodoFin: "",
    importeBruto: 0,
    deductivasMonto: 0,
    deductivasConcepto: "",
    liberarFg: true,
    excelFile: null,
    soporteFiles: [],
  });

  const patchEstimacionState = (patch: Partial<EstimacionFormState>) => {
    setEstimacionState((prev) => ({ ...prev, ...patch }));
  };

  // Prefill form when creating or when initialContratoId matches summary
  useEffect(() => {
    if (mode === "create" && isOpen) {
      const matched = context?.initialContratoId
        ? contractsSummary?.contracts.find((c) => c._id === context.initialContratoId)
        : undefined;
      setEstimacionState({
        partidaId: matched?.partida_id ?? "",
        subcontratistaId: context?.initialContratoId ?? "",
        estimacionTipo: "avance",
        periodoInicio: "",
        periodoFin: "",
        importeBruto: 0,
        deductivasMonto: 0,
        deductivasConcepto: "",
        liberarFg: true,
        excelFile: null,
        soporteFiles: [],
      });
    }
  }, [mode, isOpen, context?.initialContratoId]);

  useEffect(() => {
    if (mode !== "create" || !isOpen || !context?.initialContratoId || !contractsSummary) return;
    const matched = contractsSummary.contracts.find((c) => c._id === context.initialContratoId);
    if (matched?.partida_id) {
      setEstimacionState((prev) =>
        prev.subcontratistaId === matched._id && !prev.partidaId
          ? { ...prev, partidaId: matched.partida_id ?? "" }
          : prev,
      );
    }
  }, [mode, isOpen, context?.initialContratoId, contractsSummary]);

  useEffect(() => {
    if ((mode === "edit" || mode === "view") && requisicionData) {
      if (requisicionData.tipo === "estimacion" && requisicionData.estimacion) {
        prefillForm({
          tipo: "estimacion",
          selectedPartida: {
            id: requisicionData.partida_id || "",
            nombre: requisicionData.partida?.nombre || requisicionData.contrato?.partida_nombre || "",
          },
          items: [
            {
              id: "est-1",
              familia: "",
              subPartidas: [{ id: "sp-1", sub_partida: "", cantidad: 0, unidad: "" }],
            },
          ],
          proveedor_id: requisicionData.proveedor_id || "",
          fecha_entrega: "",
          descripcion: requisicionData.descripcion || "",
          status: requisicionData.status,
          solicitante_nombre: requisicionData.solicitante_nombre,
          fecha_solicitud: requisicionData.fecha_solicitud,
        });
        setEstimacionState({
          partidaId: requisicionData.partida_id || "",
          subcontratistaId: requisicionData.subcontratista_id || "",
          estimacionTipo: requisicionData.estimacion.tipo,
          periodoInicio: requisicionData.estimacion.periodo_inicio || "",
          periodoFin: requisicionData.estimacion.periodo_fin || "",
          importeBruto: requisicionData.estimacion.importe_bruto_sin_iva,
          deductivasMonto: requisicionData.estimacion.deductivas_monto,
          deductivasConcepto: requisicionData.estimacion.deductivas_concepto || "",
          liberarFg: (requisicionData.estimacion.devolucion_fg_monto ?? 0) > 0,
          excelFile: null,
          soporteFiles: [],
        });
        return;
      }
      if (!allPartidas) return;
      // Extract partida from first item (all items share same partida)
      const firstItem = requisicionData.items[0];
      const partida = firstItem?.partida;
      const partidaNombre = (partida?.nivel === 1 ? partida.nombre : partida?.partida_nombre || partida?.nombre) || "";
      const partidaRecord = partidas?.find(p => p.nombre === partidaNombre);

      // Group items by familia into nested structure
      const familiaGroups: Record<string, RequisicionItem> = {};

      requisicionData.items.forEach((item) => {
        if (!familiaGroups[item.familia]) {
          familiaGroups[item.familia] = {
            id: `familia-${item.familia}-${Date.now()}`,
            familia: item.familia,
            subPartidas: [],
            partida_id: item.partida_id,
          };
        }
        familiaGroups[item.familia].subPartidas.push({
          id: item._id,
          sub_partida: item.sub_partida || "",
          cantidad: item.cantidad,
          unidad: item.unidad,
          monto: item.monto,
          partida_id: item.partida_id,
        });
      });

      const mappedItems: RequisicionItem[] = Object.values(familiaGroups);
      const defaultItem: RequisicionItem = {
        id: "1",
        familia: "",
        subPartidas: [{ id: "sp-1", sub_partida: "", cantidad: 0, unidad: "" }],
      };

      prefillForm({
        tipo: requisicionData.tipo as "material" | "equipo" | "estimacion",
        selectedPartida: { id: partidaRecord?._id || "", nombre: partidaNombre },
        items: mappedItems.length > 0 ? mappedItems : [defaultItem],
        proveedor_id: requisicionData.proveedor_id || "",
        fecha_entrega: requisicionData.fecha_entrega || "",
        descripcion: requisicionData.descripcion || "",
        status: requisicionData.status,
        solicitante_nombre: requisicionData.solicitante_nombre,
        fecha_solicitud: requisicionData.fecha_solicitud,
      });
    }
  }, [mode, requisicionData, allPartidas, partidas, prefillForm]);

  // Parse date string (DD/MM/YYYY) to Date object
  const parseDate = (dateStr: string): Date | undefined => {
    try {
      const parts = dateStr.split("/");
      if (parts.length === 3) {
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const year = parseInt(parts[2], 10);
        return new Date(year, month, day);
      }
      return undefined;
    } catch {
      return undefined;
    }
  };

  // Format Date to DD/MM/YYYY string
  const formatDateToString = (date: Date): string => {
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // Get unique familias for a given partida
  const getFamiliasForPartida = (partidaNombre: string) => {
    if (!allPartidas) return [];
    return allPartidas
      .filter(p => p.nivel === 2 && p.partida_nombre === partidaNombre)
      .map(p => p.familia)
      .filter((v, i, a) => a.indexOf(v) === i);
  };

  // Get sub-partidas for a given partida + familia
  const getSubPartidasForFamilia = (partidaNombre: string, familia: string) => {
    if (!allPartidas) return [];
    const subPartidas = allPartidas.filter(
      p => p.nivel === 3 && p.partida_nombre === partidaNombre && p.familia === familia
    );

    return Array.from(
      new Map(subPartidas.map((subPartida) => [subPartida.sub_partida, subPartida])).values()
    );
  };

  const createBlankSubPartida = (): SubPartidaItem => ({
    id: Date.now().toString() + Math.random(),
    sub_partida: "",
    cantidad: 0,
    unidad: "",
  });

  const createSubPartidaFromBudget = (
    subPartida: ReturnType<typeof getSubPartidasForFamilia>[number],
    index: number
  ): SubPartidaItem => {
    const cantidad = subPartida.cantidad || 0;
    const precioUnitario = subPartida.precio_unitario;
    const hasValidPrice = precioUnitario !== undefined && precioUnitario > 0;

    return {
      id: `${subPartida._id}-${Date.now()}-${index}`,
      sub_partida: subPartida.sub_partida,
      cantidad,
      unidad: subPartida.unidad || "",
      partida_id: subPartida._id,
      presupuesto_aprobado: subPartida.presupuesto_aprobado,
      pagado: subPartida.pagado,
      por_gastar: subPartida.por_gastar ?? (subPartida.presupuesto_aprobado - subPartida.pagado),
      precio_unitario: precioUnitario,
      monto: hasValidPrice && cantidad > 0 ? cantidad * precioUnitario : undefined,
    };
  };

  // Get budget info for selection
  const getBudgetInfo = (partidaNombre: string, familia?: string, subPartida?: string) => {
    if (!allPartidas) return null;

    let match;
    if (subPartida) {
      match = allPartidas.find(
        p => p.nivel === 3 && p.partida_nombre === partidaNombre &&
          p.familia === familia && p.sub_partida === subPartida
      );
    } else if (familia) {
      match = allPartidas.find(
        p => p.nivel === 2 && p.partida_nombre === partidaNombre && p.familia === familia
      );
    } else {
      match = allPartidas.find(
        p => p.nivel === 1 && p.nombre === partidaNombre
      );
    }

    if (!match) return null;
    return {
      presupuesto_aprobado: match.presupuesto_aprobado,
      pagado: match.pagado,
      por_gastar: match.por_gastar ?? (match.presupuesto_aprobado - match.pagado),
      unidad: match.unidad,
      partida_id: match._id,
      precio_unitario: match.precio_unitario, // From partidas schema
    };
  };

  // Handle familia selection change and prefill all budgeted sub-partidas.
  const handleFamiliaChange = (itemId: string, familia: string) => {
    const budgetInfo = getBudgetInfo(selectedPartida.nombre, familia);
    const subPartidasList = getSubPartidasForFamilia(selectedPartida.nombre, familia);
    const isCustomItem = subPartidasList.length === 0;
    const subPartidas = isCustomItem
      ? [createBlankSubPartida()]
      : subPartidasList.map(createSubPartidaFromBudget);

    // Set current familia to trigger sub-partidas query
    setCurrentFamiliaForSubPartidas({
      partida: selectedPartida.nombre,
      familia: familia,
    });

    updateItem(itemId, {
      familia,
      presupuesto_aprobado: budgetInfo?.presupuesto_aprobado,
      pagado: budgetInfo?.pagado,
      por_gastar: budgetInfo?.por_gastar,
      isCustomItem,
      partida_id: budgetInfo?.partida_id,
      subPartidas,
    });
  };

  // Handle sub-partida selection change (now works with nested structure)
  const handleSubPartidaChange = (itemId: string, subPartidaId: string, familia: string, subPartida: string) => {
    const budgetInfo = getBudgetInfo(selectedPartida.nombre, familia, subPartida);
    const item = items.find(i => i.id === itemId);
    const sp = item?.subPartidas.find(s => s.id === subPartidaId);
    const cantidad = sp?.cantidad || 0;

    // Check if precio_unitario exists and is valid (not 0 or undefined)
    const precioUnitario = budgetInfo?.precio_unitario;
    const hasValidPrice = precioUnitario !== undefined && precioUnitario > 0;

    // Calculate monto if precio_unitario is valid, otherwise mark as needing manual input
    const calculatedMonto = hasValidPrice && cantidad > 0 ? cantidad * precioUnitario : undefined;

    updateSubPartida(itemId, subPartidaId, {
      sub_partida: subPartida,
      partida_id: budgetInfo?.partida_id,
      unidad: budgetInfo?.unidad || "",
      presupuesto_aprobado: budgetInfo?.presupuesto_aprobado,
      pagado: budgetInfo?.pagado,
      por_gastar: budgetInfo?.por_gastar,
      precio_unitario: precioUnitario,
      monto: calculatedMonto,
    });
  };

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const { valid, rejected } = validateAttachmentFiles(Array.from(files), DOCUMENT_UPLOAD_RULE);
    if (rejected.length > 0) {
      toast.error("Algunos archivos no son válidos", {
        description: rejected.map((entry) => `${entry.file.name}: ${entry.reason}`).join(" "),
      });
    }
    if (valid.length > 0) {
      setUploadedFiles((prev) => [...prev, ...valid]);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removeFile = (index: number) => {
    setUploadedFiles(prev => prev.filter((_, i) => i !== index));
  };

  // Resolve the effective sub_partida name for a row: when the user picked
  // "OTRO" we persist the custom description typed into `descripcion_otro`
  // as the actual sub-partida name so it is not lost on save.
  const resolveSubPartidaName = (sp: { sub_partida: string; descripcion_otro?: string }): string => {
    if (sp.sub_partida === "OTRO") {
      return (sp.descripcion_otro || "").trim();
    }
    return sp.sub_partida;
  };

  const isRequestedSubPartidaValid = (sp: RequisicionItem["subPartidas"][number]) => {
    if (!Number.isFinite(sp.cantidad) || !(sp.cantidad > 0)) return false;
    if (!sp.unidad.trim() || !resolveSubPartidaName(sp).trim()) return false;
    if (sp.monto !== undefined && (!Number.isFinite(sp.monto) || sp.monto < 0)) return false;
    if (sp.sub_partida === "OTRO" && !(sp.descripcion_otro && sp.descripcion_otro.trim())) {
      return false;
    }
    return true;
  };

  // Check if form is valid
  const isFormValid = () => {
    if (tipo === "estimacion") {
      if (!estimacionState.subcontratistaId) return false;
      const contracts = (contractsSummary?.contracts ?? []) as ContractSummaryOption[];
      const contract = contracts.find((c) => c._id === estimacionState.subcontratistaId);
      if (!contract || !contract.partida_id || !(contract.monto && contract.monto > 0)) return false;

      if (
        estimacionState.periodoInicio &&
        estimacionState.periodoFin &&
        estimacionState.periodoInicio > estimacionState.periodoFin
      ) {
        return false;
      }

      if (
        (estimacionState.estimacionTipo === "anticipo" ||
          estimacionState.estimacionTipo === "avance") &&
        estimacionState.importeBruto <= 0
      ) {
        return false;
      }
      if (estimacionState.estimacionTipo === "deductiva") {
        if (estimacionState.deductivasMonto <= 0 || !estimacionState.deductivasConcepto.trim()) {
          return false;
        }
      }
      if (
        estimacionState.deductivasMonto > 0 &&
        !estimacionState.deductivasConcepto.trim()
      ) {
        return false;
      }

      const breakdown = calculateEstimacionBreakdown(
        {
          tipo: estimacionState.estimacionTipo,
          importe_bruto_sin_iva: estimacionState.importeBruto,
          deductivas_monto: estimacionState.deductivasMonto,
          liberar_fondo_garantia: estimacionState.liberarFg,
        },
        contract,
        contract.summary,
      );
      if (estimacionState.estimacionTipo === "avance" && breakdown.subtotal < 0) {
        return false;
      }
      if (
        estimacionState.estimacionTipo === "finiquito" &&
        breakdown.importeBrutoSinIva === 0 &&
        breakdown.devolucionFgMonto === 0 &&
        breakdown.deductivasMonto === 0 &&
        breakdown.amortizacionMonto === 0
      ) {
        return false;
      }
      if (breakdown.exceedsContract && !descripcion.trim()) return false;
      return true;
    }

    if (!selectedPartida.id || !selectedPartida.nombre) return false;
    if (items.length === 0) return false;
    const requestedSubPartidas = items.flatMap(item =>
      item.familia ? item.subPartidas.filter(sp => sp.cantidad > 0) : []
    );
    return requestedSubPartidas.length > 0 && requestedSubPartidas.every(isRequestedSubPartidaValid);
  };

  // Handle price per unit change with auto-calculation (now for sub-partidas)
  const handlePrecioUnitarioChange = (itemId: string, subPartidaId: string, precio: number) => {
    const item = items.find(i => i.id === itemId);
    const sp = item?.subPartidas.find(s => s.id === subPartidaId);
    if (sp) {
      const monto = sp.cantidad > 0 && precio > 0 ? sp.cantidad * precio : undefined;
      updateSubPartida(itemId, subPartidaId, { precio_unitario: precio, monto });
    }
  };

  // Handle cantidad change with auto-calculation (now for sub-partidas)
  const handleCantidadChange = (itemId: string, subPartidaId: string, cantidad: number) => {
    const item = items.find(i => i.id === itemId);
    const sp = item?.subPartidas.find(s => s.id === subPartidaId);
    if (sp && sp.precio_unitario && sp.precio_unitario > 0) {
      // Auto-calculate monto for any sub-partida with valid precio_unitario
      const monto = cantidad > 0 ? cantidad * sp.precio_unitario : undefined;
      updateSubPartida(itemId, subPartidaId, { cantidad, monto });
    } else {
      updateSubPartida(itemId, subPartidaId, { cantidad });
    }
  };

  // Upload a single file
  const uploadFile = async (file: File, requisicionId: Id<"requisiciones">, categoria?: string) => {
    const { storageId, contentType } = await uploadFileToConvexStorage(
      file,
      () => generateUploadUrl(),
      DOCUMENT_UPLOAD_RULE,
    );

    await addDocument({
      requisicion_id: requisicionId,
      proyecto: context!.projectId,
      categoria,
      storage_id: storageId,
      nombre: file.name,
      type: contentType,
      size: file.size,
      uploaded_by_id: currentUser!._id,
      uploaded_by_name: currentUser!.name,
    });
  };

  // Handle form submission
  const handleSubmit = async () => {
    if (!context?.projectId || !currentUser || !isFormValid()) return;

    setIsSubmitting(true);
    try {
      let requisicionId: Id<"requisiciones">;

      if (tipo === "estimacion") {
        const today = new Date();
        const fechaSolicitud = `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
        if (mode === "create") {
          requisicionId = await createEstimacion({
            proyecto: context.projectId,
            subcontratista_id: estimacionState.subcontratistaId as Id<"subcontratistas">,
            solicitante_id: currentUser._id,
            solicitante_nombre: currentUser.name,
            fecha_solicitud: fechaSolicitud,
            estimacion_tipo: estimacionState.estimacionTipo,
            periodo_inicio: estimacionState.periodoInicio || undefined,
            periodo_fin: estimacionState.periodoFin || undefined,
            importe_bruto_sin_iva: estimacionState.importeBruto,
            deductivas_monto: estimacionState.deductivasMonto || undefined,
            deductivas_concepto: estimacionState.deductivasConcepto.trim() || undefined,
            liberar_fondo_garantia: estimacionState.liberarFg,
            descripcion: descripcion.trim() || undefined,
          });
        } else if (mode === "edit" && context.requisicionId) {
          requisicionId = context.requisicionId;
          await updateEstimacion({
            id: context.requisicionId,
            estimacion_tipo: estimacionState.estimacionTipo,
            periodo_inicio: estimacionState.periodoInicio || undefined,
            periodo_fin: estimacionState.periodoFin || undefined,
            importe_bruto_sin_iva: estimacionState.importeBruto,
            deductivas_monto: estimacionState.deductivasMonto || undefined,
            deductivas_concepto: estimacionState.deductivasConcepto.trim() || undefined,
            liberar_fondo_garantia: estimacionState.liberarFg,
            descripcion: descripcion.trim() || undefined,
          });
        } else {
          return;
        }

        if (estimacionState.excelFile || estimacionState.soporteFiles.length > 0) {
          setIsUploadingDocument(true);
          try {
            if (estimacionState.excelFile) {
              await uploadFile(estimacionState.excelFile, requisicionId, "estimacion_excel");
            }
            for (const file of estimacionState.soporteFiles) {
              await uploadFile(file, requisicionId, "estimacion_soporte");
            }
          } catch (docError) {
            console.error("Error uploading estimation documents:", docError);
            toast.error("Error al subir soporte", {
              description: "La estimación se guardó pero algunos archivos no se pudieron adjuntar.",
            });
          } finally {
            setIsUploadingDocument(false);
          }
        }

        toast.success(
          mode === "create" ? "Estimación enviada" : "Estimación actualizada",
        );
        closeModalImmediately();
        return;
      }

      if (mode === "create") {
        // Format date
        const today = new Date();
        const fechaSolicitud = `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;

        // Flatten nested sub-partidas into individual items
        const flattenedItems = buildRequestedRequisicionItems(selectedPartida.id as Id<"partidas">, items);

        requisicionId = await createRequisicion({
          proyecto: context.projectId,
          tipo,
          solicitante_id: currentUser._id,
          solicitante_nombre: currentUser.name,
          proveedor_id: proveedor_id || undefined,
          fecha_solicitud: fechaSolicitud,
          fecha_entrega: fecha_entrega || undefined,
          descripcion: descripcion || undefined,
          items: flattenedItems,
        });

        // Upload files if any
        if (uploadedFiles.length > 0) {
          setIsUploadingDocument(true);
          try {
            for (const file of uploadedFiles) {
              await uploadFile(file, requisicionId);
            }
          } catch (docError) {
            console.error("Error uploading documents:", docError);
            toast.error("Error al subir documentos", {
              description: "La requisición se creó pero algunos documentos no se pudieron adjuntar.",
            });
          } finally {
            setIsUploadingDocument(false);
          }
        }

        toast.success("Requisición creada", {
          description: "La requisición ha sido enviada exitosamente.",
        });
      } else if (mode === "edit" && context.requisicionId) {
        requisicionId = context.requisicionId;

        // Flatten nested sub-partidas into individual items
        const flattenedItems = buildRequestedRequisicionItems(selectedPartida.id as Id<"partidas">, items);

        await updateRequisicion({
          id: context.requisicionId,
          tipo,
          proveedor_id: proveedor_id || undefined,
          fecha_entrega: fecha_entrega || undefined,
          descripcion: descripcion || undefined,
          items: flattenedItems,
          changed_by_id: currentUser!._id,
          changed_by_name: currentUser!.name,
        });

        // Upload new files if any
        if (uploadedFiles.length > 0) {
          setIsUploadingDocument(true);
          try {
            for (const file of uploadedFiles) {
              await uploadFile(file, requisicionId);
            }
          } catch (docError) {
            console.error("Error uploading documents:", docError);
            toast.error("Error al subir documentos", {
              description: "Los cambios se guardaron pero algunos documentos no se pudieron adjuntar.",
            });
          } finally {
            setIsUploadingDocument(false);
          }
        }

        toast.success("Requisición actualizada", {
          description: "Los cambios han sido guardados exitosamente.",
        });
      }

      closeModalImmediately();
    } catch (error) {
      console.error("Error saving requisicion:", error);
      toast.error("Error", {
        description: error instanceof ConvexError && typeof error.data === "string"
          ? error.data
          : mode === "create" ? "No se pudo crear la requisición. Inténtalo de nuevo." : "No se pudieron guardar los cambios. Inténtalo de nuevo.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle document deletion
  const handleDeleteDocument = async () => {
    if (!documentToDelete) return;

    try {
      await deleteDocument({ id: documentToDelete });
      toast.success("Documento eliminado");
      setShowDeleteDialog(false);
      setDocumentToDelete(null);
    } catch (error) {
      console.error("Error deleting document:", error);
      toast.error("Error al eliminar documento");
    }
  };

  const closeModalImmediately = () => {
    setUploadedFiles([]);
    onClose();
  };

  const handleClose = () => {
    runWithCommentExitGuard(closeModalImmediately);
  };

  const isViewMode = mode === "view";

  // Loading state for edit/view inside Sheet
  const loadingContent = (
    <div className="flex flex-col items-center justify-center py-12">
      <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
      <p className="text-muted-foreground mt-4">Cargando requisición...</p>
    </div>
  );

  // Calculate totals for view mode
  const totalMonto =
    tipo === "estimacion"
      ? (requisicionData?.estimacion?.neto_a_pagar ?? 0)
      : items.reduce(
          (acc, item) =>
            acc + item.subPartidas.reduce((sum, sp) => sum + (sp.monto || 0) * 1.16, 0),
          0,
        );

  return (
    <>
    <Sheet open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <SheetContent data-square-modal="" side="right" className="w-full sm:max-w-2xl overflow-y-auto p-0">
        {/* Loading State */}
        {(mode === "edit" || mode === "view") && !requisicionData ? (
          loadingContent
        ) : (
          <>
            {/* Header */}
            <SheetHeader className="p-6 border-b border-border space-y-4">
              {/* User info */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-none bg-disabled flex items-center justify-center text-sm  text-foreground">
                    {(mode === "create" ? (user?.fullName || currentUser?.name || "U") : solicitante_nombre || "U").charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm  text-foreground">
                      {mode === "create" ? (user?.fullName || currentUser?.name) : solicitante_nombre}
                    </p>
                    {(mode === "edit" || mode === "view") && fecha_solicitud && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {fecha_solicitud}
                      </p>
                    )}
                  </div>
                </div>
                {(mode === "edit" || mode === "view") && (
                  <div className="flex flex-wrap items-center gap-2">
                    {context?.projectId && context?.requisicionId && (
                      <CopyLinkButton
                        path={appRoutes.requisiciones(context.projectId, {
                          requisicion: context.requisicionId,
                        })}
                        size="sm"
                        variant="outline"
                      />
                    )}
                    <span className={`px-3 py-1 rounded-none text-xs ${
                      status === "En proceso" ? "bg-info-muted border border-info-border text-info" :
                      status === "Cancelado" ? "bg-danger-muted text-danger border border-danger-border" :
                      status === "Pagado" ? "bg-success-muted text-success border border-success-border" :
                      status === "Recibido" ? "bg-success-muted text-success border border-success-border" :
                      status === "Parcial" ? "bg-warning-muted text-warning border border-warning-border" :
                      "bg-background text-foreground border border-border"
                    }`}>
                      {status}
                    </span>
                    {requisicionData?.status_revision && (
                      <span className={`px-3 py-1 rounded-none text-xs ${
                        requisicionData.status_revision === "Aprobada" ? "bg-success-muted text-success border border-success-border" :
                        requisicionData.status_revision === "Parcialmente Aprobada" ? "bg-warning-muted text-warning border border-warning-border" :
                        requisicionData.status_revision === "Rechazada" ? "bg-danger-muted text-danger border border-danger-border" :
                        "bg-warning-muted text-warning border border-warning-border"
                      }`}>
                        {requisicionData.status_revision}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <SheetTitle className="text-xl text-left font-normal">
                  {mode === "create" && "Nueva Requisición"}
                  {mode === "edit" && "Editar Requisición"}
                  {mode === "view" && "Detalle de Requisición"}
                </SheetTitle>
                <SheetDescription className="text-left text-sm">
                  {mode === "create" && "Completa los datos para crear una nueva requisición"}
                  {mode === "edit" && "Modifica los datos de la requisición"}
                  {mode === "view" &&
                    (tipo === "estimacion" && requisicionData?.estimacion
                      ? `${requisicionData.estimacion.codigo} · ${requisicionData.contrato?.nombre || "Estimación"}`
                      : `${items.length} familia(s) • ${items.reduce((acc, i) => acc + i.subPartidas.length, 0)} item(s)`)}
                </SheetDescription>
              </div>

              {/* Type Toggle - compact for view mode */}
              {isViewMode ? (
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-foreground capitalize">
                    {tipo === "estimacion" ? "Estimación" : tipo}
                  </span>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={mode === "edit" && requisicionData?.tipo === "estimacion"}
                    onClick={() => setTipo("material")}
                    aria-pressed={tipo === "material"}
                    className={cn("flex-1 items-left rounded-none h-10", tipo === "material" ? "bg-success-muted border border-success-border text-foreground" : "bg-muted text-foreground")}
                  >
                    <div className={cn("rounded-none p-0.5 border", tipo === "material" ? "bg-success text-on-color" : "bg-muted h-5 w-5")}>
                      {tipo === "material" && <Check className="h-2 w-2" aria-hidden="true" />}
                    </div>
                    Material
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={mode === "edit" && requisicionData?.tipo === "estimacion"}
                    onClick={() => setTipo("equipo")}
                    aria-pressed={tipo === "equipo"}
                    className={cn("flex-1 items-center rounded-none h-10", tipo === "equipo" ? "bg-success-muted border border-success-border text-foreground" : "bg-muted text-foreground")}
                  >
                    <div className={cn("rounded-none p-0.5 border", tipo === "equipo" ? "bg-success text-on-color" : "bg-muted h-5 w-5")}>
                      {tipo === "equipo" && <Check className="h-2 w-2" aria-hidden="true" />}
                    </div>
                    Equipo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={mode === "edit"}
                    onClick={() => setTipo("estimacion")}
                    aria-pressed={tipo === "estimacion"}
                    className={cn("flex-1 items-center rounded-none h-10", tipo === "estimacion" ? "bg-success-muted border border-success-border text-foreground" : "bg-muted text-foreground")}
                  >
                    <div className={cn("rounded-none p-0.5 border", tipo === "estimacion" ? "bg-success text-on-color" : "bg-muted h-5 w-5")}>
                      {tipo === "estimacion" && <Check className="h-2 w-2" aria-hidden="true" />}
                    </div>
                    Estimación
                  </Button>
                </div>
              )}
            </SheetHeader>

        {(() => {
          const detailContent = (
            <>
              {/* Content */}
              <div className={`p-6 overflow-y-auto ${hasCommentsTab ? "max-h-[calc(90vh-250px)]" : "max-h-[calc(90vh-200px)]"}`}>
                <div className="space-y-6">

            {/* Status Select (Edit mode only for admins, legacy material/equipo requisiciones) */}
            {mode === "edit" && currentUser?.role === "admin" && tipo !== "estimacion" && (
              <div>
                <Label htmlFor="req-status" className="text-sm mb-2 block">Estado</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger id="req-status" className="w-full">
                    <SelectValue placeholder="Selecciona estado" />
                  </SelectTrigger>
                  <SelectContent data-square-modal="">
                    <SelectItem value="En proceso">En proceso</SelectItem>
                    <SelectItem value="Cancelado">Cancelado</SelectItem>
                    <SelectItem value="Pagado">Pagado</SelectItem>
                    <SelectItem value="Recibido">Recibido</SelectItem>
                    <SelectItem value="Parcial">Parcial</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {tipo === "estimacion" && context?.projectId ? (
              <EstimacionFormSection
                isViewMode={isViewMode}
                canOpenContract={Boolean(currentUser && hasRoleAccess(currentUser.role, projectModuleRoles.contratos))}
                canManageContracts={currentUser?.role === "admin"}
                isEditMode={mode === "edit"}
                editingEstimacion={requisicionData?.estimacion ?? null}
                proyectoId={context.projectId}
                contracts={(contractsSummary?.contracts ?? []) as ContractSummaryOption[]}
                partidaContractTotals={contractsSummary?.partidaContractTotals ?? {}}
                state={estimacionState}
                onChange={patchEstimacionState}
                savedEstimacion={requisicionData?.estimacion}
                savedContrato={requisicionData?.contrato}
                savedPartidaNombre={requisicionData?.partida?.nombre}
                linkedPayments={requisicionData?.pagos_vinculados}
              />
            ) : (
            <>
            {/* Line Items */}
            {/* Partida Select - ONE partida for the entire requisicion */}
            <div className="space-y-2">
              {isViewMode ? (
                <div className="flex items-center gap-2 py-2 border-b border-border">
                  <span className="text-xs text-muted-foreground uppercase tracking-wide">Partida:</span>
                  <span className="text-foreground">{selectedPartida.nombre || "-"}</span>
                </div>
              ) : (
                <>
                  <Label htmlFor="req-partida" className="text-base font-normal">Partida</Label>
                  <Select
                    value={selectedPartida.nombre}
                    onValueChange={(value) => {
                      const partida = partidas?.find(p => p.nombre === value);
                      setSelectedPartida({ id: partida?._id || "", nombre: value });
                    }}
                  >
                    <SelectTrigger id="req-partida" className="w-full">
                      <SelectValue placeholder="Selecciona Partida" />
                    </SelectTrigger>
                    <SelectContent data-square-modal="">
                      {partidas?.map((partida) => (
                        <SelectItem key={partida._id} value={partida.nombre}>
                          {partida.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>

            {/* Familia Items - Multiple familias within the selected partida */}
            {selectedPartida.nombre && (
              <div className="space-y-4">
                {!isViewMode && <p className="text-base font-normal leading-none">Familias</p>}
                {items.map((item, itemIndex) => (
                  <Fragment key={item.id}>
                    {isViewMode && itemIndex > 0 && <Separator className="my-4" />}
                    <div className={`space-y-3 ${isViewMode ? 'border-l-2 border-border pl-4' : 'border border-border p-3 rounded-none'}`}>
                    {/* Familia Select */}
                    {isViewMode ? (
                      <div className="flex items-center justify-between">
                        <span className="text-foreground">{item.familia || "-"}</span>
                        <span className="text-xs text-muted-foreground">{item.subPartidas.length} item(s)</span>
                      </div>
                    ) : (
                      <Select
                        value={item.familia}
                        onValueChange={(value) => handleFamiliaChange(item.id, value)}
                      >
                        <SelectTrigger aria-label={`Familia ${itemIndex + 1}`} className="w-full">
                          <SelectValue placeholder="Selecciona Familia" />
                        </SelectTrigger>
                        <SelectContent data-square-modal="">
                          {getFamiliasForPartida(selectedPartida.nombre).map((familia) => (
                            <SelectItem key={familia} value={familia}>
                              {familia}
                            </SelectItem>
                          ))}
                          <SelectItem value="OTRO">OTRO</SelectItem>
                        </SelectContent>
                      </Select>
                    )}

                    {/* Sub-partidas - Multiple per familia */}
                    {item.familia && (
                      <div className={`${isViewMode ? 'space-y-2' : 'bg-background border border-border p-3 space-y-3'}`}>
                        {!isViewMode && <p className="text-sm font-medium text-foreground leading-none">Sub-partidas</p>}

                        {/* Loop through all sub-partidas in this familia */}
                        {item.subPartidas.map((sp, spIndex) => (
                          <div key={sp.id} className={`${isViewMode ? 'py-2 border-b border-border last:border-0' : 'bg-card border border-border p-3 rounded-none space-y-2'}`}>
                            {isViewMode ? (
                              <div>
                                <div className="flex items-center justify-between gap-4">
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <p className="text-xs text-foreground uppercase">{sp.sub_partida || "-"}</p>
                                      {/* Item review status badge */}
                                      {(() => {
                                        const rawItem = requisicionData?.items?.find(
                                          (ri) => ri._id === sp.id
                                        );
                                        if (!rawItem?.status_revision || rawItem.status_revision === "pendiente") return null;
                                        return (
                                          <span className={cn(
                                            "px-1.5 py-0.5 text-2xs font-medium rounded-none",
                                            rawItem.status_revision === "aprobado"
                                              ? "bg-success-muted text-success"
                                              : "bg-danger-muted text-danger"
                                          )}>
                                            {rawItem.status_revision === "aprobado" ? "Aprobado" : "Rechazado"}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                    <p className="text-warning">{sp.cantidad} {sp.unidad}</p>
                                    {/* Show approved qty if different */}
                                    {(() => {
                                      const rawItem = requisicionData?.items?.find(
                                        (ri) => ri._id === sp.id
                                      );
                                      if (!rawItem?.cantidad_aprobada || rawItem.cantidad_aprobada === rawItem.cantidad) return null;
                                      return (
                                        <p className="text-xs text-warning">
                                          Aprobado: <span className="font-medium">{rawItem.cantidad_aprobada} {sp.unidad}</span>
                                        </p>
                                      );
                                    })()}
                                    {/* Item reviewer note */}
                                    {(() => {
                                      const rawItem = requisicionData?.items?.find(
                                        (ri) => ri._id === sp.id
                                      );
                                      if (!rawItem?.nota_item) return null;
                                      return (
                                        <p className="text-xs text-muted-foreground italic mt-0.5">
                                          Nota: {rawItem.nota_item}
                                        </p>
                                      );
                                    })()}
                                  </div>
                                  <div className="text-right">

                                    {sp.monto !== undefined && (
                                      <p className="text-info whitespace-nowrap">
                                        {formatCurrency(sp.monto * 1.16)}
                                      </p>
                                    )}
                                    {sp.monto !== undefined && sp.cantidad > 0 && (
                                      <p className="text-xs text-info whitespace-nowrap">
                                        {formatCurrency(sp.monto / sp.cantidad)} × {sp.cantidad}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <>
                                {/* Sub-partida header with delete button */}
                                <div className="flex items-center justify-between">
                                  <span className="text-xs text-muted-foreground">Sub-partida {spIndex + 1}</span>
                                  {item.subPartidas.length > 1 && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Eliminar sub-partida ${spIndex + 1}`}
                                      onClick={() => removeSubPartida(item.id, sp.id)}
                                      className="text-danger hover:text-destructive hover:bg-danger-muted h-6 w-6 p-0"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </Button>
                                  )}
                                </div>

                                {/* Sub-partida select or custom input */}
                                {(subPartidasQuery && subPartidasQuery.length > 0) || getSubPartidasForFamilia(selectedPartida.nombre, item.familia).length > 0 ? (
                                  <div className="space-y-2">
                                    {sp.sub_partida === "OTRO" ? (
                                      // When OTRO is selected, replace the Select with the
                                      // custom-description Input directly so the user only
                                      // sees a single field to type the material name.
                                      <div className="flex items-center gap-2">
                                        <Input
                                          type="text"
                                          value={sp.descripcion_otro || ""}
                                          onChange={(e) => updateSubPartida(item.id, sp.id, { descripcion_otro: e.target.value })}
                                          className="bg-card flex-1"
                                          placeholder="Escribe el nombre del material..."
                                          autoFocus
                                        />
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={() =>
                                            updateSubPartida(item.id, sp.id, {
                                              sub_partida: "",
                                              descripcion_otro: "",
                                            })
                                          }
                                          className="text-muted-foreground hover:text-foreground h-9 px-2"
                                          title="Volver a seleccionar sub-partida"
                                        >
                                          Cambiar
                                        </Button>
                                      </div>
                                    ) : (
                                      <Select
                                        value={sp.sub_partida}
                                        onValueChange={(value) => handleSubPartidaChange(item.id, sp.id, item.familia, value)}
                                        onOpenChange={(open) => {
                                          if (open) {
                                            setCurrentFamiliaForSubPartidas({
                                              partida: selectedPartida.nombre,
                                              familia: item.familia,
                                            });
                                          }
                                        }}
                                      >
                                        <SelectTrigger className="w-full bg-card">
                                          <SelectValue placeholder="Selecciona Sub-partida" />
                                        </SelectTrigger>
                                        <SelectContent data-square-modal="">
                                          {(currentFamiliaForSubPartidas?.partida === selectedPartida.nombre &&
                                            currentFamiliaForSubPartidas?.familia === item.familia &&
                                            subPartidasQuery
                                          ) ? (
                                            subPartidasQuery.map((subPartida) => (
                                              <SelectItem key={subPartida} value={subPartida}>
                                                {subPartida}
                                              </SelectItem>
                                            ))
                                          ) : (
                                            getSubPartidasForFamilia(selectedPartida.nombre, item.familia).map((spOption) => (
                                              <SelectItem key={spOption._id} value={spOption.sub_partida}>
                                                {spOption.sub_partida}
                                              </SelectItem>
                                            ))
                                          )}
                                          <SelectItem value="OTRO">OTRO</SelectItem>
                                        </SelectContent>
                                      </Select>
                                    )}
                                  </div>
                                ) : (
                                  <Input
                                    type="text"
                                    value={sp.sub_partida}
                                    onChange={(e) => updateSubPartida(item.id, sp.id, { sub_partida: e.target.value })}
                                    className="bg-card"
                                    placeholder="Escribe el material..."
                                  />
                                )}

                                {/* Quantity/Unit/Price fields */}
                                {sp.sub_partida && (
                                  <div className="grid grid-cols-4 gap-2">
                                    <div>
                                      <Label htmlFor={`req-qty-${sp.id}`} className="text-xs text-muted-foreground mb-1 block">Cantidad</Label>
                                      <Input
                                        id={`req-qty-${sp.id}`}
                                        type="number"
                                        value={sp.cantidad || ""}
                                        onChange={(e) => handleCantidadChange(item.id, sp.id, parseFloat(e.target.value) || 0)}
                                        className="bg-success-muted border-success-border text-right"
                                        placeholder="0"
                                      />
                                    </div>
                                    <div>
                                      <Label htmlFor={`req-unit-${sp.id}`} className="text-xs text-muted-foreground mb-1 block">Unidad</Label>
                                      <Input
                                        id={`req-unit-${sp.id}`}
                                        type="text"
                                        value={sp.unidad || ""}
                                        onChange={(e) => updateSubPartida(item.id, sp.id, { unidad: e.target.value })}
                                        disabled={Boolean(sp.partida_id)}
                                        className={cn(
                                          "text-center text-sm",
                                          sp.partida_id ? "bg-muted text-muted-foreground" : "bg-card"
                                        )}
                                        placeholder="PZA"
                                      />
                                    </div>
                                    <div>
                                      <Label htmlFor={`req-pu-${sp.id}`} className="text-xs text-muted-foreground mb-1 block">P. Unit.</Label>
                                      <Input
                                        id={`req-pu-${sp.id}`}
                                        type="number"
                                        value={sp.precio_unitario || ""}
                                        onChange={(e) => handlePrecioUnitarioChange(item.id, sp.id, parseFloat(e.target.value) || 0)}
                                        disabled={Boolean(sp.partida_id)}
                                        className={cn(
                                          "text-right",
                                          sp.partida_id ? "bg-muted text-muted-foreground" : "bg-card"
                                        )}
                                        placeholder="$0.00"
                                      />
                                    </div>
                                    <div>
                                      <p className="text-xs font-medium text-muted-foreground mb-1 leading-none">Total</p>
                                      <div className="h-9 px-3 py-2 bg-success-muted border border-success-border text-right text-sm text-success">
                                        {sp.monto ? formatCurrency(sp.monto * 1.16) : "-"}
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {/* Budget indicator */}
                                {sp.presupuesto_aprobado !== undefined && sp.presupuesto_aprobado > 0 && (
                                  <div className="space-y-1 pt-2 border-t border-border">
                                    <div className="flex justify-between text-xs text-muted-foreground">
                                      <span>Ejercido: {formatCurrency(sp.pagado || 0)}</span>
                                      <span>Disponible: {formatCurrency(sp.por_gastar || 0)}</span>
                                    </div>
                                    <Progress
                                      value={sp.presupuesto_aprobado > 0
                                        ? Math.min(100, ((sp.pagado || 0) / sp.presupuesto_aprobado) * 100)
                                        : 0
                                      }
                                      className={`h-1.5 ${(sp.por_gastar || 0) < 0
                                        ? "[&>div]:bg-danger"
                                        : "[&>div]:bg-success"
                                        }`}
                                    />
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        ))}

                        {/* Add more sub-partida button */}
                        {!isViewMode && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => addSubPartida(item.id)}
                          >
                            <Plus className="h-3 w-3 mr-1" />
                            Agregar Sub-partida
                          </Button>
                        )}

                        {/* Familia Total - hide in view mode since we show total in footer */}
                        {!isViewMode && (
                          <div className="flex justify-end pt-2 border-t border-border">
                            <div className="text-right">
                              <span className="text-xs text-muted-foreground">Total Familia:</span>
                              <div className="text-lg  text-foreground">
                                {formatCurrency(item.subPartidas.reduce((sum, sp) => sum + ((sp.monto || 0) * 1.16), 0))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Remove item button */}
                    {!isViewMode && items.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeItem(item.id)}
                        className="text-destructive hover:text-destructive hover:bg-danger-muted p-0 h-auto"
                      >
                        <Trash2 className="h-3 w-3 mr-1" aria-hidden="true" />
                        Eliminar
                      </Button>
                    )}
                  </div>
                  </Fragment>
                ))}

                {/* Add more familia button - outside the item boxes */}
                {!isViewMode && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addItem}
                    className="mt-2"
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Agregar Familia
                  </Button>
                )}
              </div>
            )}

            {/* Proveedor and Fecha de entrega */}
            <div className="grid grid-cols-1 gap-4">
              {isViewMode ? (
                fecha_entrega && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CalendarIcon className="h-4 w-4" />
                    <span>Entrega: {fecha_entrega}</span>
                  </div>
                )
              ) : (
                <>
                  {/* <Select
                    value={proveedor_id || ""}
                    onValueChange={(value) => setProveedorId(value as Id<"proveedores"> | "")}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Proveedor Sugerido" />
                    </SelectTrigger>
                    <SelectContent data-square-modal="">
                      {proveedores?.map((proveedor) => (
                        <SelectItem key={proveedor._id} value={proveedor._id}>
                          {proveedor.razon_social}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select> */}

                  {/* Calendar Date Picker */}
                  <DropdownMenu open={calendarOpen} onOpenChange={setCalendarOpen} modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full justify-start text-left font-normal",
                          !fecha_entrega && "text-muted-foreground"
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {fecha_entrega || "Fecha de entrega"}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent data-square-modal="" className="w-auto p-0 z-[9999] pointer-events-auto" align="start" sideOffset={4}>
                      <Calendar
                        mode="single"
                        selected={parseDate(fecha_entrega)}
                        onSelect={(date) => {
                          if (date) {
                            setFechaEntrega(formatDateToString(date));
                            setCalendarOpen(false);
                          }
                        }}
                        locale={es}
                        initialFocus
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </div>
            </>
            )}

            {/* Descripción */}
            <div>
              {isViewMode ? (
                descripcion && (
                  <div className="text-sm">
                    <span className="text-xs text-muted-foreground uppercase tracking-wide block mb-1">Notas</span>
                    <p className="text-foreground">{descripcion}</p>
                  </div>
                )
              ) : (
                <>
                  <Label htmlFor="req-descripcion" className="text-base mb-2 block font-normal">Descripción</Label>
                  <Textarea
                    id="req-descripcion"
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    placeholder="Comentarios..."
                    rows={3}
                    className="resize-none rounded-none focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </>
              )}
            </div>

            {/* Review Info - View mode only */}
            {isViewMode && requisicionData?.pago_obra && (
              <div className="border border-warning-border bg-warning-muted p-4 text-sm text-foreground">
                <p className="font-medium">Pago en obra {requisicionData.pago_obra.estado}</p>
                <p>${requisicionData.pago_obra.importe.toLocaleString("es-MX")} MXN · {requisicionData.pago_obra.motivo}</p>
                <p className="text-xs text-muted-foreground">Solicitado por {requisicionData.pago_obra.solicitado_por_nombre}</p>
              </div>
            )}
            {isViewMode && requisicionData?.status_revision && requisicionData.status_revision !== "Pendiente de revisión" && (
              <div className="p-4 border border-border bg-background space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground uppercase tracking-wide">Revisión</span>
                  <span className={cn(
                    "px-2 py-0.5 text-xs font-medium rounded-none",
                    requisicionData.status_revision === "Aprobada" ? "bg-success-muted text-success" :
                    requisicionData.status_revision === "Parcialmente Aprobada" ? "bg-warning-muted text-warning" :
                    "bg-danger-muted text-danger"
                  )}>
                    {requisicionData.status_revision}
                  </span>
                </div>
                {requisicionData.revisado_por_nombre && (
                  <p className="text-xs text-muted-foreground">
                    Revisado por <span className="font-medium text-foreground">{requisicionData.revisado_por_nombre}</span>
                  </p>
                )}
                {requisicionData.nota_revision && (
                  <div className="p-2 bg-card border border-border text-sm text-foreground">
                    <MentionText
                      text={requisicionData.nota_revision}
                      mentionedUsers={requisicionData.nota_revision_mentioned_users}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Soporte - File Upload */}
            <div>
              {!isViewMode && <Label htmlFor="req-soporte-trigger" className="text-base mb-2 block font-normal">Soporte</Label>}

              {/* Existing documents (edit/view mode) */}
              {(mode === "edit" || mode === "view") && requisicionData?.documentos && requisicionData.documentos.length > 0 && (
                <div className="mb-3 space-y-2">
                  {isViewMode && (
                    <span className="text-xs text-muted-foreground uppercase tracking-wide block mb-1">Documentos</span>
                  )}
                  {!isViewMode && <p className="text-sm text-muted-foreground">Documentos existentes:</p>}
                  {requisicionData.documentos.map((doc, docIndex) => (
                    <div key={doc._id} className={`flex items-center justify-between gap-2 ${isViewMode ? 'py-2 border-b border-border' : 'bg-background px-3 py-2 border border-border'}`}>
                      {doc.url ? (
                        <button
                          type="button"
                          data-viewer-readonly-allow="true"
                          onClick={() => setPreviewState({ open: true, index: docIndex })}
                          className="flex items-center gap-2 hover:text-info flex-1 min-w-0 text-left"
                        >
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                          <span className="text-sm text-foreground truncate">{doc.categoria === "nota_remision" ? "Nota de remisión · " : ""}{doc.nombre}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                          <span className="text-sm text-foreground truncate">{doc.categoria === "nota_remision" ? "Nota de remisión · " : ""}{doc.nombre}</span>
                        </div>
                      )}
                      {doc.url && (
                        <div className="flex items-center gap-1 shrink-0" data-viewer-readonly-allow="true">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Vista previa de ${doc.nombre}`}
                            className="h-8 rounded-none px-2 text-muted-foreground hover:text-foreground"
                            onClick={() => setPreviewState({ open: true, index: docIndex })}
                          >
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-none px-2 text-muted-foreground hover:text-foreground"
                            asChild
                          >
                            <a href={doc.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${doc.nombre} en pestaña nueva`}>
                              <ExternalLink className="w-4 h-4" aria-hidden="true" />
                            </a>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-none px-2 text-muted-foreground hover:text-foreground"
                            asChild
                          >
                            <a href={doc.url} download={doc.nombre} target="_blank" rel="noopener noreferrer" aria-label={`Descargar ${doc.nombre}`}>
                              <Download className="w-4 h-4" aria-hidden="true" />
                            </a>
                          </Button>
                        </div>
                      )}
                      {!isViewMode && !doc.locked && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Eliminar documento ${doc.nombre}`}
                          className="ml-1 text-destructive hover:text-destructive hover:bg-danger-muted"
                          onClick={() => {
                            setDocumentToDelete(doc._id);
                            setShowDeleteDialog(true);
                          }}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* File upload area (not for view mode or estimacion which has dedicated uploaders) */}
              {!isViewMode && tipo !== "estimacion" && (
                <>
                  <button
                    id="req-soporte-trigger"
                    type="button"
                    className="w-full border-2 border-dashed border-border-strong p-6 text-center hover:border-border-strong transition-colors cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-5 w-5 text-subtle-foreground mx-auto mb-2" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">Agregar archivo</p>
                    <p className="text-xs text-subtle-foreground mt-1">PDF, JPG, PNG, DOC, DOCX</p>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                    accept={DOCUMENT_UPLOAD_RULE.accept}
                  />

                  {/* Pending uploads list */}
                  {uploadedFiles.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-sm text-muted-foreground">Archivos por subir:</p>
                      {uploadedFiles.map((file, index) => (
                        <div key={index} className="flex items-center justify-between bg-info-muted px-3 py-2 border border-info-border">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-info shrink-0" aria-hidden="true" />
                            <span className="text-sm text-foreground truncate">{file.name}</span>
                            <span className="text-xs text-muted-foreground shrink-0">({formatFileSize(file.size)})</span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Quitar archivo ${file.name}`}
                            onClick={() => removeFile(index)}
                            className="h-6 w-6 p-0 hover:bg-info-muted"
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Upload status */}
                  {isUploadingDocument && (
                    <div className="mt-3 flex items-center gap-2 text-sm text-info">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Subiendo documentos...</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Delete Document Confirmation Dialog */}
            <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
              <AlertDialogContent data-square-modal="">
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Eliminar documento?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Esta acción no se puede deshacer. El documento será eliminado permanentemente.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel onClick={() => setDocumentToDelete(null)}>
                    Cancelar
                  </AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={handleDeleteDocument}
                  >
                    Eliminar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

            {/* Footer */}
            <SheetFooter className="p-6 border-t border-border">
              <div className="flex items-center justify-between w-full">
                {isViewMode && totalMonto > 0 && (
                  <div className="text-left">
                    <p className="text-xs text-muted-foreground">Total</p>
                    <p className="text-lg  text-foreground">{formatCurrency(totalMonto)}</p>
                  </div>
                )}
                <div className="flex items-center gap-3 ml-auto">
                  <Button
                    onClick={handleClose}
                    disabled={isSubmitting}
                    variant="outline"
                  >
                    {isViewMode ? "Cerrar" : "Cancelar"}
                  </Button>
                  {!isViewMode && (
                    <Button
                      onClick={handleSubmit}
                      disabled={isSubmitting || !isFormValid()}
                    >
                      {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {mode === "create" ? "Enviar solicitud" : "Guardar cambios"}
                    </Button>
                  )}
                </div>
              </div>
            </SheetFooter>
            </>
          );

          if (!hasCommentsTab) return detailContent;

          return (
            <Tabs
              value={activeTab}
              onValueChange={(value) => {
                if (value === activeTab) return;
                runWithCommentExitGuard(() =>
                  setActiveTab(value as "detail" | "comments"),
                );
              }}
            >
              <TabsList className="grid h-auto w-full grid-cols-2 rounded-none border-b border-border bg-card p-0">
                <TabsTrigger
                  value="detail"
                  data-viewer-readonly-allow="true"
                  className="min-h-11 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:shadow-none"
                >
                  Detalle
                </TabsTrigger>
                <TabsTrigger
                  value="comments"
                  data-viewer-readonly-allow="true"
                  className="min-h-11 gap-2 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:shadow-none"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  Comentarios
                  <span className="border border-border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                    {commentsQuery?.comments.length ?? 0}
                  </span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="detail" className="mt-0">
                {detailContent}
              </TabsContent>
              <TabsContent value="comments" className="mt-0">
                <div className="p-6 overflow-y-auto max-h-[calc(90vh-200px)]">
                  <CommentThread
                    key={context?.requisicionId}
                    destination={
                      requisicionData?.folio
                        ? `Requisición ${requisicionData.folio}`
                        : "Requisición"
                    }
                    description="Conversación colaborativa de esta requisición. El historial de estados y revisiones se conserva aparte."
                    deleteNotice="La requisición, sus documentos y el historial de estados se conservan."
                    available={commentsQuery?.available}
                    online={online}
                    canCreate={Boolean(commentsQuery?.canCreate)}
                    mentionableUsers={mentionableUsers}
                    compact
                    squareModal
                    defaultComposer
                    exitGuard={commentExitGuardRef}
                    comments={commentsQuery?.comments.map((comment) => ({
                      id: comment._id,
                      text: comment.comment,
                      author: comment.user_name,
                      createdAt: comment.created_at,
                      revision: comment.revision ?? 1,
                      canManage: comment.can_manage,
                      mentionedUsers: comment.mentioned_users,
                    }))}
                    onAdd={(draft, operationId) =>
                      addComment({
                        requisicion_id: context!.requisicionId!,
                        comment: draft.text,
                        operationId,
                        mentions: draft.mentions,
                      })
                    }
                    onEdit={(original, draft, operationId) =>
                      editComment({
                        commentId: original.id as Id<"requisicion_comments">,
                        requisicion_id: context!.requisicionId!,
                        comment: draft.text,
                        expectedRevision: original.revision,
                        operationId,
                        mentions: draft.mentions,
                      })
                    }
                    onDelete={(original, operationId) =>
                      deleteComment({
                        commentId: original.id as Id<"requisicion_comments">,
                        requisicion_id: context!.requisicionId!,
                        expectedRevision: original.revision,
                        operationId,
                      })
                    }
                  />
                </div>
              </TabsContent>
            </Tabs>
          );
        })()}
          </>
        )}
      </SheetContent>
    </Sheet>
    <DocumentPreviewDialog
      open={previewState.open}
      onOpenChange={(open) => setPreviewState((prev) => ({ ...prev, open }))}
      items={previewItems}
      initialIndex={previewState.index}
    />
    </>
  );
}
