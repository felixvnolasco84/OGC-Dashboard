import { Link } from "react-router";
import { useQuery } from "convex/react";
import { MapPin } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { appRoutes } from "@/lib/deepLinks";

type LinkedPlanLocationsProps = {
  proyectoId?: Id<"desarrollos">;
  targetType: "tarea" | "rfi";
  targetId?: string;
  title?: string;
};

export function LinkedPlanLocations({
  proyectoId,
  targetType,
  targetId,
  title = "Ubicación en planos",
}: LinkedPlanLocationsProps) {
  const linkedPlans = useQuery(
    api.planoLinks.getPlansLinkingToTarget,
    proyectoId && targetId
      ? {
          proyecto: proyectoId,
          target_type: targetType,
          target_id: targetId,
        }
      : "skip",
  );

  if (!proyectoId || !targetId || !linkedPlans || linkedPlans.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-wrap gap-2">
        {linkedPlans.map((item) => (
          <Link
            key={item.link_id}
            to={appRoutes.planos(proyectoId, {
              planoId: item.plano_id,
              annotation: item.anotacion_id,
            })}
            className="inline-flex max-w-full items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1.5 text-xs text-foreground transition hover:bg-muted/60"
            title={item.anotacion_comentario}
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" aria-hidden="true" />
            <span className="truncate font-medium">
              {item.plano_numero ? `${item.plano_numero} · ` : ""}
              {item.plano_titulo}
            </span>
            <Badge variant="outline" className="shrink-0 rounded-sm px-1.5 py-0 text-[10px] font-normal">
              P{item.pagina}
            </Badge>
          </Link>
        ))}
      </div>
    </div>
  );
}
