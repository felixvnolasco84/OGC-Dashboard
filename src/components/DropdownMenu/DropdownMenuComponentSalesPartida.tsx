"use client";

import { useState } from "react";
import { Doc } from "convex/_generated/dataModel";
import { MoreHorizontal, Pencil, CreditCard, MoreHorizontalIcon, FileText, History } from "lucide-react";
import { EntityChangeHistoryDialog } from "@/components/history/EntityChangeHistoryDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "../ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { useSeeSalesPaymentDetailsModal } from "@/hooks/see-sales-transactions-details";
import { useAggregatedDetailsModal } from "@/hooks/aggregated-details-modal";
import { useNavigate } from "react-router";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import EditSalesPartidaForm from "../Forms/EditSalesPartidaForm";

interface DropdownMenuComponentSalesPartidaProps {
  partida: Doc<"sales_partidas">;
  level: number;
  rowData: {
    displayName: string;
    presupuestoOriginal: number;
    presupuestoAprobado: number;
    pagado: number;
    avance: number;
  };
}

export default function DropdownMenuComponentSalesPartida({
  partida,
  level,
  rowData,
}: DropdownMenuComponentSalesPartidaProps) {
  const seeSalesPaymentDetailsModal = useSeeSalesPaymentDetailsModal();
  const aggregatedDetailsModal = useAggregatedDetailsModal();
  const navigate = useNavigate();
  const [historyOpen, setHistoryOpen] = useState(false);

  // Query payments based on level with proper sales project filtering
  // Note: level 0 = nivel 1 (partida), level 1 = nivel 2 (familia), level 2 = nivel 3 (sub-partida)
  const isRealPartida = level === 2 && partida._id && !partida._id.toString().startsWith("temp-");

  // Level 2 (nivel 3): Get payments by sales_partida_id (specific sub-partida)
  const level2Payments = useQuery(
    api.sales_pagos.getBySalesPartidaId,
    isRealPartida ? { sales_partida_id: partida._id } : "skip"
  );

  // Level 0 (nivel 1): Get all payments for this partida name in sales project
  const level0Payments = useQuery(
    api.sales_pagos.getByPartidaName,
    level === 0 && partida.nombre && partida.sales_proyecto
      ? {
        partida_name: partida.nombre,
        sales_proyecto_id: partida.sales_proyecto
      }
      : "skip"
  );

  // Level 1 (nivel 2): Get all payments for this familia within the partida in sales project
  const level1Payments = useQuery(
    api.sales_pagos.getByFamilia,
    level === 1 && partida.familia && partida.nombre && partida.sales_proyecto
      ? {
        partida_name: partida.nombre,
        familia_name: partida.familia,
        sales_proyecto_id: partida.sales_proyecto
      }
      : "skip"
  );

  // Select the appropriate payments based on level
  const payments = level === 0 ? level0Payments : level === 1 ? level1Payments : level2Payments;

  // For level 1 (familia), check if it has any sub-partidas (nivel 3 items)
  // Query all sales partidas in this project with the same partida name and familia
  const allPartidas = useQuery(
    api.sales_partidas.getBySalesProject,
    level === 1 && partida.sales_proyecto ? { salesProjectId: partida.sales_proyecto } : "skip"
  );

  // Check if this familia has any sub-partidas
  const hasSubPartidas = level === 1 && allPartidas
    ? allPartidas.some(
        (p: Doc<"sales_partidas">) =>
          p.nivel === 3 && // nivel 3 = sub-partida
          p.nombre === partida.nombre && // same partida
          p.familia === partida.familia // same familia
      )
    : false;

  // Get context-aware labels based on level
  const getContextualLabels = () => {
    switch (level) {
      case 0:
        return {
          title: "Unidad",
          editTitle: `Editar Unidad: ${rowData.displayName}`,
          viewDetailsText: "Ver resumen de unidad",
        };
      case 1:
        // If familia has no sub-partidas, treat it like a leaf node (show detailed view)
        return {
          title: "Familia",
          editTitle: `Editar Familia: ${rowData.displayName}`,
          viewDetailsText: hasSubPartidas ? "Ver resumen de familia" : "Ver detalles completos",
        };
      case 2:
        return {
          title: "Sub-partida",
          editTitle: `Editar Sub-partida: ${rowData.displayName}`,
          viewDetailsText: "Ver detalles completos",
        };
      default:
        return {
          title: "Item",
          editTitle: "Editar",
          viewDetailsText: "Ver detalles",
        };
    }
  };

  const labels = getContextualLabels();

  //Navigate to detail page with react router
  const handleViewDetails = () => {
    // Navigate to detail page for:
    // 1. Level 2 (sub-partidas) with real IDs
    // 2. Level 1 (familias) with no sub-partidas and real IDs
    const shouldNavigateToDetails = 
      (level === 2 && partida._id) || 
      (level === 1 && !hasSubPartidas && partida._id);

    if (shouldNavigateToDetails) {
      navigate(`/dashboard/sales-partidas/${partida._id}`);
    } else {
      // For aggregated rows or familias with sub-partidas, show summary modal
      aggregatedDetailsModal.onOpen({
        name: rowData.displayName,
        level: level,
        levelLabel: labels.title,
        presupuestoOriginal: rowData.presupuestoOriginal,
        presupuestoAprobado: rowData.presupuestoAprobado,
        pagado: rowData.pagado,
        avance: rowData.avance,
      });
    }
  };

  const handleViewTransactions = () => {
    // Calculate amounts based on level
    // Use presupuesto_aprobado from the actual partida record for level 2 (nivel 3)
    // For aggregated levels (0 and 1), use the calculated totals from rowData
    const baseAmount = level === 2
      ? Number(partida.presupuesto_aprobado || 0)
      : rowData.presupuestoAprobado;

    // Get the appropriate payments based on level
    const relevantPayments = payments || [];

    // Create payment context with all related payments
    const paymentContext = {
      payments: relevantPayments,
      relatedPartida: partida,
      totalAmount: baseAmount,
    };

    seeSalesPaymentDetailsModal.onOpen(paymentContext);
  };

  const isRealSalesPartida = Boolean(partida?._id && !partida._id.toString().startsWith("temp-"));

  return (
    <>
    {isRealSalesPartida && (
      <EntityChangeHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        title={`Historial · ${rowData.displayName}`}
        subtitle="Cambios registrados en esta partida de ventas."
        entityType="sales_partida"
        entityId={partida._id}
      />
    )}
    <Dialog>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button data-viewer-readonly-allow="true" className="border-none border-transparent" variant="ghost" size={"icon"}>
            <span className="sr-only">Open menu</span>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56 p-1 text-wrap">
            {/* Edit option for all levels */}
            <DialogTrigger asChild>
              <DropdownMenuItem
                className="w-full justify-start flex items-center gap-2 text-wrap"
              >
                <Pencil className="h-4 w-4" />
                Editar {labels.title.toLowerCase()}
              </DropdownMenuItem>
            </DialogTrigger>

            {/* View payments option */}
            <DropdownMenuItem
              data-viewer-readonly-allow="true"
              className="w-full justify-start flex items-center gap-2 text-wrap "
              onSelect={handleViewTransactions}
            >
              <CreditCard className="h-4 w-4" />
              {level === 2 ? 'Ver pagos' : `Ver transacciones`}
            </DropdownMenuItem>

            {/* View details option */}
            <DropdownMenuItem
              data-viewer-readonly-allow="true"
              className="w-full justify-start flex items-center gap-2 text-wrap"
              onSelect={handleViewDetails}
            >
              {/* Show FileText icon for leaf nodes (level 2 or level 1 without sub-partidas) */}
              {(level === 2 || (level === 1 && !hasSubPartidas)) ? <FileText className="h-4 w-4" /> : <MoreHorizontalIcon className="h-4 w-4" />}
              {labels.viewDetailsText}
            </DropdownMenuItem>

            {isRealSalesPartida && (
              <DropdownMenuItem
                data-viewer-readonly-allow="true"
                className="w-full justify-start flex items-center gap-2 text-wrap"
                onSelect={() => setHistoryOpen(true)}
              >
                <History className="h-4 w-4" />
                Historial de cambios
              </DropdownMenuItem>
            )}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Edit dialog for all levels */}
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{labels.editTitle}</DialogTitle>
          <DialogDescription>
            Actualiza la información de {level === 0 ? 'la unidad' : level === 1 ? 'la familia' : 'la sub-partida'}
          </DialogDescription>
        </DialogHeader>
        {partida &&
          <EditSalesPartidaForm partida={partida} level={level} onClose={() => { }} />}
      </DialogContent>
    </Dialog>
    </>
  );
}
