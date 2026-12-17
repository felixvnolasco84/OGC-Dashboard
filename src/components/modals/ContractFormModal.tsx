import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  Check,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import ProviderFormDialog from "@/components/providers/ProviderFormDialog";
import { hasProviderManagementAccess } from "../../../convex/providerRules";
import {
  resolveIvaPercentage,
  roundMoney,
  type ContractDocType,
  type IvaTipo,
  type PeriodoEstimacion,
} from "../../../convex/estimacionRules";
import { DOCUMENT_UPLOAD_RULE, uploadFileToConvexStorage } from "@/lib/attachments";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface ContractModalInitialData {
  _id: Id<"subcontratistas">;
  nombre: string;
  proveedor_id?: Id<"proveedores">;
  contratista_general_id?: Id<"contratistas_generales">;
  tipo_documento?: ContractDocType;
  numero_contrato?: string;
  partida_id?: Id<"partidas">;
  partida_nombre?: string;
  monto?: number;
  iva_tipo?: IvaTipo;
  iva_porcentaje?: number;
  anticipo_porcentaje?: number;
  anticipo_monto?: number;
  fondo_garantia_porcentaje?: number;
  retencion_iva_porcentaje?: number;
  retencion_isr_porcentaje?: number;
  fecha_inicio?: string;
  fecha_termino?: string;
  periodo_estimacion?: PeriodoEstimacion;
  notas?: string;
  tiene_estimaciones_previas?: boolean;
  estimaciones_previas_count?: number;
  estimado_previo_sin_iva?: number;
  anticipo_previo_amortizado?: number;
  fg_previo_retenido?: number;
  pagado_previo_con_iva?: number;
  presupuesto_nombre?: string;
  contrato_nombre?: string;
  catalogo_nombre?: string;
}

interface ContractFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proyectoId: Id<"desarrollos">;
  projectName?: string;
  initialContract?: ContractModalInitialData | null;
  onSaved?: (contractId: Id<"subcontratistas">) => void;
}

