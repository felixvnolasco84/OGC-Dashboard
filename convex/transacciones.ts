import { query, mutation as baseMutation } from "./_generated/server";
import { mutation } from "./functions";
import {
  getEditContextDef,
  previewEditDef,
  saveEditDef,
  createTransactionDef,
  createTransactionBulkDef,
  updateTransactionDef,
  deleteTransactionDef,
  migrateCodigoReferenciaToCategoriaDef,
  incrementFechaByOneDayDef,
} from "./domains/transacciones/writeMutations";
import {
  assignProviderBulkDef,
  previewProviderSyncPageDef,
  syncProvidersPageDef,
  previewProviderExcelSyncDef,
  syncProvidersFromExcelDef,
  startImportBatchDef,
  completeImportBatchDef,
  failImportBatchDef,
  checkImportSignaturesDef,
  inspectImportCandidatesDef,
} from "./domains/transacciones/importAndProviderMutations";
import {
  getTransactionByIdDef,
  getTransactionDetailsByIdDef,
  getTransactionConceptosByIdDef,
  getTransactionDocumentsByIdDef,
  listByProyectoDef,
  getByProyectoDef,
  getTotalsByProyectoDef,
  listTableByProyectoDef,
  listTableIdsByProyectoDef,
  listTableGlobalDef,
  listTableIdsGlobalDef,
  getByProyectoWithDetailsDef,
  getByProyectoWithDetailsPaginatedDef,
} from "./domains/transacciones/detailQueries";
import {
  getByPartidaNameDef,
  getByFamiliaDef,
  getByPartidaIdDef,
  getAllWithDetailsDef,
  getProgressChartDataDef,
  getFamiliaChartDataDef,
  getTopVariancePartidasDef,
} from "./domains/transacciones/chartAndPartidaQueries";

export { createBudgetTransactionRecord } from "./domains/transacciones/writeMutations";

export const getEditContext = query(getEditContextDef);
export const previewEdit = query(previewEditDef);
export const saveEdit = baseMutation(saveEditDef);
export const createTransaction = mutation(createTransactionDef);
export const createTransactionBulk = baseMutation(createTransactionBulkDef);
export const updateTransaction = mutation(updateTransactionDef);
export const assignProviderBulk = baseMutation(assignProviderBulkDef);
export const previewProviderSyncPage = query(previewProviderSyncPageDef);
export const syncProvidersPage = baseMutation(syncProvidersPageDef);
export const previewProviderExcelSync = query(previewProviderExcelSyncDef);
export const syncProvidersFromExcel = baseMutation(syncProvidersFromExcelDef);
export const deleteTransaction = baseMutation(deleteTransactionDef);
export const startImportBatch = baseMutation(startImportBatchDef);
export const completeImportBatch = baseMutation(completeImportBatchDef);
export const failImportBatch = baseMutation(failImportBatchDef);
export const checkImportSignatures = query(checkImportSignaturesDef);
export const inspectImportCandidates = query(inspectImportCandidatesDef);
export const getTransactionById = query(getTransactionByIdDef);
export const getTransactionDetailsById = query(getTransactionDetailsByIdDef);
export const getTransactionConceptosById = query(getTransactionConceptosByIdDef);
export const getTransactionDocumentsById = query(getTransactionDocumentsByIdDef);
export const listByProyecto = query(listByProyectoDef);
export const getByProyecto = query(getByProyectoDef);
export const getTotalsByProyecto = query(getTotalsByProyectoDef);
export const listTableByProyecto = query(listTableByProyectoDef);
export const listTableIdsByProyecto = query(listTableIdsByProyectoDef);
export const listTableGlobal = query(listTableGlobalDef);
export const listTableIdsGlobal = query(listTableIdsGlobalDef);
export const getByProyectoWithDetails = query(getByProyectoWithDetailsDef);
export const getByProyectoWithDetailsPaginated = query(getByProyectoWithDetailsPaginatedDef);
export const getByPartidaName = query(getByPartidaNameDef);
export const getByFamilia = query(getByFamiliaDef);
export const getByPartidaId = query(getByPartidaIdDef);
export const getAllWithDetails = query(getAllWithDetailsDef);
export const getProgressChartData = query(getProgressChartDataDef);
export const getFamiliaChartData = query(getFamiliaChartDataDef);
export const getTopVariancePartidas = query(getTopVariancePartidasDef);
export const migrateCodigoReferenciaToCategoria = mutation(migrateCodigoReferenciaToCategoriaDef);
export const incrementFechaByOneDay = mutation(incrementFechaByOneDayDef);
