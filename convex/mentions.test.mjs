import { describe, expect, it } from "vitest";
import {
  getMentionableUsers,
  getNotifications,
  getUnreadCount,
  markRead,
  resolveMentionsFromUsers,
} from "./mentions";
import {
  addComment as addPlanoComment,
  createAnnotation as createPlanoAnnotation,
  editComment as editPlanoComment,
  removeComment as removePlanoComment,
} from "./planos";
import {
  addComment as addTaskComment,
  editComment as editTaskComment,
  remove as removeTask,
  removeComment as removeTaskComment,
} from "./tareas";
import { addResponse as addRfiResponse, deleteRfi } from "./rfis";
import {
  addPhotoComment,
  deletePhotoComment,
  editPhotoComment,
} from "./bitacora";
import {
  addComentario as addProgramComment,
  deleteComentario as deleteProgramComment,
  updateComentario as updateProgramComment,
} from "./programa_obra";
import {
  addComment as addReqComment,
  deleteComment as deleteReqComment,
  deleteRequisicion,
  editComment as editReqComment,
  reviewRequisicion,
  updateStatus as updateReqStatus,
  updateStatusEntrega as updateReqDelivery,
} from "./requisiciones";

function createFixture() {
  let activeSubject = "ana-clerk";
  let sequence = 0;

  const tables = {
    users: [
      {
        _id: "ana",
        clerkId: "ana-clerk",
        role: "admin",
        name: "Ana López",
        email: "ana@example.test",
        organization_id: "org-1",
        allowed_desarrollos: ["proj-1"],
      },
      {
        _id: "luis",
        clerkId: "luis-clerk",
        role: "user",
        name: "Luis Pérez",
        email: "luis@example.test",
        organization_id: "org-1",
        allowed_desarrollos: ["proj-1"],
      },
      {
        _id: "carla",
        clerkId: "carla-clerk",
        role: "contratista",
        name: "Carla Ruiz",
        email: "carla@example.test",
        organization_id: "org-1",
        allowed_desarrollos: ["proj-1"],
      },
      {
        _id: "outsider",
        clerkId: "outsider-clerk",
        role: "user",
        name: "Jorge Externo",
        email: "jorge@other.test",
        organization_id: "org-2",
        allowed_desarrollos: ["proj-2"],
      },
      {
        _id: "pending-user",
        clerkId: "pending-clerk",
        role: "user",
        name: "",
        email: "user_123@pending.invalid",
        organization_id: "org-1",
        allowed_desarrollos: ["proj-1"],
      },
    ],
    desarrollos: [
      { _id: "proj-1", nombre: "Torre Norte", organization_id: "org-1" },
      { _id: "proj-2", nombre: "Torre Sur", organization_id: "org-2" },
    ],
    partidas: [
      { _id: "part-1", proyecto: "proj-1", nombre: "Cimentación", nivel: 1 },
    ],
    planos: [
      {
        _id: "plano-1",
        proyecto: "proj-1",
        storage_id: "st-plano-1",
        nombre_archivo: "planta.pdf",
        titulo: "Planta Baja",
        status: "Activo",
        type: "application/pdf",
        size: 1024,
        uploaded_by_id: "ana",
        uploaded_by_name: "Ana López",
        annotation_count: 0,
        open_annotation_count: 0,
        comment_count: 0,
        created_at: 100,
      },
    ],
    plano_anotaciones: [],
    plano_comentarios: [],
    plano_mention_notifications: [
      {
        _id: "legacy-plano-notif-1",
        proyecto: "proj-1",
        plano_id: "plano-1",
        recipient_user_id: "luis",
        actor_id: "ana",
        actor_name: "Ana López",
        comment_excerpt: "@Luis Pérez revisar cota legacy",
        created_at: 500,
      },
    ],
    tareas: [
      {
        _id: "task-proj",
        proyecto: "proj-1",
        organization_id: "org-1",
        tipo: "tarea",
        titulo: "Revisar acero",
        asignados: ["ana"],
        partidas: [],
        created_by_id: "ana",
        created_by_name: "Ana López",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 100,
      },
      {
        _id: "task-general",
        organization_id: "org-1",
        tipo: "tarea",
        titulo: "Minuta semanal",
        asignados: ["ana"],
        partidas: [],
        created_by_id: "ana",
        created_by_name: "Ana López",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 100,
      },
    ],
    tarea_comments: [],
    tarea_history: [],
    task_email_deliveries: [],
    rfis: [
      {
        _id: "rfi-public",
        proyecto: "proj-1",
        prefix: "RFI",
        number: 1,
        revision_number: 0,
        subject: "Detalle de losa",
        question: "¿Confirmar armado?",
        status: "open",
        creator_id: "ana",
        rfi_manager_id: "ana",
        assignee_ids: ["luis"],
        required_assignee_ids: [],
        distribution_user_ids: [],
        is_private: false,
        cost_impact: "no",
        schedule_impact: "no",
        created_at: 100,
        updated_at: 100,
      },
      {
        _id: "rfi-private",
        proyecto: "proj-1",
        prefix: "RFI",
        number: 2,
        revision_number: 0,
        subject: "RFI Privada",
        question: "Confidencial",
        status: "open",
        creator_id: "ana",
        rfi_manager_id: "ana",
        assignee_ids: ["luis"],
        required_assignee_ids: [],
        distribution_user_ids: [],
        is_private: true,
        cost_impact: "no",
        schedule_impact: "no",
        created_at: 100,
        updated_at: 100,
      },
    ],
    rfi_responses: [],
    rfi_attachments: [],
    rfi_history: [],
    rfi_read_status: [],
    rfi_number_sequences: [],
    bitacora: [
      {
        _id: "log-1",
        proyecto: "proj-1",
        categoria: "Estructura",
        partida_id: "part-1",
        familias_tags: [],
        responsable: "Ana López",
        fecha: "10/10/2026",
        avance_dia: "Avance",
        uploaded_at: 100,
      },
    ],
    documentos: [
      {
        _id: "photo-1",
        proyecto: "proj-1",
        bitacora_id: "log-1",
        nombre: "foto_zapata.jpg",
        type: "bitacora_foto",
        storage_id: "st-photo-1",
        size: 100,
        uploaded_at: 100,
      },
    ],
    photo_comments: [],
    comment_operation_receipts: [],
    programa_obra: [
      {
        _id: "sched-1",
        proyecto: "proj-1",
        partida_id: "part-1",
        fecha_inicio: "01/10/2026",
        fecha_fin: "31/10/2026",
        peso: 25,
      },
    ],
    programa_obra_detalle: [
      {
        _id: "fam-1",
        proyecto: "proj-1",
        programa_obra_id: "sched-1",
        nivel: 2,
        partida: "Cimentación",
        familia: "Zapatas",
      },
    ],
    programa_obra_comentarios: [],
    programa_obra_config: [{ _id: "cfg-1", proyecto: "proj-1", enabled: true, version: 1, weekdays: [1, 2, 3, 4, 5], holidays: [] }],
    programa_obra_events: [],
    requisiciones: [
      {
        _id: "req-1",
        proyecto: "proj-1",
        folio: "REQ-001",
        tipo: "material",
        solicitante_id: "carla",
        solicitante_nombre: "Carla Ruiz",
        fecha_solicitud: "10/10/2026",
        status: "En proceso",
        status_entrega: "Pendiente",
        status_revision: "Pendiente de revisión",
        created_at: 100,
      },
    ],
    requisicion_items: [
      {
        _id: "req-item-1",
        requisicion_id: "req-1",
        partida_id: "part-1",
        familia: "Acero",
        cantidad: 10,
        unidad: "kg",
        monto: 1000,
        status_revision: "pendiente",
      },
    ],
    requisicion_documentos: [],
    requisicion_history: [],
    requisicion_comments: [],
    notification_events: [],
    notification_deliveries: [],
    mention_notifications: [],
  };

  const list = (table) => (tables[table] ||= []);
  const get = (id) =>
    Object.values(tables)
      .flat()
      .find((row) => row._id === id);
  const scheduled = [];

  const ctx = {
    auth: {
      getUserIdentity: async () => ({ subject: activeSubject }),
    },
    storage: {
      getUrl: async () => "https://example.test/file",
      delete: async () => undefined,
      getMetadata: async () => ({ contentType: "image/jpeg", size: 1024 }),
    },
    scheduler: {
      runAfter: async (...args) => scheduled.push(args),
    },
    db: {
      normalizeId: (table, id) =>
        list(table).some((row) => row._id === id) ? id : null,
      get: async (id) => structuredClone(get(id) || null),
      query(table) {
        const predicates = [];
        let sortOrder = "asc";
        const builder = {
          eq(key, value) {
            predicates.push((row) => row[key] === value);
            return builder;
          },
        };
        const runQuery = async () => {
          const rows = list(table).filter((row) =>
            predicates.every((fn) => fn(row)),
          );
          if (sortOrder === "desc") {
            return structuredClone([...rows].reverse());
          }
          return structuredClone(rows);
        };
        const queryObj = {
          withIndex(_name, fn) {
            fn(builder);
            return queryObj;
          },
          order(dir) {
            sortOrder = dir;
            return queryObj;
          },
          filter(fn) {
            predicates.push(
              fn({
                field: (key) => (row) => row[key],
                eq: (field, value) => (row) => field(row) === value,
              }),
            );
            return queryObj;
          },
          collect: runQuery,
          take: async (n) => (await runQuery()).slice(0, n),
          first: async () => (await runQuery())[0] || null,
          unique: async () => (await runQuery())[0] || null,
        };
        return queryObj;
      },
      insert: async (table, fields) => {
        const id = `${table}-${++sequence}`;
        list(table).push({
          _id: id,
          _creationTime: sequence,
          ...structuredClone(fields),
        });
        return id;
      },
      patch: async (id, fields) => {
        const target = get(id);
        for (const [key, value] of Object.entries(fields)) {
          if (value === undefined) delete target[key];
          else target[key] = structuredClone(value);
        }
      },
      delete: async (id) => {
        for (const table of Object.keys(tables)) {
          tables[table] = list(table).filter((row) => row._id !== id);
        }
      },
    },
  };

  const asUser = (clerkId) => {
    activeSubject = clerkId;
  };

  const call = async (fn, args) => {
    const before = structuredClone(tables);
    try {
      return await fn._handler(ctx, args);
    } catch (error) {
      for (const key of Object.keys(tables)) {
        tables[key] = before[key] || [];
      }
      throw error;
    }
  };

  return { ctx, tables, list, get, scheduled, asUser, call };
}

