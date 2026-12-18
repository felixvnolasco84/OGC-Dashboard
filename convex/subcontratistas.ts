import {
  archiveWorkDocument,
  assertWorkAdmin,
  assertWorkDocumentUploader,
  assertWorkProjectAccess,
  assertWorkRecordAccess,
  assertWorkRecordProject,
} from "./autorizacionesPermissions";
import { mutation, query, type MutationCtx, type QueryCtx } from "./workspaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { assertBudgetParent, assertBudgetReference } from "./partidaReferences";
import {
  calculateContractSummary,
  formatContractCode,
  resolveIvaPercentage,
  roundMoney,
  type ContractDocType,
  type IvaTipo,
} from "./estimacionRules";
import { checkDesarrolloAccess, getCurrentUserOrThrow } from "./permissions";
import { mapReadBatches } from "./queryReads";

const ivaTipoValidator = v.union(v.literal("16"), v.literal("8"), v.literal("exento"));
const tipoDocumentoValidator = v.union(v.literal("contrato"), v.literal("orden_trabajo"));
const periodoEstimacionValidator = v.union(
  v.literal("semanal"),
  v.literal("quincenal"),
  v.literal("mensual"),
  v.literal("por_avance"),
);

function assertContractFinancialTerms(args: {
  monto?: number;
  anticipo_porcentaje?: number;
  anticipo_monto?: number;
  fondo_garantia_porcentaje?: number;
  retencion_iva_porcentaje?: number;
  retencion_isr_porcentaje?: number;
  estimaciones_previas_count?: number;
  estimado_previo_sin_iva?: number;
  anticipo_previo_amortizado?: number;
  fg_previo_retenido?: number;
  pagado_previo_con_iva?: number;
  fecha_inicio?: string;
  fecha_termino?: string;
}) {
  const nonNegativeFields = [
    ["monto", args.monto],
    ["anticipo_monto", args.anticipo_monto],
    ["estimaciones_previas_count", args.estimaciones_previas_count],
    ["estimado_previo_sin_iva", args.estimado_previo_sin_iva],
    ["anticipo_previo_amortizado", args.anticipo_previo_amortizado],
    ["fg_previo_retenido", args.fg_previo_retenido],
    ["pagado_previo_con_iva", args.pagado_previo_con_iva],
  ] as const;
  for (const [label, value] of nonNegativeFields) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`El campo ${label} debe ser un número mayor o igual a cero.`);
    }
  }
  const percentageFields = [
    ["anticipo_porcentaje", args.anticipo_porcentaje],
    ["fondo_garantia_porcentaje", args.fondo_garantia_porcentaje],
    ["retencion_iva_porcentaje", args.retencion_iva_porcentaje],
    ["retencion_isr_porcentaje", args.retencion_isr_porcentaje],
  ] as const;
  for (const [label, value] of percentageFields) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 100)) {
      throw new Error(`El porcentaje ${label} debe estar entre 0 y 100.`);
    }
  }
  if (
    args.monto !== undefined &&
    args.monto > 0 &&
    args.anticipo_monto !== undefined &&
    args.anticipo_monto > args.monto + 0.01
  ) {
    throw new Error("El anticipo no puede exceder el monto contratado.");
  }
  const inicio = args.fecha_inicio?.trim();
  const termino = args.fecha_termino?.trim();
  if (inicio && termino && /^\d{4}-\d{2}-\d{2}$/.test(inicio) && /^\d{4}-\d{2}-\d{2}$/.test(termino)) {
    if (inicio > termino) {
      throw new Error("La fecha de término no puede ser anterior a la fecha de inicio.");
    }
  }
}

async function resolveContractStorageUrls(ctx: QueryCtx, s: Doc<"subcontratistas">) {
  const [presupuesto_url, contrato_url, siroc_url, catalogo_url] = await Promise.all([
    s.presupuesto_storage_id ? ctx.storage.getUrl(s.presupuesto_storage_id) : null,
    s.contrato_storage_id ? ctx.storage.getUrl(s.contrato_storage_id) : null,
    s.siroc_storage_id ? ctx.storage.getUrl(s.siroc_storage_id) : null,
    s.catalogo_storage_id ? ctx.storage.getUrl(s.catalogo_storage_id) : null,
  ]);
  return { presupuesto_url, contrato_url, siroc_url, catalogo_url };
}

// ============================================
// QUERIES
// ============================================

// Get all subcontratistas for a project (with document URLs)
export const getByProyecto = query({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await assertWorkProjectAccess(ctx, args.proyecto_id);
    const subs = await ctx.db
      .query("subcontratistas")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    return await Promise.all(
      subs.map(async (s) => {
        const urls = await resolveContractStorageUrls(ctx, s);
        return { ...s, ...urls };
      }),
    );
  },
});

