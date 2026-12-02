import { useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DashboardTable } from "./DashboardTable";
import BarHorizontalChart from "./BarHorizontalChart";

const families = [
  "ACERO",
  "AGREGADOS",
  "AIRE_ACONDICIONADO",
  "CANCELERÍA",
  "CARPINTERÍA",
  "CEMENTANTES",
  "CIMBRA",
  "COCINA",
  "CONCRETOS",
  "CONSUMIBLES",
];

export default function Dashboard() {
  const [selectedFamily, setSelectedFamily] = useState("ACERO");
  const [selectedDevelopmentId, setSelectedDevelopmentId] = useState<Id<"desarrollos">>();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const developments = useQuery(api.desarrollos.getAll, isAuthenticated ? {} : "skip");
  const materials = useQuery(api.partida.getByFamily, { family: selectedFamily });
  const development = developments?.find(item => item._id === selectedDevelopmentId) ?? developments?.[0];

  return (
    <div className="min-w-0 space-y-8 px-4 py-6 text-left sm:px-6 xl:px-12">
      <h1 className="text-3xl font-normal text-foreground">Dashboard</h1>

      <section aria-label="Últimos movimientos" className="min-w-0 space-y-4">
        {isLoading || (isAuthenticated && developments === undefined) ? (
          <p className="text-sm text-muted-foreground">Cargando proyectos...</p>
        ) : development ? (
          <>
            <div className="w-full max-w-sm space-y-2">
              <Label htmlFor="dashboard-project">Proyecto</Label>
              <Select value={development._id} onValueChange={(value) => setSelectedDevelopmentId(value as Id<"desarrollos">)}>
                <SelectTrigger id="dashboard-project" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {developments?.map(item => <SelectItem key={item._id} value={item._id}>{item.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <DashboardTable proyectoId={development._id} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {isAuthenticated ? "No hay proyectos disponibles." : "Inicia sesión para consultar los últimos movimientos."}
          </p>
        )}
      </section>

      <section aria-label="Análisis de materiales" className="min-w-0 space-y-4">
        <div className="w-full max-w-sm space-y-2">
          <Label htmlFor="dashboard-family">Familia de materiales</Label>
          <Select value={selectedFamily} onValueChange={setSelectedFamily}>
            <SelectTrigger id="dashboard-family" className="h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {families.map(family => <SelectItem key={family} value={family}>{family}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {materials === undefined
          ? <p className="text-sm text-muted-foreground">Cargando materiales...</p>
          : <BarHorizontalChart constructionData={materials} />}
      </section>
    </div>
  );
}
