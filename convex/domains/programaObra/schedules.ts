import { type MutationCtx, type QueryCtx } from "../../_generated/server";
import { paginationOptsValidator } from "convex/server";
import { assertBudgetParent } from "../../partidaReferences";
import { v } from "convex/values";
import { Id } from "../../_generated/dataModel";
import {
  assertProgramCapability,
  bumpProgramVersion,
  executionContext,
  updateLegacyExecutionProgress,
} from "../../programaObraExecution";
import { programDate, projectProgramDates } from "../../../src/lib/programa-obra-rules";
import { resolveProgressRecord } from "../../../src/lib/programa-obra-progress";
import { previewProgramImport } from "../../programaObraImport";
import { programImportRowValidator } from "../../programaObraImportValidators";
import { saveProgramWeight } from "../../programaObraWeight";
import {
  assertAdmin,
  assertCanWrite,
  checkDesarrolloAccess,
} from "../../permissions";
import { validateMilestonePercentage, validateReminderDays } from "../../programaObraMilestoneRules";
import { mutationDef, queryDef } from "../endpointDef";

export async function assertProjectAccess(
  ctx: QueryCtx | MutationCtx,
  proyectoId: Id<"desarrollos">,
) {
  if (!(await checkDesarrolloAccess(ctx, proyectoId))) {
    throw new Error("No tienes acceso a este proyecto.");
  }
}

export async function assertPartidaInProject(
  ctx: QueryCtx | MutationCtx,
  partidaId: Id<"partidas">,
  proyectoId: Id<"desarrollos">,
) {
  const partida = await ctx.db.get(partidaId);
  if (!partida || partida.proyecto !== proyectoId) {
    throw new Error("La partida no pertenece al proyecto seleccionado.");
  }
  return partida;
}

// ============================================================
// SCHEDULING (programa_obra table) - per nivel 1 partida
// ============================================================

// Get all schedules for a project
export const getSchedulesByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    const [schedules, details, context] = await Promise.all([
      ctx.db.query("programa_obra").withIndex("by_proyecto_partida", (q) => q.eq("proyecto", args.proyecto_id)).collect(),
      ctx.db.query("programa_obra_detalle").withIndex("by_proyecto_partida_familia", (q) => q.eq("proyecto", args.proyecto_id)).collect(),
      executionContext(ctx, args.proyecto_id),
    ]);
    return projectProgramDates(schedules, details, context.activities).schedules;
  },
});

// Get schedule for a specific partida
export const getScheduleByPartidaDef = queryDef({
  args: {
    partida_id: v.id("partidas"),
  },
  handler: async (ctx, args) => {
    const partida = await ctx.db.get(args.partida_id);
    if (!partida?.proyecto) return null;
    await assertProjectAccess(ctx, partida.proyecto);
    return await ctx.db
      .query("programa_obra")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.partida_id))
      .first();
  },
});