// Enriched contracts summary for Presupuestos y Contratos, Estimaciones modal, and Partida control
export const getContractsSummaryByProyecto = query({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await assertWorkProjectAccess(ctx, args.proyecto_id);
    const actor = await getCurrentUserOrThrow(ctx);

    const subs = await ctx.db.query("subcontratistas")
      .withIndex("by_proyecto", q => q.eq("proyecto", args.proyecto_id)).collect();
    if (!subs.length) return { contracts: [], partidaContractTotals: {} };

    const [allOrdenes, reqGroups, txGroups, partidasNivel1] = await Promise.all([
      ctx.db
        .query("contrato_ordenes_cambio")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
        .collect(),
      mapReadBatches(subs, sub => ctx.db.query("requisiciones")
        .withIndex("by_subcontratista", q => q.eq("subcontratista_id", sub._id)).collect()),
      mapReadBatches(subs, sub => ctx.db.query("transacciones")
        .withIndex("by_subcontratista", q => q.eq("subcontratista_id", sub._id)).collect()),
      ctx.db
        .query("partidas")
        .withIndex("by_nivel_proyecto", (q) => q.eq("nivel", 1).eq("proyecto", args.proyecto_id))
        .collect(),
    ]);
    const allReqs = reqGroups.flat().filter(req => req.proyecto === args.proyecto_id);
    const allTxs = txGroups.flat().filter(tx => tx.proyecto === args.proyecto_id);

    const proveedorIds = Array.from(
      new Set(subs.flatMap((s) => (s.proveedor_id ? [s.proveedor_id] : []))),
    );
    const proveedores = await mapReadBatches(
      proveedorIds,
      (id): Promise<Doc<"proveedores"> | null> => ctx.db.get(id),
    );
    const proveedorById = new Map(
      proveedores.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
    );
    const partidaById = new Map(partidasNivel1.map((p) => [String(p._id), p] as const));
    const partidaByNombre = new Map(partidasNivel1.map((p) => [p.nombre, p] as const));

    const estimacionesReqs = allReqs.filter((r) => r.tipo === "estimacion" && r.subcontratista_id);
    const isContractor = actor.role === "contratista";
    const visibleEstimaciones = isContractor
      ? estimacionesReqs.filter((r) => r.solicitante_id === actor._id)
      : estimacionesReqs;

    const ordenesBySub = new Map<string, Doc<"contrato_ordenes_cambio">[]>();
    for (const oc of allOrdenes) {
      const key = String(oc.subcontratista_id);
      const list = ordenesBySub.get(key) ?? [];
      list.push(oc);
      ordenesBySub.set(key, list);
    }

    const estsBySubAll = new Map<string, Doc<"requisiciones">[]>();
    for (const req of estimacionesReqs) {
      const key = String(req.subcontratista_id);
      const list = estsBySubAll.get(key) ?? [];
      list.push(req);
      estsBySubAll.set(key, list);
    }

    const txsBySub = new Map<string, Doc<"transacciones">[]>();
    for (const tx of allTxs) {
      if (!tx.subcontratista_id) continue;
      const key = String(tx.subcontratista_id);
      const list = txsBySub.get(key) ?? [];
      list.push(tx);
      txsBySub.set(key, list);
    }

    const contracts = await Promise.all(
      subs.map(async (s) => {
        const urls = await resolveContractStorageUrls(ctx, s);
        const key = String(s._id);
        const ordenes = ordenesBySub.get(key) ?? [];
        const ests = estsBySubAll.get(key) ?? [];
        const txs = txsBySub.get(key) ?? [];
        const summary = calculateContractSummary(s, ordenes, ests, txs);
        const proveedor = s.proveedor_id ? proveedorById.get(String(s.proveedor_id)) ?? null : null;
        const partida =
          (s.partida_id ? partidaById.get(String(s.partida_id)) : undefined) ??
          (s.partida_nombre ? partidaByNombre.get(s.partida_nombre) : undefined) ??
          null;

        const ownEsts = isContractor
          ? visibleEstimaciones.filter((r) => String(r.subcontratista_id) === key)
          : ests;

        return {
          ...s,
          ...urls,
          proveedor: proveedor
            ? {
                _id: proveedor._id,
                razon_social: proveedor.razon_social,
                rfc: proveedor.rfc,
                banco: proveedor.banco,
                cuenta: proveedor.cuenta,
                clabe: proveedor.clabe,
              }
            : null,
          partida: partida
            ? {
                _id: partida._id,
                nombre: partida.nombre,
                presupuesto_original: partida.presupuesto_original,
                presupuesto_aprobado: partida.presupuesto_aprobado,
                pagado: partida.pagado,
              }
            : null,
          summary,
          estimacionesCount: ownEsts.length,
          pendingEstimacionesCount: ownEsts.filter((r) => r.status_revision === "Pendiente de revisión").length,
          ordenesCambioCount: ordenes.length,
          pendingOrdenesCambioCount: ordenes.filter((oc) => oc.status === "pendiente").length,
        };
      }),
    );

    const partidaContractTotals: Record<
      string,
      {
        partidaId: string;
        partidaNombre: string;
        contratado: number;
        ejercidoSinIva: number;
        anticipoPendiente: number;
        fgRetenido: number;
        pagadoConIva: number;
        count: number;
      }
    > = {};

    for (const c of contracts) {
      const pid = c.partida?._id ? String(c.partida._id) : c.partida_id ? String(c.partida_id) : "";
      if (!pid) continue;
      const current = partidaContractTotals[pid] ?? {
        partidaId: pid,
        partidaNombre: c.partida?.nombre ?? c.partida_nombre ?? "",
        contratado: 0,
        ejercidoSinIva: 0,
        anticipoPendiente: 0,
        fgRetenido: 0,
        pagadoConIva: 0,
        count: 0,
      };
      current.contratado = roundMoney(current.contratado + c.summary.montoVigente);
      current.ejercidoSinIva = roundMoney(current.ejercidoSinIva + c.summary.estimadoAcumulado);
      current.anticipoPendiente = roundMoney(current.anticipoPendiente + c.summary.anticipoPorAmortizar);
      current.fgRetenido = roundMoney(current.fgRetenido + c.summary.fgRetenido);
      current.pagadoConIva = roundMoney(current.pagadoConIva + c.summary.pagadoTotalConIva);
      current.count += 1;
      partidaContractTotals[pid] = current;
    }

    return {
      contracts,
      partidaContractTotals,
    };
  },
});

