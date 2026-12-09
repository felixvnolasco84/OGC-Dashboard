/* eslint-disable @typescript-eslint/no-explicit-any */

import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { executeToolDef } from "./domains/assistant/toolExecutor";
import {
  listConversationsDef,
  getMessagesDef,
  archiveConversationDef,
  searchReferencesDef,
  resolveActorDef,
  prepareMessageDef,
  recentHistoryDef,
  completeMessageDef,
  failMessageDef,
} from "./domains/assistant/queriesAndState";
import { sendMessageDef } from "./domains/assistant/chatAction";

export const listConversations = query(listConversationsDef);
export const getMessages = query(getMessagesDef);
export const archiveConversation = mutation(archiveConversationDef);
export const searchReferences = query(searchReferencesDef);
export const resolveActor = internalQuery(resolveActorDef);
export const prepareMessage = internalMutation(prepareMessageDef);
export const recentHistory = internalQuery(recentHistoryDef);
export const completeMessage = internalMutation(completeMessageDef);
export const failMessage = internalMutation(failMessageDef);
export const executeTool = internalQuery(executeToolDef);
export const sendMessage = action(sendMessageDef);
