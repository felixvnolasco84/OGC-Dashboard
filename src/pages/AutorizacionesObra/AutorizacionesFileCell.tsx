import { useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { FileText } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import {
  DocumentHistoryDialog,
  type DocumentVersionEntry,
} from "@/components/documents/DocumentHistoryDialog";
import type { PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { DocumentActions } from "./DocumentActions";
import { InlinePreviewButton } from "./DocumentPreviewTrigger";
import { useWorkDocumentUploadAccess } from "./useWorkAccess";

export type AutorizacionesHistorialEntry = {
  _id: string;
  documento_nombre: string;
  documento_size: number;
  documento_type: string;
  replaced_at: number;
  replaced_by_name: string;
  url: string | null;
};

export function AutorizacionesFileCell({
  nombre,
  uploadedAt,
  url,
  onUpload,
  onReplace,
  onDelete,
  uploading,
  placeholder,
  emptyLabel = "Por confirmar",
  documentLabel,
  parentType,
  parentId,
  formatDateLabel,
  containerClassName,
  nameClassName = "font-normal truncate max-w-[150px]",
}: {
  nombre?: string;
  uploadedAt?: number;
  url?: string | null;
  onUpload: (file: File) => void | Promise<void>;
  onReplace?: (file: File) => void | Promise<void>;
  onDelete?: () => void;
  uploading: boolean;
  placeholder?: string;
  emptyLabel?: string;
  documentLabel: string;
  parentType: string;
  parentId: string;
  formatDateLabel?: (ts: number) => string;
  containerClassName?: string;
  nameClassName?: string;
}) {
  const canUpload = useWorkDocumentUploadAccess();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const historial = useQuery(
    api.autorizaciones_obra.getHistorial,
    parentId ? { parent_type: parentType, parent_id: parentId } : "skip",
  );

  const versions = useMemo<DocumentVersionEntry[] | undefined>(() => {
    if (!historial) return undefined;
    return (historial as AutorizacionesHistorialEntry[]).map((entry) => ({
      id: entry._id,
      name: entry.documento_nombre,
      url: entry.url,
      mimeType: entry.documento_type,
      typeLabel: entry.documento_type,
      size: entry.documento_size,
      replacedAt: entry.replaced_at,
      replacedByName: entry.replaced_by_name,
    }));
  }, [historial]);

  const previewItems = useMemo<PreviewDocumentItem[]>(
    () => [
      ...(url
        ? [
            {
              id: `${parentId}-current`,
              name: nombre || documentLabel,
              url,
              subtitle: documentLabel,
            },
          ]
        : []),
      ...((historial || []) as AutorizacionesHistorialEntry[])
        .filter((h) => Boolean(h.url))
        .map((h) => ({
          id: h._id,
          name: h.documento_nombre,
          url: h.url,
          mimeType: h.documento_type,
          size: h.documento_size,
          subtitle: `Reemplazado ${new Date(h.replaced_at).toLocaleDateString("es-MX")}${
            h.replaced_by_name ? ` por ${h.replaced_by_name}` : ""
          }`,
        })),
    ],
    [documentLabel, historial, nombre, parentId, url],
  );

  const handleUpload = onReplace ?? onUpload;

  return (
    <div className={containerClassName}>
      <input
        disabled={!canUpload || uploading}
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && canUpload && !uploading) void onUpload(f);
          if (fileInputRef.current) fileInputRef.current.value = "";
        }}
      />
      <input
        disabled={!canUpload || uploading}
        ref={replaceInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && canUpload && !uploading) void handleUpload(f);
          if (replaceInputRef.current) replaceInputRef.current.value = "";
        }}
      />

      {nombre ? (
        <div className="flex flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <InlinePreviewButton
              items={previewItems}
              initialIndex={0}
              className="flex min-w-0 max-w-full items-center gap-1.5 text-left text-sm text-foreground hover:text-muted-foreground"
            >
              <FileText className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
              <span className={nameClassName}>{nombre}</span>
            </InlinePreviewButton>
            <DocumentActions
              nombre={nombre}
              context={`${documentLabel}: ${nombre}`}
              uploading={uploading}
              canUpload={canUpload}
              onChooseFile={() => replaceInputRef.current?.click()}
              onDelete={onDelete}
              onToggleHistory={
                parentId && (historial?.length || canUpload)
                  ? () => setHistoryOpen(true)
                  : undefined
              }
              historyOpen={historyOpen}
            />
          </div>
          {uploadedAt && formatDateLabel && (
            <span className="text-left text-xs font-light text-subtle-foreground">
              {formatDateLabel(uploadedAt)}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {!canUpload && (
            <span className="text-sm text-subtle-foreground">
              {placeholder || emptyLabel}
            </span>
          )}
          <DocumentActions
            context={documentLabel}
            uploading={uploading}
            canUpload={canUpload}
            onChooseFile={() => fileInputRef.current?.click()}
            onToggleHistory={
              parentId && historial?.length ? () => setHistoryOpen(true) : undefined
            }
            historyOpen={historyOpen}
          />
        </div>
      )}

      {parentId && (
        <DocumentHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          title={`Historial · ${documentLabel}`}
          subtitle="Consulta versiones anteriores del archivo o sube un reemplazo conservando el historial."
          currentFile={{
            name: nombre || emptyLabel,
            url,
            updatedAt: uploadedAt,
          }}
          versions={versions}
          canReplace={canUpload}
          onReplaceFile={async ({ file }) => {
            await Promise.resolve(handleUpload(file));
          }}
        />
      )}
    </div>
  );
}
