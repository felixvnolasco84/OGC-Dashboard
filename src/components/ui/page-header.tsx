import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  size?: "default" | "compact";
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  size = "default",
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "responsive-header flex flex-wrap items-start justify-between gap-4",
        className
      )}
    >
      <div className="min-w-0 flex-1 text-left">
        {eyebrow && (
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {eyebrow}
          </p>
        )}
        <h1
          className={cn(
            "text-foreground [overflow-wrap:anywhere]",
            size === "compact"
              ? "text-xl font-medium leading-tight sm:text-2xl"
              : "text-2xl font-normal tracking-tight sm:text-3xl"
          )}
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}
