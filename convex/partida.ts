import type { Infer } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { assertBudgetReady } from "./budgetImportGuard";
import { paginationOptsValidator } from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import { query, mutation as rawMutation } from "./_generated/server";
import { mutation } from "./functions";
import { v } from "convex/values";
import { assertCanWrite } from "./permissions";
import { diffFields, recordEntityHistory } from "./changeHistory";
import { calculatePresupuestoMetrics } from "./presupuestoRules";
import { repairProjectPaymentTotals } from "./budgetMaintenance";
import { analyzePartidaDeletion, executePartidaDeletion } from "./partidaDeletion";
import { assertBudgetParent } from "./partidaReferences";
import { budgetTotals, budgetRollupPatch } from "./budgetRollupRules";
import { loadPartidaEditContext, analyzePartidaEdit, executePartidaEdit, partidaEditIdentity, partidaEditArgs } from "./partidaEdit";
import { mapReadBatches } from "./queryReads";

type PartidaTotals = {
  presupuesto_original: number;
  presupuesto_aprobado: number;
  pagado: number;
  por_gastar: number;
};

type SyncPartidaResult = {
  partida: string;
  nivel1Updated: number;
  familiasUpdated: number;
  familiasSynced: number;
  subPartidasCount: number;
};

const totalsFromPartidas = budgetTotals;

function totalsChanged(item: Doc<"partidas">, totals: PartidaTotals) {
  return (
    item.presupuesto_original !== totals.presupuesto_original ||
    item.presupuesto_aprobado !== totals.presupuesto_aprobado ||
    item.pagado !== totals.pagado ||
    item.por_gastar !== totals.por_gastar
  );
}

async function patchTotalsIfChanged(ctx: any, item: Doc<"partidas">, totals: PartidaTotals) {
  // Budget rollups must not overwrite payments made directly to a parent.
  const budgetTotals = budgetRollupPatch(item, totals);
  if (!totalsChanged(item, budgetTotals)) return false;
  await ctx.db.patch(item._id, budgetTotals);
  return true;
}

async function updateProjectMetrics(ctx: any, proyecto: Id<"desarrollos">) {
  const nivel1Partidas = await ctx.db
    .query("partidas")
    .withIndex("by_nivel_proyecto", (q: any) => q.eq("nivel", 1).eq("proyecto", proyecto))
    .collect();
  const project = await ctx.db.get(proyecto);
  const totals = calculatePresupuestoMetrics(nivel1Partidas, project?.honorarios_monto);

  const existingMetrics = await ctx.db
    .query("meticas_presupuesto")
    .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyecto))
    .first();

  if (existingMetrics) {
    await ctx.db.patch(existingMetrics._id, {
      presupuesto_original: totals.presupuesto_original,
      presupuesto_aprobado: totals.presupuesto_aprobado,
      gasto_total: totals.gasto_total,
      por_gastar: totals.por_gastar,
    });
  } else {
    await ctx.db.insert("meticas_presupuesto", {
      proyecto,
      presupuesto_original: totals.presupuesto_original,
      presupuesto_aprobado: totals.presupuesto_aprobado,
      gasto_total: totals.gasto_total,
      por_gastar: totals.por_gastar,
    });
  }
}

async function recalculateFamiliaRollup(
  ctx: any,
  args: {
    proyecto: Id<"desarrollos">;
    partidaNombre: string;
    familia: string;
  },
  options?: { zeroWhenEmpty?: boolean },
) {
  const nivel2Items = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 2).eq("partida_nombre", args.partidaNombre).eq("familia", args.familia)
    )
    .collect();

  if (nivel2Items.length === 0) return;

  const nivel3Items = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 3).eq("partida_nombre", args.partidaNombre).eq("familia", args.familia)
    )
    .collect();

  if (nivel3Items.length === 0 && !options?.zeroWhenEmpty) return;

  const totals = totalsFromPartidas(nivel3Items);
  for (const item of nivel2Items) {
    await patchTotalsIfChanged(ctx, item, totals);
  }
}

