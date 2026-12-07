import { Table } from "@/components/ui/table";
import { useState } from "react";
import { useParams } from "react-router";
import { useQuery, useAction } from "convex/react";
import { syncTransactionDocuments } from "@/lib/transaction-document-sync";
import { api } from "../../../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, MoreHorizontal, MoreVertical, FileText, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/money";
import { formatDate } from "@/lib/format";
import {
    getTransactionCategoryBadgeClass,
    getTransactionCurrencyBadgeClass,
    getTransactionStatusBadgeClass,
    getTransactionTypeBadgeClass,
} from "@/lib/transaction-badges";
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
import { Id } from "../../../convex/_generated/dataModel";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useUploadSalesProjectTransactionsModal } from "@/hooks/upload-sales-project-transactions-modal";
import { useSaleTransactionDetailsModal } from "@/hooks/sale-transaction-details-modal";
import { useSaleTransactionConceptosModal } from "@/hooks/sale-transaction-conceptos-modal";
import { useSaleTransactionDocumentosModal } from "@/hooks/sale-transaction-documentos-modal";

export default function SalesProyectoTransaccionesPage() {
    const uploadSalesProjectTransactionsModal = useUploadSalesProjectTransactionsModal();
    const detailsModal = useSaleTransactionDetailsModal();
    const conceptosModal = useSaleTransactionConceptosModal();
    const documentosModal = useSaleTransactionDocumentosModal();
    
    const { salesProyectoId } = useParams<{ salesProyectoId: string }>();
    const [searchTerm, setSearchTerm] = useState("");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [transactionToDelete, setTransactionToDelete] = useState<Id<"sales_transacciones"> | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);

    // Fetch sales project
    const salesProyecto = useQuery(api.sales_projects.getById, salesProyectoId ? { id: salesProyectoId as Id<"sales_projects"> } : "skip");

    // Fetch transactions for this sales project
    const transacciones = useQuery(api.sales_transacciones_queries.getBySalesProyectoWithDetails, salesProyectoId ? { sales_proyecto_id: salesProyectoId as Id<"sales_projects"> } : "skip");

    // const deleteTransaction = useMutation(api.sales_transacciones.deleteTransaction);
    const syncSalesTransactionsWithDocuments = useAction(api.sync.verifySalesTransactionDocuments);

    const filteredTransacciones = transacciones?.filter((transaccion) =>
        transaccion.factura?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        transaccion.codigo_referencia?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        transaccion.tipo_pago?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleDelete = async () => {
        if (!transactionToDelete) return;

        // TODO: Implement delete mutation for sales_transacciones
        toast.info("Próximamente", {
            description: "La funcionalidad de eliminar transacciones de ventas estará disponible pronto.",
        });
        setDeleteDialogOpen(false);
        setTransactionToDelete(null);
        
        // try {
        //     await deleteTransaction({ id: transactionToDelete });
        //     toast.success("Transacción eliminada", {
        //         description: "La transacción y sus conceptos han sido eliminados exitosamente.",
        //     });
        //     setDeleteDialogOpen(false);
        //     setTransactionToDelete(null);
        // } catch (error) {
        //     console.error("Error deleting transaction:", error);
        //     toast.error("Error al eliminar", {
        //         description: error instanceof Error ? error.message : "No se pudo eliminar la transacción.",
        //     });
        // }
    };

    const openDeleteDialog = (transactionId: Id<"sales_transacciones">) => {
        setTransactionToDelete(transactionId);
        setDeleteDialogOpen(true);
    };

    const handleSync = async () => {
        if (!salesProyectoId || !salesProyecto || isSyncing) return;

        setIsSyncing(true);
        try {
            await syncTransactionDocuments(cursor => syncSalesTransactionsWithDocuments({
                sales_proyecto_id: salesProyectoId as Id<"sales_projects">,
                cursor,
            }));
        } catch (error) {
            console.error("Error syncing:", error);
            toast.error("Error al sincronizar", {
                description: error instanceof Error ? error.message : "Ocurrió un error inesperado.",
            });
        } finally {
            setIsSyncing(false);
        }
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
                    <div className="mb-8 space-y-4">
                        <div className="responsive-header">
                            <div>
                            <p className="text-sm text-muted-foreground mb-1">Transacciones</p>
                            <h1 className="text-2xl text-foreground">{salesProyecto.nombre}</h1>
                            </div>
                            <div className="flex items-center gap-2">
                            <Button
                                onClick={() => {
                                    if (!salesProyectoId) return;
                                    uploadSalesProjectTransactionsModal.onOpen(salesProyectoId as Id<"sales_projects">, salesProyecto.nombre);
                                }}
                                disabled={!salesProyectoId}
                                size="action"
                                className="flex-1 sm:flex-none"
                            >
                                <Upload aria-hidden="true" />
                                Subir transacciones
                            </Button>
                            <DropdownMenu key={salesProyectoId}>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="outline"
                                        size="actionIcon"
                                        disabled={!salesProyectoId}
                                        aria-label={isSyncing ? "Más acciones de transacciones: sincronizando documentos" : "Más acciones de transacciones"}
                                    >
                                        {isSyncing ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <MoreHorizontal aria-hidden="true" />}
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-2rem)] rounded-none">
                                    <DropdownMenuLabel>Mantenimiento</DropdownMenuLabel>
                                    <DropdownMenuGroup>
                                        <DropdownMenuItem onSelect={handleSync} disabled={isSyncing || !salesProyectoId}>
                                            <RefreshCw className={isSyncing ? "animate-spin" : undefined} aria-hidden="true" />
                                            {isSyncing ? "Sincronizando..." : "Sincronizar documentos"}
                                        </DropdownMenuItem>
                                    </DropdownMenuGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                                <span className="text-sm font-normal">
                                    Total: {transacciones?.length || 0}
                                </span>
                            </Badge>
                            <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                                <span className="text-sm font-normal">
                                    Monto total: {formatCurrency(
                                        transacciones?.reduce((sum, t) => sum + t.monto_total, 0) || 0
                                    )}
                                </span>
                            </Badge>
                        </div>
                    </div>

                    {/* Search Bar */}
                    <div className="mb-8 relative">
                        <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-subtle-foreground h-5 w-5" aria-hidden="true" />
                        <Input
                            type="text"
                            placeholder="Buscar por factura, código de referencia o tipo de pago..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-12 rounded-none border-border-strong h-12"
                        />
                    </div>
                </div>

                {/* Table */}
                <div className="border border-border rounded-none">
                    <Table mobileSummary={[]} className="w-full">
                        <thead className="border-b border-border">
                            <tr>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Factura
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Monto Total
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Fecha
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Tipo de pago
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Categoria
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Cliente
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Status
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Moneda
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Conceptos
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Docs
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {!transacciones ? (
                                <tr>
                                    <td colSpan={10} className="px-6 py-12 text-center text-muted-foreground">
                                        Cargando transacciones...
                                    </td>
                                </tr>
                            ) : filteredTransacciones && filteredTransacciones.length === 0 ? (
                                <tr>
                                    <td colSpan={10} className="px-6 py-12 text-center text-muted-foreground">
                                        No se encontraron transacciones
                                    </td>
                                </tr>
                            ) : (
                                filteredTransacciones?.map((transaccion) => (
                                    <tr
                                        key={transaccion._id}
                                        className="hover:bg-background transition-colors"
                                    >
                                        <td className="px-6 py-4 border-r border-border">
                                            <div className="flex items-center gap-2">
                                                {transaccion.factura && (
                                                    <FileText className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                                                )}
                                                <span className="text-sm text-foreground font-medium">
                                                    {transaccion.factura || "-"}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-sm font-semibold text-foreground border-r border-border">
                                            {formatCurrency(transaccion.monto_total)}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-muted-foreground border-r border-border">
                                            {formatDate(transaccion.fecha, { fallback: "-" })}
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            <Badge
                                                variant="outline"
                                                className={`${getTransactionTypeBadgeClass(
                                                    transaccion.tipo_pago
                                                )} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                            >
                                                {transaccion.tipo_pago || "-"}
                                            </Badge>
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            {transaccion.categoria ? (
                                                <Badge
                                                    variant="outline"
                                                    className={`${getTransactionCategoryBadgeClass(
                                                        transaccion.categoria
                                                    )} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                                >
                                                    {transaccion.categoria}
                                                </Badge>
                                            ) : (
                                                <span className="text-sm text-subtle-foreground">-</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 border-r border-border text-xs">
                                            {
                                                transaccion.nombre_cliente || "-"
                                            }
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            <Badge
                                                variant="outline"
                                                className={`${getTransactionStatusBadgeClass(
                                                    transaccion.status
                                                )} px-3 py-1 text-xs font-normal rounded-none`}
                                            >
                                                {transaccion.status || "-"}
                                            </Badge>
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            <Badge
                                                variant="outline"
                                                className={`${getTransactionCurrencyBadgeClass(
                                                    transaccion.moneda
                                                )} px-2 py-1 text-xs font-medium rounded-none`}
                                            >
                                                {transaccion.moneda || "MXN"}
                                            </Badge>
                                        </td>
                                        <td className="px-6 py-4 text-sm text-center text-foreground border-r border-border">
                                            <Badge variant="outline" className="px-2 py-1 text-xs">
                                                {transaccion.conceptosCount || 0}
                                            </Badge>
                                        </td>
                                        <td className="px-6 py-4 text-sm text-center text-foreground border-r border-border">
                                            <Badge variant="outline" className="px-2 py-1 text-xs">
                                                {transaccion.documentosCount || 0}
                                            </Badge>
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            <DropdownMenu modal={false}>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        aria-label={`Acciones para ${transaccion.factura || "la transacción"}`}
                                                        className="h-8 w-8 p-0"
                                                    >
                                                        <MoreVertical className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                {/* button actions */}
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem onSelect={() => detailsModal.onOpen(transaccion._id)}>
                                                        Ver detalles
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onSelect={() => conceptosModal.onOpen(transaccion._id)}>
                                                        Ver conceptos
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onSelect={() => documentosModal.onOpen(transaccion._id)}>
                                                        Ver documentos
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem variant="destructive" onSelect={() => openDeleteDialog(transaccion._id)}>
                                                        Eliminar
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </Table>
                </div>
            </div>

            {/* Delete Confirmation Dialog */}
            <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar transacción?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción no se puede deshacer. Se eliminará la transacción, todos sus conceptos (line items)
                            y documentos asociados de forma permanente.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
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
