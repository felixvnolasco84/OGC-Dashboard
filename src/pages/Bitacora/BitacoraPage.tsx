import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSafeLocationSearch } from "@/hooks/use-safe-location-search";
import { parseEnumParam } from "@/lib/deepLinks";
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CloudDownload,
  Download,
  Eye,
  FileText,
  ImageOff,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import BitacoraCalendarView from "@/components/Bitacora/BitacoraCalendarView";
import BitacoraGalleryModal from "@/components/Bitacora/BitacoraGalleryModal";
import { BitacoraAvailabilityNotice, BitacoraPreparationPanel, BitacoraStatusHeader } from "@/components/Bitacora/BitacoraStatus";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBitacoraModal } from "@/hooks/use-bitacora-modal";
import { useBitacoraRepository } from "@/lib/bitacora-offline/context";
import type {
  BitacoraAttachmentView,
  BitacoraEntryView,
} from "@/lib/bitacora-offline/types";
import styles from "./BitacoraPage.module.css";

const months = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

interface GalleryState {
  isOpen: boolean;
  photos: BitacoraAttachmentView[];
  initialIndex: number;
  initialCommentsOpen?: boolean;
  logDate?: string;
  logResponsable?: string;
  logTitle?: string;
}

function displayDate(value: string) {
  const [day, month, year] = value.split("/").map(Number);
  return day && month && year ? `${day} ${months[month - 1]}, ${year}` : value;
}

function dateValue(value: string) {
  const [day, month, year] = value.split("/").map(Number);
  return year && month && day ? new Date(year, month - 1, day).getTime() : 0;
}

function truncateName(value: string, length = 17) {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

function syncLabel(entry: BitacoraEntryView): { text: string; variant: BadgeProps["variant"] } {
  if (entry.sync_state === "conflict") return { text: "Conflicto", variant: "danger" };
  if (entry.sync_state === "error") return { text: "Error", variant: "danger" };
  if (entry.sync_state === "syncing") return { text: "Sincronizando", variant: "neutral" };
  if (entry.sync_state === "pending") return { text: "Guardado localmente", variant: "warning" };
  return { text: "Sincronizado", variant: "success" };
}

function DocumentPill({ file, online, fallback, downloading, onDownload }: {
  file: BitacoraAttachmentView;
  online: boolean;
  fallback: boolean;
  downloading: boolean;
  onDownload: () => Promise<void>;
}) {
  const href = online ? file.url || file.local_url : file.local_url;
  const canOpen = file.available_offline || online;
  return (
    <div className="max-w-full space-y-1">
    <div className="inline-flex max-w-full items-center border border-border bg-card text-xs text-foreground">
      {canOpen && href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-1.5 px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted hover:underline"
          onClick={(event) => event.stopPropagation()}
        >
          <FileText className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{truncateName(file.nombre)}</span>
        </a>
      ) : (
        <span className="inline-flex min-w-0 items-center gap-1.5 px-3 py-1.5 text-muted-foreground">
          <FileText className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{truncateName(file.nombre)}</span>
        </span>
      )}
      {fallback && !file.available_offline && (
        <span className="border-l border-border">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title={online ? "Descargar para uso sin conexión" : "Descargar automáticamente al reconectar"}
            aria-label={`${file.download_error ? "Reintentar descarga de" : "Guardar"} ${file.nombre} sin conexión`}
            aria-busy={downloading}
            disabled={downloading || Boolean(file.download_requested && !file.download_error)}
            onClick={(event) => {
              event.stopPropagation();
              void onDownload();
            }}
          >
            {downloading ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : file.download_requested ? <CloudDownload /> : online ? <Download /> : <WifiOff />}
          </Button>
        </span>
      )}
    </div>
    {fallback && <p className="text-xs text-muted-foreground">{file.available_offline ? "Disponible sin conexión" : downloading ? "Descargando…" : file.download_error ? "Descarga fallida" : file.download_requested ? online ? "Descarga pendiente" : "Descarga en espera de conexión" : "Necesita conexión"}</p>}
    {file.download_error && <p className="max-w-64 break-words text-xs text-destructive">{file.download_error}</p>}
    </div>
  );
}