async function recalculatePartidaRollup(
  ctx: any,
  args: {
    proyecto: Id<"desarrollos">;
    partidaNombre: string;
  }
) {
  const nivel1Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_nombre", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 1).eq("nombre", args.partidaNombre)
    )
    .collect() as Doc<"partidas">[];

  if (nivel1Items.length === 0) return;

  const nivel2Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 2).eq("partida_nombre", args.partidaNombre)
    )
    .collect() as Doc<"partidas">[];

  if (nivel2Items.length === 0) return;

  const totals = totalsFromPartidas(nivel2Items);
  for (const item of nivel1Items) {
    await patchTotalsIfChanged(ctx, item, totals);
  }
}

async function syncNivel1PartidaAmounts(
  ctx: any,
  args: {
    proyecto: Id<"desarrollos">;
    partidaNombre: string;
  }
): Promise<SyncPartidaResult> {
  const nivel1Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_nombre", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 1).eq("nombre", args.partidaNombre)
    )
    .collect();

  const nivel2Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 2).eq("partida_nombre", args.partidaNombre)
    )
    .collect();

  const nivel3Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 3).eq("partida_nombre", args.partidaNombre)
    )
    .collect();

  let familiasUpdated = 0;
  const familias = Array.from(new Set(nivel2Items.map((item) => item.familia).filter(Boolean)));

  for (const familia of familias) {
    const familiaNivel2Items = nivel2Items.filter((item) => item.familia === familia);
    const familiaNivel3Items = nivel3Items.filter((item) => item.familia === familia);

    if (familiaNivel3Items.length === 0) {
      const directTotals = totalsFromPartidas(familiaNivel2Items);
      for (const item of familiaNivel2Items) {
        const changed = await patchTotalsIfChanged(ctx, item, {
          presupuesto_original: item.presupuesto_original || 0,
          presupuesto_aprobado: item.presupuesto_aprobado || 0,
          pagado: item.pagado || 0,
          por_gastar: (item.presupuesto_aprobado || 0) - (item.pagado || 0),
        });
        if (changed) familiasUpdated += 1;
      }

      if (familiaNivel2Items.length > 1) {
        for (const item of familiaNivel2Items) {
          const changed = await patchTotalsIfChanged(ctx, item, directTotals);
          if (changed) familiasUpdated += 1;
        }
      }
      continue;
    }

    const totals = totalsFromPartidas(familiaNivel3Items);
    for (const item of familiaNivel2Items) {
      const changed = await patchTotalsIfChanged(ctx, item, totals);
      if (changed) familiasUpdated += 1;
    }
  }

  const updatedNivel2Items: Doc<"partidas">[] = await ctx.db
    .query("partidas")
    .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", args.proyecto).eq("nivel", 2).eq("partida_nombre", args.partidaNombre)
    )
    .collect();

  let nivel1Updated = 0;
  const nivel1Totals = updatedNivel2Items.length > 0
    ? totalsFromPartidas(updatedNivel2Items)
    : totalsFromPartidas(nivel1Items);

  for (const item of nivel1Items) {
    const changed = await patchTotalsIfChanged(ctx, item, nivel1Totals);
    if (changed) nivel1Updated += 1;
  }

  return {
    partida: args.partidaNombre,
    nivel1Updated,
    familiasUpdated,
    familiasSynced: familias.length,
    subPartidasCount: nivel3Items.length,
  };
}

async function recalculateBudgetAfterPartidaChange(
  ctx: any,
  partida: Doc<"partidas">
) {
  if (!partida.proyecto) return;

  const partidaNombre = partida.nivel === 1 ? partida.nombre : (partida.partida_nombre || partida.nombre);

  if (partida.nivel === 3 && partida.familia) {
    await recalculateFamiliaRollup(ctx, {
      proyecto: partida.proyecto,
      partidaNombre,
      familia: partida.familia,
    });
  }

  if (partida.nivel === 2 || partida.nivel === 3) {
    await recalculatePartidaRollup(ctx, {
      proyecto: partida.proyecto,
      partidaNombre,
    });
  }

  await updateProjectMetrics(ctx, partida.proyecto);
}


//TODO: IMPLEMENT PAGINATION IN THE REST OF THE APP WHERE IT MAKES SENSE
export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    proyectoId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    return await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyectoId)).order("asc").paginate(args.paginationOpts);
  },
});

