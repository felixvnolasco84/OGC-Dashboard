import { Doc } from "../../convex/_generated/dataModel";
import { createPayloadModalStore } from "./create-modal-store";

// Type for enriched sales payment with transaction and partida data
type EnrichedSalesPayment = Doc<"sales_pagos"> & {
  // Fields from sales transaction
  proyecto?: string;
  fecha?: string;
  tipo_pago?: string;
  moneda?: string;
  status?: string;
  nombre_cliente?: string;
  codigo_referencia?: string;
  numero_cuenta?: string;
  numero_transferencia?: string;
  factura?: string;
  tipo_cambio?: string;
  // Fields from sales partida
  partida?: string;
  familia?: string;
  sub_partida?: string;
  // Transaction object reference
  transaction?: Doc<"sales_transacciones"> | null;
};

type SalesPaymentContext = {
  payments: EnrichedSalesPayment[];
  relatedPartida?: Doc<"sales_partidas">;
  totalAmount: number;
};

export const useSeeSalesPaymentDetailsModal = createPayloadModalStore(
  {
    paymentContext: undefined as SalesPaymentContext | undefined,
  },
  (paymentContext: SalesPaymentContext) => ({ paymentContext }),
);
