import { memo } from "react";
import { Ban, Check, Copy, FileText, History, Pencil, Save, X } from "lucide-react";
import { getOgcTypeLabel } from "../../../convex/ogcClassificationRules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ResponsiveCell,
  ResponsiveRecordRow,
} from "@/components/ui/responsive-memo-row";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatLedgerTimestamp, getLedgerStatusLabel } from "./pnlCalculations";
import { formatTableCurrency } from "./pnlFormatters";
import {
  DETAIL_TEXT_CLASS,
  LEDGER_CATEGORIES,
  LEDGER_TYPES,
  type DesarrolloOption,
  type LedgerAction,
  type LedgerDraft,
  type OgcLedgerMovement,
} from "./pnlTypes";

export const OgcLedgerRow = memo(function OgcLedgerRow({
  movement,
  draft,
  duplicateCount,
  projectName,
  isSaving,
  canManageIngresos,
  proyectos,
  dataIndex,
  rowRef,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onUpdateDraft,
  onOpenAction,
  onUnreconcile,
  onOpenInvoice,
  onOpenAudit,
}: {
  movement: OgcLedgerMovement;
  draft: LedgerDraft | null;
  duplicateCount: number;
  projectName: string;
  isSaving: boolean;
  canManageIngresos: boolean;
  proyectos: DesarrolloOption[];
  dataIndex: number;
  rowRef: (node: HTMLTableRowElement | null) => void;
  onStartEdit: (movement: OgcLedgerMovement) => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onUpdateDraft: <K extends keyof LedgerDraft>(key: K, value: LedgerDraft[K]) => void;
  onOpenAction: (type: LedgerAction, movement: OgcLedgerMovement) => void;
  onUnreconcile: (movement: OgcLedgerMovement) => void;
  onOpenInvoice: (movement: OgcLedgerMovement) => void;
  onOpenAudit: (movement: OgcLedgerMovement) => void;
}) {
  const isEditing = draft !== null;
  const isActive = !movement.status || movement.status === "activo";
  const canEditInvoice = isActive && canManageIngresos;

  return (
    <ResponsiveRecordRow
      rowRef={rowRef}
      dataIndex={dataIndex}
      colSpan={11}
      hasExtra
      className={cn("border-b border-border", isActive ? "bg-card" : "bg-background")}
    >
      <ResponsiveCell label="Estado" className="px-4 py-4 align-top">
        <div className="flex flex-col gap-1">
          <Badge
            variant="secondary"
            className={cn(
              "w-fit rounded-xl text-2xs font-normal",
              movement.status === "anulado" ? "border-danger-border text-danger" : "",
              movement.status === "duplicado" ? "border-warning-border text-warning" : "",
              movement.reconciled && isActive ? "border-success-border text-success" : "",
            )}
          >
            {getLedgerStatusLabel(movement)}
          </Badge>
          {duplicateCount > 1 && (
            <span className="text-xs text-warning">
              {duplicateCount} posibles duplicados
            </span>
          )}
        </div>
      </ResponsiveCell>

      <ResponsiveCell label="Fecha" className="px-4 py-4 align-top">
        {isEditing ? (
          <Input
            type="date"
            value={draft.fecha}
            onChange={(event) => onUpdateDraft("fecha", event.target.value)}
            className="h-9"
          />
        ) : (
          <span className={DETAIL_TEXT_CLASS}>{movement.fecha}</span>
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Tipo" summary={false} className="px-4 py-4 align-top">
        {isEditing ? (
          <Select
            value={draft.tipo}
            onValueChange={(value) => onUpdateDraft("tipo", value)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEDGER_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {getOgcTypeLabel(type)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          getOgcTypeLabel(movement.tipo)
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Categoría" summary={false} className="px-4 py-4 align-top">
        {isEditing ? (
          <Select
            value={draft.categoria}
            onValueChange={(value) => onUpdateDraft("categoria", value)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEDGER_CATEGORIES.map((category) => (
                <SelectItem key={category} value={category}>
                  {category}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          movement.categoria
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Monto" className="px-4 py-4 text-right align-top">
        {isEditing ? (
          <Input
            inputMode="decimal"
            value={draft.monto}
            onChange={(event) => onUpdateDraft("monto", event.target.value)}
            className="h-9 text-right"
          />
        ) : (
          formatTableCurrency(movement.monto)
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Moneda" className="px-4 py-4 align-top">
        {isEditing ? (
          <Select
            value={draft.moneda}
            onValueChange={(value) => onUpdateDraft("moneda", value)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="MXN">MXN</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="EUR">EUR</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          movement.moneda
        )}
      </ResponsiveCell>

      <ResponsiveCell label="TC" summary={false} className="px-4 py-4 align-top">
        {isEditing ? (
          <Input
            inputMode="decimal"
            value={draft.tipo_cambio}
            onChange={(event) => onUpdateDraft("tipo_cambio", event.target.value)}
            placeholder={draft.moneda === "MXN" ? "-" : "0.00"}
            disabled={draft.moneda === "MXN"}
            className="h-9"
          />
        ) : movement.tipo_cambio ? (
          movement.tipo_cambio.toFixed(4)
        ) : (
          "-"
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Obra" className="px-4 py-4 align-top">
        {isEditing ? (
          <Select
            value={draft.proyecto}
            onValueChange={(value) => onUpdateDraft("proyecto", value)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="empresa">Empresa</SelectItem>
              {proyectos.map((proyecto) => (
                <SelectItem key={proyecto._id} value={proyecto._id}>
                  {proyecto.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          projectName
        )}
      </ResponsiveCell>

      <ResponsiveCell label="Descripcion" className="px-4 py-4 align-top">
        {isEditing ? (
          <Input
            value={draft.descripcion}
            onChange={(event) => onUpdateDraft("descripcion", event.target.value)}
            className="h-9"
          />
        ) : (
          <div className="space-y-2">
            <span className="block max-w-[220px] truncate" title={movement.descripcion || ""}>
              {movement.descripcion || "-"}
            </span>
            {movement.tipo === "ingreso" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-viewer-readonly-allow="true"
                className="h-7 max-w-[180px] text-xs"
                title={
                  movement.factura_referencia ||
                  (canEditInvoice ? "Agregar factura" : "Ver factura")
                }
                onClick={() => onOpenInvoice(movement)}
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="truncate">
                  {movement.factura_referencia ||
                    (canEditInvoice ? "Agregar factura" : "Ver factura")}
                </span>
                {movement.factura_comprobante && (
                  <span aria-label="Con comprobante">•</span>
                )}
              </Button>
            )}
          </div>
        )}
      </ResponsiveCell>

      <ResponsiveCell
        label="Auditoria"
        summary={false}
        className="px-4 py-4 align-top text-xs text-muted-foreground"
      >
        <div className="space-y-1">
          <p>Creado: {formatLedgerTimestamp(movement.created_at)}</p>
          <p>Por: {movement.created_by_name}</p>
          {movement.importacion?.url ? (
            <p>
              Archivo:{" "}
              <a
                href={movement.importacion.url}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
                title={`Abrir ${movement.importacion.nombre}`}
              >
                {movement.importacion.nombre}
              </a>
              {movement.fila_origen ? ` · fila ${movement.fila_origen}` : ""}
            </p>
          ) : movement.archivo_origen ? (
            <p>
              Archivo: {movement.archivo_origen}
              {movement.fila_origen ? ` · fila ${movement.fila_origen}` : ""}
            </p>
          ) : null}
          {movement.updated_at && (
            <p>Ultimo cambio: {formatLedgerTimestamp(movement.updated_at)}</p>
          )}
          {movement.updated_by_name && <p>Por: {movement.updated_by_name}</p>}
          {movement.void_reason && (
            <p className="text-danger">Motivo: {movement.void_reason}</p>
          )}
        </div>
      </ResponsiveCell>

      <ResponsiveCell label="Acciones" className="px-4 py-4 align-top">
        <div className="flex justify-end gap-1">
          {isEditing ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onSaveEdit}
                disabled={isSaving}
                title="Guardar"
                aria-label="Guardar"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onCancelEdit}
                disabled={isSaving}
                title="Cancelar"
                aria-label="Cancelar"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-viewer-readonly-allow="true"
                onClick={() => onOpenAudit(movement)}
                title="Ver auditoría"
                aria-label="Ver auditoría"
              >
                <History className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onStartEdit(movement)}
                disabled={!isActive || isSaving}
                title="Editar"
                aria-label="Editar"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </Button>
              {movement.reconciled ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onUnreconcile(movement)}
                  disabled={!isActive || isSaving}
                  title="Desconciliar"
                  aria-label="Desconciliar"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onOpenAction("reconcile", movement)}
                  disabled={!isActive || isSaving}
                  title="Conciliar"
                  aria-label="Conciliar"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onOpenAction("duplicate", movement)}
                disabled={!isActive || isSaving}
                title="Marcar duplicado"
                aria-label="Marcar duplicado"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onOpenAction("void", movement)}
                disabled={!isActive || isSaving}
                title="Anular"
                aria-label="Anular"
              >
                <Ban className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </ResponsiveCell>
    </ResponsiveRecordRow>
  );
});
