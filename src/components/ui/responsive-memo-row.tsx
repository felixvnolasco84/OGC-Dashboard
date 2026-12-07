import * as React from "react";
import { cn } from "@/lib/utils";

const ResponsiveRowExpandedContext = React.createContext(false);

interface ResponsiveRecordRowProps
  extends React.HTMLAttributes<HTMLTableRowElement> {
  colSpan: number;
  hasExtra?: boolean;
  rowRef?: React.Ref<HTMLTableRowElement>;
  dataIndex?: number;
}

export function ResponsiveRecordRow({
  children,
  className,
  colSpan,
  hasExtra = false,
  rowRef,
  dataIndex,
  id,
  role,
  ...rest
}: ResponsiveRecordRowProps) {
  const [expanded, setExpanded] = React.useState(false);
  const generatedId = React.useId();
  const detailId = id ?? generatedId;

  return (
    <tr
      ref={rowRef}
      data-index={dataIndex}
      id={detailId}
      role={role ?? "row"}
      className={cn("responsive-record", className)}
      {...rest}
    >
      <ResponsiveRowExpandedContext.Provider value={expanded}>
        {children}
      </ResponsiveRowExpandedContext.Provider>
      {hasExtra && (
        <td className="responsive-record-toggle" colSpan={colSpan}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={detailId}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              setExpanded((value) => !value);
            }}
            className="min-h-11 w-full border-t border-border px-4 py-2 text-left text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {expanded ? "Ocultar detalle" : "Ver detalle completo"}
          </button>
        </td>
      )}
    </tr>
  );
}

interface ResponsiveCellProps
  extends React.TdHTMLAttributes<HTMLTableCellElement> {
  label: string;
  summary?: boolean;
}

export function ResponsiveCell({
  label,
  summary = true,
  className,
  children,
  role,
  ...rest
}: ResponsiveCellProps) {
  const expanded = React.useContext(ResponsiveRowExpandedContext);

  return (
    <td
      role={role ?? "cell"}
      className={cn(
        className,
        "responsive-record-cell",
        !summary && !expanded && "responsive-record-extra",
      )}
      {...rest}
    >
      <span className="responsive-record-label">{label}</span>
      <div className="responsive-record-value">{children}</div>
    </td>
  );
}

export function VirtualTableSpacerRow({
  height,
  colSpan,
}: {
  height: number;
  colSpan: number;
}) {
  if (height <= 0) return null;
  return (
    <tr
      aria-hidden="true"
      role="presentation"
      style={{ border: 0, background: "transparent", padding: 0 }}
    >
      <td colSpan={colSpan} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );
}