describe("unified mentions system across all modules", () => {
  it("validates mention ranges, whitespace trimming, duplicates, overlaps, >20 limit, and identity_incomplete fallback", () => {
    const users = [
      {
        _id: "luis",
        clerkId: "luis-clerk",
        name: "Luis Pérez",
        email: "luis@example.test",
        role: "user",
        identity_incomplete: false,
      },
      {
        _id: "pending-user",
        clerkId: "pending-clerk",
        name: "User 123",
        email: "user_123@pending.invalid",
        role: "user",
        identity_incomplete: true,
      },
    ];

    const raw = "   Hola @Luis Pérez revisa";
    const normalized = raw.trim();
    const resolved = resolveMentionsFromUsers(users, raw, normalized, [
      { user_id: "luis", start: 8, end: 19, label: "@Luis Pérez" },
    ]);
    expect(resolved).toEqual([
      {
        user_id: "luis",
        name: "Luis Pérez",
        email: "luis@example.test",
        start: 5,
        end: 16,
        label: "@Luis Pérez",
      },
    ]);

    const fallbackResolved = resolveMentionsFromUsers(
      users,
      "@Nombre Temporal ok",
      "@Nombre Temporal ok",
      [{ user_id: "pending-user", start: 0, end: 16, label: "@Nombre Temporal" }],
    );
    expect(fallbackResolved[0]).toMatchObject({
      user_id: "pending-user",
      name: "Nombre Temporal",
    });

    expect(() =>
      resolveMentionsFromUsers(users, "@Luis Pérez", "@Luis Pérez", [
        { user_id: "luis", start: 0, end: 11, label: "@Luis Pérez" },
        { user_id: "luis", start: 0, end: 11, label: "@Luis Pérez" },
      ]),
    ).toThrow(/superponerse|dos veces/i);

    expect(() =>
      resolveMentionsFromUsers(users, "@Luis X", "@Luis X", [
        { user_id: "luis", start: 0, end: 7, label: "@Luis X" },
      ]),
    ).toThrow(/coincide/i);

    expect(() =>
      resolveMentionsFromUsers(users, "@Jorge", "@Jorge", [
        { user_id: "outsider", start: 0, end: 6, label: "@Jorge" },
      ]),
    ).toThrow(/acceso/i);

    const many = Array.from({ length: 21 }, (_, idx) => ({
      user_id: `u-${idx}`,
      start: idx,
      end: idx + 1,
      label: "@",
    }));
    expect(() =>
      resolveMentionsFromUsers(users, "x", "x", many),
    ).toThrow(/20/);
  });

  it("creates, lists, merges legacy Planos notifications, and marks read across Planos", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    const commentId = await f.call(addPlanoComment, {
      plano_id: "plano-1",
      comentario: "Hola @Luis Pérez y @Ana López",
      operationId: "op-plano-add-1",
      mentions: [
        { user_id: "luis", start: 5, end: 16, label: "@Luis Pérez" },
        { user_id: "ana", start: 19, end: 29, label: "@Ana López" },
      ],
    });

    await f.call(createPlanoAnnotation, {
      plano_id: "plano-1",
      pagina: 2,
      tipo: "pin",
      x: 0.5,
      y: 0.5,
      comentario: "@Luis Pérez revisar columna",
      mentions: [{ user_id: "luis", start: 0, end: 11, label: "@Luis Pérez" }],
    });

    // Self-mention for Ana is skipped; Luis receives 2 unified + 1 legacy
    f.asUser("luis-clerk");
    const notifications = await f.call(getNotifications, { proyecto: "proj-1" });
    expect(notifications).toHaveLength(3);
    expect(notifications.map((n) => n.module)).toEqual([
      "planos",
      "planos",
      "planos",
    ]);
    expect(notifications[0].target_url).toContain("/proyecto/proj-1/planos/plano-1?annotation=");
    expect(notifications[1].target_url).toBe("/proyecto/proj-1/planos/plano-1?tab=comments");
    expect(notifications[2].source_table).toBe("plano_mention_notifications");

    expect(await f.call(getUnreadCount, { proyecto: "proj-1" })).toBe(3);
    await f.call(markRead, {
      proyecto: "proj-1",
      notification_ids: [notifications[2]._id],
    });
    expect(await f.call(getUnreadCount, { proyecto: "proj-1" })).toBe(2);

    // Editing Plano comment syncs mention notifications
    f.asUser("ana-clerk");
    await f.call(editPlanoComment, {
      comentario_id: commentId,
      plano_id: "plano-1",
      comentario: "Ahora @Carla Ruiz revisa",
      expectedRevision: 1,
      operationId: "op-plano-edit-1",
      mentions: [{ user_id: "carla", start: 6, end: 17, label: "@Carla Ruiz" }],
    });
    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "planos",
      ),
    ).toHaveLength(1);

    // Removing Plano comment deletes its unified notification
    f.asUser("ana-clerk");
    await f.call(removePlanoComment, {
      comentario_id: commentId,
      plano_id: "plano-1",
      expectedRevision: 2,
      operationId: "op-plano-del-1",
    });
    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "planos",
      ),
    ).toHaveLength(0);
    f.asUser("luis-clerk");
    expect(await f.call(getUnreadCount, { proyecto: "proj-1" })).toBe(1);
  });

  it("supports Tareas (project & general) mentions, email scheduling, and cleanup", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    const projCommentId = await f.call(addTaskComment, {
      id: "task-proj",
      comment: "Favor de revisar @Luis Pérez",
      operationId: "op-task-add-1",
      mentions: [{ user_id: "luis", start: 17, end: 28, label: "@Luis Pérez" }],
    });

    const genCommentId = await f.call(addTaskComment, {
      id: "task-general",
      comment: "Seguimiento @Luis Pérez",
      operationId: "op-task-add-2",
      mentions: [{ user_id: "luis", start: 12, end: 23, label: "@Luis Pérez" }],
    });
    expect(genCommentId).toBeTruthy();

    // Even though Luis wasn't an assignee on task-proj, explicit mention scheduled email
    const scheduledBeforeEdit = f.scheduled.length;
    expect(scheduledBeforeEdit).toBeGreaterThanOrEqual(2);

    // Editing proj comment keeping Luis and adding Carla schedules email only for Carla
    await f.call(editTaskComment, {
      id: projCommentId,
      tarea_id: "task-proj",
      comment: "Favor de revisar @Luis Pérez y @Carla Ruiz",
      expectedRevision: 1,
      operationId: "op-task-edit-1",
      mentions: [
        { user_id: "luis", start: 17, end: 28, label: "@Luis Pérez" },
        { user_id: "carla", start: 31, end: 42, label: "@Carla Ruiz" },
      ],
    });
    expect(f.scheduled.length).toBe(scheduledBeforeEdit + 1);
    expect(f.scheduled.at(-1)[2]).toMatchObject({
      type: "mentioned",
      recipientIds: ["carla"],
    });

    f.asUser("luis-clerk");
    const luisNotifs = await f.call(getNotifications, {});
    const taskNotifs = luisNotifs.filter((n) => n.module === "tareas");
    expect(taskNotifs).toHaveLength(2);
    expect(taskNotifs.map((n) => n.target_url).sort()).toEqual([
      "/proyecto/proj-1/tareas?tarea=task-proj",
      "/tareas?tarea=task-general",
    ]);

    // Deleting comment removes notification
    f.asUser("ana-clerk");
    await f.call(removeTaskComment, {
      id: projCommentId,
      tarea_id: "task-proj",
      expectedRevision: 2,
      operationId: "op-task-del-1",
    });
    f.asUser("luis-clerk");
    expect(
      (await f.call(getNotifications, {})).filter((n) => n.module === "tareas"),
    ).toHaveLength(1);

    // Deleting general task removes remaining notification
    f.asUser("ana-clerk");
    await f.call(removeTask, { id: "task-general" });
    f.asUser("luis-clerk");
    expect(
      (await f.call(getNotifications, {})).filter((n) => n.module === "tareas"),
    ).toHaveLength(0);
  });

  it("enforces RFI privacy rules when listing mentionable users and adding responses", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    const publicUsers = await f.call(getMentionableUsers, { rfi_id: "rfi-public" });
    expect(publicUsers.map((u) => u._id)).toContain("carla");

    const privateUsers = await f.call(getMentionableUsers, { rfi_id: "rfi-private" });
    expect(privateUsers.map((u) => u._id)).not.toContain("carla");
    expect(privateUsers.map((u) => u._id)).toContain("luis");

    // Cannot mention Carla on private RFI
    await expect(
      f.call(addRfiResponse, {
        rfi_id: "rfi-private",
        body: "@Carla Ruiz revisa",
        operationId: "op-rfi-resp-blocked",
        mentions: [{ user_id: "carla", start: 0, end: 11, label: "@Carla Ruiz" }],
      }),
    ).rejects.toThrow();

    await f.call(addRfiResponse, {
      rfi_id: "rfi-private",
      body: "@Luis Pérez confirmar especificación",
      operationId: "op-rfi-resp-1",
      mentions: [{ user_id: "luis", start: 0, end: 11, label: "@Luis Pérez" }],
    });

    f.asUser("luis-clerk");
    const rfiNotifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "rfis",
    );
    expect(rfiNotifs).toHaveLength(1);
    expect(rfiNotifs[0].target_url).toBe("/proyecto/proj-1/rfis/rfi-private?tab=responses");

    // If Luis is removed from private RFI audience, notification is hidden
    f.get("rfi-private").assignee_ids = [];
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "rfis",
      ),
    ).toHaveLength(0);

    // Deleting draft RFI cleans up notifications
    f.asUser("ana-clerk");
    f.get("rfi-public").status = "draft";
    await f.call(addRfiResponse, {
      rfi_id: "rfi-private",
      body: "Otra",
      operationId: "op-rfi-resp-2",
    });
    await f.call(deleteRfi, { id: "rfi-public" });
  });

  it("supports Bitácora photo comments create, edit mention sync (preserving read_at), and delete cleanup", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    const commentId = await f.call(addPhotoComment, {
      photoId: "photo-1",
      comment: "Revisar @Luis Pérez",
      operationId: "op-photo-add-1",
      mentions: [{ user_id: "luis", start: 8, end: 19, label: "@Luis Pérez" }],
    });

    f.asUser("luis-clerk");
    let notifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "bitacora_foto",
    );
    expect(notifs).toHaveLength(1);
    expect(notifs[0].target_url).toBe("/proyecto/proj-1/bitacora?photo=photo-1");

    // Mark Luis's notification as read before editing
    await f.call(markRead, {
      proyecto: "proj-1",
      notification_ids: [notifs[0]._id],
    });
    expect(await f.call(getUnreadCount, { proyecto: "proj-1" })).toBe(1); // only legacy plano notif

    // Edit comment: keep Luis, add Carla -> Luis keeps read_at, excerpt updates; Carla gets unread notif
    f.asUser("ana-clerk");
    await f.call(editPhotoComment, {
      commentId,
      photoId: "photo-1",
      comment: "Revisar @Luis Pérez y @Carla Ruiz urgente",
      expectedRevision: 1,
      operationId: "op-photo-edit-1",
      mentions: [
        { user_id: "luis", start: 8, end: 19, label: "@Luis Pérez" },
        { user_id: "carla", start: 22, end: 33, label: "@Carla Ruiz" },
      ],
    });

    f.asUser("luis-clerk");
    notifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "bitacora_foto",
    );
    expect(notifs[0].is_unread).toBe(false);
    expect(notifs[0].comment_excerpt).toContain("urgente");

    f.asUser("carla-clerk");
    const carlaNotifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "bitacora_foto",
    );
    expect(carlaNotifs).toHaveLength(1);
    expect(carlaNotifs[0].is_unread).toBe(true);

    // Edit removing Luis deletes Luis's notification
    f.asUser("ana-clerk");
    await f.call(editPhotoComment, {
      commentId,
      photoId: "photo-1",
      comment: "Solo @Carla Ruiz",
      expectedRevision: 2,
      operationId: "op-photo-edit-2",
      mentions: [{ user_id: "carla", start: 5, end: 16, label: "@Carla Ruiz" }],
    });

    f.asUser("luis-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "bitacora_foto",
      ),
    ).toHaveLength(0);

    // Delete comment cleans up Carla's notification
    f.asUser("ana-clerk");
    await f.call(deletePhotoComment, {
      commentId,
      photoId: "photo-1",
      expectedRevision: 3,
      operationId: "op-photo-del-1",
    });

    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "bitacora_foto",
      ),
    ).toHaveLength(0);
  });

  it("supports Programa de Obra comments create, edit sync, and delete cleanup", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    const commentId = await f.call(addProgramComment, {
      proyecto: "proj-1",
      parent_type: "familia",
      parent_id: "fam-1",
      comentario: "Confirmar @Luis Pérez",
      fecha_inicio: "2026-10-05",
      fecha_fin: "2026-10-10",
      operation_id: "op-prog-add-1",
      mentions: [{ user_id: "luis", start: 10, end: 21, label: "@Luis Pérez" }],
    });

    f.asUser("luis-clerk");
    const notifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "programa_obra",
    );
    expect(notifs).toHaveLength(1);
    expect(notifs[0].target_title).toBe("Zapatas · Cimentación");
    expect(notifs[0].target_url).toBe(
      "/proyecto/proj-1/programa?commentType=familia&commentParent=fam-1",
    );

    f.asUser("ana-clerk");
    await f.call(updateProgramComment, {
      comentario_id: commentId,
      proyecto: "proj-1",
      parent_type: "familia",
      parent_id: "fam-1",
      comentario: "Actualizado para @Carla Ruiz",
      fecha_inicio: "2026-10-05",
      fecha_fin: "2026-10-12",
      expected_revision: 1,
      operation_id: "op-prog-edit-1",
      mentions: [{ user_id: "carla", start: 17, end: 28, label: "@Carla Ruiz" }],
    });

    f.asUser("luis-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "programa_obra",
      ),
    ).toHaveLength(0);

    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "programa_obra",
      ),
    ).toHaveLength(1);

    f.asUser("ana-clerk");
    await f.call(deleteProgramComment, {
      comentario_id: commentId,
      proyecto: "proj-1",
      parent_type: "familia",
      parent_id: "fam-1",
      expected_revision: 2,
      operation_id: "op-prog-del-1",
    });

    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "programa_obra",
      ),
    ).toHaveLength(0);
  });

  it("supports Requisiciones review, payment status, delivery status mentions, and cleanup on delete", async () => {
    const f = createFixture();
    f.asUser("ana-clerk");

    await f.call(reviewRequisicion, {
      id: "req-1",
      reviewer_id: "ana",
      reviewer_name: "Ana López",
      nota_revision: "Aprobada, @Luis Pérez favor de programar pago",
      mentions: [{ user_id: "luis", start: 10, end: 21, label: "@Luis Pérez" }],
      items: [
        {
          item_id: "req-item-1",
          status_revision: "aprobado",
          cantidad_aprobada: 10,
        },
      ],
    });

    expect(f.get("req-1").nota_revision_mentioned_users).toHaveLength(1);

    await f.call(updateReqStatus, {
      id: "req-1",
      status: "Pagado",
      comentario: "Pagado, @Carla Ruiz coordinar entrega",
      mentions: [{ user_id: "carla", start: 8, end: 19, label: "@Carla Ruiz" }],
      changed_by_id: "ana",
      changed_by_name: "Ana López",
    });

    await f.call(updateReqDelivery, {
      id: "req-1",
      status_entrega: "Completo",
      comentario: "Recibido @Luis Pérez",
      mentions: [{ user_id: "luis", start: 9, end: 20, label: "@Luis Pérez" }],
      changed_by_id: "ana",
      changed_by_name: "Ana López",
    });

    // Requisicion collaborative comments with mentions + edit/delete sync
    const reqMentionable = await f.call(getMentionableUsers, { requisicion_id: "req-1" });
    expect(reqMentionable.map((u) => u._id)).toContain("carla");
    const reqCommentId = await f.call(addReqComment, {
      requisicion_id: "req-1",
      comment: "Seguimiento @Luis Pérez",
      operationId: "op-req-comment-add-1",
      mentions: [{ user_id: "luis", start: 12, end: 23, label: "@Luis Pérez" }],
    });
    await f.call(editReqComment, {
      commentId: reqCommentId,
      requisicion_id: "req-1",
      comment: "Seguimiento @Luis Pérez y @Carla Ruiz",
      expectedRevision: 1,
      operationId: "op-req-comment-edit-1",
      mentions: [
        { user_id: "luis", start: 12, end: 23, label: "@Luis Pérez" },
        { user_id: "carla", start: 26, end: 37, label: "@Carla Ruiz" },
      ],
    });

    f.asUser("luis-clerk");
    const luisReqNotifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "requisiciones",
    );
    expect(luisReqNotifs).toHaveLength(3);
    expect(luisReqNotifs[0].target_url).toBe(
      "/proyecto/proj-1/requisiciones?requisicion=req-1",
    );

    // Carla is contratista and solicitante of req-1, so she can see her mention
    f.asUser("carla-clerk");
    const carlaReqNotifs = (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
      (n) => n.module === "requisiciones",
    );
    expect(carlaReqNotifs).toHaveLength(2);

    // Deleting req comment cleans its mention notifications
    f.asUser("ana-clerk");
    await f.call(deleteReqComment, {
      commentId: reqCommentId,
      requisicion_id: "req-1",
      expectedRevision: 2,
      operationId: "op-req-comment-del-1",
    });
    f.asUser("carla-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "requisiciones",
      ),
    ).toHaveLength(1);

    // Deleting requisicion removes all its remaining mention notifications
    f.asUser("ana-clerk");
    await f.call(deleteRequisicion, {
      id: "req-1",
      changed_by_id: "ana",
      changed_by_name: "Ana López",
    });
    f.asUser("luis-clerk");
    expect(
      (await f.call(getNotifications, { proyecto: "proj-1" })).filter(
        (n) => n.module === "requisiciones",
      ),
    ).toHaveLength(0);

    // Mark all remaining unread notifications as read
    const markAllResult = await f.call(markRead, {});
    expect(markAllResult.success).toBe(true);
    expect(await f.call(getUnreadCount, {})).toBe(0);
  });
});
