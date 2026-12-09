import { query } from "./_generated/server";
import { mutation } from "./functions";
import {
  getSchedulesByProyectoDef,
  getScheduleByPartidaDef,
  upsertScheduleDef,
  upsertFamiliaScheduleDef,
  getPonderacionesByProyectoDef,
  getPonderacionesByParentDef,
  upsertPonderacionDef,
  getAvanceRealByProyectoDef,
  getAvanceRealByPartidaDef,
  upsertAvanceRealDef,
  addFamiliaDef,
  addSubPartidaDef,
  updateDetalleAvanceDef,
  getAvanceHistorialByProyectoDef,
  getAvanceHistorialByProyectoPaginatedDef,
  updateSchedulePesoDef,
  updateDetallePesoDef,
  updateDetalleScheduleDef,
  getDetallesByProyectoDef,
  getDetallesByProgramaObraDef,
  previewExcelImportDef,
} from "./domains/programaObra/schedules";
import { bulkUpsertFromExcelDef } from "./domains/programaObra/excelImport";
import {
  getComentarioContextDef,
  getComentariosByProyectoDef,
  getComentariosByProyectoPaginatedDef,
  addComentarioDef,
  updateComentarioDef,
  deleteComentarioDef,
} from "./domains/programaObra/comments";
import {
  getMilestoneDashboardDef,
  getMilestoneDetailDef,
  setMilestoneLinkDecisionDef,
  distributePaymentByPonderacionDef,
} from "./domains/programaObra/milestones";

export { previewWeightChange } from "./programaObraWeight";
export {
  getExecutionProgram, initializeExecutionProgram, configureExecutionProgram, setExecutionPermission,
  createExecutionFront, configureExecutionActivity, splitExecutionActivity,
  upsertExecutionDependency, removeExecutionDependency, upsertExecutionRequirement, resolveExecutionRequirement,
  removeExecutionRequirement, getExecutionSources, getExecutionHistory,
  updateExecutionProgress, requestExecutionException, decideExecutionException, acceptExecutionActivity,
  previewExecutionReschedule, applyExecutionReschedule, archiveExecutionActivity,
} from "./programaObraExecution";

export const getSchedulesByProyecto = query(getSchedulesByProyectoDef);
export const getScheduleByPartida = query(getScheduleByPartidaDef);
export const upsertSchedule = mutation(upsertScheduleDef);
export const upsertFamiliaSchedule = mutation(upsertFamiliaScheduleDef);
export const getPonderacionesByProyecto = query(getPonderacionesByProyectoDef);
export const getPonderacionesByParent = query(getPonderacionesByParentDef);
export const upsertPonderacion = mutation(upsertPonderacionDef);
export const getAvanceRealByProyecto = query(getAvanceRealByProyectoDef);
export const getAvanceRealByPartida = query(getAvanceRealByPartidaDef);
export const upsertAvanceReal = mutation(upsertAvanceRealDef);
export const addFamilia = mutation(addFamiliaDef);
export const addSubPartida = mutation(addSubPartidaDef);
export const updateDetalleAvance = mutation(updateDetalleAvanceDef);
export const getAvanceHistorialByProyecto = query(getAvanceHistorialByProyectoDef);
export const getAvanceHistorialByProyectoPaginated = query(getAvanceHistorialByProyectoPaginatedDef);
export const updateSchedulePeso = mutation(updateSchedulePesoDef);
export const updateDetallePeso = mutation(updateDetallePesoDef);
export const updateDetalleSchedule = mutation(updateDetalleScheduleDef);
export const getDetallesByProyecto = query(getDetallesByProyectoDef);
export const getDetallesByProgramaObra = query(getDetallesByProgramaObraDef);
export const previewExcelImport = query(previewExcelImportDef);
export const bulkUpsertFromExcel = mutation(bulkUpsertFromExcelDef);
export const getComentarioContext = query(getComentarioContextDef);
export const getComentariosByProyecto = query(getComentariosByProyectoDef);
export const getComentariosByProyectoPaginated = query(getComentariosByProyectoPaginatedDef);
export const addComentario = mutation(addComentarioDef);
export const updateComentario = mutation(updateComentarioDef);
export const deleteComentario = mutation(deleteComentarioDef);
export const getMilestoneDashboard = query(getMilestoneDashboardDef);
export const getMilestoneDetail = query(getMilestoneDetailDef);
export const setMilestoneLinkDecision = mutation(setMilestoneLinkDecisionDef);
export const distributePaymentByPonderacion = query(distributePaymentByPonderacionDef);
