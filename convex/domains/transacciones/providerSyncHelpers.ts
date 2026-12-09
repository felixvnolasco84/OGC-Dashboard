import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { assertAdmin } from "../../permissions";
import {
  buildProviderMatchIndex,
  classifyTransactionProviderMatch,
  normalizeProviderName,
} from "../../providerUtils";
import { classifyProjectMatch, type ProjectMatchMode } from "../../projectMatchUtils";

export const PROVIDER_SYNC_PAGE_SIZE = 100;

export const PROVIDER_EXCEL_PREVIEW_BATCH_SIZE = 500;

export const PROVIDER_EXCEL_SYNC_BATCH_SIZE = 100;

export const PROVIDER_EXCEL_DATE_TOLERANCE_DAYS = 1;

export const PROVIDER_EXCEL_AMOUNT_TOLERANCE_CENTS = 1;

export const providerExcelCandidateValidator = v.object({
  source_key: v.string(),
  project_name: v.string(),
  amount_total: v.number(),
  date: v.string(),
  provider_name: v.string(),
  invoice: v.string(),
  payment_type: v.string(),
  currency: v.string(),
  source_rows: v.array(v.number()),
  transaction_ids: v.optional(v.array(v.id("transacciones"))),
});

export type ProviderExcelCandidate = {
  source_key: string;
  project_name: string;
  amount_total: number;
  date: string;
  provider_name: string;
  invoice: string;
  payment_type: string;
  currency: string;
  source_rows: number[];
  transaction_ids?: Id<"transacciones">[];
};

export type ProviderExcelStatus =
  | "ready_existing_provider"
  | "ready_new_provider"
  | "already_assigned"
  | "transaction_not_found"
  | "transaction_conflict"
  | "project_not_found"
  | "project_conflict"
  | "project_mismatch"
  | "provider_archived"
  | "provider_conflict";

export type ProviderExcelResolution = {
  candidate: ProviderExcelCandidate;
  status: ProviderExcelStatus;
  transactions?: Doc<"transacciones">[];
  provider?: Doc<"proveedores">;
  matchedProviderName?: string;
  candidateCount?: number;
  matchMode?: "exact" | "historical_tolerance";
  matchedProjectName?: string;
  projectMatchMode?: ProjectMatchMode;
  matchedTransactionDate?: string;
  matchedTransactionAmount?: number;
};

export function emptyProviderExcelCounts() {
  return {
    scanned: 0,
    ready_existing_provider: 0,
    ready_new_provider: 0,
    already_assigned: 0,
    transaction_not_found: 0,
    transaction_conflict: 0,
    project_not_found: 0,
    project_conflict: 0,
    project_mismatch: 0,
    provider_archived: 0,
    provider_conflict: 0,
    updated: 0,
    providers_created: 0,
  };
}

export function normalizeProviderExcelDate(value: string) {
  const trimmed = value.trim();
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (match) {
    return `${match[3].padStart(2, "0")}/${match[2].padStart(2, "0")}/${match[1]}`;
  }
  match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (match) {
    return `${match[1].padStart(2, "0")}/${match[2].padStart(2, "0")}/${match[3]}`;
  }
  return trimmed;
}

export function providerExcelTransactionKey(input: {
  invoice?: string;
  date: string;
  amount: number;
  paymentType: string;
  currency: string;
}) {
  return [
    normalizeProviderName(input.invoice || ""),
    normalizeProviderExcelDate(input.date),
    Math.round(input.amount * 100),
    normalizeProviderName(input.paymentType),
    normalizeProviderName(input.currency),
  ].join("|");
}

export function providerExcelTransactionKeyWithoutDate(input: {
  invoice?: string;
  paymentType: string;
  currency: string;
}) {
  return [
    normalizeProviderName(input.invoice || ""),
    normalizeProviderName(input.paymentType),
    normalizeProviderName(input.currency),
  ].join("|");
}

export function providerExcelDateTimestamp(value: string) {
  const normalized = normalizeProviderExcelDate(value);
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(normalized);
  if (!match) return null;
  return Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
}

export function isWithinProviderExcelDateTolerance(left: string, right: string) {
  const leftTimestamp = providerExcelDateTimestamp(left);
  const rightTimestamp = providerExcelDateTimestamp(right);
  if (leftTimestamp === null || rightTimestamp === null) return false;
  return Math.abs(leftTimestamp - rightTimestamp) <=
    PROVIDER_EXCEL_DATE_TOLERANCE_DAYS * 86_400_000;
}

