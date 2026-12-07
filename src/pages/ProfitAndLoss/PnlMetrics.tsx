import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function PnlMetricsGrid({
  children,
  columns = 4,
}: {
  children: ReactNode;
  columns?: 3 | 4;
}) {
  return (
    <div
      className={cn(
        "grid w-full min-w-0 grid-cols-1 gap-6 py-4 sm:grid-cols-2 sm:py-6",
        columns === 3 ? "lg:grid-cols-3 lg:gap-x-8" : "xl:grid-cols-4 xl:gap-x-8",
      )}
    >
      {children}
    </div>
  );
}

export function PnlMetricCard({
  label,
  value,
  badge,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  badge: string;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0 space-y-2 text-left">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p
        className={cn(
          "break-words text-3xl tabular-nums text-foreground lg:text-4xl",
          valueClassName,
        )}
      >
        {value}
      </p>
      <Badge
        variant="secondary"
        className="text-2xs font-normal py-1.5 leading-none text-muted-foreground rounded-xl border-border-strong"
      >
        {badge}
      </Badge>
    </div>
  );
}
