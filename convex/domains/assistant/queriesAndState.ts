/* eslint-disable @typescript-eslint/no-explicit-any */
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import {
  assistantAnswerSchema,
  assistantReferenceValidator,
  conversationTitle,
  METRIC_REFERENCES,
  normalizeAssistantSearch,
  type AssistantReference,
} from "../../assistantTypes";
import { canUserAccessDesarrollo } from "../../permissions";
import { resolveAssistantProjectContext } from "../../assistantRules";
import { buildCostItemReferenceId, type CostDimensionKind } from "../../costRules";
import { mapReadBatches } from "../../queryReads";
import { mutationDef, queryDef } from "../endpointDef";
import {
  MAX_PROJECTS,
  assertAdminUser,
  assertProjectAccess,
  currentAdmin,
  getUserBySubject,
  normalizeId,
  requisitionLabel,
  rfiLabel,
  validateReferences,
} from "./helpers";

export const listConversationsDef = queryDef({
  args: { include_archived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await currentAdmin(ctx);
    const rows = await ctx.db.query("assistant_conversations")
      .withIndex("by_owner_updated", (q) => q.eq("owner_user_id", user._id))
      .order("desc")
      .take(100);
    return args.include_archived ? rows : rows.filter((row) => row.archived_at === undefined);
  },
});

export const getMessagesDef = queryDef({
  args: { conversation_id: v.id("assistant_conversations") },
  handler: async (ctx, args) => {
    const user = await currentAdmin(ctx);
    const conversation = await ctx.db.get(args.conversation_id);
    if (!conversation || conversation.owner_user_id !== user._id) throw new Error("Conversación no encontrada");
    return await ctx.db.query("assistant_messages")
      .withIndex("by_conversation_created", (q) => q.eq("conversation_id", args.conversation_id))
      .order("asc")
      .collect();
  },
});