export default function ContractFormModal({
  open,
  onOpenChange,
  proyectoId,
  projectName,
  initialContract,
  onSaved,
}: ContractFormModalProps) {
  const isEdit = Boolean(initialContract?._id);
  const currentUser = useQuery(api.users.getCurrentUser);
  const canManageProviders = hasProviderManagementAccess(currentUser);
  const providers = useQuery(api.proveedores.getAll, open ? {} : "skip");
  const allPartidas = useQuery(
    api.partida.getByNivel,
    open ? { proyecto: proyectoId, nivel: 1 } : "skip",
  );
  const cgs = useQuery(
    api.subcontratistas.getContratistasGeneralesByProyecto,
    open ? { proyecto_id: proyectoId } : "skip",
  );
  const contractsSummary = useQuery(
    api.subcontratistas.getContractsSummaryByProyecto,
    open ? { proyecto_id: proyectoId } : "skip",
  );

  const createSub = useMutation(api.subcontratistas.createSubcontratista);
  const updateSub = useMutation(api.subcontratistas.updateSubcontratista);
  const createCg = useMutation(api.subcontratistas.createContratistaGeneral);
  const generateUploadUrl = useMutation(api.subcontratistas.generateContractDocumentUploadUrl);
  const attachPresupuesto = useMutation(api.subcontratistas.attachPresupuesto);
  const attachContrato = useMutation(api.subcontratistas.attachContrato);
  const attachCatalogo = useMutation(api.subcontratistas.attachCatalogo);

  const [tipoDocumento, setTipoDocumento] = useState<ContractDocType>("contrato");
  const [numeroContrato, setNumeroContrato] = useState("");
  const [proveedorId, setProveedorId] = useState<Id<"proveedores"> | "">("");
  const [nombre, setNombre] = useState("");
  const [cgId, setCgId] = useState<Id<"contratistas_generales"> | "">("");
  const [showNewCg, setShowNewCg] = useState(false);
  const [newCgName, setNewCgName] = useState("");
  const [providerSearchOpen, setProviderSearchOpen] = useState(false);
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);

  const [partidaId, setPartidaId] = useState<Id<"partidas"> | "">("");
  const [monto, setMonto] = useState(0);
  const [ivaTipo, setIvaTipo] = useState<IvaTipo>("16");
  const [anticipoMonto, setAnticipoMonto] = useState(0);
  const [anticipoPct, setAnticipoPct] = useState(0);
  const [fgPct, setFgPct] = useState(5);
  const [showRetenciones, setShowRetenciones] = useState(false);
  const [retencionIvaPct, setRetencionIvaPct] = useState(0);
  const [retencionIsrPct, setRetencionIsrPct] = useState(0);

  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaTermino, setFechaTermino] = useState("");
  const [periodoEstimacion, setPeriodoEstimacion] = useState<PeriodoEstimacion>("quincenal");
  const [notas, setNotas] = useState("");

  const [tienePrevias, setTienePrevias] = useState(false);
  const [previasCount, setPreviasCount] = useState(0);
  const [estimadoPrevio, setEstimadoPrevio] = useState(0);
  const [amortizadoPrevio, setAmortizadoPrevio] = useState(0);
  const [fgPrevio, setFgPrevio] = useState(0);
  const [pagadoPrevio, setPagadoPrevio] = useState(0);

  const [presupuestoFile, setPresupuestoFile] = useState<File | null>(null);
  const [contratoFile, setContratoFile] = useState<File | null>(null);
  const [catalogoFile, setCatalogoFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialContract) {
      setTipoDocumento(initialContract.tipo_documento ?? "contrato");
      setNumeroContrato(initialContract.numero_contrato ?? "");
      setProveedorId(initialContract.proveedor_id ?? "");
      setNombre(initialContract.nombre ?? "");
      setCgId(initialContract.contratista_general_id ?? "");
      setShowNewCg(false);
      setNewCgName("");
      setPartidaId(initialContract.partida_id ?? "");
      const m = initialContract.monto ?? 0;
      setMonto(m);
      setIvaTipo(initialContract.iva_tipo ?? "16");
      const aPct = initialContract.anticipo_porcentaje ?? 0;
      const aMonto = initialContract.anticipo_monto ?? roundMoney((m * aPct) / 100);
      setAnticipoMonto(aMonto);
      setAnticipoPct(
        initialContract.anticipo_porcentaje ??
          (m > 0 && aMonto > 0 ? roundMoney((aMonto / m) * 100) : 0),
      );
      setFgPct(initialContract.fondo_garantia_porcentaje ?? 5);
      const rIva = initialContract.retencion_iva_porcentaje ?? 0;
      const rIsr = initialContract.retencion_isr_porcentaje ?? 0;
      setRetencionIvaPct(rIva);
      setRetencionIsrPct(rIsr);
      setShowRetenciones(rIva > 0 || rIsr > 0);
      setFechaInicio(initialContract.fecha_inicio ?? "");
      setFechaTermino(initialContract.fecha_termino ?? "");
      setPeriodoEstimacion(initialContract.periodo_estimacion ?? "quincenal");
      setNotas(initialContract.notas ?? "");
      setTienePrevias(Boolean(initialContract.tiene_estimaciones_previas));
      setPreviasCount(initialContract.estimaciones_previas_count ?? 0);
      setEstimadoPrevio(initialContract.estimado_previo_sin_iva ?? 0);
      setAmortizadoPrevio(initialContract.anticipo_previo_amortizado ?? 0);
      setFgPrevio(initialContract.fg_previo_retenido ?? 0);
      setPagadoPrevio(initialContract.pagado_previo_con_iva ?? 0);
    } else {
      setTipoDocumento("contrato");
      setNumeroContrato("");
      setProveedorId("");
      setNombre("");
      setCgId("");
      setShowNewCg(false);
      setNewCgName("");
      setPartidaId("");
      setMonto(0);
      setIvaTipo("16");
      setAnticipoMonto(0);
      setAnticipoPct(0);
      setFgPct(5);
      setRetencionIvaPct(0);
      setRetencionIsrPct(0);
      setShowRetenciones(false);
      setFechaInicio("");
      setFechaTermino("");
      setPeriodoEstimacion("quincenal");
      setNotas("");
      setTienePrevias(false);
      setPreviasCount(0);
      setEstimadoPrevio(0);
      setAmortizadoPrevio(0);
      setFgPrevio(0);
      setPagadoPrevio(0);
    }
    setPresupuestoFile(null);
    setContratoFile(null);
    setCatalogoFile(null);
  }, [open, initialContract]);

  const partidas = useMemo(() => {
    if (!allPartidas) return [];
    const seen = new Set<string>();
    return allPartidas
      .filter((p) => {
        if (seen.has(p.nombre)) return false;
        seen.add(p.nombre);
        return true;
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [allPartidas]);

  const activeProviders = useMemo(
    () => (providers ?? []).filter((p) => !p.archived_at),
    [providers],
  );

  const selectedPartida = useMemo(
    () => partidas.find((p) => p._id === partidaId) ?? null,
    [partidas, partidaId],
  );

  const selectedSummaryRow = useMemo(() => {
    if (!initialContract?._id || !contractsSummary) return null;
    return contractsSummary.contracts.find((c) => c._id === initialContract._id) ?? null;
  }, [initialContract?._id, contractsSummary]);

  const hasLinkedActivity = Boolean(
    selectedSummaryRow &&
      (selectedSummaryRow.estimacionesCount > 0 ||
        selectedSummaryRow.summary.pagadoSistemaConIva > 0),
  );

  const otherContractsTotalOnPartida = useMemo(() => {
    if (!partidaId || !contractsSummary) return 0;
    return contractsSummary.contracts
      .filter((c) => c.partida_id === partidaId && c._id !== initialContract?._id)
      .reduce((sum, c) => sum + c.summary.montoVigente, 0);
  }, [partidaId, contractsSummary, initialContract?._id]);

  const ivaPct = resolveIvaPercentage(ivaTipo);
  const totalConIva = roundMoney(monto * (1 + ivaPct / 100));
  const effectiveAnticipoPct =
    monto > 0 && anticipoMonto > 0 ? (anticipoMonto / monto) * 100 : anticipoPct;
  const anticipoPorAmortizarPreview = roundMoney(
    Math.max(0, anticipoMonto - (tienePrevias ? amortizadoPrevio : 0)),
  );
  const porEstimarPreview = roundMoney(
    monto - (tienePrevias ? estimadoPrevio : 0),
  );
  const pctEstimadoPreview =
    monto > 0 && tienePrevias ? roundMoney((estimadoPrevio / monto) * 100) : 0;

  const handleMontoChange = (nextMonto: number) => {
    setMonto(nextMonto);
    if (anticipoPct > 0) {
      setAnticipoMonto(roundMoney((nextMonto * anticipoPct) / 100));
    }
  };

  const handleAnticipoMontoChange = (nextAnticipo: number) => {
    setAnticipoMonto(nextAnticipo);
    setAnticipoPct(monto > 0 ? roundMoney((nextAnticipo / monto) * 100) : 0);
  };

  const handleAnticipoPctChange = (raw: string) => {
    const num = Number.parseFloat(raw);
    const pct = Number.isFinite(num) ? Math.min(100, Math.max(0, num)) : 0;
    setAnticipoPct(pct);
    setAnticipoMonto(roundMoney((monto * pct) / 100));
  };

  const handleSubmit = async () => {
    const effectiveName =
      nombre.trim() ||
      activeProviders.find((p) => p._id === proveedorId)?.razon_social ||
      "";
    if (!effectiveName) {
      toast.error("Selecciona un contratista o ingresa su nombre.");
      return;
    }
    if (!partidaId) {
      toast.error("Vincula el contrato a una partida del presupuesto.");
      return;
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      toast.error("Ingresa un monto contratado sin IVA mayor a cero.");
      return;
    }
    if (anticipoMonto > monto + 0.01) {
      toast.error("El anticipo no puede ser mayor al monto contratado.");
      return;
    }
    if (fechaInicio && fechaTermino && fechaInicio > fechaTermino) {
      toast.error("La fecha de término no puede ser anterior a la de inicio.");
      return;
    }

    setIsSaving(true);
    try {
      let resolvedCgId = cgId || undefined;
      if (showNewCg && newCgName.trim()) {
        resolvedCgId = await createCg({
          proyecto: proyectoId,
          nombre: newCgName.trim(),
        });
      }

      const payload = {
        nombre: effectiveName,
        proveedor_id: proveedorId || undefined,
        contratista_general_id: resolvedCgId,
        tipo_documento: tipoDocumento,
        numero_contrato: numeroContrato.trim() || undefined,
        partida_id: partidaId as Id<"partidas">,
        partida_nombre: selectedPartida?.nombre,
        monto,
        iva_tipo: ivaTipo,
        iva_porcentaje: ivaPct,
        anticipo_porcentaje: roundMoney(effectiveAnticipoPct),
        anticipo_monto: roundMoney(anticipoMonto),
        fondo_garantia_porcentaje: fgPct,
        retencion_iva_porcentaje: showRetenciones ? retencionIvaPct : 0,
        retencion_isr_porcentaje: showRetenciones ? retencionIsrPct : 0,
        fecha_inicio: fechaInicio,
        fecha_termino: fechaTermino,
        periodo_estimacion: periodoEstimacion,
        notas: notas.trim(),
        tiene_estimaciones_previas: tienePrevias,
        estimaciones_previas_count: tienePrevias ? previasCount : 0,
        estimado_previo_sin_iva: tienePrevias ? estimadoPrevio : 0,
        anticipo_previo_amortizado: tienePrevias ? amortizadoPrevio : 0,
        fg_previo_retenido: tienePrevias ? fgPrevio : 0,
        pagado_previo_con_iva: tienePrevias ? pagadoPrevio : 0,
      };

      let contractId: Id<"subcontratistas">;
      if (isEdit && initialContract) {
        await updateSub({ id: initialContract._id, ...payload });
        contractId = initialContract._id;
      } else {
        contractId = await createSub({
          proyecto: proyectoId,
          ...payload,
          status_manual: "activo",
        });
      }

      const uploads: Array<{
        file: File | null;
        attach: (args: {
          id: Id<"subcontratistas">;
          storage_id: Id<"_storage">;
          nombre: string;
          size: number;
          type: string;
        }) => Promise<unknown>;
      }> = [
        { file: presupuestoFile, attach: (a) => attachPresupuesto(a) },
        { file: contratoFile, attach: (a) => attachContrato(a) },
        { file: catalogoFile, attach: (a) => attachCatalogo(a) },
      ];

      for (const item of uploads) {
        if (!item.file) continue;
        const { storageId, contentType } = await uploadFileToConvexStorage(
          item.file,
          () => generateUploadUrl({ id: contractId }),
          DOCUMENT_UPLOAD_RULE,
        );
        await item.attach({
          id: contractId,
          storage_id: storageId,
          nombre: item.file.name,
          size: item.file.size,
          type: contentType,
        });
      }

      toast.success(isEdit ? "Contrato actualizado" : "Contrato registrado");
      onSaved?.(contractId);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo guardar el contrato.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const budgetTotal = selectedPartida?.presupuesto_aprobado ?? 0;
  const contractedInPartida = roundMoney(otherContractsTotalOnPartida + monto);
  const budgetDiff = roundMoney(budgetTotal - contractedInPartida);

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
        <SheetContent data-square-modal=""
          className="flex w-full max-w-2xl flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-2xl"
        >
          <SheetHeader className="border-b border-border px-6 py-4 pr-12 text-left">
            <SheetTitle className="text-lg font-medium text-foreground">
              {isEdit ? "Editar contrato" : "Nuevo contrato"}
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              {projectName ? `${projectName} — Presupuestos y contratos` : "Formalización de contrato con contratista"}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-left">
            {/* Tipo de documento */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTipoDocumento("contrato")}
                className={cn(
                  "h-10 rounded-none border text-sm",
                  tipoDocumento === "contrato"
                    ? "border-success-border bg-success-muted text-success font-medium"
                    : "border-border bg-muted/40 text-muted-foreground",
                )}
              >
                {tipoDocumento === "contrato" && <Check className="mr-1.5 h-4 w-4" />}
                Contrato
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTipoDocumento("orden_trabajo")}
                className={cn(
                  "h-10 rounded-none border text-sm",
                  tipoDocumento === "orden_trabajo"
                    ? "border-success-border bg-success-muted text-success font-medium"
                    : "border-border bg-muted/40 text-muted-foreground",
                )}
              >
                {tipoDocumento === "orden_trabajo" && <Check className="mr-1.5 h-4 w-4" />}
                Orden de trabajo (OT)
              </Button>
            </div>

            {/* 1. Contratista */}
            <section className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                1 · Contratista
              </p>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Proveedor / Contratista</Label>
                  <Popover open={providerSearchOpen} onOpenChange={setProviderSearchOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        className="h-10 w-full justify-between rounded-none font-normal"
                      >
                        <span className="truncate">
                          {activeProviders.find((p) => p._id === proveedorId)?.razon_social ||
                            (nombre || "Seleccionar contratista")}
                        </span>
                        <Search className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent data-square-modal=""
                      className="w-[340px] rounded-none p-0"
                      align="start"
                    >
                      <Command>
                        <CommandInput placeholder="Buscar contratista..." />
                        <CommandList>
                          <CommandEmpty>No se encontraron proveedores.</CommandEmpty>
                          <CommandGroup>
                            {activeProviders.map((prov) => (
                              <CommandItem
                                key={prov._id}
                                value={`${prov.razon_social} ${prov.rfc || ""}`}
                                onSelect={() => {
                                  setProveedorId(prov._id);
                                  setNombre(prov.razon_social);
                                  setProviderSearchOpen(false);
                                }}
                              >
                                <Check
                                  className={cn(
                                    "mr-2 h-4 w-4",
                                    proveedorId === prov._id ? "opacity-100" : "opacity-0",
                                  )}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-sm">{prov.razon_social}</p>
                                  {prov.rfc && (
                                    <p className="text-xs text-muted-foreground">{prov.rfc}</p>
                                  )}
                                </div>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>

                {canManageProviders && (
                  <div className="flex items-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setProviderDialogOpen(true)}
                      className="h-10 rounded-none"
                    >
                      <Plus className="mr-1 h-4 w-4" />
                      Nuevo
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="contract-display-name" className="text-xs text-muted-foreground">
                    Nombre en contrato
                  </Label>
                  <Input
                    id="contract-display-name"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Nombre o razón social"
                    className="h-10 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="contract-code" className="text-xs text-muted-foreground">
                    Clave / Folio (opcional)
                  </Label>
                  <Input
                    id="contract-code"
                    value={numeroContrato}
                    onChange={(e) => setNumeroContrato(e.target.value)}
                    placeholder={tipoDocumento === "orden_trabajo" ? "Auto (ej. OT-01)" : "Auto (ej. CTO-01)"}
                    className="h-10 rounded-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Contratista general (opcional · IMSS/SIROC)
                </Label>
                {!showNewCg ? (
                  <div className="flex gap-2">
                    <Select
                      value={cgId || "none"}
                      onValueChange={(val) =>
                        setCgId(val === "none" ? "" : (val as Id<"contratistas_generales">))
                      }
                    >
                      <SelectTrigger className="h-10 rounded-none">
                        <SelectValue placeholder="Sin contratista general" />
                      </SelectTrigger>
                      <SelectContent data-square-modal="" className="rounded-none">
                        <SelectItem value="none">Sin contratista general</SelectItem>
                        {(cgs ?? []).map((cg) => (
                          <SelectItem key={cg._id} value={cg._id}>
                            {cg.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowNewCg(true)}
                      className="h-10 shrink-0 rounded-none"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      value={newCgName}
                      onChange={(e) => setNewCgName(e.target.value)}
                      placeholder="Nombre del contratista general"
                      className="h-10 rounded-none"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setShowNewCg(false);
                        setNewCgName("");
                      }}
                      className="h-10 rounded-none"
                    >
                      Cancelar
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* 2. Alcance */}
            <section className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                2 · Alcance y presupuesto
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Partida *</Label>
                  <Select
                    disabled={isEdit && hasLinkedActivity}
                    value={partidaId || ""}
                    onValueChange={(val) => setPartidaId(val as Id<"partidas">)}
                  >
                    <SelectTrigger className="h-10 rounded-none">
                      <SelectValue placeholder="Seleccionar partida" />
                    </SelectTrigger>
                    <SelectContent data-square-modal="" className="rounded-none">
                      {partidas.map((p) => (
                        <SelectItem key={p._id} value={p._id}>
                          {p.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isEdit && hasLinkedActivity && (
                    <p className="text-2xs text-muted-foreground">
                      No modificable con estimaciones o pagos vinculados.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Presupuesto ligado (archivo)</Label>
                  <label className="flex h-10 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {presupuestoFile?.name ||
                        initialContract?.presupuesto_nombre ||
                        "Subir presupuesto (PDF / Excel)"}
                    </span>
                    <input
                      type="file"
                      className="sr-only"
                      accept={DOCUMENT_UPLOAD_RULE.accept}
                      onChange={(e) => setPresupuestoFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </div>

              {selectedPartida && (
                <div
                  className={cn(
                    "border px-3 py-2 text-xs",
                    budgetTotal > 0 && budgetDiff < 0
                      ? "border-warning-border bg-warning-muted text-warning"
                      : "border-border bg-muted/40 text-muted-foreground",
                  )}
                >
                  Presupuesto de la partida:{" "}
                  <strong className="text-foreground tabular-nums">
                    {formatCurrency(budgetTotal)}
                  </strong>
                  {" · "}contratado en partida{" "}
                  <strong className="text-foreground tabular-nums">
                    {formatCurrency(contractedInPartida)}
                  </strong>
                  {budgetTotal > 0 && (
                    <>
                      {" · "}
                      {budgetDiff >= 0 ? (
                        <span className="text-success font-medium tabular-nums">
                          Ahorro {formatCurrency(budgetDiff)}
                        </span>
                      ) : (
                        <span className="text-warning font-medium tabular-nums">
                          Excedente {formatCurrency(Math.abs(budgetDiff))}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            {/* 3. Montos */}
            <section className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                3 · Montos e IVA
              </p>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Monto contratado sin IVA *
                  </Label>
                  <MoneyInput
                    value={monto}
                    onChange={handleMontoChange}
                    className="h-10 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Estatus de IVA</Label>
                  <div className="grid grid-cols-3 border border-border">
                    {(
                      [
                        { id: "16", label: "16%" },
                        { id: "8", label: "8% frontera" },
                        { id: "exento", label: "Exento" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIvaTipo(opt.id)}
                        className={cn(
                          "h-10 px-3 text-xs transition-colors",
                          ivaTipo === opt.id
                            ? "bg-inverse text-on-color font-medium"
                            : "bg-card text-muted-foreground hover:bg-muted",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-b border-border pb-2 text-xs">
                <span className="text-muted-foreground">Total contratado con IVA</span>
                <span className="text-sm font-medium text-foreground tabular-nums">
                  {formatCurrency(totalConIva)}
                </span>
              </div>
            </section>

            {/* 4. Condiciones de pago */}
            <section className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                4 · Condiciones de pago
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Anticipo sin IVA ($)</Label>
                  <MoneyInput
                    value={anticipoMonto}
                    onChange={handleAnticipoMontoChange}
                    className="h-10 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">% Anticipo / Amort.</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={anticipoPct}
                      onChange={(e) => handleAnticipoPctChange(e.target.value)}
                      className="h-10 rounded-none pr-8 tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      %
                    </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Fondo de garantía (%)</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={fgPct}
                      onChange={(e) => {
                        const v = Number.parseFloat(e.target.value);
                        setFgPct(Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0);
                      }}
                      className="h-10 rounded-none pr-8 tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      %
                    </span>
                  </div>
                </div>
              </div>

              <div className="border border-border bg-muted/30 p-3">
                <button
                  type="button"
                  onClick={() => setShowRetenciones((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-foreground"
                >
                  <span>Retenciones fiscales (opcional por régimen del contratista)</span>
                  {showRetenciones ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
                {showRetenciones && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Retención de IVA (%)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        value={retencionIvaPct}
                        onChange={(e) =>
                          setRetencionIvaPct(Math.max(0, Number.parseFloat(e.target.value) || 0))
                        }
                        className="h-9 rounded-none tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Retención de ISR (%)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        value={retencionIsrPct}
                        onChange={(e) =>
                          setRetencionIsrPct(Math.max(0, Number.parseFloat(e.target.value) || 0))
                        }
                        className="h-9 rounded-none tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 5. Vigencia y documentos */}
            <section className="space-y-3 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                5 · Vigencia y documentos
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Fecha inicio</Label>
                  <Input
                    type="date"
                    value={fechaInicio}
                    onChange={(e) => setFechaInicio(e.target.value)}
                    className="h-10 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Fecha término</Label>
                  <Input
                    type="date"
                    value={fechaTermino}
                    onChange={(e) => setFechaTermino(e.target.value)}
                    className="h-10 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Período de estimación</Label>
                  <Select
                    value={periodoEstimacion}
                    onValueChange={(v) => setPeriodoEstimacion(v as PeriodoEstimacion)}
                  >
                    <SelectTrigger className="h-10 rounded-none">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent data-square-modal="" className="rounded-none">
                      <SelectItem value="semanal">Semanal</SelectItem>
                      <SelectItem value="quincenal">Quincenal</SelectItem>
                      <SelectItem value="mensual">Mensual</SelectItem>
                      <SelectItem value="por_avance">Por avance</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex h-11 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {contratoFile?.name ||
                      initialContract?.contrato_nombre ||
                      "Contrato firmado (PDF)"}
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    accept={DOCUMENT_UPLOAD_RULE.accept}
                    onChange={(e) => setContratoFile(e.target.files?.[0] ?? null)}
                  />
                </label>

                <label className="flex h-11 cursor-pointer items-center gap-2 border border-dashed border-border-strong px-3 text-xs text-muted-foreground hover:border-foreground">
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {catalogoFile?.name ||
                      initialContract?.catalogo_nombre ||
                      "Catálogo conceptos (Excel · Fase 2)"}
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    accept=".xls,.xlsx,.csv,.pdf"
                    onChange={(e) => setCatalogoFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </section>

            {/* 6. Contrato en curso (Carga inicial) */}
            <section className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  6 · Contrato en curso (carga inicial)
                </p>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                  <Checkbox
                    checked={tienePrevias}
                    onCheckedChange={(checked) => setTienePrevias(Boolean(checked))}
                  />
                  Ya tiene estimaciones previas
                </label>
              </div>

              {tienePrevias && (
                <div className="space-y-3 border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">
                    Carga inicial para continuar la numeración y acumulados de una obra ya iniciada.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Estimaciones previas (#)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={previasCount}
                        onChange={(e) =>
                          setPreviasCount(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                        }
                        className="h-9 rounded-none tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Acumulado estimado sin IVA
                      </Label>
                      <MoneyInput
                        value={estimadoPrevio}
                        onChange={setEstimadoPrevio}
                        className="h-9 rounded-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Anticipo ya amortizado
                      </Label>
                      <MoneyInput
                        value={amortizadoPrevio}
                        onChange={setAmortizadoPrevio}
                        className="h-9 rounded-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Fondo de garantía retenido
                      </Label>
                      <MoneyInput
                        value={fgPrevio}
                        onChange={setFgPrevio}
                        className="h-9 rounded-none"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">
                        Pagado previo con IVA (opcional)
                      </Label>
                      <MoneyInput
                        value={pagadoPrevio}
                        onChange={setPagadoPrevio}
                        className="h-9 rounded-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 bg-inverse p-3 text-on-color">
                <div>
                  <p className="text-2xs opacity-80">Contratado</p>
                  <p className="text-sm font-medium tabular-nums">{formatCurrency(monto)}</p>
                </div>
                <div>
                  <p className="text-2xs opacity-80">Anticipo por amortizar</p>
                  <p className="text-sm font-medium tabular-nums">
                    {formatCurrency(anticipoPorAmortizarPreview)}
                  </p>
                </div>
                <div>
                  <p className="text-2xs opacity-80">
                    Por estimar ({pctEstimadoPreview.toFixed(1)}% est.)
                  </p>
                  <p className="text-sm font-medium tabular-nums">
                    {formatCurrency(porEstimarPreview)}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Notas / observaciones</Label>
                <Textarea
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Alcance, exclusiones o condiciones especiales..."
                  className="min-h-16 rounded-none"
                />
              </div>
            </section>
          </div>

          <SheetFooter className="border-t border-border px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
              className="rounded-none"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isSaving}
              className="rounded-none"
            >
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? "Guardar cambios" : "Guardar contrato"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <ProviderFormDialog
        open={providerDialogOpen}
        onOpenChange={setProviderDialogOpen}
        onSaved={(newId) => {
          setProveedorId(newId);
        }}
      />
    </>
  );
}
