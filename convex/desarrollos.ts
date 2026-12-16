import { query, mutation as rawMutation } from "./_generated/server";
import { mutation } from "./functions";
import {
  getAllHandler,
  getAllWithMetricsHandler,
  getPnlSummaryDef,
  getProfitabilitySummaryDef,
  getByIdDef,
} from "./domains/desarrollos/pnlQueries";
import { getControlSummaryDef } from "./domains/desarrollos/controlSummaryQuery";
import {
  createDef,
  previewFeeImpactDef,
  updateDef,
  deleteProjectDef,
  recalculateHonorariosMontoDef,
  recalculateAllHonorariosMontoDef,
  debugHonorariosPartidaDef,
} from "./domains/desarrollos/mutations";

export { summarizeProjectPaymentRecords } from "./domains/desarrollos/pnlHelpers";
export { createBudgetProjectRecord } from "./domains/desarrollos/mutations";

export const getAll = query(getAllHandler);
export const getAllWithMetrics = query(getAllWithMetricsHandler);
export const getPnlSummary = query(getPnlSummaryDef);
export const getProfitabilitySummary = query(getProfitabilitySummaryDef);
export const getControlSummary = query(getControlSummaryDef);
export const getById = query(getByIdDef);
export const create = mutation(createDef);
export const previewFeeImpact = query(previewFeeImpactDef);
export const update = rawMutation(updateDef);
export const deleteProject = rawMutation(deleteProjectDef);
export const recalculateHonorariosMonto = mutation(recalculateHonorariosMontoDef);
export const recalculateAllHonorariosMonto = mutation(recalculateAllHonorariosMontoDef);
export const debugHonorariosPartida = query(debugHonorariosPartidaDef);