function PhotoPreview({ file, online, fallback, downloading, onDownload, onOpen }: {
  file: BitacoraAttachmentView;
  online: boolean;
  fallback: boolean;
  downloading: boolean;
  onDownload: () => void;
  onOpen: () => void;
}) {
  const source = online ? file.url || file.local_url : file.local_url;
  if (source && (online || file.available_offline)) {
    return (
      <div className="w-24 shrink-0 space-y-1">
      <Button
        type="button"
        onClick={onOpen}
        variant="mediaThumbnail"
        size="thumbnail"
        title="Abrir en la galería"
      >
        <img src={source} alt={file.descripcion || file.nombre} className="h-full w-full object-cover" />
        {!online && <span className="absolute bottom-1 right-1 bg-overlay/80 px-1.5 py-0.5 text-xs text-on-color">Offline</span>}
      </Button>
      {fallback && <p className="text-xs text-muted-foreground">{file.available_offline ? "Disponible sin conexión" : "Necesita conexión"}</p>}
      {file.download_error && <p className="break-words text-xs text-destructive">{file.download_error}</p>}
      </div>
    );
  }

  return (
    <div className="w-24 shrink-0 space-y-1">
    <div className="relative h-24 w-24 overflow-hidden border border-border-strong bg-muted">
      {file.thumbnail_url ? (
        <img src={file.thumbnail_url} alt="Vista previa borrosa" className="h-full w-full scale-125 object-cover blur-md" />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-muted to-disabled">
          <ImageOff className="h-6 w-6 text-subtle-foreground" />
        </div>
      )}
      <div className="absolute inset-0 bg-overlay/25" />
      <div className="absolute inset-0">
      <Button
        type="button"
        disabled={downloading || Boolean(file.download_requested && !file.download_error)}
        aria-busy={downloading}
        onClick={onDownload}
        title={online ? "Descargar original para uso sin conexión" : "Descargar automáticamente al reconectar"}
        variant="mediaDownload"
        size="overlayFill"
      >
        {downloading ? <Loader2 aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" /> : file.download_requested ? <CloudDownload className="h-5 w-5" /> : online ? <Download className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
        <span>{downloading ? "Descargando" : file.download_error ? "Reintentar descarga" : file.download_requested ? "En espera" : online ? "Descargar" : "Al reconectar"}</span>
      </Button>
      </div>
    </div>
    <p className="text-xs text-muted-foreground">{file.download_error ? "Descarga fallida" : file.download_requested ? online ? "Descarga pendiente" : "Descarga en espera de conexión" : "Necesita conexión"}</p>
    {file.download_error && <p className="break-words text-xs text-destructive">{file.download_error}</p>}
    </div>
  );
}

export default function BitacoraPage() {
  const repository = useBitacoraRepository();
  const proyectoId = repository.projectId;
  const modal = useBitacoraModal();
  const closeModal = modal.onClose;
  useEffect(() => { closeModal(); }, [closeModal, proyectoId, repository.accountId]);
  const { searchParams, updateParams } = useSafeLocationSearch();
  const view = parseEnumParam(searchParams.get("view"), ["grouped", "calendar"] as const, "grouped");
  const setView = useCallback(
    (nextView: "grouped" | "calendar") => {
      updateParams({ view: nextView === "grouped" ? null : nextView }, { replace: true });
    },
    [updateParams],
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const [deleteEntry, setDeleteEntry] = useState<BitacoraEntryView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [gallery, setGallery] = useState<GalleryState>({ isOpen: false, photos: [], initialIndex: 0 });
  const activeGalleryPhotoRef = useRef<string | null>(null);
  const invalidPhotoToastRef = useRef<string | null>(null);
  const invalidEntryToastRef = useRef<string | null>(null);
  const syncedEntryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!repository.isReady) return;
    const requestedEntryId = searchParams.get("entry");
    if (!requestedEntryId) {
      invalidEntryToastRef.current = null;
      syncedEntryRef.current = null;
      return;
    }
    const matchingEntry = repository.entries.find(
      (entry) => entry.server_id === requestedEntryId || entry.client_id === requestedEntryId,
    );
    if (!matchingEntry) {
      if (!repository.isLoadingMore && invalidEntryToastRef.current !== requestedEntryId) {
        invalidEntryToastRef.current = requestedEntryId;
        toast.error("No se encontró el reporte en la bitácora.");
        updateParams({ entry: null }, { replace: true });
      }
      return;
    }
    invalidEntryToastRef.current = null;
    if (syncedEntryRef.current !== requestedEntryId) {
      syncedEntryRef.current = requestedEntryId;
      setExpanded((current) => {
        if (current.has(matchingEntry.client_id)) return current;
        const next = new Set(current);
        next.add(matchingEntry.client_id);
        return next;
      });
      const category = matchingEntry.categoria || "General";
      setExpandedCategories((current) => {
        if (current.has(category)) return current;
        const next = new Set(current);
        next.add(category);
        return next;
      });
    }
  }, [repository.entries, repository.isLoadingMore, repository.isReady, searchParams, updateParams]);

  useEffect(() => {
    const requestedPhotoId = searchParams.get("photo");
    if (!requestedPhotoId) {
      invalidPhotoToastRef.current = null;
      if (gallery.isOpen && activeGalleryPhotoRef.current !== null) {
        activeGalleryPhotoRef.current = null;
        setGallery((current) => ({ ...current, isOpen: false, initialCommentsOpen: false }));
      }
      return;
    }
    if (!repository.isOnline || !repository.isReady) return;
    if (gallery.isOpen && activeGalleryPhotoRef.current === requestedPhotoId) return;

    const matchingEntry = repository.entries.find((entry) =>
      entry.fotos.some((photo) => photo.server_id === requestedPhotoId),
    );
    if (!matchingEntry) {
      if (!repository.isLoadingMore) {
        if (invalidPhotoToastRef.current !== requestedPhotoId) {
          invalidPhotoToastRef.current = requestedPhotoId;
          toast.error("No se encontró la fotografía en la bitácora.");
        }
        updateParams({ photo: null }, { replace: true });
      }
      return;
    }
    const photos = matchingEntry.fotos.filter((photo) => Boolean(photo.local_url || photo.url));
    const selectedIndex = photos.findIndex((photo) => photo.server_id === requestedPhotoId);
    if (selectedIndex < 0) {
      if (invalidPhotoToastRef.current !== requestedPhotoId) {
        invalidPhotoToastRef.current = requestedPhotoId;
        toast.error("No se encontró la fotografía en la bitácora.");
      }
      updateParams({ photo: null }, { replace: true });
      return;
    }
    invalidPhotoToastRef.current = null;
    activeGalleryPhotoRef.current = requestedPhotoId;
    setExpanded((current) => {
      if (current.has(matchingEntry.client_id)) return current;
      const next = new Set(current);
      next.add(matchingEntry.client_id);
      return next;
    });
    setGallery({
      isOpen: true,
      photos,
      initialIndex: selectedIndex,
      initialCommentsOpen: true,
      logDate: displayDate(matchingEntry.fecha),
      logResponsable: matchingEntry.responsable,
      logTitle: matchingEntry.departamento || matchingEntry.categoria,
    });
  }, [gallery.isOpen, repository.entries, repository.isLoadingMore, repository.isOnline, repository.isReady, searchParams, updateParams]);

  const grouped = useMemo(() => {
    const result: Record<string, BitacoraEntryView[]> = {};
    [...repository.entries].sort((a, b) => dateValue(b.fecha) - dateValue(a.fecha)).forEach((entry) => {
      (result[entry.categoria || "General"] ??= []).push(entry);
    });
    return result;
  }, [repository.entries]);

  const open = (mode: "create" | "edit" | "view", logEntry?: BitacoraEntryView, fecha?: string, categoria?: string) => {
    modal.onOpen({ proyectoId, mode, logEntry, fecha, categoria });
  };

  const toggleEntry = (entryClientId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(entryClientId)) next.delete(entryClientId);
      else next.add(entryClientId);
      return next;
    });
  };

  const toggleCategory = (category: string) => {
    setExpandedCategories((current) => {
      const next = new Set(current);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const downloadAttachment = async (file: BitacoraAttachmentView) => {
    if (downloading.has(file.client_id) || (file.download_requested && !file.download_error)) return;
    setDownloading((current) => new Set(current).add(file.client_id));
    try {
      const result = await repository.makeAttachmentAvailableOffline(file.client_id);
      toast.success(result === "queued"
        ? `${file.nombre} se descargará al recuperar la conexión.`
        : `${file.nombre} ya está disponible sin conexión.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo descargar el archivo.");
    } finally {
      setDownloading((current) => {
        const next = new Set(current);
        next.delete(file.client_id);
        return next;
      });
    }
  };

  const openGallery = (entry: BitacoraEntryView, selectedClientId?: string) => {
    const photos = repository.isOnline
      ? entry.fotos.filter((photo) => Boolean(photo.local_url || photo.url))
      : entry.fotos.filter((photo) => photo.available_offline && Boolean(photo.local_url));
    if (photos.length === 0) {
      toast.info(repository.isOnline
        ? "No hay imágenes disponibles para abrir en la galería."
        : "No hay imágenes de este reporte descargadas en el dispositivo.");
      return;
    }
    const selectedIndex = selectedClientId ? photos.findIndex((photo) => photo.client_id === selectedClientId) : 0;
    const resolvedIndex = Math.max(selectedIndex, 0);
    const activePhotoServerId = photos[resolvedIndex]?.server_id ?? null;
    activeGalleryPhotoRef.current = activePhotoServerId;
    updateParams({ photo: activePhotoServerId }, { replace: !activePhotoServerId });
    setGallery({
      isOpen: true,
      photos,
      initialIndex: resolvedIndex,
      logDate: displayDate(entry.fecha),
      logResponsable: entry.responsable,
      logTitle: entry.departamento || entry.categoria,
    });
  };

  const closeGallery = () => {
    activeGalleryPhotoRef.current = null;
    setGallery((current) => ({ ...current, isOpen: false, initialCommentsOpen: false }));
    updateParams({ photo: null }, { replace: true });
  };

  const handleGalleryPhotoChange = useCallback(
    (photo: BitacoraAttachmentView) => {
      const nextServerId = photo.server_id ?? null;
      if (activeGalleryPhotoRef.current === nextServerId) return;
      activeGalleryPhotoRef.current = nextServerId;
      updateParams({ photo: nextServerId }, { replace: true });
    },
    [updateParams],
  );

  const confirmDelete = async () => {
    if (!deleteEntry) return;
    setDeleting(true);
    try {
      const saved = await repository.deleteEntry(deleteEntry.client_id);
      toast.success(saved === "server" ? "Reporte eliminado en el servidor." : repository.isOnline ? "Eliminación guardada; se sincronizará." : "Eliminación guardada localmente.");
      setDeleteEntry(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={`${styles.layout} min-h-[calc(100svh-2.75rem)] min-w-0 bg-card text-foreground`}>
      <header className="border-b border-border bg-card px-4 py-5 sm:px-6 sm:py-8 xl:px-12">
        <div className="space-y-4 sm:space-y-5">
          <BitacoraStatusHeader />

          {repository.isReady && <div className={styles.toolbar}>
            <div className={`${styles.viewSwitcher} gap-px border border-border bg-border`} role="group" aria-label="Vista de bitácora">
              <Button type="button" data-viewer-readonly-allow="true" variant="viewToggle" size="segment" aria-pressed={view === "grouped"} onClick={() => setView("grouped")}>
                <ChevronDown className="h-4 w-4" />Agrupado
              </Button>
              <Button type="button" data-viewer-readonly-allow="true" variant="viewToggle" size="segment" aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>
                <CalendarIcon className="h-4 w-4" />Calendario
              </Button>
            </div>
            {repository.canCreate && (
              <Button type="button" size="action" variant="default" onClick={() => open("create")}><Plus className="h-4 w-4" />Agregar reporte</Button>
            )}
          </div>}
          {repository.isReady && <BitacoraAvailabilityNotice />}
        </div>
      </header>

      {!repository.isReady ? <BitacoraPreparationPanel /> : <>
      <main className="space-y-5 bg-card px-4 py-5 sm:px-6 sm:py-6 xl:px-12">
        {view === "calendar" && (
          <BitacoraCalendarView
            proyectoId={proyectoId}
            logEntries={repository.entries}
            canCreate={repository.canCreate}
            onOpenModal={({ mode, logEntry, fecha }) => open(mode, logEntry, fecha)}
          />
        )}

        {view === "grouped" && Object.entries(grouped).map(([category, entries]) => {
          const visibleEntries = expandedCategories.has(category) ? entries : entries.slice(0, 6);
          return (
            <section key={category} className="border border-border bg-card text-left">
              <div className="flex min-h-[4.25rem] items-center justify-between gap-3 border-b border-border bg-muted/30 px-3 py-3 sm:px-5">
                <h2 className="min-w-0 text-lg leading-snug text-foreground [overflow-wrap:anywhere]">{category}</h2>
                {repository.canCreate && (
                  <Button type="button" variant="outline" size="actionIcon" onClick={() => open("create", undefined, undefined, category)}>
                    <Plus className="h-4 w-4" /><span className="sr-only">Agregar reporte a {category}</span>
                  </Button>
                )}
              </div>

              <div className="divide-y divide-border">
                {visibleEntries.map((entry) => {
                  const isExpanded = expanded.has(entry.client_id);
                  const badge = syncLabel(entry);
                  return (
                    <article key={entry.client_id}>
                      <div className={`${styles.reportRow} px-3 py-3 transition-colors hover:bg-muted/30 sm:px-5 sm:py-4`}>
                        <Button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-label={`${isExpanded ? "Contraer" : "Expandir"} reporte del ${displayDate(entry.fecha)}`}
                          variant="entry"
                          size="reportDisclosure"
                          onClick={() => toggleEntry(entry.client_id)}
                        >
                          {isExpanded ? <ChevronDown aria-hidden="true" className="mt-1 text-muted-foreground" /> : <ChevronRight aria-hidden="true" className="mt-1 text-muted-foreground" />}
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <span className="block text-base leading-snug font-normal">{displayDate(entry.fecha)}</span>
                            <span className="mt-1 block text-sm font-normal leading-snug text-muted-foreground">{entry.departamento || "Partida sin nombre"}</span>
                          </span>
                        </Button>

                        <div className={styles.reportMenu}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="quiet" size="actionIcon" aria-label={`Acciones del reporte del ${displayDate(entry.fecha)}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => open("view", entry)}><Eye className="mr-2 h-4 w-4" />Ver detalles</DropdownMenuItem>
                              {repository.canEditEntry(entry) && <DropdownMenuItem onClick={() => open("edit", entry)}><Pencil className="mr-2 h-4 w-4" />Editar</DropdownMenuItem>}
                              {repository.canManageEntries && <DropdownMenuItem variant="destructive" onClick={() => setDeleteEntry(entry)}><Trash2 className="mr-2 h-4 w-4" />Eliminar</DropdownMenuItem>}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        <div className={`${styles.reportMetadata} min-w-0 space-y-2`}>
                          <div className="flex flex-wrap items-center gap-1.5 [&>*]:max-w-full [&>*]:leading-tight [&>*]:[overflow-wrap:anywhere]">
                            <Badge variant={entry.status && entry.status !== "Sin problemas" ? "warning" : "success"}>
                              {entry.status || "Sin problemas"}
                            </Badge>
                            {entry.sync_state !== "synced" && <Badge variant={badge.variant}>{badge.text}</Badge>}
                            {entry.familias_tags.map((tag) => <Badge key={tag} variant="neutral">{tag}</Badge>)}
                          </div>
                          {entry.documentos.length > 0 && (
                            <div className="flex flex-wrap items-start gap-2">
                              {entry.documentos.slice(0, 2).map((file) => (
                                <DocumentPill key={file.client_id} file={file} online={repository.isOnline} fallback={repository.mode === "offline"} downloading={downloading.has(file.client_id)} onDownload={() => downloadAttachment(file)} />
                              ))}
                              {entry.documentos.length > 2 && <span className="text-xs text-muted-foreground">+{entry.documentos.length - 2} documentos</span>}
                            </div>
                          )}
                        </div>

                        <div className={`${styles.reportOwner} flex min-w-0 items-center gap-2`}>
                          <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-foreground">{entry.responsable.slice(0, 1).toUpperCase()}</span>
                          <span className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">{entry.responsable}</span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-border bg-background px-3 py-4 text-left [overflow-wrap:anywhere] sm:py-5 sm:pl-11 sm:pr-5">
                          <div className="flex flex-wrap items-start gap-5">
                            <div className="min-w-0 flex-[1_1_18rem] space-y-5">
                              <div>
                                <h3 className="mb-2 text-sm font-medium text-foreground">Retos / Incidencias</h3>
                                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{entry.comentarios || "Sin incidencias reportadas."}</p>
                              </div>
                              <div>
                                <h3 className="mb-2 text-sm font-medium text-foreground">Avance general</h3>
                                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{entry.avance_dia}</p>
                              </div>
                            </div>

                            {entry.fotos.length > 0 && (
                              <div className="flex max-w-full flex-wrap gap-3">
                                {entry.fotos.slice(0, 3).map((file) => (
                                  <PhotoPreview
                                    key={file.client_id}
                                    file={file}
                                    online={repository.isOnline}
                                    fallback={repository.mode === "offline"}
                                    downloading={downloading.has(file.client_id)}
                                    onDownload={() => void downloadAttachment(file)}
                                    onOpen={() => openGallery(entry, file.client_id)}
                                  />
                                ))}
                                {entry.fotos.length > 3 && (
                                  <Button type="button" onClick={() => openGallery(entry)} variant="mediaMore" size="thumbnail">
                                    +{entry.fotos.length - 3} más
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          {(repository.mode === "offline" || entry.sync_state !== "synced") && <p className="mt-4 text-xs text-muted-foreground">Estado de cambios: {badge.text}</p>}
                          {entry.sync_state === "error" && <p className="mt-2 break-words text-sm text-destructive">{entry.sync_error || "Este reporte requiere revisión antes de sincronizar."}</p>}
                          {entry.sync_state === "conflict" && (
                            <div className="mt-6 border border-destructive/30 bg-destructive/10 p-4">
                              <p className="text-destructive">Conflicto de sincronización</p>
                              <p className="mt-1 text-sm text-destructive">{entry.sync_error} Tu versión local nunca se sobrescribirá automáticamente.</p>
                              {entry.server_version && (
                                <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3 text-sm">
                                  <div className="border border-destructive/30 bg-card p-3">
                                    <p className="mb-1  text-foreground">Tu versión local</p><p>{entry.fecha} · {entry.responsable}</p>
                                    <p className="mt-1 whitespace-pre-wrap">{entry.locally_deleted ? "Eliminación pendiente" : entry.avance_dia}</p>
                                  </div>
                                  <div className="border border-destructive/30 bg-card p-3">
                                    <p className="mb-1  text-foreground">Versión del servidor</p><p>{entry.server_version.fecha} · {entry.server_version.responsable}</p>
                                    <p className="mt-1 whitespace-pre-wrap">{entry.server_deleted ? "Eliminado en el servidor" : entry.server_version.avance_dia}</p>
                                  </div>
                                </div>
                              )}
                              <div className="mt-3 flex flex-wrap gap-2">
                                <Button size="sm" variant="outline" onClick={() => void repository.acceptServer(entry.client_id)}>Aceptar servidor</Button>
                                {(entry.locally_deleted ? repository.canManageEntries : repository.canEditEntry(entry)) && !entry.server_deleted && <Button size="sm" variant="default" onClick={() => void repository.reapplyLocal(entry.client_id).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "No se pudo reaplicar la versión local."))}>{entry.locally_deleted ? "Confirmar eliminación" : "Reaplicar versión local"}</Button>}
                                {repository.canCreate && entry.server_deleted && !entry.locally_deleted && <Button size="sm" variant="outline" onClick={() => void repository.restoreAsNew(entry.client_id)}><span className="whitespace-normal">Restaurar como nuevo reporte</span></Button>}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {entries.length > 6 && (
                <div className="flex justify-center border-t border-border py-3">
                  <Button variant="ghost" size="sm" onClick={() => toggleCategory(category)}>
                    <ChevronsUpDown className="h-4 w-4" />{expandedCategories.has(category) ? "Compactar" : `Expandir (${entries.length - 6} más)`}
                  </Button>
                </div>
              )}
            </section>
          );
        })}

        {(repository.canLoadMore || repository.isLoadingMore) && <div className="flex justify-center">
          <Button variant="outline" disabled={repository.isLoadingMore} onClick={repository.loadMore}>
            {repository.isLoadingMore ? "Cargando…" : "Cargar más reportes"}
          </Button>
        </div>}

        {view === "grouped" && repository.entries.length === 0 && (
          <div className="border border-dashed border-border bg-background px-4 py-8 text-center sm:p-12">
            <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
            <h2 className="mt-4">Aún no hay reportes en esta Bitácora</h2>
            <p className="mt-1 text-sm text-muted-foreground">{repository.canCreate ? repository.mode === "online" ? "Puedes agregar el primer reporte del proyecto." : "Puedes agregar el primero; también puedes guardarlo sin conexión mientras esta preparación siga vigente." : "Los reportes aparecerán aquí cuando se incorporen al proyecto."}</p>
          </div>
        )}
      </main>

      <BitacoraGalleryModal
        key={gallery.photos[gallery.initialIndex]?.client_id}
        isOpen={gallery.isOpen}
        onClose={closeGallery}
        photos={gallery.photos}
        initialIndex={gallery.initialIndex}
        initialCommentsOpen={gallery.initialCommentsOpen}
        logDate={gallery.logDate}
        logResponsable={gallery.logResponsable}
        logTitle={gallery.logTitle}
        projectId={proyectoId}
        online={repository.isOnline}
        canWriteComments={repository.canCreate}
        onPhotoViewed={(photo) => repository.makeAttachmentAvailableOffline(photo.client_id)}
        onActivePhotoChange={handleGalleryPhotoChange}
      />

      <AlertDialog open={Boolean(deleteEntry)} onOpenChange={(isOpen) => !isOpen && setDeleteEntry(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este reporte?</AlertDialogTitle>
            <AlertDialogDescription>{repository.mode === "online" && deleteEntry?.sync_state === "synced" ? "El reporte se eliminará en el servidor al confirmar." : "Se ocultará de inmediato. Si ya existe en el servidor, la eliminación quedará pendiente y respetará su revisión actual."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={() => setDeleteEntry(null)} disabled={deleting}>Cancelar</Button>
            <Button type="button" size="sm" variant="destructive" onClick={() => void confirmDelete()} disabled={deleting}>
              {deleting ? "Eliminando…" : "Eliminar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>}
    </div>
  );
}
