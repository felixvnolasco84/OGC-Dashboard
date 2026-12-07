/**
 * Semantic styling helpers for document type badges.
 */

export function getDocumentTypeBadgeClass(tipo?: string): string {
  switch ((tipo || "").toLowerCase()) {
    case "factura":
      return "bg-info-muted text-info border-info-border";
    case "comprobante":
      return "bg-success-muted text-success border-success-border";
    case "presupuesto":
      return "bg-secondary text-secondary-foreground border-border-strong";
    default:
      return "bg-muted text-foreground border-border";
  }
}
