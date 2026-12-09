import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import {
  normalizeCanonicalIsoDate,
  normalizeOgcMovementStatusValue,
  normalizeRequisicionStatusValue,
  normalizeTransactionStatusValue,
  TASK_STATUSES,
} from "./dataHygiene";
import { mapReadBatches } from "./queryReads";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const convexInternal = internal as any;

const HYGIENE_TABLE_SPECS = [
  { table: "transacciones", dateFields: ["fecha"], statusField: "status" },
  { table: "sales_transacciones", dateFields: ["fecha"], statusField: "status" },
  { table: "bitacora", dateFields: ["fecha"], statusField: "status" },
  { table: "ingresos", dateFields: ["fecha"], statusField: null },
  { table: "ogc_movimientos", dateFields: ["fecha"], statusField: "status" },
  { table: "requisiciones", dateFields: ["fecha_solicitud", "fecha_entrega"], statusField: "status" },
  { table: "tareas", dateFields: ["fecha_limite"], statusField: "status" },
  { table: "rfis", dateFields: ["due_date"], statusField: null },
  { table: "programa_obra", dateFields: ["fecha_inicio", "fecha_fin", "anticipo_fecha", "suministro_fecha", "finiquito_fecha"], statusField: null },
  { table: "programa_obra_detalle", dateFields: ["fecha_inicio", "fecha_fin", "anticipo_fecha", "suministro_fecha", "finiquito_fecha"], statusField: null },
  { table: "programa_obra_comentarios", dateFields: ["fecha_inicio", "fecha_fin"], statusField: null },
  { table: "avance_real", dateFields: ["fecha"], statusField: null },
  { table: "autorizaciones_obra", dateFields: ["fecha_emision", "fecha_vencimiento", "vigencia"], statusField: null },
  { table: "desarrollos", dateFields: ["fecha_creacion", "indirectos_fecha_inicio"], statusField: "status" },
  { table: "sales_projects", dateFields: ["fecha_creacion"], statusField: "status" },
] as const;

type HygieneTableName = (typeof HYGIENE_TABLE_SPECS)[number]["table"];

const TABLE_NAMES = HYGIENE_TABLE_SPECS.map((s) => s.table);

function normalizeLegacyStatus(table: HygieneTableName, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (table === "transacciones" || table === "sales_transacciones") {
    return normalizeTransactionStatusValue(raw);
  }
  if (table === "ogc_movimientos") {
    return normalizeOgcMovementStatusValue(raw);
  }
  if (table === "requisiciones") {
    return normalizeRequisicionStatusValue(raw);
  }
  if (table === "tareas") {
    const trimmed = raw.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-MX");
    const match = TASK_STATUSES.find((candidate) => candidate.toLocaleLowerCase("es-MX") === trimmed);
    return match ?? null;
  }
  return raw.trim() || null;
}

export const normalizeDatesAndStatusesPage = internalMutation({
  args: {
    tableIndex: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
    dryRun: v.optional(v.boolean()),
    autoContinue: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const tableIndex = args.tableIndex ?? 0;
    if (tableIndex >= HYGIENE_TABLE_SPECS.length) {
      return { done: true, table: null, processed: 0, updates: 0, anomalies: [] as string[] };
    }

    const spec = HYGIENE_TABLE_SPECS[tableIndex];
    const numItems = Math.min(Math.max(args.batchSize ?? 100, 1), 250);
    const dryRun = args.dryRun ?? true;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await (ctx.db.query(spec.table as any) as any).paginate({
      cursor: args.cursor ?? null,
      numItems,
    });

    const patches: Array<{ id: unknown; patch: Record<string, string> }> = [];
    const anomalies: string[] = [];

    for (const row of page.page as Array<Record<string, unknown>>) {
      const patch: Record<string, string> = {};
      for (const dateField of spec.dateFields) {
        const raw = row[dateField];
        if (typeof raw !== "string" || !raw.trim()) continue;
        const canonical = normalizeCanonicalIsoDate(raw);
        if (!canonical) {
          anomalies.push(`${spec.table}:${String(row._id)}.${dateField}="${raw}"`);
          continue;
        }
        if (canonical !== raw) {
          patch[dateField] = canonical;
        }
      }
      if (spec.statusField) {
        const rawStatus = row[spec.statusField];
        if (typeof rawStatus === "string") {
          const canonicalStatus = normalizeLegacyStatus(spec.table, rawStatus);
          if (!canonicalStatus) {
            anomalies.push(`${spec.table}:${String(row._id)}.${spec.statusField}="${rawStatus}"`);
          } else if (canonicalStatus !== rawStatus) {
            patch[spec.statusField] = canonicalStatus;
          }
        }
      }
      if (Object.keys(patch).length > 0) {
        patches.push({ id: row._id, patch });
      }
    }

    if (!dryRun && patches.length > 0) {
      await mapReadBatches(patches, (item) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ctx.db.patch(item.id as any, item.patch),
      );
    }

    const hasNextPage = !page.isDone;
    const nextTableIndex = hasNextPage ? tableIndex : tableIndex + 1;
    const nextCursor = hasNextPage ? page.continueCursor : null;
    const allDone = nextTableIndex >= TABLE_NAMES.length;

    if (!allDone && (args.autoContinue ?? false)) {
      await ctx.scheduler.runAfter(0, convexInternal.schemaHygieneMigrations.normalizeDatesAndStatusesPage, {
        tableIndex: nextTableIndex,
        cursor: nextCursor,
        batchSize: numItems,
        dryRun,
        autoContinue: true,
      });
    }

    return {
      done: allDone,
      table: spec.table,
      dryRun,
      processed: page.page.length,
      updates: patches.length,
      samplePatches: patches.slice(0, 10),
      anomalies: anomalies.slice(0, 25),
      nextTableIndex,
      nextCursor,
    };
  },
});
