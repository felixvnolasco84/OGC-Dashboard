import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ViewModeOption<T extends string> {
    id: T;
    label: string;
    icon?: LucideIcon;
}

export function ViewModeToggle<T extends string>({
    value,
    onChange,
    options,
    ariaLabel,
    size = "default",
    className,
}: {
    value: T;
    onChange: (value: T) => void;
    options: readonly ViewModeOption<T>[];
    ariaLabel: string;
    size?: "default" | "compact";
    className?: string;
}) {
    return (
        <div
            role="group"
            aria-label={ariaLabel}
            data-viewer-readonly-allow="true"
            className={cn(
                "flex w-fit max-w-full flex-wrap border border-border-strong bg-card",
                size === "compact" ? "min-h-9" : "min-h-12",
                className,
            )}
        >
            {options.map((option, index) => {
                const Icon = option.icon;
                const active = value === option.id;
                return (
                    <Button
                        key={option.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-pressed={active}
                        onClick={() => onChange(option.id)}
                        className={cn(
                            "rounded-none px-3 font-normal",
                            size === "compact" ? "h-9 text-xs" : "h-12 text-sm",
                            index > 0 && "border-l border-border-strong",
                            active ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        <span>{option.label}</span>
                    </Button>
                );
            })}
        </div>
    );
}
