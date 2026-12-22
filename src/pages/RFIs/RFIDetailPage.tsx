import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { COMMENT_MAX_LENGTH } from "../../../convex/commentRules";
import { Link, useNavigate, useParams } from "react-router";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { LinkedPlanLocations } from "@/components/planos/LinkedPlanLocations";
import { appRoutes, isLikelyConvexId, parseEnumParam } from "@/lib/deepLinks";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  AlertDialog,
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
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import MentionText from "@/components/mentions/MentionText";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { getPreviewKind } from "@/lib/attachments";
import MentionTextarea from "@/components/mentions/MentionTextarea";
import {
  trimMentionDraft,
  type CommentMentionDraft,
  type MentionableUser,
} from "@/components/mentions/mentionTypes";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleMinus,
  Ellipsis,
  FileQuestion,
  History,
  Images,
  Loader2,
  MessageSquareText,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  formatFileSize,
  formatRfiCompactDate,
  formatRfiDateTime,
  formatRfiDueDistance,
  formatRfiRequestedDate,
  RFI_STATUS,
  type RfiDisplayStatus,
} from "./rfiUi";
import { useRfiUserDirectory } from "./useRfiUserDirectory";
import { RfiHistoryTimeline } from "./RfiHistoryTimeline";
import { RfiActionReviewDialog, RfiReviewSummary } from "./RfiActionReview";
import { RFI_ACTION_LABELS, RFI_WORKFLOW_LABELS, rfiActionBlocked, type RfiAction, type RfiConfirmation, type RfiDetail } from "./rfiActionReviewModel";

type RfiDetailProps = {
  embedded?: boolean;
  projectIdOverride?: Id<"desarrollos">;
  rfiIdOverride?: Id<"rfis">;
  onEdit?: () => void;
  onDeleted?: () => void;
  onBusyChange?: (busy: boolean) => void;
};

type RfiDetailTab = "general" | "responses" | "history";
const RFI_DETAIL_TABS: readonly RfiDetailTab[] = ["general", "responses", "history"];

