import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Id } from "../../../convex/_generated/dataModel";
import { useTransactionDetailsModal } from "@/hooks/transaction-details-modal";
import { useTransactionDocumentosModal } from "@/hooks/transaction-documentos-modal";
import { useSaleTransactionDetailsModal } from "@/hooks/sale-transaction-details-modal";
import { useSaleTransactionDocumentosModal } from "@/hooks/sale-transaction-documentos-modal";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import {
  isLikelyConvexId,
  isTransactionDocumentsFilterValue,
} from "@/lib/deepLinks";

export function TransactionModalUrlSync() {
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const detailsModal = useTransactionDetailsModal();
  const documentosModal = useTransactionDocumentosModal();

  const invalidTxToastRef = useRef<string | null>(null);
  const invalidDocToastRef = useRef<string | null>(null);
  const prevDetailsRef = useRef<{
    urlTx: string | null;
    isOpen: boolean;
    txId: Id<"transacciones"> | null;
  }>({
    urlTx: searchParams.get("transaccion"),
    isOpen: detailsModal.isOpen,
    txId: detailsModal.transactionId,
  });
  const prevDocsRef = useRef<{
    urlDocTx: string | null;
    isOpen: boolean;
    txId: Id<"transacciones"> | null;
  }>({
    urlDocTx: null,
    isOpen: documentosModal.isOpen,
    txId: documentosModal.transactionId,
  });

  useEffect(() => {
    const urlTx = searchParams.get("transaccion");
    const { isOpen, transactionId: modalTxId } = detailsModal;
    const prev = prevDetailsRef.current;

    const urlChanged = urlTx !== prev.urlTx;
    const justClosed = prev.isOpen && !isOpen;
    const openedOrChanged =
      isOpen && modalTxId && (!prev.isOpen || modalTxId !== prev.txId);

    prevDetailsRef.current = { urlTx, isOpen, txId: modalTxId };

    if (urlChanged && !urlTx) {
      invalidTxToastRef.current = null;
      if (isOpen) detailsModal.onClose();
      return;
    }

    if (justClosed && prev.txId && urlTx === prev.txId) {
      updateParams({ transaccion: null }, { replace: true });
      return;
    }

    if (openedOrChanged && modalTxId !== urlTx) {
      updateParams({ transaccion: modalTxId }, { replace: false });
      return;
    }

    if (!urlTx) return;

    if (!isLikelyConvexId(urlTx)) {
      if (invalidTxToastRef.current !== urlTx) {
        invalidTxToastRef.current = urlTx;
        toast.error("El identificador de transacción no es válido.");
      }
      updateParams({ transaccion: null }, { replace: true });
      return;
    }

    invalidTxToastRef.current = null;
    if (!isOpen || modalTxId !== urlTx) {
      detailsModal.onOpen(urlTx as Id<"transacciones">);
    }
  }, [detailsModal, searchParams, updateParams]);

  useEffect(() => {
    const rawDocsParam = searchParams.get("documentos");
    const legacyDocTx =
      rawDocsParam && !isTransactionDocumentsFilterValue(rawDocsParam)
        ? rawDocsParam
        : null;
    const urlDocTx = searchParams.get("docTx") || legacyDocTx;
    const { isOpen, transactionId: modalTxId } = documentosModal;
    const prev = prevDocsRef.current;

    const urlChanged = urlDocTx !== prev.urlDocTx;
    const justClosed = prev.isOpen && !isOpen;
    const openedOrChanged =
      isOpen && modalTxId && (!prev.isOpen || modalTxId !== prev.txId);

    prevDocsRef.current = { urlDocTx, isOpen, txId: modalTxId };

    if (urlChanged && !urlDocTx) {
      invalidDocToastRef.current = null;
      if (isOpen) documentosModal.onClose();
      return;
    }

    if (justClosed && prev.txId && urlDocTx === prev.txId) {
      updateParams({ docTx: null }, { replace: true });
      return;
    }

    if (openedOrChanged && modalTxId !== urlDocTx) {
      updateParams({ docTx: modalTxId }, { replace: false });
      return;
    }

    if (!urlDocTx) return;

    if (!isLikelyConvexId(urlDocTx)) {
      if (invalidDocToastRef.current !== urlDocTx) {
        invalidDocToastRef.current = urlDocTx;
        toast.error("El identificador de transacción no es válido.");
      }
      updateParams(
        {
          docTx: null,
          ...(legacyDocTx ? { documentos: null } : {}),
        },
        { replace: true },
      );
      return;
    }

    invalidDocToastRef.current = null;
    if (!isOpen || modalTxId !== urlDocTx) {
      documentosModal.onOpen(urlDocTx as Id<"transacciones">);
    }
    if (legacyDocTx) {
      updateParams({ docTx: legacyDocTx, documentos: null }, { replace: true });
    }
  }, [documentosModal, searchParams, updateParams]);

  return null;
}

