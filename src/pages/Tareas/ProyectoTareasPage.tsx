import { Navigate, useParams, useSearchParams } from "react-router";
import { mergeSearchParams } from "@/lib/deepLinks";

export default function ProyectoTareasPage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const [searchParams] = useSearchParams();
  const taskId = searchParams.get("tarea") || searchParams.get("task");
  const nextParams = mergeSearchParams(searchParams, {
    proyecto: proyectoId || null,
    tarea: taskId || null,
    task: null,
  });
  const query = nextParams.toString();
  const target = query ? `/tareas?${query}` : "/tareas";

  return <Navigate to={target} replace />;
}
