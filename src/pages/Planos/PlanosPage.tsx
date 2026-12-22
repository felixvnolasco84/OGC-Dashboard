import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { formatDateTime } from "@/lib/format";
import { useNavigate, useParams } from "react-router";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { appRoutes, isLikelyConvexId } from "@/lib/deepLinks";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useProjectPlanNavigation } from "@/hooks/project-plan-navigation";
import {
  planDirectorySegments,
  planPathsMatch,
  planPathStartsWith,
} from "@/lib/plan-folder-navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ResponsiveAside } from "@/components/ui/responsive-aside";
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileImage,
  FileText,
  Focus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderUp,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Pentagon,
  RotateCw,
  Ruler,
  Search,
  Square,
  Trash2,
  Type,
  Upload,
  WifiOff,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import {
  ANNOTATION_COLORS,
  DEFAULT_ANNOTATION_COLOR,
  type AnnotationDraft,
  type AnnotationTool,
  type CommentMentionDraft,
  type MeasureUnit,
  type MentionableUser,
  type PlanoAnnotation,
  type PlanoAnnotationLinkItem,
  type PlanoCalibrationItem,
  type PlanoDetail,
  type PlanoFolder,
  type PlanoListItem,
  type PlanoRevisionItem,
  type PlanoViewItem,
} from "./planosTypes";
import {
  computePolygonArea,
  computePolylineDistance,
  formatMeasurement,
  type NormalizedPoint,
} from "./planMeasurements";
import AnnotationContextMenu from "./AnnotationContextMenu";
import AnnotationLinksPanel from "./AnnotationLinksPanel";
import { useOfflinePlanos } from "@/lib/planos-offline/useOfflinePlanos";
import { isCachedPlanOutdated, parseCachedJson } from "@/lib/planos-offline/repository";
import FolderPlanUploadDialog from "./FolderPlanUploadDialog";
import { collectDroppedPlanFiles, type IncomingPlanFile } from "./folderPlanFiles";
import CommentThread, { type CommentExitGuard } from "@/components/comments/CommentThread";
import MentionCommentComposer from "./MentionCommentComposer";
import MentionNotificationCenter from "./MentionNotificationCenter";
import PlanLibraryActions from "./PlanLibraryActions";
import PlanViewerActions from "./PlanViewerActions";
import { PlanRevisionBanner, PlanVersionSelector } from "./PlanVersionSelector";
import MentionText from "./MentionText";
import { DocumentHistoryDialog, type DocumentVersionEntry } from "@/components/documents/DocumentHistoryDialog";
import { EntityChangeHistoryPanel } from "@/components/history/EntityChangeHistoryPanel";
import type { CompareMode, PdfRotation } from "@/components/documents/PdfAndImageViewer";
import {
  formatFileSize,
  PLAN_UPLOAD_RULE,
  uploadFileToConvexStorage,
  validateAttachmentFile,
} from "@/lib/attachments";

const PlanCanvas = lazy(() => import("./PlanCanvas"));
const Modelos3DSection = lazy(() => import("./Modelos3DSection"));

const UI_COLORS = {
  pending: "hsl(var(--subtle-foreground))",
  blue: "hsl(var(--status-info))",
  green: "hsl(var(--status-success))",
  itemBg: "hsl(var(--card))",
  itemBorder: "hsl(var(--border))",
  borderStrong: "hsl(var(--border))",
  text: "hsl(var(--foreground))",
  textSoft: "hsl(var(--subtle-foreground))",
  muted: "hsl(var(--subtle-foreground))",
  label: "hsl(var(--subtle-foreground))",
  danger: "hsl(var(--status-danger))",
};

const EMPTY_FOLDER_PATH: string[] = [];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

const TOOL_OPTIONS: Array<{
  id: AnnotationTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { id: "select", label: "Seleccionar / Mover", shortcut: "V", icon: MousePointer2 },
  { id: "pin", label: "Pin", shortcut: "P", icon: MapPin },
  { id: "rectangle", label: "Rectángulo", shortcut: "R", icon: Square },
  { id: "cloud", label: "Nube", shortcut: "C", icon: Cloud },
  { id: "arrow", label: "Flecha", shortcut: "A", icon: ArrowUpRight },
  { id: "freehand", label: "Trazo libre", shortcut: "D", icon: Pencil },
  { id: "text", label: "Texto", shortcut: "T", icon: Type },
];

const formatBytes = formatFileSize;

