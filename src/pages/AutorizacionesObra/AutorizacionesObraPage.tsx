import { useParams } from "react-router";
import { useQuery } from "convex/react";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { parseEnumParam } from "@/lib/deepLinks";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import PermisosYLegalTab from "./PermisosYLegalTab";
import PresupuestosContratosTab from "./PresupuestosContratosTab";
import ImssYSirocTab from "./ImssYSirocTab";
import { useWorkDocumentUploadAccess, useWorkAccess } from "./useWorkAccess";

const sectionTab = "min-h-11 whitespace-normal rounded-none border-b-2 border-transparent px-2 py-2 text-sm font-medium text-muted-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-4";
const AUTH_TABS = ["permisos", "presupuestos", "imss"] as const;

export default function AutorizacionesObraPage({ embedded = false }: { embedded?: boolean }) {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const tabParamKey = embedded ? "autorizaciones" : "tab";
  const activeTab = parseEnumParam(searchParams.get(tabParamKey), AUTH_TABS, "permisos");
  const canManage = useWorkAccess();
  const canUpload = useWorkDocumentUploadAccess();

  const proyecto = useQuery(
    api.desarrollos.getById,
    proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip"
  );

  if (!proyecto) {
    return (
      <div className="bg-card px-4 sm:px-6 xl:px-12 py-6 min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-foreground mx-auto mb-4" />
          <p className="text-muted-foreground">Cargando datos...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("bg-card", !embedded && "min-h-screen")}>
      <div className={cn(!embedded && "px-4 pt-6 sm:px-6 xl:px-12")}>
        {!canManage && (
          <p className="mb-4 text-sm text-muted-foreground">
            {canUpload ? "Puedes adjuntar archivos en las tres pestañas. Los importes son de solo lectura." : "Solo consulta. La gestión de estas secciones está disponible para administradores."}
          </p>
        )}
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            const next = parseEnumParam(value, AUTH_TABS, "permisos");
            updateParams(
              { [tabParamKey]: next === "permisos" ? null : next },
              { replace: true },
            );
          }}
        >
          <TabsList data-viewer-readonly-allow="true" aria-label="Secciones de autorizaciones" className="grid h-auto w-full grid-cols-2 flex-wrap justify-start overflow-visible rounded-none border-b border-border bg-transparent p-0 sm:flex">
            <TabsTrigger
              value="permisos"
              data-viewer-readonly-allow="true"
              className={sectionTab}
            >
              Permisos y legal
            </TabsTrigger>
            <TabsTrigger
              value="presupuestos"
              data-viewer-readonly-allow="true"
              className={sectionTab}
            >
              Presupuestos y contratos
            </TabsTrigger>
            <TabsTrigger
              value="imss"
              data-viewer-readonly-allow="true"
              className={sectionTab}
            >
              IMSS y SIROC
            </TabsTrigger>
          </TabsList>

          <TabsContent value="permisos">
            <PermisosYLegalTab proyectoId={proyectoId!} />
          </TabsContent>

          <TabsContent value="presupuestos">
            <PresupuestosContratosTab proyectoId={proyectoId!} />
          </TabsContent>

          <TabsContent value="imss">
            <ImssYSirocTab proyectoId={proyectoId!} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

