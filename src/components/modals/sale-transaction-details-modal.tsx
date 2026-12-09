import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useSaleTransactionDetailsModal } from "@/hooks/sale-transaction-details-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { getTransactionStatusBadgeClass, getTransactionTypeBadgeClass } from "@/lib/transaction-badges";
import { Loader2, Calendar, DollarSign, CreditCard, FileText, Building2, Hash } from "lucide-react";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { EntityChangeHistoryPanel } from "@/components/history/EntityChangeHistoryPanel";
import { buildUrlWithParams } from "@/lib/deepLinks";

export default function SaleTransactionDetailsModal() {
  const { isOpen, onClose, transactionId } = useSaleTransactionDetailsModal();

  const transaction = useQuery(
    api.sales_transacciones.getTransactionById,
    transactionId ? { id: transactionId } : "skip"
  );

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent data-square-modal="" className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pr-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DialogTitle className="text-2xl font-normal">Detalles de Transacción</DialogTitle>
            {transaction && transactionId && (
              <CopyLinkButton
                path={
                  typeof window !== "undefined"
                    ? buildUrlWithParams(window.location.pathname, {
                        transaccion: transactionId,
                      })
                    : undefined
                }
                size="sm"
                variant="outline"
              />
            )}
          </div>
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
            {/* Transaction Summary */}
            <div className="bg-background rounded-none p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Monto Total</p>
                  <p className="text-3xl font-semibold text-foreground">
                    {formatCurrency(transaction.monto_total, transaction.moneda)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Badge
                    variant="outline"
                    className={`${getTransactionStatusBadgeClass(transaction.status)} rounded-none px-3 py-1 text-xs font-normal`}
                  >
                    {transaction.status}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={`${getTransactionTypeBadgeClass(transaction.tipo_pago)} rounded-none px-3 py-1 text-xs font-normal capitalize`}
                  >
                    {transaction.tipo_pago}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {formatDate(transaction.fecha, { month: "long", fallback: "-" })}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <DollarSign className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {transaction.moneda} {transaction.tipo_cambio && `(TC: ${transaction.tipo_cambio})`}
                  </span>
                </div>
              </div>
            </div>

            {/* Transaction Information */}
            <div className="space-y-4">
              <h3 className="text-lg font-medium text-foreground">Información de Pago</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Factura */}
                {transaction.factura && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                      <p className="text-sm font-medium text-muted-foreground">Factura</p>
                    </div>
                    <p className="text-sm text-foreground font-medium">{transaction.factura}</p>
                  </div>
                )}

                {/* Categoría */}
                {transaction.categoria && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-muted-foreground">Categoría</p>
                    <p className="text-sm text-foreground capitalize">{transaction.categoria}</p>
                  </div>
                )}

                {/* Código de Referencia */}
                {transaction.codigo_referencia && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Hash className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                      <p className="text-sm font-medium text-muted-foreground">Código de Referencia</p>
                    </div>
                    <p className="text-sm text-foreground">{transaction.codigo_referencia}</p>
                  </div>
                )}

                {/* Banco */}
                {transaction.banco && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                      <p className="text-sm font-medium text-muted-foreground">Banco</p>
                    </div>
                    <p className="text-sm text-foreground">{transaction.banco}</p>
                  </div>
                )}

                {/* Tarjeta */}
                {transaction.tarjeta && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                      <p className="text-sm font-medium text-muted-foreground">Tarjeta</p>
                    </div>
                    <p className="text-sm text-foreground">{transaction.tarjeta}</p>
                  </div>
                )}

                {/* Número de Cuenta */}
                {transaction.numero_cuenta && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-muted-foreground">Número de Cuenta</p>
                    <p className="text-sm text-foreground font-mono">{transaction.numero_cuenta}</p>
                  </div>
                )}

                {/* Número de Transferencia */}
                {transaction.numero_transferencia && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-muted-foreground">Número de Transferencia</p>
                    <p className="text-sm text-foreground font-mono">{transaction.numero_transferencia}</p>
                  </div>
                )}

                {/* Comprobante */}
                {transaction.comprobante && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-muted-foreground">Comprobante</p>
                    <p className="text-sm text-foreground">{transaction.comprobante}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Line Items & Documents Summary */}
            <div className="border-t pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">Conceptos (Line Items)</p>
                <p className="text-2xl font-semibold text-foreground">
                  {transaction.lineItems?.length || 0}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">Documentos</p>
                <p className="text-2xl font-semibold text-foreground">
                  {transaction.documents?.length || 0}
                </p>
              </div>
            </div>

            <div className="border-t border-border pt-4 space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Historial de cambios</p>
                <p className="text-xs text-muted-foreground">
                  Registro de creación y cambios de esta transacción de venta.
                </p>
              </div>
              <EntityChangeHistoryPanel
                entityType="sales_transaccion"
                entityId={transaction._id}
                currency={transaction.moneda || "MXN"}
                compact
                squareModal
              />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
