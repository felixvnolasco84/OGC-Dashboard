import {
  action,
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./workspaceServer";
import { mutation as triggeredMutation } from "./functions";
import {
  createEstimacionDef,
  updateEstimacionDef,
  reviewEstimacionDef,
  adjustEstimacionAmortizacionDef,
  registerEstimacionPaymentDef,
  getUnlinkedProjectTransactionsDef,
  generateOrdenCambioUploadUrlDef,
  createOrdenCambioDef,
  reviewOrdenCambioDef,
  deleteOrdenCambioDef,
} from "./domains/requisiciones/estimacionMutations";
import {
  claimAutomaticEmailPayloadDef,
  finishAutomaticEmailDef,
  dispatchAutomaticEmailDef,
  getEmailRecipientsDef,
  createNotificationEventDef,
  finalizeNotificationEventDef,
  getNotificationEventsByProyectoDef,
  sendEmailNotificationDef,
} from "./domains/requisiciones/notifications";
import {
  generateUploadUrlHandler,
  generateRemissionUploadUrlDef,
  getDocumentUrlDef,
  deleteDocumentDef,
  getByProyectoDef,
  getByProyectoPaginatedDef,
  getByStatusDef,
  getByIdDef,
  getBudgetRemainingDef,
} from "./domains/requisiciones/queriesAndFiles";
import {
  createDef,
  updateStatusDef,
  requestOnsitePaymentDef,
  updateStatusEntregaDef,
  cancelDef,
  addDocumentDef,
  addRemissionPhotosDef,
} from "./domains/requisiciones/lifecycleMutations";
import {
  updateDef,
  deleteRequisicionDef,
  reviewRequisicionDef,
  reviewSingleItemDef,
} from "./domains/requisiciones/editAndReviewMutations";
import {
  getCommentsDef,
  addCommentDef,
  editCommentDef,
  deleteCommentDef,
} from "./domains/requisiciones/comments";

export const claimAutomaticEmailPayload = internalMutation(claimAutomaticEmailPayloadDef);
export const finishAutomaticEmail = internalMutation(finishAutomaticEmailDef);
export const dispatchAutomaticEmail = internalAction(dispatchAutomaticEmailDef);
export const getEmailRecipients = query(getEmailRecipientsDef);
export const createNotificationEvent = internalMutation(createNotificationEventDef);
export const finalizeNotificationEvent = internalMutation(finalizeNotificationEventDef);
export const getNotificationEventsByProyecto = query(getNotificationEventsByProyectoDef);
export const sendEmailNotification = action(sendEmailNotificationDef);
export const generateUploadUrl = mutation(generateUploadUrlHandler);
export const generateRemissionUploadUrl = mutation(generateRemissionUploadUrlDef);
export const getDocumentUrl = query(getDocumentUrlDef);
export const deleteDocument = mutation(deleteDocumentDef);
export const getByProyecto = query(getByProyectoDef);
export const getByProyectoPaginated = query(getByProyectoPaginatedDef);
export const getByStatus = query(getByStatusDef);
export const getById = query(getByIdDef);
export const create = mutation(createDef);
export const updateStatus = mutation(updateStatusDef);
export const requestOnsitePayment = mutation(requestOnsitePaymentDef);
export const updateStatusEntrega = mutation(updateStatusEntregaDef);
export const cancel = mutation(cancelDef);
export const addDocument = mutation(addDocumentDef);
export const addRemissionPhotos = mutation(addRemissionPhotosDef);
export const update = mutation(updateDef);
export const deleteRequisicion = mutation(deleteRequisicionDef);
export const reviewRequisicion = mutation(reviewRequisicionDef);
export const reviewSingleItem = mutation(reviewSingleItemDef);
export const getBudgetRemaining = query(getBudgetRemainingDef);
export const getComments = query(getCommentsDef);
export const addComment = mutation(addCommentDef);
export const editComment = mutation(editCommentDef);
export const deleteComment = mutation(deleteCommentDef);
export const createEstimacion = mutation(createEstimacionDef);
export const updateEstimacion = mutation(updateEstimacionDef);
export const reviewEstimacion = mutation(reviewEstimacionDef);
export const adjustEstimacionAmortizacion = mutation(adjustEstimacionAmortizacionDef);
export const registerEstimacionPayment = triggeredMutation(registerEstimacionPaymentDef);
export const getUnlinkedProjectTransactions = query(getUnlinkedProjectTransactionsDef);
export const generateOrdenCambioUploadUrl = mutation(generateOrdenCambioUploadUrlDef);
export const createOrdenCambio = mutation(createOrdenCambioDef);
export const reviewOrdenCambio = mutation(reviewOrdenCambioDef);
export const deleteOrdenCambio = mutation(deleteOrdenCambioDef);
