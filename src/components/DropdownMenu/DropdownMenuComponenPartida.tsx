import { BudgetRecordSource } from "@/components/Presupuesto/BudgetOriginal";

import { useRef, useState } from "react";
import { Link } from "react-router";
import { Doc } from "convex/_generated/dataModel";
import { MoreHorizontal, Pencil, CreditCard, Loader2, Trash2, History } from "lucide-react";
import { EntityChangeHistoryDialog } from "@/components/history/EntityChangeHistoryDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { useSeePaymentDetailsModal } from "@/hooks/see-transactions-details";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import EditPartidaForm from "../Forms/EditPartidaForm";

interface DropdownMenuComponentPartidaProps {
  partida: Doc<"partidas">;
  level: number;
  rowData: {
    displayName: string;
    presupuestoOriginal: number;
    presupuestoAprobado: number;
    pagado: number;
    avance: number;
    hasChildren: boolean;
  };
  currency?: string;
  onRequestDelete: (partida: Doc<"partidas">) => void;
}

export default function DropdownMenuComponentPartida({
  partida,
  level,
  rowData,
  currency,
  onRequestDelete,
}: DropdownMenuComponentPartidaProps) {
  const seePaymentDetailsModal = useSeePaymentDetailsModal();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const closeEditRequest = useRef<(() => void) | null>(null);

  const currentUser = useQuery(api.users.getCurrentUser);
  const isViewer = currentUser?.role === "viewer";
  const canEdit = currentUser !== undefined && currentUser !== null && !isViewer && currentUser.role !== "almacenista";

  // Query payments based on level with proper proyecto filtering
  // Note: level 0 = nivel 1 (partida), level 1 = nivel 2 (familia), level 2 = nivel 3 (sub-partida)
  const isRealPartida = level === 2 && partida._id && !partida._id.toString().startsWith("temp-");
  const shouldPrimePayments = isMenuOpen;
  // Level 2 (nivel 3): Get payments by partida_id (specific sub-partida)
  const level2Payments = useQuery(
    api.pagos.getByPartidaId,
    shouldPrimePayments && isRealPartida ? { partida_id: partida._id } : "skip"
  );

  // Level 0 (nivel 1): Get all payments for this partida name
  // For nivel 1 items, partida.nombre is the partida name
  const level0Payments = useQuery(
    api.pagos.getByPartidaName,
    shouldPrimePayments && level === 0 && partida.nombre
      ? {
        partida_name: partida.nombre,
        proyecto_id: partida.proyecto
      }
      : "skip"
  );

  // Level 1 (nivel 2): Get all payments for this familia within the partida
  // For aggregated rows: partida.nombre is the partida name
  // For actual DB records: use partida_nombre to find the parent partida
  const level1Payments = useQuery(
    api.pagos.getByFamilia,
    shouldPrimePayments && level === 1 && partida.familia && partida.nombre
      ? {
        partida_name: partida.nombre, // For aggregated rows, nombre IS the partida name
        familia_name: partida.familia,
        proyecto_id: partida.proyecto
      }
      : "skip"
  );

  // Select the appropriate payments based on level
  const payments = level === 0 ? level0Payments : level === 1 ? level1Payments : level2Payments;
  const shouldLoadPayments =
    (level === 0 && Boolean(partida.nombre)) ||
    (level === 1 && Boolean(partida.familia && partida.nombre)) ||
    isRealPartida;
  const isLoadingPayments = shouldPrimePayments && shouldLoadPayments && payments === undefined;


  // Get context-aware labels based on level
  const getContextualLabels = () => {
    switch (level) {
      case 0:
        return {
          title: "Partida",
          editTitle: `Editar Partida: ${rowData.displayName}`,
        };
      case 1:
        // If familia has no sub-partidas, treat it like a leaf node (show detailed view)
        return {
          title: "Familia",
          editTitle: `Editar Familia: ${rowData.displayName}`,
        };
      case 2:
        return {
          title: "Sub-partida",
          editTitle: `Editar Sub-partida: ${rowData.displayName}`,
        };
      default:
        return {
          title: "Item",
          editTitle: "Editar",
        };
    }
  };

  const labels = getContextualLabels();

  const handleOpenEdit = () => {
    setIsMenuOpen(false);
    window.setTimeout(() => setIsEditOpen(true), 100);
  };

  const handleOpenDelete = () => {
    setIsMenuOpen(false);
    onRequestDelete(partida);
  };

  const handleViewTransactions = () => {
    if (isLoadingPayments) return;

    // Calculate amounts based on level
    // Use presupuesto_aprobado from the actual partida record for level 2 (nivel 3)
    // For aggregated levels (0 and 1), use the calculated totals from rowData
    const baseAmount = level === 2
      ? Number(partida.presupuesto_aprobado || 0)
      : rowData.presupuestoAprobado;

    // Get the appropriate payments based on level
    // Now all levels have properly filtered payments from their respective queries
    const relevantPayments = payments || [];

    // Create payment context with all related payments
    const paymentContext = {
      payments: relevantPayments,
      relatedPartida: partida,
      totalAmount: baseAmount,
    };

    setIsMenuOpen(false);
    window.setTimeout(() => seePaymentDetailsModal.onOpen(paymentContext), 100);
  };

  return (
    <>
      <Dialog open={sourceOpen} onOpenChange={setSourceOpen}><DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>Excel de origen</DialogTitle><DialogDescription>Archivo usado al crear este concepto presupuestario.</DialogDescription></DialogHeader>{sourceOpen && <BudgetRecordSource partidaId={partida._id} />}</DialogContent></Dialog>
      {isRealPartida && (
        <EntityChangeHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          title={`Historial · ${rowData.displayName}`}
          subtitle="Cambios registrados en esta subpartida."
          entityType="partida"
          entityId={partida._id}
          currency={currency || "MXN"}
        />
      )}
      <Dialog open={isEditOpen} onOpenChange={open => {
        if (open) setIsEditOpen(true);
        else if (closeEditRequest.current) closeEditRequest.current();
        else setIsEditOpen(false);
      }}>
        <DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="quiet"
              size="iconSm"
              data-viewer-readonly-allow="true"
            >
              <span className="sr-only">Acciones de {level === 1 ? "la familia" : level === 2 ? "la subpartida" : "la partida"}: {rowData.displayName}</span>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6}>
            <DropdownMenuGroup>
              <DropdownMenuLabel variant="group">Consultar</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={handleViewTransactions}
                disabled={isLoadingPayments}
                aria-busy={isLoadingPayments}
                data-viewer-readonly-allow="true"
              >
                {isLoadingPayments ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4" />
                )}
                {isLoadingPayments ? "Cargando..." : level === 2 ? "Ver pagos" : "Ver transacciones"}
              </DropdownMenuItem>
              <DropdownMenuItem data-viewer-readonly-allow="true" onSelect={() => { setIsMenuOpen(false); window.setTimeout(() => setSourceOpen(true), 100); }}>Excel de origen</DropdownMenuItem>
              {isRealPartida && (
                <DropdownMenuItem data-viewer-readonly-allow="true" onSelect={() => { setIsMenuOpen(false); window.setTimeout(() => setHistoryOpen(true), 100); }}>
                  <History className="h-4 w-4" />
                  Historial de cambios
                </DropdownMenuItem>
              )}
              {isRealPartida && <DropdownMenuItem asChild data-viewer-readonly-allow="true">
                <Link to={`/proyecto/${partida.proyecto}/partidas/${partida._id}`}>Detalle de partida</Link>
              </DropdownMenuItem>}
            </DropdownMenuGroup>
            {canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel variant="group">Editar</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={handleOpenEdit}>
                    <Pencil className="h-4 w-4" />
                    Editar {labels.title.toLowerCase()}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                {currentUser?.role === "admin" && partida.proyecto && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel variant="group">Acción destructiva</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={handleOpenDelete} variant="destructive">
                        <Trash2 className="h-4 w-4" />
                        Eliminar {level === 0 ? "partida" : level === 1 ? "familia" : "subpartida"}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <DialogContent className="max-w-3xl flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{labels.editTitle}</DialogTitle>
            <DialogDescription>
              Actualiza la información de {level === 0 ? "la partida" : level === 1 ? "la familia" : "la subpartida"}
            </DialogDescription>
          </DialogHeader>
          <EditPartidaForm
            partida={partida}
            level={level}
            closeRequestRef={closeEditRequest}
            onClose={() => setIsEditOpen(false)}
          />
        </DialogContent>
      </Dialog>


    </>
  );
}
