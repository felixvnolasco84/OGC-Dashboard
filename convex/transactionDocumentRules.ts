import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { normalizeInvoiceText } from "./invoiceRules";

export const transactionDocumentScope = v.union(
  v.object({ proyecto_id: v.id("desarrollos") }),
  v.object({ sales_proyecto_id: v.id("sales_projects") }),
);

export function isBitacoraDocument(doc: Pick<Doc<"documentos">, "type" | "bitacora_id">) {
  return Boolean(doc.bitacora_id) || /^bit[aá]cora(?:$|[_\s-])/i.test(doc.type.trim());
}

export function isTransactionDocument(doc: Doc<"documentos">) {
  return doc.deleted_at === undefined && !isBitacoraDocument(doc);
}

export const transactionDocumentEvidence = v.object({
  kind: v.union(v.literal("invoice"), v.literal("payment"), v.literal("other")),
  identifiers: v.array(v.string()),
  amount: v.union(v.number(), v.null()),
  currency: v.union(v.string(), v.null()),
  date: v.union(v.string(), v.null()),
  partyName: v.union(v.string(), v.null()),
  partyRfc: v.union(v.string(), v.null()),
});

export type TransactionDocumentEvidence = Infer<typeof transactionDocumentEvidence>;

export function transactionDocumentName(name?: string | null) {
  return (name || "").normalize("NFC").trim().toLowerCase()
    .replace(/\.(pdf|jpe?g|png|xml)$/i, "").trim();
}

export function isFinancialDocumentType(type: string) {
  const normalized = normalizeInvoiceText(type);
  return /^(?:(?:cfdi|facturas?)(?: (?:de )?(?:compra|venta|gasto))?|comprobantes?(?: (?:de |del )?(?:pago|transferencia))?|recibos?(?: de pago)?|complementos? de pago)$/.test(normalized);
}

type Transaction = {
  factura?: string;
  comprobante?: string;
  codigo_referencia?: string;
  numero_transferencia?: string;
  status: string;
  fecha: string;
  moneda: string;
  monto_total: number;
};

function dateKey(date?: string | null) {
  const value = date?.trim() || "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (iso) return iso[1] + iso[2] + iso[3];
  if (local) return local[3] + local[2].padStart(2, "0") + local[1].padStart(2, "0");
  return null;
}

const identifier = (value?: string | null) => transactionDocumentName(value).replace(/[\s-]/g, "");
const isFiscalUuid = (value: string) => /^[a-f0-9]{32}$/.test(value);
const isStrongIdentifier = (value: string) => /^[a-z0-9]{6,}$/.test(value) && /\d/.test(value);

export function documentAmountMatches(tx: Transaction, evidence: TransactionDocumentEvidence) {
  const currency = evidence.currency?.trim().toUpperCase();
  return evidence.kind !== "other" && /^[A-Z]{3}$/.test(currency || "") &&
    currency === tx.moneda.trim().toUpperCase() &&
    evidence.amount !== null && Number.isFinite(evidence.amount) &&
    evidence.amount > 0 && Math.round(evidence.amount * 100) === Math.round(tx.monto_total * 100) &&
    (evidence.kind !== "payment" || ["pagado", "cobrado"].includes(normalizeInvoiceText(tx.status)));
}

export function transactionMatchesDocument(
  tx: Transaction,
  docName: string,
  evidence: TransactionDocumentEvidence,
  party: { name?: string; rfc?: string },
) {
  if (!documentAmountMatches(tx, evidence)) return false;

  const docDate = dateKey(evidence.date);
  const transactionDate = dateKey(tx.fecha);
  const dateMatches = docDate !== null && docDate === transactionDate;
  const isPayment = evidence.kind === "payment";
  if (isPayment && docDate && transactionDate && !dateMatches) return false;

  const actualRfc = identifier(evidence.partyRfc);
  const expectedRfc = identifier(party.rfc);
  const comparableRfc = actualRfc.length >= 12 && expectedRfc.length >= 12;
  if (comparableRfc && actualRfc !== expectedRfc) return false;
  const actualName = normalizeInvoiceText(evidence.partyName);
  const expectedName = normalizeInvoiceText(party.name);
  const partyMatches = comparableRfc || (expectedName.length >= 4 && actualName === expectedName);

  const reference = isPayment ? tx.comprobante : tx.factura;
  const nameMatches = Boolean(transactionDocumentName(docName)) &&
    transactionDocumentName(docName) === transactionDocumentName(reference);
  const expectedIds = (isPayment
    ? [tx.numero_transferencia, tx.comprobante, tx.codigo_referencia]
    : [tx.factura, tx.codigo_referencia]).map(identifier);
  const actualIds = evidence.identifiers.map(identifier).filter(Boolean);
  const primaryId = identifier(isPayment ? tx.numero_transferencia : tx.factura);
  if ((isPayment ? isStrongIdentifier(primaryId) : isFiscalUuid(primaryId)) && !actualIds.includes(primaryId)) return false;

  const matchedIds = actualIds.filter(id => expectedIds.includes(id));
  if (!isPayment && matchedIds.some(isFiscalUuid)) return true;
  if (matchedIds.some(isStrongIdentifier) && (partyMatches || dateMatches)) return true;
  if (!isPayment && partyMatches && matchedIds.some(id => /^[a-z]+\d{3,}$/.test(id))) return true;
  if (!isPayment && matchedIds.length && partyMatches && nameMatches) return true;
  return nameMatches && dateMatches && partyMatches;
}
