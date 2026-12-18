import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import {
  RFI_EMAIL_NOTIFICATION_MATRIX,
  RFI_EMAIL_NOTIFICATION_TYPES,
  buildRfiEmailMockData,
  getRfiEmailSubject,
  renderRfiEmail,
} from "./rfiEmailTemplates";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

async function seed(t) {
  return await t.run(async (ctx) => {
    const project = await ctx.db.insert("desarrollos", {
      nombre: "Torre Norte",
      descripcion: "",
      image: "",
      organization_id: "org",
    });
    const mk = (clerkId, role, extra = {}) =>
      ctx.db.insert("users", {
        clerkId,
        email: `${clerkId}@example.test`,
        name: clerkId,
        role,
        organization_id: "org",
        allowed_desarrollos: [project],
        created_at: 0,
        ...extra,
      });
    const admin = await mk("admin", "admin");
    const manager = await mk("manager", "user");
    const assignee = await mk("assignee", "user");
    const outsider = await mk("outsider", "user", { allowed_desarrollos: [] });
    const pending = await mk("pending", "user", { invitation_status: "pending" });
    const rfiBase = {
      proyecto: project,
      prefix: "RFI",
      revision_number: 0,
      subject: "Detalle",
      question: "¿Armado?",
      creator_id: admin,
      rfi_manager_id: manager,
      assignee_ids: [assignee, pending],
      required_assignee_ids: [],
      distribution_user_ids: [],
      is_private: false,
      cost_impact: "no",
      schedule_impact: "no",
      created_at: 1,
      updated_at: 1,
    };
    const open = await ctx.db.insert("rfis", {
      ...rfiBase,
      number: 1,
      status: "open",
      due_date: "2026-06-10",
    });
    const pendingReview = await ctx.db.insert("rfis", {
      ...rfiBase,
      number: 2,
      status: "pending_manager_review",
    });
    const priv = await ctx.db.insert("rfis", {
      ...rfiBase,
      number: 3,
      status: "open",
      is_private: true,
      due_date: "2026-06-11",
    });
    return { project, admin, manager, assignee, outsider, pending, open, pendingReview, priv };
  });
}

describe("RFI email templates", () => {
  it("renders all 9 types with brand colors and CTA", () => {
    expect(RFI_EMAIL_NOTIFICATION_TYPES).toHaveLength(9);
    expect(RFI_EMAIL_NOTIFICATION_MATRIX.map((m) => m.type)).toEqual([
      ...RFI_EMAIL_NOTIFICATION_TYPES,
    ]);
    RFI_EMAIL_NOTIFICATION_TYPES.forEach((type, index) => {
      const data = buildRfiEmailMockData(type, { current: index + 1, total: 9 });
      const html = renderRfiEmail(data);
      expect(getRfiEmailSubject(data)).toMatch(/^\[MOCK \d{2}\/09\]/);
      expect(html).toContain("Ver RFI en OGC");
      expect(html).toContain("#1D2436");
      expect(html).not.toContain("#50AC66");
    });
  });
});

