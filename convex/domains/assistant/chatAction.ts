/* eslint-disable @typescript-eslint/no-explicit-any */
import { v } from "convex/values";
import { z } from "zod";
import type { Id } from "../../_generated/dataModel";
import { internal } from "../../_generated/api";
import {
  assistantAnswerSchema,
  assistantReferenceValidator,
  assistantStructuredOutputJsonSchema,
  extractAssistantResponseText,
  selectAssistantFunctionCalls,
  type AssistantAnswer,
} from "../../assistantTypes";
import { sanitizeReportText } from "../../reportingUtils";
import { resolveAssistantCutoff } from "../../assistantRules";
import {
  inferCostGroupBy,
  inferCostPaymentScope,
  isCostIntent,
  parseCostItemReferenceId,
  resolveCostDateRange,
} from "../../costRules";
import {
  inferInvoiceDateBasis,
  inferInvoiceGroupBy,
  isInvoiceAnalysisIntent,
  normalizeInvoiceText,
} from "../../invoiceRules";
import { actionDef } from "../endpointDef";
import { MAX_TOOL_CALLS, todayInMexicoCity, type ToolResult } from "./helpers";
import {
  MODEL,
  REASONING_EFFORT,
  assistantInstructions,
  callOpenAI,
  contextRequiredAnswer,
  sanitizeAnswer,
  stableSafetyIdentifier,
  toolDefinitions,
} from "./promptsAndLlm";