export const archiveConversationDef = mutationDef({
  args: { conversation_id: v.id("assistant_conversations"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const user = await currentAdmin(ctx);
    const conversation = await ctx.db.get(args.conversation_id);
    if (!conversation || conversation.owner_user_id !== user._id) throw new Error("Conversación no encontrada");
    await ctx.db.patch(args.conversation_id, {
      archived_at: args.archived ? Date.now() : undefined,
      updated_at: Date.now(),
    });
  },
});

export const searchReferencesDef = queryDef({
  args: {
    query: v.string(),
    project_ids: v.optional(v.array(v.id("desarrollos"))),
  },
  handler: async (ctx, args) => {
    const user = await currentAdmin(ctx);
    const search = normalizeAssistantSearch(args.query);
    const allProjects = await ctx.db.query("desarrollos").collect();
    const accessible = allProjects.filter((project) => canUserAccessDesarrollo(user, project));
    const requested = args.project_ids?.slice(0, MAX_PROJECTS) || [];
    const contextProjects = requested.length
      ? accessible.filter((project) => requested.includes(project._id))
      : [];
    if (requested.length !== contextProjects.length) throw new Error("Proyecto no autorizado");

    const results: Array<{
      type: AssistantReference["type"];
      id: string;
      project_id: string;
      label: string;
      subtitle: string;
      url: string;
    }> = [];
    for (const project of accessible) {
      if (!search || normalizeAssistantSearch(project.nombre).includes(search)) {
        results.push({
          type: "project",
          id: String(project._id),
          project_id: String(project._id),
          label: `@${project.nombre}`,
          subtitle: "Proyecto",
          url: `/proyecto/${project._id}/control`,
        });
      }
    }

    if (contextProjects.length) {
      const people = await ctx.db.query("users").collect();
      for (const project of contextProjects) {
        for (const person of people) {
          if (!person.name.trim() || !canUserAccessDesarrollo(person, project)) continue;
          if (!search || normalizeAssistantSearch(person.name).includes(search)) {
            results.push({
              type: "person",
              id: String(person._id),
              project_id: String(project._id),
              label: `@${person.name.trim()}`,
              subtitle: `Persona · ${project.nombre}`,
              url: `/tareas?proyecto=${project._id}`,
            });
          }
        }
        for (const metric of METRIC_REFERENCES) {
          if (!search || normalizeAssistantSearch(`${metric.label} ${metric.subtitle}`).includes(search)) {
            results.push({
              type: "metric",
              id: metric.id,
              project_id: String(project._id),
              label: metric.label,
              subtitle: `${metric.subtitle} · ${project.nombre}`,
              url: `/proyecto/${project._id}/reportes`,
            });
          }
        }

        const [partidas, transactions, tracedPayments] = await Promise.all([
          ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", project._id)).collect(),
          ctx.db.query("transacciones").withIndex("by_proyecto", (q) => q.eq("proyecto", project._id)).collect(),
          ctx.db.query("pagos").withIndex("by_proyecto_concepto", (q) => q.eq("proyecto_id", project._id)).take(500),
        ]);
        const costIdentities = new Set<string>();
        const addCostSuggestion = (
          kind: Exclude<CostDimensionKind, "provider">,
          labelValue: string,
          subtitle: string,
        ) => {
          const label = labelValue.trim();
          if (!label || (search && !normalizeAssistantSearch(label).includes(search))) return;
          const id = buildCostItemReferenceId(kind, label);
          if (costIdentities.has(id)) return;
          costIdentities.add(id);
          results.push({
            type: "cost_item",
            id,
            project_id: String(project._id),
            label: `@${label}`,
            subtitle: `${subtitle} · ${project.nombre}`,
            url: `/proyecto/${project._id}/transacciones?concepto=${encodeURIComponent(label)}`,
          });
        };
        for (const partida of partidas) {
          if (partida.nivel === 3 && partida.sub_partida) {
            addCostSuggestion("concept", partida.sub_partida, "Concepto");
          } else if (partida.nivel === 2 && partida.familia) {
            addCostSuggestion("family", partida.familia, "Familia de costo");
          } else if (partida.nivel === 1 && partida.nombre) {
            addCostSuggestion("partida", partida.nombre, "Partida");
          }
        }
        for (const payment of tracedPayments) {
          if (payment.concepto) addCostSuggestion("concept", payment.concepto, "Concepto histórico");
        }

        const providerIds = [...new Set(
          transactions.flatMap((transaction) => transaction.proveedor_id ? [transaction.proveedor_id] : []),
        )];
        const providers = await mapReadBatches(
          providerIds,
          (id): Promise<Doc<"proveedores"> | null> => ctx.db.get(id),
        );
        for (const provider of providers) {
          if (!provider || (search && !normalizeAssistantSearch(provider.razon_social).includes(search))) continue;
          results.push({
            type: "provider",
            id: String(provider._id),
            project_id: String(project._id),
            label: `@${provider.razon_social.trim()}`,
            subtitle: `Proveedor${provider.archived_at ? " archivado" : ""} · ${project.nombre}`,
            url: `/proyecto/${project._id}/transacciones?proveedor=${provider._id}`,
          });
        }

        const approvedInvoices = await ctx.db
          .query("invoice_records")
          .withIndex("by_project_status", (q) => q.eq("proyecto", project._id).eq("status", "approved"))
          .order("desc")
          .take(100);
        const categoryIds = new Set<string>();
        for (const invoice of approvedInvoices) {
          const invoiceLabel = invoice.folio || invoice.uuid || String(invoice._id).slice(-8).toUpperCase();
          if (!search || normalizeAssistantSearch(`factura ${invoiceLabel} ${invoice.issuer_name || ""}`).includes(search)) {
            results.push({
              type: "invoice",
              id: String(invoice._id),
              project_id: String(project._id),
              label: `@Factura ${invoiceLabel}`,
              subtitle: `Factura aprobada · ${project.nombre}`,
              url: `/proyecto/${project._id}/transacciones?factura=${encodeURIComponent(invoiceLabel)}`,
            });
          }
          invoice.approved_category_ids?.forEach((categoryId) => categoryIds.add(String(categoryId)));
        }
        const invoiceCategoryIds = [...categoryIds].map((id) => ctx.db.normalizeId("invoice_cost_categories", id)!);
        const invoiceCategories = await mapReadBatches(
          invoiceCategoryIds,
          (id): Promise<Doc<"invoice_cost_categories"> | null> => ctx.db.get(id),
        );
        for (const category of invoiceCategories) {
          if (!category || !category.active || (search && !normalizeAssistantSearch(category.label).includes(search))) continue;
          results.push({
            type: "invoice_category",
            id: String(category._id),
            project_id: String(project._id),
            label: `@${category.label}`,
            subtitle: `Categoría aprobada de factura · ${project.nombre}`,
            url: `/proyecto/${project._id}/transacciones?categoria_factura=${encodeURIComponent(category.code)}`,
          });
        }
      }
    }

    const entityProjects = contextProjects.length
      ? contextProjects
      : search.length >= 2 ? accessible.slice(0, 20) : [];
    const entityProjectBatches = await mapReadBatches(entityProjects, (project) =>
      Promise.all([
        ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", project._id)).collect(),
        ctx.db.query("requisiciones").withIndex("by_proyecto", (q) => q.eq("proyecto", project._id)).collect(),
        ctx.db.query("rfis").withIndex("by_proyecto_number", (q) => q.eq("proyecto", project._id)).collect(),
      ]),
    );
    for (let i = 0; i < entityProjects.length; i++) {
      const project = entityProjects[i];
      const [tasks, requisitions, rfis] = entityProjectBatches[i];
      for (const task of tasks) {
        if (!search || normalizeAssistantSearch(task.titulo).includes(search)) results.push({
          type: "task", id: String(task._id), project_id: String(project._id), label: `@${task.titulo}`,
          subtitle: `Tarea · ${project.nombre}`, url: `/tareas?proyecto=${project._id}&tarea=${task._id}`,
        });
      }
      for (const requisition of requisitions) {
        const searchable = `${requisitionLabel(requisition._id)} ${requisition.descripcion || ""}`;
        if (!search || normalizeAssistantSearch(searchable).includes(search)) results.push({
          type: "requisition", id: String(requisition._id), project_id: String(project._id), label: requisitionLabel(requisition._id),
          subtitle: `Requisición · ${project.nombre}`, url: `/proyecto/${project._id}/requisiciones?requisicion=${requisition._id}`,
        });
      }
      for (const rfi of rfis) {
        if (!search || normalizeAssistantSearch(`${rfiLabel(rfi)} ${rfi.subject}`).includes(search)) results.push({
          type: "rfi", id: String(rfi._id), project_id: String(project._id), label: rfiLabel(rfi),
          subtitle: `RFI · ${project.nombre} · ${rfi.subject}`, url: `/proyecto/${project._id}/rfis/${rfi._id}`,
        });
      }
    }

    const groupOrder = ["project", "invoice_category", "invoice", "cost_item", "provider", "person", "metric", "task", "requisition", "rfi"];
    const queues = new Map(groupOrder.map((type) => [type, results.filter((item) => item.type === type)]));
    const selected: typeof results = [];
    while (selected.length < 8 && [...queues.values()].some((items) => items.length > 0)) {
      for (const type of groupOrder) {
        const item = queues.get(type)?.shift();
        if (item) selected.push(item);
        if (selected.length === 8) break;
      }
    }
    return selected.sort((a, b) => groupOrder.indexOf(a.type) - groupOrder.indexOf(b.type));
  },
});

export const resolveActorDef = queryDef({
  args: { clerk_subject: v.string() },
  handler: async (ctx, args) => {
    const user = await getUserBySubject(ctx, args.clerk_subject);
    assertAdminUser(user);
    return { user_id: user._id };
  },
});

export const prepareMessageDef = mutationDef({
  args: {
    owner_user_id: v.id("users"),
    conversation_id: v.optional(v.id("assistant_conversations")),
    text: v.string(),
    references: v.array(assistantReferenceValidator),
    route_project_id: v.optional(v.id("desarrollos")),
    client_request_id: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.owner_user_id);
    assertAdminUser(user);
    const text = args.text;
    if (!text.trim()) throw new Error("Escribe una pregunta antes de enviarla");
    if (!args.client_request_id.trim() || args.client_request_id.length > 120) throw new Error("client_request_id no es válido");

    const duplicate = await ctx.db.query("assistant_messages")
      .withIndex("by_owner_request", (q) => q.eq("owner_user_id", user._id).eq("client_request_id", args.client_request_id))
      .first();
    if (duplicate) {
      const reply = await ctx.db.query("assistant_messages")
        .withIndex("by_reply", (q) => q.eq("reply_to_message_id", duplicate._id))
        .first();
      return {
        duplicate: true,
        conversation_id: duplicate.conversation_id,
        user_message_id: duplicate._id,
        assistant_message_id: reply?._id,
        context_project_ids: [] as Id<"desarrollos">[],
      };
    }

    const validated = await validateReferences(ctx, user, text, args.references);
    const contextIds = resolveAssistantProjectContext(
      validated.references,
      args.route_project_id ? String(args.route_project_id) : undefined,
    ).map((id) => normalizeId(ctx, "desarrollos", id));
    for (const projectId of contextIds) await assertProjectAccess(ctx, user, projectId);
    if (contextIds.length > MAX_PROJECTS) throw new Error("Puedes consultar hasta tres proyectos por mensaje");

    const now = Date.now();
    let conversationId = args.conversation_id;
    if (conversationId) {
      const existing = await ctx.db.get(conversationId);
      if (!existing || existing.owner_user_id !== user._id) throw new Error("Conversación no encontrada");
      if (existing.archived_at !== undefined) throw new Error("La conversación está archivada");
      await ctx.db.patch(conversationId, { project_ids: contextIds, updated_at: now });
    } else {
      conversationId = await ctx.db.insert("assistant_conversations", {
        owner_user_id: user._id,
        title: conversationTitle(text),
        project_ids: contextIds,
        created_at: now,
        updated_at: now,
      });
    }
    const userMessageId = await ctx.db.insert("assistant_messages", {
      conversation_id: conversationId,
      owner_user_id: user._id,
      role: "user",
      content: text,
      references: validated.references,
      status: "complete",
      client_request_id: args.client_request_id,
      created_at: now,
    });
    const assistantMessageId = await ctx.db.insert("assistant_messages", {
      conversation_id: conversationId,
      owner_user_id: user._id,
      role: "assistant",
      content: "",
      references: [],
      status: "pending",
      reply_to_message_id: userMessageId,
      created_at: now + 1,
    });
    return {
      duplicate: false,
      conversation_id: conversationId,
      user_message_id: userMessageId,
      assistant_message_id: assistantMessageId,
      context_project_ids: contextIds,
    };
  },
});

