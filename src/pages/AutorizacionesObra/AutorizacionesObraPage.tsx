import { useParams } from "react-router";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import PermisosYLegalTab from "./PermisosYLegalTab";
import PresupuestosContratosTab from "./PresupuestosContratosTab";
import ImssYSirocTab from "./ImssYSirocTab";
import { useContractDocumentUploadAccess, useWorkAccess } from "./useWorkAccess";

const sectionTab = "min-h-11 whitespace-normal rounded-none border-b-2 border-transparent px-2 py-2 text-sm font-medium text-muted-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-4";

export default function AutorizacionesObraPage({ embedded = false }: { embedded?: boolean }) {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const canManage = useWorkAccess();
  const canUpload = useContractDocumentUploadAccess();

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
            {canUpload ? "Puedes adjuntar archivos en Presupuestos y contratos. Los importes son de solo lectura." : "Solo consulta. La gestión de estas secciones está disponible para administradores."}
          </p>
        )}
        <Tabs defaultValue="permisos">
          <TabsList aria-label="Secciones de autorizaciones" className="grid h-auto w-full grid-cols-2 flex-wrap justify-start overflow-visible rounded-none border-b border-border bg-transparent p-0 sm:flex">
            <TabsTrigger
              value="permisos"
              className={sectionTab}
            >
              Permisos y legal
            </TabsTrigger>
            <TabsTrigger
              value="presupuestos"
              className={sectionTab}
            >
              Presupuestos y contratos
            </TabsTrigger>
            <TabsTrigger
              value="imss"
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