// Master Contract Hub Detail (Carátula Acumulada, Estimaciones, Pagos/Facturas, Órdenes de Cambio, Documentos)
export const getContractDetail = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    const contractId = ctx.db.normalizeId("subcontratistas", args.id);
    if (!contractId) return null;
    const contract = await ctx.db.get(contractId);
    if (!contract || !(await checkDesarrolloAccess(ctx, contract.proyecto))) return null;

    const [urls, proveedor, partida, contratistaGeneral, ordenes, reqs, txs] = await Promise.all([
      resolveContractStorageUrls(ctx, contract),
      contract.proveedor_id ? ctx.db.get(contract.proveedor_id) : null,
      contract.partida_id ? ctx.db.get(contract.partida_id) : null,
      contract.contratista_general_id ? ctx.db.get(contract.contratista_general_id) : null,
      ctx.db
        .query("contrato_ordenes_cambio")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contractId))
        .collect(),
      ctx.db
        .query("requisiciones")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contractId))
        .collect(),
      ctx.db
        .query("transacciones")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contractId))
        .collect(),
    ]);

    const estReqs = reqs
      .filter((r) => r.tipo === "estimacion")
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));

    const summary = calculateContractSummary(contract, ordenes, estReqs, txs);

    // Also compute total contracted across all contracts in the same partida for budget comparisons
    let totalContratadoEnPartida = summary.montoVigente;
    if (contract.partida_id) {
      const siblingSubs = await ctx.db
        .query("subcontratistas")
        .withIndex("by_partida_id", (q) => q.eq("partida_id", contract.partida_id))
        .collect();
      const siblingOcs = await mapReadBatches(siblingSubs, (sub) =>
        ctx.db
          .query("contrato_ordenes_cambio")
          .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", sub._id))
          .collect(),
      );
      totalContratadoEnPartida = roundMoney(
        siblingSubs.reduce((sum, sub, idx) => {
          const approvedOc = siblingOcs[idx]
            .filter((oc) => oc.status === "aprobada")
            .reduce((s, oc) => s + oc.monto_sin_iva, 0);
          return sum + (sub.monto ?? 0) + approvedOc;
        }, 0),
      );
    }

    const visibleEstReqs =
      actor.role === "contratista"
        ? estReqs.filter((r) => r.solicitante_id === actor._id)
        : estReqs;
    const visibleEstIdSet = new Set(visibleEstReqs.map((r) => String(r._id)));

    const [reqDocsGroups, txDocsGroups, ordenesEnriched] = await Promise.all([
      mapReadBatches(visibleEstReqs, (req) =>
        ctx.db
          .query("requisicion_documentos")
          .withIndex("by_requisicion", (q) => q.eq("requisicion_id", req._id))
          .collect(),
      ),
      mapReadBatches(txs, (tx) =>
        ctx.db
          .query("documentos")
          .withIndex("by_transaccion", (q) => q.eq("transaccion_id", tx._id))
          .collect(),
      ),
      Promise.all(
        ordenes
          .sort((a, b) => b.numero - a.numero)
          .map(async (oc) => ({
            ...oc,
            documento_url: oc.documento_storage_id
              ? await ctx.storage.getUrl(oc.documento_storage_id)
              : null,
          })),
      ),
    ]);

    const reqDocUrls = await mapReadBatches(reqDocsGroups.flat(), (doc) =>
      ctx.storage.getUrl(doc.storage_id),
    );
    const reqUrlById = new Map(
      reqDocsGroups.flat().map((doc, idx) => [String(doc._id), reqDocUrls[idx]] as const),
    );

    const txDocsAll = txDocsGroups.flat().filter((doc) => !doc.deleted_at);
    const txDocUrls = await mapReadBatches(txDocsAll, (doc) =>
      doc.storage_id ? ctx.storage.getUrl(doc.storage_id) : Promise.resolve(null),
    );
    const txUrlByDocId = new Map(
      txDocsAll.map((doc, idx) => [String(doc._id), txDocUrls[idx]] as const),
    );

    const docsByTxId = new Map<
      string,
      Array<{
        _id: Id<"documentos">;
        nombre: string;
        type: string;
        mime_type?: string;
        size?: number;
        url: string | null;
      }>
    >();
    txs.forEach((tx, idx) => {
      const list = txDocsGroups[idx]
        .filter((d) => !d.deleted_at)
        .map((d) => ({
          _id: d._id,
          nombre: d.nombre,
          type: d.type,
          mime_type: d.mime_type,
          size: d.size,
          url: txUrlByDocId.get(String(d._id)) ?? null,
        }));
      docsByTxId.set(String(tx._id), list);
    });

    const txsByReqId = new Map<string, typeof enrichedTxs>();
    const reqById = new Map(estReqs.map((r) => [String(r._id), r] as const));

    const enrichedTxs = txs
      .map((tx) => {
        const docs = docsByTxId.get(String(tx._id)) ?? [];
        const linkedReq = tx.requisicion_id ? reqById.get(String(tx.requisicion_id)) : undefined;
        return {
          ...tx,
          documentos: docs,
          estimacion_codigo: linkedReq?.estimacion?.codigo ?? null,
          estimacion_tipo: linkedReq?.estimacion?.tipo ?? null,
          tiene_factura:
            Boolean(tx.factura?.trim()) || docs.some((d) => d.type === "factura"),
          tiene_comprobante:
            Boolean(tx.comprobante?.trim()) || docs.some((d) => d.type === "comprobante"),
        };
      })
      .sort((a, b) => b._creationTime - a._creationTime);

    for (const tx of enrichedTxs) {
      if (!tx.requisicion_id) continue;
      const key = String(tx.requisicion_id);
      const list = txsByReqId.get(key) ?? [];
      list.push(tx);
      txsByReqId.set(key, list);
    }

    const estimaciones = visibleEstReqs.map((req, idx) => {
      const docs = reqDocsGroups[idx].map((d) => ({
        ...d,
        url: reqUrlById.get(String(d._id)) ?? null,
      }));
      const linkedTxs = txsByReqId.get(String(req._id)) ?? [];
      const pagadoTotal = roundMoney(
        linkedTxs
          .filter((t) => t.status === "Pagado")
          .reduce((sum, t) => sum + t.monto_total, 0),
      );
      const tieneFactura = linkedTxs.some((t) => t.tiene_factura);
      return {
        ...req,
        documentos: docs,
        pagos_vinculados: linkedTxs,
        pagado_estimacion: pagadoTotal,
        tiene_factura: tieneFactura,
      };
    });

    return {
      contract: {
        ...contract,
        ...urls,
      },
      proveedor,
      partida,
      contratistaGeneral,
      summary,
      totalContratadoEnPartida,
      estimaciones,
      ordenesCambio: ordenesEnriched,
      transacciones:
        actor.role === "contratista"
          ? enrichedTxs.filter(
              (tx) => tx.requisicion_id && visibleEstIdSet.has(String(tx.requisicion_id)),
            )
          : enrichedTxs,
    };
  },
});