export const getByNivel = query({
  args: {
    proyecto: v.id("desarrollos"),
    nivel: v.number(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => 
        q.eq("proyecto", args.proyecto).eq("nivel", args.nivel)
      )
      .collect();
  },
});

export const getPartidas = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("partidas").collect();
  },
});


export const getByFamily = query({
  args: {
    family: v.string(),
  },
  handler: async (ctx, args) => {
    const tasks = await ctx.db
      .query("partidas")
      .withIndex("by_familia", (q) => q.eq("familia", args.family))
      .order("desc")
      .take(100);

    return tasks;
  },
});

export const getByProject = query({
  args: {
    projectId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
      .collect();
  },
});

export const getByProjects = query({
  args: {
    projectIds: v.array(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const result: Record<string, Doc<"partidas">[]> = {};

    for (const projectId of Array.from(new Set(args.projectIds))) {
      result[projectId] = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", projectId))
        .collect();
    }

    return result;
  },
});

export const getByProjectPaginated = query({
  args: {
    projectId: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
      .order("asc")
      .paginate(args.paginationOpts);
  },
});

export const getProjectMetrics = query({
  args: {
    projectId: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    let partidas;
    if (!args.projectId) {
      partidas = await ctx.db.query("partidas").collect();
    } else {
      partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
        .collect();
    }

    // Calculate metrics
    const presupuestoAprobado = partidas.reduce(
      (sum, p) => sum + (p.presupuesto_aprobado || 0),
      0
    );
    const pagado = partidas.reduce(
      (sum, p) => sum + (p.pagado || 0),
      0
    );
    const porLiquidar = presupuestoAprobado - pagado;

    return {
      presupuestoAprobado,
      gastoTotal: pagado,
      porGastar: porLiquidar,
      totalPartidas: partidas.length,
    };
  },
});

export const getGroupedByPartida = query({
  args: {
    projectId: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    let partidas;
    if (!args.projectId) {
      partidas = await ctx.db.query("partidas").collect();
    } else {
      partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
        .collect();
    }

    type PartidaType = typeof partidas[0];
    type GroupedPartida = {
      nombre: string;
      presupuestoAprobado: number;
      pagado: number;
      porLiquidar: number;
      items: PartidaType[];
    };

    // Group by partida name
    const grouped = partidas.reduce((acc, p) => {
      const key = p.nombre;
      if (!acc[key]) {
        acc[key] = {
          nombre: key,
          presupuestoAprobado: 0,
          pagado: 0,
          porLiquidar: 0,
          items: [],
        };
      }
      acc[key].presupuestoAprobado += p.presupuesto_aprobado || 0;
      acc[key].pagado += p.pagado || 0;
      acc[key].porLiquidar = acc[key].presupuestoAprobado - acc[key].pagado;
      acc[key].items.push(p);
      return acc;
    }, {} as Record<string, GroupedPartida>);

    return Object.values(grouped);
  },
});

export const getGroupedByFamilia = query({
  args: {
    projectId: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    let partidas;
    if (!args.projectId) {
      partidas = await ctx.db.query("partidas").collect();
    } else {
      partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
        .collect();
    }

    type PartidaType = typeof partidas[0];
    type GroupedFamilia = {
      familia: string;
      presupuestoAprobado: number;
      pagado: number;
      porLiquidar: number;
      items: PartidaType[];
    };

    // Group by familia
    const grouped = partidas.reduce((acc, p) => {
      const key = p.familia;
      if (!acc[key]) {
        acc[key] = {
          familia: key,
          presupuestoAprobado: 0,
          pagado: 0,
          porLiquidar: 0,
          items: [],
        };
      }
      acc[key].presupuestoAprobado += p.presupuesto_aprobado || 0;
      acc[key].pagado += p.pagado || 0;
      acc[key].porLiquidar = acc[key].presupuestoAprobado - acc[key].pagado;
      acc[key].items.push(p);
      return acc;
    }, {} as Record<string, GroupedFamilia>);

    return Object.values(grouped);
  },
});



const createBudgetPartidaRecordArgs = v.object({
    nivel: v.number(),
    nombre: v.string(),
    familia: v.string(),
    sub_partida: v.string(),
    partida_nombre: v.optional(v.string()),
    unidad: v.string(),
    cantidad: v.number(),
    precio_unitario: v.number(),
    presupuesto_original: v.number(),
    presupuesto_aprobado: v.number(),
    pagado: v.number(),
    archivo_origen: v.string(),
    proyecto: v.optional(v.id("desarrollos")),
  });
export async function createBudgetPartidaRecord(ctx: MutationCtx, args: Infer<typeof createBudgetPartidaRecordArgs>) {
    const actor = await assertCanWrite(ctx);

    // Validate hierarchy: nivel 2/3 require partida_nombre referencing an existing nivel 1
    if (args.nivel === 2 || args.nivel === 3) {
      if (!args.partida_nombre || args.partida_nombre.trim() === "") {
        throw new Error("partida_nombre es requerido para niveles 2 y 3");
      }
      if (args.proyecto) {
        await assertBudgetParent(ctx, args.proyecto, args.partida_nombre, args.nivel === 3 ? args.familia : undefined);
      }
    }

    // Calculate por_gastar to keep table in sync without requiring manual sync
    const porGastar = (args.presupuesto_aprobado || 0) - (args.pagado || 0);

    const partidaId = await ctx.db.insert("partidas", {
      nivel: args.nivel,
      nombre: args.nombre,
      familia: args.familia,
      sub_partida: args.sub_partida,
      partida_nombre: args.partida_nombre,
      unidad: args.unidad,
      cantidad: args.cantidad,
      precio_unitario: args.precio_unitario,
      presupuesto_original: args.presupuesto_original,
      presupuesto_aprobado: args.presupuesto_aprobado,
      pagado: args.pagado,
      por_gastar: porGastar,
      archivo_origen: args.archivo_origen,
      proyecto: args.proyecto,
    });

    if (args.proyecto) {
      const createdPartida = await ctx.db.get(partidaId);
      if (createdPartida) {
        await recalculateBudgetAfterPartidaChange(ctx, createdPartida);
      }
      await recordEntityHistory(ctx, {
        entity_type: "partida",
        entity_id: String(partidaId),
        entity_label: args.sub_partida || args.familia || args.nombre,
        proyecto: args.proyecto,
        action: "created",
        changes: diffFields(
          {},
          {
            presupuesto_original: args.presupuesto_original,
            presupuesto_aprobado: args.presupuesto_aprobado,
            unidad: args.unidad,
            cantidad: args.cantidad,
            precio_unitario: args.precio_unitario,
          },
          ["presupuesto_original", "presupuesto_aprobado", "unidad", "cantidad", "precio_unitario"],
        ),
        actor,
      });
    }

    return partidaId;
}
export const createPartida = mutation({ args: createBudgetPartidaRecordArgs, handler: async (ctx, args) => { await assertBudgetReady(ctx, args.proyecto); return createBudgetPartidaRecord(ctx, args); } });

export const getEditContext = query({
  args: partidaEditIdentity,
  handler: async (ctx, args) => {
    const { target, project, source } = await loadPartidaEditContext(ctx, args);
    return { target, source, currency: project.moneda_principal || "MXN" };
  },
});

export const getEditImpact = query({
  args: partidaEditArgs,
  handler: async (ctx, args) => (await analyzePartidaEdit(ctx, args)).impact,
});

export const update = mutation({
  args: { ...partidaEditArgs, expectedReview: v.string() },
  handler: executePartidaEdit,
});

export const getDeletionImpact = query({
  args: { id: v.id("partidas"), projectId: v.id("desarrollos") },
  handler: (ctx, args) => analyzePartidaDeletion(ctx, args.id, args.projectId),
});

export const deletePartida = rawMutation({
  args: { id: v.id("partidas"), projectId: v.id("desarrollos"), expectedScope: v.string() },
  handler: (ctx, args) => executePartidaDeletion(ctx, args.id, args.projectId, args.expectedScope),
});

// Compatibility adapters retain the single-leaf scope of the old endpoints.
export const getSubPartidaDeletionImpact = query({
  args: { id: v.id("partidas") },
  handler: async (ctx, { id }) => {
    const partida = await ctx.db.get(id);
    if (!partida || partida.nivel !== 3 || !partida.proyecto) {
      throw new Error("La subpartida ya no existe o no tiene una jerarquía válida.");
    }
    return analyzePartidaDeletion(ctx, id, partida.proyecto);
  },
});

export const deleteSubPartida = rawMutation({
  args: { id: v.id("partidas") },
  handler: async (ctx, { id }) => {
    const partida = await ctx.db.get(id);
    if (!partida || partida.nivel !== 3 || !partida.proyecto) {
      throw new Error("La subpartida ya no existe o no tiene una jerarquía válida.");
    }
    await executePartidaDeletion(ctx, id, partida.proyecto);
    return { deletedId: id };
  },
});
export const getByAdministracion = query({
  args: {
    proyecto: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const tasks = await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .take(100);
    return tasks;
  },
});


export const getByDiferentFilters = query({
  args: {
    proyecto: v.id("desarrollos"),
    partida: v.optional(v.string()),
    sub_partida: v.optional(v.string()),
    family: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let tasks: Doc<"partidas">[];
    if (!args.partida && !args.family && !args.sub_partida) {
      tasks = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto))
        .order("desc")
        .take(100);
    } else {
      const partidaName = args.partida;
      const familyName = args.family;
      const subPartidaName = args.sub_partida;
      const queryBuilder = partidaName && familyName
        ? ctx.db
            .query("partidas")
            .withIndex("by_nombre_familia_proyecto", (q) =>
              q.eq("nombre", partidaName).eq("familia", familyName).eq("proyecto", args.proyecto)
            )
        : partidaName
          ? ctx.db
              .query("partidas")
              .withIndex("by_nombre_proyecto", (q) =>
                q.eq("nombre", partidaName).eq("proyecto", args.proyecto)
              )
          : subPartidaName
            ? ctx.db
                .query("partidas")
                .withIndex("by_sub_partida", (q) => q.eq("sub_partida", subPartidaName))
            : ctx.db
                .query("partidas")
                .withIndex("by_familia", (q) => q.eq("familia", familyName!));

      const candidates = await queryBuilder.order("desc").collect();
      tasks = candidates
        .filter((item) =>
          item.proyecto === args.proyecto &&
          (!partidaName || item.nombre === partidaName) &&
          (!familyName || item.familia === familyName) &&
          (!subPartidaName || item.sub_partida === subPartidaName)
        )
        .slice(0, 100);
    }

    // Group data by partida -> familia -> sub_partida
    const groupedData: {
      [partida: string]: {
        [familia: string]: Array<{
          _id: Id<"partidas">;
          description: string;
          specification: string;
        }>
      }
    } = {};

    tasks.forEach(task => {
      if (!groupedData[task.nombre]) {
        groupedData[task.nombre] = {};
      }
      if (!groupedData[task.nombre][task.familia]) {
        groupedData[task.nombre][task.familia] = [];
      }
      groupedData[task.nombre][task.familia].push({
        _id: task._id, // Keep the original string ID
        description: task.sub_partida,
        specification: `${task.cantidad} - ${task.precio_unitario}`
      });
    });

    // Transform to expected output format
    const result = Object.entries(groupedData).map(([partidaName, familias], partidaIndex) => ({
      id: partidaIndex + 1,
      name: partidaName,
      familias: Object.entries(familias).map(([familiaName, subpartidas], familiaIndex) => ({
        id: familiaIndex + 1,
        name: familiaName,
        subpartidas: subpartidas
      }))
    }));

    return result;
  },
});

