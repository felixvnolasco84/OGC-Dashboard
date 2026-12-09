import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api } from "./_generated/api";
import {
  addPhotoComment,
  editPhotoComment,
  deletePhotoComment,
  getPhotoComments,
  getPhotoCommentContext,
} from "./bitacora";
import {
  addComentario,
  updateComentario,
  deleteComentario,
  getComentarioContext,
} from "./programa_obra";

// Execute the real handlers and trigger wrapper against transactional, isolated data.
function fixture(role = "user") {
  let tables = {
    users: [
      {
        _id: "actor",
        clerkId: "session",
        role,
        name: "Ana",
        email: "ana@example.test",
        organization_id: "org",
        allowed_desarrollos: ["project"],
      },
    ],
    desarrollos: [
      { _id: "project", organization_id: "org" },
      { _id: "other-project", organization_id: "other" },
    ],
    bitacora: [
      {
        _id: "log",
        proyecto: "project",
        comentarios: "Incidencia original",
        revision: 4,
      },
    ],
    documentos: [
      {
        _id: "photo",
        proyecto: "project",
        bitacora_id: "log",
        type: "bitacora_foto",
        descripcion: "Descripción original",
      },
      {
        _id: "photo2",
        proyecto: "project",
        bitacora_id: "log",
        type: "bitacora_foto",
      },
    ],
    photo_comments: [
      {
        _id: "photo-comment",
        photo_id: "photo",
        user_id: "actor",
        user_name: "Ana",
        comment: "Original",
        created_at: 1,
      },
      {
        _id: "other-comment",
        photo_id: "photo",
        user_id: "other-author",
        user_name: "Luis",
        comment: "Otro autor",
        created_at: 2,
      },
    ],
    programa_obra: [
      {
        _id: "schedule",
        proyecto: "project",
        partida_id: "budget",
        fecha_inicio: "01/10/2026",
        fecha_fin: "31/10/2026",
        peso: 20,
      },
      { _id: "schedule2", proyecto: "project", partida_id: "budget2" },
    ],
    programa_obra_detalle: [
      {
        _id: "family",
        proyecto: "project",
        programa_obra_id: "schedule",
        nivel: 2,
        avance_porcentaje: 35,
      },
    ],
    programa_obra_comentarios: [
      {
        _id: "program-comment",
        proyecto: "project",
        parent_type: "partida",
        parent_id: "schedule",
        comentario: "Original",
        fecha_inicio: "01/10/2026",
        fecha_fin: "02/10/2026",
        created_by_id: "other-author",
        created_at: 1,
      },
    ],
    comment_operation_receipts: [],
    pagos: [{ _id: "payment", monto: 200 }],
    programa_obra_config: [{ _id: "config", version: 2 }],
    programa_obra_events: [],
  };
  let sequence = 0;
  const list = (table) => (tables[table] ||= []);
  const get = (id) =>
    Object.values(tables)
      .flat()
      .find((row) => row._id === id);
  const writes = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "session" }) },
    db: {
      normalizeId: (table, id) =>
        list(table).some((row) => row._id === id) ? id : null,
      get: async (id) => structuredClone(get(id) || null),
      query(table) {
        const predicates = [];
        const builder = {
          eq(key, value) {
            predicates.push((row) => row[key] === value);
            return builder;
          },
        };
        const query = {
          withIndex(_name, fn) {
            fn(builder);
            return query;
          },
          collect: async () =>
            structuredClone(
              list(table).filter((row) => predicates.every((fn) => fn(row))),
            ),
          first: async () => (await query.collect())[0] || null,
          unique: async () => (await query.collect())[0] || null,
        };
        return query;
      },
      insert: async (table, fields) => {
        const id = `${table}-${++sequence}`;
        writes.push(["insert", table]);
        list(table).push({
          _id: id,
          _creationTime: sequence,
          ...structuredClone(fields),
        });
        return id;
      },
      patch: async (id, fields) => {
        writes.push(["patch", id]);
        Object.assign(get(id), structuredClone(fields));
      },
      delete: async (id) => {
        writes.push(["delete", id]);
        for (const table of Object.keys(tables))
          tables[table] = list(table).filter((row) => row._id !== id);
      },
    },
  };
  const call = async (handler, args) => {
    const before = structuredClone(tables),
      count = writes.length;
    try {
      return await handler._handler(ctx, args);
    } catch (error) {
      tables = before;
      writes.splice(count);
      throw error;
    }
  };
  const photoArgs = (operationId = "photo-operation-1") => ({
    photoId: "photo",
    commentId: "photo-comment",
    expectedRevision: 1,
    operationId,
  });
  const programArgs = (operation_id = "program-operation-1") => ({
    proyecto: "project",
    parent_type: "partida",
    parent_id: "schedule",
    comentario_id: "program-comment",
    expected_revision: 1,
    operation_id,
  });
  const invariants = () =>
    structuredClone([
      get("log"),
      get("photo"),
      list("programa_obra"),
      list("programa_obra_detalle"),
      list("pagos"),
      list("programa_obra_config"),
      list("programa_obra_events"),
    ]);
  return { get, list, call, writes, photoArgs, programArgs, invariants };
}

