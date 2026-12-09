import { Columns3, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function TableColumnPicker<T extends string>({
    columns,
    isVisible,
    onToggle,
    onReset,
    hasOverrides = false,
    className,
}: {
    columns: readonly { id: T; label: string }[];
    isVisible: (id: T) => boolean;
    onToggle: (id: T) => void;
    onReset?: () => void;
    hasOverrides?: boolean;
    className?: string;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-viewer-readonly-allow="true"
                    className={cn("h-8 shrink-0 rounded-none", className)}
                >
                    <Columns3 className="mr-1 h-4 w-4" aria-hidden="true" />
                    Columnas
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                data-viewer-readonly-allow="true"
                className="w-56 rounded-none"
            >
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    Columnas adicionales
                </DropdownMenuLabel>
                {columns.map((column) => (
                    <DropdownMenuCheckboxItem
                        key={column.id}
                        className="rounded-none"
                        checked={isVisible(column.id)}
                        onCheckedChange={() => onToggle(column.id)}
                        onSelect={(event) => event.preventDefault()}
                    >
                        {column.label}
                    </DropdownMenuCheckboxItem>
                ))}
                {onReset && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="rounded-none text-xs"
                            disabled={!hasOverrides}
                            onSelect={(event) => {
                                event.preventDefault();
                                onReset();
                            }}
                        >
                            <RotateCcw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                            Restaurar columnas
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