export const getBySubPartida = query({
  args: {
    sub_partida: v.string(),
  },
  handler: async (ctx, args) => {
    const tasks = await ctx.db
      .query("partidas")
      .withIndex("by_sub_partida", (q) => q.eq("sub_partida", args.sub_partida))
      .order("desc")
      .take(100);
    return tasks;
  },
});


export const getById = query({
  args: {
    id: v.id("partidas"),
  },
  handler: async (ctx, args) => {

    const partida = await ctx.db.get(args.id);

    if (!partida) {
      return null;
    }

    // Get related proyecto information
    let proyectoData: Doc<"desarrollos"> | null = null;
    if (partida.proyecto) {
      proyectoData = await ctx.db.get(partida.proyecto);
    }

    const pagos = await ctx.db
      .query("pagos")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.id))
      .collect();

    const transactionIds = Array.from(new Set(pagos.map((pago) => pago.transaccion_id)));
    const transactions = await mapReadBatches(
      transactionIds,
      (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id)
    );
    const transactionById = new Map(
      transactions.flatMap((transaction) => (transaction ? [[String(transaction._id), transaction] as const] : []))
    );

    // Enrich pagos with transaction data
    const pagosWithTransactionData = pagos.map((pago) => {
      const transaction = transactionById.get(String(pago.transaccion_id)) ?? null;
      return {
        ...pago,
        // Transaction fields
        fecha: transaction?.fecha,
        tipo_pago: transaction?.tipo_pago,
        moneda: transaction?.moneda,
        tipo_cambio: transaction?.tipo_cambio,
        status: transaction?.status,
        banco: transaction?.banco,
        tarjeta: transaction?.tarjeta,
        numero_cuenta: transaction?.numero_cuenta,
        numero_transferencia: transaction?.numero_transferencia,
        codigo_referencia: transaction?.codigo_referencia,
        factura: transaction?.factura,
        comprobante: transaction?.comprobante,
        categoria: transaction?.categoria,
        // Keep transaction reference
        transaction,
      };
    });

    return {
      ...partida,
      proyectoData: proyectoData,
      pagos: pagosWithTransactionData
    };
  },
});

