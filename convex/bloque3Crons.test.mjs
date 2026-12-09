import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { internal } from "./_generated/api";

afterEach(() => {
  vi.useRealTimers();
});

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

describe("Bloque 3: cron query bounds, batching, and legacy task migration", () => {
  it("generateWeeklyMinutes skips completed legacy backfill and creates one minute per active org", async () => {
    const t = convexTest(schema, modules);
    const { projA, orgUser } = await t.run(async (ctx) => {
      const a = await ctx.db.insert("desarrollos", {
        nombre: "Org A Project",
        descripcion: "",
        image: "",
        organization_id: "org-a",
        status: "En proceso",
      });
      await ctx.db.insert("desarrollos", {
        nombre: "Cancelled Project",
        descripcion: "",
        image: "",
        organization_id: "org-cancelled",
        status: "Cancelado",
      });
      const u = await ctx.db.insert("users", {
        clerkId: "u-cron",
        email: "u@cron.test",
        name: "Cron User",
        role: "admin",
        organization_id: "org-a",
        allowed_desarrollos: [a],
        created_at: 0,
      });
      // Legacy task missing tipo/origen/organization_id
      await ctx.db.insert("tareas", {
        proyecto: a,
        titulo: "Minuta legacy",
        asignados: [u],
        partidas: [],
        created_by_id: u,
        created_by_name: "Cron User",
        status: "Pendiente",
        prioridad: "Media",
        created_at: 1,
      });
      return { projA: a, orgUser: u };
    });

    const minuteRes = await t.mutation(internal.tareas.generateWeeklyMinutes, {
      timestamp: Date.UTC(2026, 5, 8, 15, 0, 0),
    });
    expect(minuteRes).toEqual({ created: 1, weekStart: "2026-06-08" });

    // Second run is idempotent and does not touch legacy task
    const secondRun = await t.mutation(internal.tareas.generateWeeklyMinutes, {
      timestamp: Date.UTC(2026, 5, 8, 16, 0, 0),
    });
    expect(secondRun).toEqual({ created: 0, weekStart: "2026-06-08" });

    // Legacy task was not inline-patched by generateWeeklyMinutes
    const beforeMigration = await t.run((ctx) =>
      ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", projA)).first(),
    );
    expect(beforeMigration?.tipo).toBeUndefined();

    // Paginated migration backfills across pages safely (autoContinue disabled to test explicit paging)
    const p1 = await t.mutation(internal.tareas.backfillLegacyTasksPage, {
      cursor: null,
      batchSize: 1,
      autoContinue: false,
    });
    expect(p1.processed).toBe(1);
    expect(p1.isDone).toBe(false);
    const p2 = await t.mutation(internal.tareas.backfillLegacyTasksPage, {
      cursor: p1.continueCursor,
      batchSize: 10,
      autoContinue: false,
    });
    expect(p2.isDone).toBe(true);

    const afterMigration = await t.run((ctx) => ctx.db.get(beforeMigration._id));
    expect(afterMigration).toMatchObject({
      organization_id: "org-a",
      tipo: "minuta",
      origen: "usuario",
    });
    expect(orgUser).toBeDefined();
  });

  it("getDueTaskCandidates uses by_status_fecha_limite bounds without reading completed/cancelled/unscheduled/far-future tasks", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const proj = await ctx.db.insert("desarrollos", {
        nombre: "Cron Project",
        descripcion: "",
        image: "",
        organization_id: "org-c",
      });
      const user = await ctx.db.insert("users", {
        clerkId: "assignee-1",
        email: "assignee@cron.test",
        name: "Assignee",
        role: "user",
        organization_id: "org-c",
        allowed_desarrollos: [proj],
        created_at: 0,
      });
      const base = {
        proyecto: proj,
        organization_id: "org-c",
        asignados: [user],
        partidas: [],
        created_by_id: user,
        created_by_name: "Assignee",
        prioridad: "Media",
        created_at: 1,
      };
      const overdue = await ctx.db.insert("tareas", {
        ...base,
        titulo: "Overdue",
        status: "Pendiente",
        fecha_limite: "2026-06-08",
      });
      const dueToday = await ctx.db.insert("tareas", {
        ...base,
        titulo: "Due today",
        status: "En progreso",
        fecha_limite: "2026-06-10",
      });
      const dueSoon = await ctx.db.insert("tareas", {
        ...base,
        titulo: "Due soon",
        status: "Bloqueada",
        fecha_limite: "2026-06-13",
      });
      // Must be excluded by index bounds or status:
      await ctx.db.insert("tareas", {
        ...base,
        titulo: "Far future",
        status: "Pendiente",
        fecha_limite: "2026-06-14",
      });
      await ctx.db.insert("tareas", {
        ...base,
        titulo: "No due date",
        status: "Pendiente",
      });
      await ctx.db.insert("tareas", {
        ...base,
        titulo: "Completed overdue",
        status: "Completada",
        fecha_limite: "2026-06-01",
      });
      await ctx.db.insert("tareas", {
        ...base,
        titulo: "Cancelled today",
        status: "Cancelada",
        fecha_limite: "2026-06-10",
      });
      await ctx.db.insert("tareas", {
        ...base,
        titulo: "Unassigned due",
        asignados: [],
        status: "Pendiente",
        fecha_limite: "2026-06-10",
      });
      return { overdue, dueToday, dueSoon };
    });

    const candidates = await t.query(internal.taskNotifications.getDueTaskCandidates, {
      today: "2026-06-10",
    });
    expect(candidates.map((c) => [c.taskId, c.type])).toEqual(
      expect.arrayContaining([
        [ids.overdue, "overdue"],
        [ids.dueToday, "due_today"],
        [ids.dueSoon, "due_soon"],
      ]),
    );
    expect(candidates).toHaveLength(3);
  });

  it("scanDueTaskNotifications schedules batches via ctx.scheduler without failing on empty resend env in scan phase", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const user = await ctx.db.insert("users", {
        clerkId: "u-sched",
        email: "sched@cron.test",
        name: "Sched",
        role: "admin",
        organization_id: "org-s",
        allowed_desarrollos: [],
        created_at: 0,
      });
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Mexico_City",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const byType = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const todayIso = `${byType.year}-${byType.month}-${byType.day}`;
      await ctx.db.insert("tareas", {
        organization_id: "org-s",
        titulo: "Scheduled task",
        asignados: [user],
        partidas: [],
        created_by_id: user,
        created_by_name: "Sched",
        status: "Pendiente",
        prioridad: "Alta",
        fecha_limite: todayIso,
        created_at: 1,
      });
    });

    const scanResult = await t.action(internal.taskNotifications.scanDueTaskNotifications, {});
    expect(scanResult.candidates).toBe(1);
    expect(scanResult.scheduled).toBe(1);
    expect(scanResult.batches).toBe(1);

    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled).toHaveLength(1);
  });
});
