import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

async function seedWorkspace() {
  const t = convexTest(schema, modules);
  const seeded = await t.run(async (ctx) => {
    const projectA = await ctx.db.insert("desarrollos", {
      nombre: "Torre A",
      descripcion: "",
      image: "",
      organization_id: "org-1",
    });
    const projectB = await ctx.db.insert("desarrollos", {
      nombre: "Torre B",
      descripcion: "",
      image: "",
      organization_id: "org-1",
    });
    const adminId = await ctx.db.insert("users", {
      clerkId: "u-admin",
      email: "admin@test.local",
      name: "Admin",
      role: "admin",
      organization_id: "org-1",
      allowed_desarrollos: [projectA, projectB],
      created_at: 0,
    });
    const pdf1 = await ctx.storage.store(new Blob(["%PDF-1.4 A"], { type: "application/pdf" }));
    const pdf2 = await ctx.storage.store(new Blob(["%PDF-1.4 B"], { type: "application/pdf" }));
    const photoStorage = await ctx.storage.store(new Blob(["jpg"], { type: "image/jpeg" }));
    const ifcStorage = await ctx.storage.store(new Blob(["ISO-10303-21;"], { type: "application/octet-stream" }));
    const taskA = await ctx.db.insert("tareas", {
      proyecto: projectA,
      organization_id: "org-1",
      titulo: "Verificar acero",
      asignados: [],
      created_by_id: adminId,
      created_by_name: "Admin",
      status: "Pendiente",
      prioridad: "Alta",
      created_at: 10,
    });
    const taskB = await ctx.db.insert("tareas", {
      proyecto: projectB,
      organization_id: "org-1",
      titulo: "Tarea otro proyecto",
      asignados: [],
      created_by_id: adminId,
      created_by_name: "Admin",
      status: "Pendiente",
      prioridad: "Media",
      created_at: 10,
    });
    const rfiA = await ctx.db.insert("rfis", {
      proyecto: projectA,
      number: 4,
      prefix: "RFI",
      revision_number: 0,
      subject: "Cruce de tubería",
      question: "¿Subir 15 cm?",
      status: "open",
      creator_id: adminId,
      assignee_ids: [adminId],
      required_assignee_ids: [],
      distribution_user_ids: [],
      cost_impact: "no",
      schedule_impact: "no",
      is_private: false,
      created_at: 10,
      updated_at: 10,
    });
    const docA = await ctx.db.insert("documentos", {
      nombre: "Especificaciones.pdf",
      descripcion: "Memoria técnica",
      type: "application/pdf",
      proyecto: projectA,
      storage_id: pdf2,
      uploaded_at: 10,
    });
    return { projectA, projectB, adminId, pdf1, pdf2, photoStorage, ifcStorage, taskA, taskB, rfiA, docA };
  });
  return { t, ...seeded };
}

