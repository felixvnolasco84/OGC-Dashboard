import { query } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import {
  getAllDef,
  getPaginatedDef,
  getIncomeTotalsByProyectoDef,
  getIncomeByProyectoDef,
  getInvoiceProofUrlDef,
  getInvoiceProofHistoryDef,
  getAuditDef,
} from "./domains/ogc/queries";
import {
  generateUploadUrlDef,
  startImportDef,
  attachImportFileDef,
  completeImportDef,
  failImportDef,
  validateBulkCreateDef,
  bulkCreateDef,
} from "./domains/ogc/imports";
import {
  recategorizeFromSourceDef,
  updateDef,
  setInvoiceEvidenceDef,
  voidMovementDef,
  reconcileDef,
  markDuplicateDef,
} from "./domains/ogc/mutations";

export const recategorizeFromSource = internalMutation(recategorizeFromSourceDef);
export const getAll = query(getAllDef);
export const getPaginated = query(getPaginatedDef);
export const getIncomeTotalsByProyecto = query(getIncomeTotalsByProyectoDef);
export const getIncomeByProyecto = query(getIncomeByProyectoDef);
export const getInvoiceProofUrl = query(getInvoiceProofUrlDef);
export const getInvoiceProofHistory = query(getInvoiceProofHistoryDef);
export const getAudit = query(getAuditDef);
export const generateUploadUrl = mutation(generateUploadUrlDef);
export const startImport = mutation(startImportDef);
export const attachImportFile = mutation(attachImportFileDef);
export const completeImport = mutation(completeImportDef);
export const failImport = mutation(failImportDef);
export const validateBulkCreate = mutation(validateBulkCreateDef);
export const bulkCreate = mutation(bulkCreateDef);
export const update = mutation(updateDef);
export const setInvoiceEvidence = mutation(setInvoiceEvidenceDef);
export const voidMovement = mutation(voidMovementDef);
export const reconcile = mutation(reconcileDef);
export const markDuplicate = mutation(markDuplicateDef);