// Get contratistas generales for a project
export const getContratistasGeneralesByProyecto = query({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await assertWorkProjectAccess(ctx, args.proyecto_id);
    const contratistas = await ctx.db
      .query("contratistas_generales")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    return await Promise.all(
      contratistas.map(async (c) => {
        let responsable = null;
        if (c.responsable_id) {
          const user = await ctx.db.get(c.responsable_id);
          if (user) {
            responsable = { _id: user._id, name: user.name, email: user.email };
          }
        }
        let contrato_url = null;
        if (c.contrato_storage_id) {
          contrato_url = await ctx.storage.getUrl(c.contrato_storage_id);
        }
        let siroc_url = null;
        if (c.siroc_storage_id) {
          siroc_url = await ctx.storage.getUrl(c.siroc_storage_id);
        }
        return { ...c, responsable, contrato_url, siroc_url };
      }),
    );
  },
});

// ============================================
// MUTATIONS - Subcontratistas & Contratos
// ============================================

export const generateUploadUrl = mutation({
  handler: async (ctx) => {
    await assertWorkAdmin(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

async function assertCanAttachContractDocuments(ctx: MutationCtx, id: Id<"subcontratistas">) {
  const actor = await assertWorkDocumentUploader(ctx);
  const sub = await assertWorkRecordAccess(ctx, id);
  return { actor, sub };
}

export const generateContractDocumentUploadUrl = mutation({
  args: { id: v.id("subcontratistas") },
  handler: async (ctx, { id }) => {
    await assertCanAttachContractDocuments(ctx, id);
    return await ctx.storage.generateUploadUrl();
  },
});

// Create a new subcontratista / formalized contract
export const createSubcontratista = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    contratista_general_id: v.optional(v.id("contratistas_generales")),
    proveedor_id: v.optional(v.id("proveedores")),
    tipo_documento: v.optional(tipoDocumentoValidator),
    numero_contrato: v.optional(v.string()),
    nombre: v.string(),
    partida_id: v.optional(v.id("partidas")),
    partida_nombre: v.optional(v.string()),
    monto: v.optional(v.number()),
    iva_tipo: v.optional(ivaTipoValidator),
    iva_porcentaje: v.optional(v.number()),
    anticipo_porcentaje: v.optional(v.number()),
    anticipo_monto: v.optional(v.number()),
    fondo_garantia_porcentaje: v.optional(v.number()),
    retencion_iva_porcentaje: v.optional(v.number()),
    retencion_isr_porcentaje: v.optional(v.number()),
    fecha_inicio: v.optional(v.string()),
    fecha_termino: v.optional(v.string()),
    periodo_estimacion: v.optional(periodoEstimacionValidator),
    notas: v.optional(v.string()),
    tiene_estimaciones_previas: v.optional(v.boolean()),
    estimaciones_previas_count: v.optional(v.number()),
    estimado_previo_sin_iva: v.optional(v.number()),
    anticipo_previo_amortizado: v.optional(v.number()),
    fg_previo_retenido: v.optional(v.number()),
    pagado_previo_con_iva: v.optional(v.number()),
    status_manual: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkProjectAccess(ctx, args.proyecto);
    assertContractFinancialTerms(args);
    if (args.contratista_general_id) {
      await assertWorkRecordProject(ctx, args.contratista_general_id, args.proyecto);
    }
    let resolvedPartidaNombre = args.partida_nombre;
    if (args.partida_id) {
      const partida = await assertBudgetReference(ctx, args.partida_id, args.proyecto, 1);
      resolvedPartidaNombre = resolvedPartidaNombre ?? partida.nombre;
    } else if (args.partida_nombre) {
      await assertBudgetParent(ctx, args.proyecto, args.partida_nombre);
    }

    let resolvedNombre = args.nombre.trim();
    if (args.proveedor_id) {
      const prov = await ctx.db.get(args.proveedor_id);
      if (!prov || prov.merged_into || prov.archived_at) {
        throw new Error("El proveedor seleccionado no existe o está archivado.");
      }
      if (!resolvedNombre) {
        resolvedNombre = prov.razon_social;
      }
    }
    if (!resolvedNombre) {
      throw new Error("El nombre del contratista es obligatorio.");
    }

    const tipoDoc: ContractDocType = args.tipo_documento ?? "contrato";
    let numeroContrato = args.numero_contrato?.trim();
    if (!numeroContrato) {
      const existingSubs = await ctx.db
        .query("subcontratistas")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
        .collect();
      const sameTypeSubs = existingSubs.filter(
        (s) => (s.tipo_documento ?? "contrato") === tipoDoc,
      );
      const prefix = tipoDoc === "orden_trabajo" ? "OT" : "CTO";
      const codePattern = new RegExp(`^${prefix}-(\\d+)$`);
      const maxSeq = sameTypeSubs.reduce((max, s) => {
        const match = s.numero_contrato ? codePattern.exec(s.numero_contrato.trim()) : null;
        return match ? Math.max(max, Number.parseInt(match[1], 10)) : max;
      }, 0);
      numeroContrato = formatContractCode(tipoDoc, Math.max(sameTypeSubs.length, maxSeq) + 1);
    }

    const ivaTipo: IvaTipo | undefined = args.iva_tipo;
    const ivaPorcentaje =
      ivaTipo !== undefined
        ? resolveIvaPercentage(ivaTipo)
        : args.iva_porcentaje;

    const now = Date.now();
    const defaultStatus =
      args.status_manual ??
      (args.partida_id && args.monto !== undefined && args.monto > 0 ? "activo" : "inactivo");

    return await ctx.db.insert("subcontratistas", {
      proyecto: args.proyecto,
      contratista_general_id: args.contratista_general_id,
      proveedor_id: args.proveedor_id,
      tipo_documento: tipoDoc,
      numero_contrato: numeroContrato,
      nombre: resolvedNombre,
      partida_id: args.partida_id,
      partida_nombre: resolvedPartidaNombre,
      monto: args.monto !== undefined ? roundMoney(args.monto) : undefined,
      iva_tipo: ivaTipo,
      iva_porcentaje: ivaPorcentaje,
      anticipo_porcentaje: args.anticipo_porcentaje,
      anticipo_monto:
        args.anticipo_monto !== undefined ? roundMoney(args.anticipo_monto) : undefined,
      fondo_garantia_porcentaje: args.fondo_garantia_porcentaje,
      retencion_iva_porcentaje: args.retencion_iva_porcentaje,
      retencion_isr_porcentaje: args.retencion_isr_porcentaje,
      fecha_inicio: args.fecha_inicio,
      fecha_termino: args.fecha_termino,
      periodo_estimacion: args.periodo_estimacion,
      notas: args.notas?.trim() || undefined,
      tiene_estimaciones_previas: args.tiene_estimaciones_previas,
      estimaciones_previas_count: args.estimaciones_previas_count,
      estimado_previo_sin_iva:
        args.estimado_previo_sin_iva !== undefined
          ? roundMoney(args.estimado_previo_sin_iva)
          : undefined,
      anticipo_previo_amortizado:
        args.anticipo_previo_amortizado !== undefined
          ? roundMoney(args.anticipo_previo_amortizado)
          : undefined,
      fg_previo_retenido:
        args.fg_previo_retenido !== undefined ? roundMoney(args.fg_previo_retenido) : undefined,
      pagado_previo_con_iva:
        args.pagado_previo_con_iva !== undefined
          ? roundMoney(args.pagado_previo_con_iva)
          : undefined,
      status_manual: defaultStatus,
      created_at: now,
      updated_at: now,
    });
  },
});

// Update subcontratista fields
export const updateSubcontratista = mutation({
  args: {
    id: v.id("subcontratistas"),
    nombre: v.optional(v.string()),
    partida_id: v.optional(v.id("partidas")),
    partida_nombre: v.optional(v.string()),
    monto: v.optional(v.number()),
    status_manual: v.optional(v.string()),
    contratista_general_id: v.optional(v.id("contratistas_generales")),
    proveedor_id: v.optional(v.id("proveedores")),
    tipo_documento: v.optional(tipoDocumentoValidator),
    numero_contrato: v.optional(v.string()),
    iva_tipo: v.optional(ivaTipoValidator),
    iva_porcentaje: v.optional(v.number()),
    anticipo_porcentaje: v.optional(v.number()),
    anticipo_monto: v.optional(v.number()),
    fondo_garantia_porcentaje: v.optional(v.number()),
    retencion_iva_porcentaje: v.optional(v.number()),
    retencion_isr_porcentaje: v.optional(v.number()),
    fecha_inicio: v.optional(v.string()),
    fecha_termino: v.optional(v.string()),
    periodo_estimacion: v.optional(periodoEstimacionValidator),
    notas: v.optional(v.string()),
    tiene_estimaciones_previas: v.optional(v.boolean()),
    estimaciones_previas_count: v.optional(v.number()),
    estimado_previo_sin_iva: v.optional(v.number()),
    anticipo_previo_amortizado: v.optional(v.number()),
    fg_previo_retenido: v.optional(v.number()),
    pagado_previo_con_iva: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    const current = await assertWorkRecordAccess(ctx, args.id);
    assertContractFinancialTerms({
      ...args,
      monto: args.monto ?? current.monto,
      anticipo_monto: args.anticipo_monto ?? current.anticipo_monto,
      fecha_inicio: args.fecha_inicio ?? current.fecha_inicio,
      fecha_termino: args.fecha_termino ?? current.fecha_termino,
    });
    if (args.contratista_general_id) {
      await assertWorkRecordProject(ctx, args.contratista_general_id, current.proyecto);
    }
    if (args.proveedor_id && args.proveedor_id !== current.proveedor_id) {
      const prov = await ctx.db.get(args.proveedor_id);
      if (!prov || prov.merged_into || prov.archived_at) {
        throw new Error("El proveedor seleccionado no existe o está archivado.");
      }
    }
    const { id, ...fields } = args;
    if (fields.partida_id && current.partida_id && fields.partida_id !== current.partida_id) {
      const [hasReq, hasTx] = await Promise.all([
        ctx.db
          .query("requisiciones")
          .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", id))
          .first(),
        ctx.db
          .query("transacciones")
          .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", id))
          .first(),
      ]);
      if (hasReq || hasTx) {
        throw new Error(
          "No puedes cambiar la partida de un contrato que ya tiene estimaciones o pagos vinculados.",
        );
      }
    }
    let resolvedPartidaNombre = fields.partida_nombre;
    if (fields.partida_id) {
      const partida = await assertBudgetReference(ctx, fields.partida_id, current.proyecto, 1);
      resolvedPartidaNombre = resolvedPartidaNombre ?? partida.nombre;
    } else if (!current.partida_id && fields.partida_nombre) {
      await assertBudgetParent(ctx, current.proyecto, fields.partida_nombre);
    }

    const updates: Record<string, unknown> = { updated_at: Date.now() };
    if (fields.nombre !== undefined) updates.nombre = fields.nombre.trim();
    if (fields.partida_id !== undefined) updates.partida_id = fields.partida_id;
    if (resolvedPartidaNombre !== undefined) updates.partida_nombre = resolvedPartidaNombre;
    if (fields.monto !== undefined) updates.monto = roundMoney(fields.monto);
    if (fields.status_manual !== undefined) updates.status_manual = fields.status_manual;
    if (fields.contratista_general_id !== undefined) {
      updates.contratista_general_id = fields.contratista_general_id;
    }
    if (fields.proveedor_id !== undefined) updates.proveedor_id = fields.proveedor_id;
    if (fields.tipo_documento !== undefined) updates.tipo_documento = fields.tipo_documento;
    if (fields.numero_contrato !== undefined) updates.numero_contrato = fields.numero_contrato.trim();
    if (fields.iva_tipo !== undefined) {
      updates.iva_tipo = fields.iva_tipo;
      updates.iva_porcentaje = resolveIvaPercentage(fields.iva_tipo);
    } else if (fields.iva_porcentaje !== undefined) {
      updates.iva_porcentaje = fields.iva_porcentaje;
    }
    if (fields.anticipo_porcentaje !== undefined) {
      updates.anticipo_porcentaje = fields.anticipo_porcentaje;
    }
    if (fields.anticipo_monto !== undefined) {
      updates.anticipo_monto = roundMoney(fields.anticipo_monto);
    }
    if (fields.fondo_garantia_porcentaje !== undefined) {
      updates.fondo_garantia_porcentaje = fields.fondo_garantia_porcentaje;
    }
    if (fields.retencion_iva_porcentaje !== undefined) {
      updates.retencion_iva_porcentaje = fields.retencion_iva_porcentaje;
    }
    if (fields.retencion_isr_porcentaje !== undefined) {
      updates.retencion_isr_porcentaje = fields.retencion_isr_porcentaje;
    }
    if (fields.fecha_inicio !== undefined) updates.fecha_inicio = fields.fecha_inicio.trim() || undefined;
    if (fields.fecha_termino !== undefined) updates.fecha_termino = fields.fecha_termino.trim() || undefined;
    if (fields.periodo_estimacion !== undefined) {
      updates.periodo_estimacion = fields.periodo_estimacion;
    }
    if (fields.notas !== undefined) updates.notas = fields.notas.trim() || undefined;
    if (fields.tiene_estimaciones_previas !== undefined) {
      updates.tiene_estimaciones_previas = fields.tiene_estimaciones_previas;
    }
    if (fields.estimaciones_previas_count !== undefined) {
      updates.estimaciones_previas_count = fields.estimaciones_previas_count;
    }
    if (fields.estimado_previo_sin_iva !== undefined) {
      updates.estimado_previo_sin_iva = roundMoney(fields.estimado_previo_sin_iva);
    }
    if (fields.anticipo_previo_amortizado !== undefined) {
      updates.anticipo_previo_amortizado = roundMoney(fields.anticipo_previo_amortizado);
    }
    if (fields.fg_previo_retenido !== undefined) {
      updates.fg_previo_retenido = roundMoney(fields.fg_previo_retenido);
    }
    if (fields.pagado_previo_con_iva !== undefined) {
      updates.pagado_previo_con_iva = roundMoney(fields.pagado_previo_con_iva);
    }
    await ctx.db.patch(id, updates);
  },
});

// Delete a subcontratista
export const deleteSubcontratista = mutation({
  args: { id: v.id("subcontratistas") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);

    const [linkedReqs, linkedTxs] = await Promise.all([
      ctx.db
        .query("requisiciones")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", args.id))
        .first(),
      ctx.db
        .query("transacciones")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", args.id))
        .first(),
    ]);
    if (linkedReqs || linkedTxs) {
      throw new Error(
        "No puedes eliminar este contrato porque ya tiene estimaciones o pagos vinculados.",
      );
    }

    const ordenes = await ctx.db
      .query("contrato_ordenes_cambio")
      .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", args.id))
      .collect();
    for (const oc of ordenes) {
      await ctx.db.delete(oc._id);
    }

    // Delete related history entries
    const subHistoryParentTypes = [
      "subcontratista_presupuesto",
      "subcontratista_contrato",
      "subcontratista_catalogo",
      "imss_siroc_sub",
    ];
    for (const parentType of subHistoryParentTypes) {
      const history = await ctx.db
        .query("autorizaciones_obra_historial")
        .withIndex("by_parent", (q) =>
          q.eq("parent_type", parentType).eq("parent_id", args.id),
        )
        .collect();
      for (const h of history) {
        await ctx.db.delete(h._id);
      }
    }

    const imssPagos = await ctx.db
      .query("imss_pagos_cuota")
      .withIndex("by_parent", (q) =>
        q.eq("parent_type", "subcontratista").eq("parent_id", args.id),
      )
      .collect();
    for (const pago of imssPagos) {
      const pagoHistoryParentTypes = ["imss_comprobante", "imss_soporte"];
      for (const parentType of pagoHistoryParentTypes) {
        const history = await ctx.db
          .query("autorizaciones_obra_historial")
          .withIndex("by_parent", (q) =>
            q.eq("parent_type", parentType).eq("parent_id", pago._id),
          )
          .collect();
        for (const h of history) {
          await ctx.db.delete(h._id);
        }
      }
      await ctx.db.delete(pago._id);
    }

    await ctx.db.delete(args.id);
  },
});

