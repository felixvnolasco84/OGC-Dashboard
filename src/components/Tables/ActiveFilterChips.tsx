import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ActiveFilterChip {
    id: string;
    label: string;
    onRemove?: () => void;
}

export function ActiveFilterChips({
    chips,
    onClearAll,
    clearLabel = "Limpiar filtros",
    className,
}: {
    chips: ActiveFilterChip[];
    onClearAll?: () => void;
    clearLabel?: string;
    className?: string;
}) {
    if (chips.length === 0) return null;

    const hasRemovable = chips.some((chip) => Boolean(chip.onRemove));

    return (
        <div
            aria-label="Filtros activos"
            data-viewer-readonly-allow="true"
            className={cn("flex flex-wrap items-center gap-2", className)}
        >
            {chips.map((chip) =>
                chip.onRemove ? (
                    <Button
                        key={chip.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={chip.onRemove}
                        aria-label={`Quitar filtro ${chip.label}`}
                        title={chip.label}
                        className="h-auto min-h-8 max-w-full gap-1.5 rounded-none bg-card px-2.5 py-1.5 text-xs font-normal shadow-none"
                    >
                        <span className="min-w-0 truncate">{chip.label}</span>
                        <X aria-hidden="true" className="h-3 w-3 shrink-0" />
                    </Button>
                ) : (
                    <span
                        key={chip.id}
                        className="max-w-full break-words border border-border bg-muted px-2.5 py-1.5 text-xs text-muted-foreground"
                    >
                        {chip.label}
                    </span>
                ),
            )}
            {onClearAll && hasRemovable && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onClearAll}
                    className="h-8 rounded-none px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
                >
                    {clearLabel}
                </Button>
            )}
        </div>
    );
}