describe("RFI due-date candidates and email audience", () => {
  it("classifies open RFIs and ignores far-future/closed", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const candidates = await t.query(internal.rfiNotifications.getDueRfiCandidates, {
      today: "2026-06-10",
    });
    const byId = new Map(candidates.map((c) => [c.rfiId, c.type]));
    expect(byId.get(ids.open)).toBe("due_today");
    expect(byId.get(ids.priv)).toBe("due_soon");
    expect(byId.has(ids.pendingReview)).toBe(false);
  });

  it("prepareRfiEmail excludes actor, pending users, no-access users and respects privacy", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const prepared = await t.query(internal.rfiNotifications.prepareRfiEmail, {
      rfiId: ids.open,
      type: "response_added",
      actorId: ids.manager,
      recipientIds: [ids.manager, ids.assignee, ids.pending, ids.outsider, ids.admin],
      occurredAt: 1,
      operationKey: "k",
    });
    const emails = prepared.recipients.map((r) => r.email).sort();
    expect(emails).toEqual(["admin@example.test", "assignee@example.test"]);

    // Non-audience user must not receive a private RFI; pending_manager_review hidden from assignee.
    const privatePrepared = await t.query(internal.rfiNotifications.prepareRfiEmail, {
      rfiId: ids.priv,
      type: "closed",
      recipientIds: [ids.assignee, ids.outsider],
      occurredAt: 1,
      operationKey: "k2",
    });
    expect(privatePrepared.recipients.map((r) => r.email)).toEqual(["assignee@example.test"]);
    const reviewPrepared = await t.query(internal.rfiNotifications.prepareRfiEmail, {
      rfiId: ids.pendingReview,
      type: "submitted_for_review",
      recipientIds: [ids.manager, ids.assignee],
      occurredAt: 1,
      operationKey: "k3",
    });
    expect(reviewPrepared.recipients.map((r) => r.email)).toEqual(["manager@example.test"]);
  });

  it("claims deliveries once per dedupe key and caps retries at 3", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const args = {
      rfiId: ids.open,
      proyecto: ids.project,
      type: "opened",
      recipientUserId: ids.assignee,
      recipientEmail: "assignee@example.test",
      subject: "s",
      dedupeKey: "dup:1",
    };
    const first = await t.mutation(internal.rfiNotifications.claimRfiEmailDelivery, args);
    expect(first).toBeTruthy();
    expect(await t.mutation(internal.rfiNotifications.claimRfiEmailDelivery, args)).toBeNull();
    for (let attempt = 1; attempt < 3; attempt++) {
      await t.mutation(internal.rfiNotifications.finishRfiEmailDelivery, {
        deliveryId: first,
        status: "failed",
        error: "x",
      });
      expect(
        await t.mutation(internal.rfiNotifications.claimRfiEmailDelivery, args),
      ).toBeTruthy();
    }
    await t.mutation(internal.rfiNotifications.finishRfiEmailDelivery, {
      deliveryId: first,
      status: "failed",
      error: "x",
    });
    expect(await t.mutation(internal.rfiNotifications.claimRfiEmailDelivery, args)).toBeNull();
  });

  it("records due in-app notifications once and only for allowed users", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const args = {
      candidates: [
        {
          rfiId: ids.priv,
          type: "due_soon",
          dueDate: "2026-06-11",
          recipientIds: [ids.assignee, ids.outsider, ids.pending],
        },
      ],
      occurredAt: 5,
    };
    expect(await t.mutation(internal.rfiNotifications.recordDueRfiInAppNotifications, args)).toBe(1);
    expect(await t.mutation(internal.rfiNotifications.recordDueRfiInAppNotifications, args)).toBe(0);
  });
});

