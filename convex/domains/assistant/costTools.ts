/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import type { Doc } from "../../_generated/dataModel";
import { type AssistantAnswerStatus, type AssistantEvidence } from "../../assistantTypes";
import {
  buildCostItemReferenceId,
  canonicalTransactionStatus,
  compactCostText,
  mostSpecificCostLabel,
  normalizeCostCurrency,
  normalizeCostText,
  parseCostDate,
  resolveCostCandidates,
  type CostCandidate,
  type CostDimensionKind,
} from "../../costRules";
import { mapReadBatches } from "../../queryReads";
import {
  assertProjectAccess,
  costToolArgsSchema,
  normalizeId,
  type AdminUser,
  type ToolResult,
} from "./helpers";

export const MAX_COST_TRANSACTIONS = 1_000;

export const MAX_COST_LINE_ITEMS = 10_000;

export type SafeCostLine = {
  transaction_id: string;
  amount: number;
  currency: string;
  payment_status: "paid" | "pending";
  date: string;
  provider_key: string;
  provider_label: string;
  concept: string;
  family: string;
  partida: string;
  concept_id?: string;
  family_id?: string;
  partida_id?: string;
  classification_status: "mapped" | "custom" | "unresolved";
};

export function costCandidateId(kind: CostDimensionKind, label: string, providerKey?: string) {
  return kind === "provider"
    ? `provider:${providerKey || encodeURIComponent(normalizeCostText(label))}`
    : buildCostItemReferenceId(kind, label);
}

