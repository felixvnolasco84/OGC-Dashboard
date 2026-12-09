import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Download, ExternalLink, Eye, FileText, Loader2 } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTransactionDocumentosModal } from "@/hooks/transaction-documentos-modal";
import { InvoiceAnalysisPanel } from "@/components/invoices/InvoiceAnalysisPanel";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { formatFileSize } from "@/lib/attachments";
import { formatDate } from "@/lib/format";

type Document = {
  _id: Id<"documentos">;
  nombre: string;
  descripcion: string;
  image?: string;
  storage_id?: Id<"_storage">;
  type: string;
  mime_type?: string;
  size?: number;
  uploaded_at?: number;
  url?: string | null;
};

export default function TransactionDocumentosModal() {
  const { isOpen, onClose, transactionId, invoiceId } = useTransactionDocumentosModal();
  const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });

  const transaction = useQuery(
    api.transacciones.getTransactionDocumentsById,
    isOpen && transactionId ? { id: transactionId } : "skip"
  );
  const currentUser = useQuery(api.users.getCurrentUser, isOpen ? {} : "skip");
  const canReviewInvoices = currentUser?.role === "admin" || currentUser?.role === "finance";

  const documents = useMemo(
    () => (transaction?.documents || []) as Document[],
    [transaction?.documents],
  );
  const previewItems = useMemo<PreviewDocumentItem[]>(
    () =>
      documents.map((doc) => ({
        id: doc._id,
        name: doc.nombre,
        url: doc.url || doc.image || null,
        mimeType: doc.mime_type,
        type: doc.type,
        size: doc.size,
        subtitle: doc.descripcion || undefined,
      })),
    [documents],
  );

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent data-square-modal=""
          className="max-h-[90vh] max-w-3xl gap-0 overflow-hidden rounded-none border-border bg-card p-0 shadow-2xl"
        >
          <DialogHeader className="border-b border-border px-6 py-5 pr-12">
            <DialogTitle className="text-lg font-medium">Documentos</DialogTitle>
            <DialogDescription>
              {transaction?.factura ? `Factura ${transaction.factura}` : "Archivos vinculados a la transacción"}
            </DialogDescription>
          </DialogHeader>

          {transaction === undefined ? (
            <div className="flex min-h-64 items-center justify-center" aria-label="Cargando documentos">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : transaction === null ? (
            <div className="flex min-h-64 items-center justify-center px-6 text-sm text-muted-foreground">
              No se encontró la transacción o no tienes permiso para verla.
            </div>
          ) : (
            <div className="max-h-[calc(90vh-81px)] overflow-y-auto">
              {canReviewInvoices && <InvoiceAnalysisPanel transaction={transaction} invoiceId={invoiceId || undefined} />}
              <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-6 py-3 text-sm text-muted-foreground">
                <span className="font-medium text-foreground tabular-nums">
                  {documents.length}
                </span>
                <span>{documents.length === 1 ? "documento" : "documentos"}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDate(transaction.fecha)}</span>
              </div>

              {documents.length === 0 ? (
                <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
                  <FileText className="h-7 w-7 text-subtle-foreground" />
                  <p className="mt-3 text-sm font-medium text-foreground">Sin documentos</p>
                  <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                    No hay archivos vinculados a esta transacción.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {documents.map((doc: Document, index) => {
                    const documentUrl = doc.url || doc.image;
                    const fileSize = doc.size ? formatFileSize(doc.size) : null;

                    return (
                      <article key={doc._id} className="flex flex-col gap-4 px-6 py-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-muted/50">
                            <FileText className="h-4 w-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {documentUrl ? (
                                <button
                                  type="button"
                                  data-viewer-readonly-allow="true"
                                  className="truncate text-left text-sm font-medium text-foreground hover:underline"
                                  onClick={() => setPreviewState({ open: true, index })}
                                >
                                  {doc.nombre}
                                </button>
                              ) : (
                                <p className="truncate text-sm font-medium text-foreground">{doc.nombre}</p>
                              )}
                              <Badge variant="outline" className="rounded-none border-border bg-card px-2 py-0.5 text-xs font-normal text-muted-foreground">
                                {doc.type || "Archivo"}
                              </Badge>
                            </div>
                            {doc.descripcion && (
                              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{doc.descripcion}</p>
                            )}
                            {fileSize && <p className="mt-1 text-xs text-subtle-foreground">{fileSize}</p>}
                          </div>
                        </div>

                        {documentUrl && (
                          <div className="flex shrink-0 items-center gap-1 pl-12 sm:pl-0" data-viewer-readonly-allow="true">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 rounded-none px-2.5 text-muted-foreground hover:text-foreground"
                              onClick={() => setPreviewState({ open: true, index })}
                            >
                              <Eye />
                              Vista previa
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-none text-muted-foreground hover:text-foreground" asChild>
                              <a href={documentUrl} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${doc.nombre} en pestaña nueva`}>
                                <ExternalLink />
                              </a>
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-none text-muted-foreground hover:text-foreground" asChild>
                              <a
                                href={documentUrl}
                                download={doc.nombre}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Descargar ${doc.nombre}`}
                              >
                                <Download />
                              </a>
                            </Button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DocumentPreviewDialog
        open={previewState.open}
        onOpenChange={(open) => setPreviewState((prev) => ({ ...prev, open }))}
        items={previewItems}
        initialIndex={previewState.index}
      />
    </>
  );
}
