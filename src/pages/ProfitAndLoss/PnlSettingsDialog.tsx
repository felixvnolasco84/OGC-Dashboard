import type { ReactNode } from "react";
import { CalendarDays, Percent, RefreshCcw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { parsePositiveNumber } from "./pnlCalculations";
import { MONTH_LABELS, type TaxSettings } from "./pnlTypes";

export function SettingField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

function SettingsGroup({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-4 border border-border bg-card p-4", className)}>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-muted/40 text-foreground">
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-sm text-foreground">{title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

export function PnlSettingsDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  periodLabel,
  periodYear,
  cutoffMonth,
  usdToMxn,
  eurToMxn,
  taxSettings,
  onPeriodYearChange,
  onCutoffMonthChange,
  onUsdToMxnChange,
  onEurToMxnChange,
  onTaxSettingChange,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  periodLabel: string;
  periodYear: number;
  cutoffMonth: number;
  usdToMxn: number;
  eurToMxn: number;
  taxSettings: TaxSettings;
  onPeriodYearChange: (value: number) => void;
  onCutoffMonthChange: (value: number) => void;
  onUsdToMxnChange: (value: number) => void;
  onEurToMxnChange: (value: number) => void;
  onTaxSettingChange: (key: keyof TaxSettings, value: number) => void;
  onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="text-2xl font-normal">Configuracion P&L</DialogTitle>
          <DialogDescription>
            Ajusta periodo, conversion de moneda e impuestos aplicados al estado de
            resultados.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
          <div className="flex flex-col justify-between border border-border bg-muted/40 p-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-foreground">
                <Settings2 className="h-4 w-4" />
                Supuestos activos
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                Los cambios se reflejan inmediatamente en las metricas y tablas.
              </p>
            </div>
            <div className="mt-5 space-y-3">
              <div>
                <p className="text-xs text-muted-foreground">Periodo activo</p>
                <p className="text-base text-foreground">{periodLabel}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={onReset}
                className="h-9 w-full justify-center bg-card text-foreground"
              >
                <RefreshCcw className="h-4 w-4" />
                Restablecer
              </Button>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3">
            <SettingsGroup
              icon={<CalendarDays className="h-4 w-4" />}
              title="Periodo"
              description="Define el acumulado YTD y el mes resaltado."
            >
              <div className="grid grid-cols-2 gap-3">
                <SettingField label="Anio" htmlFor="pnl-period-year">
                  <Input
                    id="pnl-period-year"
                    type="number"
                    value={periodYear}
                    min={2020}
                    max={2100}
                    onChange={(event) =>
                      onPeriodYearChange(
                        Math.trunc(parsePositiveNumber(event.target.value, periodYear)),
                      )
                    }
                  />
                </SettingField>
                <SettingField label="Corte" htmlFor="pnl-cutoff-month">
                  <Select
                    value={String(cutoffMonth)}
                    onValueChange={(value) => onCutoffMonthChange(Number(value))}
                  >
                    <SelectTrigger id="pnl-cutoff-month">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTH_LABELS.map((month, index) => (
                        <SelectItem key={month} value={String(index + 1)}>
                          {month}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingField>
              </div>
            </SettingsGroup>

            <SettingsGroup
              icon={<span className="text-sm leading-none">$</span>}
              title="Conversion"
              description="Tipo de cambio para movimientos no MXN."
            >
              <div className="grid grid-cols-2 gap-3">
                <SettingField label="USD/MXN" htmlFor="pnl-usd-rate">
                  <Input
                    id="pnl-usd-rate"
                    type="number"
                    inputMode="decimal"
                    value={usdToMxn}
                    min={0}
                    step="0.01"
                    onChange={(event) =>
                      onUsdToMxnChange(parsePositiveNumber(event.target.value, usdToMxn))
                    }
                  />
                </SettingField>
                <SettingField label="EUR/MXN" htmlFor="pnl-eur-rate">
                  <Input
                    id="pnl-eur-rate"
                    type="number"
                    inputMode="decimal"
                    value={eurToMxn}
                    min={0}
                    step="0.01"
                    onChange={(event) =>
                      onEurToMxnChange(parsePositiveNumber(event.target.value, eurToMxn))
                    }
                  />
                </SettingField>
              </div>
            </SettingsGroup>

            <SettingsGroup
              icon={<Percent className="h-4 w-4" />}
              title="Impuestos"
              description="Los porcentajes se guardan en este navegador. SIROC e IVA/retenciones muestran los movimientos cargados."
            >
              <div className="grid grid-cols-2 gap-3">
                <SettingField label="ISR" htmlFor="pnl-isr">
                  <Input
                    id="pnl-isr"
                    type="number"
                    inputMode="decimal"
                    value={taxSettings.isr}
                    min={0}
                    step="0.1"
                    onChange={(event) =>
                      onTaxSettingChange("isr", event.target.valueAsNumber)
                    }
                  />
                </SettingField>
                <SettingField label="PTU" htmlFor="pnl-ptu">
                  <Input
                    id="pnl-ptu"
                    type="number"
                    inputMode="decimal"
                    value={taxSettings.ptu}
                    min={0}
                    step="0.1"
                    onChange={(event) =>
                      onTaxSettingChange("ptu", event.target.valueAsNumber)
                    }
                  />
                </SettingField>
              </div>
            </SettingsGroup>
          </div>
        </div>

        <DialogFooter className="gap-3 border-t pt-4">
          <DialogClose asChild>
            <Button type="button" className="h-10">
              Listo
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