// Upsert schedule for a nivel 1 partida
export const upsertScheduleDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"),
    fecha_inicio: v.optional(v.string()),
    fecha_fin: v.optional(v.string()),
    anticipo_fecha: v.optional(v.string()),
    anticipo_porcentaje: v.optional(v.number()),
    suministro_fecha: v.optional(v.string()),
    finiquito_fecha: v.optional(v.string()),
    finiquito_porcentaje: v.optional(v.number()),
    anticipo_recordatorio_dias: v.optional(v.number()),
    suministro_recordatorio_dias: v.optional(v.number()),
    finiquito_recordatorio_dias: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    const execution = await executionContext(ctx, args.proyecto);
    if (execution.config) await assertProgramCapability(ctx, args.proyecto, "plan");
    for (const value of [args.fecha_inicio, args.fecha_fin]) if (value && !programDate(value)) throw new Error("La fecha no es válida.");
    if (args.fecha_inicio && args.fecha_fin && programDate(args.fecha_inicio)! > programDate(args.fecha_fin)!) throw new Error("El fin no puede ser anterior al inicio.");
    await assertPartidaInProject(ctx, args.partida_id, args.proyecto);
    validateMilestonePercentage(args.anticipo_porcentaje);
    validateMilestonePercentage(args.finiquito_porcentaje);
    validateReminderDays(args.anticipo_recordatorio_dias);
    validateReminderDays(args.suministro_recordatorio_dias);
    validateReminderDays(args.finiquito_recordatorio_dias);

    const existing = await ctx.db
      .query("programa_obra")
      .withIndex("by_proyecto_partida", (q) =>
        q.eq("proyecto", args.proyecto).eq("partida_id", args.partida_id)
      )
      .first();

    if (execution.config?.enabled && (programDate(existing?.fecha_inicio) !== programDate(args.fecha_inicio) || programDate(existing?.fecha_fin) !== programDate(args.fecha_fin))) throw new Error("Revisa y aprueba las fechas desde las actividades por frente.");
    await bumpProgramVersion(ctx, args.proyecto);
    if (existing) {
      await ctx.db.patch(existing._id, {
        fecha_inicio: args.fecha_inicio,
        fecha_fin: args.fecha_fin,
        anticipo_fecha: args.anticipo_fecha,
        anticipo_porcentaje: args.anticipo_porcentaje,
        suministro_fecha: args.suministro_fecha,
        finiquito_fecha: args.finiquito_fecha,
        finiquito_porcentaje: args.finiquito_porcentaje,
        anticipo_recordatorio_dias: args.anticipo_recordatorio_dias,
        suministro_recordatorio_dias: args.suministro_recordatorio_dias,
        finiquito_recordatorio_dias: args.finiquito_recordatorio_dias,
      });
      return existing._id;
    } else {
      return await ctx.db.insert("programa_obra", {
        proyecto: args.proyecto,
        partida_id: args.partida_id,
        fecha_inicio: args.fecha_inicio,
        fecha_fin: args.fecha_fin,
        anticipo_fecha: args.anticipo_fecha,
        anticipo_porcentaje: args.anticipo_porcentaje,
        suministro_fecha: args.suministro_fecha,
        finiquito_fecha: args.finiquito_fecha,
        finiquito_porcentaje: args.finiquito_porcentaje,
        anticipo_recordatorio_dias: args.anticipo_recordatorio_dias,
        suministro_recordatorio_dias: args.suministro_recordatorio_dias,
        finiquito_recordatorio_dias: args.finiquito_recordatorio_dias,
      });
    }
  },
});

// Upsert schedule for a nivel 2 familia with parent date validation
export const upsertFamiliaScheduleDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"),
    parent_partida_id: v.id("partidas"),
    fecha_inicio: v.optional(v.string()),
    fecha_fin: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    const execution = await executionContext(ctx, args.proyecto);
    if (execution.config) await assertProgramCapability(ctx, args.proyecto, "plan");
    for (const value of [args.fecha_inicio, args.fecha_fin]) if (value && !programDate(value)) throw new Error("La fecha no es válida.");
    if (args.fecha_inicio && args.fecha_fin && programDate(args.fecha_inicio)! > programDate(args.fecha_fin)!) throw new Error("El fin no puede ser anterior al inicio.");
    const partida = await assertPartidaInProject(ctx, args.partida_id, args.proyecto);
    const parentPartida = await assertPartidaInProject(ctx, args.parent_partida_id, args.proyecto);
    if (
      parentPartida.nivel !== 1 ||
      partida.nivel !== 2 ||
      partida.partida_nombre !== parentPartida.nombre
    ) {
      throw new Error("La familia no pertenece a la partida seleccionada.");
    }

    const parseDateStr = (s: string): Date => {
      if (s.includes("/")) {
        const [d, m, y] = s.split("/").map(Number);
        return new Date(y, m - 1, d);
      }
      const [y, m, d] = s.split("-").map(Number);
      return new Date(y, m - 1, d);
    };

    // Validate dates are within parent range
    const parentSchedule = await ctx.db
      .query("programa_obra")
      .withIndex("by_proyecto_partida", (q) =>
        q.eq("proyecto", args.proyecto).eq("partida_id", args.parent_partida_id)
      )
      .first();

    if (parentSchedule) {
      if (parentSchedule.fecha_inicio && args.fecha_inicio) {
        const parentStart = parseDateStr(parentSchedule.fecha_inicio);
        const familiaStart = parseDateStr(args.fecha_inicio);
        if (familiaStart < parentStart) {
          throw new Error(
            "Fecha inicio de familia no puede ser anterior a la fecha inicio de la partida"
          );
        }
      }
      if (parentSchedule.fecha_fin && args.fecha_fin) {
        const parentEnd = parseDateStr(parentSchedule.fecha_fin);
        const familiaEnd = parseDateStr(args.fecha_fin);
        if (familiaEnd > parentEnd) {
          throw new Error(
            "Fecha fin de familia no puede ser posterior a la fecha fin de la partida"
          );
        }
      }
    }

    const existing = await ctx.db
      .query("programa_obra")
      .withIndex("by_proyecto_partida", (q) =>
        q.eq("proyecto", args.proyecto).eq("partida_id", args.partida_id)
      )
      .first();

    if (execution.config?.enabled && (programDate(existing?.fecha_inicio) !== programDate(args.fecha_inicio) || programDate(existing?.fecha_fin) !== programDate(args.fecha_fin))) throw new Error("Revisa y aprueba las fechas desde las actividades por frente.");
    await bumpProgramVersion(ctx, args.proyecto);
    if (existing) {
      await ctx.db.patch(existing._id, {
        fecha_inicio: args.fecha_inicio,
        fecha_fin: args.fecha_fin,
      });
      return existing._id;
    } else {
      return await ctx.db.insert("programa_obra", {
        proyecto: args.proyecto,
        partida_id: args.partida_id,
        fecha_inicio: args.fecha_inicio,
        fecha_fin: args.fecha_fin,
      });
    }
  },
});