export function formatCostAmount(amount: number, currency: string) {
  if (currency === "SIN_MONEDA") {
    return `${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(amount)} (moneda no registrada)`;
  }
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function costEvidenceUrl(args: {
  projectId: string;
  label?: string;
  providerId?: string;
  scope: "paid" | "pending" | "all";
  currency?: string;
  dateFrom?: string | null;
  dateTo: string;
}) {
  const params = new URLSearchParams();
  if (args.label) params.set("concepto", args.label);
  if (args.providerId) params.set("proveedor", args.providerId);
  if (args.scope !== "all") params.set("status", args.scope === "paid" ? "Pagado" : "Por pagar");
  if (args.currency && args.currency !== "SIN_MONEDA") params.set("moneda", args.currency);
  if (args.dateFrom) params.set("desde", args.dateFrom);
  params.set("hasta", args.dateTo);
  return `/proyecto/${args.projectId}/transacciones?${params.toString()}`;
}

export async function executeCostTool(args: {
  ctx: any;
  user: AdminUser;
  parsed: z.infer<typeof costToolArgsSchema>;
  allowedProjectIds: Set<string>;
  allowedCostItemIds: Set<string>;
  allowedProviderIds: Set<string>;
}): Promise<ToolResult> {
  const { ctx, user, parsed, allowedProjectIds, allowedCostItemIds, allowedProviderIds } = args;
  const projectIds = parsed.project_ids.map((id) => normalizeId(ctx, "desarrollos", id));
  if (projectIds.some((id) => !allowedProjectIds.has(String(id)))) {
    throw new Error("La herramienta intentó consultar un proyecto fuera del contexto");
  }
  if ((parsed.cost_item_ids || []).some((id) => !allowedCostItemIds.has(id))) {
    throw new Error("La herramienta intentó usar un concepto que no fue referenciado");
  }
  if ((parsed.provider_ids || []).some((id) => !allowedProviderIds.has(id))) {
    throw new Error("La herramienta intentó usar un proveedor que no fue referenciado");
  }
  if (parsed.date_from && parsed.date_from > parsed.date_to) throw new Error("El rango de fechas no es válido");

  const projects: unknown[] = [];
  const evidence: AssistantEvidence[] = [];
  const limitations: string[] = [];
  const answerStatuses: AssistantAnswerStatus[] = [];

  for (const projectId of projectIds) {
    const project = await assertProjectAccess(ctx, user, projectId);
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q: any) => q.eq("proyecto", projectId))
      .take(MAX_COST_TRANSACTIONS + 1) as Doc<"transacciones">[];
    if (transactions.length > MAX_COST_TRANSACTIONS) {
      projects.push({
        project_id: String(projectId),
        project_name: project.nombre,
        resolution: { status: "capacity_exceeded", matches: [], suggestions: [] },
        totals: [],
        breakdown: [],
        quality: { capacity_exceeded: true },
      });
      limitations.push(`${project.nombre}: la consulta supera ${MAX_COST_TRANSACTIONS.toLocaleString("es-MX")} transacciones; no se calculó un total parcial.`);
      answerStatuses.push("insufficient_data");
      continue;
    }

    const paymentGroups = await mapReadBatches(transactions, (transaction): Promise<Doc<"pagos">[]> =>
      ctx.db.query("pagos")
        .withIndex("by_transaccion", (q: any) => q.eq("transaccion_id", transaction._id))
        .collect(),
    );
    const payments = paymentGroups.flat();
    if (payments.length > MAX_COST_LINE_ITEMS) {
      projects.push({
        project_id: String(projectId),
        project_name: project.nombre,
        resolution: { status: "capacity_exceeded", matches: [], suggestions: [] },
        totals: [],
        breakdown: [],
        quality: { capacity_exceeded: true },
      });
      limitations.push(`${project.nombre}: la consulta supera ${MAX_COST_LINE_ITEMS.toLocaleString("es-MX")} conceptos; no se calculó un total parcial.`);
      answerStatuses.push("insufficient_data");
      continue;
    }

    const uniqueProviderIds = [...new Set(transactions.flatMap((transaction) => transaction.proveedor_id ? [transaction.proveedor_id] : []))];
    const uniquePartidaIds = [...new Set(payments.flatMap((payment) => payment.partida_id ? [payment.partida_id] : []))];
    const [projectPartidas, providerDocs, referencedPartidas] = await Promise.all([
      ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q: any) => q.eq("proyecto", projectId)).collect() as Promise<Doc<"partidas">[]>,
      mapReadBatches(uniqueProviderIds, (id): Promise<Doc<"proveedores"> | null> => ctx.db.get(id)),
      mapReadBatches(uniquePartidaIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id)),
    ]);
    const providerById = new Map(
      providerDocs.filter((provider): provider is Doc<"proveedores"> => Boolean(provider))
        .map((provider) => [String(provider._id), provider]),
    );
    const partidaById = new Map(
      referencedPartidas.filter((partida): partida is Doc<"partidas"> => Boolean(partida))
        .map((partida) => [String(partida._id), partida]),
    );
    const transactionById = new Map(transactions.map((transaction) => [String(transaction._id), transaction]));
    const paymentSumByTransaction = new Map<string, number>();
    const lines: SafeCostLine[] = [];
    const quality = {
      invalid_dates: 0,
      noncanonical_statuses: 0,
      transactions_without_payments: 0,
      total_mismatches: 0,
      cross_project_partidas: 0,
      missing_partidas: 0,
      unresolved_line_items: 0,
      negative_adjustments: 0,
      unclassified_amount_by_currency: {} as Record<string, number>,
      reconciliation_delta_by_currency: {} as Record<string, number>,
    };

    for (const [index, transaction] of transactions.entries()) {
      const transactionPayments = paymentGroups[index];
      if (!transactionPayments.length) quality.transactions_without_payments += 1;
      const lineTotal = transactionPayments.reduce((sum, payment) => sum + Number(payment.monto || 0), 0);
      paymentSumByTransaction.set(String(transaction._id), lineTotal);
      const delta = Math.round((Number(transaction.monto_total || 0) - lineTotal) * 100) / 100;
      const currency = normalizeCostCurrency(transaction.moneda);
      if (Math.abs(delta) > 0.01) {
        quality.total_mismatches += 1;
        quality.reconciliation_delta_by_currency[currency] =
          (quality.reconciliation_delta_by_currency[currency] || 0) + delta;
      }
      if (!parseCostDate(transaction.fecha)) quality.invalid_dates += 1;
      if (canonicalTransactionStatus(transaction.status) === "other") quality.noncanonical_statuses += 1;
    }

    for (const payment of payments) {
      const transaction = transactionById.get(String(payment.transaccion_id));
      if (!transaction) continue;
      const paymentStatus = canonicalTransactionStatus(transaction.status);
      const date = parseCostDate(transaction.fecha);
      if (paymentStatus === "other" || !date) continue;
      const partida = payment.partida_id ? partidaById.get(String(payment.partida_id)) : undefined;
      if (payment.partida_id && !partida) quality.missing_partidas += 1;
      if (partida && partida.proyecto !== projectId) quality.cross_project_partidas += 1;
      const partidaLabel = String(
        payment.partida_nombre_snapshot ||
        (partida ? (partida.nivel === 1 ? partida.nombre : partida.partida_nombre || partida.nombre) : "") ||
        "Sin partida",
      ).trim();
      const family = String(payment.familia_snapshot || partida?.familia || "Sin familia").trim();
      const subPartida = String(payment.sub_partida_snapshot || partida?.sub_partida || "").trim();
      const concept = String(payment.concepto || mostSpecificCostLabel({
        sub_partida: subPartida,
        familia: family,
        partida: partidaLabel,
      })).trim();
      const provider = transaction.proveedor_id
        ? providerById.get(String(transaction.proveedor_id))
        : undefined;
      const providerLabel = String(provider?.razon_social || transaction.proveedor || "Sin proveedor").trim();
      const providerKey = transaction.proveedor_id
        ? String(transaction.proveedor_id)
        : `legacy:${encodeURIComponent(normalizeCostText(providerLabel))}`;
      const classification = payment.classification_status ||
        (partida && partida.proyecto === projectId ? "mapped" : concept && concept !== "Concepto sin clasificar" ? "custom" : "unresolved");
      const hasSpecificConcept = Boolean(subPartida) || classification === "custom" ||
        (Boolean(payment.concepto) && normalizeCostText(concept) !== normalizeCostText(family));
      if (classification === "unresolved") quality.unresolved_line_items += 1;
      if (payment.monto < 0) quality.negative_adjustments += 1;
      lines.push({
        transaction_id: String(transaction._id),
        amount: Number(payment.monto || 0),
        currency: normalizeCostCurrency(transaction.moneda),
        payment_status: paymentStatus,
        date,
        provider_key: providerKey,
        provider_label: providerLabel,
        concept,
        family,
        partida: partidaLabel,
        concept_id: hasSpecificConcept ? buildCostItemReferenceId("concept", concept) : undefined,
        family_id: buildCostItemReferenceId("family", family),
        partida_id: buildCostItemReferenceId("partida", partidaLabel),
        classification_status: classification,
      });
    }

    const candidateMap = new Map<string, CostCandidate>();
    const addCandidate = (candidate: CostCandidate) => {
      if (candidate.label.trim()) candidateMap.set(candidate.id, candidate);
    };
    for (const partida of projectPartidas) {
      if (partida.sub_partida) addCandidate({ id: buildCostItemReferenceId("concept", partida.sub_partida), kind: "concept", label: partida.sub_partida });
      if (partida.familia) addCandidate({ id: buildCostItemReferenceId("family", partida.familia), kind: "family", label: partida.familia });
      const parent = String(partida.nivel === 1 ? partida.nombre : partida.partida_nombre || "").trim();
      if (parent) addCandidate({ id: buildCostItemReferenceId("partida", parent), kind: "partida", label: parent });
    }
    for (const line of lines) {
      if (line.concept_id) addCandidate({ id: line.concept_id, kind: "concept", label: line.concept });
      addCandidate({ id: line.family_id!, kind: "family", label: line.family });
      addCandidate({ id: line.partida_id!, kind: "partida", label: line.partida });
      addCandidate({ id: costCandidateId("provider", line.provider_label, line.provider_key), kind: "provider", label: line.provider_label });
    }

    const explicitCostIds = new Set(parsed.cost_item_ids || []);
    const explicitProviderIds = new Set(parsed.provider_ids || []);
    let resolvedCostIds = new Set(explicitCostIds);
    let resolvedProviderKeys = new Set([...explicitProviderIds]);
    let resolution: {
      status: "exact" | "ambiguous" | "not_found" | "all";
      matches: Array<{ id: string; kind: CostDimensionKind; label: string }>;
      suggestions: Array<{ id: string; kind: CostDimensionKind; label: string }>;
    } = { status: "all", matches: [], suggestions: [] };

    if (!explicitCostIds.size && !explicitProviderIds.size && parsed.search?.trim()) {
      const preferredKind = parsed.group_by === "none" ? undefined : parsed.group_by;
      const candidates = [...candidateMap.values()].filter((candidate) =>
        !preferredKind || candidate.kind === preferredKind
      );
      const resolved = resolveCostCandidates(parsed.search, candidates);
      resolution = {
        status: resolved.status,
        matches: resolved.matches.map(({ id, kind, label }) => ({ id, kind, label })),
        suggestions: resolved.suggestions.map(({ id, kind, label }) => ({ id, kind, label })),
      };
      if (resolved.status === "exact") {
        resolvedCostIds = new Set(resolved.matches.filter((item) => item.kind !== "provider").map((item) => item.id));
        resolvedProviderKeys = new Set(resolved.matches
          .filter((item) => item.kind === "provider")
          .map((item) => item.id.slice("provider:".length)));
      }
    } else if (explicitCostIds.size || explicitProviderIds.size) {
      const matches = [
        ...[...explicitCostIds].flatMap((id) => candidateMap.has(id) ? [candidateMap.get(id)!] : []),
        ...[...explicitProviderIds].flatMap((id) => {
          const candidate = candidateMap.get(`provider:${id}`);
          return candidate ? [candidate] : [];
        }),
      ];
      resolution = {
        status: matches.length === explicitCostIds.size + explicitProviderIds.size ? "exact" : "not_found",
        matches: matches.map(({ id, kind, label }) => ({ id, kind, label })),
        suggestions: [],
      };
    }

    if (resolution.status === "ambiguous" || resolution.status === "not_found") {
      projects.push({
        project_id: String(projectId),
        project_name: project.nombre,
        resolution,
        period: { date_from: parsed.date_from || null, date_to: parsed.date_to },
        payment_scope: parsed.payment_scope,
        totals: [],
        breakdown: [],
        quality,
      });
      answerStatuses.push(resolution.status === "ambiguous" ? "ambiguous" : "insufficient_data");
      limitations.push(resolution.status === "ambiguous"
        ? `${project.nombre}: el término coincide con más de una dimensión; selecciona una referencia @ específica.`
        : `${project.nombre}: no se encontró un concepto o proveedor verificable para la consulta.`);
      continue;
    }

    const statusAllowed = (status: "paid" | "pending") =>
      parsed.payment_scope === "all" || parsed.payment_scope === status;
    const dateAllowed = (date: string) =>
      date <= parsed.date_to && (!parsed.date_from || date >= parsed.date_from);
    const lineMatchesCost = (line: SafeCostLine) => !resolvedCostIds.size ||
      [line.concept_id, line.family_id, line.partida_id].some((id) => id && resolvedCostIds.has(id));
    const lineMatchesProvider = (line: SafeCostLine) => !resolvedProviderKeys.size ||
      resolvedProviderKeys.has(line.provider_key);
    const selectedLines = lines.filter((line) =>
      statusAllowed(line.payment_status) && dateAllowed(line.date) &&
      lineMatchesCost(line) && lineMatchesProvider(line)
    );

    const providerOnly = resolvedProviderKeys.size > 0 && resolvedCostIds.size === 0;
    const effectiveGroupBy = parsed.group_by === "none"
      ? resolution.matches[0]?.kind === "family"
        ? "partida"
        : resolution.matches[0]?.kind === "provider"
          ? "provider"
          : "concept"
      : parsed.group_by;
    const useParentTotals = providerOnly || (
      resolvedCostIds.size === 0 && resolvedProviderKeys.size === 0 &&
      ["none", "provider"].includes(parsed.group_by)
    );
    const totalsMap = new Map<string, { status: "paid" | "pending"; currency: string; amount: number; transactionIds: Set<string>; lineCount: number }>();
    const breakdownMap = new Map<string, { label: string; currency: string; status: "paid" | "pending"; amount: number; transactionIds: Set<string>; lineCount: number }>();

    if (useParentTotals) {
      for (const transaction of transactions) {
        const status = canonicalTransactionStatus(transaction.status);
        const date = parseCostDate(transaction.fecha);
        if (status === "other" || !date || !statusAllowed(status) || !dateAllowed(date)) continue;
        const provider = transaction.proveedor_id ? providerById.get(String(transaction.proveedor_id)) : undefined;
        const providerLabel = String(provider?.razon_social || transaction.proveedor || "Sin proveedor").trim();
        const providerKey = transaction.proveedor_id ? String(transaction.proveedor_id) : `legacy:${encodeURIComponent(normalizeCostText(providerLabel))}`;
        if (resolvedProviderKeys.size && !resolvedProviderKeys.has(providerKey)) continue;
        const currency = normalizeCostCurrency(transaction.moneda);
        const key = `${status}|${currency}`;
        const total = totalsMap.get(key) || { status, currency, amount: 0, transactionIds: new Set<string>(), lineCount: 0 };
        total.amount += Number(transaction.monto_total || 0);
        total.transactionIds.add(String(transaction._id));
        total.lineCount += paymentGroups[transactions.indexOf(transaction)]?.length || 0;
        totalsMap.set(key, total);
        if (effectiveGroupBy === "provider") {
          const breakdownKey = `${providerKey}|${status}|${currency}`;
          const row = breakdownMap.get(breakdownKey) || { label: providerLabel, currency, status, amount: 0, transactionIds: new Set<string>(), lineCount: 0 };
          row.amount += Number(transaction.monto_total || 0);
          row.transactionIds.add(String(transaction._id));
          row.lineCount += paymentGroups[transactions.indexOf(transaction)]?.length || 0;
          breakdownMap.set(breakdownKey, row);
        }
        const delta = Number(transaction.monto_total || 0) - (paymentSumByTransaction.get(String(transaction._id)) || 0);
        if (Math.abs(delta) > 0.01) {
          quality.unclassified_amount_by_currency[currency] =
            (quality.unclassified_amount_by_currency[currency] || 0) + delta;
        }
      }
    } else {
      for (const line of selectedLines) {
        const key = `${line.payment_status}|${line.currency}`;
        const total = totalsMap.get(key) || { status: line.payment_status, currency: line.currency, amount: 0, transactionIds: new Set<string>(), lineCount: 0 };
        total.amount += line.amount;
        total.transactionIds.add(line.transaction_id);
        total.lineCount += 1;
        totalsMap.set(key, total);
        const label = effectiveGroupBy === "partida"
          ? line.partida
          : effectiveGroupBy === "family"
            ? line.family
            : effectiveGroupBy === "provider"
              ? line.provider_label
              : line.concept;
        const breakdownKey = `${normalizeCostText(label)}|${line.payment_status}|${line.currency}`;
        const row = breakdownMap.get(breakdownKey) || { label, currency: line.currency, status: line.payment_status, amount: 0, transactionIds: new Set<string>(), lineCount: 0 };
        row.amount += line.amount;
        row.transactionIds.add(line.transaction_id);
        row.lineCount += 1;
        breakdownMap.set(breakdownKey, row);
      }
    }

    const totals = [...totalsMap.values()].map((total) => ({
      status: total.status,
      currency: total.currency,
      amount: Math.round(total.amount * 100) / 100,
      transaction_count: total.transactionIds.size,
      line_item_count: total.lineCount,
    })).sort((left, right) => left.currency.localeCompare(right.currency) || left.status.localeCompare(right.status));
    const breakdownRows = [...breakdownMap.values()]
      .map((row) => ({
        label: row.label,
        status: row.status,
        currency: row.currency,
        amount: Math.round(row.amount * 100) / 100,
        transaction_count: row.transactionIds.size,
        line_item_count: row.lineCount,
      }))
      .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount));
    const truncated = breakdownRows.length > parsed.limit;
    const selectedBreakdown = breakdownRows.slice(0, parsed.limit);
    const primaryMatch = resolution.matches[0];
    const providerIdForUrl = primaryMatch?.kind === "provider" && !primaryMatch.id.includes("legacy:")
      ? primaryMatch.id.slice("provider:".length)
      : undefined;
    const evidenceLabel = primaryMatch?.label || (parsed.group_by === "provider" ? "Gasto por proveedor" : "Gasto acumulado");

    if (totals.length) {
      for (const total of totals) {
        const evidenceId = `cost:${projectId}:${compactCostText(evidenceLabel).slice(0, 45) || "all"}:${total.status}:${total.currency}`;
        evidence.push({
          id: evidenceId,
          type: "cost",
          label: `${project.nombre} · ${evidenceLabel} · ${total.status === "paid" ? "Pagado" : "Por pagar"}`,
          project_id: String(projectId),
          observed_value: `${formatCostAmount(total.amount, total.currency)} · ${total.transaction_count} transacciones · ${total.line_item_count} conceptos`,
          as_of: parsed.date_to,
          url: costEvidenceUrl({
            projectId: String(projectId),
            label: primaryMatch?.kind !== "provider" ? primaryMatch?.label : undefined,
            providerId: providerIdForUrl,
            scope: parsed.payment_scope,
            currency: total.currency,
            dateFrom: parsed.date_from,
            dateTo: parsed.date_to,
          }),
        });
      }
    } else {
      evidence.push({
        id: `cost:${projectId}:${compactCostText(evidenceLabel).slice(0, 45) || "all"}:empty`,
        type: "cost",
        label: `${project.nombre} · ${evidenceLabel}`,
        project_id: String(projectId),
        observed_value: "Sin pagos coincidentes en el periodo y estado consultados",
        as_of: parsed.date_to,
        url: costEvidenceUrl({
          projectId: String(projectId),
          label: primaryMatch?.kind !== "provider" ? primaryMatch?.label : undefined,
          providerId: providerIdForUrl,
          scope: parsed.payment_scope,
          dateFrom: parsed.date_from,
          dateTo: parsed.date_to,
        }),
      });
    }

    const hasQualityLimitations = quality.invalid_dates > 0 || quality.noncanonical_statuses > 0 ||
      quality.total_mismatches > 0 || quality.cross_project_partidas > 0 ||
      quality.missing_partidas > 0 || quality.unresolved_line_items > 0;
    answerStatuses.push(hasQualityLimitations || truncated ? "partial" : "answered");
    if (quality.invalid_dates) limitations.push(`${project.nombre}: ${quality.invalid_dates} transacciones con fecha inválida fueron excluidas.`);
    if (quality.noncanonical_statuses) limitations.push(`${project.nombre}: ${quality.noncanonical_statuses} transacciones tienen un estado de pago no reconocido.`);
    if (quality.total_mismatches) limitations.push(`${project.nombre}: ${quality.total_mismatches} transacciones no concilian con la suma de sus conceptos.`);
    if (quality.cross_project_partidas || quality.missing_partidas || quality.unresolved_line_items) {
      limitations.push(`${project.nombre}: existen conceptos sin clasificación confiable; ejecuta la auditoría de trazabilidad de costos.`);
    }

    projects.push({
      project_id: String(projectId),
      project_name: project.nombre,
      resolution,
      period: { date_from: parsed.date_from || null, date_to: parsed.date_to },
      payment_scope: parsed.payment_scope,
      totals,
      breakdown: selectedBreakdown,
      quality,
      truncated,
    });
  }

  return {
    data: { projects },
    evidence: evidence.slice(0, 30),
    statuses: [],
    answerStatuses,
    limitations: [...new Set(limitations)].slice(0, 8),
    truncated: projects.some((project: any) => project.truncated),
  };
}
