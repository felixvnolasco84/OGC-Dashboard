import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Check, CreditCard, Link2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ProviderPaymentAccountPicker from "@/components/payments/ProviderPaymentAccountPicker";
import {
  DOCUMENT_UPLOAD_RULE,
  uploadFileToConvexStorage,
  validateAttachmentFiles,
} from "@/lib/attachments";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { roundMoney } from "../../../convex/estimacionRules";

const todayString = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

interface EstimacionPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requisicionId: Id<"requisiciones"> | null;
}

export default function EstimacionPaymentDialog({
  open,
  onOpenChange,
  requisicionId,
}: EstimacionPaymentDialogProps) {
  const requisicion = useQuery(
    api.requisiciones.getById,
    open && requisicionId ? { id: requisicionId } : "skip",
  );
  const unlinkedTxs = useQuery(
    api.requisiciones.getUnlinkedProjectTransactions,
    open && requisicion
      ? {
          proyecto: requisicion.proyecto,
          proveedor_id: requisicion.proveedor_id,
        }
      : "skip",
  );
  const allPartidas = useQuery(
    api.partida.getByProject,
    open && requisicion?.proyecto ? { projectId: requisicion.proyecto } : "skip",
  );

  const registerPayment = useMutation(api.requisiciones.registerEstimacionPayment);
  const generateDocUploadUrl = useMutation(api.documentos.generateUploadUrl);

  const [tab, setTab] = useState<"create" | "link_existing">("create");
  const [monto, setMonto] = useState(0);
  const [fecha, setFecha] = useState(todayString);
  const [tipoPago, setTipoPago] = useState("TRANSFERENCIA");
  const [paymentAccountId, setPaymentAccountId] = useState<Id<"payment_accounts"> | "">("");
  const [banco, setBanco] = useState("");
  const [numeroCuenta, setNumeroCuenta] = useState("");
  const [clabe, setClabe] = useState("");
  const [codigoReferencia, setCodigoReferencia] = useState("");
  const [facturaFolio, setFacturaFolio] = useState("");
  const [conceptoAdicional, setConceptoAdicional] = useState("");
  const [linePartidaId, setLinePartidaId] = useState<Id<"partidas"> | "">("");
  const [facturaFile, setFacturaFile] = useState<File | null>(null);
  const [comprobanteFile, setComprobanteFile] = useState<File | null>(null);
  const [selectedExistingTxId, setSelectedExistingTxId] = useState<Id<"transacciones"> | "">("");
  const [comentario, setComentario] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const hydratedKeyRef = useRef<string | null>(null);

  const est = requisicion?.estimacion;
  const remainingPayable = useMemo(() => {
    if (!est) return 0;
    const paid = requisicion?.pagado_estimacion ?? 0;
    return roundMoney(Math.max(0, est.neto_a_pagar - paid));
  }, [est, requisicion?.pagado_estimacion]);

  const partidaOptions = useMemo(() => {
    if (!allPartidas || !requisicion?.partida_id) return [];
    const root = allPartidas.find((p) => p._id === requisicion.partida_id);
    if (!root) return [];
    return allPartidas.filter(
      (p) =>
        p._id === root._id ||
        ((p.nivel === 2 || p.nivel === 3) && p.partida_nombre === root.nombre),
    );
  }, [allPartidas, requisicion?.partida_id]);

  useEffect(() => {
    if (!open) {
      hydratedKeyRef.current = null;
      return;
    }
    if (!requisicion || !est) return;
    if (hydratedKeyRef.current === requisicion._id) return;
    hydratedKeyRef.current = requisicion._id;
    setTab("create");
    setMonto(remainingPayable > 0 ? remainingPayable : est.neto_a_pagar);
    setFecha(todayString());
    setTipoPago("TRANSFERENCIA");
    setPaymentAccountId("");
    setBanco("");
    setNumeroCuenta("");
    setClabe("");
    setCodigoReferencia(est.codigo);
    setFacturaFolio("");
    setConceptoAdicional(
      `${est.codigo} · ${requisicion.contrato?.nombre || ""}${est.periodo_inicio && est.periodo_fin ? ` (${est.periodo_inicio} - ${est.periodo_fin})` : ""}`,
    );
    setLinePartidaId(requisicion.partida_id || "");
    setFacturaFile(null);
    setComprobanteFile(null);
    setSelectedExistingTxId("");
    setComentario("");
  }, [open, requisicion, est, remainingPayable]);

  const handleSubmit = async () => {
    if (!requisicionId || !requisicion || !est) return;
    setIsSubmitting(true);
    try {
      if (tab === "create") {
        if (!Number.isFinite(monto) || monto <= 0) {
          toast.error("Ingresa un importe válido mayor a cero.");
          return;
        }
        let facturaDoc:
          | { storage_id: Id<"_storage">; nombre: string; type: string; size: number }
          | undefined;
        let comprobanteDoc:
          | { storage_id: Id<"_storage">; nombre: string; type: string; size: number }
          | undefined;

        if (facturaFile) {
          const uploaded = await uploadFileToConvexStorage(
            facturaFile,
            () => generateDocUploadUrl(),
            DOCUMENT_UPLOAD_RULE,
          );
          facturaDoc = {
            storage_id: uploaded.storageId,
            nombre: facturaFile.name,
            type: uploaded.contentType,
            size: facturaFile.size,
          };
        }
        if (comprobanteFile) {
          const uploaded = await uploadFileToConvexStorage(
            comprobanteFile,
            () => generateDocUploadUrl(),
            DOCUMENT_UPLOAD_RULE,
          );
          comprobanteDoc = {
            storage_id: uploaded.storageId,
            nombre: comprobanteFile.name,
            type: uploaded.contentType,
            size: comprobanteFile.size,
          };
        }

        const res = await registerPayment({
          id: requisicionId,
          mode: "create",
          monto_total: monto,
          fecha,
          tipo_pago: tipoPago,
          proveedor_id: requisicion.proveedor_id,
          payment_account_id: paymentAccountId || undefined,
          banco: tipoPago !== "EFECTIVO" ? banco || undefined : undefined,
          numero_cuenta: tipoPago !== "EFECTIVO" ? numeroCuenta || undefined : undefined,
          clabe: tipoPago !== "EFECTIVO" ? clabe || undefined : undefined,
          codigo_referencia: codigoReferencia.trim() || undefined,
          concepto_adicional: conceptoAdicional.trim() || undefined,
          line_partida_id: (linePartidaId || requisicion.partida_id) as Id<"partidas">,
          factura_folio: facturaFolio.trim() || undefined,
          factura_doc: facturaDoc,
          comprobante_doc: comprobanteDoc,
          comentario: comentario.trim() || undefined,
        });

        toast.success(
          res.isFullyPaid
            ? `Pago completo registrado (${est.codigo})`
            : `Pago parcial registrado (${formatCurrency(res.totalPaid)} acumulado)`,
        );
      } else {
        if (!selectedExistingTxId) {
          toast.error("Selecciona una transacción existente para vincular.");
          return;
        }
        const res = await registerPayment({
          id: requisicionId,
          mode: "link_existing",
          existing_transaccion_id: selectedExistingTxId,
          comentario: comentario.trim() || undefined,
        });
        toast.success(
          res.isFullyPaid
            ? `Transacción vinculada y estimación pagada (${est.codigo})`
            : `Transacción vinculada (${formatCurrency(res.totalPaid)} acumulado)`,
        );
      }
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo registrar el pago.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open && Boolean(requisicionId)} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent data-square-modal=""
        className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden bg-card p-0"
      >
        <DialogHeader className="border-b border-border px-6 py-4 pr-12 text-left">
          <DialogTitle className="text-lg font-medium text-foreground">
            Registrar pago de estimación
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {est
              ? `${est.codigo} · Neto autorizado ${formatCurrency(est.neto_a_pagar)} · Pendiente ${formatCurrency(remainingPayable)}`
              : "Cargando estimación..."}
          </DialogDescription>
        </DialogHeader>

        {!requisicion || !est ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5 text-left">
            <Tabs value={tab} onValueChange={(v) => setTab(v as "create" | "link_existing")}>
              <TabsList className="grid w-full grid-cols-2 rounded-none">
                <TabsTrigger value="create" className="rounded-none text-xs">
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  Registrar nuevo pago
                </TabsTrigger>
                <TabsTrigger value="link_existing" className="rounded-none text-xs">
                  <Link2 className="mr-1.5 h-3.5 w-3.5" />
                  Vincular pago existente
                </TabsTrigger>
              </TabsList>

              <TabsContent value="create" className="mt-4 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Monto a pagar *</Label>
                    <MoneyInput value={monto} onChange={setMonto} className="h-10 rounded-none" />
                    <p className="text-2xs text-muted-foreground">
                      Puedes capturar un pago parcial o el total pendiente.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Fecha de pago *</Label>
                    <Input
                      type="date"
                      value={fecha}
                      onChange={(e) => setFecha(e.target.value)}
                      className="h-10 rounded-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Método de pago *</Label>
                    <Select value={tipoPago} onValueChange={setTipoPago}>
                      <SelectTrigger className="h-10 rounded-none">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent data-square-modal="" className="rounded-none">
                        <SelectItem value="TRANSFERENCIA">Transferencia</SelectItem>
                        <SelectItem value="CHEQUE">Cheque</SelectItem>
                        <SelectItem value="EFECTIVO">Efectivo</SelectItem>
                        <SelectItem value="TARJETA">Tarjeta</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Imputación presupuestal</Label>
                    <Select
                      value={linePartidaId || requisicion.partida_id || ""}
                      onValueChange={(v) => setLinePartidaId(v as Id<"partidas">)}
                    >
                      <SelectTrigger className="h-10 rounded-none">
                        <SelectValue placeholder="Partida del contrato" />
                      </SelectTrigger>
                      <SelectContent data-square-modal="" className="rounded-none">
                        {partidaOptions.map((p) => (
                          <SelectItem key={p._id} value={p._id}>
                            {p.nivel === 1
                              ? `${p.nombre} (Partida)`
                              : p.nivel === 2
                                ? `└ ${p.familia}`
                                : `   └ ${p.sub_partida}`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {tipoPago !== "EFECTIVO" && requisicion.proveedor_id && (
                  <ProviderPaymentAccountPicker
                    projectId={requisicion.proyecto}
                    providerId={requisicion.proveedor_id}
                    method={tipoPago}
                    selectedId={paymentAccountId}
                    banco={banco}
                    numeroCuenta={numeroCuenta}
                    clabe={clabe}
                    onSelect={(id) => {
                      setPaymentAccountId(id);
                      setBanco("");
                      setNumeroCuenta("");
                      setClabe("");
                    }}
                  />
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Folio de factura (opcional)</Label>
                    <Input
                      value={facturaFolio}
                      onChange={(e) => setFacturaFolio(e.target.value)}
                      placeholder="Ej. F-1042"
                      className="h-10 rounded-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Referencia bancaria</Label>
                    <Input
                      value={codigoReferencia}
                      onChange={(e) => setCodigoReferencia(e.target.value)}
                      placeholder={est.codigo}
                      className="h-10 rounded-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Factura (PDF / XML)</Label>
                    <label className="flex h-11 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                      <Upload className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {facturaFile?.name || "Adjuntar factura"}
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        accept={DOCUMENT_UPLOAD_RULE.accept}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          const { valid, rejected } = validateAttachmentFiles([file], DOCUMENT_UPLOAD_RULE);
                          if (rejected.length > 0) {
                            toast.error(rejected[0].reason);
                            return;
                          }
                          if (valid[0]) setFacturaFile(valid[0]);
                        }}
                      />
                    </label>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Comprobante de pago</Label>
                    <label className="flex h-11 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                      <Upload className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {comprobanteFile?.name || "Adjuntar comprobante"}
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        accept={DOCUMENT_UPLOAD_RULE.accept}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          const { valid, rejected } = validateAttachmentFiles([file], DOCUMENT_UPLOAD_RULE);
                          if (rejected.length > 0) {
                            toast.error(rejected[0].reason);
                            return;
                          }
                          if (valid[0]) setComprobanteFile(valid[0]);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Concepto de la transacción</Label>
                  <Input
                    value={conceptoAdicional}
                    onChange={(e) => setConceptoAdicional(e.target.value)}
                    className="h-10 rounded-none"
                  />
                </div>
              </TabsContent>

              <TabsContent value="link_existing" className="mt-4 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Selecciona una transacción pagada del proyecto que aún no esté vinculada a otra estimación:
                </p>
                {unlinkedTxs === undefined ? (
                  <div className="flex h-32 items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : unlinkedTxs.length === 0 ? (
                  <div className="border border-border p-6 text-center text-xs text-muted-foreground">
                    No hay transacciones disponibles sin vincular en este proyecto.
                  </div>
                ) : (
                  <div className="max-h-64 divide-y divide-border overflow-y-auto border border-border">
                    {unlinkedTxs.map((tx) => {
                      const selected = selectedExistingTxId === tx._id;
                      return (
                        <button
                          key={tx._id}
                          type="button"
                          onClick={() => setSelectedExistingTxId(tx._id)}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition-colors hover:bg-muted/50",
                            selected && "bg-success-muted",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {tx.concepto_adicional || tx.codigo_referencia || tx.tipo_pago}
                            </p>
                            <p className="text-muted-foreground">
                              {tx.fecha} · {tx.tipo_pago}
                              {tx.factura ? ` · Factura ${tx.factura}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-medium tabular-nums text-foreground">
                              {formatCurrency(tx.monto_total, tx.moneda)}
                            </span>
                            {selected && <Check className="h-4 w-4 text-success" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            </Tabs>

            <div className="mt-4 space-y-1">
              <Label className="text-xs text-muted-foreground">Nota en historial (opcional)</Label>
              <Textarea
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="Observaciones sobre el pago o factura..."
                className="min-h-16 rounded-none"
              />
            </div>
          </div>
        )}

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="rounded-none"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !est}
            className="rounded-none"
          >
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {tab === "create" ? "Registrar pago" : "Vincular pago"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