export function providerExcelTransactionMatchMode(
  candidate: ProviderExcelCandidate,
  transaction: Doc<"transacciones">,
): ProviderExcelResolution["matchMode"] | null {
  const exactCandidateKey = providerExcelTransactionKey({
    invoice: candidate.invoice,
    date: candidate.date,
    amount: candidate.amount_total,
    paymentType: candidate.payment_type,
    currency: candidate.currency,
  });
  const exactTransactionKey = providerExcelTransactionKey({
    invoice: transaction.factura,
    date: transaction.fecha,
    amount: transaction.monto_total,
    paymentType: transaction.tipo_pago,
    currency: transaction.moneda,
  });
  if (exactCandidateKey === exactTransactionKey) return "exact";

  const candidateWithoutDate = providerExcelTransactionKeyWithoutDate({
    invoice: candidate.invoice,
    paymentType: candidate.payment_type,
    currency: candidate.currency,
  });
  const transactionWithoutDate = providerExcelTransactionKeyWithoutDate({
    invoice: transaction.factura,
    paymentType: transaction.tipo_pago,
    currency: transaction.moneda,
  });
  return candidateWithoutDate === transactionWithoutDate &&
    isWithinProviderExcelDateTolerance(candidate.date, transaction.fecha) &&
    Math.abs(
      Math.round(candidate.amount_total * 100) -
      Math.round(transaction.monto_total * 100)
    ) <= PROVIDER_EXCEL_AMOUNT_TOLERANCE_CENTS
    ? "historical_tolerance"
    : null;
}

export function assertProviderExcelCandidates(
  candidates: ProviderExcelCandidate[],
  maxBatchSize: number,
) {
  if (!candidates.length) throw new Error("El archivo no contiene transacciones para revisar.");
  if (candidates.length > maxBatchSize) {
    throw new Error(`Cada lote puede contener hasta ${maxBatchSize} transacciones.`);
  }
  const sourceKeys = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate.source_key.trim() || sourceKeys.has(candidate.source_key)) {
      throw new Error("El lote contiene una clave de transacción vacía o duplicada.");
    }
    sourceKeys.add(candidate.source_key);
    if (
      !candidate.project_name.trim() ||
      !candidate.provider_name.trim() ||
      !candidate.invoice.trim() ||
      !candidate.payment_type.trim() ||
      !candidate.currency.trim()
    ) {
      throw new Error("El lote contiene una transacción con datos obligatorios vacíos.");
    }
    if (!Number.isFinite(candidate.amount_total) || candidate.amount_total <= 0) {
      throw new Error("El lote contiene un monto inválido.");
    }
    if (
      candidate.transaction_ids &&
      new Set(candidate.transaction_ids).size !== candidate.transaction_ids.length
    ) {
      throw new Error("El lote contiene identificadores de transacción duplicados.");
    }
  }
}

