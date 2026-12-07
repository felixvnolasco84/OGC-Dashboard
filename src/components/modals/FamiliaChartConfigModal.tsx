import { useState, useEffect } from "react";
import { useFamiliaChartConfigModal, FamiliaChartConfig } from "@/hooks/familia-chart-config-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { X, Check } from "lucide-react";

interface FamiliaChartConfigModalProps {
  onSave: (config: FamiliaChartConfig) => void;
}

function SelectionGroup({
  idPrefix,
  title,
  emptyLabel,
  items,
  selected,
  onToggle,
  chipClassName,
  chipRemoveClassName,
  checkedClassName,
}: {
  idPrefix: string;
  title: string;
  emptyLabel: string;
  items: string[];
  selected: string[];
  onToggle: (value: string) => void;
  chipClassName: string;
  chipRemoveClassName: string;
  checkedClassName: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium leading-none">{title}</p>
      <div className="border border-border rounded-none p-4 max-h-48 overflow-y-auto bg-background">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          <div className="space-y-2">
            {items.map((item, idx) => {
              const checked = selected.includes(item);
              const inputId = `${idPrefix}-${idx}`;
              return (
                <label
                  key={item}
                  htmlFor={inputId}
                  className="flex items-center gap-2 cursor-pointer hover:bg-muted p-2 rounded-none"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(item)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`w-5 h-5 border-2 rounded-none flex items-center justify-center transition-colors ${
                      checked ? checkedClassName : "border-border-strong"
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 text-on-color" />}
                  </span>
                  <span className="text-sm">{item}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {selected.map((item) => (
            <span
              key={item}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-none ${chipClassName}`}
            >
              {item}
              <button
                type="button"
                aria-label={`Quitar ${item}`}
                onClick={() => onToggle(item)}
                className={chipRemoveClassName}
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FamiliaChartConfigModal({ onSave }: FamiliaChartConfigModalProps) {
  const { isOpen, config, availablePartidas, availableFamilias, availableSubPartidas, close } = useFamiliaChartConfigModal();
  
  const [localConfig, setLocalConfig] = useState<FamiliaChartConfig | null>(null);

  // Sync local config with modal config when modal opens
  useEffect(() => {
    if (config) {
      setLocalConfig({ ...config });
    }
  }, [config]);

  const handleSave = () => {
    if (localConfig) {
      onSave(localConfig);
      close();
    }
  };

  const toggleSelection = (
    type: "partidas" | "familias" | "sub_partidas",
    value: string
  ) => {
    if (!localConfig) return;

    const currentArray = localConfig[type];
    const newArray = currentArray.includes(value)
      ? currentArray.filter((v) => v !== value)
      : [...currentArray, value];

    setLocalConfig({
      ...localConfig,
      [type]: newArray,
    });
  };

  if (!localConfig) return null;

  return (
    <Dialog open={isOpen} onOpenChange={close}>
      <DialogContent data-square-modal="" className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configurar Gráfica</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Title Input */}
          <div className="space-y-2">
            <Label htmlFor="chart-title">Título de la Gráfica</Label>
            <Input
              id="chart-title"
              value={localConfig.title}
              onChange={(e) =>
                setLocalConfig({ ...localConfig, title: e.target.value })
              }
              placeholder="Ej: Gasto en Materiales"
            />
          </div>

          {/* Color Picker */}
          <div className="space-y-2">
            <Label htmlFor="chart-color">Color</Label>
            <div className="flex items-center gap-3">
              <input
                id="chart-color"
                type="color"
                value={localConfig.color}
                onChange={(e) =>
                  setLocalConfig({ ...localConfig, color: e.target.value })
                }
                className="h-10 w-20 rounded-none border border-border-strong cursor-pointer"
              />
              <span className="text-sm text-muted-foreground">{localConfig.color}</span>
            </div>
          </div>

          <SelectionGroup
            idPrefix="familia-chart-partida"
            title="Partidas (Nivel 1)"
            emptyLabel="No hay partidas disponibles"
            items={availablePartidas}
            selected={localConfig.partidas}
            onToggle={(v) => toggleSelection("partidas", v)}
            checkedClassName="bg-info border-info"
            chipClassName="bg-info-muted text-info"
            chipRemoveClassName="hover:text-foreground"
          />

          <SelectionGroup
            idPrefix="familia-chart-familia"
            title="Familias (Nivel 2)"
            emptyLabel="No hay familias disponibles"
            items={availableFamilias}
            selected={localConfig.familias}
            onToggle={(v) => toggleSelection("familias", v)}
            checkedClassName="bg-success border-success"
            chipClassName="bg-success-muted text-success"
            chipRemoveClassName="hover:text-foreground"
          />

          <SelectionGroup
            idPrefix="familia-chart-subpartida"
            title="Sub-Partidas (Nivel 3)"
            emptyLabel="No hay sub-partidas disponibles"
            items={availableSubPartidas}
            selected={localConfig.sub_partidas}
            onToggle={(v) => toggleSelection("sub_partidas", v)}
            checkedClassName="bg-foreground border-foreground"
            chipClassName="bg-secondary text-secondary-foreground"
            chipRemoveClassName="hover:text-foreground"
          />

          {/* Summary */}
          <div className="bg-info-muted border border-info-border rounded-none p-4">
            <p className="text-sm text-foreground font-medium mb-2">
              Resumen de Filtros
            </p>
            <div className="text-xs text-info space-y-1">
              <p>• Partidas seleccionadas: {localConfig.partidas.length || "Todas"}</p>
              <p>• Familias seleccionadas: {localConfig.familias.length || "Todas"}</p>
              <p>• Sub-partidas seleccionadas: {localConfig.sub_partidas.length || "Todas"}</p>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancelar
          </Button>
          <Button onClick={handleSave}>
            Guardar Configuración
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
