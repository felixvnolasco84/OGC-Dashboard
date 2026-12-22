import { useState } from "react";
import { Link } from "react-router";
import {
  Camera,
  CheckSquare,
  ExternalLink,
  FileText,
  HelpCircle,
  Map,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { appRoutes } from "@/lib/deepLinks";
import type { Id } from "../../../convex/_generated/dataModel";
import type { PlanoAnnotationLinkItem, PlanoLinkTargetType } from "./planosTypes";

const TYPE_META: Record<
  PlanoLinkTargetType,
  { label: string; icon: typeof CheckSquare }
> = {
  tarea: { label: "Tarea", icon: CheckSquare },
  rfi: { label: "RFI", icon: HelpCircle },
  plano: { label: "Plano", icon: Map },
  documento: { label: "Documento", icon: FileText },
  foto: { label: "Foto", icon: Camera },
};

type AnnotationLinksPanelProps = {
  projectId: Id<"desarrollos">;
  links: PlanoAnnotationLinkItem[];
  canManageLink: (link: PlanoAnnotationLinkItem) => boolean;
  onUnlink: (linkId: Id<"plano_anotacion_vinculos">) => Promise<void>;
};

export default function AnnotationLinksPanel({
  projectId,
  links,
  canManageLink,
  onUnlink,
}: AnnotationLinksPanelProps) {
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; title: string } | null>(null);

  if (links.length === 0) return null;

  const handleRemove = async (link: PlanoAnnotationLinkItem) => {
    setRemovingId(link._id);
    try {
      await onUnlink(link._id);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-2.5 border-t border-border pt-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-foreground">
          Vínculos ({links.length})
        </h2>
      </div>

      <div className="space-y-2">
        {links.map((link) => {
          const meta = TYPE_META[link.target_type];
          const Icon = meta.icon;
          const canRemove = canManageLink(link);
          const isPhotoWithUrl = link.target_type === "foto" && Boolean(link.resolved.url);

          const targetRoute =
            link.target_type === "tarea" && link.resolved.exists
              ? appRoutes.proyectoTareas(projectId, { tarea: link.target_id })
              : link.target_type === "rfi" && link.resolved.exists
                ? appRoutes.rfiDetail(projectId, link.target_id)
                : link.target_type === "plano" && link.resolved.exists
                  ? appRoutes.planos(projectId, { planoId: link.target_id })
                  : null;

          return (
            <div
              key={link._id}
              className="flex items-start gap-2.5 rounded-sm border border-border bg-card p-2.5"
            >
              {isPhotoWithUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxPhoto({
                      url: link.resolved.url!,
                      title: link.resolved.title,
                    })
                  }
                  className="h-11 w-11 shrink-0 overflow-hidden rounded-sm border border-border bg-muted"
                  title="Ver foto"
                >
                  <img
                    src={link.resolved.url!}
                    alt={link.resolved.title}
                    className="h-full w-full object-cover"
                  />
                </button>
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wide text-subtle-foreground">
                    {meta.label}
                  </span>
                  {link.resolved.status && (
                    <Badge variant="outline" className="rounded-sm px-1.5 py-0 text-[10px] font-normal">
                      {link.resolved.status}
                    </Badge>
                  )}
                </div>

                {targetRoute ? (
                  <Link
                    to={targetRoute}
                    className="mt-0.5 flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                  >
                    <span className="truncate">{link.resolved.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-subtle-foreground" aria-hidden="true" />
                  </Link>
                ) : link.target_type === "documento" && link.resolved.url ? (
                  <a
                    href={link.resolved.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                  >
                    <span className="truncate">{link.resolved.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-subtle-foreground" aria-hidden="true" />
                  </a>
                ) : isPhotoWithUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxPhoto({
                        url: link.resolved.url!,
                        title: link.resolved.title,
                      })
                    }
                    className="mt-0.5 block truncate text-left text-xs font-medium text-foreground hover:underline"
                  >
                    {link.resolved.title}
                  </button>
                ) : (
                  <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                    {link.resolved.title}
                  </p>
                )}

                {link.resolved.subtitle && (
                  <p className="mt-0.5 truncate text-[11px] text-subtle-foreground">
                    {link.resolved.subtitle}
                  </p>
                )}
              </div>

              {canRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={removingId === link._id}
                  onClick={() => void handleRemove(link)}
                  className="h-7 w-7 shrink-0 rounded-sm text-subtle-foreground hover:text-danger"
                  title="Quitar vínculo"
                  aria-label="Quitar vínculo"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={Boolean(lightboxPhoto)} onOpenChange={(open) => !open && setLightboxPhoto(null)}>
        <DialogContent className="max-w-3xl rounded-sm">
          <DialogHeader>
            <DialogTitle className="truncate text-base">{lightboxPhoto?.title}</DialogTitle>
          </DialogHeader>
          {lightboxPhoto && (
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto bg-muted/40 p-2">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.title}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