export const syncMontosPorPartidaNivel1 = mutation({
  args: {
    projectId: v.id("desarrollos"),
    partidaId: v.optional(v.id("partidas")),
    partidaNombre: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertBudgetReady(ctx, args.projectId);
    let targetPartidaNames: string[] = [];

    if (args.partidaId) {
      const partida = await ctx.db.get(args.partidaId);
      if (!partida || partida.proyecto !== args.projectId || partida.nivel !== 1) {
        throw new Error("La partida nivel 1 no existe o no pertenece al proyecto");
      }
      targetPartidaNames = [partida.nombre];
    } else if (args.partidaNombre?.trim()) {
      targetPartidaNames = [args.partidaNombre.trim()];
    } else {
      const nivel1Partidas = await ctx.db
        .query("partidas")
        .withIndex("by_nivel_proyecto", (q) =>
          q.eq("nivel", 1).eq("proyecto", args.projectId)
        )
        .collect();
      targetPartidaNames = Array.from(new Set(nivel1Partidas.map((partida) => partida.nombre)));
    }

    const results: SyncPartidaResult[] = [];
    for (const partidaNombre of targetPartidaNames) {
      const result = await syncNivel1PartidaAmounts(ctx, {
        proyecto: args.projectId,
        partidaNombre,
      });
      results.push(result);
    }

    await updateProjectMetrics(ctx, args.projectId);

    return {
      projectId: args.projectId,
      syncedPartidas: results.length,
      nivel1Updated: results.reduce((sum, item) => sum + item.nivel1Updated, 0),
      familiasUpdated: results.reduce((sum, item) => sum + item.familiasUpdated, 0),
      results,
    };
  },
});