export const recentHistoryDef = queryDef({
  args: { owner_user_id: v.id("users"), conversation_id: v.id("assistant_conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversation_id);
    if (!conversation || conversation.owner_user_id !== args.owner_user_id) throw new Error("Conversación no encontrada");
    const rows = await ctx.db.query("assistant_messages")
      .withIndex("by_conversation_created", (q) => q.eq("conversation_id", args.conversation_id))
      .order("desc")
      .take(30);
    return rows.filter((row) => row.status === "complete").slice(0, 12).reverse();
  },
});

export const completeMessageDef = mutationDef({
  args: {
    assistant_message_id: v.id("assistant_messages"),
    answer: v.any(),
    model: v.optional(v.string()),
    response_id: v.optional(v.string()),
    input_tokens: v.optional(v.number()),
    output_tokens: v.optional(v.number()),
    tool_names: v.array(v.string()),
    duration_ms: v.number(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.assistant_message_id);
    if (!message || message.role !== "assistant") throw new Error("Mensaje no encontrado");
    const answer = assistantAnswerSchema.parse(args.answer);
    await ctx.db.patch(args.assistant_message_id, {
      answer,
      content: answer.summary,
      status: "complete",
      model: args.model,
      response_id: args.response_id,
      input_tokens: args.input_tokens,
      output_tokens: args.output_tokens,
      tool_names: args.tool_names,
      duration_ms: args.duration_ms,
      error: undefined,
      error_code: undefined,
    });
    await ctx.db.patch(message.conversation_id, { updated_at: Date.now() });
    return answer;
  },
});

export const failMessageDef = mutationDef({
  args: {
    assistant_message_id: v.id("assistant_messages"),
    error: v.string(),
    error_code: v.string(),
    model: v.optional(v.string()),
    duration_ms: v.number(),
    tool_names: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.assistant_message_id);
    if (!message || message.role !== "assistant") return;
    await ctx.db.patch(args.assistant_message_id, {
      status: "failed",
      error: args.error.slice(0, 500),
      error_code: args.error_code.slice(0, 80),
      model: args.model,
      duration_ms: args.duration_ms,
      tool_names: args.tool_names,
    });
    await ctx.db.patch(message.conversation_id, { updated_at: Date.now() });
  },
});