function fileTitle(fileName: string) {
  return fileName.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function planStatusColor(status: string) {
  if (status === "Vigente") return UI_COLORS.green;
  if (status === "Borrador") return UI_COLORS.blue;
  return UI_COLORS.pending;
}

function annotationName(type: PlanoAnnotation["tipo"]) {
  if (type === "pin") return "Pin";
  if (type === "rectangle") return "Rectángulo";
  if (type === "arrow") return "Flecha";
  if (type === "text") return "Texto";
  if (type === "freehand") return "Trazo libre";
  if (type === "measurement_line") return "Medición lineal";
  if (type === "measurement_area") return "Medición de área";
  return "Nube";
}

function annotationDotColor(annotation: PlanoAnnotation) {
  if (annotation.color) return annotation.color;
  if (annotation.tipo === "measurement_line" || annotation.tipo === "measurement_area") {
    return "#0891B2";
  }
  return annotation.tipo === "cloud" || annotation.tipo === "freehand"
    ? "#EFA3E7"
    : DEFAULT_ANNOTATION_COLOR;
}

type PlanForm = {
  titulo: string;
  numero: string;
  disciplina: string;
  revision: string;
  status: string;
};

function PlanFormFields({
  form,
  setForm,
  includeArchived,
  prefix,
}: {
  form: PlanForm;
  setForm: React.Dispatch<React.SetStateAction<PlanForm>>;
  includeArchived?: boolean;
  prefix: string;
}) {
  return (
    <div className="grid gap-4 py-2 md:grid-cols-2">
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor={`${prefix}-title`}>Título</Label>
        <Input id={`${prefix}-title`} value={form.titulo} onChange={(event) => setForm((current) => ({ ...current, titulo: event.target.value }))} placeholder="Ej. Planta arquitectónica nivel 1" maxLength={160} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-number`}>Número de plano</Label>
        <Input id={`${prefix}-number`} value={form.numero} onChange={(event) => setForm((current) => ({ ...current, numero: event.target.value }))} placeholder="A-101" maxLength={80} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-discipline`}>Disciplina</Label>
        <Input id={`${prefix}-discipline`} value={form.disciplina} onChange={(event) => setForm((current) => ({ ...current, disciplina: event.target.value }))} placeholder="Arquitectura" maxLength={80} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-revision`}>Revisión</Label>
        <Input id={`${prefix}-revision`} value={form.revision} onChange={(event) => setForm((current) => ({ ...current, revision: event.target.value }))} placeholder="01" maxLength={40} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-status`}>Estado</Label>
        <Select value={form.status} onValueChange={(value) => setForm((current) => ({ ...current, status: value }))}>
          <SelectTrigger id={`${prefix}-status`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="Vigente">Vigente</SelectItem>
            <SelectItem value="Borrador">Borrador</SelectItem>
            {includeArchived && <SelectItem value="Archivado">Archivado</SelectItem>}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

function ColorSwatchPicker({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange: (hex: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-wrap items-center", compact ? "gap-1.5" : "gap-2")} role="radiogroup" aria-label="Color de anotación">
      {ANNOTATION_COLORS.map((color) => {
        const selected = value.toUpperCase() === color.hex.toUpperCase();
        return (
          <button
            key={color.hex}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={color.label}
            title={color.label}
            onClick={() => onChange(color.hex)}
            className={cn(
              "flex items-center justify-center rounded-sm border transition",
              compact ? "h-6 w-6" : "h-7 w-7",
              selected ? "border-foreground ring-2 ring-foreground/25" : "border-border",
            )}
            style={{ backgroundColor: color.hex }}
          >
            {selected && <Check className="h-3.5 w-3.5 text-primary-foreground drop-shadow-sm" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

export default function PlanosPage() {
  const { proyectoId, planoId } = useParams<{ proyectoId: string; planoId?: string }>();
  const navigate = useNavigate();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const invalidAnnotationToastRef = useRef<string | null>(null);
  const invalidCarpetaToastRef = useRef<string | null>(null);
  const prevLibraryFolderUrlRef = useRef<string | null>(searchParams.get("carpeta"));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const planActionReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const uploadReturnFocusRef = useRef<HTMLElement | null>(null);
  const recordedViewKeyRef = useRef<string | null>(null);
  const folderDragDepthRef = useRef(0);

  const planNavigationProjectId = useProjectPlanNavigation((state) => state.projectId);
  const planNavigationFolderId = useProjectPlanNavigation((state) => state.folderId);
  const planNavigationPath = useProjectPlanNavigation((state) => state.path);
  const setPlanNavigationLocation = useProjectPlanNavigation((state) => state.setCurrentLocation);

  const currentUser = useQuery(api.users.getCurrentUser);
  const projectId = proyectoId as Id<"desarrollos"> | undefined;
  const hasValidPlanId = !planoId || isLikelyConvexId(planoId);
  const selectedPlanId = planoId && hasValidPlanId ? (planoId as Id<"planos">) : undefined;
  const project = useQuery(api.desarrollos.getById, projectId ? { id: projectId } : "skip");
  const plans = useQuery(api.planos.getByProject, projectId ? { proyecto: projectId } : "skip") as PlanoListItem[] | undefined;
  const planFolders = useQuery(api.planos.getFoldersByProject, projectId ? { proyecto: projectId } : "skip") as PlanoFolder[] | undefined;
  const planDetail = useQuery(api.planos.getDetail, selectedPlanId ? { plano_id: selectedPlanId } : "skip") as PlanoDetail | null | undefined;
  const mentionableUsers = useQuery(api.planos.getMentionableUsers, projectId ? { proyecto: projectId } : "skip") as MentionableUser[] | undefined;
  const planRevisions = useQuery(
    api.planos.getRevisions,
    selectedPlanId ? { plano_id: selectedPlanId } : "skip",
  ) as PlanoRevisionItem[] | undefined;
  const planViews = useQuery(
    api.planos.getPlanViews,
    selectedPlanId ? { plano_id: selectedPlanId } : "skip",
  ) as PlanoViewItem[] | undefined;
  const planLinks = useQuery(
    api.planoLinks.getByPlan,
    selectedPlanId ? { plano_id: selectedPlanId } : "skip",
  ) as PlanoAnnotationLinkItem[] | undefined;
  const planCalibrations = useQuery(
    api.planos.getCalibrations,
    selectedPlanId ? { plano_id: selectedPlanId } : "skip",
  ) as PlanoCalibrationItem[] | undefined;

  const generateUploadUrl = useMutation(api.planos.generateUploadUrl);
  const createPlan = useMutation(api.planos.create);
  const createFolder = useMutation(api.planos.createFolder);
  const renameFolder = useMutation(api.planos.renameFolder);
  const deleteFolder = useMutation(api.planos.deleteFolder);
  const movePlanToFolder = useMutation(api.planos.movePlanToFolder);
  const updatePlanMetadata = useMutation(api.planos.updateMetadata);
  const replacePlanFile = useMutation(api.planos.replacePlanFile);
  const recordPlanView = useMutation(api.planos.recordPlanView);
  const setCalibration = useMutation(api.planos.setCalibration);
  const clearCalibration = useMutation(api.planos.clearCalibration);
  const unlinkEntity = useMutation(api.planoLinks.unlinkEntity);
  const removePlan = useMutation(api.planos.remove);
  const createAnnotation = useMutation(api.planos.createAnnotation);
  const updateAnnotation = useMutation(api.planos.updateAnnotation);
  const setAnnotationStatus = useMutation(api.planos.setAnnotationStatus);
  const removeAnnotation = useMutation(api.planos.removeAnnotation);
  const addComment = useMutation(api.planos.addComment);
  const editComment = useMutation(api.planos.editComment);
  const removeComment = useMutation(api.planos.removeComment);
  const markPlanEntityRead = useMutation(api.notifications.markEntityRead);
  const online = useConvexConnectionState().isWebSocketConnected;
  const commentExitGuardRef: CommentExitGuard = useRef(null);
  const runWithCommentExitGuard = useCallback((action: () => void) => {
    if (commentExitGuardRef.current) commentExitGuardRef.current(action);
    else action();
  }, []);

  // Library state
  const [search, setSearch] = useState("");
  const [globalSearchEnabled, setGlobalSearchEnabled] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [disciplineFilter, setDisciplineFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const currentFolderId = planNavigationProjectId === projectId
    ? planNavigationFolderId
    : undefined;
  const currentFolderPath = planNavigationProjectId === projectId
    ? planNavigationPath
    : EMPTY_FOLDER_PATH;
  const [libraryTab, setLibraryTab] = useState<"all" | "open" | "resolved">("all");
  const [folderUploadOpen, setFolderUploadOpen] = useState(false);
  const [folderUploadEntries, setFolderUploadEntries] = useState<IncomingPlanFile[]>([]);
  const [isDraggingFolder, setIsDraggingFolder] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadFile, setUploadFile] = useState<File>();
  const [uploadForm, setUploadForm] = useState<PlanForm>({ titulo: "", numero: "", disciplina: "", revision: "", status: "Vigente" });

  // Folder & move dialogs
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderSaving, setFolderSaving] = useState(false);
  const [renameFolderTarget, setRenameFolderTarget] = useState<PlanoFolder>();
  const [renameFolderName, setRenameFolderName] = useState("");
  const [moveTarget, setMoveTarget] = useState<PlanoListItem | PlanoDetail>();
  const [moveFolderSelection, setMoveFolderSelection] = useState<string>("root");
  const [movingPlan, setMovingPlan] = useState(false);

  // Viewer state
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<PlanForm>({ titulo: "", numero: "", disciplina: "", revision: "", status: "Vigente" });
  const [tool, setTool] = useState<AnnotationTool>("select");
  const [activeColor, setActiveColor] = useState<string>(DEFAULT_ANNOTATION_COLOR);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [annotationFilter, setAnnotationFilter] = useState<"all" | "open" | "current_rev">("all");
  const [includeOldResolved, setIncludeOldResolved] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<PdfRotation>(0);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState<number>();
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null);
  const [compareRevisionId, setCompareRevisionId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<CompareMode>("diff");
  const [compareOpacity, setCompareOpacity] = useState(0.75);

  // Measurement & calibration state (Fase 3)
  const [sheetAspectRatio, setSheetAspectRatio] = useState(1.414);
  const [measurementPoints, setMeasurementPoints] = useState<NormalizedPoint[]>([]);
  const [calibrationDraft, setCalibrationDraft] = useState<{
    point_a: NormalizedPoint;
    point_b: NormalizedPoint;
    aspect_ratio: number;
  } | null>(null);
  const [calibrationDistance, setCalibrationDistance] = useState("1");
  const [calibrationUnit, setCalibrationUnit] = useState<MeasureUnit>("m");
  const [calibrationSaving, setCalibrationSaving] = useState(false);
  const [savingMeasurement, setSavingMeasurement] = useState(false);

  // Offline state (Fase 4)
  const offlinePlanos = useOfflinePlanos(projectId);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState<string | null>(null);
  const cachedCurrentPlan = selectedPlanId ? offlinePlanos.cachedByPlanId.get(selectedPlanId) : undefined;
  const activeSection = searchParams.get("view") === "3d" ? "3d" : "2d";

  // Annotation state
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string>();
  const [detailTab, setDetailTab] = useState<"annotations" | "comments">("annotations");
  const [annotationDraft, setAnnotationDraft] = useState<AnnotationDraft>();
  const [annotationText, setAnnotationText] = useState("");
  const [annotationLabel, setAnnotationLabel] = useState("");
  const [annotationColor, setAnnotationColor] = useState<string>(DEFAULT_ANNOTATION_COLOR);
  const [annotationMentions, setAnnotationMentions] = useState<CommentMentionDraft[]>([]);
  const [annotationSubmitting, setAnnotationSubmitting] = useState(false);
  const annotationSubmitLockRef = useRef(false);

  // Annotation edit dialog
  const [editAnnotationTarget, setEditAnnotationTarget] = useState<PlanoAnnotation>();
  const [editAnnotationText, setEditAnnotationText] = useState("");
  const [editAnnotationLabel, setEditAnnotationLabel] = useState("");
  const [editAnnotationColor, setEditAnnotationColor] = useState<string>(DEFAULT_ANNOTATION_COLOR);
  const [editAnnotationMentions, setEditAnnotationMentions] = useState<CommentMentionDraft[]>([]);
  const [editAnnotationSaving, setEditAnnotationSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<
    | { type: "plan"; id: Id<"planos">; name: string }
    | { type: "annotation"; id: Id<"plano_anotaciones"> }
    | { type: "folder"; id: Id<"plano_carpetas">; name: string }
  >();
  const [deleting, setDeleting] = useState(false);

  const linkedAnnotationId = searchParams.get("annotation");
  const linkedTab = searchParams.get("tab");
  const linkedCarpetaId = searchParams.get("carpeta");

  const setCurrentPlanLocation = useCallback((folderId?: Id<"plano_carpetas">, path: string[] = []) => {
    if (projectId) setPlanNavigationLocation(projectId, folderId, path);
  }, [projectId, setPlanNavigationLocation]);

  const navigatePlanLocation = useCallback(
    (folderId?: Id<"plano_carpetas">, path: string[] = []) => {
      setCurrentPlanLocation(folderId, path);
      if (!selectedPlanId) {
        updateParams({ carpeta: folderId ?? null }, { replace: true });
      }
    },
    [selectedPlanId, setCurrentPlanLocation, updateParams],
  );

  const canWrite = Boolean(currentUser && currentUser.role !== "viewer");
  const canManagePlan = Boolean(planDetail && currentUser && (currentUser.role === "admin" || currentUser._id === planDetail.uploaded_by_id));
  const selectedArchivedRevision = useMemo(
    () => (selectedRevisionId ? planRevisions?.find((rev) => rev._id === selectedRevisionId) : undefined),
    [planRevisions, selectedRevisionId],
  );
  const compareRevision = useMemo(
    () => (compareRevisionId ? planRevisions?.find((rev) => rev._id === compareRevisionId) : undefined),
    [compareRevisionId, planRevisions],
  );
  const isViewingArchived = Boolean(selectedArchivedRevision) && !compareRevision;
  const usingOfflineViewer = Boolean(!online && !planDetail && cachedCurrentPlan && offlineBlobUrl);
  const activeUrl = usingOfflineViewer
    ? offlineBlobUrl
    : compareRevision
      ? planDetail?.url ?? null
      : selectedArchivedRevision
        ? selectedArchivedRevision.url
        : planDetail?.url ?? null;
  const activeMimeType = usingOfflineViewer
    ? cachedCurrentPlan!.mimeType
    : compareRevision
      ? planDetail?.type || "application/pdf"
      : selectedArchivedRevision
        ? selectedArchivedRevision.type
        : planDetail?.type || "application/pdf";

  const currentCalibration = useMemo(
    () => planCalibrations?.find((item) => item.pagina === page) ?? null,
    [page, planCalibrations],
  );

  const linkCountsByAnnotation = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const link of planLinks || []) {
      counts[link.anotacion_id] = (counts[link.anotacion_id] || 0) + 1;
    }
    return counts;
  }, [planLinks]);

  const selectedAnnotationLinks = useMemo(
    () => (planLinks || []).filter((link) => link.anotacion_id === selectedAnnotationId),
    [planLinks, selectedAnnotationId],
  );

  const activeMeasurementSummary = useMemo(() => {
    if (!currentCalibration || measurementPoints.length < 2) return null;
    if (tool === "measure_area" && measurementPoints.length >= 3) {
      const value = computePolygonArea(measurementPoints, currentCalibration, sheetAspectRatio);
      return {
        kind: "measurement_area" as const,
        value,
        unit: currentCalibration.unit,
        formatted: formatMeasurement(value, currentCalibration.unit, true),
      };
    }
    const value = computePolylineDistance(measurementPoints, currentCalibration, sheetAspectRatio);
    return {
      kind: "measurement_line" as const,
      value,
      unit: currentCalibration.unit,
      formatted: formatMeasurement(value, currentCalibration.unit, false),
    };
  }, [currentCalibration, measurementPoints, sheetAspectRatio, tool]);

  const revisionFilteredAnnotations = useMemo(() => {
    const all = planDetail?.annotations || [];
    if (!planDetail) return [];
    if (isViewingArchived && selectedArchivedRevision) {
      return all.filter((item) => item.revision_storage_id === selectedArchivedRevision.storage_id);
    }
    // Current (vigente) revision — approved A3 behavior:
    // Show all created on current (or legacy without revision_storage_id),
    // plus open annotations from earlier revisions (and resolved if toggled).
    return all.filter((item) => {
      const isCurrentRev = !item.revision_storage_id || item.revision_storage_id === planDetail.storage_id;
      if (isCurrentRev) return true;
      if (item.status === "Abierta") return true;
      return includeOldResolved;
    });
  }, [includeOldResolved, isViewingArchived, planDetail, selectedArchivedRevision]);

  const asideAnnotations = useMemo(() => {
    if (!planDetail) return [];
    if (annotationFilter === "open") {
      return revisionFilteredAnnotations.filter((item) => item.status === "Abierta");
    }
    if (annotationFilter === "current_rev") {
      const targetStorage = isViewingArchived && selectedArchivedRevision
        ? selectedArchivedRevision.storage_id
        : planDetail.storage_id;
      return revisionFilteredAnnotations.filter(
        (item) => !item.revision_storage_id || item.revision_storage_id === targetStorage,
      );
    }
    return revisionFilteredAnnotations;
  }, [annotationFilter, isViewingArchived, planDetail, revisionFilteredAnnotations, selectedArchivedRevision]);

  const hiddenOldResolvedCount = useMemo(() => {
    if (!planDetail || isViewingArchived) return 0;
    return planDetail.annotations.filter(
      (item) =>
        item.revision_storage_id &&
        item.revision_storage_id !== planDetail.storage_id &&
        item.status === "Resuelta",
    ).length;
  }, [isViewingArchived, planDetail]);

  const selectedAnnotation = planDetail?.annotations.find((annotation) => annotation._id === selectedAnnotationId);
  const selectedAnnotationComments = useMemo(
    () => planDetail?.comments.filter((comment) => comment.anotacion_id === selectedAnnotationId) || [],
    [planDetail?.comments, selectedAnnotationId],
  );
  const generalComments = useMemo(
    () => planDetail?.comments.filter((comment) => !comment.anotacion_id) || [],
    [planDetail?.comments],
  );
  const composerUsers = useMemo(
    () => (mentionableUsers || []).filter((user) => user._id !== currentUser?._id),
    [currentUser?._id, mentionableUsers],
  );

  // Manage object URL for cached offline plan blobs
  useEffect(() => {
    if (!cachedCurrentPlan?.blob) {
      setOfflineBlobUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(cachedCurrentPlan.blob);
    setOfflineBlobUrl(nextUrl);
    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [cachedCurrentPlan?.blob]);

  // Clear temporary measurement points when switching page or leaving measure tools
  useEffect(() => {
    setMeasurementPoints([]);
  }, [page, selectedPlanId]);

  useEffect(() => {
    if (tool !== "measure_line" && tool !== "measure_area") {
      setMeasurementPoints([]);
    }
  }, [tool]);

  // Reset viewer state when switching plan
  useEffect(() => {
    setPage(1);
    setPageCount(undefined);
    setZoom(1);
    setRotation(0);
    setTool("select");
    setSelectedRevisionId(null);
    setCompareRevisionId(null);
    setAnnotationFilter("all");
    setIncludeOldResolved(false);
    setSelectedAnnotationId(undefined);
    setDetailTab("annotations");
    setAnnotationDraft(undefined);
    setAnnotationText("");
    setAnnotationLabel("");
    setAnnotationMentions([]);
    recordedViewKeyRef.current = null;
  }, [selectedPlanId]);

  const loadedPlanId = planDetail?._id;
  const loadedPlanStorageId = planDetail?.storage_id;
  useEffect(() => {
    if (!loadedPlanId) return;
    void markPlanEntityRead({ module: "planos", entity_id: loadedPlanId }).catch(() => undefined);
  }, [loadedPlanId, markPlanEntityRead]);

  // Record view once per (plan, storage revision)
  useEffect(() => {
    if (!loadedPlanId || !loadedPlanStorageId) return;
    const key = `${loadedPlanId}:${loadedPlanStorageId}`;
    if (recordedViewKeyRef.current === key) return;
    recordedViewKeyRef.current = key;
    void recordPlanView({ plano_id: loadedPlanId }).catch(() => undefined);
  }, [loadedPlanId, loadedPlanStorageId, recordPlanView]);

  // Reset to select tool when switching to archived revision
  useEffect(() => {
    if (isViewingArchived && tool !== "select") setTool("select");
  }, [isViewingArchived, tool]);

  // Keyboard shortcuts inside viewer
  useEffect(() => {
    if (!selectedPlanId || !planDetail) return;
    const anyDialogOpen =
      Boolean(annotationDraft) ||
      Boolean(editAnnotationTarget) ||
      editOpen ||
      historyOpen ||
      Boolean(deleteTarget) ||
      Boolean(moveTarget);
    if (anyDialogOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "escape") {
        setTool("select");
        return;
      }
      if (key === "+" || key === "=") {
        setZoom((v) => Math.min(MAX_ZOOM, Number((v + ZOOM_STEP).toFixed(2))));
        return;
      }
      if (key === "-") {
        setZoom((v) => Math.max(MIN_ZOOM, Number((v - ZOOM_STEP).toFixed(2))));
        return;
      }
      if (key === "0") {
        setZoom(1);
        return;
      }
      if (!canWrite || isViewingArchived) return;
      const toolByKey: Record<string, AnnotationTool> = {
        v: "select",
        p: "pin",
        r: "rectangle",
        c: "cloud",
        a: "arrow",
        d: "freehand",
        t: "text",
        m: "measure_line",
      };
      if (toolByKey[key]) setTool(toolByKey[key]);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    annotationDraft,
    canWrite,
    deleteTarget,
    editAnnotationTarget,
    editOpen,
    historyOpen,
    isViewingArchived,
    moveTarget,
    planDetail,
    selectedPlanId,
  ]);

  useEffect(() => {
    if (!planDetail) return;
    if (linkedAnnotationId) {
      const annotation = planDetail.annotations.find((item) => item._id === linkedAnnotationId);
      if (annotation) {
        invalidAnnotationToastRef.current = null;
        setSelectedAnnotationId(annotation._id);
        setPage(annotation.pagina);
        setDetailTab("annotations");
      } else {
        setSelectedAnnotationId(undefined);
        if (invalidAnnotationToastRef.current !== linkedAnnotationId) {
          invalidAnnotationToastRef.current = linkedAnnotationId;
          toast.error("No se encontró la anotación solicitada.");
        }
        updateParams({ annotation: null }, { replace: true });
      }
    } else if (linkedTab === "comments") {
      invalidAnnotationToastRef.current = null;
      setSelectedAnnotationId(undefined);
      setDetailTab("comments");
    } else {
      invalidAnnotationToastRef.current = null;
      setSelectedAnnotationId(undefined);
      setDetailTab("annotations");
    }
  }, [linkedAnnotationId, linkedTab, planDetail, updateParams]);

  useEffect(() => {
    if (pageCount !== undefined && page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  useEffect(() => {
    if (!planDetail || !editOpen) return;
    setEditForm({
      titulo: planDetail.titulo,
      numero: planDetail.numero || "",
      disciplina: planDetail.disciplina || "",
      revision: planDetail.revision || "",
      status: planDetail.status,
    });
  }, [editOpen, planDetail]);

  useEffect(() => {
    if (!selectedPlanId || !planDetail) return;
    setCurrentPlanLocation(planDetail.carpeta_id, planDirectorySegments(planDetail));
  }, [planDetail, selectedPlanId, setCurrentPlanLocation]);

  useEffect(() => {
    if (selectedPlanId || !projectId || !planFolders) return;
    const prevUrlFolder = prevLibraryFolderUrlRef.current;
    prevLibraryFolderUrlRef.current = linkedCarpetaId;

    if (linkedCarpetaId) {
      if (!planFolders.some((folder) => folder._id === linkedCarpetaId)) {
        if (invalidCarpetaToastRef.current !== linkedCarpetaId) {
          invalidCarpetaToastRef.current = linkedCarpetaId;
          toast.error("No se encontró la carpeta de planos.");
        }
        setCurrentPlanLocation();
        updateParams({ carpeta: null }, { replace: true });
        return;
      }
      invalidCarpetaToastRef.current = null;
      if (currentFolderId !== linkedCarpetaId) {
        setCurrentPlanLocation(linkedCarpetaId as Id<"plano_carpetas">, []);
      }
      return;
    }

    if (prevUrlFolder && !linkedCarpetaId && currentFolderId) {
      setCurrentPlanLocation();
      return;
    }

    if (currentFolderId && planFolders.some((folder) => folder._id === currentFolderId)) {
      updateParams({ carpeta: currentFolderId }, { replace: true });
    } else if (currentFolderId) {
      setCurrentPlanLocation();
    }
  }, [currentFolderId, linkedCarpetaId, planFolders, projectId, selectedPlanId, setCurrentPlanLocation, updateParams]);

  // Fixed bug: resolved count now counts PLANS (matching the "Planos revisados" tab rows 1-to-1)
  const stats = useMemo(() => {
    const allPlans = plans || [];
    return {
      total: allPlans.length,
      open: allPlans.reduce((sum, plan) => sum + plan.open_annotation_count, 0),
      resolved: allPlans.filter((plan) => plan.annotation_count > 0 && plan.open_annotation_count === 0).length,
    };
  }, [plans]);

  const disciplineOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const plan of plans || []) {
      const disc = plan.disciplina?.trim();
      if (disc) unique.add(disc);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, "es"));
  }, [plans]);

  const folderById = useMemo(() => new Map((planFolders || []).map((folder) => [folder._id, folder])), [planFolders]);
  const currentFolder = currentFolderId ? folderById.get(currentFolderId) : undefined;
  const isSearchingGlobally = Boolean(search.trim()) && globalSearchEnabled;

  const visibleFolders = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("es");
    if (isSearchingGlobally) return [];
    if (!currentFolderId) {
      return (planFolders || [])
        .filter((folder) => !normalizedSearch || folder.nombre.toLocaleLowerCase("es").includes(normalizedSearch))
        .map((folder) => ({
          key: folder._id,
          folderDoc: folder,
          name: folder.nombre,
          planCount: folder.plan_count,
          updatedAt: folder.updated_at || folder.created_at,
          onOpen: () => {
            navigatePlanLocation(folder._id);
            setSearch("");
          },
        }));
    }

    const childFolders = new Map<string, { planCount: number; updatedAt: number }>();
    for (const plan of plans || []) {
      if (plan.carpeta_id !== currentFolderId) continue;
      const directory = planDirectorySegments(plan);
      if (!planPathStartsWith(directory, currentFolderPath) || directory.length <= currentFolderPath.length) continue;
      const childName = directory[currentFolderPath.length];
      const current = childFolders.get(childName);
      childFolders.set(childName, {
        planCount: (current?.planCount || 0) + 1,
        updatedAt: Math.max(current?.updatedAt || 0, plan.updated_at || plan.created_at),
      });
    }

    return Array.from(childFolders, ([name, metadata]) => ({
      key: `${currentFolderId}/${[...currentFolderPath, name].join("/")}`,
      folderDoc: undefined as PlanoFolder | undefined,
      name,
      ...metadata,
      onOpen: () => {
        navigatePlanLocation(currentFolderId, [...currentFolderPath, name]);
        setSearch("");
      },
    }))
      .filter((folder) => !normalizedSearch || folder.name.toLocaleLowerCase("es").includes(normalizedSearch))
      .sort((left, right) => left.name.localeCompare(right.name, "es"));
  }, [currentFolderId, currentFolderPath, isSearchingGlobally, navigatePlanLocation, planFolders, plans, search]);

  const filteredPlans = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("es");
    return (plans || []).filter((plan) => {
      const folder = plan.carpeta_id ? folderById.get(plan.carpeta_id) : undefined;
      const matchesSearch = !normalizedSearch || [plan.titulo, plan.numero, plan.disciplina, plan.revision, plan.nombre_archivo, plan.ruta_relativa, folder?.nombre].some((value) => value?.toLocaleLowerCase("es").includes(normalizedSearch));
      const matchesStatus = statusFilter === "all" || plan.status === statusFilter;
      const matchesDiscipline = disciplineFilter === "all" || (plan.disciplina?.trim() || "") === disciplineFilter;
      const matchesFolder = isSearchingGlobally
        ? true
        : currentFolderId
          ? plan.carpeta_id === currentFolderId && planPathsMatch(planDirectorySegments(plan), currentFolderPath)
          : !plan.carpeta_id;
      const matchesTab = libraryTab === "all" || (libraryTab === "open" && plan.open_annotation_count > 0) || (libraryTab === "resolved" && plan.annotation_count > 0 && plan.open_annotation_count === 0);
      return matchesSearch && matchesStatus && matchesDiscipline && matchesFolder && matchesTab;
    });
  }, [currentFolderId, currentFolderPath, disciplineFilter, folderById, isSearchingGlobally, libraryTab, plans, search, statusFilter]);

  const handlePageCountChange = useCallback((count: number) => setPageCount(Math.max(1, count)), []);

  const planLocationLabel = (plan: PlanoListItem) => {
    if (!plan.carpeta_id) return "Raíz";
    const folderName = folderById.get(plan.carpeta_id)?.nombre || "Carpeta";
    const subdirs = planDirectorySegments(plan);
    return subdirs.length ? `${folderName} / ${subdirs.join(" / ")}` : folderName;
  };

  const openUploadDialog = () => {
    uploadReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setUploadFile(undefined);
    setUploadForm({ titulo: "", numero: "", disciplina: "", revision: "", status: "Vigente" });
    if (fileInputRef.current) fileInputRef.current.value = "";
    setUploadOpen(true);
  };
  const openFolderUploadDialog = () => {
    uploadReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFolderUploadEntries([]);
    setFolderUploadOpen(true);
  };
  const openCreateFolderDialog = () => {
    setNewFolderName("");
    setCreateFolderOpen(true);
  };
  const openMoveDialog = (plan: PlanoListItem | PlanoDetail) => {
    setMoveTarget(plan);
    setMoveFolderSelection(plan.carpeta_id || "root");
  };
  const restoreUploadFocus = (event: Event) => {
    const trigger = uploadReturnFocusRef.current;
    uploadReturnFocusRef.current = null;
    if (!trigger?.isConnected) return;
    event.preventDefault();
    trigger.focus();
  };

  const handleCreateFolder = async () => {
    if (!projectId || !newFolderName.trim()) return;
    setFolderSaving(true);
    try {
      const folderId = await createFolder({ proyecto: projectId, nombre: newFolderName });
      setCreateFolderOpen(false);
      toast.success("Carpeta creada");
      navigatePlanLocation(folderId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible crear la carpeta");
    } finally {
      setFolderSaving(false);
    }
  };

  const handleRenameFolder = async () => {
    if (!renameFolderTarget || !renameFolderName.trim()) return;
    setFolderSaving(true);
    try {
      await renameFolder({ carpeta_id: renameFolderTarget._id, nombre: renameFolderName });
      setRenameFolderTarget(undefined);
      toast.success("Carpeta renombrada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible renombrar la carpeta");
    } finally {
      setFolderSaving(false);
    }
  };

  const handleMovePlan = async () => {
    if (!moveTarget) return;
    setMovingPlan(true);
    try {
      await movePlanToFolder({
        plano_id: moveTarget._id,
        carpeta_id: moveFolderSelection === "root" ? undefined : (moveFolderSelection as Id<"plano_carpetas">),
      });
      setMoveTarget(undefined);
      toast.success("Plano movido");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible mover el plano");
    } finally {
      setMovingPlan(false);
    }
  };

  const handleFolderDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canWrite || folderUploadOpen || uploadOpen || !Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    folderDragDepthRef.current += 1;
    setIsDraggingFolder(true);
  };
  const handleFolderDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canWrite || !Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const handleFolderDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!isDraggingFolder) return;
    event.preventDefault();
    folderDragDepthRef.current = Math.max(0, folderDragDepthRef.current - 1);
    if (folderDragDepthRef.current === 0) setIsDraggingFolder(false);
  };
  const handleFolderDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    if (!canWrite) return;
    event.preventDefault();
    folderDragDepthRef.current = 0;
    setIsDraggingFolder(false);
    try {
      const entries = await collectDroppedPlanFiles(event.dataTransfer);
      if (entries.length === 0) return toast.error("La carpeta no contiene archivos");
      setFolderUploadEntries(entries);
      setFolderUploadOpen(true);
    } catch {
      toast.error("No fue posible leer la carpeta seleccionada");
    }
  };

  const handleFileSelection = (file?: File) => {
    if (!file) return;
    const rule = currentFolderId
      ? {
          ...PLAN_UPLOAD_RULE,
          accept: "application/pdf,.pdf",
          allowedExtensions: ["pdf"],
          allowedMimeTypes: ["application/pdf", "application/x-pdf"],
          invalidTypeMessage: "Las carpetas de planos solo admiten archivos PDF.",
        }
      : PLAN_UPLOAD_RULE;
    const error = validateAttachmentFile(file, rule);
    if (error) return toast.error(error);
    setUploadFile(file);
    setUploadForm((current) => ({ ...current, titulo: current.titulo || fileTitle(file.name) }));
  };
  const handleUpload = async () => {
    if (!projectId || !uploadFile || !uploadForm.titulo.trim()) return toast.error("Selecciona un archivo y escribe un título");
    setUploading(true);
    try {
      const uploadUrl = await generateUploadUrl({ proyecto: projectId });
      const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": uploadFile.type }, body: uploadFile });
      if (!response.ok) throw new Error("No fue posible subir el archivo");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      const newPlanId = await createPlan({
        proyecto: projectId,
        carpeta_id: currentFolderId,
        ruta_relativa: currentFolderId
          ? [...currentFolderPath, uploadFile.name].join("/")
          : undefined,
        storage_id: storageId,
        nombre_archivo: uploadFile.name,
        titulo: uploadForm.titulo,
        numero: uploadForm.numero || undefined,
        disciplina: uploadForm.disciplina || undefined,
        revision: uploadForm.revision || undefined,
        status: uploadForm.status,
        type: uploadFile.type,
        size: uploadFile.size,
      });
      setUploadOpen(false);
      toast.success("Plano cargado");
      navigate(`/proyecto/${projectId}/planos/${newPlanId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible cargar el plano");
    } finally {
      setUploading(false);
    }
  };
  const handleEdit = async () => {
    if (!selectedPlanId || !editForm.titulo.trim()) return;
    setEditing(true);
    try {
      await updatePlanMetadata({ plano_id: selectedPlanId, titulo: editForm.titulo, numero: editForm.numero || undefined, disciplina: editForm.disciplina || undefined, revision: editForm.revision || undefined, status: editForm.status });
      setEditOpen(false);
      toast.success("Datos del plano actualizados");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible actualizar el plano");
    } finally {
      setEditing(false);
    }
  };
  const handleSelectAnnotation = (annotationId: string) => {
    runWithCommentExitGuard(() => {
      const annotation = planDetail?.annotations.find((item) => item._id === annotationId);
      if (annotation) setPage(annotation.pagina);
      setSelectedAnnotationId(annotationId);
      setDetailTab("annotations");
      setTool("select");
      if (selectedPlanId) {
        updateParams({ annotation: annotationId, tab: null }, { replace: false });
      }
    });
  };
  const handleSaveAnnotation = async () => {
    if (annotationSubmitLockRef.current || !selectedPlanId || !annotationDraft || !annotationText.trim()) return;
    annotationSubmitLockRef.current = true;
    setAnnotationSubmitting(true);
    try {
      const annotationId = await createAnnotation({
        plano_id: selectedPlanId,
        ...annotationDraft,
        color: annotationColor,
        label: annotationDraft.tipo === "text" ? annotationLabel.trim() || undefined : undefined,
        comentario: annotationText,
        mentions: annotationMentions,
      });
      setAnnotationDraft(undefined);
      setAnnotationText("");
      setAnnotationLabel("");
      setAnnotationMentions([]);
      setSelectedAnnotationId(annotationId);
      setTool("select");
      setDetailTab("annotations");
      updateParams({ annotation: annotationId, tab: null }, { replace: false });
      toast.success("Anotación agregada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible guardar la anotación");
    } finally {
      annotationSubmitLockRef.current = false;
      setAnnotationSubmitting(false);
    }
  };

  const openEditAnnotation = (annotation: PlanoAnnotation) => {
    setEditAnnotationTarget(annotation);
    setEditAnnotationText(annotation.comentario);
    setEditAnnotationLabel(annotation.label || "");
    setEditAnnotationColor(annotationDotColor(annotation));
    setEditAnnotationMentions(
      (annotation.mentioned_users || []).flatMap((m) =>
        typeof m.start === "number" && typeof m.end === "number" && m.label
          ? [{ user_id: m.user_id, start: m.start, end: m.end, label: m.label }]
          : [],
      ),
    );
  };

  const handleSaveEditAnnotation = async () => {
    if (!editAnnotationTarget || !editAnnotationText.trim()) return;
    setEditAnnotationSaving(true);
    try {
      await updateAnnotation({
        anotacion_id: editAnnotationTarget._id,
        comentario: editAnnotationText,
        color: editAnnotationColor,
        label: editAnnotationTarget.tipo === "text" ? editAnnotationLabel.trim() || undefined : undefined,
        mentions: editAnnotationMentions,
      });
      setEditAnnotationTarget(undefined);
      toast.success("Anotación actualizada");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible actualizar la anotación");
    } finally {
      setEditAnnotationSaving(false);
    }
  };

  const handleSaveCalibration = async () => {
    if (!selectedPlanId || !calibrationDraft) return;
    const distance = Number(calibrationDistance);
    if (!Number.isFinite(distance) || distance <= 0) {
      toast.error("Ingresa una distancia real mayor a 0");
      return;
    }
    setCalibrationSaving(true);
    try {
      await setCalibration({
        plano_id: selectedPlanId,
        pagina: page,
        point_a: calibrationDraft.point_a,
        point_b: calibrationDraft.point_b,
        aspect_ratio: calibrationDraft.aspect_ratio,
        known_distance: distance,
        unit: calibrationUnit,
      });
      setCalibrationDraft(null);
      setTool("measure_line");
      toast.success(`Escala calibrada en página ${page}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible calibrar la escala");
    } finally {
      setCalibrationSaving(false);
    }
  };

  const handleSaveMeasurementAnnotation = async () => {
    if (!selectedPlanId || !activeMeasurementSummary || measurementPoints.length < 2) return;
    setSavingMeasurement(true);
    try {
      const label = activeMeasurementSummary.formatted;
      await createAnnotation({
        plano_id: selectedPlanId,
        pagina: page,
        tipo: activeMeasurementSummary.kind,
        puntos: measurementPoints,
        color: "#0891B2",
        label,
        measure_value: Number(activeMeasurementSummary.value.toFixed(4)),
        measure_unit: activeMeasurementSummary.unit,
        comentario:
          activeMeasurementSummary.kind === "measurement_area"
            ? `Medición de área: ${label}`
            : `Medición lineal: ${label}`,
      });
      setMeasurementPoints([]);
      setTool("select");
      toast.success(`Medición guardada (${label})`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible guardar la medición");
    } finally {
      setSavingMeasurement(false);
    }
  };

  const handleToggleAnnotationStatus = async (annotation: PlanoAnnotation) => {
    try {
      await setAnnotationStatus({ anotacion_id: annotation._id, status: annotation.status === "Resuelta" ? "Abierta" : "Resuelta" });
      toast.success(annotation.status === "Resuelta" ? "Anotación reabierta" : "Anotación resuelta");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible cambiar el estado");
    }
  };
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === "plan") {
        await removePlan({ plano_id: deleteTarget.id });
        navigate(`/proyecto/${projectId}/planos`);
        toast.success("Plano eliminado");
      } else if (deleteTarget.type === "folder") {
        await deleteFolder({ carpeta_id: deleteTarget.id });
        if (currentFolderId === deleteTarget.id) navigatePlanLocation();
        toast.success("Carpeta eliminada");
      } else {
        await removeAnnotation({ anotacion_id: deleteTarget.id });
        setSelectedAnnotationId(undefined);
        updateParams({ annotation: null }, { replace: true });
        toast.success("Anotación eliminada");
      }
      setDeleteTarget(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible eliminar el registro");
    } finally {
      setDeleting(false);
    }
  };

  if (!projectId || project === null) {
    return <div className="flex min-h-screen items-center justify-center bg-card text-sm text-muted-foreground">Proyecto no encontrado o sin acceso.</div>;
  }
  if (selectedPlanId && usingOfflineViewer && cachedCurrentPlan) {
    const offlineAnnotations = parseCachedJson<PlanoAnnotation[]>(cachedCurrentPlan.annotationsJson, []);
    const offlineLinks = parseCachedJson<PlanoAnnotationLinkItem[]>(cachedCurrentPlan.linksJson, []);
    const offlineLinkCounts: Record<string, number> = {};
    for (const l of offlineLinks) offlineLinkCounts[l.anotacion_id] = (offlineLinkCounts[l.anotacion_id] || 0) + 1;
    return (
      <div className="min-h-screen bg-card text-left">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning/10 px-6 py-2.5 text-xs text-foreground">
          <span className="inline-flex items-center gap-2 font-medium">
            <WifiOff className="h-4 w-4" aria-hidden="true" />
            Modo sin conexión · Solo lectura ({cachedCurrentPlan.revision ? `Rev. ${cachedCurrentPlan.revision}` : "Copia local"})
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => navigate(appRoutes.planos(projectId))} className="h-7 rounded-sm bg-card text-xs shadow-none">
            Volver a biblioteca
          </Button>
        </div>
        <div className="border-b border-border px-6 py-4">
          <h1 className="text-2xl font-normal text-foreground">{cachedCurrentPlan.titulo}</h1>
          <p className="mt-1 text-xs text-subtle-foreground">
            {[cachedCurrentPlan.numero && `No. ${cachedCurrentPlan.numero}`, cachedCurrentPlan.disciplina, formatBytes(cachedCurrentPlan.size)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="grid min-h-[calc(100vh-11rem)] xl:grid-cols-[minmax(0,1fr)_360px]">
          <section className="flex min-w-0 flex-col border-b border-border xl:border-b-0 xl:border-r">
            <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border bg-card px-4 py-2">
              <div className="flex items-center rounded-sm border border-border bg-card">
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" onClick={() => setZoom((v) => Math.max(MIN_ZOOM, Number((v - ZOOM_STEP).toFixed(2))))}><ZoomOut className="h-4 w-4" /></Button>
                <span className="min-w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" onClick={() => setZoom((v) => Math.min(MAX_ZOOM, Number((v + ZOOM_STEP).toFixed(2))))}><ZoomIn className="h-4 w-4" /></Button>
              </div>
              <div className="flex items-center rounded-sm border border-border bg-card">
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" onClick={() => setPage((v) => Math.max(1, v - 1))} disabled={page <= 1}><ChevronLeft className="h-4 w-4" /></Button>
                <span className="min-w-14 text-center text-xs tabular-nums">{page} / {pageCount ?? "…"}</span>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" onClick={() => setPage((v) => Math.min(pageCount ?? v + 1, v + 1))} disabled={pageCount === undefined || page >= pageCount}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-muted/40 p-4 lg:p-6">
              <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" /></div>}>
                <PlanCanvas
                  url={offlineBlobUrl!}
                  mimeType={cachedCurrentPlan.mimeType}
                  page={page}
                  zoom={zoom}
                  rotation={rotation}
                  tool="select"
                  annotations={offlineAnnotations}
                  linkCountsByAnnotation={offlineLinkCounts}
                  selectedAnnotationId={selectedAnnotationId}
                  readOnly
                  onPageCountChange={handlePageCountChange}
                  onZoomChange={setZoom}
                  onDraft={() => undefined}
                  onSelectAnnotation={(id) => setSelectedAnnotationId(id)}
                />
              </Suspense>
            </div>
          </section>
          <aside className="space-y-3 overflow-y-auto p-4">
            <h2 className="text-sm font-medium text-foreground">Anotaciones guardadas ({offlineAnnotations.length})</h2>
            {offlineAnnotations.length === 0 ? (
              <p className="text-xs text-muted-foreground">No hay anotaciones en la copia local.</p>
            ) : (
              offlineAnnotations.map((ann) => (
                <button
                  key={ann._id}
                  type="button"
                  onClick={() => { setPage(ann.pagina); setSelectedAnnotationId(ann._id); }}
                  className={cn("w-full rounded-sm border p-3 text-left text-xs", selectedAnnotationId === ann._id ? "border-foreground bg-muted/40" : "border-border bg-card")}
                >
                  <p className="font-medium text-foreground">P{ann.pagina} · {annotationName(ann.tipo)}</p>
                  <p className="mt-1 text-muted-foreground">{ann.comentario}</p>
                </button>
              ))
            )}
          </aside>
        </div>
      </div>
    );
  }
  if (project === undefined || plans === undefined || planFolders === undefined || currentUser === undefined || (selectedPlanId && planDetail === undefined)) {
    return <div className="flex min-h-screen items-center justify-center bg-card"><Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" /></div>;
  }
  if (planoId && (!hasValidPlanId || planDetail === null)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-card px-4 text-center">
        <p className="text-sm text-muted-foreground">No se encontró el plano o no tienes acceso.</p>
        <Button type="button" variant="outline" onClick={() => navigate(appRoutes.planos(projectId), { replace: true })}>
          Volver a la biblioteca de planos
        </Button>
      </div>
    );
  }

  const restorePlanActionFocus = (event: Event) => {
    const trigger = planActionReturnFocusRef.current;
    planActionReturnFocusRef.current = null;
    if (!trigger?.isConnected) return;
    event.preventDefault();
    trigger.focus();
  };

  const sharedDialogs = (
    <>
      <Dialog open={Boolean(calibrationDraft)} onOpenChange={(open) => !open && !calibrationSaving && setCalibrationDraft(null)}>
        <DialogContent className="max-w-md rounded-sm">
          <DialogHeader>
            <DialogTitle>Calibrar escala (Página {page})</DialogTitle>
            <DialogDescription>Ingresa la distancia real correspondiente a la línea que trazaste sobre el plano.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[1fr_110px] gap-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="cal-distance">Distancia real</Label>
              <Input
                id="cal-distance"
                type="number"
                step="0.01"
                min="0.01"
                value={calibrationDistance}
                onChange={(e) => setCalibrationDistance(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void handleSaveCalibration(); }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Unidad</Label>
              <Select value={calibrationUnit} onValueChange={(v) => setCalibrationUnit(v as MeasureUnit)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="m">Metros (m)</SelectItem>
                  <SelectItem value="cm">cm</SelectItem>
                  <SelectItem value="mm">mm</SelectItem>
                  <SelectItem value="ft">Pies (ft)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCalibrationDraft(null)} disabled={calibrationSaving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSaveCalibration()} disabled={calibrationSaving}>
              {calibrationSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar escala
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(annotationDraft)} onOpenChange={(open) => {
        if (!open && !annotationSubmitting) {
          setAnnotationDraft(undefined);
          setAnnotationText("");
          setAnnotationLabel("");
          setAnnotationMentions([]);
        }
      }}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Nueva anotación ({annotationDraft ? annotationName(annotationDraft.tipo) : ""})</DialogTitle>
            <DialogDescription>Describe la observación marcada en la página {annotationDraft?.pagina}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Color de marcado</Label>
              <ColorSwatchPicker value={annotationColor} onChange={setAnnotationColor} />
            </div>
            {annotationDraft?.tipo === "text" && (
              <div className="space-y-2">
                <Label htmlFor="annotation-label">Etiqueta visible en plano (opcional)</Label>
                <Input
                  id="annotation-label"
                  value={annotationLabel}
                  onChange={(event) => setAnnotationLabel(event.target.value)}
                  placeholder="Ej. Revisar eje B-3"
                  maxLength={120}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="annotation-comment">Observación</Label>
              <MentionCommentComposer
                id="annotation-comment"
                autoFocus
                value={annotationText}
                mentions={annotationMentions}
                mentionableUsers={composerUsers}
                submitting={annotationSubmitting}
                onChange={(value, mentions) => {
                  setAnnotationText(value);
                  setAnnotationMentions(mentions);
                }}
                onSubmit={handleSaveAnnotation}
                placeholder="Ej. Verificar dimensión de vano con @integrante antes de ejecutar"
                rows={4}
                maxLength={2000}
                hideSubmit
              />
              <p className="text-right text-xs text-subtle-foreground">{annotationText.length}/2000</p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => {
              setAnnotationDraft(undefined);
              setAnnotationText("");
              setAnnotationLabel("");
              setAnnotationMentions([]);
            }} disabled={annotationSubmitting}>Cancelar</Button>
            <Button type="button" onClick={handleSaveAnnotation} disabled={annotationSubmitting || !annotationText.trim()}>
              {annotationSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar anotación
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editAnnotationTarget)} onOpenChange={(open) => !open && !editAnnotationSaving && setEditAnnotationTarget(undefined)}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Editar anotación</DialogTitle>
            <DialogDescription>Actualiza la observación o color de la anotación.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Color de marcado</Label>
              <ColorSwatchPicker value={editAnnotationColor} onChange={setEditAnnotationColor} />
            </div>
            {editAnnotationTarget?.tipo === "text" && (
              <div className="space-y-2">
                <Label htmlFor="edit-annotation-label">Etiqueta visible en plano</Label>
                <Input
                  id="edit-annotation-label"
                  value={editAnnotationLabel}
                  onChange={(event) => setEditAnnotationLabel(event.target.value)}
                  maxLength={120}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="edit-annotation-comment">Observación</Label>
              <MentionCommentComposer
                id="edit-annotation-comment"
                value={editAnnotationText}
                mentions={editAnnotationMentions}
                mentionableUsers={composerUsers}
                submitting={editAnnotationSaving}
                onChange={(value, mentions) => {
                  setEditAnnotationText(value);
                  setEditAnnotationMentions(mentions);
                }}
                onSubmit={handleSaveEditAnnotation}
                rows={4}
                maxLength={2000}
                hideSubmit
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditAnnotationTarget(undefined)} disabled={editAnnotationSaving}>Cancelar</Button>
            <Button type="button" onClick={handleSaveEditAnnotation} disabled={editAnnotationSaving || !editAnnotationText.trim()}>
              {editAnnotationSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-2xl rounded-sm" onCloseAutoFocus={restorePlanActionFocus}>
          <DialogHeader><DialogTitle>Editar datos del plano</DialogTitle><DialogDescription>Actualiza la identificación y el estado documental.</DialogDescription></DialogHeader>
          <PlanFormFields form={editForm} setForm={setEditForm} includeArchived prefix="edit-plan" />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={editing}>Cancelar</Button>
            <Button type="button" onClick={handleEdit} disabled={editing || !editForm.titulo.trim()}>{editing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar cambios</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(moveTarget)} onOpenChange={(open) => !open && !movingPlan && setMoveTarget(undefined)}>
        <DialogContent className="max-w-md rounded-sm" onCloseAutoFocus={restorePlanActionFocus}>
          <DialogHeader>
            <DialogTitle>Mover plano a carpeta</DialogTitle>
            <DialogDescription>Selecciona la ubicación destino para “{moveTarget?.titulo}”.</DialogDescription>
          </DialogHeader>
          {moveTarget && moveTarget.type !== "application/pdf" ? (
            <p className="rounded-sm border border-warning/30 bg-warning/10 p-3 text-sm text-foreground">
              Las carpetas de planos solo admiten archivos PDF. Este archivo es una imagen y debe permanecer en la raíz.
            </p>
          ) : (
            <div className="space-y-2 py-2">
              <Label htmlFor="move-plan-folder">Ubicación destino</Label>
              <Select value={moveFolderSelection} onValueChange={setMoveFolderSelection}>
                <SelectTrigger id="move-plan-folder"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="root">Raíz (Sin carpeta)</SelectItem>
                  {(planFolders || []).map((folder) => (
                    <SelectItem key={folder._id} value={folder._id}>{folder.nombre}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMoveTarget(undefined)} disabled={movingPlan}>Cancelar</Button>
            <Button
              type="button"
              onClick={handleMovePlan}
              disabled={movingPlan || Boolean(moveTarget && moveTarget.type !== "application/pdf" && moveFolderSelection !== "root")}
            >
              {movingPlan && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Mover plano
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(undefined)}>
        <AlertDialogContent className="max-w-md rounded-sm" onCloseAutoFocus={restorePlanActionFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.type === "plan"
                ? "Eliminar plano"
                : deleteTarget?.type === "folder"
                  ? "Eliminar carpeta"
                  : "Eliminar anotación"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.type === "plan"
                ? `Se eliminará “${deleteTarget.name}”, todas sus anotaciones, comentarios y el archivo. Esta acción no se puede deshacer.`
                : deleteTarget?.type === "folder"
                  ? `Se eliminará la carpeta vacía “${deleteTarget.name}”. Esta acción no se puede deshacer.`
                  : "Se eliminará la anotación y toda su conversación. Esta acción no se puede deshacer."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} style={{ backgroundColor: UI_COLORS.danger }}>{deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {selectedPlanId && planDetail && (
        <DocumentHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          title={`Revisiones · ${planDetail.titulo}`}
          subtitle="Consulta versiones anteriores del plano o sube una nueva revisión."
          currentFile={{
            name: planDetail.nombre_archivo,
            url: planDetail.url,
            mimeType: planDetail.type,
            revision: planDetail.revision,
            size: planDetail.size,
            updatedAt: planDetail.updated_at || planDetail.created_at,
          }}
          versions={
            planRevisions
              ? (planRevisions.map((entry) => ({
                  id: entry._id,
                  name: entry.nombre_archivo,
                  url: entry.url,
                  mimeType: entry.type,
                  size: entry.size,
                  revision: entry.revision,
                  note: entry.nota,
                  replacedAt: entry.replaced_at,
                  replacedByName: entry.replaced_by_name,
                })) as DocumentVersionEntry[])
              : undefined
          }
          canReplace={canManagePlan}
          showRevisionFields
          defaultRevision={planDetail.revision || ""}
          validationRule={
            planDetail.carpeta_id
              ? {
                  ...PLAN_UPLOAD_RULE,
                  accept: "application/pdf,.pdf",
                  allowedExtensions: ["pdf"],
                  allowedMimeTypes: ["application/pdf", "application/x-pdf"],
                  invalidTypeMessage: "Las carpetas de planos solo admiten archivos PDF.",
                }
              : PLAN_UPLOAD_RULE
          }
          onReplaceFile={async ({ file, revision, nota }) => {
            if (!projectId) return;
            const rule = planDetail.carpeta_id
              ? {
                  ...PLAN_UPLOAD_RULE,
                  accept: "application/pdf,.pdf",
                  allowedExtensions: ["pdf"],
                  allowedMimeTypes: ["application/pdf", "application/x-pdf"],
                  invalidTypeMessage: "Las carpetas de planos solo admiten archivos PDF.",
                }
              : PLAN_UPLOAD_RULE;
            const { storageId, contentType } = await uploadFileToConvexStorage(
              file,
              () => generateUploadUrl({ proyecto: projectId }),
              rule,
            );
            await replacePlanFile({
              plano_id: planDetail._id,
              storage_id: storageId,
              nombre_archivo: file.name,
              type: contentType,
              size: file.size,
              revision,
              nota,
            });
            setSelectedRevisionId(null);
            setCompareRevisionId(null);
          }}
          changeHistoryTabLabel="Cambios y anotaciones"
          changeHistoryContent={
            <EntityChangeHistoryPanel
              entityType="plano"
              entityId={planDetail._id}
              compact
              squareModal
            />
          }
        />
      )}
    </>
  );

  if (selectedPlanId && planDetail) {
    const canDraw = canWrite && !isViewingArchived && !compareRevision;
    const viewsCount = planViews?.length ?? 0;

    return (
      <div className="min-h-screen bg-card text-left">
        <div className="border-b border-border px-6 py-5 lg:px-10">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <button type="button" onClick={() => runWithCommentExitGuard(() => navigate(`/proyecto/${projectId}/planos`))} className="mb-2 inline-flex items-center gap-2 text-sm text-subtle-foreground hover:text-foreground">
                <ArrowLeft className="h-4 w-4" />Biblioteca de planos
              </button>
              <p className="text-xs text-muted-foreground">{project?.nombre} · Plano</p>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <h1 className="truncate text-2xl font-normal text-foreground lg:text-3xl">{planDetail.titulo}</h1>
                <span className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1 text-xs text-subtle-foreground">
                  <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: planStatusColor(planDetail.status) }} />{planDetail.status}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-subtle-foreground">
                {[planDetail.numero && `No. ${planDetail.numero}`, planDetail.disciplina, planDetail.revision && `Rev. ${planDetail.revision}`, formatBytes(planDetail.size)].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
              {(() => {
                const isCached = Boolean(cachedCurrentPlan);
                const isOutdated = Boolean(
                  cachedCurrentPlan && isCachedPlanOutdated(cachedCurrentPlan, planDetail),
                );
                const isDownloading = offlinePlanos.downloadingIds.has(planDetail._id);
                return (
                  <Button
                    type="button"
                    variant="outline"
                    size="action"
                    data-viewer-readonly-allow="true"
                    disabled={isDownloading}
                    onClick={() => {
                      if (isCached && !isOutdated) {
                        void offlinePlanos.removePlanOffline(planDetail._id);
                      } else {
                        void offlinePlanos.downloadPlan({
                          ...planDetail,
                          annotations: planDetail.annotations,
                          comments: planDetail.comments,
                          links: planLinks || [],
                        });
                      }
                    }}
                    className={cn(
                      "gap-1.5 rounded-sm bg-card shadow-none",
                      isCached && !isOutdated
                        ? "border-success/40 text-success"
                        : isOutdated
                          ? "border-warning/50 text-warning"
                          : "text-subtle-foreground",
                    )}
                    title={
                      isCached && !isOutdated
                        ? "Disponible sin conexión (clic para quitar copia local)"
                        : isOutdated
                          ? "Hay una nueva revisión disponible (clic para actualizar copia offline)"
                          : "Descargar para consulta sin conexión"
                    }
                  >
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : isCached && !isOutdated ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">
                      {isOutdated ? "Actualizar offline" : isCached ? "Offline" : "Guardar offline"}
                    </span>
                  </Button>
                );
              })()}
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="action"
                    data-viewer-readonly-allow="true"
                    className="gap-1.5 rounded-sm bg-card text-subtle-foreground shadow-none"
                    title="Ver historial de lecturas"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span className="tabular-nums">Visto por {viewsCount}</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 rounded-sm p-3" data-viewer-readonly-allow="true">
                  <p className="text-xs font-medium text-foreground">Lecturas registradas</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Última vez que cada integrante abrió este plano.</p>
                  <div className="mt-3 max-h-60 space-y-2 overflow-y-auto">
                    {!planViews || planViews.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Sin lecturas registradas aún.</p>
                    ) : (
                      planViews.map((view) => (
                        <div key={view._id} className="flex items-start justify-between gap-2 border-b border-border pb-2 text-xs last:border-b-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{view.user_name}</p>
                            <p className="text-[11px] text-muted-foreground">{formatDateTime(view.viewed_at)}</p>
                          </div>
                          <Badge
                            variant="outline"
                            className={cn(
                              "shrink-0 rounded-sm px-1.5 py-0 text-[10px] font-normal",
                              view.is_current_revision ? "border-success/40 text-success" : "text-subtle-foreground",
                            )}
                          >
                            {view.is_current_revision
                              ? (view.revision ? `Rev. ${view.revision}` : "Vigente")
                              : (view.revision ? `Rev. ${view.revision} (ant.)` : "Anterior")}
                          </Badge>
                        </div>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>
              <CopyLinkButton
                path={appRoutes.planos(projectId, {
                  planoId: selectedPlanId,
                  annotation: selectedAnnotationId,
                  tab:
                    !selectedAnnotationId && detailTab === "comments"
                      ? "comments"
                      : undefined,
                })}
                size="action"
              />
              <MentionNotificationCenter projectId={projectId} compact />
              <PlanViewerActions
                key={planDetail._id}
                title={planDetail.titulo}
                url={planDetail.url}
                fileName={planDetail.nombre_archivo}
                canManage={canManagePlan}
                busy={editing || deleting || movingPlan}
                onHistory={(trigger) => { planActionReturnFocusRef.current = trigger; setHistoryOpen(true); }}
                onEdit={(trigger) => { planActionReturnFocusRef.current = trigger; setEditOpen(true); }}
                onMove={(trigger) => { planActionReturnFocusRef.current = trigger; openMoveDialog(planDetail); }}
                onDelete={(trigger) => { planActionReturnFocusRef.current = trigger; setDeleteTarget({ type: "plan", id: planDetail._id, name: planDetail.titulo }); }}
              />
            </div>
          </div>
        </div>

        <div className="grid min-h-[calc(100vh-12rem)] xl:grid-cols-[minmax(0,1fr)_390px]">
          <section className="flex min-w-0 flex-col border-b border-border xl:border-b-0 xl:border-r">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2.5 lg:px-4">
              <div className="flex flex-wrap items-center gap-1">
                {TOOL_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const active = tool === option.id;
                  const disabled = !canDraw && option.id !== "select";
                  return (
                    <Button
                      key={option.id}
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => setTool(option.id)}
                      className={cn(
                        "h-10 min-w-10 gap-1.5 rounded-sm px-2.5 text-xs font-normal lg:h-9",
                        active ? "bg-muted font-medium text-foreground" : "bg-card text-subtle-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                      title={`${option.label} (${option.shortcut})`}
                      aria-label={`${option.label} (${option.shortcut})`}
                      aria-pressed={active}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden 2xl:inline">{option.label.split(" ")[0]}</span>
                    </Button>
                  );
                })}

                {canDraw && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="ml-1 h-10 w-10 rounded-sm border-border bg-card p-0 shadow-none lg:h-9 lg:w-9"
                        title="Color de marcado"
                        aria-label="Color de marcado"
                      >
                        <span className="h-4 w-4 rounded-sm border border-border" style={{ backgroundColor: activeColor }} />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-auto rounded-sm p-2.5">
                      <p className="mb-2 text-[11px] font-medium text-muted-foreground">Color de marcado</p>
                      <ColorSwatchPicker value={activeColor} onChange={setActiveColor} compact />
                    </PopoverContent>
                  </Popover>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-viewer-readonly-allow="true"
                  onClick={() => setShowAnnotations((v) => !v)}
                  className={cn(
                    "ml-1 h-10 gap-1.5 rounded-sm px-2.5 text-xs font-normal lg:h-9",
                    showAnnotations ? "text-subtle-foreground hover:text-foreground" : "bg-muted text-foreground",
                  )}
                  title={showAnnotations ? "Ocultar anotaciones" : "Mostrar anotaciones"}
                  aria-label={showAnnotations ? "Ocultar anotaciones" : "Mostrar anotaciones"}
                  aria-pressed={!showAnnotations}
                >
                  {showAnnotations ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                </Button>

                {canDraw && (
                  <div className="ml-1 flex items-center gap-0.5 border-l border-border pl-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (!currentCalibration) {
                          setTool("calibrate");
                        } else {
                          setTool(tool === "measure_line" ? "select" : "measure_line");
                        }
                      }}
                      className={cn(
                        "h-10 gap-1 rounded-sm px-2 text-xs font-normal lg:h-9",
                        (tool === "measure_line" || tool === "calibrate") && "bg-muted font-medium text-foreground",
                      )}
                      title="Medir distancia (M)"
                      aria-label="Medir distancia"
                    >
                      <Ruler className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (!currentCalibration) {
                          setTool("calibrate");
                        } else {
                          setTool(tool === "measure_area" ? "select" : "measure_area");
                        }
                      }}
                      className={cn(
                        "h-10 gap-1 rounded-sm px-2 text-xs font-normal lg:h-9",
                        tool === "measure_area" && "bg-muted font-medium text-foreground",
                      )}
                      title="Medir área"
                      aria-label="Medir área"
                    >
                      <Pentagon className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <PlanVersionSelector
                  currentRevisionLabel={planDetail.revision}
                  currentFileName={planDetail.nombre_archivo}
                  currentUpdatedAt={planDetail.updated_at || planDetail.created_at}
                  revisions={planRevisions}
                  selectedRevisionId={selectedRevisionId}
                  compareRevisionId={compareRevisionId}
                  canManage={canManagePlan}
                  onSelectRevision={(revId) => {
                    setCompareRevisionId(null);
                    setSelectedRevisionId(revId);
                    setSelectedAnnotationId(undefined);
                  }}
                  onStartCompare={(revId) => {
                    setSelectedRevisionId(null);
                    setCompareRevisionId(revId);
                    setTool("select");
                  }}
                  onOpenUploadRevision={() => setHistoryOpen(true)}
                />

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  data-viewer-readonly-allow="true"
                  className="h-10 w-10 rounded-sm border-border bg-card shadow-none lg:h-9 lg:w-9"
                  onClick={() => setRotation((r) => (((r + 90) % 360) as PdfRotation))}
                  title="Rotar 90°"
                  aria-label="Rotar 90°"
                >
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                </Button>

                <div className="flex min-h-10 items-center rounded-sm border border-border bg-card lg:min-h-9" data-viewer-readonly-allow="true">
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-9 rounded-sm lg:h-8 lg:w-8" onClick={() => setZoom((value) => Math.max(MIN_ZOOM, Number((value - ZOOM_STEP).toFixed(2))))} disabled={zoom <= MIN_ZOOM} aria-label="Alejar"><ZoomOut className="h-4 w-4" /></Button>
                  <button type="button" onClick={() => setZoom(1)} className="min-h-10 min-w-12 px-1 text-xs tabular-nums text-subtle-foreground lg:min-h-8" title="Ajustar a pantalla (0)">{Math.round(zoom * 100)}%</button>
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-9 rounded-sm lg:h-8 lg:w-8" onClick={() => setZoom((value) => Math.min(MAX_ZOOM, Number((value + ZOOM_STEP).toFixed(2))))} disabled={zoom >= MAX_ZOOM} aria-label="Acercar"><ZoomIn className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-9 rounded-sm border-l border-border lg:h-8 lg:w-8" onClick={() => setZoom(1)} title="Ajustar a pantalla" aria-label="Ajustar a pantalla"><Maximize2 className="h-3.5 w-3.5" /></Button>
                </div>

                <div className="flex min-h-10 items-center rounded-sm border border-border bg-card lg:min-h-9" data-viewer-readonly-allow="true">
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-9 rounded-sm lg:h-8 lg:w-8" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></Button>
                  <span className="min-w-16 text-center text-xs tabular-nums text-subtle-foreground">{page} / {pageCount ?? "…"}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-9 rounded-sm lg:h-8 lg:w-8" onClick={() => setPage((value) => Math.min(pageCount ?? value + 1, value + 1))} disabled={pageCount === undefined || page >= pageCount} aria-label="Página siguiente"><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            </div>

            <PlanRevisionBanner
              revisions={planRevisions || []}
              selectedArchived={selectedArchivedRevision}
              compareRevision={compareRevision}
              compareMode={compareMode}
              compareOpacity={compareOpacity}
              onExitArchived={() => setSelectedRevisionId(null)}
              onStartCompare={(revId) => {
                setSelectedRevisionId(null);
                setCompareRevisionId(revId);
                setTool("select");
              }}
              onChangeCompareRevision={(revId) => setCompareRevisionId(revId)}
              onChangeCompareMode={setCompareMode}
              onChangeCompareOpacity={setCompareOpacity}
              onExitCompare={() => setCompareRevisionId(null)}
            />

            {(tool === "calibrate" || tool === "measure_line" || tool === "measure_area") && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/60 px-4 py-2 text-xs text-foreground">
                <div className="flex flex-wrap items-center gap-2">
                  <Ruler className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" aria-hidden="true" />
                  {tool === "calibrate" ? (
                    <span>Traza una línea sobre una cota conocida para calibrar la escala de la página {page}.</span>
                  ) : tool === "measure_area" ? (
                    <span>
                      Haz clic en los vértices del área ({measurementPoints.length} pts)
                      {activeMeasurementSummary ? <> · Área: <strong className="tabular-nums">{activeMeasurementSummary.formatted}</strong></> : ""}
                    </span>
                  ) : (
                    <span>
                      Haz clic para medir segmentos ({measurementPoints.length} pts)
                      {activeMeasurementSummary ? <> · Distancia: <strong className="tabular-nums">{activeMeasurementSummary.formatted}</strong></> : ""}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentCalibration && tool !== "calibrate" && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setTool("calibrate")} className="h-7 rounded-sm bg-card px-2 text-xs shadow-none">
                      Recalibrar
                    </Button>
                  )}
                  {currentCalibration && tool !== "calibrate" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void clearCalibration({ plano_id: planDetail._id, pagina: page })}
                      className="h-7 rounded-sm px-2 text-xs text-subtle-foreground"
                    >
                      Quitar escala
                    </Button>
                  )}
                  {measurementPoints.length > 0 && (
                    <>
                      <Button type="button" variant="outline" size="sm" onClick={() => setMeasurementPoints((pts) => pts.slice(0, -1))} className="h-7 rounded-sm bg-card px-2 text-xs shadow-none">
                        Deshacer punto
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => setMeasurementPoints([])} className="h-7 rounded-sm bg-card px-2 text-xs shadow-none">
                        Limpiar
                      </Button>
                    </>
                  )}
                  {activeMeasurementSummary && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingMeasurement}
                      onClick={() => void handleSaveMeasurementAnnotation()}
                      className="h-7 rounded-sm px-2.5 text-xs shadow-none"
                    >
                      {savingMeasurement && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                      Guardar medición
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setTool("select")} className="h-7 rounded-sm px-2 text-xs">
                    Cerrar
                  </Button>
                </div>
              </div>
            )}

            <div className="h-[max(18rem,calc(100dvh-18rem))] min-h-0 flex-1 overflow-auto overscroll-contain bg-muted/40 p-4 lg:p-6">
              {activeUrl ? (
                <Suspense fallback={<div className="flex min-h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" /></div>}>
                  <PlanCanvas
                    url={activeUrl}
                    mimeType={activeMimeType}
                    page={page}
                    zoom={zoom}
                    rotation={rotation}
                    tool={canDraw ? tool : "select"}
                    activeColor={activeColor}
                    showAnnotations={showAnnotations}
                    compareUrl={compareRevision?.url ?? null}
                    compareMimeType={compareRevision?.type ?? null}
                    compareOpacity={compareOpacity}
                    compareMode={compareMode}
                    annotations={revisionFilteredAnnotations}
                    linkCountsByAnnotation={linkCountsByAnnotation}
                    selectedAnnotationId={selectedAnnotationId}
                    readOnly={!canDraw}
                    calibration={currentCalibration}
                    measurementPoints={measurementPoints}
                    onMeasurementPointsChange={setMeasurementPoints}
                    onCalibrationDraft={(draft) => {
                      setCalibrationDraft(draft);
                      setCalibrationDistance("1");
                    }}
                    onAspectRatioChange={setSheetAspectRatio}
                    onPageCountChange={handlePageCountChange}
                    onZoomChange={setZoom}
                    onDraft={(draft) => {
                      setAnnotationDraft(draft);
                      setAnnotationColor(draft.color || activeColor);
                      setAnnotationText("");
                      setAnnotationLabel("");
                      setAnnotationMentions([]);
                    }}
                    onSelectAnnotation={handleSelectAnnotation}
                  />
                </Suspense>
              ) : <div className="flex h-full items-center justify-center text-sm text-subtle-foreground">El archivo no está disponible.</div>}
            </div>
          </section>

          <ResponsiveAside title="Anotaciones y comentarios">
            <Tabs value={detailTab} onValueChange={(value) => {
              runWithCommentExitGuard(() => {
                const nextTab = value as "annotations" | "comments";
                setDetailTab(nextTab);
                if (nextTab === "comments") {
                  setSelectedAnnotationId(undefined);
                  updateParams({ tab: "comments", annotation: null }, { replace: true });
                } else {
                  updateParams({ tab: null }, { replace: true });
                }
              });
            }} className="h-full">
              <TabsList aria-label="Revisión del plano" className="grid h-auto w-full grid-cols-2 overflow-visible rounded-none border-b border-border bg-card p-0">
                <TabsTrigger data-viewer-readonly-allow="true" value="annotations" className="min-h-14 gap-1 rounded-none border-b-2 border-transparent bg-card px-1 data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:shadow-none"><Focus className="h-4 w-4 shrink-0" />Anotaciones<span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-subtle-foreground">{revisionFilteredAnnotations.length}</span></TabsTrigger>
                <TabsTrigger data-viewer-readonly-allow="true" value="comments" className="min-h-14 gap-1 rounded-none border-b-2 border-transparent bg-card px-1 data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:shadow-none"><MessageSquare className="h-4 w-4 shrink-0" />Comentarios<span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-subtle-foreground">{generalComments.length}</span></TabsTrigger>
              </TabsList>
              <TabsContent value="annotations" className="m-0">
                <div className="max-h-[calc(100dvh-12rem)] min-h-0 overflow-y-auto p-4">
                  {selectedAnnotation ? (
                    <div className="space-y-5">
                      <button type="button" onClick={() => {
                        runWithCommentExitGuard(() => {
                          setSelectedAnnotationId(undefined);
                          updateParams({ annotation: null }, { replace: true });
                        });
                      }} className="inline-flex items-center gap-2 text-sm text-subtle-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Todas las anotaciones</button>
                      <div className="border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-1 h-3 w-3 shrink-0 rounded-sm border border-border" style={{ backgroundColor: annotationDotColor(selectedAnnotation) }} />
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium text-foreground">{annotationName(selectedAnnotation.tipo)}</p>
                                {selectedAnnotation.revision_storage_id && selectedAnnotation.revision_storage_id !== planDetail.storage_id && (
                                  <Badge variant="outline" className="rounded-sm px-1.5 py-0 text-[10px] font-normal">
                                    {selectedAnnotation.revision_creada ? `Rev. ${selectedAnnotation.revision_creada}` : "Rev. anterior"}
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-subtle-foreground">Página {selectedAnnotation.pagina} · {selectedAnnotation.created_by_name}</p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-2 py-1 text-xs text-subtle-foreground"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: selectedAnnotation.status === "Resuelta" ? UI_COLORS.green : UI_COLORS.blue }} />{selectedAnnotation.status}</span>
                        </div>
                        {selectedAnnotation.label && selectedAnnotation.tipo === "text" && (
                          <p className="mt-3 rounded-sm bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground">
                            Etiqueta: {selectedAnnotation.label}
                          </p>
                        )}
                        <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-foreground"><MentionText comment={selectedAnnotation} /></p>
                        {canWrite && (
                          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                            <AnnotationContextMenu
                              projectId={projectId}
                              plan={planDetail}
                              annotation={selectedAnnotation}
                              mentionableUsers={mentionableUsers || []}
                              canWrite={canWrite}
                              onFocusComment={() => {
                                const input = document.querySelector<HTMLTextAreaElement>("aside textarea");
                                input?.focus();
                              }}
                            />
                            <Button type="button" variant="outline" size="sm" onClick={() => handleToggleAnnotationStatus(selectedAnnotation)} className="gap-2 rounded-sm border-border bg-card text-subtle-foreground shadow-none">
                              {selectedAnnotation.status === "Resuelta" ? <Focus className="h-4 w-4" /> : <Check className="h-4 w-4" />}{selectedAnnotation.status === "Resuelta" ? "Reabrir" : "Resolver"}
                            </Button>
                            {(currentUser?.role === "admin" || currentUser?._id === selectedAnnotation.created_by_id) && (
                              <>
                                <Button type="button" variant="outline" size="sm" onClick={() => openEditAnnotation(selectedAnnotation)} className="gap-2 rounded-sm border-border bg-card text-subtle-foreground shadow-none">
                                  <Pencil className="h-3.5 w-3.5" />Editar
                                </Button>
                                <Button type="button" variant="ghost" size="sm" onClick={() => setDeleteTarget({ type: "annotation", id: selectedAnnotation._id })} className="gap-2 rounded-sm text-danger"><Trash2 className="h-4 w-4" />Eliminar</Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                      <AnnotationLinksPanel
                        projectId={projectId}
                        links={selectedAnnotationLinks}
                        canManageLink={(link) =>
                          canWrite &&
                          (currentUser?.role === "admin" ||
                            currentUser?._id === link.created_by_id ||
                            currentUser?._id === planDetail.uploaded_by_id)
                        }
                        onUnlink={async (linkId) => {
                          try {
                            await unlinkEntity({ link_id: linkId });
                            toast.success("Vínculo eliminado");
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "No fue posible quitar el vínculo");
                          }
                        }}
                      />
                      <div>
                        <h2 className="mb-3 text-sm font-medium text-foreground">Conversación</h2>
                        <CommentThread
                          key={`annotation-${selectedAnnotation._id}`}
                          destination={`Anotación · Página ${selectedAnnotation.pagina} (${annotationName(selectedAnnotation.tipo)})`}
                          description="Conversación de esta anotación del plano."
                          deleteNotice="La anotación y el plano se conservan."
                          available={Boolean(planDetail)}
                          online={online}
                          canCreate={canWrite}
                          mentionableUsers={composerUsers}
                          compact
                          defaultComposer
                          exitGuard={commentExitGuardRef}
                          comments={selectedAnnotationComments.map((c) => ({
                            id: c._id,
                            text: c.comentario,
                            author: c.user_name,
                            createdAt: c.created_at,
                            revision: c.revision ?? 1,
                            canManage: c.can_manage ?? (canWrite && (currentUser?.role === "admin" || currentUser?._id === c.user_id)),
                            mentionedUsers: c.mentioned_users,
                          }))}
                          onAdd={(draft, operationId) =>
                            addComment({
                              plano_id: selectedPlanId,
                              anotacion_id: selectedAnnotation._id,
                              comentario: draft.text,
                              operationId,
                              mentions: draft.mentions,
                            })
                          }
                          onEdit={(original, draft, operationId) =>
                            editComment({
                              comentario_id: original.id as Id<"plano_comentarios">,
                              plano_id: selectedPlanId,
                              comentario: draft.text,
                              expectedRevision: original.revision,
                              operationId,
                              mentions: draft.mentions,
                            })
                          }
                          onDelete={(original, operationId) =>
                            removeComment({
                              comentario_id: original.id as Id<"plano_comentarios">,
                              plano_id: selectedPlanId,
                              expectedRevision: original.revision,
                              operationId,
                            })
                          }
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-1 rounded-sm border border-border bg-muted/40 p-1" data-viewer-readonly-allow="true">
                        {([
                          { id: "all", label: "Todas" },
                          { id: "open", label: "Abiertas" },
                          { id: "current_rev", label: "Solo esta rev." },
                        ] as const).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setAnnotationFilter(item.id)}
                            className={cn(
                              "flex-1 rounded-sm px-2 py-1 text-xs transition",
                              annotationFilter === item.id ? "bg-card font-medium text-foreground shadow-none" : "text-subtle-foreground hover:text-foreground",
                            )}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      {hiddenOldResolvedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setIncludeOldResolved((v) => !v)}
                          className="w-full rounded-sm border border-dashed border-border px-3 py-1.5 text-xs text-subtle-foreground hover:text-foreground"
                          data-viewer-readonly-allow="true"
                        >
                          {includeOldResolved
                            ? `Ocultar ${hiddenOldResolvedCount} resuelta${hiddenOldResolvedCount === 1 ? "" : "s"} de rev. anteriores`
                            : `Mostrar ${hiddenOldResolvedCount} resuelta${hiddenOldResolvedCount === 1 ? "" : "s"} de rev. anteriores`}
                        </button>
                      )}

                      {asideAnnotations.length === 0 ? (
                        <div className="border border-dashed border-border p-8 text-center">
                          <Cloud className="mx-auto h-7 w-7 text-subtle-foreground" />
                          <p className="mt-3 text-sm font-medium text-foreground">Sin anotaciones</p>
                          <p className="mt-1 text-sm text-subtle-foreground">Selecciona una herramienta y marca una observación directamente sobre el plano.</p>
                        </div>
                      ) : asideAnnotations.map((annotation) => {
                        const isFromOlderRev =
                          annotation.revision_storage_id &&
                          annotation.revision_storage_id !== planDetail.storage_id;
                        return (
                          <button key={annotation._id} type="button" onClick={() => handleSelectAnnotation(annotation._id)} className="w-full border border-border bg-card p-3 text-left transition hover:bg-muted/40">
                            <div className="flex items-start gap-3">
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-sm border border-border bg-muted/40 text-xs font-medium text-subtle-foreground">
                                P{annotation.pagina}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: annotationDotColor(annotation) }} />
                                    <span className="text-sm font-medium text-foreground">{annotationName(annotation.tipo)}</span>
                                    {isFromOlderRev && (
                                      <Badge variant="outline" className="rounded-sm px-1 py-0 text-[10px] font-normal">
                                        {annotation.revision_creada ? `Rev. ${annotation.revision_creada}` : "Anterior"}
                                      </Badge>
                                    )}
                                  </span>
                                  <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: annotation.status === "Resuelta" ? UI_COLORS.green : UI_COLORS.blue }} title={annotation.status} />
                                </div>
                                <p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground"><MentionText comment={annotation} /></p>
                                <p className="mt-2 text-xs text-subtle-foreground">{annotation.created_by_name} · {annotation.comment_count} comentario{annotation.comment_count === 1 ? "" : "s"}</p>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="comments" className="m-0">
                <div className="max-h-[calc(100dvh-12rem)] min-h-0 overflow-y-auto p-4">
                  <CommentThread
                    key={`plan-${planDetail._id}`}
                    destination={`Plano · ${planDetail.titulo}`}
                    description="Conversación general de este plano."
                    deleteNotice="El plano y sus anotaciones se conservan."
                    available={Boolean(planDetail)}
                    online={online}
                    canCreate={canWrite}
                    mentionableUsers={composerUsers}
                    compact
                    defaultComposer
                    exitGuard={commentExitGuardRef}
                    comments={generalComments.map((c) => ({
                      id: c._id,
                      text: c.comentario,
                      author: c.user_name,
                      createdAt: c.created_at,
                      revision: c.revision ?? 1,
                      canManage: c.can_manage ?? (canWrite && (currentUser?.role === "admin" || currentUser?._id === c.user_id)),
                      mentionedUsers: c.mentioned_users,
                    }))}
                    onAdd={(draft, operationId) =>
                      addComment({
                        plano_id: selectedPlanId,
                        comentario: draft.text,
                        operationId,
                        mentions: draft.mentions,
                      })
                    }
                    onEdit={(original, draft, operationId) =>
                      editComment({
                        comentario_id: original.id as Id<"plano_comentarios">,
                        plano_id: selectedPlanId,
                        comentario: draft.text,
                        expectedRevision: original.revision,
                        operationId,
                        mentions: draft.mentions,
                      })
                    }
                    onDelete={(original, operationId) =>
                      removeComment({
                        comentario_id: original.id as Id<"plano_comentarios">,
                        plano_id: selectedPlanId,
                        expectedRevision: original.revision,
                        operationId,
                      })
                    }
                  />
                </div>
              </TabsContent>
            </Tabs>
          </ResponsiveAside>
        </div>
        {sharedDialogs}
      </div>
    );
  }

  const currentLocationName = currentFolderPath[currentFolderPath.length - 1]
    || currentFolder?.nombre
    || `Planos ${project?.nombre}`;
  const hasVisibleItems = visibleFolders.length > 0 || filteredPlans.length > 0;
  const hasActiveFilters = Boolean(search.trim()) || statusFilter !== "all" || disciplineFilter !== "all" || libraryTab !== "all";

  return (
    <div className="relative min-h-screen bg-card text-left" onDragEnter={handleFolderDragEnter} onDragLeave={handleFolderDragLeave} onDragOver={handleFolderDragOver} onDrop={(event) => void handleFolderDrop(event)}>
      {isDraggingFolder && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center border-2 border-dashed border-foreground bg-card/95">
          <div className="max-w-md px-6 text-center"><Upload className="mx-auto mb-4 h-12 w-12 text-foreground" /><p className="text-xl text-foreground">Suelta la carpeta de planos para agregarla</p><p className="mt-2 text-sm text-muted-foreground">Podrás revisar nombres, formatos, Disciplina y Estado antes de subir.</p></div>
        </div>
      )}
      <div className="border-b border-border px-6 py-8 lg:px-16">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            {currentFolder && (
              <div className="mb-2 flex min-w-0 items-center gap-2 overflow-x-auto pb-1 text-sm text-subtle-foreground">
                <button
                  type="button"
                  className="shrink-0 hover:text-foreground"
                  onClick={() => {
                    navigatePlanLocation();
                    setSearch("");
                  }}
                >
                  Planos {project?.nombre}
                </button>
                {currentFolderPath.length > 0 && (
                  <>
                    <ChevronRight className="h-4 w-4 shrink-0 text-border" />
                    <button
                      type="button"
                      className="max-w-48 shrink-0 truncate hover:text-foreground"
                      onClick={() => {
                        navigatePlanLocation(currentFolderId);
                        setSearch("");
                      }}
                    >
                      {currentFolder.nombre}
                    </button>
                  </>
                )}
                {currentFolderPath.slice(0, -1).map((segment, index) => (
                  <span key={`${segment}-${index}`} className="flex min-w-0 items-center gap-2">
                    <ChevronRight className="h-4 w-4 shrink-0 text-border" />
                    <button
                      type="button"
                      className="max-w-48 truncate hover:text-foreground"
                      onClick={() => {
                        navigatePlanLocation(currentFolderId, currentFolderPath.slice(0, index + 1));
                        setSearch("");
                      }}
                    >
                      {segment}
                    </button>
                  </span>
                ))}
              </div>
            )}
            {!currentFolder && <p className="text-sm text-muted-foreground">Proyecto</p>}
            <h1 className="mt-1 break-words text-3xl font-normal text-foreground">{currentLocationName}</h1>
            <p className="mt-2 text-sm text-subtle-foreground">
              {currentFolder
                ? "Explora los planos de esta ubicación y abre un archivo para revisarlo."
                : "Revisa documentos, marca observaciones y concentra la conversación técnica."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            {activeSection === "2d" && filteredPlans.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="action"
                disabled={Boolean(offlinePlanos.batchProgress)}
                onClick={() => void offlinePlanos.downloadPlansBatch(filteredPlans)}
                className="gap-1.5 rounded-sm bg-card text-subtle-foreground shadow-none"
                title="Descargar los planos visibles para consulta sin conexión"
              >
                {offlinePlanos.batchProgress ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{offlinePlanos.batchProgress.done}/{offlinePlanos.batchProgress.total}</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Guardar offline</span>
                  </>
                )}
              </Button>
            )}
            <PlanLibraryActions
              key={projectId}
              projectId={projectId}
              canWrite={canWrite}
              busy={uploadOpen || folderUploadOpen || uploading || folderSaving}
              onUploadPlan={openUploadDialog}
              onUploadFolder={openFolderUploadDialog}
              onCreateFolder={openCreateFolderDialog}
            />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-sm border border-border bg-muted/40 p-1" role="tablist" aria-label="Tipo de documentación técnica">
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === "2d"}
              onClick={() => updateParams({ view: null }, { replace: true })}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition",
                activeSection === "2d" ? "bg-card text-foreground shadow-none" : "text-subtle-foreground hover:text-foreground",
              )}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Planos 2D
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === "3d"}
              onClick={() => updateParams({ view: "3d" }, { replace: true })}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition",
                activeSection === "3d" ? "bg-card text-foreground shadow-none" : "text-subtle-foreground hover:text-foreground",
              )}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              Modelos 3D / BIM
            </button>
          </div>
          {offlinePlanos.cachedList.length > 0 && activeSection === "2d" && (
            <span className="inline-flex items-center gap-1.5 text-xs text-subtle-foreground">
              <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
              {offlinePlanos.cachedList.length} guardado{offlinePlanos.cachedList.length === 1 ? "" : "s"} offline ({formatBytes(offlinePlanos.totalBytes)})
            </span>
          )}
        </div>
      </div>

      <div className="space-y-6 px-6 py-8 lg:px-16">
        {activeSection === "3d" ? (
          <Suspense
            fallback={
              <div className="flex min-h-64 items-center justify-center rounded-sm border border-border bg-card">
                <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
              </div>
            }
          >
            <Modelos3DSection
              projectId={projectId}
              canWrite={canWrite}
              currentUserId={currentUser?._id}
              isAdmin={currentUser?.role === "admin"}
            />
          </Suspense>
        ) : (
          <>
        <nav aria-label="Vistas de la biblioteca de planos" className="grid grid-cols-2 flex-wrap border-b border-border sm:flex">
          {[
            { id: "all" as const, label: "Planos", value: stats.total },
            { id: "open" as const, label: "Observaciones abiertas", value: stats.open },
            { id: "resolved" as const, label: "Planos revisados", value: stats.resolved },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={libraryTab === item.id}
              onClick={() => setLibraryTab(item.id)}
              className={cn(
                "flex min-h-11 min-w-0 items-center gap-2 border-b-2 border-transparent px-2 py-2 text-left text-sm text-muted-foreground sm:gap-4 sm:px-4 sm:py-4",
                libraryTab === item.id && "border-foreground text-foreground",
              )}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
              <span className="flex h-7 min-w-5 shrink-0 items-center justify-center rounded-sm bg-muted px-1 text-xs sm:min-w-7 sm:px-2">{item.value}</span>
            </button>
          ))}
        </nav>

        <div className="space-y-3 rounded-sm border border-border bg-card p-4">
          <div className="grid gap-3 lg:grid-cols-[minmax(240px,1fr)_200px_200px_auto]">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={globalSearchEnabled ? "Buscar en todo el proyecto" : "Buscar en esta ubicación"}
                className="h-9 rounded-sm border-border bg-card pl-10 text-sm font-normal shadow-none"
              />
            </div>
            <Select value={disciplineFilter} onValueChange={setDisciplineFilter}>
              <SelectTrigger className="h-9 rounded-sm border-border bg-card px-3 text-sm shadow-none">
                <SelectValue placeholder="Disciplina" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las disciplinas</SelectItem>
                {disciplineOptions.map((disc) => (
                  <SelectItem key={disc} value={disc}>{disc}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9 rounded-sm border-border bg-card px-3 text-sm shadow-none">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                <SelectItem value="Vigente">Vigentes</SelectItem>
                <SelectItem value="Borrador">Borradores</SelectItem>
                <SelectItem value="Archivado">Archivados</SelectItem>
              </SelectContent>
            </Select>
            <div className="inline-flex h-9 items-center self-start rounded-sm border border-border bg-card p-0.5">
              <button
                type="button"
                aria-label="Vista de lista"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className={cn("inline-flex h-8 w-8 items-center justify-center rounded-sm", viewMode === "list" ? "bg-muted text-foreground" : "text-subtle-foreground hover:text-foreground")}
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Vista de cuadrícula"
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
                className={cn("inline-flex h-8 w-8 items-center justify-center rounded-sm", viewMode === "grid" ? "bg-muted text-foreground" : "text-subtle-foreground hover:text-foreground")}
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          {search.trim() && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Alcance de búsqueda:</span>
              <button
                type="button"
                onClick={() => setGlobalSearchEnabled(true)}
                className={cn("rounded-sm border px-2 py-1", globalSearchEnabled ? "border-foreground bg-muted text-foreground" : "border-border text-subtle-foreground")}
              >
                Todo el proyecto
              </button>
              <button
                type="button"
                onClick={() => setGlobalSearchEnabled(false)}
                className={cn("rounded-sm border px-2 py-1", !globalSearchEnabled ? "border-foreground bg-muted text-foreground" : "border-border text-subtle-foreground")}
              >
                Solo esta carpeta
              </button>
            </div>
          )}
        </div>

        {viewMode === "grid" && hasVisibleItems ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleFolders.map((folder) => (
              <div key={folder.key} className="group flex flex-col justify-between rounded-sm border border-border bg-card p-5 transition hover:bg-muted/30">
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={folder.onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                      <Folder className="h-5 w-5 fill-current" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{folder.name}</span>
                      <span className="mt-0.5 block text-xs text-subtle-foreground">{folder.planCount} plano{folder.planCount === 1 ? "" : "s"}</span>
                    </span>
                  </button>
                  {canWrite && folder.folderDoc && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" aria-label={`Acciones de carpeta ${folder.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44 rounded-sm">
                        <DropdownMenuItem onSelect={() => { setRenameFolderTarget(folder.folderDoc); setRenameFolderName(folder.folderDoc!.nombre); }}>
                          <Pencil className="h-4 w-4" />Renombrar
                        </DropdownMenuItem>
                        {(currentUser?.role === "admin" || currentUser?._id === folder.folderDoc.created_by_id) && (
                          <DropdownMenuItem
                            className="text-danger focus:text-danger"
                            onSelect={() => setDeleteTarget({ type: "folder", id: folder.folderDoc!._id, name: folder.folderDoc!.nombre })}
                          >
                            <Trash2 className="h-4 w-4" />Eliminar carpeta
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                <p className="mt-4 text-xs text-subtle-foreground">Actualizado {formatDateTime(folder.updatedAt)}</p>
              </div>
            ))}
            {filteredPlans.map((plan) => {
              const canManageItem = Boolean(currentUser && (currentUser.role === "admin" || currentUser._id === plan.uploaded_by_id));
              const cachedCard = offlinePlanos.cachedByPlanId.get(plan._id);
              const outdatedCard = cachedCard ? isCachedPlanOutdated(cachedCard, plan) : false;
              return (
                <div key={plan._id} className="flex flex-col justify-between rounded-sm border border-border bg-card p-5 transition hover:bg-muted/30">
                  <div className="flex items-start justify-between gap-2">
                    <button type="button" onClick={() => navigate(`/proyecto/${projectId}/planos/${plan._id}`)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                        {plan.type === "application/pdf" ? <FileText className="h-5 w-5" /> : <FileImage className="h-5 w-5" />}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">{plan.titulo}</span>
                          {cachedCard && (
                            <Badge
                              variant="outline"
                              className={cn(
                                "rounded-sm px-1.5 py-0 text-[10px] font-normal",
                                outdatedCard ? "border-warning/40 text-warning" : "border-success/40 text-success",
                              )}
                            >
                              {outdatedCard ? "Act. disponible" : "Offline"}
                            </Badge>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-subtle-foreground">
                          {[plan.numero, plan.disciplina, formatBytes(plan.size)].filter(Boolean).join(" · ")}
                        </span>
                        {isSearchingGlobally && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] text-subtle-foreground">
                            <Folder className="h-3 w-3" />{planLocationLabel(plan)}
                          </span>
                        )}
                      </span>
                    </button>
                    {canManageItem && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" aria-label={`Acciones de ${plan.titulo}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44 rounded-sm">
                          <DropdownMenuItem onSelect={() => openMoveDialog(plan)}>
                            <FolderInput className="h-4 w-4" />Mover a carpeta
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-subtle-foreground">
                      <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: planStatusColor(plan.status) }} />
                      {plan.status} · {plan.revision ? `Rev. ${plan.revision}` : "Sin rev."}
                    </span>
                    <span className="text-subtle-foreground">
                      {plan.open_annotation_count > 0 ? `${plan.open_annotation_count} abierta${plan.open_annotation_count === 1 ? "" : "s"}` : `${plan.annotation_count} anot.`} · {plan.comment_count} com.
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-hidden rounded-sm border border-border bg-card">
            <div className="hidden grid-cols-[minmax(0,1.4fr)_0.8fr_0.7fr_0.8fr_68px] gap-4 border-b border-border px-6 py-4 text-sm text-subtle-foreground lg:grid"><span>Nombre</span><span>Revisión</span><span>Estado</span><span>Actividad</span><span /></div>
            {hasVisibleItems ? (
              <>
                {visibleFolders.map((folder) => (
                  <div key={folder.key} className="grid w-full gap-4 border-b border-border px-5 py-4 transition hover:bg-muted/30 lg:grid-cols-[minmax(0,1.4fr)_0.8fr_0.7fr_0.8fr_68px] lg:items-center lg:px-6">
                    <button type="button" onClick={folder.onOpen} className="flex min-w-0 items-center gap-4 text-left">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                        <Folder className="h-5 w-5 fill-current" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{folder.name}</span>
                        <span className="mt-1 block text-xs text-subtle-foreground">{folder.planCount} plano{folder.planCount === 1 ? "" : "s"}</span>
                      </span>
                    </button>
                    <div><span className="text-xs text-subtle-foreground lg:hidden">Revisión</span><p className="mt-1 text-sm text-subtle-foreground lg:mt-0">—</p></div>
                    <div><span className="text-xs text-subtle-foreground lg:hidden">Estado</span><p className="mt-1 text-sm text-subtle-foreground lg:mt-0">Carpeta</p></div>
                    <div><span className="text-xs text-subtle-foreground lg:hidden">Actividad</span><p className="mt-1 text-sm text-subtle-foreground lg:mt-0">{formatDateTime(folder.updatedAt)}</p></div>
                    <div className="flex items-center justify-end gap-1">
                      {canWrite && folder.folderDoc && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" aria-label={`Acciones de carpeta ${folder.name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 rounded-sm">
                            <DropdownMenuItem onSelect={() => { setRenameFolderTarget(folder.folderDoc); setRenameFolderName(folder.folderDoc!.nombre); }}>
                              <Pencil className="h-4 w-4" />Renombrar
                            </DropdownMenuItem>
                            {(currentUser?.role === "admin" || currentUser?._id === folder.folderDoc.created_by_id) && (
                              <DropdownMenuItem
                                className="text-danger focus:text-danger"
                                onSelect={() => setDeleteTarget({ type: "folder", id: folder.folderDoc!._id, name: folder.folderDoc!.nombre })}
                              >
                                <Trash2 className="h-4 w-4" />Eliminar carpeta
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      <button type="button" onClick={folder.onOpen} className="hidden h-8 w-8 items-center justify-center text-subtle-foreground hover:text-foreground lg:flex" aria-label={`Abrir ${folder.name}`}>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                {filteredPlans.map((plan) => {
                  const canManageItem = Boolean(currentUser && (currentUser.role === "admin" || currentUser._id === plan.uploaded_by_id));
                  const cachedRow = offlinePlanos.cachedByPlanId.get(plan._id);
                  const outdatedRow = cachedRow ? isCachedPlanOutdated(cachedRow, plan) : false;
                  return (
                    <div key={plan._id} className="grid w-full gap-4 border-b border-border px-5 py-4 transition last:border-b-0 hover:bg-muted/30 lg:grid-cols-[minmax(0,1.4fr)_0.8fr_0.7fr_0.8fr_68px] lg:items-center lg:px-6">
                      <button type="button" onClick={() => navigate(`/proyecto/${projectId}/planos/${plan._id}`)} className="flex min-w-0 items-start gap-4 text-left">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                          {plan.type === "application/pdf" ? <FileText className="h-5 w-5" /> : <FileImage className="h-5 w-5" />}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground">{plan.titulo}</span>
                            {cachedRow && (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "rounded-sm px-1.5 py-0 text-[10px] font-normal",
                                  outdatedRow ? "border-warning/40 text-warning" : "border-success/40 text-success",
                                )}
                              >
                                {outdatedRow ? "Act. disponible" : "Offline"}
                              </Badge>
                            )}
                          </span>
                          <span className="mt-1 block truncate text-xs text-subtle-foreground">{[plan.numero, plan.disciplina, formatBytes(plan.size)].filter(Boolean).join(" · ")}</span>
                          {isSearchingGlobally && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] text-subtle-foreground">
                              <Folder className="h-3 w-3" />{planLocationLabel(plan)}
                            </span>
                          )}
                        </span>
                      </button>
                      <div className="min-w-0"><span className="text-xs text-subtle-foreground lg:hidden">Revisión</span><p className="mt-1 truncate text-sm text-subtle-foreground lg:mt-0">{plan.revision || "Sin revisión"}</p></div>
                      <div><span className="text-xs text-subtle-foreground lg:hidden">Estado</span><span className="mt-1 flex items-center gap-2 text-sm text-subtle-foreground lg:mt-0"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: planStatusColor(plan.status) }} />{plan.status}</span></div>
                      <div><span className="text-xs text-subtle-foreground lg:hidden">Actividad</span><p className="mt-1 text-sm text-subtle-foreground lg:mt-0">{plan.open_annotation_count > 0 ? `${plan.open_annotation_count} abierta${plan.open_annotation_count === 1 ? "" : "s"}` : `${plan.annotation_count} anotación${plan.annotation_count === 1 ? "" : "es"}`}</p><p className="mt-0.5 text-xs text-subtle-foreground">{plan.comment_count} comentario{plan.comment_count === 1 ? "" : "s"}</p></div>
                      <div className="flex items-center justify-end gap-1">
                        {canManageItem && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-sm" aria-label={`Acciones de ${plan.titulo}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44 rounded-sm">
                              <DropdownMenuItem onSelect={() => openMoveDialog(plan)}>
                                <FolderInput className="h-4 w-4" />Mover a carpeta
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                        <button type="button" onClick={() => navigate(`/proyecto/${projectId}/planos/${plan._id}`)} className="hidden h-8 w-8 items-center justify-center text-subtle-foreground hover:text-foreground lg:flex" aria-label={`Abrir ${plan.titulo}`}>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="px-6 py-16 text-center"><FolderOpen className="mx-auto h-8 w-8 text-subtle-foreground" /><p className="mt-4 text-sm font-medium text-foreground">{hasActiveFilters ? "No hay resultados" : plans.length === 0 && planFolders.length === 0 ? "Aún no hay planos" : "Esta ubicación está vacía"}</p><p className="mt-1 text-sm text-subtle-foreground">{hasActiveFilters ? "Ajusta la búsqueda o los filtros seleccionados." : plans.length === 0 && planFolders.length === 0 ? "Carga el primer plano para comenzar la revisión colaborativa." : "Regresa a la carpeta anterior o carga un plano en esta ubicación."}</p>{canWrite && plans.length === 0 && planFolders.length === 0 && <div className="mt-5 flex flex-wrap justify-center gap-2"><Button type="button" variant="outline" onClick={openUploadDialog} className="gap-2 rounded-sm border-border bg-card text-subtle-foreground shadow-none"><Upload className="h-4 w-4" />Cargar plano</Button><Button type="button" onClick={openFolderUploadDialog} className="gap-2 rounded-sm shadow-none"><FolderUp className="h-4 w-4" />Cargar carpeta</Button></div>}</div>
            )}
          </div>
        )}
          </>
        )}
      </div>

      <FolderPlanUploadDialog open={folderUploadOpen} onOpenChange={setFolderUploadOpen} projectId={projectId} initialEntries={folderUploadEntries} onCloseAutoFocus={restoreUploadFocus} />

      <Dialog open={createFolderOpen} onOpenChange={(open) => !folderSaving && setCreateFolderOpen(open)}>
        <DialogContent className="max-w-md rounded-sm">
          <DialogHeader>
            <DialogTitle>Nueva carpeta</DialogTitle>
            <DialogDescription>Organiza tus planos PDF por especialidad, frente o etapa.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="new-folder-name">Nombre de la carpeta</Label>
            <Input
              id="new-folder-name"
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              placeholder="Ej. Estructura"
              maxLength={160}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreateFolder();
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateFolderOpen(false)} disabled={folderSaving}>Cancelar</Button>
            <Button type="button" onClick={handleCreateFolder} disabled={folderSaving || !newFolderName.trim()}>
              {folderSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Crear carpeta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(renameFolderTarget)} onOpenChange={(open) => !open && !folderSaving && setRenameFolderTarget(undefined)}>
        <DialogContent className="max-w-md rounded-sm">
          <DialogHeader>
            <DialogTitle>Renombrar carpeta</DialogTitle>
            <DialogDescription>Actualiza el nombre de “{renameFolderTarget?.nombre}”.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="rename-folder-name">Nuevo nombre</Label>
            <Input
              id="rename-folder-name"
              value={renameFolderName}
              onChange={(event) => setRenameFolderName(event.target.value)}
              maxLength={160}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleRenameFolder();
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRenameFolderTarget(undefined)} disabled={folderSaving}>Cancelar</Button>
            <Button type="button" onClick={handleRenameFolder} disabled={folderSaving || !renameFolderName.trim()}>
              {folderSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar nombre
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={(open) => !uploading && setUploadOpen(open)}>
        <DialogContent className="max-w-2xl rounded-sm" onCloseAutoFocus={restoreUploadFocus}>
          <DialogHeader><DialogTitle>Cargar plano</DialogTitle><DialogDescription>{currentFolderId ? `Se cargará en ${currentLocationName}. Las carpetas admiten archivos PDF de hasta 50 MB.` : "PDF, JPG, PNG o WebP de hasta 50 MB. Las anotaciones conservarán su posición en cada página."}</DialogDescription></DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="plan-upload-file-trigger">Archivo</Label>
            <button id="plan-upload-file-trigger" type="button" onClick={() => fileInputRef.current?.click()} className="flex min-h-28 w-full items-center justify-center gap-3 border border-dashed border-border bg-card p-5 text-sm text-subtle-foreground">
              {uploadFile ? <>{uploadFile.type === "application/pdf" ? <FileText className="h-6 w-6" /> : <FileImage className="h-6 w-6" />}<span className="min-w-0 text-left"><span className="block truncate font-medium text-foreground">{uploadFile.name}</span><span className="block text-xs text-subtle-foreground">{formatBytes(uploadFile.size)} · Clic para reemplazar</span></span></> : <><Upload className="h-6 w-6" /><span>Seleccionar archivo</span></>}
            </button>
            <input ref={fileInputRef} type="file" accept={currentFolderId ? ".pdf,application/pdf" : ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"} className="sr-only" onChange={(event) => handleFileSelection(event.target.files?.[0])} />
          </div>
          <PlanFormFields form={uploadForm} setForm={setUploadForm} prefix="plan" />
          <DialogFooter><Button type="button" variant="outline" onClick={() => setUploadOpen(false)} disabled={uploading}>Cancelar</Button><Button type="button" onClick={handleUpload} disabled={uploading || !uploadFile || !uploadForm.titulo.trim()}>{uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Cargar plano</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {sharedDialogs}
    </div>
  );
}
