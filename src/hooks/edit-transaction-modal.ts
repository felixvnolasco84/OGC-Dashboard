import { Doc, Id } from "../../convex/_generated/dataModel";
import { createFormModalStore } from "./create-modal-store";

type EditTransactionContext = {
  transaction: Doc<"transacciones">;
  lineItems: Array<
    Doc<"pagos"> & {
      partida?: {
        _id: string;
        nombre: string;
        familia: string;
        sub_partida: string;
      };
    }
  >;
};

type TransactionFormData = {
  proveedor_id: Id<"proveedores"> | "";
  fecha: string;
  tipo_pago: string;
  banco: string;
  tarjeta: string;
  numero_cuenta: string;
  clabe: string;
  payment_account_id: Id<"payment_accounts"> | "";
  numero_transferencia: string;
  codigo_referencia: string;
  factura: string;
  comprobante: string;
  moneda: string;
  tipo_cambio: string;
  status: string;
  categoria: string;
};

const initialFormData: TransactionFormData = {
  proveedor_id: "",
  fecha: "",
  tipo_pago: "efectivo",
  moneda: "MXN",
  tipo_cambio: "1",
  status: "",
  categoria: "",
  codigo_referencia: "",
  factura: "",
  comprobante: "",
  banco: "",
  tarjeta: "",
  numero_cuenta: "",
  clabe: "",
  payment_account_id: "",
  numero_transferencia: "",
};

// Convert date from DD/MM/YYYY to YYYY-MM-DD for HTML date input
function convertDateToISO(dateStr: string): string {
  if (!dateStr) return "";
  if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
    return dateStr;
  }
  if (dateStr.match(/^\d{2}\/\d{2}\/\d{4}$/)) {
    const [day, month, year] = dateStr.split("/");
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return "";
}

function prefillTransactionForm(
  transactionContext: EditTransactionContext,
): TransactionFormData {
  const { transaction } = transactionContext;
  return {
    proveedor_id: transaction.proveedor_id || "",
    fecha: convertDateToISO(transaction.fecha || ""),
    tipo_pago: (transaction.tipo_pago || "efectivo").toLowerCase(),
    banco: transaction.banco || "",
    tarjeta: transaction.tarjeta || "",
    numero_cuenta: transaction.numero_cuenta || "",
    clabe: transaction.clabe || "",
    payment_account_id: transaction.payment_account_id || "",
    numero_transferencia: transaction.numero_transferencia || "",
    codigo_referencia: transaction.codigo_referencia || "",
    factura: transaction.factura || "",
    comprobante: transaction.comprobante || "",
    moneda: transaction.moneda || "MXN",
    tipo_cambio: transaction.tipo_cambio || "1",
    status: transaction.status || "",
    categoria: (transaction.categoria || "").toLowerCase(),
  };
}

export const useEditTransactionModal = createFormModalStore({
  initialExtra: {
    session: 0,
    transactionContext: undefined as EditTransactionContext | undefined,
  },
  initialFormData,
  onOpenState: (state) => ({ session: state.session + 1 }),
  onOpen: (transactionContext: EditTransactionContext) => ({
    transactionContext,
    formData: prefillTransactionForm(transactionContext),
  }),
  onCloseExtra: { transactionContext: undefined },
});