describe("comments: permissions, reviewed persistence and retry receipts", () => {
  it("runs the existing Bitácora and report regression assertions with the bundler resolver", async () => {
    await import("../scripts/test-bitacora-rules.mjs");
    await import("../scripts/test-reporting-rules.mjs");
  });
  it("validates real API arguments and persists retries transactionally with the actual schema", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));
    const ids = await t.run(async (ctx) => {
      const project = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto",
        descripcion: "Prueba",
        image: "",
        organization_id: "org",
      });
      const actor = await ctx.db.insert("users", {
        clerkId: "session",
        role: "user",
        name: "Ana",
        email: "ana@example.test",
        organization_id: "org",
        allowed_desarrollos: [project],
        created_at: 1,
      });
      const budget = await ctx.db.insert("partidas", {
        nivel: 1,
        nombre: "Estructura",
        familia: "",
        sub_partida: "",
        unidad: "m2",
        cantidad: 1,
        precio_unitario: 100,
        presupuesto_original: 100,
        presupuesto_aprobado: 100,
        pagado: 0,
        archivo_origen: "fixture",
        proyecto: project,
      });
      const log = await ctx.db.insert("bitacora", {
        proyecto: project,
        categoria: "Estructura",
        partida_id: budget,
        familias_tags: [],
        responsable: "Ana",
        fecha: "13/10/2026",
        avance_dia: "Inspección",
        uploaded_at: 1,
      });
      const photo = await ctx.db.insert("documentos", {
        nombre: "Foto",
        descripcion: "Descripción",
        type: "bitacora_foto",
        proyecto: project,
        bitacora_id: log,
      });
      const schedule = await ctx.db.insert("programa_obra", {
        proyecto: project,
        partida_id: budget,
      });
      return { project, actor, photo, schedule };
    });
    const actor = t.withIdentity({ subject: "session" });
    const photoArgs = {
      photoId: ids.photo,
      comment: "Publicado",
      operationId: "api-photo-add-1",
    };
    const photoId = await actor.mutation(
      api.bitacora.addPhotoComment,
      photoArgs,
    );
    expect(await actor.mutation(api.bitacora.addPhotoComment, photoArgs)).toBe(
      photoId,
    );
    const programArgs = {
      proyecto: ids.project,
      parent_type: "partida",
      parent_id: ids.schedule,
      comentario: "Programa",
      fecha_inicio: "2026-10-13",
      fecha_fin: "2026-10-14",
      operation_id: "api-program-add-1",
    };
    const programId = await actor.mutation(
      api.programa_obra.addComentario,
      programArgs,
    );
    expect(
      await actor.mutation(api.programa_obra.addComentario, programArgs),
    ).toBe(programId);
    await expect(
      actor.mutation(api.bitacora.deletePhotoComment, { commentId: photoId }),
    ).rejects.toThrow();
    const deleteArgs = {
      commentId: photoId,
      photoId: ids.photo,
      expectedRevision: 1,
      operationId: "api-photo-delete-1",
    };
    await actor.mutation(api.bitacora.deletePhotoComment, deleteArgs);
    await actor.mutation(api.bitacora.deletePhotoComment, deleteArgs);
    expect(
      await t.run((ctx) => ctx.db.query("photo_comments").collect()),
    ).toHaveLength(0);
    expect(
      await t.run((ctx) => ctx.db.query("programa_obra_comentarios").collect()),
    ).toHaveLength(1);
    expect(
      await t.run((ctx) =>
        ctx.db.query("comment_operation_receipts").collect(),
      ),
    ).toHaveLength(3);
  });
  it.each(["admin", "user", "finance", "contratista"])(
    "allows photo publication for %s, trims and deduplicates retries",
    async (role) => {
      const f = fixture(role),
        before = f.invariants();
      const args = {
        photoId: "photo",
        comment: "  Publicado  ",
        operationId: "publish-photo-1",
      };
      const id = await f.call(addPhotoComment, args);
      expect(await f.call(addPhotoComment, args)).toBe(id);
      expect(f.get(id)).toMatchObject({
        comment: "Publicado",
        revision: 1,
        user_id: "actor",
      });
      expect(f.list("photo_comments")).toHaveLength(3);
      expect(f.invariants()).toEqual(before);
      expect(f.list("comment_operation_receipts")[0].fingerprint).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(
        JSON.stringify(f.list("comment_operation_receipts")),
      ).not.toContain("Publicado");
    },
  );
  it.each(["viewer", "almacenista", "unknown"])(
    "rejects photo creation for %s",
    async (role) => {
      const f = fixture(role);
      await expect(
        f.call(addPhotoComment, {
          photoId: "photo",
          comment: "Texto",
          operationId: "publish-photo-1",
        }),
      ).rejects.toThrow();
      expect(f.writes).toHaveLength(0);
    },
  );
  it("only allows photo author or role admin to edit/delete and exposes the same UI capability", async () => {
    const f = fixture(),
      before = f.invariants();
    expect(
      (await f.call(getPhotoComments, { photoId: "photo" })).map(
        (c) => c.can_manage,
      ),
    ).toEqual([true, false]);
    await expect(
      f.call(editPhotoComment, {
        ...f.photoArgs(),
        commentId: "other-comment",
        comment: "Propuesto",
      }),
    ).rejects.toThrow(/autor/);
    await expect(
      f.call(deletePhotoComment, {
        ...f.photoArgs(),
        commentId: "other-comment",
      }),
    ).rejects.toThrow(/autor/);
    await f.call(editPhotoComment, { ...f.photoArgs(), comment: "Propuesto" });
    expect(f.get("photo-comment")).toMatchObject({
      comment: "Propuesto",
      revision: 2,
    });
    expect(f.invariants()).toEqual(before);
    f.get("actor").role = "admin";
    await f.call(deletePhotoComment, {
      ...f.photoArgs("admin-delete-1"),
      commentId: "other-comment",
    });
    expect(f.get("other-comment")).toBeUndefined();
  });
  it("rejects stale photo edit/delete and changed destinations without writes", async () => {
    const f = fixture();
    f.get("photo-comment").revision = 2;
    await expect(
      f.call(editPhotoComment, { ...f.photoArgs(), comment: "Texto" }),
    ).rejects.toThrow(/cambió/);
    await expect(f.call(deletePhotoComment, f.photoArgs())).rejects.toThrow(
      /cambió/,
    );
    await expect(
      f.call(deletePhotoComment, { ...f.photoArgs(), photoId: "photo2" }),
    ).rejects.toThrow(/otra fotografía/);
    expect(f.writes).toHaveLength(0);
  });
  it.each(["photo", "log"])(
    "rejects tombstoned %s and returns unavailable without exposing comments",
    async (id) => {
      const f = fixture();
      f.get(id).deleted_at = 1;
      await expect(
        f.call(addPhotoComment, {
          photoId: "photo",
          comment: "Texto",
          operationId: "publish-photo-1",
        }),
      ).rejects.toThrow(/disponibles/);
      await expect(f.call(deletePhotoComment, f.photoArgs())).rejects.toThrow(
        /disponibles/,
      );
      expect(await f.call(getPhotoComments, { photoId: "photo" })).toEqual([]);
      expect(
        await f.call(getPhotoCommentContext, { photoId: "photo" }),
      ).toEqual({ available: false, canCreate: false });
      expect(f.writes).toHaveLength(0);
    },
  );
  it("rejects empty and oversized text in both modules", async () => {
    for (const text of ["  ", "x".repeat(5001)]) {
      const f = fixture();
      await expect(
        f.call(addPhotoComment, {
          photoId: "photo",
          comment: text,
          operationId: "invalid-photo-1",
        }),
      ).rejects.toThrow();
      await expect(
        f.call(editPhotoComment, { ...f.photoArgs(), comment: text }),
      ).rejects.toThrow();
      await expect(
        f.call(addComentario, {
          ...f.programArgs(),
          comentario: text,
          fecha_inicio: "01/10/2026",
          fecha_fin: "02/10/2026",
        }),
      ).rejects.toThrow();
      await expect(
        f.call(updateComentario, { ...f.programArgs(), comentario: text }),
      ).rejects.toThrow();
      expect(f.writes).toHaveLength(0);
    }
  });
  it("preserves shared program authorship permissions and future ranges, normalizing dates", async () => {
    const f = fixture(),
      before = f.invariants();
    const args = {
      ...f.programArgs(),
      comentario: "  Nuevo  ",
      fecha_inicio: "2028-01-01",
      fecha_fin: "2028-01-01",
    };
    const id = await f.call(addComentario, args);
    expect(await f.call(addComentario, args)).toBe(id);
    expect(f.get(id)).toMatchObject({
      comentario: "Nuevo",
      fecha_inicio: "01/01/2028",
      fecha_fin: "01/01/2028",
      revision: 1,
    });
    await f.call(updateComentario, {
      ...f.programArgs("program-edit-1"),
      comentario: "Edición por otra persona",
    });
    expect(f.get("program-comment")).toMatchObject({
      revision: 2,
      comentario: "Edición por otra persona",
    });
    expect(f.invariants()).toEqual(before);
  });
  it.each(["viewer", "almacenista"])(
    "rejects every program write for %s",
    async (role) => {
      const f = fixture(role);
      await expect(
        f.call(addComentario, {
          ...f.programArgs(),
          comentario: "Texto",
          fecha_inicio: "01/10/2026",
          fecha_fin: "02/10/2026",
        }),
      ).rejects.toThrow();
      await expect(
        f.call(updateComentario, { ...f.programArgs(), comentario: "Texto" }),
      ).rejects.toThrow();
      await expect(f.call(deleteComentario, f.programArgs())).rejects.toThrow();
      expect(await f.call(getComentarioContext, f.programArgs())).toMatchObject(
        { available: true, canWrite: false },
      );
      expect(f.writes).toHaveLength(0);
    },
  );
  it.each([
    ["31/02/2026", "01/03/2026"],
    ["2026-10-03", "2026-10-01"],
    ["1/10/2026", "02/10/2026"],
  ])("rejects invalid date range %s — %s", async (start, finish) => {
    const f = fixture();
    await expect(
      f.call(addComentario, {
        ...f.programArgs(),
        comentario: "Texto",
        fecha_inicio: start,
        fecha_fin: finish,
      }),
    ).rejects.toThrow();
    await expect(
      f.call(updateComentario, {
        ...f.programArgs(),
        fecha_inicio: start,
        fecha_fin: finish,
      }),
    ).rejects.toThrow();
    expect(f.writes).toHaveLength(0);
  });
  it("rejects stale program revisions, different parents and archived family destinations", async () => {
    const f = fixture();
    f.get("program-comment").revision = 2;
    await expect(
      f.call(updateComentario, { ...f.programArgs(), comentario: "Texto" }),
    ).rejects.toThrow(/cambió/);
    await expect(f.call(deleteComentario, f.programArgs())).rejects.toThrow(
      /cambió/,
    );
    await expect(
      f.call(deleteComentario, { ...f.programArgs(), parent_id: "schedule2" }),
    ).rejects.toThrow(/otra partida/);
    f.get("schedule").archived = true;
    await expect(
      f.call(addComentario, {
        ...f.programArgs(),
        parent_type: "familia",
        parent_id: "family",
        comentario: "Texto",
        fecha_inicio: "01/10/2026",
        fecha_fin: "02/10/2026",
      }),
    ).rejects.toThrow(/disponible/);
    expect(f.writes).toHaveLength(0);
  });
  it("deduplicates delete after physical removal and edit after revision increment", async () => {
    const f = fixture();
    const photo = { ...f.photoArgs(), comment: "Propuesto" };
    await f.call(editPhotoComment, photo);
    await f.call(editPhotoComment, photo);
    expect(f.get("photo-comment").revision).toBe(2);
    const remove = { ...f.photoArgs("delete-photo-1"), expectedRevision: 2 };
    await f.call(deletePhotoComment, remove);
    await f.call(deletePhotoComment, remove);
    const program = f.programArgs();
    await f.call(deleteComentario, program);
    await f.call(deleteComentario, program);
    expect(f.writes.filter(([op]) => op === "delete")).toHaveLength(2);
    expect(f.list("comment_operation_receipts")).toHaveLength(3);
  });
  it("rejects token reuse for a different payload and rechecks permissions on retry", async () => {
    const f = fixture(),
      args = {
        photoId: "photo",
        comment: "Texto",
        operationId: "same-operation-1",
      };
    await f.call(addPhotoComment, args);
    await expect(
      f.call(addPhotoComment, { ...args, comment: "Diferente" }),
    ).rejects.toThrow(/otra solicitud/);
    f.get("actor").role = "viewer";
    await expect(f.call(addPhotoComment, args)).rejects.toThrow();
    expect(f.list("photo_comments")).toHaveLength(3);
  });
  it("rechecks project access, hides inaccessible queries and keeps unrelated records", async () => {
    const f = fixture();
    f.get("actor").allowed_desarrollos = [];
    f.get("actor").organization_id = "different";
    await expect(f.call(deletePhotoComment, f.photoArgs())).rejects.toThrow();
    await expect(f.call(deleteComentario, f.programArgs())).rejects.toThrow();
    expect(
      await f.call(getPhotoCommentContext, { photoId: "photo" }),
    ).toMatchObject({ available: false });
    expect(await f.call(getComentarioContext, f.programArgs())).toMatchObject({
      available: false,
    });
    expect(f.writes).toHaveLength(0);
  });
  it("does not patch or increment a revision for unchanged saves", async () => {
    const f = fixture();
    await f.call(editPhotoComment, { ...f.photoArgs(), comment: " Original " });
    await f.call(updateComentario, {
      ...f.programArgs(),
      comentario: "Original",
      fecha_inicio: "2026-10-01",
      fecha_fin: "2026-10-02",
    });
    expect(f.writes.filter(([op]) => op === "patch")).toHaveLength(0);
  });
});

