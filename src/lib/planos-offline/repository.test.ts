import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { planosOfflineDb } from "./db";
import {
  getCachedPlan,
  getOfflinePlanosStorageBytes,
  isCachedPlanOutdated,
  listCachedPlansByProject,
  parseCachedJson,
  removeCachedPlan,
  savePlanOffline,
} from "./repository";

describe("planos-offline Dexie repository", () => {
  beforeEach(async () => {
    await planosOfflineDb.cachedPlans.clear();
  });

  it("saves, reads, lists, sums size, and removes offline plans", async () => {
    const blob = new Blob(["%PDF-1.4 sample"], { type: "application/pdf" });
    await savePlanOffline({
      proyectoId: "proj-1",
      planId: "plan-1",
      storageId: "storage-v1",
      revision: "01",
      updatedAt: 1000,
      titulo: "Planta Baja",
      numero: "A-101",
      disciplina: "Arquitectura",
      status: "Vigente",
      nombreArchivo: "A-101.pdf",
      mimeType: "application/pdf",
      size: 1024,
      blob,
      annotations: [{ _id: "ann-1", comentario: "Revisar eje" }],
      comments: [],
      links: [{ _id: "lnk-1", target_type: "tarea" }],
    });

    const loaded = await getCachedPlan("proj-1", "plan-1");
    expect(loaded?.titulo).toBe("Planta Baja");
    expect(loaded?.revision).toBe("01");
    expect(parseCachedJson(loaded!.annotationsJson, [])).toHaveLength(1);
    expect(parseCachedJson(loaded!.linksJson, [])).toHaveLength(1);

    const projectList = await listCachedPlansByProject("proj-1");
    expect(projectList).toHaveLength(1);
    expect(await getOfflinePlanosStorageBytes("proj-1")).toBe(1024);

    await removeCachedPlan("proj-1", "plan-1");
    expect(await getCachedPlan("proj-1", "plan-1")).toBeUndefined();
    expect(await getOfflinePlanosStorageBytes("proj-1")).toBe(0);
  });

  it("detects outdated cached plans when revision or storage_id changes", () => {
    const cached = { storageId: "s-1", revision: "01", updatedAt: 1000 };
    expect(
      isCachedPlanOutdated(cached, {
        storage_id: "s-1",
        revision: "01",
        updated_at: 1000,
        created_at: 500,
      }),
    ).toBe(false);

    expect(
      isCachedPlanOutdated(cached, {
        storage_id: "s-2",
        revision: "01",
        updated_at: 1000,
        created_at: 500,
      }),
    ).toBe(true);

    expect(
      isCachedPlanOutdated(cached, {
        storage_id: "s-1",
        revision: "02",
        updated_at: 1000,
        created_at: 500,
      }),
    ).toBe(true);

    expect(
      isCachedPlanOutdated(cached, {
        storage_id: "s-1",
        revision: "01",
        updated_at: 2000,
        created_at: 500,
      }),
    ).toBe(true);
  });
});