// Attach presupuesto file to subcontratista
export const attachPresupuesto = mutation({
  args: {
    id: v.id("subcontratistas"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
    clerk_id: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor, sub } = await assertCanAttachContractDocuments(ctx, args.id);

    if (sub.presupuesto_storage_id && sub.presupuesto_nombre) {
      await ctx.db.insert("autorizaciones_obra_historial", {
        proyecto: sub.proyecto,
        parent_type: "subcontratista_presupuesto",
        parent_id: sub._id,
        documento_storage_id: sub.presupuesto_storage_id,
        documento_nombre: sub.presupuesto_nombre,
        documento_size: sub.presupuesto_size ?? 0,
        documento_type: sub.presupuesto_type ?? "",
        replaced_at: Date.now(),
        replaced_by_id: actor._id,
        replaced_by_name: actor.name,
      });
    }

    await ctx.db.patch(args.id, {
      presupuesto_storage_id: args.storage_id,
      presupuesto_nombre: args.nombre,
      presupuesto_size: args.size,
      presupuesto_type: args.type,
      presupuesto_uploaded_at: Date.now(),
    });
  },
});

// Attach contrato file to subcontratista
export const attachContrato = mutation({
  args: {
    id: v.id("subcontratistas"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
    clerk_id: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor, sub } = await assertCanAttachContractDocuments(ctx, args.id);

    if (sub.contrato_storage_id && sub.contrato_nombre) {
      await ctx.db.insert("autorizaciones_obra_historial", {
        proyecto: sub.proyecto,
        parent_type: "subcontratista_contrato",
        parent_id: sub._id,
        documento_storage_id: sub.contrato_storage_id,
        documento_nombre: sub.contrato_nombre,
        documento_size: sub.contrato_size ?? 0,
        documento_type: sub.contrato_type ?? "",
        replaced_at: Date.now(),
        replaced_by_id: actor._id,
        replaced_by_name: actor.name,
      });
    }

    await ctx.db.patch(args.id, {
      contrato_storage_id: args.storage_id,
      contrato_nombre: args.nombre,
      contrato_size: args.size,
      contrato_type: args.type,
      contrato_uploaded_at: Date.now(),
    });
  },
});