describe("unified robust comments across Planos, Tareas, RFIs, Requisiciones and generalized scopes", () => {
  const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  async function setupProjectWorkspace() {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const projectA = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto A",
        descripcion: "A",
        image: "",
        organization_id: "org-1",
      });
      const projectB = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto B",
        descripcion: "B",
        image: "",
        organization_id: "org-2",
      });
      const admin = await ctx.db.insert("users", {
        clerkId: "admin",
        role: "admin",
        name: "Admin Uno",
        email: "admin@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const user = await ctx.db.insert("users", {
        clerkId: "user",
        role: "user",
        name: "Usuario Uno",
        email: "user@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const otherUser = await ctx.db.insert("users", {
        clerkId: "other",
        role: "user",
        name: "Usuario Dos",
        email: "other@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const contratista = await ctx.db.insert("users", {
        clerkId: "contratista",
        role: "contratista",
        name: "Contratista Uno",
        email: "contratista@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const almacenista = await ctx.db.insert("users", {
        clerkId: "almacenista",
        role: "almacenista",
        name: "Almacenista Uno",
        email: "almacenista@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const finance = await ctx.db.insert("users", {
        clerkId: "finance",
        role: "finance",
        name: "Finanzas Uno",
        email: "finance@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const viewer = await ctx.db.insert("users", {
        clerkId: "viewer",
        role: "viewer",
        name: "Viewer Uno",
        email: "viewer@example.test",
        organization_id: "org-1",
        allowed_desarrollos: [projectA],
        created_at: 1,
      });
      const outsider = await ctx.db.insert("users", {
        clerkId: "outsider",
        role: "user",
        name: "Externo",
        email: "outsider@example.test",
        organization_id: "org-2",
        allowed_desarrollos: [projectB],
        created_at: 1,
      });
      const partida = await ctx.db.insert("partidas", {
        nivel: 1,
        nombre: "Obra",
        familia: "",
        sub_partida: "",
        unidad: "m2",
        cantidad: 1,
        precio_unitario: 100,
        presupuesto_original: 100,
        presupuesto_aprobado: 100,
        pagado: 0,
        archivo_origen: "test",
        proyecto: projectA,
      });
      const storageId = await ctx.storage.store(new Blob(["pdf"]));
      const plano = await ctx.db.insert("planos", {
        proyecto: projectA,
        storage_id: storageId,
        nombre_archivo: "plano.pdf",
        titulo: "Plano Arquitectónico",
        status: "Vigente",
        type: "application/pdf",
        size: 100,
        uploaded_by_id: admin,
        uploaded_by_name: "Admin Uno",
        annotation_count: 0,
        open_annotation_count: 0,
        comment_count: 0,
        created_at: 1,
      });
      const legacyPlanoComment = await ctx.db.insert("plano_comentarios", {
        plano_id: plano,
        proyecto: projectA,
        user_id: user,
        user_name: "Usuario Uno",
        comentario: "Comentario legacy",
        created_at: 1,
      });
      await ctx.db.patch(plano, { comment_count: 1 });
      const taskProject = await ctx.db.insert("tareas", {
        proyecto: projectA,
        organization_id: "org-1",
        tipo: "tarea",
        titulo: "Tarea de Proyecto",
        asignados: [user],
        partidas: [],
        created_by_id: admin,
        created_by_name: "Admin Uno",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      const taskGeneral = await ctx.db.insert("tareas", {
        organization_id: "org-1",
        tipo: "minuta",
        origen: "sistema",
        titulo: "Minuta General",
        asignados: [user],
        partidas: [],
        created_by_id: admin,
        created_by_name: "Admin Uno",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      const legacyTaskComment = await ctx.db.insert("tarea_comments", {
        tarea_id: taskProject,
        proyecto: projectA,
        organization_id: "org-1",
        user_id: user,
        user_name: "Usuario Uno",
        comment: "Legacy tarea",
        created_at: 1,
      });
      const rfi = await ctx.db.insert("rfis", {
        proyecto: projectA,
        prefix: "RFI",
        number: 1,
        revision_number: 0,
        subject: "Duda estructural",
        question: "¿Confirmar armado?",
        status: "open",
        creator_id: admin,
        rfi_manager_id: admin,
        assignee_ids: [user],
        required_assignee_ids: [],
        distribution_user_ids: [],
        is_private: true,
        cost_impact: "no",
        schedule_impact: "no",
        created_at: 1,
        updated_at: 1,
      });
      const reqOwn = await ctx.db.insert("requisiciones", {
        proyecto: projectA,
        folio: "REQ-001",
        tipo: "material",
        solicitante_id: contratista,
        solicitante_nombre: "Contratista Uno",
        fecha_solicitud: "10/10/2026",
        status: "En proceso",
        status_entrega: "Pendiente",
        status_revision: "Pendiente de revisión",
        created_at: 1,
      });
      const reqOther = await ctx.db.insert("requisiciones", {
        proyecto: projectA,
        folio: "REQ-002",
        tipo: "material",
        solicitante_id: user,
        solicitante_nombre: "Usuario Uno",
        fecha_solicitud: "10/10/2026",
        status: "En proceso",
        status_entrega: "Pendiente",
        status_revision: "Pendiente de revisión",
        created_at: 1,
      });
      return {
        projectA,
        projectB,
        admin,
        user,
        otherUser,
        contratista,
        almacenista,
        finance,
        viewer,
        outsider,
        partida,
        plano,
        legacyPlanoComment,
        taskProject,
        taskGeneral,
        legacyTaskComment,
        rfi,
        reqOwn,
        reqOther,
      };
    });
    const as = (subject) => t.withIdentity({ subject });
    return { t, ids, as };
  }

  it("generalizes commentOperation receipts across project, org and legacy receipts without collisions", async () => {
    const { t, ids, as } = await setupProjectWorkspace();
    const { commentOperation } = await import("./commentOperations");
    const legacyOp = "legacy-receipt-op-1";

    await t.run(async (ctx) => {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(["photo-add", "p1", "Hola"])),
      );
      const hash = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      await ctx.db.insert("comment_operation_receipts", {
        user_id: ids.user,
        proyecto: ids.projectA,
        operation_id: legacyOp,
        fingerprint: hash,
        result_id: "legacy-res-1",
        created_at: 1,
      });
    });

    await t.run(async (ctx) => {
      // Same project and payload reuses legacy receipt without scope_key
      const reused = await commentOperation(
        ctx,
        ids.user,
        ids.projectA,
        legacyOp,
        JSON.stringify(["photo-add", "p1", "Hola"]),
        async () => {
          throw new Error("Should not rerun");
        },
      );
      expect(reused).toBe("legacy-res-1");

      // Different project rejects same operationId
      await expect(
        commentOperation(
          ctx,
          ids.user,
          ids.projectB,
          legacyOp,
          JSON.stringify(["photo-add", "p1", "Hola"]),
          async () => "x",
        ),
      ).rejects.toThrow(/otra solicitud/);

      // Org scope rejects reuse with project scope
      await expect(
        commentOperation(
          ctx,
          ids.user,
          { organizationId: "org-1" },
          legacyOp,
          JSON.stringify(["photo-add", "p1", "Hola"]),
          async () => "x",
        ),
      ).rejects.toThrow(/otra solicitud/);
    });

    // Org scope works cleanly on its own and blocks cross-org reuse
    await as("user").mutation(api.tareas.addComment, {
      id: ids.taskGeneral,
      comment: "Seguimiento minuta",
      operationId: "org-scope-op-1",
    });
    await expect(
      t.run(async (ctx) =>
        commentOperation(
          ctx,
          ids.user,
          { organizationId: "org-2" },
          "org-scope-op-1",
          JSON.stringify(["task-add", ids.taskGeneral, "Seguimiento minuta"]),
          async () => "x",
        ),
      ),
    ).rejects.toThrow(/otra solicitud/);
  });

  it("enforces Planos idempotency, 5000 limit, revision conflicts, mention sync, and counter integrity", async () => {
    const { t, ids, as } = await setupProjectWorkspace();

    const addArgs = {
      plano_id: ids.plano,
      comentario: `  ${"a".repeat(5000)}  `,
      operationId: "plano-add-max-1",
    };
    const commentId = await as("user").mutation(api.planos.addComment, addArgs);
    expect(await as("user").mutation(api.planos.addComment, addArgs)).toBe(
      commentId,
    );
    expect((await t.run((ctx) => ctx.db.get(ids.plano))).comment_count).toBe(2);

    await expect(
      as("user").mutation(api.planos.addComment, {
        plano_id: ids.plano,
        comentario: "a".repeat(5001),
        operationId: "plano-add-over-1",
      }),
    ).rejects.toThrow(/5000/);

    await expect(
      as("viewer").mutation(api.planos.addComment, {
        plano_id: ids.plano,
        comentario: "Bloqueado",
        operationId: "plano-add-viewer-1",
      }),
    ).rejects.toThrow();

    // Non-author cannot edit legacy comment
    await expect(
      as("other").mutation(api.planos.editComment, {
        comentario_id: ids.legacyPlanoComment,
        plano_id: ids.plano,
        comentario: "Intento ajeno",
        expectedRevision: 1,
        operationId: "plano-edit-other-1",
      }),
    ).rejects.toThrow(/autor/);

    // Author edits legacy comment (revision undefined -> 1 -> 2), adding mention
    await as("user").mutation(api.planos.editComment, {
      comentario_id: ids.legacyPlanoComment,
      plano_id: ids.plano,
      comentario: "Revisar @Usuario Dos",
      expectedRevision: 1,
      operationId: "plano-edit-1",
      mentions: [{ user_id: ids.otherUser, start: 8, end: 20, label: "@Usuario Dos" }],
    });
    expect(await t.run((ctx) => ctx.db.get(ids.legacyPlanoComment))).toMatchObject({
      comentario: "Revisar @Usuario Dos",
      revision: 2,
    });
    // Stale expectedRevision fails
    await expect(
      as("user").mutation(api.planos.editComment, {
        comentario_id: ids.legacyPlanoComment,
        plano_id: ids.plano,
        comentario: "Stale",
        expectedRevision: 1,
        operationId: "plano-edit-stale-1",
      }),
    ).rejects.toThrow(/cambió/);

    // Admin can delete with current revision, and retry does not double-decrement counter
    const delArgs = {
      comentario_id: ids.legacyPlanoComment,
      plano_id: ids.plano,
      expectedRevision: 2,
      operationId: "plano-del-1",
    };
    await as("admin").mutation(api.planos.removeComment, delArgs);
    await as("admin").mutation(api.planos.removeComment, delArgs);
    expect((await t.run((ctx) => ctx.db.get(ids.plano))).comment_count).toBe(1);
    expect(
      await t.run((ctx) => ctx.db.query("mention_notifications").collect()),
    ).toHaveLength(0);

    const detail = await as("user").query(api.planos.getDetail, {
      plano_id: ids.plano,
    });
    expect(detail.comments).toHaveLength(1);
    expect(detail.comments[0]).toMatchObject({ revision: 1, can_manage: true });
  });

  it("enforces Tareas & Minutas idempotency, org scope, edit email delta only, and history", async () => {
    const { t, ids, as } = await setupProjectWorkspace();

    // General org minuta add + retry
    const genAddArgs = {
      id: ids.taskGeneral,
      comment: "Acuerdo @Usuario Dos",
      operationId: "task-gen-add-1",
      mentions: [{ user_id: ids.otherUser, start: 8, end: 20, label: "@Usuario Dos" }],
    };
    const genCommentId = await as("user").mutation(api.tareas.addComment, genAddArgs);
    expect(await as("user").mutation(api.tareas.addComment, genAddArgs)).toBe(
      genCommentId,
    );

    // Edit general minuta comment keeping Usuario Dos and adding Contratista Uno -> only Contratista Uno gets new email
    await as("user").mutation(api.tareas.editComment, {
      id: genCommentId,
      tarea_id: ids.taskGeneral,
      comment: "Acuerdo @Usuario Dos y @Contratista Uno",
      expectedRevision: 1,
      operationId: "task-gen-edit-1",
      mentions: [
        { user_id: ids.otherUser, start: 8, end: 20, label: "@Usuario Dos" },
        { user_id: ids.contratista, start: 23, end: 39, label: "@Contratista Uno" },
      ],
    });
    const scheduled = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    const editMentionJobs = scheduled.filter(
      (job) =>
        job.args?.[0]?.operationKey ===
        `mention-edit:${ids.taskGeneral}:${genCommentId}:r2`,
    );
    expect(editMentionJobs).toHaveLength(1);
    expect(editMentionJobs[0].args[0]).toMatchObject({
      type: "mentioned",
      recipientIds: [ids.contratista],
    });

    // Stale edit on legacy project comment fails
    await as("user").mutation(api.tareas.editComment, {
      id: ids.legacyTaskComment,
      tarea_id: ids.taskProject,
      comment: "Editado",
      expectedRevision: 1,
      operationId: "task-proj-edit-1",
    });
    await expect(
      as("user").mutation(api.tareas.editComment, {
        id: ids.legacyTaskComment,
        tarea_id: ids.taskProject,
        comment: "Stale",
        expectedRevision: 1,
        operationId: "task-proj-edit-2",
      }),
    ).rejects.toThrow(/cambió/);

    // Delete idempotency + history
    const delArgs = {
      id: ids.legacyTaskComment,
      tarea_id: ids.taskProject,
      expectedRevision: 2,
      operationId: "task-proj-del-1",
    };
    await as("user").mutation(api.tareas.removeComment, delArgs);
    await as("user").mutation(api.tareas.removeComment, delArgs);
    const history = await t.run((ctx) =>
      ctx.db
        .query("tarea_history")
        .withIndex("by_tarea", (q) => q.eq("tarea_id", ids.taskProject))
        .collect(),
    );
    expect(history.filter((h) => h.action === "comment_deleted")).toHaveLength(1);

    // Viewer & almacenista cannot comment
    await expect(
      as("viewer").mutation(api.tareas.addComment, {
        id: ids.taskProject,
        comment: "No",
        operationId: "task-viewer-1",
      }),
    ).rejects.toThrow();
    await expect(
      as("almacenista").mutation(api.tareas.addComment, {
        id: ids.taskProject,
        comment: "No",
        operationId: "task-alm-1",
      }),
    ).rejects.toThrow();
  });

  it("enforces RFI immutable response idempotency, 5000 limit and private access", async () => {
    const { t, ids, as } = await setupProjectWorkspace();

    const respArgs = {
      rfi_id: ids.rfi,
      body: "a".repeat(5000),
      operationId: "rfi-resp-idem-1",
    };
    const respId = await as("user").mutation(api.rfis.addResponse, respArgs);
    expect(await as("user").mutation(api.rfis.addResponse, respArgs)).toBe(
      respId,
    );
    expect(
      await t.run((ctx) => ctx.db.query("rfi_responses").collect()),
    ).toHaveLength(1);
    expect(
      await t.run((ctx) => ctx.db.query("rfi_history").collect()),
    ).toHaveLength(1);

    await expect(
      as("user").mutation(api.rfis.addResponse, {
        rfi_id: ids.rfi,
        body: "a".repeat(5001),
        operationId: "rfi-resp-over-1",
      }),
    ).rejects.toThrow(/5000/);

    // Private RFI still blocks non-participant
    await expect(
      as("contratista").mutation(api.rfis.addResponse, {
        rfi_id: ids.rfi,
        body: "Intento",
        operationId: "rfi-resp-priv-1",
      }),
    ).rejects.toThrow();
  });

  it("supports Requisiciones comments with idempotency, revision, mentions, role matrix, untouched history and cleanup", async () => {
    const { t, ids, as } = await setupProjectWorkspace();

    // Viewer is read-only
    expect(
      await as("viewer").query(api.requisiciones.getComments, {
        requisicion_id: ids.reqOwn,
      }),
    ).toMatchObject({ available: true, canCreate: false, comments: [] });
    await expect(
      as("viewer").mutation(api.requisiciones.addComment, {
        requisicion_id: ids.reqOwn,
        comment: "Viewer",
        operationId: "req-viewer-1",
      }),
    ).rejects.toThrow();

    // Contratista can comment on own req, blocked on other req
    const ownCommentId = await as("contratista").mutation(
      api.requisiciones.addComment,
      {
        requisicion_id: ids.reqOwn,
        comment: "Entrega pendiente @Finanzas Uno",
        operationId: "req-contr-add-1",
        mentions: [{ user_id: ids.finance, start: 18, end: 31, label: "@Finanzas Uno" }],
      },
    );
    expect(
      await as("contratista").mutation(api.requisiciones.addComment, {
        requisicion_id: ids.reqOwn,
        comment: "Entrega pendiente @Finanzas Uno",
        operationId: "req-contr-add-1",
        mentions: [{ user_id: ids.finance, start: 18, end: 31, label: "@Finanzas Uno" }],
      }),
    ).toBe(ownCommentId);
    expect(
      await as("contratista").query(api.requisiciones.getComments, {
        requisicion_id: ids.reqOther,
      }),
    ).toMatchObject({ available: false, canCreate: false });
    await expect(
      as("contratista").mutation(api.requisiciones.addComment, {
        requisicion_id: ids.reqOther,
        comment: "Ajena",
        operationId: "req-contr-other-1",
      }),
    ).rejects.toThrow();

    // Almacenista, finance and user can comment on project req
    await as("almacenista").mutation(api.requisiciones.addComment, {
      requisicion_id: ids.reqOwn,
      comment: "En bodega",
      operationId: "req-alm-add-1",
    });

    // Limit 5000 enforced
    await expect(
      as("finance").mutation(api.requisiciones.addComment, {
        requisicion_id: ids.reqOwn,
        comment: "x".repeat(5001),
        operationId: "req-over-1",
      }),
    ).rejects.toThrow(/5000/);

    // Edit with optimistic concurrency & non-author rejection
    await expect(
      as("finance").mutation(api.requisiciones.editComment, {
        commentId: ownCommentId,
        requisicion_id: ids.reqOwn,
        comment: "No soy autor",
        expectedRevision: 1,
        operationId: "req-edit-forbid-1",
      }),
    ).rejects.toThrow(/autor/);

    await as("contratista").mutation(api.requisiciones.editComment, {
      commentId: ownCommentId,
      requisicion_id: ids.reqOwn,
      comment: "Editado @Usuario Uno",
      expectedRevision: 1,
      operationId: "req-edit-1",
      mentions: [{ user_id: ids.user, start: 8, end: 20, label: "@Usuario Uno" }],
    });
    await expect(
      as("contratista").mutation(api.requisiciones.editComment, {
        commentId: ownCommentId,
        requisicion_id: ids.reqOwn,
        comment: "Stale",
        expectedRevision: 1,
        operationId: "req-edit-stale-1",
      }),
    ).rejects.toThrow(/cambió/);

    // requisicion_history stays completely untouched by free comments
    expect(
      await t.run((ctx) => ctx.db.query("requisicion_history").collect()),
    ).toHaveLength(0);

    // Deleting requisicion cleans up remaining comments
    await as("admin").mutation(api.requisiciones.deleteRequisicion, {
      id: ids.reqOwn,
      changed_by_id: ids.admin,
      changed_by_name: "Admin Uno",
    });
    expect(
      await t.run((ctx) => ctx.db.query("requisicion_comments").collect()),
    ).toHaveLength(0);
  });
});