export async function resolveProviderExcelCandidates(
  ctx: QueryCtx | MutationCtx,
  scopeProjectId: Id<"desarrollos"> | undefined,
  candidates: ProviderExcelCandidate[],
  maxBatchSize: number,
) {
  assertProviderExcelCandidates(candidates, maxBatchSize);
  const [projects, providers] = await Promise.all([
    ctx.db.query("desarrollos").collect(),
    ctx.db.query("proveedores").collect(),
  ]);
  const scopedProject = scopeProjectId
    ? projects.find((project) => project._id === scopeProjectId)
    : undefined;
  if (scopeProjectId && !scopedProject) throw new Error("El proyecto seleccionado ya no existe.");

  const providersByName = buildProviderMatchIndex(providers);
  const transactionsByProject = new Map<string, {
    exact: Map<string, Doc<"transacciones">[]>;
    withoutDate: Map<string, Doc<"transacciones">[]>;
  }>();

  const getTransactions = async (projectId: Id<"desarrollos">) => {
    const cached = transactionsByProject.get(projectId);
    if (cached) return cached;
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", projectId))
      .collect();
    const exact = new Map<string, Doc<"transacciones">[]>();
    const withoutDate = new Map<string, Doc<"transacciones">[]>();
    for (const transaction of transactions) {
      const exactKey = providerExcelTransactionKey({
        invoice: transaction.factura,
        date: transaction.fecha,
        amount: transaction.monto_total,
        paymentType: transaction.tipo_pago,
        currency: transaction.moneda,
      });
      exact.set(exactKey, [...(exact.get(exactKey) || []), transaction]);
      const withoutDateKey = providerExcelTransactionKeyWithoutDate({
        invoice: transaction.factura,
        paymentType: transaction.tipo_pago,
        currency: transaction.moneda,
      });
      withoutDate.set(withoutDateKey, [
        ...(withoutDate.get(withoutDateKey) || []),
        transaction,
      ]);
    }
    const indexed = { exact, withoutDate };
    transactionsByProject.set(projectId, indexed);
    return indexed;
  };

  const resolutions: ProviderExcelResolution[] = [];
  for (const candidate of candidates) {
    let project: Doc<"desarrollos"> | undefined;
    let projectMatchMode: ProjectMatchMode | undefined;
    if (scopedProject) {
      const projectMatch = classifyProjectMatch(candidate.project_name, [scopedProject]);
      if (projectMatch.status !== "matched") {
        resolutions.push({ candidate, status: "project_mismatch" });
        continue;
      }
      project = scopedProject;
      projectMatchMode = projectMatch.mode;
    } else {
      const projectMatch = classifyProjectMatch(candidate.project_name, projects);
      if (projectMatch.status === "unmatched") {
        resolutions.push({ candidate, status: "project_not_found" });
        continue;
      }
      if (projectMatch.status === "conflict") {
        resolutions.push({
          candidate,
          status: "project_conflict",
          candidateCount: projectMatch.matches.length,
        });
        continue;
      }
      project = projectMatch.project;
      projectMatchMode = projectMatch.mode;
    }
    if (!project) {
      resolutions.push({ candidate, status: "project_not_found" });
      continue;
    }
    const projectDetails = {
      matchedProjectName: project.nombre,
      projectMatchMode,
    };

    let transactionMatches: Doc<"transacciones">[] = [];
    let matchMode: ProviderExcelResolution["matchMode"] = "exact";
    if (candidate.transaction_ids?.length) {
      const referencedTransactions = await Promise.all(
        candidate.transaction_ids.map((transactionId) => ctx.db.get(transactionId)),
      );
      const referencedModes = referencedTransactions.map((transaction) =>
        transaction && transaction.proyecto === project._id
          ? providerExcelTransactionMatchMode(candidate, transaction)
          : null
      );
      if (referencedTransactions.every(Boolean) && referencedModes.every(Boolean)) {
        transactionMatches = referencedTransactions as Doc<"transacciones">[];
        matchMode = referencedModes.includes("historical_tolerance")
          ? "historical_tolerance"
          : "exact";
      }
    }

    if (!transactionMatches.length) {
      const transactionKey = providerExcelTransactionKey({
        invoice: candidate.invoice,
        date: candidate.date,
        amount: candidate.amount_total,
        paymentType: candidate.payment_type,
        currency: candidate.currency,
      });
      const transactionIndexes = await getTransactions(project._id);
      transactionMatches = transactionIndexes.exact.get(transactionKey) || [];
      matchMode = "exact";
      if (!transactionMatches.length) {
        const withoutDateKey = providerExcelTransactionKeyWithoutDate({
          invoice: candidate.invoice,
          paymentType: candidate.payment_type,
          currency: candidate.currency,
        });
        transactionMatches = (transactionIndexes.withoutDate.get(withoutDateKey) || [])
          .filter((transaction) =>
            providerExcelTransactionMatchMode(candidate, transaction) === "historical_tolerance"
          );
        matchMode = "historical_tolerance";
      }
    }
    if (!transactionMatches.length) {
      resolutions.push({ candidate, ...projectDetails, status: "transaction_not_found" });
      continue;
    }
    const firstTransaction = transactionMatches[0];
    const areExactDuplicates = transactionMatches.every((transaction) =>
      normalizeProviderExcelDate(transaction.fecha) ===
        normalizeProviderExcelDate(firstTransaction.fecha) &&
      Math.round(transaction.monto_total * 100) ===
        Math.round(firstTransaction.monto_total * 100)
    );
    const assignedTransactions = transactionMatches.filter(
      (transaction) => Boolean(transaction.proveedor_id)
    );
    if (
      transactionMatches.length > 1 &&
      (!areExactDuplicates ||
        (assignedTransactions.length > 0 &&
          assignedTransactions.length < transactionMatches.length))
    ) {
      resolutions.push({
        candidate,
        ...projectDetails,
        status: "transaction_conflict",
        candidateCount: transactionMatches.length,
        matchMode,
      });
      continue;
    }
    if (assignedTransactions.length === transactionMatches.length) {
      resolutions.push({
        candidate,
        ...projectDetails,
        status: "already_assigned",
        transactions: transactionMatches,
        matchMode,
        matchedTransactionDate: firstTransaction.fecha,
        matchedTransactionAmount: firstTransaction.monto_total,
        candidateCount: transactionMatches.length,
      });
      continue;
    }

    const providerMatch = classifyTransactionProviderMatch(
      candidate.provider_name,
      undefined,
      providersByName,
    );
    if (providerMatch.status === "archived") {
      resolutions.push({
        candidate,
        ...projectDetails,
        status: "provider_archived",
        transactions: transactionMatches,
        candidateCount: providerMatch.matches.length,
        matchMode,
        matchedTransactionDate: firstTransaction.fecha,
        matchedTransactionAmount: firstTransaction.monto_total,
      });
      continue;
    }
    if (providerMatch.status === "conflict") {
      resolutions.push({
        candidate,
        ...projectDetails,
        status: "provider_conflict",
        transactions: transactionMatches,
        candidateCount: providerMatch.matches.length,
        matchMode,
        matchedTransactionDate: firstTransaction.fecha,
        matchedTransactionAmount: firstTransaction.monto_total,
      });
      continue;
    }
    if (providerMatch.status === "matched" && providerMatch.provider) {
      resolutions.push({
        candidate,
        ...projectDetails,
        status: "ready_existing_provider",
        transactions: transactionMatches,
        provider: providerMatch.provider,
        matchedProviderName: providerMatch.provider.razon_social,
        matchMode,
        matchedTransactionDate: firstTransaction.fecha,
        matchedTransactionAmount: firstTransaction.monto_total,
        candidateCount: transactionMatches.length,
      });
      continue;
    }
    resolutions.push({
      candidate,
      ...projectDetails,
      status: "ready_new_provider",
      transactions: transactionMatches,
      matchMode,
      matchedTransactionDate: firstTransaction.fecha,
      matchedTransactionAmount: firstTransaction.monto_total,
      candidateCount: transactionMatches.length,
    });
  }
  return resolutions;
}

