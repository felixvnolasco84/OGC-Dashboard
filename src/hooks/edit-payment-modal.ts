import { Doc, Id } from "../../convex/_generated/dataModel";
import { createFormModalStore } from "./create-modal-store";

// Type for enriched payment with transaction data
type EnrichedPayment = Doc<"pagos"> & {
  transaction?: Doc<"transacciones"> | null;
};

type EditPaymentContext = {
  payment: EnrichedPayment;
  relatedCost: Doc<"partidas">;
  totalAmount: number;
};

type PaymentFormData = {
  monto: number;
  fecha: string;
  tipo_pago: string;
  banco: string;
  tarjeta: string;
  numero_cuenta: string;
  numero_transferencia: string;
  codigo_referencia: string;
  factura: string;
  moneda: string;
  tipo_cambio: string;
  status: string;
  proyecto: Id<"desarrollos">;
};

const initialFormData: PaymentFormData = {
  monto: 0,
  fecha: "",
  tipo_pago: "efectivo",
  moneda: "MXN",
  tipo_cambio: "1",
  status: "",
  proyecto: "" as Id<"desarrollos">,
  codigo_referencia: "",
  factura: "",
  banco: "",
  tarjeta: "",
  numero_cuenta: "",
  numero_transferencia: "",
};

function prefillPaymentForm(paymentContext: EditPaymentContext): PaymentFormData {
  const { payment } = paymentContext;
  const { transaction } = payment;
  return {
    // Line item amount from pagos table; remaining fields from transacciones table
    monto: payment.monto || 0,
    fecha: transaction?.fecha || "",
    tipo_pago: transaction?.tipo_pago || "efectivo",
    banco: transaction?.banco || "",
    tarjeta: transaction?.tarjeta || "",
    numero_cuenta: transaction?.numero_cuenta || "",
    numero_transferencia: transaction?.numero_transferencia || "",
    codigo_referencia: transaction?.codigo_referencia || "",
    factura: transaction?.factura || "",
    moneda: transaction?.moneda || "MXN",
    tipo_cambio: transaction?.tipo_cambio || "1",
    status: transaction?.status || "",
    proyecto: transaction?.proyecto || ("" as Id<"desarrollos">),
  };
}

export const useEditPaymentModal = createFormModalStore({
  initialExtra: {
    session: 0,
    paymentContext: undefined as EditPaymentContext | undefined,
  },
  initialFormData,
  onOpenState: (state) => ({ session: state.session + 1 }),
  onOpen: (paymentContext: EditPaymentContext) => ({
    paymentContext,
    formData: prefillPaymentForm(paymentContext),
  }),
  onCloseExtra: { paymentContext: undefined },
});