export default function RFIDetailPage({
  embedded = false,
  projectIdOverride,
  rfiIdOverride,
  onEdit,
  onDeleted,
  onBusyChange,
}: RfiDetailProps = {}) {
  const navigate = useNavigate();
  const { proyectoId, rfiId } = useParams<{
    proyectoId: string;
    rfiId: string;
  }>();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const urlTab = parseEnumParam(searchParams.get("tab"), RFI_DETAIL_TABS, "general");
  const [activeTab, setActiveTab] = useState<RfiDetailTab>(() =>
    !embedded ? urlTab : "general",
  );
  const projectId =
    projectIdOverride ?? (proyectoId as Id<"desarrollos"> | undefined);
  const rawId = rfiIdOverride ?? rfiId;
  const hasValidId = isLikelyConvexId(rawId);
  const id = hasValidId ? (rawId as Id<"rfis">) : undefined;

  const detail = useQuery(api.rfis.getDetail, id ? { id } : "skip");
  const mentionableUsers = useQuery(
    api.mentions.getMentionableUsers,
    id ? { rfi_id: id } : "skip",
  ) as MentionableUser[] | undefined;
  const formOptions = useQuery(
    api.rfis.getFormOptions,
    projectId ? { proyecto: projectId } : "skip",
  );
  const { usersById } = useRfiUserDirectory(formOptions?.users);
  const partidasById = useMemo(
    () =>
      new Map(
        (formOptions?.partidas || []).map((partida) => [
          String(partida._id),
          partida,
        ]),
      ),
    [formOptions?.partidas],
  );
  const markAsRead = useMutation(api.rfis.markAsRead);
  const submitForReview = useMutation(api.rfis.submitForReview);
  const openRfi = useMutation(api.rfis.openRfi);
  const addResponse = useMutation(api.rfis.addResponse);
  const markOfficial = useMutation(api.rfis.markResponseOfficial);
  const closeRfi = useMutation(api.rfis.closeRfi);
  const reopenRfi = useMutation(api.rfis.reopenRfi);
  const deleteRfi = useMutation(api.rfis.deleteRfi);
  const generateUploadUrl = useMutation(api.rfis.generateUploadUrl);
  const addAttachment = useMutation(api.rfis.addAttachment);

  const [responseBody, setResponseBody] = useState("");
  const [responseMentions, setResponseMentions] = useState<CommentMentionDraft[]>([]);
  const [responseFiles, setResponseFiles] = useState<File[]>([]);
  const responseOperationRef = useRef<{ signature: string; id: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editMenuOpen, setEditMenuOpen] = useState(false);
  const editRequested = useRef(false);
  const editMenuTrigger = useRef<HTMLButtonElement>(null);
  const actionLock = useRef(false);
  const headingRef = useRef<HTMLElement>(null);
  const [review, setReview] = useState<{ action: RfiConfirmation; detail: RfiDetail; responseId?: Id<"rfi_responses">; trigger: HTMLButtonElement | null } | null>(null);
  const reviewTrigger = useRef<HTMLButtonElement | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewRejected, setReviewRejected] = useState(false);
  const loadedRfiId = detail?.rfi._id;

  useEffect(() => {
    setResponseBody("");
    setResponseMentions([]);
    responseOperationRef.current = null;
  }, [id]);

  useEffect(() => {
    if (embedded) return;
    setActiveTab(urlTab);
  }, [embedded, urlTab]);

  const handleTabChange = (nextTab: string) => {
    const resolved = parseEnumParam(nextTab, RFI_DETAIL_TABS, "general");
    setActiveTab(resolved);
    if (!embedded) {
      updateParams({ tab: resolved === "general" ? null : resolved }, { replace: true });
    }
  };

  useEffect(() => {
    onBusyChange?.(busyAction !== null);
    return () => onBusyChange?.(false);
  }, [busyAction, onBusyChange]);

  const restoreReviewFocus = () => {
    requestAnimationFrame(() => {
      const trigger = reviewTrigger.current;
      if (trigger?.isConnected && !trigger.disabled) trigger.focus();
      else headingRef.current?.focus();
    });
  };

  const startReview = (action: RfiConfirmation, trigger: HTMLButtonElement | null, responseId?: Id<"rfi_responses">) => {
    if (!detail || actionLock.current) return;
    reviewTrigger.current = trigger;
    setActionError(null);
    setReviewRejected(false);
    setReview({ action, detail, responseId, trigger });
  };

  useEffect(() => {
    if (!id || !loadedRfiId) return;
    void markAsRead({ id }).catch(() => undefined);
  }, [id, loadedRfiId, markAsRead]);

  const runAction = async (
    name: string,
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    if (actionLock.current) return false;
    actionLock.current = true;
    setBusyAction(name);
    setActionError(null);
    try {
      const result = await action();
      if (result && typeof result === "object" && "changed" in result && result.changed === false) {
        toast.info("Esta respuesta ya fue marcada como oficial. No se registró otra selección.");
      } else toast.success(successMessage);
      return true;
    } catch (error) {
      const message =
        error instanceof ConvexError &&
        typeof error.data === "object" &&
        error.data &&
        "message" in error.data
          ? String(error.data.message)
          : error instanceof Error
            ? error.message
            : "No se pudo completar la acción";
      setActionError(message);
      if (message.includes("cambió mientras")) setReviewRejected(true);
      toast.error(message);
      return false;
    } finally {
      actionLock.current = false;
      setBusyAction(null);
    }
  };

  const applyRfiAction = async (action: RfiAction, reviewed: RfiDetail, responseId?: Id<"rfi_responses">) => {
    if (!detail || actionLock.current || reviewed.rfi._id !== id) return;
    const blocked = rfiActionBlocked(detail, action, responseId);
    if (blocked || reviewed.review_snapshot !== detail.review_snapshot) {
      setActionError(blocked || "La RFI cambió mientras la revisabas. Actualiza la revisión antes de continuar.");
      setReviewRejected(true);
      return;
    }
    const args = { id: reviewed.rfi._id, expected_review: reviewed.review_snapshot };
    const apply = () => {
      if (action === "submit") return submitForReview(args);
      if (action === "open") return openRfi(args);
      if (action === "close") return closeRfi(args);
      if (action === "reopen") return reopenRfi(args);
      return markOfficial({ response_id: responseId!, expected_review: args.expected_review });
    };
    const messages = { submit: "RFI enviada a revisión", open: "RFI abierta", close: "RFI cerrada", reopen: "RFI reabierta", official: "Respuesta marcada como oficial" };
    if (await runAction(action, apply, messages[action])) {
      setReview(null);
      if (action === "submit" || action === "reopen") requestAnimationFrame(() => headingRef.current?.focus());
    }
  };

  const uploadResponseFiles = async (
    targetRfiId: Id<"rfis">,
    responseId: Id<"rfi_responses">,
  ) => {
    for (const file of responseFiles) {
      const uploadUrl = await generateUploadUrl({ rfi_id: targetRfiId });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!response.ok) throw new Error(`No se pudo subir ${file.name}`);
      const { storageId } = (await response.json()) as {
        storageId: Id<"_storage">;
      };
      await addAttachment({
        rfi_id: targetRfiId,
        response_id: responseId,
        storage_id: storageId,
        nombre: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
      });
    }
  };

  const handleResponse = async () => {
    if (!id || !responseBody.trim()) {
      toast.error("Escribe una respuesta");
      return;
    }
    const trimmed = trimMentionDraft(responseBody, responseMentions);
    if (trimmed.text.length > COMMENT_MAX_LENGTH) {
      toast.error(`La respuesta admite hasta ${COMMENT_MAX_LENGTH} caracteres.`);
      return;
    }
    const signature = JSON.stringify(["rfi-response", id, trimmed.text, trimmed.mentions]);
    if (responseOperationRef.current?.signature !== signature) {
      responseOperationRef.current = { signature, id: crypto.randomUUID() };
    }
    const operationId = responseOperationRef.current.id;
    await runAction(
      "respond",
      async () => {
        const responseId = await addResponse({
          rfi_id: id,
          body: trimmed.text,
          operationId,
          mentions: trimmed.mentions,
        });
        responseOperationRef.current = null;
        if (responseFiles.length > 0) {
          await uploadResponseFiles(id, responseId);
        }
        setResponseBody("");
        setResponseMentions([]);
        setResponseFiles([]);
      },
      "Respuesta agregada",
    );
  };

  const handleDelete = async () => {
    if (!id || !detail || actionLock.current) return;
    const targetProjectId = detail.rfi.proyecto;
    actionLock.current = true;
    setBusyAction("delete");
    try {
      await deleteRfi({ id });
      toast.success("Borrador de RFI eliminado");
      setDeleteDialogOpen(false);
      if (embedded) {
        onDeleted?.();
      } else {
        navigate(`/proyecto/${targetProjectId}/rfis`, { replace: true });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar la RFI");
    } finally {
      actionLock.current = false;
      setBusyAction(null);
    }
  };

  if (!projectId || !id) {
    return (
      <CenteredMessage
        message="La RFI no existe o no tienes permiso para verla."
        backTo={projectId ? appRoutes.rfis(projectId) : undefined}
      />
    );
  }

  if (detail === undefined || formOptions === undefined) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" aria-label="Cargando RFI" />
      </div>
    );
  }

  if (!detail) {
    return (
      <CenteredMessage
        message="La RFI no existe o no tienes permiso para verla."
        backTo={appRoutes.rfis(projectId)}
      />
    );
  }

  const { rfi, permissions } = detail;
  const displayStatus = rfi.derived_status as RfiDisplayStatus;
  const status = RFI_STATUS[displayStatus] || RFI_STATUS.open;
  const workflowStatus = RFI_STATUS[rfi.status as RfiDisplayStatus] || RFI_STATUS.open;
  const followUpLabel = displayStatus === "awaiting_response"
    ? "En espera de respuesta"
    : displayStatus === "awaiting_official_response"
      ? "En espera de respuesta oficial"
      : status.label;
  const creatorName = rfi.creator
    ? usersById.get(rfi.creator._id)?.name ?? rfi.creator.name
    : "Usuario sin nombre";
  const imageAttachments = detail.attachments.filter(
    (attachment) => attachment.url && attachment.type.startsWith("image/"),
  );
  const referencedPartida = rfi.partida_id
    ? partidasById.get(String(rfi.partida_id))
    : undefined;
  const referenceLabel = [
    referencedPartida?.nombre,
    rfi.familia,
    rfi.sub_partida,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className={cn(
        "bg-card",
        embedded
          ? "px-6 pb-8 pt-8"
          : "min-h-screen px-4 py-6 sm:px-6 lg:px-8",
      )}
    >
      <div className={cn("space-y-0", !embedded && "mx-auto max-w-6xl")}>
        <header
          ref={headingRef}
          tabIndex={-1}
          aria-label={`Acciones de ${rfi.code}`}
          className={cn(
            "bg-card",
            embedded
              ? "pb-8"
              : "rounded-[4px] border border-ring p-5 sm:p-6",
          )}
        >
          {!embedded && (
            <Button asChild variant="ghost" className="-ml-3 mb-4 rounded-sm">
              <Link to={`/proyecto/${projectId}/rfis`}>
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                Volver al registro
              </Link>
            </Button>
          )}

          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-disabled text-base text-muted-foreground">
                {creatorName.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {creatorName}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  Solicitado el {formatRfiRequestedDate(rfi.created_at)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 sm:justify-end">
              <CopyLinkButton
                path={appRoutes.rfiDetail(projectId, id, {
                  tab: activeTab,
                })}
                size="action"
                className="rounded-[4px] border-border bg-card font-normal text-muted-foreground shadow-none"
              />
              {permissions.can_delete && (
                <Button
                  type="button"
                  variant="outline"
                  size="action"
                  className="rounded-[4px] border-danger-border bg-card font-normal text-danger shadow-none hover:bg-danger-muted hover:text-danger"
                  onClick={() => setDeleteDialogOpen(true)}
                  disabled={busyAction !== null}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Eliminar borrador
                </Button>
              )}
              {permissions.can_submit && (
                <ActionButton
                  name="submit"
                  busyAction={busyAction}
                  onClick={() =>
                    void applyRfiAction("submit", detail)
                  }
                  blocked={!!rfiActionBlocked(detail, "submit")}
                  describedBy="rfi-submit-impact"
                  icon={Send}
                  label="Enviar a revisión"
                />
              )}
              {permissions.can_open && (
                <ActionButton
                  name="open"
                  busyAction={busyAction}
                  onClick={(event) => startReview("open", event.currentTarget)}
                  icon={CheckCircle2}
                  label={RFI_ACTION_LABELS.open}
                />
              )}
              {permissions.can_close && (
                <ActionButton
                  name="close"
                  busyAction={busyAction}
                  onClick={(event) => startReview("close", event.currentTarget)}
                  icon={CheckCircle2}
                  label="Cerrar"
                />
              )}
              {permissions.can_reopen && (
                <ActionButton
                  name="reopen"
                  busyAction={busyAction}
                  onClick={() => void applyRfiAction("reopen", detail)}
                  describedBy="rfi-reopen-impact"
                  icon={RotateCcw}
                  label="Reabrir"
                />
              )}
              {permissions.can_edit && (
                <DropdownMenu
                  open={editMenuOpen && busyAction === null && review === null}
                  onOpenChange={setEditMenuOpen}
                >
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={editMenuTrigger}
                      type="button"
                      variant="outline"
                      size="actionIcon"
                      className="rounded-[4px] border-border bg-card text-muted-foreground shadow-none"
                      aria-label={`Más acciones de ${rfi.code}`}
                      disabled={busyAction !== null || review !== null}
                    >
                      <Ellipsis className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-56 max-w-[calc(100vw-2rem)] rounded-[4px]"
                    onCloseAutoFocus={(event) => {
                      if (editRequested.current) {
                        editRequested.current = false;
                        event.preventDefault();
                        // Wait for the menu to close before replacing the detail.
                        if (actionLock.current || review || !permissions.can_edit) {
                          headingRef.current?.focus();
                          return;
                        }
                        if (embedded) onEdit?.();
                        else navigate(`/proyecto/${projectId}/rfis/${id}/editar`);
                      } else if (!editMenuTrigger.current?.isConnected) {
                        event.preventDefault();
                        headingRef.current?.focus();
                      }
                    }}
                  >
                    <DropdownMenuLabel className="text-xs font-normal uppercase text-muted-foreground">Editar</DropdownMenuLabel>
                    <DropdownMenuGroup aria-label="Editar">
                      <DropdownMenuItem
                        className="min-h-11"
                        disabled={busyAction !== null || review !== null}
                        onSelect={() => {
                          if (actionLock.current || review || !permissions.can_edit) return;
                          editRequested.current = true;
                          setEditMenuOpen(false);
                        }}
                      >
                        <Pencil aria-hidden="true" />
                        Editar RFI
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          <div role="status" aria-label={`Estado actual de ${rfi.code}`} className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Estado actual:</span>
            <DetailStatus label={RFI_WORKFLOW_LABELS[rfi.status]} color={workflowStatus.color} />
            {displayStatus !== rfi.status && (
              <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                Seguimiento:
                <Badge variant="outline" className={cn("rounded-[4px] font-normal", status.className, "text-muted-foreground")}>{followUpLabel}</Badge>
              </span>
            )}
          </div>
          {permissions.can_submit && <div id="rfi-submit-impact" className="mt-4"><RfiReviewSummary detail={detail} action="submit" />{rfiActionBlocked(detail, "submit") && <p className="mt-2 text-sm" role="status">{rfiActionBlocked(detail, "submit")}</p>}</div>}
          {permissions.can_reopen && <div id="rfi-reopen-impact" className="mt-4"><RfiReviewSummary detail={detail} action="reopen" /></div>}
          {!review && actionError && <p role="alert" className="mt-3 text-sm text-destructive">{actionError}</p>}
        </header>

        <Tabs value={activeTab} onValueChange={handleTabChange} className="min-w-0">
            <TabsList data-viewer-readonly-allow="true" className="h-auto w-full justify-start overflow-x-auto rounded-none border-b border-border-strong bg-card p-0">
              <TabsTrigger data-viewer-readonly-allow="true" value="general" className="h-12 rounded-none px-4 font-normal text-muted-foreground shadow-none data-[state=active]:border-b-2 data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none">
                General
              </TabsTrigger>
              <TabsTrigger data-viewer-readonly-allow="true" value="responses" className="h-12 gap-3 rounded-none px-4 font-normal text-muted-foreground shadow-none data-[state=active]:border-b-2 data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none">
                Respuestas
                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-1.5 text-xs text-muted-foreground">
                  {detail.responses.length}
                </span>
              </TabsTrigger>
              <TabsTrigger data-viewer-readonly-allow="true" value="history" className="ml-auto h-12 rounded-none px-4 font-normal text-muted-foreground shadow-none data-[state=active]:border-b-2 data-[state=active]:border-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none">
                Historial
              </TabsTrigger>
            </TabsList>

            <TabsContent value="general" className="mt-0 space-y-5 pt-9">
              <div className="flex flex-col gap-5 px-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm text-muted-foreground">{rfi.code}</p>
                  <h1 className="mt-1 truncate text-base font-medium text-foreground">
                    {rfi.subject}
                  </h1>
                  <p className="mt-1 truncate text-xs uppercase text-muted-foreground">
                    {referenceLabel || formOptions.project.nombre}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-4">
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">
                      {formatRfiCompactDate(rfi.due_date)}
                    </p>
                    <p className="mt-1 text-xs text-foreground">
                      {formatRfiDueDistance(rfi.due_date)}
                    </p>
                  </div>
                </div>
              </div>

              <ContentCard title={rfi.question}>
                <p className="whitespace-pre-wrap text-sm leading-5 text-muted-foreground">
                  {rfi.background || "Sin antecedentes adicionales."}
                </p>
              </ContentCard>

              {detail.attachments.length > 0 && (
                <ContentCard title="Adjuntos">
                  <div
                    className={cn(
                      "grid gap-5",
                      imageAttachments.length > 0 &&
                        "sm:grid-cols-[minmax(0,1fr)_minmax(0,250px)]",
                    )}
                  >
                    <AttachmentList attachments={detail.attachments} compact />
                    {imageAttachments.length > 0 && (
                      <ImageGallery attachments={imageAttachments} />
                    )}
                  </div>
                </ContentCard>
              )}

              <div className="grid gap-8 rounded-[4px] border border-border bg-card p-5 md:grid-cols-2">
                <ContentCard title="Referencias" nested>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <DetailTerm label="Proyecto" value={formOptions.project.nombre} />
                    <DetailTerm
                      label="Partida"
                      value={referencedPartida?.nombre}
                    />
                    <DetailTerm label="Familia" value={rfi.familia} />
                    <DetailTerm label="Subpartida" value={rfi.sub_partida} />
                    <DetailTerm label="Plano" value={rfi.drawing_number} />
                    <DetailTerm
                      label="Revisión"
                      value={`Revisión ${rfi.revision_number}`}
                    />
                  </dl>
                  <div className="mt-4">
                    <LinkedPlanLocations
                      proyectoId={rfi.proyecto}
                      targetType="rfi"
                      targetId={rfi._id}
                    />
                  </div>
                </ContentCard>

                <ContentCard title="Impacto" nested>
                  <div className="grid gap-4">
                    <ImpactSummary
                      label="Costo"
                      value={rfi.cost_impact}
                      detail={
                        rfi.cost_impact_amount !== undefined
                          ? new Intl.NumberFormat("es-MX", {
                              style: "currency",
                              currency: "MXN",
                            }).format(rfi.cost_impact_amount)
                          : undefined
                      }
                    />
                    <ImpactSummary
                      label="Programa"
                      value={rfi.schedule_impact}
                      detail={
                        rfi.schedule_impact_days !== undefined
                          ? `${rfi.schedule_impact_days} días`
                          : undefined
                      }
                    />
                  </div>
                </ContentCard>
              </div>

            </TabsContent>

            <TabsContent value="responses" className="mt-4 space-y-4">
              {detail.responses.length === 0 ? (
                <ContentCard title="Respuestas" icon={MessageSquareText}>
                  <p className="text-sm text-muted-foreground">
                    Todavía no se han agregado respuestas.
                  </p>
                </ContentCard>
              ) : (
                detail.responses.map((response) => (
                  <article
                    key={response._id}
                    className={`rounded-sm border bg-card p-5 ${
                      response.is_official
                        ? "border-success-border ring-1 ring-success/20"
                        : "border-border"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-semibold text-foreground">
                            {usersById.get(response.author_id)?.name ??
                              response.author_name}
                          </h2>
                          {response.is_official && (
                            <Badge className="rounded-sm bg-success text-on-color hover:bg-success">
                              <CheckCircle2 className="mr-1 h-3 w-3" />
                              Respuesta oficial
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatRfiDateTime(response.created_at)}
                        </p>
                      </div>
                      {permissions.can_mark_official && !response.is_official && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-sm"
                          disabled={busyAction !== null}
                          onClick={(event) => startReview("official", event.currentTarget, response._id)}
                        >
                          {busyAction === "official" && review?.responseId === response._id ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                          )}
                          Marcar oficial
                        </Button>
                      )}
                    </div>
                    <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-foreground">
                      <MentionText
                        text={response.body}
                        mentionedUsers={response.mentioned_users}
                      />
                    </p>
                    {response.attachments.length > 0 && (
                      <div className="mt-4 border-t border-border pt-4">
                        <AttachmentList attachments={response.attachments} />
                      </div>
                    )}
                  </article>
                ))
              )}

              {permissions.can_respond && (
                <ContentCard title="Agregar respuesta" icon={MessageSquareText}>
                  <label htmlFor="response-body" className="sr-only">
                    Respuesta
                  </label>
                  <MentionTextarea
                    id="response-body"
                    value={responseBody}
                    mentions={responseMentions}
                    mentionableUsers={mentionableUsers ?? []}
                    disabled={busyAction !== null}
                    onChange={(nextBody, nextMentions) => {
                      setResponseBody(nextBody);
                      setResponseMentions(nextMentions);
                    }}
                    onSubmitShortcut={handleResponse}
                    placeholder="Escribe una respuesta clara y verificable. Usa @ para etiquetar"
                    className="min-h-32"
                    showHint
                    hintText="Escribe @ para etiquetar integrantes con acceso · Ctrl/⌘ + Enter para enviar"
                  />
                  <p className="mt-1 text-right text-xs text-muted-foreground">
                    {responseBody.length} / {COMMENT_MAX_LENGTH} caracteres
                  </p>
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                      <Paperclip className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {responseFiles.length > 0
                          ? `${responseFiles.length} archivo${responseFiles.length === 1 ? "" : "s"}`
                          : "Adjuntar archivos"}
                      </span>
                      <input
                        type="file"
                        multiple
                        className="sr-only"
                        disabled={busyAction !== null}
                        onChange={(event) =>
                          setResponseFiles(Array.from(event.target.files || []))
                        }
                      />
                    </label>
                    <Button
                      type="button"
                      onClick={handleResponse}
                      disabled={
                        busyAction !== null ||
                        !responseBody.trim() ||
                        responseBody.trim().length > COMMENT_MAX_LENGTH
                      }
                      className="rounded-sm bg-inverse text-on-color hover:bg-inverse"
                    >
                      {busyAction === "respond" ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-2 h-4 w-4" />
                      )}
                      Publicar respuesta
                    </Button>
                  </div>
                </ContentCard>
              )}
            </TabsContent>

            <TabsContent value="history" className="mt-4">
              <ContentCard
                title={`Historial · ${detail.history.length} movimiento${detail.history.length === 1 ? "" : "s"}`}
                icon={History}
              >
                <RfiHistoryTimeline
                  history={detail.history}
                  usersById={usersById}
                  partidasById={partidasById}
                />
              </ContentCard>
            </TabsContent>
          </Tabs>
      </div>

      {review && <RfiActionReviewDialog
        detail={review.detail} liveDetail={detail} action={review.action} responseId={review.responseId}
        busy={busyAction !== null} error={actionError} rejected={reviewRejected}
        distributionNames={review.detail.rfi.distribution_user_ids.map((userId) => usersById.get(userId)?.name || "Usuario no disponible").join(", ")}
        onCancel={() => { if (!actionLock.current) { setReview(null); setActionError(null); setReviewRejected(false); } }}
        onRefresh={() => { setReview({ ...review, detail }); setReviewRejected(false); setActionError(null); }}
        onConfirm={() => void applyRfiAction(review.action, review.detail, review.responseId)}
        onRestoreFocus={restoreReviewFocus}
      />}
      <AlertDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (busyAction !== "delete") setDeleteDialogOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar {rfi.code}</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará permanentemente “{rfi.code}: {rfi.subject}”, junto con
              sus adjuntos e historial. El folio no volverá a utilizarse y esta
              acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === "delete"}>
              Cancelar
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={busyAction !== null}
            >
              {busyAction === "delete" && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Eliminar permanentemente
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DetailStatus({ label, color }: { label: string; color: string }) {
  const positive = color === "hsl(var(--status-success))";
  const borderColor = color === "hsl(var(--subtle-foreground))" ? "hsl(var(--border))" : color;
  return (
    <span
      className="inline-flex h-11 min-w-[118px] items-center justify-center gap-2 rounded-[4px] border bg-card px-3 text-sm text-muted-foreground"
      style={{ borderColor }}
    >
      {positive ? (
        <CheckCircle2 className="h-4 w-4" style={{ color }} aria-hidden="true" />
      ) : (
        <CircleMinus className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

function ActionButton({
  name,
  busyAction,
  onClick,
  icon: Icon,
  label,
  blocked = false,
  describedBy,
}: {
  name: string;
  busyAction: string | null;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  icon: typeof Send;
  label: string;
  blocked?: boolean;
  describedBy?: string;
}) {
  return (
    <Button
      type="button"
      onClick={onClick}
      size="action"
      disabled={busyAction !== null || blocked}
      aria-describedby={describedBy}
      className="rounded-[4px] bg-inverse font-normal text-on-color shadow-none hover:bg-inverse/90"
    >
      {busyAction === name ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Icon className="h-4 w-4" />
      )}
      {label}
    </Button>
  );
}

function ContentCard({
  title,
  icon: Icon,
  nested = false,
  children,
}: {
  title: string;
  icon?: typeof FileQuestion;
  nested?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        nested
          ? "min-w-0"
          : "rounded-[4px] border border-border bg-card p-5",
      )}
    >
      <div className="mb-4 flex items-center gap-2">
        {Icon && <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
        <h2 className="text-base font-medium leading-5 text-foreground">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function DetailTerm({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm leading-5 text-foreground">{value || "Sin especificar"}</dd>
    </div>
  );
}

function ImageGallery({
  attachments,
}: {
  attachments: Array<{
    _id: Id<"rfi_attachments">;
    nombre: string;
    url: string | null;
  }>;
}) {
  const [open, setOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const currentAttachment = attachments[currentIndex] || attachments[0];

  const openAt = (index: number) => {
    setCurrentIndex(index);
    setOpen(true);
  };
  const showPrevious = useCallback(() =>
    setCurrentIndex((current) =>
      current === 0 ? attachments.length - 1 : current - 1,
    ), [attachments.length]);
  const showNext = useCallback(() =>
    setCurrentIndex((current) =>
      current === attachments.length - 1 ? 0 : current + 1,
    ), [attachments.length]);

  useEffect(() => {
    if (!open || attachments.length < 2) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") showPrevious();
      if (event.key === "ArrowRight") showNext();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [attachments.length, open, showNext, showPrevious]);

  if (!currentAttachment) return null;

  return (
    <>
      <div className="grid grid-cols-2 gap-2" aria-label="Galería de imágenes">
        {attachments.slice(0, 4).map((attachment, index) => {
          const remaining = attachments.length - 4;
          return (
            <button
              key={attachment._id}
              type="button"
              onClick={() => openAt(index)}
              className="group relative min-w-0 overflow-hidden rounded-[4px] bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
              aria-label={`Abrir imagen ${index + 1} de ${attachments.length}: ${attachment.nombre}`}
            >
              <img
                src={attachment.url || undefined}
                alt={attachment.nombre}
                className="h-32 w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
              />
              {index === 3 && remaining > 0 && (
                <span className="absolute inset-0 flex items-center justify-center bg-overlay/60 text-sm font-medium text-on-color">
                  +{remaining}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="!max-w-[min(94vw,1100px)] gap-0 overflow-hidden rounded-[4px] border-foreground bg-inverse p-0 text-on-color [&>button]:right-5 [&>button]:top-5 [&>button]:z-20 [&>button]:text-on-color">
          <DialogTitle className="sr-only">Galería de imágenes de la RFI</DialogTitle>
          <DialogDescription className="sr-only">
            Usa los controles anterior y siguiente o las flechas del teclado para
            recorrer las imágenes.
          </DialogDescription>

          <div className="flex min-h-14 items-center gap-3 border-b border-on-color/10 px-5 pr-14">
            <Images className="h-5 w-5 shrink-0 text-on-color/70" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-sm text-on-color">
              {currentAttachment.nombre}
            </p>
            <span className="text-xs text-on-color/60">
              {currentIndex + 1} / {attachments.length}
            </span>
          </div>

          <div className="relative flex min-h-[360px] items-center justify-center bg-overlay/35 px-14 py-6">
            <img
              src={currentAttachment.url || undefined}
              alt={currentAttachment.nombre}
              className="max-h-[68vh] max-w-full rounded-[4px] object-contain"
            />
            {attachments.length > 1 && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={showPrevious}
                  className="absolute left-3 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full bg-overlay/45 text-on-color hover:bg-overlay/70 hover:text-on-color"
                  aria-label="Imagen anterior"
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={showNext}
                  className="absolute right-3 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full bg-overlay/45 text-on-color hover:bg-overlay/70 hover:text-on-color"
                  aria-label="Imagen siguiente"
                >
                  <ChevronRight className="h-6 w-6" aria-hidden="true" />
                </Button>
              </>
            )}
          </div>

          {attachments.length > 1 && (
            <div className="flex gap-2 overflow-x-auto border-t border-on-color/10 p-3">
              {attachments.map((attachment, index) => (
                <button
                  key={attachment._id}
                  type="button"
                  onClick={() => setCurrentIndex(index)}
                  className={cn(
                    "shrink-0 overflow-hidden rounded-[4px] border-2",
                    index === currentIndex
                      ? "border-on-color"
                      : "border-transparent opacity-60 hover:opacity-100",
                  )}
                  aria-label={`Ver ${attachment.nombre}`}
                  aria-current={index === currentIndex ? "true" : undefined}
                >
                  <img
                    src={attachment.url || undefined}
                    alt=""
                    className="h-14 w-20 object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AttachmentList({
  attachments,
  compact = false,
}: {
  attachments: Array<{
    _id: Id<"rfi_attachments">;
    nombre: string;
    size: number;
    url: string | null;
    mime_type?: string;
  }>;
  compact?: boolean;
}) {
  const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });

  const previewItems = useMemo<PreviewDocumentItem[]>(
    () =>
      attachments.map((attachment) => ({
        id: attachment._id,
        name: attachment.nombre,
        url: attachment.url,
        mimeType: attachment.mime_type,
        size: attachment.size,
      })),
    [attachments],
  );

  return (
    <>
      <ul className="space-y-2" data-viewer-readonly-allow="true">
        {attachments.map((attachment, index) => {
          const previewKind = attachment.url
            ? getPreviewKind({
                mimeType: attachment.mime_type,
                name: attachment.nombre,
                url: attachment.url,
              })
            : "unsupported";

          return (
            <li key={attachment._id}>
              {attachment.url ? (
                previewKind !== "unsupported" ? (
                  <button
                    type="button"
                    onClick={() => setPreviewState({ open: true, index })}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-[4px] text-left text-sm text-foreground hover:bg-background",
                      compact ? "px-0 py-2" : "border border-border px-3 py-2",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Paperclip className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
                      <span className="truncate">{attachment.nombre}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle-foreground">
                      {formatFileSize(attachment.size)}
                    </span>
                  </button>
                ) : (
                  <a
                    href={attachment.url}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-[4px] text-sm text-foreground hover:bg-background",
                      compact ? "px-0 py-2" : "border border-border px-3 py-2",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Paperclip className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
                      <span className="truncate">{attachment.nombre}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle-foreground">
                      {formatFileSize(attachment.size)}
                    </span>
                  </a>
                )
              ) : (
                <div className="rounded-sm border border-border px-3 py-2 text-sm text-muted-foreground">
                  {attachment.nombre}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <DocumentPreviewDialog
        open={previewState.open}
        onOpenChange={(open) => setPreviewState((prev) => ({ ...prev, open }))}
        items={previewItems}
        initialIndex={previewState.index}
      />
    </>
  );
}

function ImpactSummary({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  const labelByValue: Record<string, string> = {
    yes: "Sí",
    no: "No",
    unknown: "Por determinar",
    na: "No aplica",
  };
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-sm font-medium text-foreground">
        {labelByValue[value] || value}
      </p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

function CenteredMessage({ message, backTo }: { message: string; backTo?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4">
      <p className="max-w-md text-center text-sm text-muted-foreground">{message}</p>
      {backTo && (
        <Button asChild variant="outline" className="rounded-sm">
          <Link to={backTo}>Volver al registro de RFIs</Link>
        </Button>
      )}
    </div>
  );
}