// Get distinct familias for a given partida name and project
export const getDistinctFamiliasByPartida = query({
  args: {
    partidaNombre: v.string(),
    projectId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const partidas = await ctx.db
      .query("partidas")
      .withIndex("by_nombre_proyecto", (q) =>
        q.eq("nombre", args.partidaNombre).eq("proyecto", args.projectId)
      )
      .collect();

    // Get unique familias
    const familias = [...new Set(partidas.map(p => p.familia).filter(f => f && f.trim() !== ""))];
    return familias.sort();
  },
});

// Get distinct sub_partidas for a given partida and familia
export const getDistinctSubPartidasByFamilia = query({
  args: {
    partidaNombre: v.string(),
    familia: v.string(),
    projectId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const partidas = await ctx.db
      .query("partidas")
      .withIndex("by_nombre_familia_proyecto", (q) =>
        q
          .eq("nombre", args.partidaNombre)
          .eq("familia", args.familia)
          .eq("proyecto", args.projectId)
      )
      .collect();

    // Get unique sub_partidas
    const subPartidas = [...new Set(partidas.map(p => p.sub_partida).filter(sp => sp && sp.trim() !== ""))];
    return subPartidas.sort();
  },
});

/**
 * Mutation to sync/backfill the `por_gastar` calculated column for all existing partidas.
 * This should be run once after adding the por_gastar field to the schema.
 * 
 * Formula: por_gastar = presupuesto_aprobado - pagado
 * 
 * Usage: Call this mutation from the Convex dashboard or via API to update all existing records.
 */
