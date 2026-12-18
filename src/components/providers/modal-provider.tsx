"use client";

import { memo, Suspense, useEffect, useState, type ComponentType } from "react";
import { lazyWithPreload } from "@/lib/background-preload";
import { useSeePaymentDetailsModal as useSeeTransactionsDetailsModalOpen } from "@/hooks/see-transactions-details";
import { useAddPaymentModal as useAddPaymentModalOpen } from "@/hooks/add-payment-modal";
import { useEditPaymentModal as useEditPaymentModalOpen } from "@/hooks/edit-payment-modal";
import { useAggregatedDetailsModal as useAggregatedDetailsModalOpen } from "@/hooks/aggregated-details-modal";
import { useAddPartidaModal as useAddPartidaModalOpen } from "@/hooks/add-partida-modal";
import { useUploadTransactionsModal as useUploadTransactionsModalOpen } from "@/hooks/upload-transactions-modal";
import { useTransactionDetailsModal as useTransactionDetailsModalOpen } from "@/hooks/transaction-details-modal";
import { useTransactionConceptosModal as useTransactionConceptosModalOpen } from "@/hooks/transaction-conceptos-modal";
import { useTransactionDocumentosModal as useTransactionDocumentosModalOpen } from "@/hooks/transaction-documentos-modal";
import { useUploadDocumentsModal as useUploadDocumentsModalOpen } from "@/hooks/upload-documents-modal";
import { useUploadProyectoDocumentsModal as useUploadProyectoDocumentsModalOpen } from "@/hooks/upload-proyecto-documents-modal";
import { useUploadProjectTransactionsModal as useUploadProjectTransactionsModalOpen } from "@/hooks/upload-project-transactions-modal";
import { useAddProyectoModal as useAddProyectoModalOpen } from "@/hooks/add-proyecto-modal";
import { useEditProyectoModal as useEditProyectoModalOpen } from "@/hooks/edit-proyecto-modal";
import { useUploadProjectionsModal as useUploadProjectionsModalOpen } from "@/hooks/upload-projections-modal";
import { useEditTransactionModal as useEditTransactionModalOpen } from "@/hooks/edit-transaction-modal";
import { useAddSalesProjectModal as useAddSalesProjectModalOpen } from "@/hooks/add-sales-project-modal";
import { useEditSalesProjectModal as useEditSalesProjectModalOpen } from "@/hooks/edit-sales-project-modal";
import { useUploadSalesProjectTransactionsModal as useUploadSalesProjectTransactionsModalOpen } from "@/hooks/upload-sales-project-transactions-modal";
import { useUploadSalesProyectoDocumentsModal as useUploadSalesProyectoDocumentsModalOpen } from "@/hooks/upload-sales-proyecto-documents-modal";
import { useSaleTransactionDetailsModal as useSaleTransactionDetailsModalOpen } from "@/hooks/sale-transaction-details-modal";
import { useSaleTransactionConceptosModal as useSaleTransactionConceptosModalOpen } from "@/hooks/sale-transaction-conceptos-modal";
import { useSaleTransactionDocumentosModal as useSaleTransactionDocumentosModalOpen } from "@/hooks/sale-transaction-documentos-modal";
import { useSeeSalesPaymentDetailsModal as useSeeSalesTransactionsDetailsModalOpen } from "@/hooks/see-sales-transactions-details";
import { useAddPaymentModal as useAddSalePaymentModalOpen } from "@/hooks/add-sale-payment-modal";
import { useBitacoraModal } from "@/hooks/use-bitacora-modal";
import ModalErrorBoundary from "../ui/ModalErrorBoundary";

const SeeTransactionsDetailsModal = lazyWithPreload(() => import("../modals/see-transactions-details-modal"));
const AddPaymentModal = lazyWithPreload(() => import("../modals/add-payment-modal"));
const EditPaymentModal = lazyWithPreload(() => import("../modals/edit-payment-modal"));
const AggregatedDetailsModal = lazyWithPreload(() => import("../modals/aggregated-details-modal"));
const AddPartidaModal = lazyWithPreload(() => import("../modals/add-partida-modal"));
const UploadTransactionsModal = lazyWithPreload(() => import("../modals/upload-transactions-modal"));
const TransactionDetailsModal = lazyWithPreload(() => import("../modals/transaction-details-modal"));
const TransactionConceptosModal = lazyWithPreload(() => import("../modals/transaction-conceptos-modal"));
const TransactionDocumentosModal = lazyWithPreload(() => import("../modals/transaction-documentos-modal"));
const UploadDocumentsModal = lazyWithPreload(() => import("../modals/upload-documents-modal"));
const UploadProyectoDocumentsModal = lazyWithPreload(() => import("../modals/upload-proyecto-documents-modal"));
const UploadProjectTransactionsModal = lazyWithPreload(() => import("../modals/upload-project-transactions-modal"));
const AddProyectoModal = lazyWithPreload(() => import("../modals/add-proyecto-modal"));
const EditProyectoModal = lazyWithPreload(() => import("../modals/edit-proyecto-modal"));
const UploadProjectionsModal = lazyWithPreload(() => import("../modals/upload-projections-modal"));
const EditTransactionModal = lazyWithPreload(() => import("../modals/edit-transaction-modal"));
const AddSalesProjectModal = lazyWithPreload(() => import("../modals/add-sales-project-modal"));
const EditSalesProjectModal = lazyWithPreload(() => import("../modals/edit-sales-project-modal"));
const UploadSalesProjectTransactionsModal = lazyWithPreload(() => import("../modals/upload-sales-project-transactions-modal"));
const UploadSalesProyectoDocumentsModal = lazyWithPreload(() => import("../modals/upload-sales-proyecto-documents-modal"));
const SaleTransactionDetailsModal = lazyWithPreload(() => import("../modals/sale-transaction-details-modal"));
const SaleTransactionConceptosModal = lazyWithPreload(() => import("../modals/sale-transaction-conceptos-modal"));
const SaleTransactionDocumentosModal = lazyWithPreload(() => import("../modals/sale-transaction-documentos-modal"));
const SeeSalesTransactionsDetailsModal = lazyWithPreload(() => import("../modals/see-sales-transactions-details-modal"));
const AddSalePaymentModal = lazyWithPreload(() => import("../modals/add-sale-payment-modal"));
const BitacoraModal = lazyWithPreload(() => import("../Bitacora/BitacoraModal"));