export function summarizeProviderExcelResolutions(resolutions: ProviderExcelResolution[]) {
  const counts = emptyProviderExcelCounts();
  counts.scanned = resolutions.length;
  for (const resolution of resolutions) counts[resolution.status] += 1;
  return {
    counts,
    rows: resolutions.map((resolution) => ({
      ...resolution.candidate,
      status: resolution.status,
      transaction_id: resolution.transactions?.[0]?._id,
      transaction_ids: resolution.transactions?.map((transaction) => transaction._id),
      matched_transaction_count: resolution.transactions?.length,
      matched_provider_name: resolution.matchedProviderName,
      matched_project_name: resolution.matchedProjectName,
      project_match_mode: resolution.projectMatchMode,
      candidate_count: resolution.candidateCount,
      match_mode: resolution.matchMode,
      matched_transaction_date: resolution.matchedTransactionDate,
      matched_transaction_amount: resolution.matchedTransactionAmount,
    })),
  };
}

export type ProviderSyncStatus =
  | "matched"
  | "unmatched"
  | "archived"
  | "conflict"
  | "missing_name"
  | "already_assigned";

export type ProviderSyncRow = {
  status: ProviderSyncStatus;
  providerName: string;
  normalizedName: string;
  providerId?: Id<"proveedores">;
  matchedProviderName?: string;
  candidateNames: string[];
};

export function emptyProviderSyncCounts() {
  return {
    scanned: 0,
    matched: 0,
    unmatched: 0,
    archived: 0,
    conflict: 0,
    missing_name: 0,
    already_assigned: 0,
    updated: 0,
  };
}

export function classifyTransactionProvider(
  transaction: Doc<"transacciones">,
  providersByName: ReadonlyMap<string, readonly Doc<"proveedores">[]>,
): ProviderSyncRow {
  const providerName = transaction.proveedor?.trim() || "";
  const match = classifyTransactionProviderMatch(
    providerName,
    transaction.proveedor_id,
    providersByName,
  );
  return {
    status: match.status,
    providerName: providerName || "Sin nombre de proveedor",
    normalizedName: match.normalized,
    providerId: transaction.proveedor_id || match.provider?._id,
    matchedProviderName: match.provider?.razon_social,
    candidateNames: match.matches.map((provider) => provider.razon_social),
  };
}

export function groupProviderSyncRows(rows: ProviderSyncRow[]) {
  const groups = new Map<string, ProviderSyncRow & { transaction_count: number }>();
  for (const row of rows) {
    const key = [row.status, row.normalizedName, row.providerId || ""].join("|");
    const current = groups.get(key);
    if (current) {
      current.transaction_count += 1;
      continue;
    }
    groups.set(key, { ...row, transaction_count: 1 });
  }
  return [...groups.values()].map((group) => ({
    status: group.status,
    provider_name: group.providerName,
    normalized_name: group.normalizedName,
    provider_id: group.providerId,
    matched_provider_name: group.matchedProviderName,
    candidate_names: group.candidateNames,
    transaction_count: group.transaction_count,
  }));
}

export async function assertProviderSyncScope(
  ctx: QueryCtx | MutationCtx,
  projectId?: Id<"desarrollos">,
) {
  await assertAdmin(ctx);
  if (projectId && !(await ctx.db.get(projectId))) {
    throw new Error("El proyecto seleccionado ya no existe.");
  }
}

export async function getProviderSyncPage(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"desarrollos"> | undefined,
  cursor: string | null,
) {
  const paginationOpts = { cursor, numItems: PROVIDER_SYNC_PAGE_SIZE };
  return projectId
    ? await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", projectId))
        .order("asc")
        .paginate(paginationOpts)
    : await ctx.db
        .query("transacciones")
        .order("asc")
        .paginate(paginationOpts);
}