// Attach catalogo de conceptos (Excel - Fase 2) to subcontratista
export const attachCatalogo = mutation({
  args: {
    id: v.id("subcontratistas"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
  },
  handler: async (ctx, args) => {
    const { actor, sub } = await assertCanAttachContractDocuments(ctx, args.id);

    if (sub.catalogo_storage_id && sub.catalogo_nombre) {
      await ctx.db.insert("autorizaciones_obra_historial", {
        proyecto: sub.proyecto,
        parent_type: "subcontratista_catalogo",
        parent_id: sub._id,
        documento_storage_id: sub.catalogo_storage_id,
        documento_nombre: sub.catalogo_nombre,
        documento_size: sub.catalogo_size ?? 0,
        documento_type: sub.catalogo_type ?? "",
        replaced_at: Date.now(),
        replaced_by_id: actor._id,
        replaced_by_name: actor.name,
      });
    }

    await ctx.db.patch(args.id, {
      catalogo_storage_id: args.storage_id,
      catalogo_nombre: args.nombre,
      catalogo_size: args.size,
      catalogo_type: args.type,
      catalogo_uploaded_at: Date.now(),
    });
  },
});

// Remove presupuesto file from subcontratista
export const removePresupuesto = mutation({
  args: { id: v.id("subcontratistas") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const sub = await ctx.db.get(args.id);
    if (!sub) throw new Error("Subcontratista not found");
    await ctx.db.patch(args.id, {
      presupuesto_storage_id: undefined,
      presupuesto_nombre: undefined,
      presupuesto_size: undefined,
      presupuesto_type: undefined,
      presupuesto_uploaded_at: undefined,
    });
  },
});

// Remove contrato file from subcontratista
export const removeContrato = mutation({
  args: { id: v.id("subcontratistas") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const sub = await ctx.db.get(args.id);
    if (!sub) throw new Error("Subcontratista not found");
    await ctx.db.patch(args.id, {
      contrato_storage_id: undefined,
      contrato_nombre: undefined,
      contrato_size: undefined,
      contrato_type: undefined,
      contrato_uploaded_at: undefined,
    });
  },
});

export const removeCatalogo = mutation({
  args: { id: v.id("subcontratistas") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const sub = await ctx.db.get(args.id);
    if (!sub) throw new Error("Subcontratista not found");
    await ctx.db.patch(args.id, {
      catalogo_storage_id: undefined,
      catalogo_nombre: undefined,
      catalogo_size: undefined,
      catalogo_type: undefined,
      catalogo_uploaded_at: undefined,
    });
  },
});

// ============================================
// MUTATIONS - Contratistas Generales
// ============================================

export const createContratistaGeneral = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
    responsable_id: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkProjectAccess(ctx, args.proyecto);
    return await ctx.db.insert("contratistas_generales", {
      proyecto: args.proyecto,
      nombre: args.nombre,
      responsable_id: args.responsable_id,
      status_manual: "inactivo",
    });
  },
});

