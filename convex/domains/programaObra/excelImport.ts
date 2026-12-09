import { v } from "convex/values";
import { Id } from "../../_generated/dataModel";
import { bumpProgramVersion, executionContext } from "../../programaObraExecution";
import { programDate } from "../../../src/lib/programa-obra-rules";
import { previewProgramImport } from "../../programaObraImport";
import {
  assertProgramAttemptFile,
  assertProgramConfirmation,
  writableProgramAttempt,
} from "../../programaObraImportHistory";
import {
  PROGRAM_IMPORT_TIMEOUT,
  programImportConfirmationArgs,
  programImportPatchChanged,
  type ProgramImportResult,
} from "../../programaObraImportValidators";
import { validateMilestonePercentage } from "../../programaObraMilestoneRules";
import { mutationDef } from "../endpointDef";

export const bulkUpsertFromExcelDef = mutationDef({
  args: {
    ...programImportConfirmationArgs,
    attempt_id: v.id("programa_obra_import_attempts"),
  },
  handler: async (ctx, args): Promise<ProgramImportResult> => {
    const attempt = await writableProgramAttempt(ctx, args.attempt_id);
    if (attempt.proyecto !== args.proyecto) throw new Error("El intento no pertenece al proyecto.");
    await assertProgramConfirmation(attempt, args);
    // Recover a committed confirmation before comparing its now-obsolete programme fingerprint.
    if (attempt.result) return attempt.result;
    if (attempt.status !== "processing") throw new Error(attempt.error || "El intento ya terminó.");
    if (Date.now() >= attempt.created_at + PROGRAM_IMPORT_TIMEOUT) throw new Error("El intento de carga expiró.");
    await assertProgramAttemptFile(ctx, attempt);
    const execution = await executionContext(ctx, args.proyecto);
    const preview = await previewProgramImport(ctx, args.proyecto, args.rows, args.review.archive_absent);
    if (!preview.canApply) throw new Error("Resuelve las filas inválidas y los pendientes de reprogramación antes de importar.");
    if ((execution.config && !args.expected_fingerprint) || (args.expected_fingerprint && preview.fingerprint !== args.expected_fingerprint)) throw new Error("El programa cambió; vuelve a revisar la previsualización del Excel.");

    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let archived = 0;
    const errors: string[] = [];

    // Granular tracking
    let partidasCreated = 0;
    let partidasUpdated = 0;
    let partidasUnchanged = 0;
    let partidasSkipped = 0;
    let familiasCreated = 0;
    let familiasUpdated = 0;
    let familiasUnchanged = 0;
    let familiasSkipped = 0;

    const recordRow = async (row: typeof args.rows[number], targetKey: string, name: string, outcome: "created" | "updated" | "unchanged", before: unknown, after: unknown) => {
      await ctx.db.insert("programa_obra_import_items", {
        proyecto: args.proyecto, attempt_id: attempt._id, target_key: targetKey, name, kind: "row", outcome,
        review_index: args.rows.indexOf(row), row_json: JSON.stringify(row),
        before_json: before ? JSON.stringify(before) : undefined, after_json: JSON.stringify(after), imported_at: attempt.created_at,
      });
    };

    for (const row of args.rows) {
      validateMilestonePercentage(row.anticipo_porcentaje);
      validateMilestonePercentage(row.finiquito_porcentaje);
      validateMilestonePercentage(row.peso);
    }

    // Group rows by partida name for efficient processing
    const nivel1Rows = args.rows.filter((r) => r.nivel === 1);
    const childRows = args.rows.filter((r) => r.nivel === 2 || r.nivel === 3);

    // Keep omitted records and their history, but remove them from the current programme.
    if (args.review.archive_absent) {
      for (const missing of preview.absent) {
        const id = missing.id as Id<"programa_obra"> | Id<"programa_obra_detalle">;
        const before = await ctx.db.get(id);
        await ctx.db.patch(id, { archived: true });
        archived++;
        await ctx.db.insert("programa_obra_import_items", {
          proyecto: args.proyecto, attempt_id: attempt._id,
          target_key: `${missing.type === "partida" ? "schedule" : "detail"}:${id}`,
          name: missing.name, kind: "archive_effect", outcome: "updated",
          before_json: JSON.stringify(before), after_json: JSON.stringify(await ctx.db.get(id)),
          effect_reason: "Archivado por ausencia en el nuevo Excel; conserva su historial",
          imported_at: attempt.created_at,
        });
      }
      const absentDetailIds = new Set(preview.absent.filter((r) => r.type === "familia").map((r) => r.id));
      for (const activity of execution.activities) if (!activity.archived && absentDetailIds.has(activity.detalle_id)) {
        await ctx.db.patch(activity._id, { archived: true, archived_by_import: true });
      }
    }

    // Cache: partida name → programa_obra _id
    const programaObraCache = new Map<string, string>();
    // Map: raw Excel name → canonical DB partida name (for consistent storage)
    const nameToCanonical = new Map<string, string>();

    // Helper: normalize a string for fuzzy comparison (trim, collapse spaces, NFC normalize, uppercase)
    const normalize = (s: string) =>
      s.normalize("NFC").trim().replace(/\s+/g, " ").toUpperCase();

    // Pre-fetch all nivel 1 partidas for this project (used as fallback for fuzzy matching)
    const allNivel1Partidas = await ctx.db
      .query("partidas")
      .withIndex("by_nivel_proyecto", (q) =>
        q.eq("nivel", 1).eq("proyecto", args.proyecto)
      )
      .collect();

    // --- Process NIVEL 1 rows: upsert into programa_obra ---
    for (let i = 0; i < nivel1Rows.length; i++) {
      const row = nivel1Rows[i];
      const trimmedName = row.partida.trim();

      // 1. Try exact index match first (fast path)
      const resolvedName = preview.rows.find((m) => m.index === args.rows.indexOf(row))!.canonicalName;
      let partida = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) =>
          q.eq("proyecto", args.proyecto).eq("nivel", 1).eq("nombre", resolvedName)
        )
        .first();

      // 2. Fallback: normalized comparison (handles Unicode, extra spaces, case)
      if (!partida) {
        const normalizedInput = normalize(trimmedName);
        partida = allNivel1Partidas.find(
          (p) => normalize(p.nombre) === normalizedInput
        ) ?? null;
      }

      if (!partida) {
        errors.push(`Partida "${row.partida}" not found in project`);
        partidasSkipped++;
        continue;
      }

      // Check if programa_obra record already exists
      const matchedSchedule = preview.rows.find((m) => m.index === args.rows.indexOf(row))!.existingId;
      const existing = matchedSchedule ? await ctx.db.get(matchedSchedule as Id<"programa_obra">) : await ctx.db
        .query("programa_obra")
        .withIndex("by_proyecto_partida", (q) =>
          q.eq("proyecto", args.proyecto).eq("partida_id", partida._id)
        )
        .first();

      const data = {
        ...(existing?.archived ? { archived: false } : {}),
        fecha_inicio: row.fecha_inicio,
        fecha_fin: row.fecha_fin,
        anticipo_fecha: row.anticipo_fecha,
        anticipo_porcentaje: row.anticipo_porcentaje,
        suministro_fecha: row.suministro_fecha,
        finiquito_fecha: row.finiquito_fecha,
        finiquito_porcentaje: row.finiquito_porcentaje,
        peso: row.peso,
        orden: i,
      };

      // Map Excel name to canonical DB name for consistent storage
      nameToCanonical.set(row.partida, partida.nombre);
      nameToCanonical.set(trimmedName, partida.nombre);

      if (existing) {
        const changed = programImportPatchChanged(existing, data);
        if (changed) await ctx.db.patch(existing._id, data);
        programaObraCache.set(partida.nombre, existing._id);
        if (changed) { updated++; partidasUpdated++; } else { unchanged++; partidasUnchanged++; }
        await recordRow(row, `schedule:${existing._id}`, partida.nombre, changed ? "updated" : "unchanged", existing, await ctx.db.get(existing._id));
      } else {
        const id = await ctx.db.insert("programa_obra", {
          proyecto: args.proyecto,
          partida_id: partida._id,
          ...data,
        });
        programaObraCache.set(partida.nombre, id);
        created++;
        partidasCreated++;
        await recordRow(row, `schedule:${id}`, partida.nombre, "created", null, await ctx.db.get(id));
      }
    }

    // --- Process NIVEL 2/3 rows: upsert into programa_obra_detalle ---
    for (let i = 0; i < childRows.length; i++) {
      const row = childRows[i];
      const trimmedChildPartida = row.partida.trim();
      // Resolve canonical name, then look up in cache
      const rowMatch = preview.rows.find((m) => m.index === args.rows.indexOf(row))!;
      const canonicalPartida = rowMatch.canonicalName;
      nameToCanonical.set(row.partida, canonicalPartida);
      let parentId = canonicalPartida ? programaObraCache.get(canonicalPartida) : undefined;

      if (!parentId) {
        // 1. Exact index match
        let partida = await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q) =>
            q.eq("proyecto", args.proyecto).eq("nivel", 1).eq("nombre", canonicalPartida)
          )
          .first();

        // 2. Fallback: normalized comparison
        if (!partida) {
          const normalizedInput = normalize(trimmedChildPartida);
          partida = allNivel1Partidas.find(
            (p) => normalize(p.nombre) === normalizedInput
          ) ?? null;
        }

        if (partida) {
          const parentSchedule = await ctx.db
            .query("programa_obra")
            .withIndex("by_proyecto_partida", (q) =>
              q.eq("proyecto", args.proyecto).eq("partida_id", partida._id)
            )
            .first();

          if (parentSchedule) {
            parentId = parentSchedule._id;
            // Store with canonical name
            nameToCanonical.set(row.partida, partida.nombre);
            nameToCanonical.set(trimmedChildPartida, partida.nombre);
            programaObraCache.set(partida.nombre, parentId);
          }
        }
      }

      if (!parentId) {
        errors.push(
          `Parent programa_obra not found for partida "${row.partida}" (nivel ${row.nivel}, familia "${row.familia || ""}")`
        );
        familiasSkipped++;
        continue;
      }

      // Use canonical partida name for consistent storage and lookup
      const resolvedPartida = nameToCanonical.get(row.partida) ?? nameToCanonical.get(trimmedChildPartida) ?? trimmedChildPartida;

      // Check if detalle already exists (match by proyecto + partida + familia + subpartida + nivel)
      let existingDetalles = await ctx.db
        .query("programa_obra_detalle")
        .withIndex("by_proyecto_partida_familia", (q) =>
          q
            .eq("proyecto", args.proyecto)
            .eq("partida", resolvedPartida)
            .eq("familia", row.familia?.trim() || "")
        )
        .collect();

      // Fallback: try raw Excel name in case old records were stored with it
      if (existingDetalles.length === 0 && resolvedPartida !== row.partida) {
        existingDetalles = await ctx.db
          .query("programa_obra_detalle")
          .withIndex("by_proyecto_partida_familia", (q) =>
            q
              .eq("proyecto", args.proyecto)
              .eq("partida", row.partida)
              .eq("familia", row.familia?.trim() || "")
          )
          .collect();
      }

      const mappedDetail = rowMatch.existingId ? await ctx.db.get(rowMatch.existingId as Id<"programa_obra_detalle">) : null;
      const existingDetalle = mappedDetail ?? existingDetalles.find(
        (d) =>
          d.nivel === row.nivel &&
          (d.subpartida || "") === (row.subpartida || "")
      );

      const detalleData = {
        ...(existingDetalle?.archived ? { archived: false } : {}),
        fecha_inicio: row.fecha_inicio,
        fecha_fin: row.fecha_fin,
        anticipo_fecha: row.anticipo_fecha,
        anticipo_porcentaje: row.anticipo_porcentaje,
        suministro_fecha: row.suministro_fecha,
        finiquito_fecha: row.finiquito_fecha,
        finiquito_porcentaje: row.finiquito_porcentaje,
        peso: row.peso,
        orden: i,
      };

      if (existingDetalle) {
        for (const activity of execution.activities.filter((a) => a.detalle_id === existingDetalle._id && a.archived_by_import)) {
          await ctx.db.patch(activity._id, { archived: false, archived_by_import: undefined });
        }
        for (const activity of execution.activities.filter((a) => a.detalle_id === existingDetalle._id && (!a.archived || a.archived_by_import) && a.name === existingDetalle.familia)) {
          const name = row.familia?.trim() || existingDetalle.familia;
          if (name !== activity.name) await ctx.db.patch(activity._id, { name });
        }
        const patch = {
          ...detalleData,
          partida: resolvedPartida,
          familia: row.familia?.trim() || "",
          subpartida: row.subpartida?.trim(),
        };
        const changed = programImportPatchChanged(existingDetalle, patch);
        if (changed) await ctx.db.patch(existingDetalle._id, patch);
        if (changed) { updated++; familiasUpdated++; } else { unchanged++; familiasUnchanged++; }
        await recordRow(row, `detail:${existingDetalle._id}`, `${resolvedPartida} / ${patch.familia}${patch.subpartida ? ` / ${patch.subpartida}` : ""}`, changed ? "updated" : "unchanged", existingDetalle, await ctx.db.get(existingDetalle._id));
      } else {
        const id = await ctx.db.insert("programa_obra_detalle", {
          proyecto: args.proyecto,
          programa_obra_id: parentId as Id<"programa_obra">,
          nivel: row.nivel,
          partida: resolvedPartida,
          familia: row.familia?.trim() || "",
          subpartida: row.subpartida?.trim(),
          ...detalleData,
        });
        created++;
        familiasCreated++;
        await recordRow(row, `detail:${id}`, `${resolvedPartida} / ${row.familia}${row.subpartida ? ` / ${row.subpartida}` : ""}`, "created", null, await ctx.db.get(id));
      }
    }

    if (preview.proposal) {
      for (const change of preview.proposal.changes) {
        const before = execution.activities.find(a => a._id === change.activity_id)!;
        const patch = { current_start: change.start, current_finish: change.finish, forecast_finish: change.forecast_finish };
        if (programImportPatchChanged(before, patch)) await ctx.db.patch(change.activity_id as Id<"programa_obra_activities">, patch);
      }
    }
    if (execution.config) {
      const front = execution.fronts.find((f) => f.name === "General" && !f.archived);
      if (!front) throw new Error("El frente General no está disponible.");
      const allDetails = await ctx.db.query("programa_obra_detalle").withIndex("by_proyecto_partida_familia", (q) => q.eq("proyecto", args.proyecto)).collect();
      for (const d of allDetails.filter((d) => d.nivel === 2 && d.orden != null && !d.archived)) {
        if (execution.activities.some((a) => a.detalle_id === d._id)) continue;
        await ctx.db.insert("programa_obra_activities", { proyecto: args.proyecto, detalle_id: d._id, front_id: front._id, name: d.familia, progress: d.avance_porcentaje ?? 0, actual_start: d.actual_start, actual_finish: d.actual_finish, progress_as_of: d.progress_as_of, share: 100, mandatory: true, archived: false, requires_review: false, current_start: programDate(d.fecha_inicio), current_finish: programDate(d.fecha_fin), dates_need_review: (d.tiempo_extra_cantidad ?? 0) > 0 });
      }
    }
    // These are consequences of this import, not proof of rows present in the workbook.
    let activityEffects = 0;
    const afterActivities = await ctx.db.query("programa_obra_activities").withIndex("by_proyecto", q => q.eq("proyecto", args.proyecto)).collect();
    for (const after of afterActivities) {
      const before = execution.activities.find(a => a._id === after._id);
      const completeAfter = { ...Object.fromEntries(Object.keys(before ?? {}).map(key => [key, undefined])), ...after };
      if (before && !programImportPatchChanged(before, completeAfter)) continue;
      activityEffects++;
      const directlyReviewed = preview.rows.some(r => r.existingId === after.detalle_id);
      await ctx.db.insert("programa_obra_import_items", {
        proyecto: args.proyecto, attempt_id: attempt._id, target_key: `activity:${after._id}`,
        name: after.name, kind: "activity_effect", outcome: before ? "updated" : "created",
        before_json: before ? JSON.stringify(before) : undefined, after_json: JSON.stringify(after),
        effect_reason: !before ? "Actividad incorporada al programa durante la importación" : after.archived_by_import ? "Actividad archivada por ausencia de su familia en el nuevo Excel" : directlyReviewed ? "Ajuste de actividad de una familia revisada" : "Reprogramación por dependencias; no acredita una fila del Excel",
        imported_at: attempt.created_at,
      });
    }
    if (errors.length) throw new Error(errors.join("\n"));
    const changed = created + updated + archived + activityEffects > 0;
    const version = changed ? await bumpProgramVersion(ctx, args.proyecto) : execution.config?.version ?? 0;
    const appliedSnapshot = JSON.stringify({ rows: args.rows, review: args.review, proposal: preview.proposal, absent: preview.absent, warnings: preview.warnings });
    if (new TextEncoder().encode(appliedSnapshot).length > 900_000) throw new Error("La revisión aplicada es demasiado extensa. Divide el Excel en cargas más pequeñas.");
    await ctx.db.insert("programa_obra_import_reviews", { proyecto: args.proyecto, attempt_id: attempt._id, kind: "applied", snapshot_json: appliedSnapshot });
    const revisionId = await ctx.db.insert("programa_obra_revisions", {
      proyecto: args.proyecto, kind: "import", actor_id: attempt.imported_by, created_at: Date.now(),
      reason: changed ? args.review.archive_absent ? "Actualización de Excel; los conceptos ausentes se archivaron" : "Importación parcial de Excel; las filas ausentes se conservan" : "Confirmación de Excel sin cambios en el programa",
      version, import_attempt_id: attempt._id,
      snapshot_json: JSON.stringify({ import_attempt_id: attempt._id, row_count: args.rows.length, created, updated, unchanged, archived, activity_effects: activityEffects }),
    });
    const result: ProgramImportResult = {
      status: !changed ? "unchanged" : updated > 0 || created === 0 ? "updated" : "created",
      created,
      updated,
      unchanged,
      archived,
      errors,
      partidas: { created: partidasCreated, updated: partidasUpdated, unchanged: partidasUnchanged, skipped: partidasSkipped, total: nivel1Rows.length },
      familias: { created: familiasCreated, updated: familiasUpdated, unchanged: familiasUnchanged, skipped: familiasSkipped, total: childRows.length },
      activity_effects: activityEffects, revision_id: revisionId, version,
    };
    await ctx.db.patch(attempt._id, { status: changed ? "completed" : "unchanged", result, revision_id: revisionId, completed_at: Date.now() });
    return result;
  },
});