describe("Fases 2, 3 y 5: planoLinks, calibrations/measurements, and modelos3d", () => {
  it("links annotation to Tarea, RFI, Plano, Documento, and Photo with cross-project guard and bidirectional query", async () => {
    const { t, projectA, pdf1, pdf2, photoStorage, taskA, taskB, rfiA, docA } = await seedWorkspace();
    const admin = t.withIdentity({ subject: "u-admin" });

    const plan1 = await admin.mutation(api.planos.create, {
      proyecto: projectA,
      storage_id: pdf1,
      nombre_archivo: "A-101.pdf",
      titulo: "Planta Baja",
      numero: "A-101",
      revision: "01",
      status: "Vigente",
      type: "application/pdf",
      size: 1000,
    });
    const plan2 = await admin.mutation(api.planos.create, {
      proyecto: projectA,
      storage_id: pdf2,
      nombre_archivo: "D-201.pdf",
      titulo: "Detalle Baño",
      numero: "D-201",
      status: "Vigente",
      type: "application/pdf",
      size: 1000,
    });
    const annId = await admin.mutation(api.planos.createAnnotation, {
      plano_id: plan1,
      pagina: 2,
      tipo: "pin",
      x: 0.4,
      y: 0.5,
      comentario: "Revisar interferencia",
    });

    // Cross-project link must fail
    await expect(
      admin.mutation(api.planoLinks.linkEntity, {
        anotacion_id: annId,
        target_type: "tarea",
        target_id: taskB,
      }),
    ).rejects.toThrow(/no pertenece/i);

    const taskLinkId = await admin.mutation(api.planoLinks.linkEntity, {
      anotacion_id: annId,
      target_type: "tarea",
      target_id: taskA,
      caption: "Verificar acero",
    });
    // Duplicate is idempotent
    const dupId = await admin.mutation(api.planoLinks.linkEntity, {
      anotacion_id: annId,
      target_type: "tarea",
      target_id: taskA,
    });
    expect(dupId).toBe(taskLinkId);

    await admin.mutation(api.planoLinks.linkEntity, {
      anotacion_id: annId,
      target_type: "rfi",
      target_id: rfiA,
    });
    await admin.mutation(api.planoLinks.linkEntity, {
      anotacion_id: annId,
      target_type: "plano",
      target_id: plan2,
      target_page: 3,
    });
    await admin.mutation(api.planoLinks.linkEntity, {
      anotacion_id: annId,
      target_type: "documento",
      target_id: docA,
    });
    await admin.mutation(api.planoLinks.attachPhotoToAnnotation, {
      anotacion_id: annId,
      storage_id: photoStorage,
      nombre: "evidencia.jpg",
      type: "image/jpeg",
      size: 100,
      caption: "Vista en obra",
    });

    const planLinks = await admin.query(api.planoLinks.getByPlan, { plano_id: plan1 });
    expect(planLinks).toHaveLength(5);
    expect(planLinks.find((l) => l.target_type === "rfi")?.resolved.title).toContain("RFI-004");
    expect(planLinks.find((l) => l.target_type === "plano")?.resolved.subtitle).toContain("Pág. 3");

    const backFromRfi = await admin.query(api.planoLinks.getPlansLinkingToTarget, {
      proyecto: projectA,
      target_type: "rfi",
      target_id: rfiA,
    });
    expect(backFromRfi).toHaveLength(1);
    expect(backFromRfi[0].plano_numero).toBe("A-101");
    expect(backFromRfi[0].pagina).toBe(2);

    const annAfter = await t.run((ctx) => ctx.db.get(annId));
    expect(annAfter?.link_count).toBe(5);

    await admin.mutation(api.planoLinks.unlinkEntity, { link_id: taskLinkId });
    const annAfterUnlink = await t.run((ctx) => ctx.db.get(annId));
    expect(annAfterUnlink?.link_count).toBe(4);
  });

  it("saves calibrations, measurement annotations, and cascades cleanup on plan delete", async () => {
    const { t, projectA, pdf1 } = await seedWorkspace();
    const admin = t.withIdentity({ subject: "u-admin" });

    const planId = await admin.mutation(api.planos.create, {
      proyecto: projectA,
      storage_id: pdf1,
      nombre_archivo: "M-01.pdf",
      titulo: "Planta Mediciones",
      status: "Vigente",
      type: "application/pdf",
      size: 1000,
    });

    await admin.mutation(api.planos.setCalibration, {
      plano_id: planId,
      pagina: 1,
      point_a: { x: 0.1, y: 0.2 },
      point_b: { x: 0.6, y: 0.2 },
      aspect_ratio: 1.5,
      known_distance: 10,
      unit: "m",
    });

    const calibrations = await admin.query(api.planos.getCalibrations, { plano_id: planId });
    expect(calibrations).toHaveLength(1);
    expect(calibrations[0].known_distance).toBe(10);

    const measLine = await admin.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "measurement_line",
      puntos: [
        { x: 0.1, y: 0.5 },
        { x: 0.4, y: 0.5 },
      ],
      measure_value: 6,
      measure_unit: "m",
      label: "6.00 m",
      comentario: "Medición lineal: 6.00 m",
    });
    const measArea = await admin.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "measurement_area",
      puntos: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.4 },
      ],
      measure_value: 9,
      measure_unit: "m",
      label: "9.00 m²",
      comentario: "Medición de área: 9.00 m²",
    });
    expect(measLine).toBeTruthy();
    expect(measArea).toBeTruthy();

    vi.useFakeTimers();
    try {
      await t.mutation(internal.planos.removePlanBatch, { plano_id: planId });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    } finally {
      vi.useRealTimers();
    }
    const leftCal = await t.run((ctx) =>
      ctx.db.query("plano_calibraciones").withIndex("by_plano", (q) => q.eq("plano_id", planId)).collect(),
    );
    expect(leftCal).toHaveLength(0);
  });

  it("manages 3D models (IFC/GLB/OBJ) and rejects proprietary RVT/SKP with helpful message", async () => {
    const { t, projectA, ifcStorage } = await seedWorkspace();
    const admin = t.withIdentity({ subject: "u-admin" });

    await expect(
      admin.mutation(api.modelos3d.create, {
        proyecto: projectA,
        storage_id: ifcStorage,
        nombre_archivo: "modelo.rvt",
        nombre: "Revit nativo",
        formato: "rvt",
        size: 5000,
      }),
    ).rejects.toThrow(/Autodesk APS/i);

    const modelId = await admin.mutation(api.modelos3d.create, {
      proyecto: projectA,
      storage_id: ifcStorage,
      nombre_archivo: "estructura.ifc",
      nombre: "Estructura Principal",
      disciplina: "Estructura",
      revision: "01",
      formato: "ifc",
      size: 5000,
    });

    const list = await admin.query(api.modelos3d.getByProject, { proyecto: projectA });
    expect(list).toHaveLength(1);
    expect(list[0].provider).toBe("native_3d");
    expect(list[0].formato).toBe("ifc");

    await admin.mutation(api.modelos3d.updateMetadata, {
      modelo_id: modelId,
      nombre: "Estructura Actualizada",
      revision: "02",
    });
    const updated = await admin.query(api.modelos3d.getById, { modelo_id: modelId });
    expect(updated?.nombre).toBe("Estructura Actualizada");

    await admin.mutation(api.modelos3d.remove, { modelo_id: modelId });
    expect(await admin.query(api.modelos3d.getById, { modelo_id: modelId })).toBeNull();
  });
});