export const syncPorGastarForAllPartidas = mutation({
  args: {
    projectId: v.optional(v.id("desarrollos")), // Optional: sync only for specific project
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertBudgetReady(ctx, args.projectId);

    console.log("🔄 Starting por_gastar sync for all partidas...");

    try {
      // Get all partidas (filtered by project if provided)
      let partidas;
      if (args.projectId) {
        partidas = await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
          .collect();
        console.log(`Found ${partidas.length} partidas for project ${args.projectId}`);
      } else {
        partidas = await ctx.db.query("partidas").collect();
        console.log(`Found ${partidas.length} total partidas`);
      }

      let updatedCount = 0;
      let skippedCount = 0;

      // Update each partida with calculated por_gastar
      for (const partida of partidas) {
        await assertBudgetReady(ctx, partida.proyecto);
        const presupuestoAprobado = partida.presupuesto_aprobado || 0;
        const pagado = partida.pagado || 0;
        const porGastar = presupuestoAprobado - pagado;

        // Only update if por_gastar is different or doesn't exist
        if (partida.por_gastar !== porGastar) {
          await ctx.db.patch(partida._id, { por_gastar: porGastar });
          updatedCount++;

          // Log every 50 updates to track progress
          if (updatedCount % 50 === 0) {
            console.log(`✅ Updated ${updatedCount} partidas...`);
          }
        } else {
          skippedCount++;
        }
      }

      const summary = {
        total: partidas.length,
        updated: updatedCount,
        skipped: skippedCount,
        projectId: args.projectId || "all projects"
      };

      console.log("✅ Sync completed:", summary);
      return summary;
    } catch (error) {
      console.error("❌ Error syncing por_gastar:", error);
      throw error;
    }
  },
});

/**
 * Mutation to sync/backfill the `gastado` (pagado) calculated column for all existing partidas.
 * This should be run once after adding the gastado field or to recalculate existing values.
 * 
 * Formula: gastado = SUM(pagos.monto) for all pagos associated with the partida
 * 
 * Usage: Call this mutation from the Convex dashboard or via API to update all existing records.
 */
export const syncGastadoForAllPartidas = mutation({
  args: {
    projectId: v.optional(v.id("desarrollos")), // Optional: sync only for specific project
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertBudgetReady(ctx, args.projectId);

    const targetProjectIds = args.projectId
      ? [args.projectId]
      : (await ctx.db.query("desarrollos").collect()).map((project) => project._id);

    let total = 0;
    let updated = 0;

    for (const projectId of targetProjectIds) {
      await assertBudgetReady(ctx, projectId);
      const result = await repairProjectPaymentTotals(ctx, projectId, false);
      const totalForProject = result.totalPartidas ?? result.partidasUpdated;
      total += totalForProject;
      updated += result.partidasUpdated;
    }

    return {
      total,
      updated,
      skipped: Math.max(0, total - updated),
      projectId: args.projectId || "all projects",
    };
  },
});

/**
 * Comprehensive sync mutation for a project that:
 * 1. Recalculates budget rollups for all partida levels (1, 2, 3)
 * 2. Recalculates `pagado` for all partida levels (1, 2, 3)
 * 3. Updates `por_gastar` = presupuesto_aprobado - pagado
 * 4. Updates `honorarios_monto` on the proyecto based on honorarios_porcentaje
 * 5. Updates the HONORARIOS partida with the calculated amount
 * 
 * @param projectId - Required: Project ID to sync
 */
