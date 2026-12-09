import { describe, expect, it } from "vitest";
import {
  assertNonProjectFolder,
  assertProjectFolder,
  assertSalesProjectFolder,
  ensureProjectDocumentRoot,
  ensureSalesProjectDocumentRoot,
  resolveProjectDocumentFolder,
  resolveSalesProjectDocumentFolder,
} from "./projectDocumentFolders";
import { startProjectDocumentMigration, stepProjectDocumentMigration } from "./projectDocumentMigration";
import {
  createWithStorage,
  create,
  createFolder,
  deleteDocument as deleteLibraryDocument,
  getAll as getAllDocuments,
  getDocumentHistory,
  getFileManager,
  getFileManagerMetadata,
  getSalesProjectFileManagerMetadata,
  moveDocument,
  moveFolder,
  replaceDocumentFile,
  update,
  listFileManagerDocuments,
} from "./documentos";
import {
  getAll as getAllSalesDocuments,
  getBySalesProyecto as getSalesDocsByProyecto,
  deleteDocument as deleteSalesDocument,
} from "./sales_documentos";
import {
  create as createPlan,
  getRevisions as getPlanRevisions,
  replacePlanFile,
} from "./planos";
import { createLogEntry, updateLogEntry, uploadBitacoraPhoto } from "./bitacora";
import { applyOfflineOperation } from "./bitacoraOffline";
import { startDirectInvoiceIntake } from "./invoiceAnalysis";
import { projectDocumentFolders, projectDocumentCounts } from "../src/lib/project-document-folders";

// Small indexed database double. Cursors use stable creation IDs, including across moves/deletes.
function database() {
  const tables = new Map();
  let sequence = 0;
  const records = table => tables.get(table) || [];
  const db = {
    normalizeId(table, id) { return id.startsWith(`${table}:`) ? id : null; },
    async insert(table, value) {
      const doc = { ...value, _id: `${table}:${++sequence}`, _creationTime: sequence };
      tables.set(table, [...records(table), doc]);
      return doc._id;
    },
    async get(id) { return [...tables.values()].flat().find(doc => doc._id === id) || null; },
    async patch(id, patch) {
      const doc = await db.get(id);
      if (!doc) throw new Error("missing document");
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete doc[key]; else doc[key] = value;
      }
    },
    async delete(id) {
      for (const [table, docs] of tables) tables.set(table, docs.filter(doc => doc._id !== id));
    },
    query(table) {
      let predicates = [], direction = "asc";
      const result = () => records(table).filter(doc => predicates.every(predicate => predicate(doc)))
        .sort((a, b) => (a._creationTime - b._creationTime) * (direction === "asc" ? 1 : -1));
      const query = {
        withIndex(_name, callback) {
          const q = { eq(key, value) { predicates.push(doc => doc[key] === value); return q; } };
          callback?.(q); return query;
        },
        order(value) { direction = value; return query; },
        async collect() { return result(); },
        async first() { return result()[0] || null; },
        async unique() { const rows = result(); if (rows.length > 1) throw new Error("not unique"); return rows[0] || null; },
        async paginate({ cursor, numItems }) {
          const rows = result().filter(doc => !cursor || doc._creationTime > Number(cursor));
          const page = rows.slice(0, numItems);
          return { page, isDone: rows.length <= numItems, continueCursor: String(page.at(-1)?._creationTime || cursor || 0) };
        },
      };
      return query;
    },
  };
  db.system = { get: db.get };
  const deletedStorageIds = [];
  return {
    db,
    deletedStorageIds,
    auth: { getUserIdentity: async () => ({ subject: "test-user" }) },
    storage: {
      getUrl: async id => `https://files.test/${id}`,
      delete: async id => { deletedStorageIds.push(id); },
    },
    scheduler: { runAfter: async () => "scheduled" },
  };
}

async function fixture() {
  const ctx = database();
  const proyecto = await ctx.db.insert("desarrollos", { nombre: "Larena - Torre I" });
  await ctx.db.insert("users", { clerkId: "test-user", email: "test@example.com", role: "admin", allowed_desarrollos: [] });
  return { ctx, proyecto };
}

