import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { UploadWeeklyTotals } from "@/components/UploadWeeklyTotals";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Id } from "../../../convex/_generated/dataModel";
import { PageHeader } from "@/components/ui/page-header";

export default function AdminPage() {
  const [selectedProyectoId, setSelectedProyectoId] = useState<Id<"desarrollos"> | null>(null);
  
  // Fetch all projects
  const proyectos = useQuery(api.desarrollos.getAll);
  
  // Get selected project name
  const selectedProyecto = proyectos?.find(p => p._id === selectedProyectoId);

  return (
    <div className="bg-card px-4 sm:px-6 xl:px-12 py-6 min-h-screen">
      <div className="max-w-4xl mx-auto space-y-6">
        <PageHeader
          className="py-6"
          title="Administración"
          description="Herramientas para cargar y gestionar datos del proyecto"
        />

        {/* Project Selector */}
        <div className="space-y-2">
          <label htmlFor="admin-weekly-totals-project" className="text-sm font-medium text-foreground">Seleccionar Proyecto</label>
          <Select
            value={selectedProyectoId || undefined}
            onValueChange={(value) => setSelectedProyectoId(value as Id<"desarrollos">)}
          >
            <SelectTrigger id="admin-weekly-totals-project" className="w-full">
              <SelectValue placeholder="Selecciona un proyecto" />
            </SelectTrigger>
            <SelectContent>
              {proyectos?.map((proyecto) => (
                <SelectItem key={proyecto._id} value={proyecto._id}>
                  {proyecto.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Upload Weekly Totals Section */}
        <div>
          <UploadWeeklyTotals 
            proyectoId={selectedProyectoId}
            proyectoNombre={selectedProyecto?.nombre || ''}
          />
        </div>
      </div>
    </div>
  );
}
