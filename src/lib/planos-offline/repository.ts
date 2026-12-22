import { cachedPlanKey, planosOfflineDb, type CachedPlanRecord } from "./db";

export type SavePlanOfflineInput = {
  proyectoId: string;
  planId: string;
  storageId: string;
  revision?: string;
  updatedAt: number;
  titulo: string;
  numero?: string;
  disciplina?: string;
  status: string;
  nombreArchivo: string;
  mimeType: string;
  size: number;
  blob: Blob;
  annotations?: unknown[];
  comments?: unknown[];
  links?: unknown[];
};

export async function savePlanOffline(input: SavePlanOfflineInput): Promise<CachedPlanRecord> {
  const record: CachedPlanRecord = {
    key: cachedPlanKey(input.proyectoId, input.planId),
    planId: input.planId,
    proyectoId: input.proyectoId,
    storageId: input.storageId,
    revision: input.revision,
    updatedAt: input.updatedAt,
    titulo: input.titulo,
    numero: input.numero,
    disciplina: input.disciplina,
    status: input.status,
    nombreArchivo: input.nombreArchivo,
    mimeType: input.mimeType,
    size: input.size || input.blob.size,
    blob: input.blob,
    annotationsJson: JSON.stringify(input.annotations ?? []),
    commentsJson: JSON.stringify(input.comments ?? []),
    linksJson: JSON.stringify(input.links ?? []),
    cachedAt: Date.now(),
  };
  await planosOfflineDb.cachedPlans.put(record);
  return record;
}

export async function getCachedPlan(proyectoId: string, planId: string) {
  return planosOfflineDb.cachedPlans.get(cachedPlanKey(proyectoId, planId));
}

export async function listCachedPlansByProject(proyectoId: string) {
  return planosOfflineDb.cachedPlans.where("proyectoId").equals(proyectoId).toArray();
}

export async function removeCachedPlan(proyectoId: string, planId: string) {
  await planosOfflineDb.cachedPlans.delete(cachedPlanKey(proyectoId, planId));
}

export function isCachedPlanOutdated(
  cached: Pick<CachedPlanRecord, "storageId" | "revision" | "updatedAt">,
  live: { storage_id: string; revision?: string; updated_at?: number; created_at: number },
): boolean {
  if (cached.storageId !== live.storage_id) return true;
  if ((cached.revision || "") !== (live.revision || "")) return true;
  const liveUpdated = live.updated_at || live.created_at;
  return liveUpdated > cached.updatedAt;
}

export async function getOfflinePlanosStorageBytes(proyectoId?: string): Promise<number> {
  const rows = proyectoId
    ? await listCachedPlansByProject(proyectoId)
    : await planosOfflineDb.cachedPlans.toArray();
  return rows.reduce((sum, row) => sum + (row.size || row.blob?.size || 0), 0);
}

export function parseCachedJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