async function migrate(ctx, dryRun = false) {
  const id = await startProjectDocumentMigration._handler(ctx, { dryRun });
  let result;
  const changes = [], issues = [];
  for (let i = 0; i < 1000; i++) {
    result = await stepProjectDocumentMigration._handler(ctx, { runId: id });
    changes.push(...result.changes); issues.push(...result.issues);
    if (result.isDone) return { ...result, changes, issues };
  }
  throw new Error("migration did not finish");
}

describe("project document organization", () => {
  it("keeps same-name projects isolated and reuses types despite case, whitespace and rename", async () => {
    const { ctx, proyecto } = await fixture();
    const other = await ctx.db.insert("desarrollos", { nombre: "Larena - Torre I" });
    const first = await resolveProjectDocumentFolder(ctx, proyecto, "Factura");
    expect(await resolveProjectDocumentFolder(ctx, proyecto, "  FACTURA  ")).toEqual(first);
    await ctx.db.patch(first.folder_id, { nombre: "Facturas aprobadas" });
    expect(await resolveProjectDocumentFolder(ctx, proyecto, "factura")).toEqual(first);
    const archive = await createFolder._handler(ctx, { proyecto, nombre: "Archivo" });
    await moveFolder._handler(ctx, { id: first.folder_id, parent_folder_id: archive });
    expect(await resolveProjectDocumentFolder(ctx, proyecto, "factura")).toEqual(first);
    expect((await resolveProjectDocumentFolder(ctx, other, "Factura")).folder_id).not.toBe(first.folder_id);
    await ctx.db.patch(proyecto, { nombre: "Larena nuevo nombre" });
    const root = await ensureProjectDocumentRoot(ctx, proyecto);
    expect((await ctx.db.get(root)).nombre).toBe("Larena nuevo nombre");
  });

  it("classifies normal and legacy loads; honors manual destinations and type updates", async () => {
    const { ctx, proyecto } = await fixture();
    const transaction = await ctx.db.insert("transacciones", { proyecto });
    const input = { proyecto, nombre: "a.pdf", descripcion: "", type: "Factura", storage_id: "storage:1", size: 1 };
    const automatic = await createWithStorage._handler(ctx, input);
    const custom = await createFolder._handler(ctx, { proyecto, nombre: "Contratos especiales" });
    const manual = await createWithStorage._handler(ctx, { ...input, folder_id: custom });
    await update._handler(ctx, { id: automatic, type: "Contrato" });
    await update._handler(ctx, { id: manual, type: "Contrato" });
    expect((await ctx.db.get(manual)).folder_id).toBe(custom);
    expect((await ctx.db.get(manual)).folder_assignment).toBe("manual");
    expect((await ctx.db.get((await ctx.db.get(automatic)).folder_id)).nombre).toBe("Contrato");
    const legacy = await create._handler(ctx, { proyecto, transaccion_id: transaction, nombre: "old.pdf", descripcion: "", image: "https://old.test/file", type: "Factura" });
    expect((await ctx.db.get(legacy)).folder_assignment).toBe("automatic");
    await moveDocument._handler(ctx, { id: automatic, folder_id: custom });
    await update._handler(ctx, { id: automatic, type: "Otro" });
    expect((await ctx.db.get(automatic)).folder_id).toBe(custom);
  });

  it("routes minutes to Minutas and preserves explicit uploads there", async () => {
    const { ctx, proyecto } = await fixture();
    const minute = await resolveProjectDocumentFolder(ctx, proyecto, "Minuta");
    expect(await resolveProjectDocumentFolder(ctx, proyecto, "MINUTAS")).toEqual(minute);
    expect((await ctx.db.get(minute.folder_id)).nombre).toBe("Minutas");
    expect(await resolveProjectDocumentFolder(ctx, proyecto, "Otro", minute.folder_id))
      .toEqual({ folder_id: minute.folder_id, folder_assignment: "manual" });
  });

  it("organizes Bitácora creation, editing and additional photos while retaining their report links", async () => {
    const { ctx, proyecto } = await fixture();
    const partida = await ctx.db.insert("partidas", { proyecto, nombre: "Estructura", nivel: 1 });
    const photo = await ctx.db.insert("_storage", { contentType: "image/png", size: 10 });
    const document = await ctx.db.insert("_storage", { contentType: "application/pdf", size: 10 });
    const logId = await createLogEntry._handler(ctx, {
      proyecto, partida_id: partida, categoria: "Estructura", familias_tags: [], responsable: "Test", fecha: "30/09/2026",
      avance_dia: "Trabajo", imagenes: [photo], documentos: [document], documentosNombres: ["a.pdf"],
    });
    await updateLogEntry._handler(ctx, { logId, imagenes: [photo], documentos: [document] });
    await uploadBitacoraPhoto._handler(ctx, { bitacora_id: logId, storage_id: photo });
    const attachments = await ctx.db.query("documentos").collect();
    expect(attachments).toHaveLength(5);
    for (const attachment of attachments) {
      expect(attachment.bitacora_id).toBe(logId);
      expect(attachment.folder_assignment).toBe("automatic");
      expect((await ctx.db.get(attachment.folder_id)).nombre).toBe(attachment.type);
    }
    expect((await ctx.db.query("document_folders").collect()).filter(folder => folder.system_kind === "document_type")).toHaveLength(2);
  });

  it("organizes offline attachments and preserves operation retry deduplication", async () => {
    const { ctx, proyecto } = await fixture();
    const partida = await ctx.db.insert("partidas", { proyecto, nombre: "Estructura", nivel: 1 });
    const photo = await ctx.db.insert("_storage", { contentType: "image/png", size: 10 });
    const document = await ctx.db.insert("_storage", { contentType: "application/pdf", size: 10 });
    const addedAttachments = [
      { clientId: "photo-1", storageId: photo, kind: "photo", name: "a.png", description: "Evidencia de obra" },
      { clientId: "document-1", storageId: document, kind: "document", name: "a.pdf" },
    ];
    for (const attachment of addedAttachments) await ctx.db.insert("bitacora_upload_reservations", {
      proyecto, operation_id: "offline-op", attachment_id: attachment.clientId, storage_id: attachment.storageId,
    });
    const args = {
      proyecto, operationId: "offline-op", clientId: "offline-log", operation: "create", baseRevision: 0,
      payload: { partida_id: partida, categoria: "Estructura", familias_tags: [], responsable: "Test", fecha: "30/09/2026", avance_dia: "Trabajo" },
      addedAttachments, updatedAttachments: [], removedAttachmentClientIds: [],
    };
    const result = await applyOfflineOperation._handler(ctx, args);
    expect(result.status).toBe("applied");
    expect(await applyOfflineOperation._handler(ctx, args)).toEqual(result);
    const attachments = await ctx.db.query("documentos").collect();
    expect(attachments).toHaveLength(2);
    for (const attachment of attachments) {
      expect(attachment.bitacora_id).toBe(result.logId);
      expect(attachment.folder_assignment).toBe("automatic");
      expect((await ctx.db.get(attachment.folder_id)).nombre).toBe(attachment.type);
    }
  });

  it("organizes direct invoice intake while preserving invoice links and request deduplication", async () => {
    const { ctx, proyecto } = await fixture();
    const args = {
      project_id: proyecto, client_request_id: "invoice-1",
      documents: [{ storage_id: "storage:xml", name: "factura.xml", type: "factura", size: 10, mime_type: "application/xml" }],
    };
    const result = await startDirectInvoiceIntake._handler(ctx, args);
    expect(result.duplicate).toBe(false);
    const repeat = await startDirectInvoiceIntake._handler(ctx, args);
    expect(repeat.duplicate).toBe(true); expect(repeat.invoice_id).toBe(result.invoice_id);
    const documents = await ctx.db.query("documentos").collect();
    expect(documents).toHaveLength(1);
    expect(documents[0].invoice_id).toBe(result.invoice_id);
    expect(documents[0].folder_assignment).toBe("automatic");
    expect((await ctx.db.get(documents[0].folder_id)).type_key).toBe("factura");
  });

  it("rejects foreign destinations, root mutations, cycles and project-changing ancestors", async () => {
    const { ctx, proyecto } = await fixture();
    const other = await ctx.db.insert("desarrollos", { nombre: "Otro" });
    const foreign = (await resolveProjectDocumentFolder(ctx, other, "Otro")).folder_id;
    await expect(resolveProjectDocumentFolder(ctx, proyecto, "Otro", foreign)).rejects.toThrow("no pertenece");
    const root = await ensureProjectDocumentRoot(ctx, proyecto);
    await expect(moveFolder._handler(ctx, { id: root, parent_folder_id: foreign })).rejects.toThrow("raíz");
    const child = await createFolder._handler(ctx, { proyecto, nombre: "Custom" });
    await expect(moveFolder._handler(ctx, { id: child, parent_folder_id: foreign })).rejects.toThrow("no pertenece");
    const nested = await createFolder._handler(ctx, { proyecto, nombre: "Nested", parent_folder_id: child });
    await expect(moveFolder._handler(ctx, { id: child, parent_folder_id: nested })).rejects.toThrow("children");
    const conflict = await ctx.db.insert("document_folders", { proyecto, parent_folder_id: foreign, nombre: "Conflicting" });
    await expect(assertProjectFolder(ctx, conflict, proyecto)).rejects.toThrow("no pertenece");
  });

  it("keeps root and unfiled documents accessible together with correct search and paging", async () => {
    const { ctx, proyecto } = await fixture();
    const root = await ensureProjectDocumentRoot(ctx, proyecto);
    const doc = await ctx.db.insert("documentos", { proyecto, nombre: "root invoice", type: "Factura", descripcion: "", folder_id: root, size: 7 });
    await ctx.db.insert("documentos", { proyecto, nombre: "legacy invoice", type: "Factura", descripcion: "", size: 9 });
    const other = await ctx.db.insert("desarrollos", { nombre: "Other" });
    await ctx.db.insert("documentos", { proyecto: other, nombre: "foreign invoice", type: "Factura", descripcion: "" });
    const page = await listFileManagerDocuments._handler(ctx, { proyecto, page: 1, pageSize: 1, search: "invoice" });
    expect(page.total).toBe(2); expect(page.totalPages).toBe(2); expect(page.totalSize).toBe(16);
    await moveDocument._handler(ctx, { id: doc });
    expect((await ctx.db.get(doc)).folder_assignment).toBe("manual");
    expect((await ctx.db.get(doc)).folder_id).toBe(root);
  });

  it("projects one shared tree for sidebar, breadcrumbs and destination picker without changing stored folders", () => {
    const raw = [{ _id: "root", nombre: "Project" }, { _id: "type", parent_folder_id: "root" }, { _id: "nested", parent_folder_id: "type" }];
    expect(projectDocumentFolders(raw, "root")).toEqual([{ _id: "type", parent_folder_id: undefined }, { _id: "nested", parent_folder_id: "type" }]);
    expect(raw[1].parent_folder_id).toBe("root");
    expect(projectDocumentCounts({ root: 2, rootId: 3, type: 4 }, "rootId")).toEqual({ root: 5, type: 4 });
  });

  it("diagnoses without changing files and migrates twice without losing files or moving custom content", async () => {
    const { ctx, proyecto } = await fixture();
    const root = await ctx.db.insert("document_folders", { nombre: "Larena - Torre I" });
    const custom = await ctx.db.insert("document_folders", { nombre: "Personalizado", parent_folder_id: root });
    const minute1 = await ctx.db.insert("document_folders", { nombre: "MINUTAS LARENA" });
    const minute2 = await ctx.db.insert("document_folders", { nombre: "Minutas", parent_folder_id: root });
    const legacyType = await ctx.db.insert("document_folders", { nombre: "FACTURA", parent_folder_id: root });
    const original = [];
    for (const folder_id of [custom, minute1, minute2, undefined]) {
      original.push(await ctx.db.insert("documentos", { proyecto, nombre: "a.pdf", type: "Otro", folder_id, storage_id: "storage:safe" }));
    }
    original.push(await ctx.db.insert("documentos", { proyecto, nombre: "invoice.pdf", type: "Factura", folder_id: legacyType, storage_id: "storage:safe" }));
    const before = JSON.stringify(await ctx.db.query("document_folders").collect());
    const documentsBefore = JSON.stringify(await ctx.db.query("documentos").collect());
    const dry = await migrate(ctx, true);
    expect(dry.changed).toBeGreaterThan(0);
    expect(JSON.stringify(await ctx.db.query("document_folders").collect())).toBe(before);
    expect(JSON.stringify(await ctx.db.query("documentos").collect())).toBe(documentsBefore);
    const first = await migrate(ctx);
    expect(first.changed).toBeGreaterThan(0);
    expect((await ctx.db.get(custom)).parent_folder_id).toBe(root);
    expect((await ctx.db.get(original[0])).folder_id).toBe(custom);
    const minutes = (await ctx.db.query("document_folders").collect()).filter(folder => folder.nombre === "Minutas");
    expect(minutes).toHaveLength(1); expect(minutes[0].parent_folder_id).toBe(root);
    for (const id of original) expect((await ctx.db.get(id)).storage_id).toBe("storage:safe");
    const second = await migrate(ctx);
    expect(second.changed).toBe(0);
    expect((await ctx.db.query("documentos").collect()).map(doc => doc._id)).toEqual(original);
    await ctx.db.patch(legacyType, { nombre: "Facturas aprobadas" });
    expect((await resolveProjectDocumentFolder(ctx, proyecto, "Factura")).folder_id).toBe(legacyType);
  });

  it("reports shared or unidentified minutes and leaves their contents unchanged", async () => {
    const { ctx, proyecto } = await fixture();
    const other = await ctx.db.insert("desarrollos", { nombre: "Other" });
    const shared = await ctx.db.insert("document_folders", { nombre: "MINUTAS COMPARTIDAS" });
    const unknown = await ctx.db.insert("document_folders", { nombre: "MINUTAS VACÍAS" });
    for (const project of [proyecto, other]) await ctx.db.insert("documentos", { proyecto: project, nombre: "a.pdf", type: "Otro", folder_id: shared });
    const result = await migrate(ctx);
    expect(result.issues.some(issue => issue.includes(shared))).toBe(true);
    expect(result.issues.some(issue => issue.includes(unknown))).toBe(true);
    expect((await ctx.db.get(shared)).parent_folder_id).toBeUndefined();
    expect((await ctx.db.query("documentos").collect()).every(doc => doc.folder_id === shared)).toBe(true);
  });

  it("resumes bounded minute consolidation with more than one document and child-folder batch", async () => {
    const { ctx, proyecto } = await fixture();
    const root = await ensureProjectDocumentRoot(ctx, proyecto);
    const target = (await resolveProjectDocumentFolder(ctx, proyecto, "Minuta")).folder_id;
    const source = await ctx.db.insert("document_folders", { nombre: "MINUTAS LARENA", proyecto });
    for (let i = 0; i < 125; i++) {
      await ctx.db.insert("documentos", { proyecto, folder_id: source, nombre: `${i}.pdf`, type: "Otro" });
      await ctx.db.insert("document_folders", { nombre: `Semana ${i}`, parent_folder_id: source, proyecto });
    }
    const result = await migrate(ctx);
    expect(result.isDone).toBe(true);
    expect(await ctx.db.get(source)).toBeNull();
    expect((await ctx.db.get(target)).parent_folder_id).toBe(root);
    expect((await ctx.db.query("documentos").collect()).filter(doc => doc.folder_id === target)).toHaveLength(125);
    expect((await ctx.db.query("document_folders").collect()).filter(folder => folder.parent_folder_id === target)).toHaveLength(125);
    expect((await migrate(ctx)).changed).toBe(0);
  });

  it("organizes sales project folders, isolates Obra vs Ventas trees, and blocks cross-scope moves", async () => {
    const { ctx, proyecto } = await fixture();
    const salesProject = await ctx.db.insert("sales_projects", { nombre: "Ventas Torre Sur" });
    const otherSales = await ctx.db.insert("sales_projects", { nombre: "Ventas Torre Norte" });
    const salesRoot = await ensureSalesProjectDocumentRoot(ctx, salesProject);
    const salesType = await resolveSalesProjectDocumentFolder(ctx, salesProject, "Factura");
    expect(await resolveSalesProjectDocumentFolder(ctx, salesProject, "  factura ")).toEqual(salesType);
    expect((await ctx.db.get(salesRoot)).nombre).toBe("Ventas Torre Sur");

    const obraFolder = (await resolveProjectDocumentFolder(ctx, proyecto, "Factura")).folder_id;
    const otherSalesFolder = (await resolveSalesProjectDocumentFolder(ctx, otherSales, "Factura")).folder_id;
    await expect(assertSalesProjectFolder(ctx, obraFolder, salesProject)).rejects.toThrow("no pertenece");
    await expect(assertSalesProjectFolder(ctx, otherSalesFolder, salesProject)).rejects.toThrow("no pertenece");
    await expect(assertNonProjectFolder(ctx, salesType.folder_id)).rejects.toThrow("proyecto de ventas");

    const salesDoc = await createWithStorage._handler(ctx, {
      sales_proyecto: salesProject,
      nombre: "contrato.pdf",
      descripcion: "",
      type: "Contrato",
      storage_id: "_storage:s1",
      size: 100,
    });
    expect((await ctx.db.get(salesDoc)).folder_assignment).toBe("automatic");
    await expect(moveDocument._handler(ctx, { id: salesDoc, folder_id: obraFolder })).rejects.toThrow("no pertenece");
  });

  it("enforces auth, sales project scoping, and read-only role restrictions", async () => {
    const { ctx, proyecto } = await fixture();
    const allowedSales = await ctx.db.insert("sales_projects", { nombre: "Permitido" });
    const forbiddenSales = await ctx.db.insert("sales_projects", { nombre: "Restringido" });

    const allowedDoc = await createWithStorage._handler(ctx, {
      sales_proyecto: allowedSales,
      nombre: "permitido.pdf",
      descripcion: "",
      type: "Factura",
      storage_id: "_storage:allowed",
      size: 50,
    });
    const forbiddenDoc = await createWithStorage._handler(ctx, {
      sales_proyecto: forbiddenSales,
      nombre: "restringido.pdf",
      descripcion: "",
      type: "Factura",
      storage_id: "_storage:forbidden",
      size: 50,
    });

    // Unauthenticated access fails on hardened endpoints
    const anonCtx = { ...ctx, auth: { getUserIdentity: async () => null } };
    await expect(getAllSalesDocuments._handler(anonCtx, {})).rejects.toThrow("Not authenticated");
    await expect(getSalesDocsByProyecto._handler(anonCtx, { sales_proyecto_id: allowedSales })).rejects.toThrow("Not authenticated");
    await expect(getAllDocuments._handler(anonCtx, {})).rejects.toThrow("Not authenticated");
    await expect(getFileManager._handler(anonCtx, {})).rejects.toThrow("Not authenticated");
    await expect(getFileManagerMetadata._handler(anonCtx, {})).rejects.toThrow("Not authenticated");
    await expect(listFileManagerDocuments._handler(anonCtx, { page: 1, pageSize: 10 })).rejects.toThrow("Not authenticated");

    // Non-admin user scoped strictly to allowed_sales_projects
    await ctx.db.insert("users", {
      clerkId: "sales-user",
      email: "sales@example.com",
      role: "user",
      allowed_desarrollos: [proyecto],
      allowed_sales_projects: [allowedSales],
    });
    const salesUserCtx = { ...ctx, auth: { getUserIdentity: async () => ({ subject: "sales-user" }) } };

    const visibleSalesDocs = await getAllSalesDocuments._handler(salesUserCtx, {});
    expect(visibleSalesDocs.map((d) => d._id)).toEqual([allowedDoc]);
    expect(visibleSalesDocs[0].url).toBe("https://files.test/_storage:allowed");

    await expect(
      getSalesDocsByProyecto._handler(salesUserCtx, { sales_proyecto_id: forbiddenSales }),
    ).rejects.toThrow("No tienes acceso");
    await expect(
      getSalesProjectFileManagerMetadata._handler(salesUserCtx, { sales_proyecto: forbiddenSales }),
    ).rejects.toThrow("No tienes acceso");
    await expect(
      listFileManagerDocuments._handler(salesUserCtx, { sales_proyecto: forbiddenSales, page: 1, pageSize: 10 }),
    ).rejects.toThrow("No tienes acceso");
    await expect(
      deleteSalesDocument._handler(salesUserCtx, { id: forbiddenDoc }),
    ).rejects.toThrow("No tienes acceso");

    // Viewer cannot delete or replace documents
    await ctx.db.insert("users", {
      clerkId: "viewer-user",
      email: "viewer@example.com",
      role: "viewer",
      allowed_desarrollos: [proyecto],
      allowed_sales_projects: [allowedSales],
    });
    const viewerCtx = { ...ctx, auth: { getUserIdentity: async () => ({ subject: "viewer-user" }) } };
    await expect(deleteSalesDocument._handler(viewerCtx, { id: allowedDoc })).rejects.toThrow("Unauthorized");
    await expect(
      replaceDocumentFile._handler(viewerCtx, {
        id: allowedDoc,
        storage_id: "_storage:new",
        nombre: "nuevo.pdf",
        size: 10,
      }),
    ).rejects.toThrow("Unauthorized");
  });

  it("preserves version history on replaceDocumentFile and cleans unreferenced storage on delete", async () => {
    const { ctx } = await fixture();
    const salesProject = await ctx.db.insert("sales_projects", { nombre: "Ventas Historial" });
    const sharedStorage = "_storage:shared-blob";
    const docA = await createWithStorage._handler(ctx, {
      sales_proyecto: salesProject,
      nombre: "v1.pdf",
      descripcion: "",
      type: "Contrato",
      storage_id: "_storage:v1",
      size: 100,
      mime_type: "application/pdf",
    });
    await createWithStorage._handler(ctx, {
      sales_proyecto: salesProject,
      nombre: "copy1.pdf",
      descripcion: "",
      type: "Contrato",
      storage_id: sharedStorage,
      size: 200,
    });
    const docShared = await createWithStorage._handler(ctx, {
      sales_proyecto: salesProject,
      nombre: "copy2.pdf",
      descripcion: "",
      type: "Contrato",
      storage_id: sharedStorage,
      size: 200,
    });

    await replaceDocumentFile._handler(ctx, {
      id: docA,
      storage_id: "_storage:v2",
      nombre: "v2.pdf",
      size: 150,
      mime_type: "application/pdf",
    });
    const updated = await ctx.db.get(docA);
    expect(updated.nombre).toBe("v2.pdf");
    expect(updated.storage_id).toBe("_storage:v2");

    const history = await getDocumentHistory._handler(ctx, { documento_id: docA });
    expect(history).toHaveLength(1);
    expect(history[0].nombre).toBe("v1.pdf");
    expect(history[0].url).toBe("https://files.test/_storage:v1");

    // Deleting docShared should NOT delete sharedStorage because copy1 still references it
    await deleteSalesDocument._handler(ctx, { id: docShared });
    expect(ctx.deletedStorageIds).not.toContain(sharedStorage);

    // Deleting docA removes both current & history storage blobs when unreferenced
    await deleteLibraryDocument._handler(ctx, { id: docA });
    expect(ctx.deletedStorageIds).toContain("_storage:v1");
    expect(ctx.deletedStorageIds).toContain("_storage:v2");
  });

  it("records plan revisions on replacePlanFile and rejects viewer replacements", async () => {
    const { ctx, proyecto } = await fixture();
    const planoId = await createPlan._handler(ctx, {
      proyecto,
      storage_id: "_storage:plan-r1",
      nombre_archivo: "A-101-r1.pdf",
      titulo: "Planta Baja",
      revision: "Rev. A",
      status: "Vigente",
      type: "application/pdf",
      size: 512,
    });

    await replacePlanFile._handler(ctx, {
      plano_id: planoId,
      storage_id: "_storage:plan-r2",
      nombre_archivo: "A-101-r2.pdf",
      type: "application/pdf",
      size: 640,
      revision: "Rev. B",
      nota: "Ajuste de ejes",
    });

    const updatedPlan = await ctx.db.get(planoId);
    expect(updatedPlan.nombre_archivo).toBe("A-101-r2.pdf");
    expect(updatedPlan.revision).toBe("Rev. B");

    const revisions = await getPlanRevisions._handler(ctx, { plano_id: planoId });
    expect(revisions).toHaveLength(1);
    expect(revisions[0].nombre_archivo).toBe("A-101-r1.pdf");
    expect(revisions[0].revision).toBe("Rev. A");
    expect(revisions[0].nota).toBe("Ajuste de ejes");
    expect(revisions[0].url).toBe("https://files.test/_storage:plan-r1");

    await ctx.db.insert("users", {
      clerkId: "viewer-user",
      email: "viewer@example.com",
      role: "viewer",
      allowed_desarrollos: [proyecto],
    });
    const viewerCtx = { ...ctx, auth: { getUserIdentity: async () => ({ subject: "viewer-user" }) } };
    await expect(
      replacePlanFile._handler(viewerCtx, {
        plano_id: planoId,
        storage_id: "_storage:plan-r3",
        nombre_archivo: "A-101-r3.pdf",
        type: "application/pdf",
        size: 700,
      }),
    ).rejects.toThrow("Viewer role is read-only");
  });

});
