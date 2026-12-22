import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

async function seedProjectWithUsers() {
  const t = convexTest(schema, modules);
  const seeded = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("desarrollos", {
      nombre: "Torre Reforma",
      descripcion: "Prueba Fase 1 Planos",
      image: "",
      organization_id: "org-planos",
    });
    const adminId = await ctx.db.insert("users", {
      clerkId: "u-admin",
      email: "admin@planos.test",
      name: "Admin Planos",
      role: "admin",
      organization_id: "org-planos",
      allowed_desarrollos: [projectId],
      created_at: 0,
    });
    const authorId = await ctx.db.insert("users", {
      clerkId: "u-author",
      email: "author@planos.test",
      name: "Residente Autor",
      role: "user",
      organization_id: "org-planos",
      allowed_desarrollos: [projectId],
      created_at: 0,
    });
    const peerId = await ctx.db.insert("users", {
      clerkId: "u-peer",
      email: "peer@planos.test",
      name: "Otro Ingeniero",
      role: "user",
      organization_id: "org-planos",
      allowed_desarrollos: [projectId],
      created_at: 0,
    });
    const viewerId = await ctx.db.insert("users", {
      clerkId: "u-viewer",
      email: "viewer@planos.test",
      name: "Lector Invitado",
      role: "viewer",
      organization_id: "org-planos",
      allowed_desarrollos: [projectId],
      created_at: 0,
    });
    const pdfStorageV1 = await ctx.storage.store(new Blob(["%PDF-1.4 v1"], { type: "application/pdf" }));
    const pdfStorageV2 = await ctx.storage.store(new Blob(["%PDF-1.4 v2"], { type: "application/pdf" }));
    const imgStorage = await ctx.storage.store(new Blob(["png-bytes"], { type: "image/png" }));
    return { projectId, adminId, authorId, peerId, viewerId, pdfStorageV1, pdfStorageV2, imgStorage };
  });
  return { t, ...seeded };
}

