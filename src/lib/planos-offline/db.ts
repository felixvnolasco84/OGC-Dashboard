import Dexie, { type EntityTable } from "dexie";

export type CachedPlanRecord = {
  key: string; // `${proyectoId}:${planId}`
  planId: string;
  proyectoId: string;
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
  annotationsJson: string;
  commentsJson: string;
  linksJson: string;
  cachedAt: number;
};

class PlanosOfflineDatabase extends Dexie {
  cachedPlans!: EntityTable<CachedPlanRecord, "key">;

  constructor() {
    super("ogc-planos-offline");
    this.version(1).stores({
      cachedPlans: "key, proyectoId, planId, cachedAt",
    });
  }
}

export const planosOfflineDb = new PlanosOfflineDatabase();

export function cachedPlanKey(proyectoId: string, planId: string) {
  return `${proyectoId}:${planId}`;
}