export const sendMessageDef = actionDef({
  args: {
    conversation_id: v.optional(v.id("assistant_conversations")),
    text: v.string(),
    references: v.array(assistantReferenceValidator),
    route_project_id: v.optional(v.id("desarrollos")),
    client_request_id: v.string(),
  },
  handler: async (ctx, args): Promise<{ conversation_id: Id<"assistant_conversations">; assistant_message_id?: Id<"assistant_messages">; answer?: AssistantAnswer; duplicate: boolean }> => {
    const startedAt = Date.now();
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const actor = await ctx.runQuery((internal as any).assistant.resolveActor, { clerk_subject: identity.subject });
    const prepared = await ctx.runMutation((internal as any).assistant.prepareMessage, { owner_user_id: actor.user_id, ...args });
    if (prepared.duplicate) return { conversation_id: prepared.conversation_id, assistant_message_id: prepared.assistant_message_id, duplicate: true };

    const toolNames: string[] = [];
    const model = MODEL();
    try {
      if (!prepared.context_project_ids.length) {
        const answer = contextRequiredAnswer();
        await ctx.runMutation((internal as any).assistant.completeMessage, { assistant_message_id: prepared.assistant_message_id, answer, tool_names: [], duration_ms: Date.now() - startedAt });
        return { conversation_id: prepared.conversation_id, assistant_message_id: prepared.assistant_message_id, answer, duplicate: false };
      }

      const currentDate = todayInMexicoCity();
      const cutoff = resolveAssistantCutoff(args.text, currentDate);
      const costDates = resolveCostDateRange(args.text, currentDate);
      const costReferences = args.references.filter((reference) => reference.type === "cost_item");
      const providerReferences = args.references.filter((reference) => reference.type === "provider");
      const invoiceCategoryReferences = args.references.filter((reference) => reference.type === "invoice_category");
      const invoiceReferences = args.references.filter((reference) => reference.type === "invoice");
      const invoiceQuery = isInvoiceAnalysisIntent(args.text) || invoiceCategoryReferences.length > 0 || invoiceReferences.length > 0;
      const costQuery = !invoiceQuery && (isCostIntent(args.text) || costReferences.length > 0 || providerReferences.length > 0);
      const asOf = costQuery || invoiceQuery ? costDates.date_to : cutoff.activity_through;
      const defaultStart = cutoff.activity_from;
      const allowedPersonIds = args.references
        .filter((reference) => reference.type === "person")
        .map((reference) => reference.id as Id<"users">);
      const allowedCostItemIds = costReferences.map((reference) => reference.id);
      const allowedProviderIds = providerReferences.map((reference) => reference.id as Id<"proveedores">);
      const allowedInvoiceCategoryIds = invoiceCategoryReferences.map((reference) => reference.id as Id<"invoice_cost_categories">);
      const allowedInvoiceIds = invoiceReferences.map((reference) => reference.id as Id<"invoice_records">);
      const referencedCostKind = costReferences[0]
        ? parseCostItemReferenceId(costReferences[0].id)?.kind
        : undefined;
      const initialToolName = invoiceQuery ? "query_invoice_breakdown" : costQuery ? "query_project_costs" : "get_project_overview";
      const initialArguments = invoiceQuery
        ? JSON.stringify({
            project_ids: prepared.context_project_ids.map(String),
            search: args.text.trim(),
            category_ids: allowedInvoiceCategoryIds.map(String),
            invoice_ids: allowedInvoiceIds.map(String),
            provider_ids: allowedProviderIds.map(String),
            date_from: costDates.date_from || null,
            date_to: costDates.date_to,
            date_basis: inferInvoiceDateBasis(args.text),
            payment_scope: "paid",
            asset_candidates_only: normalizeInvoiceText(args.text).includes("activo potencial") || normalizeInvoiceText(args.text).includes("activos potenciales"),
            group_by: providerReferences.length
              ? "provider"
              : invoiceReferences.length
                ? "item"
                : invoiceCategoryReferences.length
                  ? "category"
                  : inferInvoiceGroupBy(args.text),
            limit: 20,
          })
        : costQuery
        ? JSON.stringify({
            project_ids: prepared.context_project_ids.map(String),
            search: args.text.trim(),
            cost_item_ids: allowedCostItemIds,
            provider_ids: allowedProviderIds.map(String),
            date_from: costDates.date_from || null,
            date_to: costDates.date_to,
            payment_scope: inferCostPaymentScope(args.text),
            group_by: providerReferences.length
              ? "provider"
              : referencedCostKind === "family"
                ? "partida"
                : inferCostGroupBy(args.text),
            limit: 20,
          })
        : JSON.stringify({
            project_ids: prepared.context_project_ids.map(String),
            date_from: defaultStart,
            date_to: asOf,
          });
      const initialContext = await ctx.runQuery((internal as any).assistant.executeTool, {
        owner_user_id: actor.user_id,
        allowed_project_ids: prepared.context_project_ids,
        allowed_person_ids: allowedPersonIds,
        allowed_cost_item_ids: allowedCostItemIds,
        allowed_provider_ids: allowedProviderIds,
        allowed_invoice_category_ids: allowedInvoiceCategoryIds,
        allowed_invoice_ids: allowedInvoiceIds,
        name: initialToolName,
        arguments_json: initialArguments,
        as_of: asOf,
        default_start: defaultStart,
      }) as ToolResult;
      toolNames.push(initialToolName);
      const evidence = [...initialContext.evidence];
      const statuses = [...(initialContext.statuses || [])];
      const answerStatuses = [...(initialContext.answerStatuses || [])];
      const canonicalLimitations = [...(initialContext.limitations || [])];
      let anyToolResultTruncated = Boolean(initialContext.truncated);
      const history = await ctx.runQuery((internal as any).assistant.recentHistory, { owner_user_id: actor.user_id, conversation_id: prepared.conversation_id });
      const historyInput = history
        .filter((message: any) => message._id !== prepared.user_message_id)
        .map((message: any) => ({
          role: message.role,
          content: [{ type: message.role === "assistant" ? "output_text" : "input_text", text: message.role === "assistant" && message.answer ? JSON.stringify({ summary: message.answer.summary, answer_status: message.answer.answer_status, overall_status: message.answer.overall_status, follow_up_prompts: message.answer.follow_up_prompts }) : sanitizeReportText(message.content) }],
        }));
      const input: any[] = [
        ...historyInput,
        { role: "developer", content: [{ type: "input_text", text: `CONTEXTO VERIFICADO INICIAL (${initialToolName}):\n${JSON.stringify({ data: initialContext.data, evidence: initialContext.evidence })}` }] },
        { role: "user", content: [{ type: "input_text", text: JSON.stringify({ question: sanitizeReportText(args.text.trim()), references: args.references, default_period: { accumulated_through: asOf, activity_from: defaultStart, activity_through: asOf } }) }] },
      ];
      const safetyIdentifier = await stableSafetyIdentifier(identity.subject);
      const responseBody = {
        model,
        store: false,
        reasoning: { effort: REASONING_EFFORT(), context: "current_turn" },
        safety_identifier: safetyIdentifier,
        instructions: assistantInstructions(asOf),
        input,
        tools: toolDefinitions,
        parallel_tool_calls: true,
        text: { format: { type: "json_schema", name: "project_assistant_answer", strict: true, schema: assistantStructuredOutputJsonSchema } },
      };
      let response = await callOpenAI(responseBody);
      const selectedCalls = selectAssistantFunctionCalls(response, MAX_TOOL_CALLS - 1);
      if (selectedCalls.accepted.length || selectedCalls.rejected.length) {
        const outputs: any[] = [];
        const acceptedCalls = selectedCalls.accepted;
        const toolResults = await Promise.all(acceptedCalls.map((call: any) =>
          ctx.runQuery((internal as any).assistant.executeTool, {
            owner_user_id: actor.user_id,
            allowed_project_ids: prepared.context_project_ids,
            allowed_person_ids: allowedPersonIds,
            allowed_cost_item_ids: allowedCostItemIds,
            allowed_provider_ids: allowedProviderIds,
            allowed_invoice_category_ids: allowedInvoiceCategoryIds,
            allowed_invoice_ids: allowedInvoiceIds,
            name: call.name,
            arguments_json: call.arguments,
            as_of: asOf,
            default_start: defaultStart,
          }) as Promise<ToolResult>,
        ));
        for (let index = 0; index < acceptedCalls.length; index += 1) {
          const call = acceptedCalls[index];
          const result = toolResults[index];
          toolNames.push(call.name);
          evidence.push(...result.evidence);
          statuses.push(...(result.statuses || []));
          answerStatuses.push(...(result.answerStatuses || []));
          canonicalLimitations.push(...(result.limitations || []));
          anyToolResultTruncated = anyToolResultTruncated || Boolean(result.truncated);
          outputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ...result.data as object, truncated: result.truncated || false, evidence: result.evidence }) });
        }
        for (const call of selectedCalls.rejected) {
          outputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ error: "Límite de cuatro llamadas de herramienta alcanzado" }) });
        }
        response = await callOpenAI({ ...responseBody, input: [...input, ...(response.output || []), ...outputs], tools: toolDefinitions, tool_choice: "none" });
      }

      const parsed = assistantAnswerSchema.parse(JSON.parse(extractAssistantResponseText(response)));
      const answer = sanitizeAnswer(parsed, evidence, statuses, answerStatuses);
      answer.limitations = [...new Set([...canonicalLimitations, ...answer.limitations])].slice(0, 5);
      if (anyToolResultTruncated) {
        answer.limitations = [
          ...answer.limitations.slice(0, 4),
          "Al menos un listado alcanzó el límite de resultados; abre la evidencia o acota la consulta para revisar el resto.",
        ];
      }
      const usage = response.usage || {};
      await ctx.runMutation((internal as any).assistant.completeMessage, {
        assistant_message_id: prepared.assistant_message_id,
        answer,
        model,
        response_id: response.id,
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        tool_names: toolNames,
        duration_ms: Date.now() - startedAt,
      });
      return { conversation_id: prepared.conversation_id, assistant_message_id: prepared.assistant_message_id, answer, duplicate: false };
    } catch (error) {
      const raw = error as Error & { code?: string };
      const code = raw.code || (raw instanceof z.ZodError ? "invalid_json" : "assistant_error");
      await ctx.runMutation((internal as any).assistant.failMessage, { assistant_message_id: prepared.assistant_message_id, error: raw.message || "No fue posible generar la respuesta", error_code: code, model, duration_ms: Date.now() - startedAt, tool_names: toolNames });
      throw error;
    }
  },
});