describe("Unified feed: privacy, dedupe and read sync", () => {
  it("shows RFI activity only to allowed users and syncs read on entity open", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    await t.run(async (ctx) => {
      for (const rfi of [ids.open, ids.pendingReview]) {
        await ctx.db.insert("in_app_notifications", {
          module: "rfis",
          event_type: "response_added",
          proyecto: ids.project,
          source_entity_id: String(rfi),
          target_title: "RFI",
          title: "respondió",
          recipient_user_id: ids.assignee,
          actor_name: "x",
          created_at: 10,
        });
      }
    });
    const assignee = t.withIdentity({ subject: "assignee" });
    // pending_manager_review notification must be hidden from the assignee.
    const summary = await assignee.query(api.notifications.getUnreadSummary, {});
    expect(summary.byModule.rfis).toBe(1);
    const feed = await assignee.query(api.notifications.getFeed, {});
    expect(feed.filter((i) => i.module === "rfis")).toHaveLength(1);

    await assignee.mutation(api.notifications.markEntityRead, {
      module: "rfis",
      entity_id: String(ids.open),
    });
    const after = await assignee.query(api.notifications.getUnreadSummary, {});
    expect(after.byModule.rfis).toBe(0);
    const status = await t.run((ctx) => ctx.db.query("rfi_read_status").collect());
    expect(status).toHaveLength(1);
    await expect(
      t.withIdentity({ subject: "outsider" }).mutation(api.notifications.markEntityRead, {
        module: "rfis",
        entity_id: String(ids.open),
      }),
    ).rejects.toThrow();
  });

  it("does not double count task comment mentions", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const taskId = await t.run(async (ctx) => {
      const task = await ctx.db.insert("tareas", {
        proyecto: ids.project,
        organization_id: "org",
        tipo: "tarea",
        titulo: "Tarea",
        asignados: [ids.assignee],
        partidas: [],
        created_by_id: ids.admin,
        created_by_name: "admin",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      const comment = await ctx.db.insert("tarea_comments", {
        tarea_id: task,
        proyecto: ids.project,
        organization_id: "org",
        user_id: ids.admin,
        user_name: "admin",
        comment: "@assignee revisa",
        created_at: 20,
      });
      await ctx.db.insert("tarea_history", {
        tarea_id: task,
        proyecto: ids.project,
        organization_id: "org",
        action: "comment_added",
        field_changed: "comment",
        new_value: "@assignee revisa",
        source_comment_id: comment,
        changed_by_id: ids.admin,
        changed_by_name: "admin",
        created_at: 20,
      });
      await ctx.db.insert("mention_notifications", {
        module: "tareas",
        proyecto: ids.project,
        organization_id: "org",
        source_entity_id: String(task),
        source_comment_id: String(comment),
        target_title: "Tarea",
        recipient_user_id: ids.assignee,
        actor_id: ids.admin,
        actor_name: "admin",
        comment_excerpt: "@assignee revisa",
        created_at: 20,
      });
      return task;
    });
    const assignee = t.withIdentity({ subject: "assignee" });
    const summary = await assignee.query(api.notifications.getUnreadSummary, {});
    expect(summary.byModule.tareas).toBe(1);
    expect(summary.mentions).toBe(1);
    const legacy = await assignee.query(api.tareas.getAllUnreadSummary, {});
    expect(legacy.total).toBe(1);
    const feed = await assignee.query(api.notifications.getFeed, {});
    expect(feed.filter((i) => i.module === "tareas")).toHaveLength(1);

    await assignee.mutation(api.notifications.markEntityRead, {
      module: "tareas",
      entity_id: String(taskId),
    });
    expect((await assignee.query(api.notifications.getUnreadSummary, {})).total).toBe(0);
  });

  it("scopes requisicion in-app items for contratista", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const contratista = await t.run(async (ctx) =>
      ctx.db.insert("users", {
        clerkId: "contratista",
        email: "c@example.test",
        name: "c",
        role: "contratista",
        organization_id: "org",
        allowed_desarrollos: [ids.project],
        created_at: 0,
      }),
    );
    await t.run(async (ctx) => {
      const mkReq = (solicitante) =>
        ctx.db.insert("requisiciones", {
          proyecto: ids.project,
          tipo: "material",
          solicitante_id: solicitante,
          solicitante_nombre: "x",
          fecha_solicitud: "01/01/2026",
          status: "En proceso",
          created_at: 1,
        });
      const own = await mkReq(contratista);
      const other = await mkReq(ids.admin);
      const event = await ctx.db.insert("notification_events", {
        proyecto: ids.project,
        type: "created",
        subject: "s",
        actor_id: ids.admin,
        actor_name: "admin",
        channel: "in_app",
        status: "sent",
        recipient_count: 2,
        sent_count: 2,
        failed_count: 0,
        created_at: 1,
      });
      for (const req of [own, other]) {
        await ctx.db.insert("notification_deliveries", {
          notification_event_id: event,
          proyecto: ids.project,
          requisicion_id: req,
          recipient_user_id: contratista,
          recipient_name: "c",
          recipient_email: "c@example.test",
          channel: "in_app",
          status: "sent",
          created_at: 2,
        });
      }
    });
    const summary = await t
      .withIdentity({ subject: "contratista" })
      .query(api.notifications.getUnreadSummary, {});
    expect(summary.byModule.requisiciones).toBe(1);
  });

  it("emits Planos in-app activity without duplicating mentions and syncs deep-link read", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const { planoId, annId } = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["pdf"], { type: "application/pdf" }));
      const plano = await ctx.db.insert("planos", {
        proyecto: ids.project,
        storage_id: storageId,
        nombre_archivo: "planta.pdf",
        titulo: "Planta Baja",
        status: "Vigente",
        type: "application/pdf",
        size: 1024,
        uploaded_by_id: ids.admin,
        uploaded_by_name: "admin",
        annotation_count: 0,
        open_annotation_count: 0,
        comment_count: 0,
        created_at: 1,
      });
      const ann = await ctx.db.insert("plano_anotaciones", {
        plano_id: plano,
        proyecto: ids.project,
        pagina: 1,
        tipo: "cloud",
        x: 0.1,
        y: 0.1,
        width: 0.2,
        height: 0.2,
        comentario: "Revisar eje",
        status: "Abierta",
        created_by_id: ids.assignee,
        created_by_name: "assignee",
        created_at: 2,
      });
      return { planoId: plano, annId: ann };
    });

    const manager = t.withIdentity({ subject: "manager" });
    // Manager comments on assignee's annotation mentioning admin (owner):
    // admin should get 1 mention (not duplicate in-app), assignee should get 1 in-app activity.
    await manager.mutation(api.planos.addComment, {
      plano_id: planoId,
      anotacion_id: annId,
      comentario: "@admin revisar detalle",
      operationId: "op-plano-c1",
      mentions: [{ user_id: ids.admin, start: 0, end: 6, label: "@admin" }],
    });

    const adminAuth = t.withIdentity({ subject: "admin" });
    const assigneeAuth = t.withIdentity({ subject: "assignee" });
    const adminSummary = await adminAuth.query(api.notifications.getUnreadSummary, {
      proyecto: ids.project,
    });
    expect(adminSummary.byModule.planos).toBe(1);
    expect(adminSummary.mentions).toBe(1);

    const assigneeSummaryBefore = await assigneeAuth.query(
      api.notifications.getUnreadSummary,
      { proyecto: ids.project },
    );
    expect(assigneeSummaryBefore.byModule.planos).toBe(1);

    // Manager resolves the annotation -> assignee & admin receive annotation_resolved
    await manager.mutation(api.planos.setAnnotationStatus, {
      anotacion_id: annId,
      status: "Resuelta",
    });
    const assigneeSummaryAfter = await assigneeAuth.query(
      api.notifications.getUnreadSummary,
      { proyecto: ids.project },
    );
    expect(assigneeSummaryAfter.byModule.planos).toBe(2);

    // Opening the plano marks both in-app and mention notifications read
    await adminAuth.mutation(api.notifications.markEntityRead, {
      module: "planos",
      entity_id: String(planoId),
    });
    expect(
      (await adminAuth.query(api.notifications.getUnreadSummary, { proyecto: ids.project }))
        .byModule.planos,
    ).toBe(0);
  });

  it("syncs requisicion mention_notifications when markRequisicionNotificationsRead runs", async () => {
    const t = convexTest(schema, modules);
    const ids = await seed(t);
    const reqId = await t.run(async (ctx) => {
      const req = await ctx.db.insert("requisiciones", {
        proyecto: ids.project,
        tipo: "material",
        solicitante_id: ids.assignee,
        solicitante_nombre: "assignee",
        fecha_solicitud: "01/01/2026",
        status: "En proceso",
        created_at: 1,
      });
      await ctx.db.insert("mention_notifications", {
        module: "requisiciones",
        proyecto: ids.project,
        source_entity_id: String(req),
        source_comment_id: "hist-1",
        target_title: "Requisición material",
        recipient_user_id: ids.assignee,
        actor_id: ids.admin,
        actor_name: "admin",
        comment_excerpt: "@assignee revisa",
        created_at: 5,
      });
      return req;
    });

    const assigneeAuth = t.withIdentity({ subject: "assignee" });
    expect(
      (await assigneeAuth.query(api.notifications.getUnreadSummary, {})).byModule
        .requisiciones,
    ).toBe(1);

    await assigneeAuth.mutation(api.requisicion_history.markRequisicionNotificationsRead, {
      requisicion_id: reqId,
    });

    expect(
      (await assigneeAuth.query(api.notifications.getUnreadSummary, {})).byModule
        .requisiciones,
    ).toBe(0);
  });
});

