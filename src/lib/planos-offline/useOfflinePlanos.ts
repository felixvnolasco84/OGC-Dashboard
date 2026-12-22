import { useCallback, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "sonner";
import type { CachedPlanRecord } from "./db";
import {
  listCachedPlansByProject,
  removeCachedPlan,
  savePlanOffline,
  type SavePlanOfflineInput,
} from "./repository";

type DownloadablePlan = {
  _id: string;
  proyecto: string;
  storage_id: string;
  url: string | null;
  revision?: string;
  updated_at?: number;
  created_at: number;
  titulo: string;
  numero?: string;
  disciplina?: string;
  status: string;
  nombre_archivo: string;
  type: string;
  size: number;
  annotations?: unknown[];
  comments?: unknown[];
  links?: unknown[];
};

export function useOfflinePlanos(proyectoId?: string) {
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const cachedList = useLiveQuery(
    async () => (proyectoId ? listCachedPlansByProject(proyectoId) : []),
    [proyectoId],
    [] as CachedPlanRecord[],
  );

  const cachedByPlanId = useMemo(() => {
    const map = new Map<string, CachedPlanRecord>();
    for (const row of cachedList || []) {
      map.set(row.planId, row);
    }
    return map;
  }, [cachedList]);

  const totalBytes = useMemo(
    () => (cachedList || []).reduce((sum, row) => sum + (row.size || 0), 0),
    [cachedList],
  );

  const downloadPlan = useCallback(async (plan: DownloadablePlan, silent = false) => {
    if (!plan.url) {
      if (!silent) toast.error("El archivo no está disponible para descargar");
      return false;
    }
    setDownloadingIds((prev) => new Set(prev).add(plan._id));
    try {
      const response = await fetch(plan.url);
      if (!response.ok) throw new Error("Error al descargar el archivo del plano");
      const blob = await response.blob();
      const input: SavePlanOfflineInput = {
        proyectoId: plan.proyecto,
        planId: plan._id,
        storageId: plan.storage_id,
        revision: plan.revision,
        updatedAt: plan.updated_at || plan.created_at,
        titulo: plan.titulo,
        numero: plan.numero,
        disciplina: plan.disciplina,
        status: plan.status,
        nombreArchivo: plan.nombre_archivo,
        mimeType: plan.type,
        size: plan.size || blob.size,
        blob,
        annotations: plan.annotations ?? [],
        comments: plan.comments ?? [],
        links: plan.links ?? [],
      };
      await savePlanOffline(input);
      if (!silent) toast.success("Plano guardado para consulta sin conexión");
      return true;
    } catch (error) {
      if (!silent) {
        toast.error(
          error instanceof Error ? error.message : "No fue posible guardar el plano sin conexión",
        );
      }
      return false;
    } finally {
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(plan._id);
        return next;
      });
    }
  }, []);

  const downloadPlansBatch = useCallback(
    async (plans: DownloadablePlan[]) => {
      const valid = plans.filter((p) => Boolean(p.url));
      if (valid.length === 0) return;
      setBatchProgress({ done: 0, total: valid.length });
      let ok = 0;
      for (let i = 0; i < valid.length; i += 1) {
        const success = await downloadPlan(valid[i], true);
        if (success) ok += 1;
        setBatchProgress({ done: i + 1, total: valid.length });
      }
      setBatchProgress(null);
      toast.success(`${ok} de ${valid.length} planos disponibles sin conexión`);
    },
    [downloadPlan],
  );

  const removePlanOffline = useCallback(
    async (planId: string) => {
      if (!proyectoId) return;
      await removeCachedPlan(proyectoId, planId);
      toast.success("Plano eliminado del almacenamiento sin conexión");
    },
    [proyectoId],
  );

  return {
    cachedList: cachedList || [],
    cachedByPlanId,
    totalBytes,
    downloadingIds,
    batchProgress,
    downloadPlan,
    downloadPlansBatch,
    removePlanOffline,
  };
}
