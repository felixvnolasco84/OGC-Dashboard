import { useEffect, useState, type ReactNode } from "react";
import { Button } from "./button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";

const compactAside = "(max-width:1279px)";

export function ResponsiveAside({ title, children }: { title: string; children: ReactNode }) {
  const [compact, setCompact] = useState(() => window.matchMedia(compactAside).matches);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(compactAside);
    const update = (event: MediaQueryListEvent) => {
      setCompact(event.matches);
      setOpen(false);
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (!compact) return <aside className="min-w-0 bg-card">{children}</aside>;
  return <div className="min-w-0 border-t border-border p-4">
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="min-h-11 w-full">{title}</Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col gap-0 overflow-hidden p-0">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-14">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="sr-only">Panel de revisión.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </SheetContent>
    </Sheet>
  </div>;
}