describe("Fase 1 Planos: annotations, revision tracking, folders, and views", () => {
  it("creates all 6 annotation types with color, label, and revision origin + validates geometry", async () => {
    const { t, projectId, pdfStorageV1 } = await seedProjectWithUsers();
    const author = t.withIdentity({ subject: "u-author" });

    const planId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: pdfStorageV1,
      nombre_archivo: "A-101.pdf",
      titulo: "Planta Baja",
      numero: "A-101",
      disciplina: "Arquitectura",
      revision: "01",
      status: "Vigente",
      type: "application/pdf",
      size: 1024,
    });

    const pinId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "pin",
      x: 0.25,
      y: 0.4,
      color: "#dc2626",
      comentario: "Revisar cota de puerta",
    });
    const rectId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "rectangle",
      x: 0.1,
      y: 0.1,
      width: 0.2,
      height: 0.15,
      color: "#2563EB",
      comentario: "Área de baño",
    });
    const cloudId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "cloud",
      x: 0.4,
      y: 0.4,
      width: 0.12,
      height: 0.12,
      comentario: "Ajuste en muro",
    });
    const arrowId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "arrow",
      x: 0.2,
      y: 0.2,
      end_x: 0.5,
      end_y: 0.35,
      color: "#D97706",
      comentario: "Mover registro aquí",
    });
    const textId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "text",
      x: 0.6,
      y: 0.7,
      color: "#16A34A",
      label: "Eje B-3",
      comentario: "Confirmar armado de columna en eje B-3",
    });
    const freehandId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "freehand",
      puntos: [
        { x: 0.1, y: 0.8 },
        { x: 0.2, y: 0.82 },
        { x: 0.3, y: 0.79 },
      ],
      color: "#7C3AED",
      comentario: "Trazo de referencia",
    });

    const detail = await author.query(api.planos.getDetail, { plano_id: planId });
    expect(detail.annotations).toHaveLength(6);

    const byId = new Map(detail.annotations.map((a) => [a._id, a]));
    expect(byId.get(pinId)?.color).toBe("#DC2626");
    expect(byId.get(pinId)?.revision_creada).toBe("01");
    expect(byId.get(pinId)?.revision_storage_id).toBe(pdfStorageV1);
    expect(byId.get(rectId)?.tipo).toBe("rectangle");
    expect(byId.get(cloudId)?.tipo).toBe("cloud");
    expect(byId.get(arrowId)?.end_x).toBe(0.5);
    expect(byId.get(textId)?.label).toBe("Eje B-3");
    expect(byId.get(freehandId)?.color).toBe("#7C3AED");

    // Validation failures
    await expect(
      author.mutation(api.planos.createAnnotation, {
        plano_id: planId,
        pagina: 1,
        tipo: "rectangle",
        x: 0.1,
        y: 0.1,
        width: 0.002,
        height: 0.05,
        comentario: "Demasiado pequeño",
      }),
    ).rejects.toThrow(/rectángulo/i);

    await expect(
      author.mutation(api.planos.createAnnotation, {
        plano_id: planId,
        pagina: 1,
        tipo: "arrow",
        x: 0.3,
        y: 0.3,
        end_x: 0.302,
        end_y: 0.302,
        comentario: "Muy corta",
      }),
    ).rejects.toThrow(/flecha/i);

    await expect(
      author.mutation(api.planos.createAnnotation, {
        plano_id: planId,
        pagina: 1,
        tipo: "pin",
        x: 0.5,
        y: 0.5,
        color: "#000000",
        comentario: "Color no permitido",
      }),
    ).rejects.toThrow(/color/i);
  });

  it("enforces permissions on updateAnnotation and records change history", async () => {
    const { t, projectId, pdfStorageV1 } = await seedProjectWithUsers();
    const author = t.withIdentity({ subject: "u-author" });
    const peer = t.withIdentity({ subject: "u-peer" });
    const admin = t.withIdentity({ subject: "u-admin" });

    const planId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: pdfStorageV1,
      nombre_archivo: "E-01.pdf",
      titulo: "Cimentación",
      revision: "A",
      status: "Vigente",
      type: "application/pdf",
      size: 2048,
    });

    const annId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "text",
      x: 0.5,
      y: 0.5,
      color: "#2563EB",
      label: "Inicial",
      comentario: "Observación inicial",
    });

    await expect(
      peer.mutation(api.planos.updateAnnotation, {
        anotacion_id: annId,
        comentario: "Intento no autorizado",
      }),
    ).rejects.toThrow(/autor o un administrador/i);

    await author.mutation(api.planos.updateAnnotation, {
      anotacion_id: annId,
      comentario: "Observación actualizada",
      label: "Actualizada",
      color: "#DC2626",
    });

    const afterAuthorEdit = await t.run((ctx) => ctx.db.get(annId));
    expect(afterAuthorEdit?.comentario).toBe("Observación actualizada");
    expect(afterAuthorEdit?.label).toBe("Actualizada");
    expect(afterAuthorEdit?.color).toBe("#DC2626");

    await admin.mutation(api.planos.updateAnnotation, {
      anotacion_id: annId,
      comentario: "Ajustado por admin",
    });
    const afterAdminEdit = await t.run((ctx) => ctx.db.get(annId));
    expect(afterAdminEdit?.comentario).toBe("Ajustado por admin");

    const historyRows = await t.run((ctx) =>
      ctx.db
        .query("entity_change_history")
        .withIndex("by_entity_created", (q) => q.eq("entity_type", "plano").eq("entity_id", String(planId)))
        .collect(),
    );
    expect(historyRows.some((row) => row.action === "updated")).toBe(true);
  });

  it("links annotations to their originating revision storage across replacePlanFile", async () => {
    const { t, projectId, pdfStorageV1, pdfStorageV2 } = await seedProjectWithUsers();
    const author = t.withIdentity({ subject: "u-author" });

    const planId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: pdfStorageV1,
      nombre_archivo: "A-200-v1.pdf",
      titulo: "Fachada",
      revision: "01",
      status: "Vigente",
      type: "application/pdf",
      size: 1000,
    });

    const oldAnnId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "pin",
      x: 0.3,
      y: 0.3,
      comentario: "Obs en rev 01",
    });

    await author.mutation(api.planos.replacePlanFile, {
      plano_id: planId,
      storage_id: pdfStorageV2,
      nombre_archivo: "A-200-v2.pdf",
      type: "application/pdf",
      size: 1200,
      revision: "02",
      nota: "Actualización de cancelería",
    });

    const newAnnId = await author.mutation(api.planos.createAnnotation, {
      plano_id: planId,
      pagina: 1,
      tipo: "pin",
      x: 0.6,
      y: 0.6,
      comentario: "Obs en rev 02",
    });

    const revisions = await author.query(api.planos.getRevisions, { plano_id: planId });
    expect(revisions).toHaveLength(1);
    expect(revisions[0].storage_id).toBe(pdfStorageV1);

    const detail = await author.query(api.planos.getDetail, { plano_id: planId });
    const oldAnn = detail.annotations.find((a) => a._id === oldAnnId);
    const newAnn = detail.annotations.find((a) => a._id === newAnnId);
    expect(oldAnn?.revision_storage_id).toBe(pdfStorageV1);
    expect(oldAnn?.revision_creada).toBe("01");
    expect(newAnn?.revision_storage_id).toBe(pdfStorageV2);
    expect(newAnn?.revision_creada).toBe("02");
  });

  it("supports renameFolder, deleteFolder (empty only), and movePlanToFolder with PDF rule", async () => {
    const { t, projectId, pdfStorageV1, imgStorage } = await seedProjectWithUsers();
    const author = t.withIdentity({ subject: "u-author" });

    const folderA = await author.mutation(api.planos.createFolder, {
      proyecto: projectId,
      nombre: "Arquitectura",
    });
    const folderB = await author.mutation(api.planos.createFolder, {
      proyecto: projectId,
      nombre: "Estructura",
    });

    await author.mutation(api.planos.renameFolder, {
      carpeta_id: folderB,
      nombre: "Estructural",
    });
    const folders = await author.query(api.planos.getFoldersByProject, { proyecto: projectId });
    expect(folders.map((f) => f.nombre)).toContain("Estructural");

    const pdfPlanId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: pdfStorageV1,
      nombre_archivo: "planta.pdf",
      titulo: "Planta",
      status: "Vigente",
      type: "application/pdf",
      size: 500,
    });
    const imgPlanId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: imgStorage,
      nombre_archivo: "croquis.png",
      titulo: "Croquis",
      status: "Vigente",
      type: "image/png",
      size: 500,
    });

    await author.mutation(api.planos.movePlanToFolder, {
      plano_id: pdfPlanId,
      carpeta_id: folderA,
      subruta: "Nivel 1",
    });
    const movedPdf = await t.run((ctx) => ctx.db.get(pdfPlanId));
    expect(movedPdf?.carpeta_id).toBe(folderA);
    expect(movedPdf?.ruta_relativa).toBe("Nivel 1/planta.pdf");

    await expect(
      author.mutation(api.planos.movePlanToFolder, {
        plano_id: imgPlanId,
        carpeta_id: folderA,
      }),
    ).rejects.toThrow(/solo admiten archivos PDF/i);

    await expect(
      author.mutation(api.planos.deleteFolder, { carpeta_id: folderA }),
    ).rejects.toThrow(/mueve los planos/i);

    await author.mutation(api.planos.movePlanToFolder, {
      plano_id: pdfPlanId,
      carpeta_id: undefined,
    });
    const rootPdf = await t.run((ctx) => ctx.db.get(pdfPlanId));
    expect(rootPdf?.carpeta_id).toBeUndefined();

    await author.mutation(api.planos.deleteFolder, { carpeta_id: folderA });
    expect(await t.run((ctx) => ctx.db.get(folderA))).toBeNull();
  });

  it("tracks plan views for viewer role, detects outdated revision reads, and cleans up on delete", async () => {
    const { t, projectId, pdfStorageV1, pdfStorageV2 } = await seedProjectWithUsers();
    const author = t.withIdentity({ subject: "u-author" });
    const viewer = t.withIdentity({ subject: "u-viewer" });

    const planId = await author.mutation(api.planos.create, {
      proyecto: projectId,
      storage_id: pdfStorageV1,
      nombre_archivo: "I-01.pdf",
      titulo: "Instalaciones",
      revision: "01",
      status: "Vigente",
      type: "application/pdf",
      size: 900,
    });

    await viewer.mutation(api.planos.recordPlanView, { plano_id: planId });
    await viewer.mutation(api.planos.recordPlanView, { plano_id: planId }); // upsert same user
    await author.mutation(api.planos.recordPlanView, { plano_id: planId });

    let views = await viewer.query(api.planos.getPlanViews, { plano_id: planId });
    expect(views).toHaveLength(2);
    expect(views.every((v) => v.is_current_revision)).toBe(true);

    await author.mutation(api.planos.replacePlanFile, {
      plano_id: planId,
      storage_id: pdfStorageV2,
      nombre_archivo: "I-01-rev02.pdf",
      type: "application/pdf",
      size: 950,
      revision: "02",
    });

    views = await author.query(api.planos.getPlanViews, { plano_id: planId });
    expect(views.every((v) => v.is_current_revision === false)).toBe(true);

    await author.mutation(api.planos.recordPlanView, { plano_id: planId });
    views = await author.query(api.planos.getPlanViews, { plano_id: planId });
    const authorView = views.find((v) => v.user_name === "Residente Autor");
    expect(authorView?.is_current_revision).toBe(true);
    expect(authorView?.revision).toBe("02");

    await t.mutation(internal.planos.removePlanBatch, { plano_id: planId });
    const remainingViews = await t.run((ctx) =>
      ctx.db
        .query("plano_vistas")
        .withIndex("by_plano_viewed", (q) => q.eq("plano_id", planId))
        .collect(),
    );
    expect(remainingViews).toHaveLength(0);
  });
});