export const updateContratistaGeneral = mutation({
  args: {
    id: v.id("contratistas_generales"),
    nombre: v.optional(v.string()),
    responsable_id: v.optional(v.id("users")),
    status_manual: v.optional(v.string()),
    siroc_numero: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const { id, ...fields } = args;
    const updates: Record<string, unknown> = {};
    if (fields.nombre !== undefined) updates.nombre = fields.nombre;
    if (fields.responsable_id !== undefined) updates.responsable_id = fields.responsable_id;
    if (fields.status_manual !== undefined) updates.status_manual = fields.status_manual;
    if (fields.siroc_numero !== undefined) updates.siroc_numero = fields.siroc_numero;
    await ctx.db.patch(id, updates);
  },
});

export const deleteContratistaGeneral = mutation({
  args: { id: v.id("contratistas_generales") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const cg = await ctx.db.get(args.id);
    if (!cg) throw new Error("Contratista general not found");

    const linkedSubs = await ctx.db
      .query("subcontratistas")
      .withIndex("by_contratista_general", (q) => q.eq("contratista_general_id", args.id))
      .collect();
    if (linkedSubs.length > 0) {
      throw new Error("CONTRATISTA_GENERAL_HAS_SUBCONTRATISTAS");
    }

    const cgHistoryParentTypes = ["imss_cg_contrato", "imss_cg_siroc"];
    for (const parentType of cgHistoryParentTypes) {
      const history = await ctx.db
        .query("autorizaciones_obra_historial")
        .withIndex("by_parent", (q) =>
          q.eq("parent_type", parentType).eq("parent_id", args.id),
        )
        .collect();
      for (const h of history) {
        await ctx.db.delete(h._id);
      }
    }

    const imssPagos = await ctx.db
      .query("imss_pagos_cuota")
      .withIndex("by_parent", (q) =>
        q.eq("parent_type", "contratista_general").eq("parent_id", args.id),
      )
      .collect();
    for (const pago of imssPagos) {
      const pagoHistoryParentTypes = ["imss_comprobante", "imss_soporte"];
      for (const parentType of pagoHistoryParentTypes) {
        const history = await ctx.db
          .query("autorizaciones_obra_historial")
          .withIndex("by_parent", (q) =>
            q.eq("parent_type", parentType).eq("parent_id", pago._id),
          )
          .collect();
        for (const h of history) {
          await ctx.db.delete(h._id);
        }
      }
      await ctx.db.delete(pago._id);
    }

    await ctx.db.delete(args.id);
  },
});

