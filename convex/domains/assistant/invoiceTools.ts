/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import type { Doc } from "../../_generated/dataModel";
import { type AssistantEvidence } from "../../assistantTypes";
import { canonicalTransactionStatus } from "../../costRules";
import {
  allocateInvoiceAmount,
  normalizeInvoiceText,
  parseInvoiceIssuedDate,
  resolveInvoiceAggregateSearch,
} from "../../invoiceRules";
import { mapReadBatches } from "../../queryReads";
import {
  assertProjectAccess,
  invoiceToolArgsSchema,
  normalizeId,
  parseProjectDate,
  type AdminUser,
  type ToolResult,
} from "./helpers";

export async function executeInvoiceBreakdownTool(args: {
  ctx: { db: any };
  user: AdminUser;
  parsed: z.infer<typeof invoiceToolArgsSchema>;
  allowedProjectIds: Set<string>;
  allowedCategoryIds: Set<string>;
  allowedInvoiceIds: Set<string>;
  allowedProviderIds: Set<string>;
}): Promise<ToolResult> {
  const { ctx, user, parsed } = args;
  const projectIds = parsed.project_ids.map((rawId) => normalizeId(ctx, "desarrollos", rawId));
  if (projectIds.some((id) => !args.allowedProjectIds.has(String(id)))) {
    throw new Error("La herramienta intentó consultar un proyecto fuera del contexto validado");
  }
  const categoryIds = parsed.category_ids.map((rawId) => normalizeId(ctx, "invoice_cost_categories", rawId));
  const invoiceIds = parsed.invoice_ids.map((rawId) => normalizeId(ctx, "invoice_records", rawId));
  const providerIds = parsed.provider_ids.map((rawId) => normalizeId(ctx, "proveedores", rawId));
  if (categoryIds.some((id) => !args.allowedCategoryIds.has(String(id))) ||
      invoiceIds.some((id) => !args.allowedInvoiceIds.has(String(id))) ||
      providerIds.some((id) => !args.allowedProviderIds.has(String(id)))) {
    throw new Error("La herramienta intentó usar una referencia de factura no validada");
  }

  const requestedCategories = new Set(categoryIds.map(String));
  const requestedInvoices = new Set(invoiceIds.map(String));
  const requestedProviders = new Set(providerIds.map(String));
  const normalizedSearch = normalizeInvoiceText(parsed.search || "");
  const asksForMinorTools = normalizedSearch.includes("herramienta menor");
  const hasStructuredFilter = requestedCategories.size > 0 || requestedInvoices.size > 0 ||
    requestedProviders.size > 0 || parsed.asset_candidates_only || asksForMinorTools;
  const projectLabels: string[] = [];
  const groups = new Map<string, {
    label: string;
    projectId: string;
    projectName: string;
    currency: string;
    amount: number;
    invoiceIds: Set<string>;
    transactionIds: Set<string>;
    itemCount: number;
    negativeAdjustments: number;
    unresolvedAmount: number;
    filter: string;
  }>();
  const totals = new Map<string, { projectId: string; projectName: string; currency: string; amount: number }>();
  const limitations: string[] = [];
  let pendingReview = 0;
  let approvedInvoicesUsed = 0;
  let skippedWithoutAllocation = 0;
  let skippedWithoutItems = 0;
  let skippedWithoutWeights = 0;
  let skippedWithoutBasisDate = 0;
  let skippedPaymentComplements = 0;
  let invoiceItemsRead = 0;
  let invoiceAllocationsRead = 0;

  for (const projectId of projectIds) {
    const project = await assertProjectAccess(ctx, user, projectId);
    projectLabels.push(project.nombre);
    const approved = await ctx.db
      .query("invoice_records")
      .withIndex("by_project_status", (q: any) => q.eq("proyecto", projectId).eq("status", "approved"))
      .take(201) as Doc<"invoice_records">[];
    const pending = await ctx.db
      .query("invoice_records")
      .withIndex("by_project_status", (q: any) => q.eq("proyecto", projectId).eq("status", "review_required"))
      .take(201) as Doc<"invoice_records">[];
    pendingReview += pending.length;
    if (approved.length > 200 || pending.length > 200) {
      return {
        data: { projects: projectIds.map(String), approved_invoice_limit: 200 },
        evidence: [],
        statuses: [],
        answerStatuses: ["insufficient_data"],
        limitations: [`${project.nombre}: el volumen de facturas supera el límite seguro; no se devolvió un total parcial.`],
        truncated: true,
      };
    }

    for (const invoice of approved) {
      if (!invoice.active_run_id) continue;
      if (requestedInvoices.size && !requestedInvoices.has(String(invoice._id))) continue;
      if (requestedProviders.size && (!invoice.provider_id || !requestedProviders.has(String(invoice.provider_id)))) continue;
      if (invoice.invoice_type === "payment_complement") {
        skippedPaymentComplements += 1;
        continue;
      }
      const invoiceDate = parseInvoiceIssuedDate(invoice.issued_at);
      if (parsed.date_basis === "invoice" && !invoiceDate) {
        skippedWithoutBasisDate += 1;
        continue;
      }
      if (parsed.date_basis === "invoice" && invoiceDate &&
          (invoiceDate > parsed.date_to || (parsed.date_from && invoiceDate < parsed.date_from))) {
        continue;
      }
      const [items, allocations, provider] = await Promise.all([
        ctx.db.query("invoice_items").withIndex("by_run", (q: any) => q.eq("run_id", invoice.active_run_id!)).collect() as Promise<Doc<"invoice_items">[]>,
        ctx.db.query("invoice_allocations").withIndex("by_run", (q: any) => q.eq("run_id", invoice.active_run_id!)).collect() as Promise<Doc<"invoice_allocations">[]>,
        invoice.provider_id ? ctx.db.get(invoice.provider_id) as Promise<Doc<"proveedores"> | null> : Promise.resolve(null),
      ]);
      invoiceItemsRead += items.length;
      invoiceAllocationsRead += allocations.length;
      if (invoiceItemsRead > 2_000 || invoiceAllocationsRead > 1_000) {
        return {
          data: { projects: projectIds.map(String), item_limit: 2_000, allocation_limit: 1_000 },
          evidence: [],
          statuses: [],
          answerStatuses: ["insufficient_data"],
          limitations: ["El volumen de conceptos aprobados supera el límite seguro; no se devolvió un total parcial."],
          truncated: true,
        };
      }
      const categoryIds = [...new Set(items.flatMap((item) => item.category_id ? [item.category_id] : []))];
      const allocTxIds = [...new Set(allocations.map((allocation) => allocation.transaction_id))];
      const [allCategoryDocs, allocTxDocs] = await Promise.all([
        mapReadBatches(categoryIds, (id): Promise<Doc<"invoice_cost_categories"> | null> => ctx.db.get(id)),
        mapReadBatches(allocTxIds, (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id)),
      ]);
      const categoryById = new Map(allCategoryDocs.filter(Boolean).map((category) => [String(category!._id), category!]));
      const allocTxById = new Map(allocTxDocs.filter(Boolean).map((tx) => [String(tx!._id), tx!]));
      const minorToolCodes = new Set(["machinery_equipment", "power_tools", "hand_tools", "cutting_abrasives", "drilling_accessories", "consumables_parts", "rental", "repair_maintenance"]);
      const itemMatchesFilters = (item: Doc<"invoice_items">) => {
        if (requestedCategories.size && (!item.category_id || !requestedCategories.has(String(item.category_id)))) return false;
        if (parsed.asset_candidates_only && !item.asset_candidate) return false;
        if (asksForMinorTools) {
          const code = item.category_id ? categoryById.get(String(item.category_id))?.code : undefined;
          return Boolean(code && minorToolCodes.has(code));
        }
        return true;
      };
      if (!items.some(itemMatchesFilters)) {
        skippedWithoutItems += 1;
        continue;
      }
      let invoiceUsed = false;
      for (const allocation of allocations) {
        const transaction = allocTxById.get(String(allocation.transaction_id)) ?? null;
        if (!transaction || transaction.proyecto !== projectId || canonicalTransactionStatus(transaction.status) !== "paid") continue;
        const transactionDate = parseProjectDate(transaction.fecha);
        const basisDate = parsed.date_basis === "invoice" ? invoiceDate : transactionDate;
        if (!basisDate) {
          skippedWithoutBasisDate += 1;
          continue;
        }
        if (basisDate > parsed.date_to || (parsed.date_from && basisDate < parsed.date_from)) continue;
        const weightedItems = items.map((item) => ({
          item,
          weight: Math.abs(item.gross_amount ?? item.net_amount ?? 0),
        }));
        if (!weightedItems.some((row) => row.weight > 0)) {
          skippedWithoutWeights += 1;
          continue;
        }
        const amounts = allocateInvoiceAmount(allocation.amount, weightedItems);
        for (let index = 0; index < weightedItems.length; index += 1) {
          const item = weightedItems[index].item;
          if (!itemMatchesFilters(item)) continue;
          const amount = amounts[index] || 0;
          const category = item.category_id ? categoryById.get(String(item.category_id)) : undefined;
          let label = category?.label || "Sin clasificar";
          let filter = category?.code || "unresolved";
          if (parsed.group_by === "item") {
            label = item.canonical_label;
            filter = item.canonical_label;
          } else if (parsed.group_by === "provider") {
            label = provider?.razon_social || invoice.issuer_name || "Proveedor no identificado";
            filter = invoice.provider_id ? String(invoice.provider_id) : label;
          } else if (parsed.group_by === "month") {
            label = basisDate.slice(0, 7);
            filter = label;
          } else if (parsed.group_by === "project") {
            label = project.nombre;
            filter = String(projectId);
          }
          const key = `${projectId}:${allocation.currency}:${parsed.group_by}:${normalizeInvoiceText(label)}`;
          const group = groups.get(key) || {
            label,
            projectId: String(projectId),
            projectName: project.nombre,
            currency: allocation.currency,
            amount: 0,
            invoiceIds: new Set<string>(),
            transactionIds: new Set<string>(),
            itemCount: 0,
            negativeAdjustments: 0,
            unresolvedAmount: 0,
            filter,
          };
          group.amount += amount;
          group.invoiceIds.add(String(invoice._id));
          group.transactionIds.add(String(transaction._id));
          group.itemCount += 1;
          if (amount < 0) group.negativeAdjustments += amount;
          if (item.classification_status === "unresolved") group.unresolvedAmount += amount;
          groups.set(key, group);
        }
        invoiceUsed = true;
      }
      if (invoiceUsed) approvedInvoicesUsed += 1;
      else skippedWithoutAllocation += 1;
    }
  }

  let rows = [...groups.values()];
  if (!hasStructuredFilter && parsed.search) {
    const resolution = resolveInvoiceAggregateSearch(
      parsed.search,
      rows.map((row) => row.label),
      projectLabels,
    );
    if (resolution.status === "matched") {
      const matchingIndexes = new Set(resolution.matching_indexes);
      rows = rows.filter((_, index) => matchingIndexes.has(index));
    } else if (resolution.status === "not_found") {
      rows = [];
      limitations.push(`No existe una coincidencia inequívoca para “${resolution.search_tokens.join(" ")}” entre los conceptos de facturas aprobadas.`);
    }
  }
  rows.forEach((row) => {
    const key = `${row.projectId}:${row.currency}`;
    const current = totals.get(key);
    totals.set(key, {
      projectId: row.projectId,
      projectName: row.projectName,
      currency: row.currency,
      amount: (current?.amount || 0) + row.amount,
    });
  });
  rows.sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount) || left.label.localeCompare(right.label, "es"));
  const selected = rows.slice(0, parsed.limit);
  const evidencePeriodParams = parsed.date_basis === "invoice"
    ? `&fecha_factura_hasta=${parsed.date_to}${parsed.date_from ? `&fecha_factura_desde=${parsed.date_from}` : ""}`
    : `&hasta=${parsed.date_to}${parsed.date_from ? `&desde=${parsed.date_from}` : ""}`;
  const totalEvidence = [...totals.values()].map((total): AssistantEvidence => ({
    id: `invoice-total:${total.projectId}:${total.currency}:${parsed.date_basis}:${parsed.date_to}`,
    type: "invoice",
    label: `${total.projectName} · Total de facturas aprobadas y pagadas (${total.currency})`,
    project_id: total.projectId,
    observed_value: `${total.amount.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${total.currency}`,
    as_of: parsed.date_to,
    url: `/proyecto/${total.projectId}/transacciones?status=Pagado&moneda=${total.currency}${evidencePeriodParams}`,
  }));
  const rowEvidence = selected.map((row, index): AssistantEvidence => ({
    id: `invoice-aggregate:${index + 1}:${row.projectId}:${row.currency}:${parsed.date_basis}:${parsed.date_to}`,
    type: "invoice",
    label: `${row.projectName} · ${row.label}`,
    project_id: row.projectId,
    observed_value: `${row.amount.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${row.currency} · ${row.invoiceIds.size} factura(s) aprobada(s)`,
    as_of: parsed.date_to,
    url: `/proyecto/${row.projectId}/transacciones?categoria_factura=${encodeURIComponent(row.filter)}&status=Pagado&moneda=${row.currency}${evidencePeriodParams}`,
  }));
  const breakdown = selected.map((row, index) => ({
    label: row.label,
    project_id: row.projectId,
    currency: row.currency,
    amount: Number(row.amount.toFixed(2)),
    invoice_count: row.invoiceIds.size,
    transaction_count: row.transactionIds.size,
    allocated_item_count: row.itemCount,
    negative_adjustments: Number(row.negativeAdjustments.toFixed(2)),
    unresolved_amount: Number(row.unresolvedAmount.toFixed(2)),
    evidence_ids: [rowEvidence[index].id],
  }));
  if (pendingReview) limitations.push(`${pendingReview} factura(s) están pendientes de revisión y fueron excluidas.`);
  if (skippedWithoutAllocation) limitations.push(`${skippedWithoutAllocation} factura(s) aprobadas no tuvieron una asignación pagada dentro del periodo.`);
  if (skippedWithoutItems) limitations.push(`${skippedWithoutItems} factura(s) no aportaron conceptos compatibles con los filtros.`);
  if (skippedWithoutWeights) limitations.push(`${skippedWithoutWeights} asignación(es) se excluyeron porque sus conceptos no contienen importes verificables para prorratear.`);
  if (skippedWithoutBasisDate) limitations.push(`${skippedWithoutBasisDate} registro(s) se excluyeron porque no tienen una fecha válida para el criterio ${parsed.date_basis === "invoice" ? "de emisión" : "de pago"}.`);
  if (skippedPaymentComplements) limitations.push(`${skippedPaymentComplements} complemento(s) de pago se excluyeron porque no representan gasto adicional.`);
  if (!breakdown.length) limitations.push("No existen conceptos de factura aprobados y pagados que coincidan con la consulta.");
  return {
    data: {
      payment_scope: "paid",
      asset_candidates_only: parsed.asset_candidates_only,
      date_from: parsed.date_from,
      date_to: parsed.date_to,
      date_basis: parsed.date_basis,
      group_by: parsed.group_by,
      totals_by_currency: [...totals.values()].map((total) => ({
        project_id: total.projectId,
        currency: total.currency,
        amount: Number(total.amount.toFixed(2)),
        evidence_ids: [`invoice-total:${total.projectId}:${total.currency}:${parsed.date_basis}:${parsed.date_to}`],
      })),
      breakdown,
      coverage: { approved_invoices_used: approvedInvoicesUsed, pending_review_excluded: pendingReview },
      truncated: rows.length > parsed.limit,
    },
    evidence: [...totalEvidence, ...rowEvidence].slice(0, 30),
    statuses: [],
    answerStatuses: [breakdown.length ? (pendingReview ? "partial" : "answered") : "insufficient_data"],
    limitations,
    truncated: rows.length > parsed.limit,
  };
}
