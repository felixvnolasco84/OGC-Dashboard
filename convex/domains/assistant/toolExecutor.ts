/* eslint-disable @typescript-eslint/no-explicit-any */
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { type AssistantEvidence, type AssistantOverallStatus } from "../../assistantTypes";
import { buildReportSnapshot, reportMetricCatalog } from "../../reportSnapshot";
import { deterministicReportInsights } from "../../reportInsights";
import { deterministicAssistantStatus } from "../../assistantRules";
import { mapReadBatches } from "../../queryReads";
import { queryDef } from "../endpointDef";
import {
  assertAdminUser,
  assertProjectAccess,
  costToolArgsSchema,
  detailArgsSchema,
  invoiceToolArgsSchema,
  normalizeId,
  normalizeState,
  parseProjectDate,
  requisitionIsActive,
  requisitionLabel,
  rfiLabel,
  taskIsActive,
  toolArgsSchema,
  type ToolResult,
} from "./helpers";
import { formatMetric, metricLabel } from "./promptsAndLlm";
import { executeCostTool } from "./costTools";
import { executeInvoiceBreakdownTool } from "./invoiceTools";

export const executeToolDef = queryDef({
  args: {
    owner_user_id: v.id("users"),
    allowed_project_ids: v.array(v.id("desarrollos")),
    allowed_person_ids: v.array(v.id("users")),
    allowed_cost_item_ids: v.array(v.string()),
    allowed_provider_ids: v.array(v.id("proveedores")),
    allowed_invoice_category_ids: v.array(v.id("invoice_cost_categories")),
    allowed_invoice_ids: v.array(v.id("invoice_records")),
    name: v.string(),
    arguments_json: v.string(),
    as_of: v.string(),
    default_start: v.string(),
  },
  handler: async (ctx, args): Promise<ToolResult> => {
    const user = await ctx.db.get(args.owner_user_id);
    assertAdminUser(user);
    const allowed = new Set(args.allowed_project_ids.map(String));
    const allowedPeople = new Set(args.allowed_person_ids.map(String));
    const allowedCostItems = new Set(args.allowed_cost_item_ids);
    const allowedProviders = new Set(args.allowed_provider_ids.map(String));
    const allowedInvoiceCategories = new Set(args.allowed_invoice_category_ids.map(String));
    const allowedInvoices = new Set(args.allowed_invoice_ids.map(String));

    if (args.name === "query_project_costs") {
      const parsed = costToolArgsSchema.parse(JSON.parse(args.arguments_json));
      return await executeCostTool({
        ctx,
        user,
        parsed,
        allowedProjectIds: allowed,
        allowedCostItemIds: allowedCostItems,
        allowedProviderIds: allowedProviders,
      });
    }

    if (args.name === "query_invoice_breakdown") {
      const parsed = invoiceToolArgsSchema.parse(JSON.parse(args.arguments_json));
      return await executeInvoiceBreakdownTool({
        ctx,
        user,
        parsed,
        allowedProjectIds: allowed,
        allowedCategoryIds: allowedInvoiceCategories,
        allowedInvoiceIds: allowedInvoices,
        allowedProviderIds: allowedProviders,
      });
    }

    if (args.name === "get_entity_detail") {
      const parsed = detailArgsSchema.parse(JSON.parse(args.arguments_json));
      const evidence: AssistantEvidence[] = [];
      const details: unknown[] = [];
      if (parsed.entity_type === "task") {
        const ids = parsed.ids.map((rawId) => normalizeId(ctx, "tareas", rawId));
        const rows = await mapReadBatches(ids, (id): Promise<Doc<"tareas"> | null> => ctx.db.get(id));
        const visibleRows = rows.filter(
          (item): item is Doc<"tareas"> => Boolean(item && item.proyecto && allowed.has(String(item.proyecto))),
        );
        const projectIdsForRows = [...new Set(visibleRows.map((item) => item.proyecto!))];
        await Promise.all(projectIdsForRows.map((pid) => assertProjectAccess(ctx, user, pid)));
        const projects = await mapReadBatches(projectIdsForRows, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id));
        const projectById = new Map(projects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
        for (const item of visibleRows) {
          const project = projectById.get(String(item.proyecto));
          const due = parseProjectDate(item.fecha_limite);
          details.push({ id: item._id, project_id: item.proyecto, project: project?.nombre, title: item.titulo, description: item.descripcion, status: item.status, priority: item.prioridad, due_date: due, assignee_ids: item.asignados.map(String) });
          evidence.push({ id: `task:${item._id}`, type: "task", label: item.titulo, project_id: String(item.proyecto), observed_value: `${item.status} · ${item.prioridad}${due ? ` · vence ${due}` : ""}`, as_of: args.as_of, url: `/tareas?proyecto=${item.proyecto}&tarea=${item._id}` });
        }
      } else if (parsed.entity_type === "requisition") {
        const ids = parsed.ids.map((rawId) => normalizeId(ctx, "requisiciones", rawId));
        const rows = await mapReadBatches(ids, (id): Promise<Doc<"requisiciones"> | null> => ctx.db.get(id));
        const visibleRows = rows.filter(
          (item): item is Doc<"requisiciones"> => Boolean(item && allowed.has(String(item.proyecto))),
        );
        const projectIdsForRows = [...new Set(visibleRows.map((item) => item.proyecto))];
        await Promise.all(projectIdsForRows.map((pid) => assertProjectAccess(ctx, user, pid)));
        const projects = await mapReadBatches(projectIdsForRows, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id));
        const projectById = new Map(projects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
        for (const item of visibleRows) {
          const project = projectById.get(String(item.proyecto));
          details.push({ id: item._id, project_id: item.proyecto, project: project?.nombre, type: item.tipo, description: item.descripcion, payment_status: item.status, delivery_status: item.status_entrega, review_status: item.status_revision, requested_date: parseProjectDate(item.fecha_solicitud), due_date: parseProjectDate(item.fecha_entrega), requester_id: String(item.solicitante_id), reviewer_id: item.revisado_por_id ? String(item.revisado_por_id) : undefined });
          evidence.push({ id: `requisition:${item._id}`, type: "requisition", label: requisitionLabel(item._id).slice(1), project_id: String(item.proyecto), observed_value: `${item.status} · entrega ${item.status_entrega || "N/D"} · revisión ${item.status_revision || "N/D"}`, as_of: args.as_of, url: `/proyecto/${item.proyecto}/requisiciones?requisicion=${item._id}` });
        }
      } else {
        const ids = parsed.ids.map((rawId) => normalizeId(ctx, "rfis", rawId));
        const rows = await mapReadBatches(ids, (id): Promise<Doc<"rfis"> | null> => ctx.db.get(id));
        const visibleRows = rows.filter(
          (item): item is Doc<"rfis"> => Boolean(item && allowed.has(String(item.proyecto))),
        );
        const projectIdsForRows = [...new Set(visibleRows.map((item) => item.proyecto))];
        await Promise.all(projectIdsForRows.map((pid) => assertProjectAccess(ctx, user, pid)));
        const projects = await mapReadBatches(projectIdsForRows, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id));
        const projectById = new Map(projects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
        for (const item of visibleRows) {
          const project = projectById.get(String(item.proyecto));
          details.push({ id: item._id, project_id: item.proyecto, project: project?.nombre, code: rfiLabel(item).slice(1), subject: item.subject, question: item.question, status: item.status, due_date: item.due_date, cost_impact: item.cost_impact, cost_impact_amount: item.cost_impact_amount, schedule_impact: item.schedule_impact, schedule_impact_days: item.schedule_impact_days, assignee_ids: item.assignee_ids.map(String), manager_id: item.rfi_manager_id ? String(item.rfi_manager_id) : undefined });
          evidence.push({ id: `rfi:${item._id}`, type: "rfi", label: `${rfiLabel(item).slice(1)} · ${item.subject}`, project_id: String(item.proyecto), observed_value: `${item.status}${item.due_date ? ` · vence ${item.due_date}` : ""}`, as_of: args.as_of, url: `/proyecto/${item.proyecto}/rfis/${item._id}` });
        }
      }
      return {
        data: { items: details, total: details.length, truncated: false },
        evidence,
        statuses: [],
        answerStatuses: [details.length ? "answered" : "insufficient_data"],
      };
    }

    const parsed = toolArgsSchema.parse(JSON.parse(args.arguments_json));
    const projectIds = parsed.project_ids.map((id) => normalizeId(ctx, "desarrollos", id));
    if (projectIds.some((id) => !allowed.has(String(id)))) throw new Error("La herramienta intentó consultar un proyecto fuera del contexto");
    for (const id of projectIds) await assertProjectAccess(ctx, user, id);
    const from = parsed.date_from || args.default_start;
    const to = parsed.date_to || args.as_of;
    if (from > to) throw new Error("El rango de fechas no es válido");
    const personIds = new Set((parsed.person_ids || []).map(String));
    if ([...personIds].some((id) => !allowedPeople.has(id))) {
      throw new Error("La herramienta intentó consultar una persona fuera de las referencias validadas");
    }
    const limit = parsed.limit || 20;

    if (args.name === "get_project_overview") {
      const projects: unknown[] = [];
      const allEvidence: AssistantEvidence[] = [];
      const statuses: AssistantOverallStatus[] = [];
      const limitations: string[] = [];
      for (const projectId of projectIds) {
        const snapshot = await buildReportSnapshot(ctx, {
          proyecto: String(projectId),
          periodStart: from,
          periodEnd: to,
          periodKey: `${from}:${to}`,
          profile: "full",
          chartUserId: String(user._id),
        });
        const insights = deterministicReportInsights(snapshot);
        const [tasks, rfis] = await Promise.all([
          ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", projectId)).collect(),
          ctx.db.query("rfis").withIndex("by_proyecto_number", (q) => q.eq("proyecto", projectId)).collect(),
        ]);
        const relevantTasks = personIds.size ? tasks.filter((item) => item.asignados.some((id) => personIds.has(String(id)))) : tasks;
        const relevantRfis = personIds.size ? rfis.filter((item) => item.assignee_ids.some((id) => personIds.has(String(id))) || (item.rfi_manager_id && personIds.has(String(item.rfi_manager_id)))) : rfis;
        const activeTasks = relevantTasks.filter((item) => taskIsActive(item.status));
        const blockedTasks = activeTasks.filter((item) => normalizeState(item.status).includes("bloquead"));
        const overdueTasks = activeTasks.filter((item) => Boolean(item.fecha_limite && item.fecha_limite < to));
        const urgentTasks = activeTasks.filter((item) => normalizeState(item.prioridad) === "urgente");
        const openRfis = relevantRfis.filter((item) => !["closed", "draft"].includes(item.status));
        const overdueRfis = openRfis.filter((item) => Boolean(item.due_date && item.due_date < to));
        const impactedRfis = relevantRfis.filter((item) => item.cost_impact === "yes" || item.schedule_impact === "yes");
        const hasCritical = insights.insights.some((item) => item.severity === "critical");
        const hasAnyData = snapshot.financial.approved_budget !== 0 || snapshot.financial.accumulated_cost !== 0 || snapshot.program.scheduled_activities > 0 || snapshot.requisitions.total > 0 || tasks.length > 0 || rfis.length > 0;
        const hasSufficientData = hasAnyData && snapshot.data_quality.score >= 40;
        const overall = deterministicAssistantStatus({
          hasData: hasSufficientData,
          hasCriticalInsight: hasCritical,
          hasAttentionInsight: insights.insights.some((item) => ["high", "medium"].includes(item.severity)),
          hasBlockedOrOverdueWork: blockedTasks.length > 0 || overdueTasks.length > 0 || overdueRfis.length > 0,
        });
        statuses.push(overall);

        const catalog = reportMetricCatalog(snapshot);
        const preferredKeys = [
          ...insights.insights.flatMap((item) => item.evidence.map((entry) => entry.metric_key)),
          "financial.approved_budget", "financial.accumulated_cost", "financial.balance", "financial.exercised_percent",
          "earned_value.cpi", "earned_value.spi", "projection.actual_vs_projection_percent",
          "requisitions.overdue_deliveries", "program.physical_progress_percent", "program.planned_progress_percent", "data_quality.score",
        ];
        const perProjectEvidenceLimit = Math.max(1, Math.floor(30 / projectIds.length));
        const operationalEvidence = [
          { key: "operational.blocked_tasks", label: "Tareas bloqueadas", value: blockedTasks.length, url: `/tareas?proyecto=${projectId}` },
          { key: "operational.overdue_tasks", label: "Tareas vencidas", value: overdueTasks.length, url: `/tareas?proyecto=${projectId}` },
          { key: "operational.urgent_tasks", label: "Tareas urgentes activas", value: urgentTasks.length, url: `/tareas?proyecto=${projectId}` },
          { key: "operational.overdue_rfis", label: "RFIs vencidas", value: overdueRfis.length, url: `/proyecto/${projectId}/rfis` },
          { key: "operational.impacted_rfis", label: "RFIs con impacto registrado", value: impactedRfis.length, url: `/proyecto/${projectId}/rfis` },
        ]
          .filter((item) => item.value > 0)
          .slice(0, Math.min(4, perProjectEvidenceLimit));
        const metricKeys = [...new Set(preferredKeys)]
          .filter((key) => Object.prototype.hasOwnProperty.call(catalog, key))
          .slice(0, Math.max(1, perProjectEvidenceLimit - operationalEvidence.length));
        const projectEvidence = metricKeys.map((key): AssistantEvidence => ({
          id: `metric:${projectId}:${key}`,
          type: "metric",
          label: `${snapshot.project.name} · ${metricLabel(key)}`,
          project_id: String(projectId),
          observed_value: formatMetric(key, catalog[key as keyof typeof catalog], snapshot.project.currency),
          as_of: to,
          url: `/proyecto/${projectId}/reportes`,
        }));
        const projectOperationalEvidence = operationalEvidence.map((item): AssistantEvidence => ({
          id: `metric:${projectId}:${item.key}`,
          type: "metric",
          label: `${snapshot.project.name} · ${item.label}`,
          project_id: String(projectId),
          observed_value: String(item.value),
          as_of: to,
          url: item.url,
        }));
        allEvidence.push(...projectEvidence, ...projectOperationalEvidence);
        const missingSources = !hasSufficientData
          ? [
            ...Object.entries(snapshot.source_counts).filter(([, count]) => count === 0).map(([name]) => name),
            ...(snapshot.data_quality.score < 40 ? ["data_quality.score_below_40"] : []),
          ]
          : [];
        if (missingSources.length) {
          limitations.push(`${snapshot.project.name}: faltan o son insuficientes las fuentes ${missingSources.join(", ")}.`);
        }
        projects.push({
          project_id: projectId,
          project_name: snapshot.project.name,
          overall_status: overall,
          period: { financial_through: to, activity_from: from, activity_through: to },
          metrics: Object.fromEntries(metricKeys.map((key) => [key, catalog[key as keyof typeof catalog]])),
          deterministic_insights: insights.insights.map((item) => ({ ...item, evidence_ids: item.evidence.map((entry) => `metric:${projectId}:${entry.metric_key}`) })),
          operational: {
            active_tasks: activeTasks.length,
            blocked_tasks: blockedTasks.length,
            overdue_tasks: overdueTasks.length,
            urgent_tasks: urgentTasks.length,
            open_rfis: openRfis.length,
            overdue_rfis: overdueRfis.length,
            rfis_with_recorded_impact: impactedRfis.length,
          },
          data_quality: snapshot.data_quality,
          missing_sources: missingSources,
        });
      }
      return {
        data: { projects, as_of: to },
        evidence: allEvidence.slice(0, 30),
        statuses,
        answerStatuses: [statuses.includes("insufficient_data") ? "partial" : "answered"],
        limitations,
      };
    }

    const evidence: AssistantEvidence[] = [];
    const items: any[] = [];
    const listedProjects = await mapReadBatches(
      projectIds,
      (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id),
    );
    const listedProjectById = new Map(
      listedProjects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
    );
    if (args.name === "list_tasks") {
      const taskGroups = await mapReadBatches(
        projectIds,
        (projectId): Promise<Doc<"tareas">[]> =>
          ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", projectId)).collect(),
      );
      for (let i = 0; i < projectIds.length; i++) {
        const projectId = projectIds[i];
        const project = listedProjectById.get(String(projectId));
        const rows = taskGroups[i];
        for (const item of rows) {
          if (personIds.size && !item.asignados.some((id) => personIds.has(String(id)))) continue;
          if (parsed.status?.length && !parsed.status.some((status) => normalizeState(status) === normalizeState(item.status))) continue;
          if (parsed.priorities?.length && !parsed.priorities.some((priority) => normalizeState(priority) === normalizeState(item.prioridad))) continue;
          const due = parseProjectDate(item.fecha_limite);
          const active = taskIsActive(item.status);
          const blocked = normalizeState(item.status).includes("bloquead");
          const overdue = Boolean(active && due && due < to);
          if (parsed.overdue_only && !overdue) continue;
          if (parsed.blocked_only && !blocked) continue;
          if (parsed.open_only && !active) continue;
          if (parsed.due_within_range && (!due || due < from || due > to)) continue;
          items.push({ id: item._id, project_id: projectId, project: project?.nombre, title: item.titulo, status: item.status, priority: item.prioridad, due_date: due, active, blocked, overdue, assignee_ids: item.asignados.map(String), updated_at: item.updated_at || item.created_at });
          evidence.push({ id: `task:${item._id}`, type: "task", label: `${project?.nombre} · ${item.titulo}`, project_id: String(projectId), observed_value: `${item.status} · ${item.prioridad}${due ? ` · vence ${due}` : ""}`, as_of: to, url: `/tareas?proyecto=${projectId}&tarea=${item._id}` });
        }
      }
    } else if (args.name === "list_requisitions") {
      const reqGroups = await mapReadBatches(
        projectIds,
        (projectId): Promise<Doc<"requisiciones">[]> =>
          ctx.db.query("requisiciones").withIndex("by_proyecto", (q) => q.eq("proyecto", projectId)).collect(),
      );
      for (let i = 0; i < projectIds.length; i++) {
        const projectId = projectIds[i];
        const project = listedProjectById.get(String(projectId));
        const rows = reqGroups[i];
        for (const item of rows) {
          if (personIds.size && !personIds.has(String(item.solicitante_id)) && (!item.revisado_por_id || !personIds.has(String(item.revisado_por_id)))) continue;
          if (parsed.status?.length && !parsed.status.some((status) => [item.status, item.status_entrega, item.status_revision].some((value) => normalizeState(status) === normalizeState(value)))) continue;
          const due = parseProjectDate(item.fecha_entrega);
          const active = requisitionIsActive(item);
          const overdue = Boolean(active && due && due < to);
          if (parsed.overdue_only && !overdue) continue;
          if (parsed.open_only && !active) continue;
          if (parsed.due_within_range && (!due || due < from || due > to)) continue;
          items.push({ id: item._id, project_id: projectId, project: project?.nombre, type: item.tipo, description: item.descripcion, payment_status: item.status, delivery_status: item.status_entrega, review_status: item.status_revision, requested_date: parseProjectDate(item.fecha_solicitud), due_date: due, active, overdue, requester_id: String(item.solicitante_id), reviewer_id: item.revisado_por_id ? String(item.revisado_por_id) : undefined });
          evidence.push({ id: `requisition:${item._id}`, type: "requisition", label: `${project?.nombre} · ${requisitionLabel(item._id).slice(1)}`, project_id: String(projectId), observed_value: `${item.status} · entrega ${item.status_entrega || "N/D"}${due ? ` · vence ${due}` : ""}`, as_of: to, url: `/proyecto/${projectId}/requisiciones?requisicion=${item._id}` });
        }
      }
    } else if (args.name === "list_rfis") {
      const rfiGroups = await mapReadBatches(
        projectIds,
        (projectId): Promise<Doc<"rfis">[]> =>
          ctx.db.query("rfis").withIndex("by_proyecto_number", (q) => q.eq("proyecto", projectId)).collect(),
      );
      for (let i = 0; i < projectIds.length; i++) {
        const projectId = projectIds[i];
        const project = listedProjectById.get(String(projectId));
        const rows = rfiGroups[i];
        for (const item of rows) {
          if (personIds.size && !item.assignee_ids.some((id) => personIds.has(String(id))) && (!item.rfi_manager_id || !personIds.has(String(item.rfi_manager_id))) && !personIds.has(String(item.creator_id))) continue;
          if (parsed.status?.length && !parsed.status.some((status) => normalizeState(status) === normalizeState(item.status))) continue;
          const open = !["closed", "draft"].includes(item.status);
          const overdue = Boolean(open && item.due_date && item.due_date < to);
          const hasImpact = item.cost_impact === "yes" || item.schedule_impact === "yes";
          if (parsed.overdue_only && !overdue) continue;
          if (parsed.open_only && !open) continue;
          if (parsed.impact_only && !hasImpact) continue;
          if (parsed.due_within_range && (!item.due_date || item.due_date < from || item.due_date > to)) continue;
          items.push({ id: item._id, project_id: projectId, project: project?.nombre, code: rfiLabel(item).slice(1), subject: item.subject, status: item.status, due_date: item.due_date, open, overdue, cost_impact: item.cost_impact, cost_impact_amount: item.cost_impact_amount, schedule_impact: item.schedule_impact, schedule_impact_days: item.schedule_impact_days, assignee_ids: item.assignee_ids.map(String), manager_id: item.rfi_manager_id ? String(item.rfi_manager_id) : undefined });
          evidence.push({ id: `rfi:${item._id}`, type: "rfi", label: `${project?.nombre} · ${rfiLabel(item).slice(1)} · ${item.subject}`, project_id: String(projectId), observed_value: `${item.status}${item.due_date ? ` · vence ${item.due_date}` : ""}`, as_of: to, url: `/proyecto/${projectId}/rfis/${item._id}` });
        }
      }
    } else {
      throw new Error("Herramienta no permitida");
    }
    items.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
    const selected = items.slice(0, limit);
    const selectedIds = new Set(selected.map((item) => String(item.id)));
    return {
      data: { items: selected, total: items.length, truncated: items.length > limit },
      evidence: evidence.filter((item) => selectedIds.has(item.id.split(":")[1])).slice(0, limit),
      statuses: items.some((item) => item.overdue || item.blocked) ? ["attention"] : [],
      answerStatuses: ["answered"],
      truncated: items.length > limit,
    };
  },
});