// Attach contrato file to contratista general
export const attachContratistaGeneralContrato = mutation({
  args: {
    id: v.id("contratistas_generales"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await assertWorkDocumentUploader(ctx);
    const contratista = await assertWorkRecordAccess(ctx, args.id);
    await archiveWorkDocument(
      ctx,
      {
        proyecto: contratista.proyecto,
        parent_type: "imss_cg_contrato",
        parent_id: args.id,
      },
      {
        id: contratista.contrato_storage_id,
        name: contratista.contrato_nombre,
        size: contratista.contrato_size,
        type: contratista.contrato_type,
      },
      actor,
    );
    await ctx.db.patch(args.id, {
      contrato_storage_id: args.storage_id,
      contrato_nombre: args.nombre,
      contrato_size: args.size,
      contrato_type: args.type,
      contrato_uploaded_at: Date.now(),
    });
  },
});

// Attach SIROC file to contratista general
export const attachContratistaGeneralSiroc = mutation({
  args: {
    id: v.id("contratistas_generales"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await assertWorkDocumentUploader(ctx);
    const contratista = await assertWorkRecordAccess(ctx, args.id);
    await archiveWorkDocument(
      ctx,
      {
        proyecto: contratista.proyecto,
        parent_type: "imss_cg_siroc",
        parent_id: args.id,
      },
      {
        id: contratista.siroc_storage_id,
        name: contratista.siroc_nombre,
        size: contratista.siroc_size,
        type: contratista.siroc_type,
      },
      actor,
    );
    await ctx.db.patch(args.id, {
      siroc_storage_id: args.storage_id,
      siroc_nombre: args.nombre,
      siroc_size: args.size,
      siroc_type: args.type,
      siroc_uploaded_at: Date.now(),
    });
  },
});

// Update subcontratista SIROC number
export const updateSubcontratistaSiroc = mutation({
  args: {
    id: v.id("subcontratistas"),
    siroc_numero: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    await assertWorkRecordAccess(ctx, args.id);
    const updates: Record<string, unknown> = {};
    if (args.siroc_numero !== undefined) updates.siroc_numero = args.siroc_numero;
    await ctx.db.patch(args.id, updates);
  },
});

// Attach SIROC file to subcontratista
export const attachSubcontratistaSiroc = mutation({
  args: {
    id: v.id("subcontratistas"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    size: v.number(),
    type: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await assertWorkDocumentUploader(ctx);
    const sub = await assertWorkRecordAccess(ctx, args.id);
    await archiveWorkDocument(
      ctx,
      {
        proyecto: sub.proyecto,
        parent_type: "imss_siroc_sub",
        parent_id: args.id,
      },
      {
        id: sub.siroc_storage_id,
        name: sub.siroc_nombre,
        size: sub.siroc_size,
        type: sub.siroc_type,
      },
      actor,
    );
    await ctx.db.patch(args.id, {
      siroc_storage_id: args.storage_id,
      siroc_nombre: args.nombre,
      siroc_size: args.size,
      siroc_type: args.type,
      siroc_uploaded_at: Date.now(),
    });
  },
});