export const syncProjectData = mutation({
  args: {
    projectId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertBudgetReady(ctx, args.projectId);

    console.log(`🔄 Starting comprehensive sync for project: ${args.projectId}`);

    try {
      // Get the proyecto
      const proyecto = await ctx.db.get(args.projectId);
      if (!proyecto) {
        throw new Error("Proyecto not found");
      }

      // Get all partidas for this project
      let allPartidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
        .collect();
      console.log(`Found ${allPartidas.length} partidas`);

      // ============================================
      // STEP 1: Sync budget rollups for all partida levels
      // ============================================
      console.log("Step 1: Syncing budget rollups for all partidas...");

      const topLevelPartidas = Array.from(
        new Set(
          allPartidas
            .filter((partida) => partida.nivel === 1 && partida.nombre)
            .map((partida) => partida.nombre)
        )
      );

      let budgetRollupsUpdated = 0;
      for (const partidaNombre of topLevelPartidas) {
        const result = await syncNivel1PartidaAmounts(ctx, {
          proyecto: args.projectId,
          partidaNombre,
        });
        budgetRollupsUpdated += result.nivel1Updated + result.familiasUpdated;
      }

      if (budgetRollupsUpdated > 0) {
        allPartidas = await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
          .collect();
      }
      console.log(`✅ Updated budget rollups for ${budgetRollupsUpdated} partidas`);

      // ============================================
      // STEP 2: Sync pagado for all partida levels
      // ============================================
      console.log("Step 2: Syncing pagado for all partidas...");

      // Reuse the payment aggregation used by maintenance. This reads only
      // this project's transactions and includes direct payments at all levels.
      const paymentSync = await repairProjectPaymentTotals(ctx, args.projectId);
      const updatedPagadoCount = paymentSync.partidasUpdated;
      allPartidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.projectId))
        .collect();

      const updatedProject = await ctx.db.get(args.projectId);
      const metrics = await ctx.db
        .query("meticas_presupuesto")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.projectId))
        .first();

      const summary = {
        projectId: args.projectId,
        budgetRollupsUpdated,
        partidasUpdated: updatedPagadoCount,
        totalPartidas: allPartidas.length,
        honorariosPorcentaje: proyecto.honorarios_porcentaje || 0,
        honorariosMonto: updatedProject?.honorarios_monto || 0,
        metrics,
      };

      console.log("✅ Comprehensive sync completed:", summary);
      return summary;
    } catch (error) {
      console.error("❌ Error in syncProjectData:", error);
      throw error;
    }
  },
});

/**
 * Mutation to recalculate and update `por_gastar` for partidas matching the given filters.
 * 
 * Formula: por_gastar = presupuesto_aprobado - pagado
 * 
 * @param proyecto - Required: Project ID
 * @param nombre - Required: Partida name (nivel 1)
 * @param familia - Required: Familia name (nivel 2)
 */
export const updatePorGastarByFilters = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
    familia: v.string(),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    await assertBudgetReady(ctx, args.proyecto);

    console.log(`🔄 Updating por_gastar for: ${args.nombre} / ${args.familia}`);

    // Find all partidas matching the filters
    const matchingPartidas = await ctx.db
      .query("partidas")
      .withIndex("by_nombre_familia_proyecto", (q) =>
        q
          .eq("nombre", args.nombre)
          .eq("familia", args.familia)
          .eq("proyecto", args.proyecto)
      )
      .collect();

    if (matchingPartidas.length === 0) {
      console.log("No partidas found matching filters");
      return { updated: 0, message: "No partidas found matching filters" };
    }

    let updatedCount = 0;

    for (const partida of matchingPartidas) {
      const presupuestoAprobado = partida.presupuesto_aprobado || 0;
      const pagado = partida.pagado || 0;
      const correctPorGastar = presupuestoAprobado - pagado;

      // Only update if value is different
      if (Math.abs((partida.por_gastar || 0) - correctPorGastar) > 0.001) {
        await ctx.db.patch(partida._id, { por_gastar: correctPorGastar });
        updatedCount++;
        console.log(`Updated partida ${partida._id}: por_gastar = ${correctPorGastar}`);
      }
    }

    const summary = {
      updated: updatedCount,
      total: matchingPartidas.length,
      filters: { proyecto: args.proyecto, nombre: args.nombre, familia: args.familia }
    };

    console.log("✅ Update completed:", summary);
    return summary;
  },
});