type ModalOpenStore = <T>(selector: (state: { isOpen: boolean; onClose: () => void }) => T) => T;

const StoreDeferredModal = memo(function StoreDeferredModal({
  useStore,
  Component,
}: {
  useStore: ModalOpenStore;
  Component: ComponentType;
}) {
  const open = useStore((state) => state.isOpen);
  const close = useStore((state) => state.onClose);
  const [visited, setVisited] = useState(false);

  useEffect(() => {
    if (open) setVisited(true);
  }, [open]);

  // Once opened, retain local form state and the original close/reset effects.
  return open || visited ? (
    <ModalErrorBoundary active={open} onClose={() => { close(); setVisited(false); }}>
      <Suspense fallback={null}>
        <Component />
      </Suspense>
    </ModalErrorBoundary>
  ) : null;
});

const BitacoraDeferredModal = memo(function BitacoraDeferredModal() {
  const open = useBitacoraModal((state) => state.isOpen);
  const closeBitacoraModal = useBitacoraModal((state) => state.onClose);
  const [visited, setVisited] = useState(false);

  useEffect(() => {
    if (open) setVisited(true);
  }, [open]);

  return (
    <ModalErrorBoundary modalName="BitacoraModal" onClose={closeBitacoraModal}>
      {open || visited ? (
        <Suspense fallback={null}>
          <BitacoraModal />
        </Suspense>
      ) : null}
    </ModalErrorBoundary>
  );
});

const MODAL_REGISTRATIONS: Array<{ useStore: ModalOpenStore; Component: ComponentType }> = [
  { useStore: useSeeTransactionsDetailsModalOpen, Component: SeeTransactionsDetailsModal },
  { useStore: useSeeSalesTransactionsDetailsModalOpen, Component: SeeSalesTransactionsDetailsModal },
  { useStore: useAddPaymentModalOpen, Component: AddPaymentModal },
  { useStore: useAddSalePaymentModalOpen, Component: AddSalePaymentModal },
  { useStore: useEditPaymentModalOpen, Component: EditPaymentModal },
  { useStore: useAggregatedDetailsModalOpen, Component: AggregatedDetailsModal },
  { useStore: useAddPartidaModalOpen, Component: AddPartidaModal },
  { useStore: useUploadTransactionsModalOpen, Component: UploadTransactionsModal },
  { useStore: useTransactionDetailsModalOpen, Component: TransactionDetailsModal },
  { useStore: useSaleTransactionDetailsModalOpen, Component: SaleTransactionDetailsModal },
  { useStore: useSaleTransactionConceptosModalOpen, Component: SaleTransactionConceptosModal },
  { useStore: useSaleTransactionDocumentosModalOpen, Component: SaleTransactionDocumentosModal },
  { useStore: useTransactionConceptosModalOpen, Component: TransactionConceptosModal },
  { useStore: useTransactionDocumentosModalOpen, Component: TransactionDocumentosModal },
  { useStore: useUploadDocumentsModalOpen, Component: UploadDocumentsModal },
  { useStore: useUploadProyectoDocumentsModalOpen, Component: UploadProyectoDocumentsModal },
  { useStore: useUploadProjectTransactionsModalOpen, Component: UploadProjectTransactionsModal },
  { useStore: useAddProyectoModalOpen, Component: AddProyectoModal },
  { useStore: useEditProyectoModalOpen, Component: EditProyectoModal },
  { useStore: useUploadProjectionsModalOpen, Component: UploadProjectionsModal },
  { useStore: useEditTransactionModalOpen, Component: EditTransactionModal },
  { useStore: useAddSalesProjectModalOpen, Component: AddSalesProjectModal },
  { useStore: useEditSalesProjectModalOpen, Component: EditSalesProjectModal },
  { useStore: useUploadSalesProjectTransactionsModalOpen, Component: UploadSalesProjectTransactionsModal },
  { useStore: useUploadSalesProyectoDocumentsModalOpen, Component: UploadSalesProyectoDocumentsModal },
];

export const ModalProvider = ({ includeBitacora = false }: { includeBitacora?: boolean }) => {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }

  return (
    <>
      {MODAL_REGISTRATIONS.map(({ useStore, Component }, index) => (
        <StoreDeferredModal key={index} useStore={useStore} Component={Component} />
      ))}
      {includeBitacora && <BitacoraDeferredModal />}
    </>
  );
};