// ============================================================
// PONDERACIÓN (programa_obra_ponderacion table)
// ============================================================

// Get all ponderaciones for a project
export const getPonderacionesByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    return await ctx.db
      .query("programa_obra_ponderacion")
      .withIndex("by_proyecto_parent", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();
  },
});

// Get ponderaciones for children of a specific nivel 1 partida
export const getPonderacionesByParentDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    parent_partida_nombre: v.string(),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    return await ctx.db
      .query("programa_obra_ponderacion")
      .withIndex("by_proyecto_parent", (q) =>
        q.eq("proyecto", args.proyecto_id).eq("parent_partida_nombre", args.parent_partida_nombre)
      )
      .collect();
  },
});

// Upsert ponderación for a familia/sub-partida
export const upsertPonderacionDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"),
    parent_partida_nombre: v.string(),
    peso: v.number(),
  },
  handler: async (ctx, args) => {
    await assertAdmin(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    await assertPartidaInProject(ctx, args.partida_id, args.proyecto);
    validateMilestonePercentage(args.peso);

    const existing = await ctx.db
      .query("programa_obra_ponderacion")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.partida_id))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { peso: args.peso });
      return existing._id;
    } else {
      return await ctx.db.insert("programa_obra_ponderacion", {
        proyecto: args.proyecto,
        partida_id: args.partida_id,
        parent_partida_nombre: args.parent_partida_nombre,
        peso: args.peso,
      });
    }
  },
});

// ============================================================
// AVANCE REAL (avance_real table) - per nivel 3 sub-partida
// ============================================================

// Get all avance real entries for a project
export const getAvanceRealByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    return await ctx.db
      .query("avance_real")
      .withIndex("by_proyecto_partida", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();
  },
});

// Get avance real for a specific partida
export const getAvanceRealByPartidaDef = queryDef({
  args: {
    partida_id: v.id("partidas"),
  },
  handler: async (ctx, args) => {
    const partida = await ctx.db.get(args.partida_id);
    if (!partida?.proyecto) return null;
    await assertProjectAccess(ctx, partida.proyecto);
    return await ctx.db
      .query("avance_real")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.partida_id))
      .first();
  },
});

// Upsert avance real for a sub-partida
export const upsertAvanceRealDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_id: v.id("partidas"),
    porcentaje: v.number(),
    fecha: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    await assertPartidaInProject(ctx, args.partida_id, args.proyecto);
    validateMilestonePercentage(args.porcentaje);
    const execution = await executionContext(ctx, args.proyecto);
    if (execution.config?.enabled) throw new Error("Registra el avance por actividad y frente en el programa activo.");

    const existing = await ctx.db
      .query("avance_real")
      .withIndex("by_proyecto_partida", (q) =>
        q.eq("proyecto", args.proyecto).eq("partida_id", args.partida_id)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        porcentaje: args.porcentaje,
        fecha: args.fecha,
        updated_at: Date.now(),
      });
      return existing._id;
    } else {
      return await ctx.db.insert("avance_real", {
        proyecto: args.proyecto,
        partida_id: args.partida_id,
        porcentaje: args.porcentaje,
        fecha: args.fecha,
        updated_at: Date.now(),
      });
    }
  },
});

// ============================================================
// ADD FAMILIA / SUB-PARTIDA from Programa de Obra
// ============================================================