describe("Unified feed scaling, read-status accuracy, and workspace isolation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("handles 15+ projects, general tasks, read-status precedence, non-admin isolation, and missing req events", async () => {
    const t = convexTest(schema, modules);
    const data = await t.run(async (ctx) => {
      const projects = [];
      for (let i = 0; i < 15; i++) {
        projects.push(
          await ctx.db.insert("desarrollos", {
            nombre: `Proyecto ${i + 1}`,
            descripcion: "",
            image: "",
            organization_id: "org-a",
          }),
        );
      }

      const admin = await ctx.db.insert("users", {
        clerkId: "admin-multi",
        email: "admin-multi@example.test",
        name: "Admin Multi",
        role: "admin",
        organization_id: "org-a",
        allowed_desarrollos: [],
        created_at: 0,
      });
      const member = await ctx.db.insert("users", {
        clerkId: "member-multi",
        email: "member@example.test",
        name: "Member",
        role: "user",
        organization_id: "org-a",
        allowed_desarrollos: [projects[0], projects[1]],
        created_at: 0,
      });
      const otherOrgUser = await ctx.db.insert("users", {
        clerkId: "other-org-user",
        email: "other@example.test",
        name: "Other Org",
        role: "user",
        organization_id: "org-b",
        allowed_desarrollos: [projects[0]],
        created_at: 0,
      });

      const storageId = await ctx.storage.store(
        new Blob(["pdf"], { type: "application/pdf" }),
      );
      const plano = await ctx.db.insert("planos", {
        proyecto: projects[0],
        storage_id: storageId,
        nombre_archivo: "p1.pdf",
        titulo: "Plano Torre 1",
        status: "Vigente",
        type: "application/pdf",
        size: 100,
        uploaded_by_id: admin,
        uploaded_by_name: "Admin Multi",
        annotation_count: 0,
        open_annotation_count: 0,
        comment_count: 0,
        created_at: 1,
      });
      const rfi = await ctx.db.insert("rfis", {
        proyecto: projects[0],
        number: 1,
        prefix: "RFI",
        revision_number: 0,
        subject: "RFI 1",
        question: "Detalle",
        status: "open",
        creator_id: admin,
        rfi_manager_id: admin,
        assignee_ids: [member],
        required_assignee_ids: [],
        distribution_user_ids: [],
        is_private: false,
        cost_impact: "no",
        schedule_impact: "no",
        created_at: 1,
        updated_at: 1,
      });

      // Set last_read_at = 500 for member on projects[0]
      await ctx.db.insert("tarea_read_status", {
        user_id: member,
        proyecto: projects[0],
        last_read_at: 500,
      });

      const assignedTask = await ctx.db.insert("tareas", {
        proyecto: projects[0],
        organization_id: "org-a",
        tipo: "tarea",
        titulo: "Tarea asignada",
        asignados: [member],
        partidas: [],
        created_by_id: admin,
        created_by_name: "Admin Multi",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      const unassignedTask = await ctx.db.insert("tareas", {
        proyecto: projects[1],
        organization_id: "org-a",
        tipo: "tarea",
        titulo: "Tarea ajena",
        asignados: [admin],
        partidas: [],
        created_by_id: admin,
        created_by_name: "Admin Multi",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      const generalTaskOrgA = await ctx.db.insert("tareas", {
        organization_id: "org-a",
        tipo: "tarea",
        titulo: "Tarea General Org A",
        asignados: [member, admin],
        partidas: [],
        created_by_id: otherOrgUser,
        created_by_name: "Other Org",
        status: "Pendiente",
        prioridad: "Alta",
        created_at: 1,
      });

      // Older than last_read_at -> read
      const histOld = await ctx.db.insert("tarea_history", {
        tarea_id: assignedTask,
        proyecto: projects[0],
        organization_id: "org-a",
        action: "updated",
        field_changed: "prioridad",
        new_value: "Alta",
        changed_by_id: admin,
        changed_by_name: "Admin Multi",
        created_at: 400,
      });
      // Newer than last_read_at, individually marked read -> read
      const histIndivRead = await ctx.db.insert("tarea_history", {
        tarea_id: assignedTask,
        proyecto: projects[0],
        organization_id: "org-a",
        action: "updated",
        field_changed: "status",
        new_value: "En progreso",
        changed_by_id: admin,
        changed_by_name: "Admin Multi",
        created_at: 600,
      });
      await ctx.db.insert("tarea_notification_reads", {
        user_id: member,
        tarea_history_id: histIndivRead,
        proyecto: projects[0],
        organization_id: "org-a",
        read_at: 650,
      });
      // Newer than last_read_at, unread -> unread
      const histUnread = await ctx.db.insert("tarea_history", {
        tarea_id: assignedTask,
        proyecto: projects[0],
        organization_id: "org-a",
        action: "comment_added",
        field_changed: "comment",
        new_value: "Favor de revisar hoy",
        changed_by_id: admin,
        changed_by_name: "Admin Multi",
        created_at: 700,
      });
      // Unassigned task on projects[1] -> hidden from member, visible to admin
      await ctx.db.insert("tarea_history", {
        tarea_id: unassignedTask,
        proyecto: projects[1],
        organization_id: "org-a",
        action: "created",
        changed_by_id: otherOrgUser,
        changed_by_name: "Other Org",
        created_at: 720,
      });
      // General task in org-a -> visible to member and admin, hidden from otherOrgUser (org-b)
      await ctx.db.insert("tarea_history", {
        tarea_id: generalTaskOrgA,
        organization_id: "org-a",
        action: "created",
        changed_by_id: otherOrgUser,
        changed_by_name: "Other Org",
        created_at: 750,
      });

      // Mention in project 14 (allowed for admin, disallowed for member)
      await ctx.db.insert("mention_notifications", {
        module: "planos",
        proyecto: projects[14],
        source_entity_id: String(plano),
        source_comment_id: "c-p14",
        target_title: "Plano 15",
        recipient_user_id: member,
        actor_id: admin,
        actor_name: "Admin Multi",
        comment_excerpt: "@member",
        created_at: 800,
      });
      // Mention in project 0 (allowed for member)
      await ctx.db.insert("mention_notifications", {
        module: "planos",
        proyecto: projects[0],
        source_entity_id: String(plano),
        source_comment_id: "c-p0",
        target_title: "Plano Torre 1",
        recipient_user_id: member,
        actor_id: admin,
        actor_name: "Admin Multi",
        comment_excerpt: "@member revisar plano",
        created_at: 850,
      });
      // RFI in-app notification in project 0
      await ctx.db.insert("in_app_notifications", {
        module: "rfis",
        event_type: "response_added",
        proyecto: projects[0],
        source_entity_id: String(rfi),
        target_title: "RFI 1",
        title: "respondió",
        recipient_user_id: member,
        actor_name: "Admin Multi",
        created_at: 900,
      });

      // Requisicion deliveries: 1 valid + 1 with dangling notification_event_id
      const req = await ctx.db.insert("requisiciones", {
        proyecto: projects[0],
        folio: "REQ-001",
        tipo: "material",
        solicitante_id: member,
        solicitante_nombre: "Member",
        fecha_solicitud: "01/01/2026",
        status: "En proceso",
        created_at: 1,
      });
      const validEvent = await ctx.db.insert("notification_events", {
        proyecto: projects[0],
        requisicion_id: req,
        type: "created",
        subject: "REQ-001",
        actor_id: admin,
        actor_name: "Admin Multi",
        channel: "in_app",
        status: "sent",
        recipient_count: 1,
        sent_count: 1,
        failed_count: 0,
        created_at: 950,
      });
      const deletedEvent = await ctx.db.insert("notification_events", {
        proyecto: projects[0],
        requisicion_id: req,
        type: "created",
        subject: "REQ-DEL",
        actor_id: admin,
        actor_name: "Admin Multi",
        channel: "in_app",
        status: "sent",
        recipient_count: 1,
        sent_count: 1,
        failed_count: 0,
        created_at: 990,
      });
      await ctx.db.delete(deletedEvent);

      await ctx.db.insert("notification_deliveries", {
        notification_event_id: validEvent,
        proyecto: projects[0],
        requisicion_id: req,
        recipient_user_id: member,
        recipient_name: "Member",
        recipient_email: "member@example.test",
        channel: "in_app",
        status: "sent",
        created_at: 950,
      });
      await ctx.db.insert("notification_deliveries", {
        notification_event_id: deletedEvent,
        proyecto: projects[0],
        requisicion_id: req,
        recipient_user_id: member,
        recipient_name: "Member",
        recipient_email: "member@example.test",
        channel: "in_app",
        status: "sent",
        created_at: 990,
      });

      return { projects, histOld, histIndivRead, histUnread };
    });

    const memberAuth = t.withIdentity({ subject: "member-multi" });
    const memberFeed = await memberAuth.query(api.notifications.getFeed, {});

    // Member sees: valid req (950), RFI (900), plano mention p0 (850), general task org-a (750),
    // and 3 history items on assignedTask (700, 600, 400). Dangling req (990), unassigned task (720),
    // and p14 mention (800) are excluded.
    expect(memberFeed.map((item) => item.created_at)).toEqual([
      950, 900, 850, 750, 700, 600, 400,
    ]);
    expect(
      memberFeed.find((i) => i.source_id === String(data.histOld))?.is_unread,
    ).toBe(false);
    expect(
      memberFeed.find((i) => i.source_id === String(data.histIndivRead))?.is_unread,
    ).toBe(false);
    expect(
      memberFeed.find((i) => i.source_id === String(data.histUnread))?.is_unread,
    ).toBe(true);

    // Slicing to limit=3 skips the dangling req delivery (990) and still returns 3 valid items
    const limitedFeed = await memberAuth.query(api.notifications.getFeed, {
      limit: 3,
    });
    expect(limitedFeed).toHaveLength(3);
    expect(limitedFeed.map((item) => item.created_at)).toEqual([950, 900, 850]);

    const memberSummary = await memberAuth.query(
      api.notifications.getUnreadSummary,
      {},
    );
    expect(memberSummary).toEqual({
      total: 6, // 2 unread req deliveries + rfi (1) + plano mention (1) + general task (1) + histUnread (1)
      mentions: 1,
      byModule: {
        tareas: 2,
        rfis: 1,
        requisiciones: 2,
        planos: 1,
        bitacora_foto: 0,
        programa_obra: 0,
      },
    });

    // Global admin sees unassigned project task (720) + general task org-a (750)
    const adminFeed = await t
      .withIdentity({ subject: "admin-multi" })
      .query(api.notifications.getFeed, {});
    expect(adminFeed.map((item) => item.created_at)).toEqual([750, 720]);

    // Other org user (org-b) does NOT see org-a general task (750)
    const otherOrgFeed = await t
      .withIdentity({ subject: "other-org-user" })
      .query(api.notifications.getFeed, {});
    expect(otherOrgFeed).toEqual([]);
  });

  it("isolates getFeed and getUnreadSummary across workspaces when OGC_WORKSPACES_ENABLED is true", async () => {
    vi.stubEnv("OGC_WORKSPACES_ENABLED", "true");
    const t = convexTest(schema, modules);
    const { projA } = await t.run(async (ctx) => {
      await ctx.db.insert("workspaces", {
        name: "Empresa A",
        slug: "empresa-a",
        clerk_org_id: "org_ws_a",
        legacy: false,
        status: "active",
      });
      await ctx.db.insert("workspaces", {
        name: "Empresa B",
        slug: "empresa-b",
        clerk_org_id: "org_ws_b",
        legacy: false,
        status: "active",
      });
      const adminA = await ctx.db.insert("users", {
        workspace_id: "org_ws_a",
        organization_id: "org_ws_a",
        clerkId: "user_ws",
        email: "user@ws.test",
        name: "User WS",
        role: "admin",
        allowed_desarrollos: [],
        created_at: 1,
        invitation_status: "accepted",
      });
      const actorA = await ctx.db.insert("users", {
        workspace_id: "org_ws_a",
        organization_id: "org_ws_a",
        clerkId: "actor_ws_a",
        email: "actorA@ws.test",
        name: "Actor A",
        role: "user",
        allowed_desarrollos: [],
        created_at: 1,
        invitation_status: "accepted",
      });
      await ctx.db.insert("users", {
        workspace_id: "org_ws_b",
        organization_id: "org_ws_b",
        clerkId: "user_ws",
        email: "user@ws.test",
        name: "User WS",
        role: "admin",
        allowed_desarrollos: [],
        created_at: 1,
        invitation_status: "accepted",
      });
      const pA = await ctx.db.insert("desarrollos", {
        workspace_id: "org_ws_a",
        organization_id: "org_ws_a",
        nombre: "Obra A",
        descripcion: "",
        image: "",
      });
      const taskA = await ctx.db.insert("tareas", {
        workspace_id: "org_ws_a",
        organization_id: "org_ws_a",
        proyecto: pA,
        titulo: "Tarea A",
        asignados: [adminA],
        partidas: [],
        created_by_id: actorA,
        created_by_name: "Actor A",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 10,
      });
      await ctx.db.insert("tarea_history", {
        workspace_id: "org_ws_a",
        organization_id: "org_ws_a",
        proyecto: pA,
        tarea_id: taskA,
        action: "created",
        changed_by_id: actorA,
        changed_by_name: "Actor A",
        created_at: 100,
      });
      return { projA: pA };
    });

    const orgA = t.withIdentity({ subject: "user_ws", org_id: "org_ws_a" });
    const orgB = t.withIdentity({ subject: "user_ws", org_id: "org_ws_b" });

    const feedA = await orgA.query(api.notifications.getFeed, {});
    expect(feedA).toHaveLength(1);
    expect(feedA[0].proyecto).toBe(projA);
    expect((await orgA.query(api.notifications.getUnreadSummary, {})).total).toBe(1);

    expect(await orgB.query(api.notifications.getFeed, {})).toEqual([]);
    expect((await orgB.query(api.notifications.getUnreadSummary, {})).total).toBe(0);
  });
});
