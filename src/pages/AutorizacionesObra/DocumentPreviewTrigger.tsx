import { useState, type ReactNode } from "react";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";

export function InlinePreviewButton({
  items,
  initialIndex = 0,
  className,
  children,
}: {
  items: PreviewDocumentItem[];
  initialIndex?: number;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const target = items[initialIndex];
  if (!target?.url) {
    return <span className={className}>{children}</span>;
  }

  return (
    <>
      <button
        type="button"
        data-viewer-readonly-allow="true"
        onClick={() => setOpen(true)}
        className={className}
      >
        {children}
      </button>
      <DocumentPreviewDialog
        open={open}
        onOpenChange={setOpen}
        items={items}
        initialIndex={initialIndex}
      />
    </>
  );
}