export function SaleTransactionModalUrlSync({
  enableDocuments = false,
}: {
  enableDocuments?: boolean;
}) {
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const detailsModal = useSaleTransactionDetailsModal();
  const documentosModal = useSaleTransactionDocumentosModal();

  const invalidTxToastRef = useRef<string | null>(null);
  const invalidDocToastRef = useRef<string | null>(null);
  const prevDetailsRef = useRef<{
    urlTx: string | null;
    isOpen: boolean;
    txId: Id<"sales_transacciones"> | null;
  }>({
    urlTx: searchParams.get("transaccion"),
    isOpen: detailsModal.isOpen,
    txId: detailsModal.transactionId,
  });
  const prevDocsRef = useRef<{
    urlDocTx: string | null;
    isOpen: boolean;
    txId: Id<"sales_transacciones"> | null;
  }>({
    urlDocTx: null,
    isOpen: documentosModal.isOpen,
    txId: documentosModal.transactionId,
  });

  useEffect(() => {
    const urlTx = searchParams.get("transaccion");
    const { isOpen, transactionId: modalTxId } = detailsModal;
    const prev = prevDetailsRef.current;

    const urlChanged = urlTx !== prev.urlTx;
    const justClosed = prev.isOpen && !isOpen;
    const openedOrChanged =
      isOpen && modalTxId && (!prev.isOpen || modalTxId !== prev.txId);

    prevDetailsRef.current = { urlTx, isOpen, txId: modalTxId };

    if (urlChanged && !urlTx) {
      invalidTxToastRef.current = null;
      if (isOpen) detailsModal.onClose();
      return;
    }

    if (justClosed && prev.txId && urlTx === prev.txId) {
      updateParams({ transaccion: null }, { replace: true });
      return;
    }

    if (openedOrChanged && modalTxId !== urlTx) {
      updateParams({ transaccion: modalTxId }, { replace: false });
      return;
    }

    if (!urlTx) return;

    if (!isLikelyConvexId(urlTx)) {
      if (invalidTxToastRef.current !== urlTx) {
        invalidTxToastRef.current = urlTx;
        toast.error("El identificador de transacción no es válido.");
      }
      updateParams({ transaccion: null }, { replace: true });
      return;
    }

    invalidTxToastRef.current = null;
    if (!isOpen || modalTxId !== urlTx) {
      detailsModal.onOpen(urlTx as Id<"sales_transacciones">);
    }
  }, [detailsModal, searchParams, updateParams]);

  useEffect(() => {
    if (!enableDocuments) return;
    const rawDocsParam = searchParams.get("documentos");
    const legacyDocTx =
      rawDocsParam && !isTransactionDocumentsFilterValue(rawDocsParam)
        ? rawDocsParam
        : null;
    const urlDocTx = searchParams.get("docTx") || legacyDocTx;
    const { isOpen, transactionId: modalTxId } = documentosModal;
    const prev = prevDocsRef.current;

    const urlChanged = urlDocTx !== prev.urlDocTx;
    const justClosed = prev.isOpen && !isOpen;
    const openedOrChanged =
      isOpen && modalTxId && (!prev.isOpen || modalTxId !== prev.txId);

    prevDocsRef.current = { urlDocTx, isOpen, txId: modalTxId };

    if (urlChanged && !urlDocTx) {
      invalidDocToastRef.current = null;
      if (isOpen) documentosModal.onClose();
      return;
    }

    if (justClosed && prev.txId && urlDocTx === prev.txId) {
      updateParams({ docTx: null }, { replace: true });
      return;
    }

    if (openedOrChanged && modalTxId !== urlDocTx) {
      updateParams({ docTx: modalTxId }, { replace: false });
      return;
    }

    if (!urlDocTx) return;

    if (!isLikelyConvexId(urlDocTx)) {
      if (invalidDocToastRef.current !== urlDocTx) {
        invalidDocToastRef.current = urlDocTx;
        toast.error("El identificador de transacción no es válido.");
      }
      updateParams(
        {
          docTx: null,
          ...(legacyDocTx ? { documentos: null } : {}),
        },
        { replace: true },
      );
      return;
    }

    invalidDocToastRef.current = null;
    if (!isOpen || modalTxId !== urlDocTx) {
      documentosModal.onOpen(urlDocTx as Id<"sales_transacciones">);
    }
    if (legacyDocTx) {
      updateParams({ docTx: legacyDocTx, documentos: null }, { replace: true });
    }
  }, [documentosModal, enableDocuments, searchParams, updateParams]);

  return null;
}
