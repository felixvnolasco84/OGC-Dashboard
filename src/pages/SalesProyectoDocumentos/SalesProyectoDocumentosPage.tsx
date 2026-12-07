import { Table } from "@/components/ui/table";
import { useState } from "react";
import { useParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  FileText, Search, Upload, Download, ExternalLink, Trash2
} from "lucide-react";
import { toast } from "sonner";
import { Id } from "../../../convex/_generated/dataModel";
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
import { useUploadSalesProyectoDocumentsModal } from "@/hooks/upload-sales-proyecto-documents-modal";
import { formatDate } from "@/lib/format";
import { getDocumentTypeBadgeClass } from "@/lib/document-badges";

export default function SalesProyectoDocumentosPage() {
  const { salesProyectoId } = useParams<{ salesProyectoId: string }>();
  const [searchTerm, setSearchTerm] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [documentToDelete, setDocumentToDelete] = useState<Id<"documentos"> | null>(null);

  // Fetch sales project
  const salesProyecto = useQuery(api.sales_projects.getById, salesProyectoId ? { id: salesProyectoId as Id<"sales_projects"> } : "skip");
  
  // Fetch documents for this sales project
  const documentos = useQuery(api.sales_documentos.getBySalesProyecto, salesProyectoId ? { sales_proyecto_id: salesProyectoId as Id<"sales_projects"> } : "skip");
  
  // Fetch sales transactions for this project (to get transaction details)
  const transacciones = useQuery(api.sales_transacciones_queries.getBySalesProyecto, salesProyectoId ? { sales_proyecto_id: salesProyectoId as Id<"sales_projects"> } : "skip");

  // Mutations
  const deleteDocumentMutation = useMutation(api.sales_documentos.deleteDocument);

  // Filter documents
  const filteredDocumentos = documentos?.filter(doc => {
    const matchesSearch = doc.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      doc.type.toLowerCase().includes(searchTerm.toLowerCase());

    return matchesSearch;
  });

  // Get transaction details for a document
  const getTransactionForDoc = (transaccionId: Id<"sales_transacciones">) => {
    return transacciones?.find((tx) => tx._id === transaccionId);
  };

  const handleDelete = async () => {
    if (!documentToDelete) return;

    try {
      const doc = documentos?.find(d => d._id === documentToDelete);
      if (!doc) return;

      // Delete from Convex database
      await deleteDocumentMutation({ id: documentToDelete });

      toast.success("Documento eliminado", {
        description: "El documento se eliminó correctamente.",
      });

      setDeleteDialogOpen(false);
      setDocumentToDelete(null);
    } catch (error) {
      console.error("Error deleting document:", error);
      toast.error("Error al eliminar", {
        description: "No se pudo eliminar el documento.",
      });
    }
  };

  const uploadModal = useUploadSalesProyectoDocumentsModal();

  const handleUploadClick = () => {
    // Open modal with salesProyectoId from URL
    if (salesProyectoId) {
      uploadModal.onOpen(salesProyectoId as Id<"sales_projects">);
    }
  };

  const handleView = (fileUrl: string) => {
    window.open(fileUrl, '_blank');
  };

  const handleDownload = (fileUrl: string) => {
    window.open(fileUrl, '_blank');
  };

  const openDeleteDialog = (documentId: Id<"documentos">) => {
    setDocumentToDelete(documentId);
    setDeleteDialogOpen(true);
  };

  if (!salesProyecto) {
    return (
      <div className="bg-card min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Cargando...</p>
      </div>
    );
  }

  return (
    <div className="bg-card min-h-screen">
      <div className="max-w-full mx-auto py-8 text-left">
        <div className="flex flex-col gap-4 px-4 sm:px-6 xl:px-12">
          <div className="mb-8 responsive-header">
            <div>
              <p className="text-sm text-muted-foreground mb-1">Documentos</p>
              <h1 className="text-2xl text-foreground">{salesProyecto.nombre}</h1>
            </div>
            <div className="flex gap-2">
              <Button size="action" onClick={handleUploadClick}>
                <Upload className="h-4 w-4" />
                Subir Documentos
              </Button>
              <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                <span className="text-sm font-normal">
                  Total: {documentos?.length || 0}
                </span>
              </Badge>
            </div>
          </div>

          {/* Search Bar */}
          <div className="mb-8 relative">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-subtle-foreground h-5 w-5" aria-hidden="true" />
            <Input
              type="text"
              placeholder="Buscar por nombre o tipo de documento..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-12 rounded-none border-border-strong h-12"
            />
          </div>
        </div>

        {/* Table */}
        <div className="border border-border rounded-none">
          <Table mobileSummary={[0, 1, 2]} className="w-full">
            <thead className="border-b border-border">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  Documento
                </th>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  Cliente
                </th>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  Tipo
                </th>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  Transacción
                </th>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!documentos ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                    Cargando documentos...
                  </td>
                </tr>
              ) : filteredDocumentos && filteredDocumentos.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                    No se encontraron documentos en este proyecto
                  </td>
                </tr>
              ) : (
                filteredDocumentos?.map((doc) => {
                  const transaction = doc.sales_transaccion_id ? getTransactionForDoc(doc.sales_transaccion_id) : null;
                  return (
                    <tr
                      key={doc._id}
                      className="hover:bg-background transition-colors"
                    >
                      <td className="px-6 py-4 border-r border-border">
                        <div className="flex items-center gap-3">
                          <FileText className="h-5 w-5 text-subtle-foreground" aria-hidden="true" />
                          <div>
                            <div className="text-sm font-medium text-foreground">
                              {doc.nombre}
                            </div>
                            <div className="text-xs text-subtle-foreground">
                              Subido el {formatDate(doc._creationTime, { day: "numeric", month: "long", fallback: "--" })}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {transaction?.nombre_cliente || "-"}
                      </td>
                      <td className="px-6 py-4 border-r border-border">
                        <Badge
                          variant="outline"
                          className={`${getDocumentTypeBadgeClass(
                            doc.type
                          )} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                        >
                          {doc.type}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {transaction?.factura || transaction?.codigo_referencia || "-"}
                      </td>
                      <td className="px-6 py-4 border-r border-border">
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Ver ${doc.nombre}`}
                            onClick={() => handleView(doc.image!)}
                            className="h-8 px-2 text-muted-foreground hover:text-foreground"
                            disabled={!doc.image}
                            title="Ver documento"
                          >
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Descargar ${doc.nombre}`}
                            onClick={() => handleDownload(doc.image!)}
                            className="h-8 px-2 text-muted-foreground hover:text-foreground"
                            disabled={!doc.image}
                            title="Descargar documento"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Eliminar ${doc.nombre}`}
                            onClick={() => openDeleteDialog(doc._id)}
                            className="h-8 px-2 text-destructive hover:text-destructive hover:bg-danger-muted"
                            title="Eliminar documento"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar documento?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. El documento se eliminará permanentemente
              del sistema y del almacenamiento.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDocumentToDelete(null)}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
