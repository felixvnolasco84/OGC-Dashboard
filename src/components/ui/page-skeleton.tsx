import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

interface PageSkeletonProps {
  variant?: "page" | "table" | "cards" | "inline";
  rows?: number;
  label?: string;
  className?: string;
}

export function PageSkeleton({
  variant = "page",
  rows = 5,
  label = "Cargando...",
  className,
}: PageSkeletonProps) {
  if (variant === "inline") {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className={cn("space-y-3 py-4", className)}
      >
        <span className="sr-only">{label}</span>
        {Array.from({ length: Math.max(2, Math.min(rows, 4)) }, (_, idx) => (
          <Skeleton key={idx} className="h-10 w-full rounded-none" />
        ))}
      </div>
    );
  }

  if (variant === "cards") {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className={cn("space-y-6 px-4 py-8 sm:px-6 lg:px-12", className)}
      >
        <span className="sr-only">{label}</span>
        <Skeleton className="h-8 w-56 rounded-none" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, idx) => (
            <Skeleton key={idx} className="h-24 w-full rounded-none" />
          ))}
        </div>
        <div className="space-y-3">
          {Array.from({ length: rows }, (_, idx) => (
            <Skeleton key={idx} className="h-16 w-full rounded-none" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn("min-h-[60vh] bg-card px-4 py-8 sm:px-6 lg:px-12", className)}
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-7 w-48 rounded-none" />
            <Skeleton className="h-4 w-72 rounded-none" />
          </div>
          <Skeleton className="h-10 w-36 rounded-none" />
        </div>
        <div className="border border-border bg-background p-4 space-y-3">
          {Array.from({ length: rows }, (_, idx) => (
            <Skeleton key={idx} className="h-11 w-full rounded-none" />
          ))}
        </div>
      </div>
    </div>
  );
}