// Add a new familia (nivel 2) under a nivel 1 partida
export const addFamiliaDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_nombre: v.string(), // Parent nivel 1 partida name
    familia: v.string(), // New familia name
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);

    const parentPartida = await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) =>
        q.eq("proyecto", args.proyecto).eq("nivel", 1).eq("nombre", args.partida_nombre),
      )
      .first();
    if (!parentPartida) {
      throw new Error("La partida padre no pertenece al proyecto seleccionado.");
    }

    return await ctx.db.insert("partidas", {
      nivel: 2,
      nombre: args.partida_nombre,
      familia: args.familia,
      sub_partida: "",
      partida_nombre: args.partida_nombre,
      unidad: "global",
      cantidad: 0,
      precio_unitario: 0,
      presupuesto_original: 0,
      presupuesto_aprobado: 0,
      pagado: 0,
      por_gastar: 0,
      archivo_origen: "programa_obra",
      proyecto: args.proyecto,
    });
  },
});

// Add a new sub-partida (nivel 3) under a familia
export const addSubPartidaDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    partida_nombre: v.string(), // Parent nivel 1 partida name
    familia: v.string(), // Parent familia name
    sub_partida: v.string(), // New sub-partida name
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    await assertBudgetParent(ctx, args.proyecto, args.partida_nombre, args.familia);

    return await ctx.db.insert("partidas", {
      nivel: 3,
      nombre: args.partida_nombre,
      familia: args.familia,
      sub_partida: args.sub_partida,
      partida_nombre: args.partida_nombre,
      unidad: "global",
      cantidad: 0,
      precio_unitario: 0,
      presupuesto_original: 0,
      presupuesto_aprobado: 0,
      pagado: 0,
      por_gastar: 0,
      archivo_origen: "programa_obra",
      proyecto: args.proyecto,
    });
  },
});

// ============================================================
// AVANCE on DETALLE (programa_obra_detalle.avance_porcentaje)
// ============================================================

// Update avance_porcentaje on a programa_obra_detalle record
export const updateDetalleAvanceDef = mutationDef({
  args: {
    detalle_id: v.id("programa_obra_detalle"),
    avance_porcentaje: v.number(),
    execution_date: v.optional(v.string()),
    actual_start: v.optional(v.string()),
    actual_finish: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);

    const detalle = await ctx.db.get(args.detalle_id);
    if (!detalle) {
      throw new Error("Detalle de programa de obra no encontrado");
    }
    await assertProjectAccess(ctx, detalle.proyecto);
    validateMilestonePercentage(args.avance_porcentaje);
    if (await updateLegacyExecutionProgress(ctx, detalle, args.avance_porcentaje, args.execution_date, args.reason, args.actual_start, args.actual_finish)) return { success: true };
    if (args.avance_porcentaje < (detalle.avance_porcentaje ?? 0) && !args.reason?.trim()) throw new Error("Explica el motivo de la reducción o reapertura.");

    const previousValue = detalle.avance_porcentaje;
    const { actual_start, actual_finish, progress_as_of, changed } = resolveProgressRecord({ ...detalle, progress: previousValue ?? 0 }, {
      progress: args.avance_porcentaje, execution_date: args.execution_date, actual_start: args.actual_start, actual_finish: args.actual_finish, reason: args.reason,
    });
    if (!changed) {
      return { success: true };
    }

    const user = await ctx.auth.getUserIdentity();
    let userId: Id<"users"> | undefined;
    let userName: string | undefined;
    if (user) {
      const dbUser = await ctx.db
        .query("users")
        .withIndex("by_clerk_id", (q) => q.eq("clerkId", user.subject))
        .first();
      if (dbUser) {
        userId = dbUser._id;
        userName = dbUser.name;
      }
    }

    await ctx.db.patch(args.detalle_id, {
      avance_porcentaje: args.avance_porcentaje,
      actual_start, actual_finish, progress_as_of,
    });

    await ctx.db.insert("programa_obra_avance_historial", {
      proyecto: detalle.proyecto,
      detalle_id: args.detalle_id,
      partida: detalle.partida,
      familia: detalle.familia,
      old_value: previousValue,
      new_value: args.avance_porcentaje,
      old_actual_start: detalle.actual_start, actual_start,
      old_actual_finish: detalle.actual_finish, actual_finish,
      old_progress_as_of: detalle.progress_as_of, execution_date: progress_as_of,
      reason: args.reason?.trim() || "Registro de avance físico",
      changed_by_id: userId,
      changed_by_name: userName,
      created_at: Date.now(),
    });

    return { success: true };
  },
});

