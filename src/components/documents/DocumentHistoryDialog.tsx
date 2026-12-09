import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Eye, History, Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DOCUMENT_UPLOAD_RULE,
  formatFileSize,
  validateAttachmentFile,
  type AttachmentValidationRule,
} from "@/lib/attachments";
import { formatDateTime } from "@/lib/format";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "./DocumentPreviewDialog";

export type DocumentVersionEntry = {
  id: string;
  name: string;
  url?: string | null;
  mimeType?: string | null;
  typeLabel?: string | null;
  size?: number | null;
  revision?: string | null;
  note?: string | null;
  replacedAt: number;
  replacedByName?: string | null;
};

type CurrentVersionSummary = {
  name: string;
  url?: string | null;
  mimeType?: string | null;
  typeLabel?: string | null;
  size?: number | null;
  revision?: string | null;
  updatedAt?: number | null;
};

type DocumentHistoryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  currentFile: CurrentVersionSummary;
  versions: DocumentVersionEntry[] | undefined;
  canReplace?: boolean;
  validationRule?: AttachmentValidationRule;
  showRevisionFields?: boolean;
  defaultRevision?: string;
  onReplaceFile?: (payload: {
    file: File;
    revision?: string;
    nota?: string;
  }) => Promise<void>;
  onPreviewItems?: (items: PreviewDocumentItem[], initialIndex: number) => void;
  changeHistoryContent?: ReactNode;
  changeHistoryTabLabel?: string;
};

