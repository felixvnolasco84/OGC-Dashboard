import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useSaleTransactionDocumentosModal } from "@/hooks/sale-transaction-documentos-modal";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Loader2, FileText,
    Download,
    ExternalLink,
    Eye,
} from "lucide-react";
import { Id } from "../../../convex/_generated/dataModel";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { formatFileSize } from "@/lib/attachments";

// Type definitions
type Document = {
    _id: Id<"documentos">;
    transaccion_id?: Id<"transacciones">;
    sales_transaccion_id?: Id<"sales_transacciones">;
    nombre: string;
    descripcion: string;
    image?: string;
    storage_id?: Id<"_storage">;
    mime_type?: string;
    url?: string | null;
    type: string;
    proyecto?: Id<"desarrollos">;
    sales_proyecto?: Id<"sales_projects">;
    size?: number;
    uploaded_at?: number;
};

export default function SaleTransactionDocumentosModal() {
    const { isOpen, onClose, transactionId } = useSaleTransactionDocumentosModal();
    const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
        open: false,
        index: 0,
    });

    const transaction = useQuery(
        api.sales_transacciones.getTransactionById,
        isOpen && transactionId ? { id: transactionId } : "skip"
    );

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

    const getDocumentTypeColor = (type?: string) => {
        switch (type?.toLowerCase()) {
            case "factura":
                return "bg-info-muted text-info border-info-border";
            case "comprobante":
                return "bg-success-muted text-success border-success-border";
            case "cotización":
            case "cotizacion":
                return "bg-muted text-foreground border-border";
            case "contrato":
                return "bg-warning-muted text-warning border-warning-border";
            default:
                return "bg-muted text-foreground border-border";
        }
    };

    return (
        <>
            <Dialog open={isOpen} onOpenChange={onClose}>
                <DialogContent data-square-modal="" className="max-w-4xl max-h-[90vh] overflow-y-auto rounded-none">
                    <DialogHeader>
                        <DialogTitle className="text-2xl font-normal">Documentos de Transacción de Venta</DialogTitle>
                        {transaction?.factura && (
                            <p className="text-sm text-muted-foreground">Factura: {transaction.factura}</p>
                        )}
                    </DialogHeader>

                    {transaction === undefined ? (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
                        </div>
                    ) : transaction === null ? (
                        <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                            No se encontró la transacción o no tienes permiso para verla.
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {/* Summary */}
                            <div className="bg-background rounded-none p-6">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                    <div>
                                        <p className="text-sm text-muted-foreground">Total Documentos</p>
                                        <p className="text-2xl font-semibold text-foreground">
                                            {documents.length}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-sm text-muted-foreground">Fecha de Transacción</p>
                                        <p className="text-sm text-foreground">
                                            {transaction.fecha
                                                ? new Date(transaction.fecha.split("/").reverse().join("-")).toLocaleDateString("es-MX", {
                                                    day: "2-digit",
                                                    month: "short",
                                                    year: "numeric",
                                                })
                                                : "-"}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Documents List */}
                            {documents.length === 0 ? (
                                <div className="text-center py-12">
                                    <FileText className="h-12 w-12 text-subtle-foreground mx-auto mb-4" />
                                    <p className="text-muted-foreground">No hay documentos registrados para esta transacción</p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {documents.map((doc: Document, index) => {
                                        const documentUrl = doc.url || doc.image;
                                        return (
                                            <div
                                                key={doc._id}
                                                className="border border-border rounded-none p-4 hover:bg-background transition-colors"
                                            >
                                                <div className="flex items-start justify-between">
                                                    <div className="flex items-start gap-4 flex-1">
                                                        <div className="p-3 bg-muted rounded-none">
                                                            <FileText className="h-6 w-6 text-muted-foreground" />
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex flex-wrap items-center gap-2 mb-2">
                                                                {documentUrl ? (
                                                                    <button
                                                                        type="button"
                                                                        data-viewer-readonly-allow="true"
                                                                        className="text-sm font-medium text-foreground hover:underline text-left"
                                                                        onClick={() => setPreviewState({ open: true, index })}
                                                                    >
                                                                        {doc.nombre}
                                                                    </button>
                                                                ) : (
                                                                    <h4 className="text-sm font-medium text-foreground">{doc.nombre}</h4>
                                                                )}
                                                                <Badge
                                                                    variant="outline"
                                                                    className={`${getDocumentTypeColor(doc.type)} rounded-none px-2 py-0.5 text-xs`}
                                                                >
                                                                    {doc.type}
                                                                </Badge>
                                                                {doc.size ? (
                                                                    <span className="text-xs text-subtle-foreground">{formatFileSize(doc.size)}</span>
                                                                ) : null}
                                                            </div>
                                                            {doc.descripcion && (
                                                                <p className="text-sm text-muted-foreground mb-3">{doc.descripcion}</p>
                                                            )}
                                                            {documentUrl && (
                                                                <div className="flex flex-wrap items-center gap-2" data-viewer-readonly-allow="true">
                                                                    <Button
                                                                        type="button"
                                                                        variant="outline"
                                                                        size="sm"
                                                                        className="rounded-none"
                                                                        onClick={() => setPreviewState({ open: true, index })}
                                                                    >
                                                                        <Eye className="h-4 w-4 mr-2" />
                                                                        Vista previa
                                                                    </Button>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        className="rounded-none"
                                                                        asChild
                                                                    >
                                                                        <a href={documentUrl} target="_blank" rel="noopener noreferrer">
                                                                            <ExternalLink className="h-4 w-4 mr-2" />
                                                                            Abrir
                                                                        </a>
                                                                    </Button>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        className="rounded-none"
                                                                        asChild
                                                                    >
                                                                        <a
                                                                            href={documentUrl}
                                                                            download={doc.nombre}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                        >
                                                                            <Download className="h-4 w-4 mr-2" />
                                                                            Descargar
                                                                        </a>
                                                                    </Button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Document Types Summary */}
                            {documents.length > 0 && (
                                <div className="border-t pt-4">
                                    <h3 className="text-sm font-medium text-foreground mb-3">Tipos de documentos</h3>
                                    <div className="flex flex-wrap gap-2">
                                        {Array.from(
                                            new Set(documents.map((doc: Document) => doc.type))
                                        ).map((type: string) => {
                                            const count = documents.filter((doc: Document) => doc.type === type).length;
                                            return (
                                                <Badge
                                                    key={type}
                                                    variant="outline"
                                                    className={`${getDocumentTypeColor(type)} rounded-none px-3 py-1`}
                                                >
                                                    {type}: {count}
                                                </Badge>
                                            );
                                        })}
                                    </div>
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
