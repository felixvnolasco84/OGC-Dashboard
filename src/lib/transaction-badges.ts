/**
 * Semantic styling helpers for transaction status, payment type, category, and currency badges.
 */

export function getTransactionStatusBadgeClass(status?: string): string {
  switch (status) {
    case "Cobrado":
    case "Pagado":
      return "bg-success-muted text-success border-success-border";
    case "Por cobrar":
    case "Por pagar":
    case "Pendiente":
      return "bg-warning-muted text-warning border-warning-border";
    default:
      return "bg-muted text-foreground border-border";
  }
}

export function getTransactionTypeBadgeClass(tipoPago?: string): string {
  switch (tipoPago?.toLowerCase()) {
    case "efectivo":
      return "bg-info-muted text-info border-info-border rounded-none";
    case "transferencia":
      return "bg-secondary text-secondary-foreground border-border-strong rounded-none";
    case "tarjeta":
      return "bg-muted text-foreground border-border-strong rounded-none";
    case "cheque":
      return "bg-background text-foreground border-border rounded-none";
    default:
      return "bg-muted text-foreground border-border rounded-none";
  }
}

export function getTransactionCategoryBadgeClass(categoria?: string): string {
  switch (categoria?.toLowerCase()) {
    case "anticipo":
    case "enganche":
      return "bg-info-muted text-info border-info-border rounded-none";
    case "material":
    case "mensualidad":
      return "bg-warning-muted text-warning border-warning-border rounded-none";
    case "estimación":
    case "estimacion":
    case "liquidación":
    case "liquidacion":
      return "bg-success-muted text-success border-success-border rounded-none";
    default:
      return "bg-muted text-foreground border-border rounded-none";
  }
}

export function getTransactionCurrencyBadgeClass(moneda?: string): string {
  if (moneda === "USD") {
    return "bg-success-muted text-success border-success-border rounded-none";
  }
  return "bg-muted text-foreground border-border-strong rounded-none";
}