export function DocumentHistoryDialog({
  open,
  onOpenChange,
  title,
  subtitle,
  currentFile,
  versions,
  canReplace = false,
  validationRule = DOCUMENT_UPLOAD_RULE,
  showRevisionFields = false,
  defaultRevision = "",
  onReplaceFile,
  onPreviewItems,
  changeHistoryContent,
  changeHistoryTabLabel = "Historial de cambios",
}: DocumentHistoryDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [revision, setRevision] = useState(defaultRevision);
  const [nota, setNota] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<"versions" | "activity">("versions");

  useEffect(() => {
    if (!open) return;
    setSelectedFile(null);
    setRevision(defaultRevision);
    setNota("");
    setReplacing(false);
    setActiveTab("versions");
  }, [defaultRevision, open]);

  const allPreviewItems: PreviewDocumentItem[] = [
    {
      id: "current",
      name: currentFile.name,
      url: currentFile.url,
      mimeType: currentFile.mimeType,
      type: currentFile.revision ? `Rev. ${currentFile.revision}` : currentFile.typeLabel,
      size: currentFile.size,
      subtitle: "Versión vigente",
    },
    ...(versions || []).map((version) => ({
      id: version.id,
      name: version.name,
      url: version.url,
      mimeType: version.mimeType,
      type: version.revision ? `Rev. ${version.revision}` : version.typeLabel,
      size: version.size,
      subtitle: `Reemplazado ${formatDateTime(version.replacedAt)}${
        version.replacedByName ? ` por ${version.replacedByName}` : ""
      }`,
    })),
  ];

  const openPreview = (index: number) => {
    if (onPreviewItems) {
      onPreviewItems(allPreviewItems, index);
    } else {
      setPreviewIndex(index);
      setPreviewOpen(true);
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const error = validateAttachmentFile(file, validationRule);
    if (error) {
      toast.error("Archivo no válido", { description: error });
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmitReplace = async () => {
    if (!selectedFile || !onReplaceFile || !canReplace) return;
    setReplacing(true);
    try {
      await onReplaceFile({
        file: selectedFile,
        revision: showRevisionFields ? revision.trim() || undefined : undefined,
        nota: showRevisionFields ? nota.trim() || undefined : undefined,
      });
      setSelectedFile(null);
      setNota("");
      toast.success("Archivo actualizado", {
        description: "La versión anterior se conservó en el historial.",
      });
    } catch (error) {
      toast.error("No se pudo reemplazar el archivo", {
        description:
          error instanceof Error ? error.message : "Ocurrió un error inesperado.",
      });
    } finally {
      setReplacing(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !replacing && onOpenChange(next)}>
        <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden rounded-none border-border bg-card p-0">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-12">
            <DialogTitle className="flex items-center gap-2 text-lg font-medium text-foreground">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{title}</span>
            </DialogTitle>
            <DialogDescription>
              {subtitle || "Consulta versiones anteriores o reemplaza el archivo conservando el historial."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {changeHistoryContent ? (
              <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as "versions" | "activity")}>
                <TabsList data-viewer-readonly-allow="true" className="mb-5 grid w-full grid-cols-2 rounded-none">
                  <TabsTrigger value="versions" data-viewer-readonly-allow="true" className="rounded-none">
                    Versiones de archivo
                  </TabsTrigger>
                  <TabsTrigger value="activity" data-viewer-readonly-allow="true" className="rounded-none">
                    {changeHistoryTabLabel}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="versions" className="mt-0 space-y-6">
                  {canReplace && onReplaceFile && (
                    <section className="space-y-4 border border-border bg-background p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-medium text-foreground">
                            Reemplazar archivo actual
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            El archivo vigente pasará automáticamente al historial.
                          </p>
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept={validationRule.accept}
                          className="hidden"
                          onChange={handleFileChange}
                          disabled={replacing}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-none"
                          disabled={replacing}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Upload className="h-4 w-4" aria-hidden="true" />
                          Seleccionar archivo
                        </Button>
                      </div>

                      {selectedFile && (
                        <div className="space-y-3 border-t border-border pt-3">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="min-w-0 truncate font-medium text-foreground">
                              {selectedFile.name}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {formatFileSize(selectedFile.size)}
                            </span>
                          </div>

                          {showRevisionFields && (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <Label htmlFor="history-replace-revision">Revisión</Label>
                                <Input
                                  id="history-replace-revision"
                                  value={revision}
                                  onChange={(event) => setRevision(event.target.value)}
                                  placeholder="Ej. Rev. B"
                                  maxLength={40}
                                  className="rounded-none"
                                  disabled={replacing}
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="history-replace-note">Nota del cambio (opcional)</Label>
                                <Input
                                  id="history-replace-note"
                                  value={nota}
                                  onChange={(event) => setNota(event.target.value)}
                                  placeholder="Motivo de actualización"
                                  maxLength={300}
                                  className="rounded-none"
                                  disabled={replacing}
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="rounded-none"
                              disabled={replacing}
                              onClick={() => setSelectedFile(null)}
                            >
                              Cancelar
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="rounded-none"
                              disabled={replacing}
                              onClick={handleSubmitReplace}
                            >
                              {replacing ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                  Subiendo...
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                  Guardar nueva versión
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  <section className="space-y-2">
                    <h3 className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                      Versión vigente
                    </h3>
                    <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {currentFile.name}
                          </span>
                          {currentFile.revision && (
                            <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                              Rev. {currentFile.revision}
                            </Badge>
                          )}
                          {currentFile.typeLabel && (
                            <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                              {currentFile.typeLabel}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatFileSize(currentFile.size)}
                          {currentFile.updatedAt ? ` · Actualizado ${formatDateTime(currentFile.updatedAt)}` : ""}
                        </p>
                      </div>

                      {currentFile.url && (
                        <div className="flex items-center gap-1" data-viewer-readonly-allow="true">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-none"
                            onClick={() => openPreview(0)}
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            Ver
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-none"
                            asChild
                          >
                            <a
                              href={currentFile.url}
                              download={currentFile.name}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Descargar ${currentFile.name}`}
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                            </a>
                          </Button>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                      Versiones anteriores
                    </h3>
                    {versions === undefined ? (
                      <div className="flex items-center justify-center border border-border py-8">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                      </div>
                    ) : versions.length === 0 ? (
                      <div className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                        No hay versiones anteriores registradas.
                      </div>
                    ) : (
                      <div className="divide-y divide-border border border-border">
                        {versions.map((version, index) => (
                          <div
                            key={version.id}
                            className="flex flex-wrap items-center justify-between gap-3 bg-card p-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {version.name}
                                </span>
                                {version.revision && (
                                  <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                                    Rev. {version.revision}
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {formatFileSize(version.size)} · Reemplazado {formatDateTime(version.replacedAt)}
                                {version.replacedByName ? ` por ${version.replacedByName}` : ""}
                              </p>
                              {version.note && (
                                <p className="mt-1 text-xs text-foreground">{version.note}</p>
                              )}
                            </div>

                            {version.url && (
                              <div className="flex items-center gap-1" data-viewer-readonly-allow="true">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 rounded-none"
                                  onClick={() => openPreview(index + 1)}
                                >
                                  <Eye className="h-4 w-4" aria-hidden="true" />
                                  Ver
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-none"
                                  asChild
                                >
                                  <a
                                    href={version.url}
                                    download={version.name}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Descargar ${version.name}`}
                                  >
                                    <Download className="h-4 w-4" aria-hidden="true" />
                                  </a>
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </TabsContent>

                <TabsContent value="activity" className="mt-0">
                  {changeHistoryContent}
                </TabsContent>
              </Tabs>
            ) : (
              <div className="space-y-6">
                {canReplace && onReplaceFile && (
                  <section className="space-y-4 border border-border bg-background p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-medium text-foreground">
                          Reemplazar archivo actual
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          El archivo vigente pasará automáticamente al historial.
                        </p>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept={validationRule.accept}
                        className="hidden"
                        onChange={handleFileChange}
                        disabled={replacing}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-none"
                        disabled={replacing}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4" aria-hidden="true" />
                        Seleccionar archivo
                      </Button>
                    </div>

                    {selectedFile && (
                      <div className="space-y-3 border-t border-border pt-3">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate font-medium text-foreground">
                            {selectedFile.name}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {formatFileSize(selectedFile.size)}
                          </span>
                        </div>

                        {showRevisionFields && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label htmlFor="history-replace-revision">Revisión</Label>
                              <Input
                                id="history-replace-revision"
                                value={revision}
                                onChange={(event) => setRevision(event.target.value)}
                                placeholder="Ej. Rev. B"
                                maxLength={40}
                                className="rounded-none"
                                disabled={replacing}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label htmlFor="history-replace-note">Nota del cambio (opcional)</Label>
                              <Input
                                id="history-replace-note"
                                value={nota}
                                onChange={(event) => setNota(event.target.value)}
                                placeholder="Motivo de actualización"
                                maxLength={300}
                                className="rounded-none"
                                disabled={replacing}
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="rounded-none"
                            disabled={replacing}
                            onClick={() => setSelectedFile(null)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="rounded-none"
                            disabled={replacing}
                            onClick={handleSubmitReplace}
                          >
                            {replacing ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                Subiendo...
                              </>
                            ) : (
                              <>
                                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                                Guardar nueva versión
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                <section className="space-y-2">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                    Versión vigente
                  </h3>
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {currentFile.name}
                        </span>
                        {currentFile.revision && (
                          <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                            Rev. {currentFile.revision}
                          </Badge>
                        )}
                        {currentFile.typeLabel && (
                          <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                            {currentFile.typeLabel}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatFileSize(currentFile.size)}
                        {currentFile.updatedAt ? ` · Actualizado ${formatDateTime(currentFile.updatedAt)}` : ""}
                      </p>
                    </div>

                    {currentFile.url && (
                      <div className="flex items-center gap-1" data-viewer-readonly-allow="true">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-none"
                          onClick={() => openPreview(0)}
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          Ver
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-none"
                          asChild
                        >
                          <a
                            href={currentFile.url}
                            download={currentFile.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Descargar ${currentFile.name}`}
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                          </a>
                        </Button>
                      </div>
                    )}
                  </div>
                </section>

                <section className="space-y-2">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                    Versiones anteriores
                  </h3>
                  {versions === undefined ? (
                    <div className="flex items-center justify-center border border-border py-8">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : versions.length === 0 ? (
                    <div className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                      No hay versiones anteriores registradas.
                    </div>
                  ) : (
                    <div className="divide-y divide-border border border-border">
                      {versions.map((version, index) => (
                        <div
                          key={version.id}
                          className="flex flex-wrap items-center justify-between gap-3 bg-card p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-foreground">
                                {version.name}
                              </span>
                              {version.revision && (
                                <Badge variant="outline" className="rounded-none px-2 py-0 text-xs font-normal">
                                  Rev. {version.revision}
                                </Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {formatFileSize(version.size)} · Reemplazado {formatDateTime(version.replacedAt)}
                              {version.replacedByName ? ` por ${version.replacedByName}` : ""}
                            </p>
                            {version.note && (
                              <p className="mt-1 text-xs text-foreground">{version.note}</p>
                            )}
                          </div>

                          {version.url && (
                            <div className="flex items-center gap-1" data-viewer-readonly-allow="true">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 rounded-none"
                                onClick={() => openPreview(index + 1)}
                              >
                                <Eye className="h-4 w-4" aria-hidden="true" />
                                Ver
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-none"
                                asChild
                              >
                                <a
                                  href={version.url}
                                  download={version.name}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Descargar ${version.name}`}
                                >
                                  <Download className="h-4 w-4" aria-hidden="true" />
                                </a>
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {!onPreviewItems && (
        <DocumentPreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          items={allPreviewItems}
          initialIndex={previewIndex}
        />
      )}
    </>
  );
}
