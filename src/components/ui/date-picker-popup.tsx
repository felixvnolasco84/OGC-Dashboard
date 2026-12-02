import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const shortViewport = "(max-height: 420px)";

export function DatePickerPopup({
  label,
  trigger,
  children,
}: {
  label: string;
  trigger: ReactElement;
  children: (close: () => void) => ReactNode;
}) {
  const [compact, setCompact] = useState(() => window.matchMedia(shortViewport).matches);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(shortViewport);
    const change = (event: MediaQueryListEvent) => {
      setCompact(event.matches);
      setOpen(false);
    };
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  // Calendar manages its own initial focus and arrow-key navigation.
  const focusCalendar = (event: Event) => event.preventDefault();
  const content = children(() => setOpen(false));

  if (compact) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent
          className="flex max-w-[18rem] flex-col gap-0 overflow-hidden border-border bg-card p-0"
          onOpenAutoFocus={focusCalendar}
        >
          <DialogHeader className="min-h-14 shrink-0 justify-center space-y-0 border-b border-border px-3 pr-14">
            <DialogTitle className="text-sm font-medium">{label}</DialogTitle>
            <DialogDescription className="sr-only">Usa las flechas para cambiar de día y Enter para seleccionar.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            <div className="mx-auto w-fit">{content}</div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        variant="calendar"
        align="start"
        aria-label={label}
        className="max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain border-border bg-card text-foreground shadow-xl"
        onOpenAutoFocus={focusCalendar}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