export const getAvanceHistorialByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    return await ctx.db
      .query("programa_obra_avance_historial")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();
  },
});

export const getAvanceHistorialByProyectoPaginatedDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    return await ctx.db
      .query("programa_obra_avance_historial")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto_id))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

// Update peso on a programa_obra record (level 0 partida)
export const updateSchedulePesoDef = mutationDef({
  args: {
    schedule_id: v.id("programa_obra"),
    peso: v.number(),
    review_token: v.string(),
  },
  handler: async (ctx, args) => {
    return saveProgramWeight(ctx, { kind: "schedule", id: args.schedule_id }, args.peso, args.review_token);
  },
});

// Update peso on a programa_obra_detalle record (level 1 familia)
export const updateDetallePesoDef = mutationDef({
  args: {
    detalle_id: v.id("programa_obra_detalle"),
    peso: v.number(),
    review_token: v.string(),
  },
  handler: async (ctx, args) => {
    return saveProgramWeight(ctx, { kind: "detail", id: args.detalle_id }, args.peso, args.review_token);
  },
});

// Update dates + time extension on a programa_obra_detalle record
export const updateDetalleScheduleDef = mutationDef({
  args: {
    detalle_id: v.id("programa_obra_detalle"),
    fecha_inicio: v.optional(v.string()),
    fecha_fin: v.optional(v.string()),
    tiempo_extra_cantidad: v.optional(v.number()),
    tiempo_extra_unidad: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    const detalle = await ctx.db.get(args.detalle_id);
    if (!detalle) throw new Error("Detalle de programa de obra no encontrado.");
    await assertProjectAccess(ctx, detalle.proyecto);
    const execution = await executionContext(ctx, detalle.proyecto);
    if (execution.config) throw new Error("Revisa y aprueba una propuesta de reprogramación en Actividades.");
    if (args.fecha_inicio && !programDate(args.fecha_inicio) || args.fecha_fin && !programDate(args.fecha_fin)) throw new Error("Las fechas no son válidas.");
    if (args.fecha_inicio && args.fecha_fin && programDate(args.fecha_inicio)! > programDate(args.fecha_fin)!) throw new Error("El fin no puede ser anterior al inicio.");
    await ctx.db.patch(args.detalle_id, {
      fecha_inicio: args.fecha_inicio,
      fecha_fin: args.fecha_fin,
      tiempo_extra_cantidad: args.tiempo_extra_cantidad,
      tiempo_extra_unidad: args.tiempo_extra_unidad,
    });
    await bumpProgramVersion(ctx, detalle.proyecto);
    return { success: true };
  },
});

// ============================================================
// DETALLE queries (programa_obra_detalle table)
// ============================================================

// Get all detalle records for a project
export const getDetallesByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    const [schedules, details, context] = await Promise.all([
      ctx.db.query("programa_obra").withIndex("by_proyecto_partida", (q) => q.eq("proyecto", args.proyecto_id)).collect(),
      ctx.db.query("programa_obra_detalle").withIndex("by_proyecto_partida_familia", (q) => q.eq("proyecto", args.proyecto_id)).collect(),
      executionContext(ctx, args.proyecto_id),
    ]);
    return projectProgramDates(schedules, details, context.activities).details;
  },
});

// Get detalle records for a specific parent programa_obra record
export const getDetallesByProgramaObraDef = queryDef({
  args: {
    programa_obra_id: v.id("programa_obra"),
  },
  handler: async (ctx, args) => {
    const schedule = await ctx.db.get(args.programa_obra_id);
    if (!schedule) return [];
    await assertProjectAccess(ctx, schedule.proyecto);
    return await ctx.db
      .query("programa_obra_detalle")
      .withIndex("by_programa_obra", (q) =>
        q.eq("programa_obra_id", args.programa_obra_id)
      )
      .collect();
  },
});

// ============================================================
// BULK UPSERT FROM EXCEL
// ============================================================

export const previewExcelImportDef = queryDef({
  args: { proyecto: v.id("desarrollos"), rows: v.array(programImportRowValidator), archive_absent: v.optional(v.boolean()) },
  handler: async (ctx, args) => { await assertProjectAccess(ctx, args.proyecto); return previewProgramImport(ctx, args.proyecto, args.rows, args.archive_absent); },
});
