import { query, mutation as rawMutation } from "./workspaceServer";
import { mutation } from "./functions";
import {
  getAllHandler,
  getAllWithMetricsHandler,
  getPnlSummaryDef,
  getPnlSummaryScopeDef,
  getPnlProjectSummaryDef,
  getProfitabilitySummaryDef,
  getProfitabilityProjectSummaryDef,
  getByIdDef,
} from "./domains/desarrollos/pnlQueries";
import { getControlSummaryDef, getControlSummaryScopeDef, getControlProjectSummaryDef } from "./domains/desarrollos/controlSummaryQuery";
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
export const getPnlSummaryScope = query(getPnlSummaryScopeDef);
export const getPnlProjectSummary = query(getPnlProjectSummaryDef);
export const getProfitabilitySummary = query(getProfitabilitySummaryDef);
export const getProfitabilityProjectSummary = query(getProfitabilityProjectSummaryDef);
export const getControlSummary = query(getControlSummaryDef);
export const getControlSummaryScope = query(getControlSummaryScopeDef);
export const getControlProjectSummary = query(getControlProjectSummaryDef);
export const getById = query(getByIdDef);
export const create = mutation(createDef);
export const previewFeeImpact = query(previewFeeImpactDef);
export const update = rawMutation(updateDef);
export const deleteProject = rawMutation(deleteProjectDef);
export const recalculateHonorariosMonto = mutation(recalculateHonorariosMontoDef);
export const recalculateAllHonorariosMonto = mutation(recalculateAllHonorariosMontoDef);
export const debugHonorariosPartida = query(debugHonorariosPartidaDef);
