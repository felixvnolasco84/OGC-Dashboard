import { useMemo } from "react";
import { getFunctionName } from "convex/server";
import { useAuth } from "./clerk-stub";
import { useQuery as useProfitAndLossQuery, useQueries as useProfitAndLossQueries } from "../indirectos/convex-stub";
import { useQuery as usePlanQuery } from "../plan-viewer/convex-stub";
import { useQuery as useRfiQuery } from "../rfi/convex-stub";
import { useQuery as useTaskQuery } from "../task-filters/convex-stub";
import { useQuery as useRequisitionQuery } from "../requisiciones/convex-stub";
import { useQuery as useAuthorizationQuery } from "../authorization-documents/convex-stub";
import { calculateContractSummary } from "../../convex/estimacionRules";

type Query = Parameters<typeof getFunctionName>[0];
const empty: never[] = [];
const noop = () => {};
const params = new URLSearchParams(location.search);
const user = {
  _id: "fixture-user", clerkId: "fixture-clerk", name: "Verónica de prueba",
  email: "veronica@example.test", role: params.get("auditRole") || "admin",
  allowed_desarrollos: ["project"], allowed_sales_projects: ["sale"], organization_id: "audit-org",
};
const project = {
  _id: "project", nombre: "Edificio Alameda · obra de prueba", status: "Activo",
  moneda: "MXN", ubicacion: "Los Cabos", organization_id: "audit-org",
  presupuesto: 101517413.99, totalPresupuesto: 101517413.99, totalPagado: 20784000.15,
};
const sale = { ...project, _id: "sale", nombre: "Residencias Alameda · proyecto de ventas" };
const otherProject = { ...project, _id: "other", nombre: "Edificio Mirador · segunda obra de prueba" };
const part = {
  _id: "part", proyecto: "project", nombre: "Instalaciones hidráulicas y sanitarias",
  nivel: 3, presupuesto_aprobado: 101517413.99, pagado: 20784000.15, pagos: empty,
};
const document = {
  _id: "doc", nombre: "Anexo-contrato-cimentacion-con-revision-larga-2026.pdf",
  nombre_archivo: "Anexo-contrato-cimentacion-con-revision-larga-2026.pdf",
  proyecto: "project", sales_proyecto: "sale", type: "application/pdf", size: 1048576,
  _creationTime: 1795906800000, created_at: 1795906800000, url: null,
};
const week = [
  { _id: "week-1", partida: "Instalaciones hidráulicas y sanitarias", week_date: 46355, amount: 22827501.12 },
  { _id: "week-2", partida: "Estructura y cimentación", week_date: 46355, amount: 5325572.38 },
  { _id: "week-3", partida: "Instalaciones hidráulicas y sanitarias", week_date: 46362, amount: 11421703.99 },
];
const movement = {
  _id: "transaction", proyecto: "project", sales_proyecto: "sale", proyectoNombre: sale.nombre,
  factura: "FACTURA-DE-PRUEBA-CON-NOMBRE-LARGO", monto_total: 22827501.12,
  fecha: "28/11/2026", status: "Pagado", moneda: "MXN", pagos: empty,
};
const transactionPage = { items: [{ ...movement, conceptosCount: 0, lineItemsCount: 0, documentosCount: 0, documentsCount: 0 }], total: 1, matchedAmount: movement.monto_total, page: 1, pageSize: 25, totalPages: 1 };
const financials = {
  presupuesto_original: 101517413.99, presupuesto_aprobado: 101517413.99,
  pagado: 20784000.15, por_pagar: 80733413.84, por_gastar: 80733413.84,
};
const schedule = {
  _id: "schedule", proyecto: "project", partida: part.nombre, partida_id: part._id, peso: 100, orden: 0,
  fecha_inicio: "01/10/2026", fecha_fin: "28/11/2026",
};
const datedPart = { ...part, _id: "parent-part", nivel: 1, partida: part.nombre };
const planDetail = {
  ...schedule, _id: "schedule-detail", familia: "Montaje de red sanitaria", nivel: 2,
  programa_obra_id: schedule._id, peso: 100, orden: 0, avance_porcentaje: 35, presupuesto: 22827501.12, pagado: 5325572.38,
};
const vendor = { _id: "vendor", nombre: "Proveedor de prueba", contacto: "proveedor@example.test" };
const paginated = { results: empty, status: "Exhausted", isLoading: false, loadMore: noop };
const materialSamples = [
  { ...part, sub_partida: "Varilla corrugada para refuerzo longitudinal", presupuesto_aprobado: 12181010.19 },
  { ...part, sub_partida: "Malla electrosoldada para losas y cimentación", presupuesto_aprobado: 11146201.35 },
  { ...part, sub_partida: "Acero estructural para columnas y conexiones de montaje", presupuesto_aprobado: 8680144.73 },
];
const photoSamples = Array.from({ length: 3 }, (_, index) => ({
  _id: `photo-${index}`, client_id: `photo-${index}`, nombre: `evidencia-${index + 1}.png`,
  descripcion: `Evidencia ${index + 1}. Revisión del avance de instalaciones en el acceso principal. Se verificaron las uniones, los acabados y la limpieza del frente antes de entregar la zona al equipo de obra.`,
  url: new URL("../responsive/plan.svg", import.meta.url).href,
}));
const log = {
  _id: "bitacora-1", client_id: "entry-1", proyecto: project._id, categoria: "Instalaciones hidráulicas y sanitarias",
  partida_id: datedPart._id, familias_tags: [], responsable: user.name, fecha: "28/11/2026",
  avance_dia: "Se revisaron las pruebas de presión y los cierres de registros en los niveles superiores.",
  status: "Sin problemas", fotos: params.has("auditPhotos") ? photoSamples : empty, documentos: empty, created_by: user.clerkId,
  uploaded_at: 1795906800000, updated_at: 1795906800000, revision: 1,
};
const logs = { ...paginated, results: [log] };
const queries = new Set<string>();
const queryArgs = new Map<string, unknown>();
const missing = new Set<string>();
const attemptedWrites = new Set<string>();
Object.assign(window, { platformResponsiveFixture: { queries, queryArgs, missing, attemptedWrites } });

const filePage = { documents: [document], transacciones: empty, salesTransacciones: empty, documentTypes: [document.type], total: 1, totalSize: document.size, page: 1, pageSize: 25, totalPages: 1 };
const fileMetadata = { folders: empty, projectRootFolderId: null, documentCountsByFolder: {}, proyectos: [project], salesProjects: [sale] };
const contract = { _id: "contract", proyecto: "project", nombre: "Contrato de instalaciones", numero_contrato: "CTO-001", tipo_documento: "contrato" as const, partida_id: datedPart._id, monto: 100000, iva_tipo: "16" as const };
const contractDetail = { contract, partida: datedPart, proveedor: null, contratistaGeneral: null, summary: calculateContractSummary(contract, [], [], []), totalContratadoEnPartida: contract.monto, estimaciones: [], ordenesCambio: [], transacciones: [] };
const tracking = { estado: "sin_resultados", items: [], siguiente_cursor: null, url: "/requisiciones/seguimiento", filtros_aplicados: {}, por_obra: [], total_requisiciones: 0, revision_reporte: "fixture" };
const values: Record<string, unknown> = {
  "workspaces:session": { enabled: true, canCreate: false, active: { name: "OGC", clerkOrganizationId: "audit-org", workspaceId: null }, accessible: true },
  "workspaces:available": [{ id: "audit-org", name: "OGC" }],
  "workspaces:companyForProject": params.has("auditDenied") ? null : "audit-org",
  "users:getCurrentUser": user,
  "users:hasAccessToDesarrollo": !params.has("auditDenied"),
  "users:hasAccessToSalesProject": !params.has("auditDenied"),
  "users:getAllUsers": [user, { ...user, _id: "fixture-reader", name: "Persona lectora de prueba", role: "viewer" }],
  "desarrollos:getAll": [project, otherProject],
  "desarrollos:getAllWithMetrics": [project],
  "desarrollos:getById": project,
  "sales_projects:getAll": [sale],
  "sales_projects:getAllWithMetrics": [{ ...sale, total_ventas: 101517413.99, total_pagado: 20784000.15, total_comision: 5325572.38 }],
  "sales_projects:getById": sale,
  "project_locations:list": [{ key: "Los Cabos", name: "Los Cabos", order: 0 }],
  "partida:getById": part,
  "partida:getByNivel": [datedPart],
  "partida:getByFamily": empty,
  "documentos:getFileManagerMetadata": fileMetadata,
  "documentos:getProjectFileManagerMetadata": fileMetadata,
  "documentos:getSalesFileManagerMetadata": { ...fileMetadata, proyectos: [] },
  "documentos:getSalesProjectFileManagerMetadata": { ...fileMetadata, proyectos: [] },
  "documentos:listFileManagerDocuments": filePage,
  "sales_documentos:getAll": [document],
  "sales_documentos:getBySalesProyecto": [document],
  "sales_transacciones:getAllWithDetails": [movement],
  "sales_transacciones_queries:getAllWithDetails": [movement],
  "sales_transacciones_queries:getBySalesProyecto": [movement],
  "sales_transacciones_queries:getBySalesProyectoWithDetails": [movement],
  "projected_transactions:getByProject": week,
  "projected_transactions:getUploadMetadata": null,
  "sales_projected_transactions_queries:getBySalesProject": week,
  "sales_projected_transactions_queries:getUploadMetadata": null,
  "sales_partidas:getBySalesProject": [{ ...part, sales_proyecto: "sale" }],
  "currency_helpers:getProjectDefaultCurrency": { defaultCurrency: "MXN" },
  "currency_helpers:getSalesProjectDefaultCurrency": { defaultCurrency: "MXN" },
  "meticas_presupuesto:getByProyecto": financials,
  "sales_meticas_presupuesto:getByProyecto": financials,
  "sales_meticas_presupuesto:getFilteredMetrics": financials,
  "ingresos:getTotalsByProyecto": null,
  "ogc_movimientos:getIncomeTotalsByProyecto": null,
  "transacciones:getProgressChartData": null,
  "sales_transacciones:getProgressChartData": null,
  "transacciones:getFamiliaChartData": empty,
  "sales_transacciones:getFamiliaChartData": empty,
  "transacciones:getTopVariancePartidas": empty,
  "sales_transacciones:getTopVariancePartidas": empty,
  "transacciones:getByProyectoWithDetails": empty,
  "sales_transacciones:getByProyectoWithDetails": empty,
  "weekly_avance_real:getByProyecto": empty,
  "weekly_projected_totals:getCumulativeTotals": empty,
  "chart_configurations:getChartConfig": null,
  "sale_chart_configurations:getChartConfig": null,
  "programa_obra:getExecutionProgram": null,
  "programa_obra:getSchedulesByProyecto": [{ ...schedule, partida_id: datedPart._id }],
  "programa_obra:getDetallesByProyecto": [planDetail],
  "programa_obra:getComentariosByProyecto": empty,
  "programa_obra:getAvanceHistorialByProyecto": empty,
  "programa_obra:getMilestoneDashboard": null,
  "reportes:getPreview": {
    financial: { period_cost: 20784000.15, accumulated_income: 22827501.12, period_net_cashflow: 2043500.97 },
    earned_value: { cpi: 1.06, spi: 0.95 },
    program: { physical_progress_percent: 35, delayed_activities: 2 },
    requisitions: { overdue_deliveries: 1 }, data_quality: { score: 92 },
  },
  "reportes:listRecipients": [{ user_id: user._id, name: user.name, email: user.email, role: user.role }],
  "reportes:listRuns": empty,
  "reportes:listSubscriptions": empty,
  "budgetCreationHistory:list": { page: empty, isDone: true, continueCursor: "" },
  "proveedores:getAll": [vendor],
  "proveedores:getByProyectoWithStats": [vendor],
  "transacciones:getTotalsByProyecto": null,
  "transacciones:listTableByProyecto": transactionPage,
  "transacciones:listTableGlobal": transactionPage,
  "sales_transacciones:listTableGlobal": transactionPage,
  "sales_transacciones:listTableBySalesProyecto": transactionPage,
  "bitacoraOffline:getOfflineBootstrap": {
    user, project, partidas: [datedPart], assignableUsers: [user], latestVersion: 0,
    verifiedAt: 1795906800000, expiresAt: 1796511600000,
  },
  "assistant:listConversations": empty,
  "projectionImportHistory:isManaged": false,
  "requisicion_history:getUnreadSummary": { total: 0 },
  "requisicion_history:getUnreadRequisiciones": {},
  "tareas:getAllUnreadSummary": { total: 0 },
  "notifications:getUnreadSummary": { total: 0, mentions: 0, byModule: {} },
  "notifications:getFeed": [],
  "mentions:getMentionableUsers": [],
  "rfis:getUnreadSummary": { total: 0 },
  "planos:getRevisions": [],
  "subcontratistas:getContractsSummaryByProyecto": { contracts: [], partidaContractTotals: {} },
  "subcontratistas:getContractDetail": contractDetail,
  "mcpRequisitions:settings": { status: "no_disponible" },
  "requisitionTracking:projects": [project],
  "requisitionTracking:page": tracking,
  "requisitionTracking:report": tracking,
  "pagos:getPaymentsByDateRange": { paymentsByPartida: {} },
};

function read(name: string, args?: unknown) {
  if (args === "skip") return undefined;
  queries.add(name);
  queryArgs.set(name, args);
  if (params.get("auditFailure") === "taskNotifications" && name === "tareas:getAllUnreadSummary") throw new Error("Tiempo de ejecución simulado");
  if (params.get("auditFailure") === "assistant" && name === "assistant:listConversations") throw new Error("Tiempo de ejecución simulado");
  if (params.get("auditFailure") === "trackingSummary" && name === "requisitionTracking:report") return new Error("Tiempo de ejecución simulado");
  if (name === "partida:getByFamily" && params.has("auditDashboardData") && (args as { family?: string })?.family === "ACERO") return materialSamples;
  if (Object.hasOwn(values, name)) return values[name];
  missing.add(name);
  return undefined;
}

export function useQuery(query: Query, args?: unknown): unknown {
  const name = getFunctionName(query);
  const isPnl = ["desarrollos:getPnlSummaryScope", "desarrollos:getControlSummaryScope", "ogc_movimientos:getAll"].includes(name);
  const isPlan = name.startsWith("planos:") && /^planos:get(ByProject|FoldersByProject|MentionableUsers|Detail|UnreadMentionCount|MentionNotifications)$/.test(name);
  const isRfi = /^rfis:(getDetail|listByProject|getFormOptions)$/.test(name);
  const isTask = /^tareas:(getAllAccessible|getCatalogs|getOrganizationScopes|getAssignableUsersByProjects|getAssignableUsersForOrganization|getAllNotifications)$/.test(name) || name === "partida:getByProjects";
  const isRequisition = /^requisiciones:(getByProyecto|getEmailRecipients|getNotificationEventsByProyecto)$/.test(name);
  const isAuthorization = /^(autorizaciones_obra:(getAllUsers|getByProyecto|getTramitesByProyecto|getHistorial)|subcontratistas:(getContratistasGeneralesByProyecto|getByProyecto)|imss_siroc:(getConfigByProyecto|getPagosCuotaByProyecto))$/.test(name);
  const pnl = useProfitAndLossQuery(query, isPnl ? args : "skip");
  const plans = usePlanQuery(query, isPlan ? args : "skip");
  const rfi = useRfiQuery(query, isRfi ? args : "skip");
  const task = useTaskQuery(query, isTask ? args : "skip");
  const requisitions = useRequisitionQuery(query, isRequisition ? args : "skip");
  const authorizations = useAuthorizationQuery(query, isAuthorization ? args : "skip");
  if (args === "skip") return undefined;
  queries.add(name);
  if (isPnl) return pnl;
  if (isPlan) return plans;
  if (isRfi) return rfi;
  if (isTask) return task;
  if (isRequisition) return requisitions;
  if (isAuthorization) return authorizations;
  return read(name, args);
}

export function usePaginatedQuery(query: Query, args?: unknown) {
  if (args === "skip") return paginated;
  const name = getFunctionName(query);
  queries.add(name);
  if (name === "bitacora:getLogEntriesByProject") return logs;
  return paginated;
}

export function useQueries(requests: Record<string, { query: Query; args: unknown }>) {
  const pnlRequests = useMemo(
    () => Object.fromEntries(Object.entries(requests).filter(([, { query }]) => ["desarrollos:getPnlProjectSummary", "desarrollos:getProfitabilityProjectSummary", "desarrollos:getControlProjectSummary", "ogc_movimientos:getAll"].includes(getFunctionName(query)))),
    [requests],
  );
  const pnl = useProfitAndLossQueries(pnlRequests);
  for (const { query, args } of Object.values(pnlRequests)) {
    const name = getFunctionName(query);
    queries.add(name);
    queryArgs.set(name, args);
  }
  return { ...Object.fromEntries(Object.entries(requests).filter(([key]) => !(key in pnlRequests)).map(([key, { query, args }]) => [key, read(getFunctionName(query), args)])), ...pnl };
}

export function useConvexAuth() {
  return { isAuthenticated: useAuth().isSignedIn, isLoading: false };
}
export const Authenticated = ({ children }: { children?: unknown }) => useConvexAuth().isAuthenticated ? children : null;
export const Unauthenticated = ({ children }: { children?: unknown }) => useConvexAuth().isAuthenticated ? null : children;
export const AuthLoading = () => null;

function write(name: string) {
  // The app requests these bookkeeping operations when mounting. Everything
  // else is rejected, including writes triggered by the person running the audit.
  if (["users:storeUser", "rfis:markAsRead", "planos:markMentionNotificationsRead", "notifications:markEntityRead"].includes(name)) return Promise.resolve({ has_more: false });
  attemptedWrites.add(name);
  return Promise.reject(new Error(`Escritura bloqueada en la auditoría: ${name}`));
}
const callbacks = new Map<string, () => Promise<unknown>>();
export function useMutation(query: Query) {
  const name = getFunctionName(query);
  if (!callbacks.has(name)) callbacks.set(name, () => write(name));
  return callbacks.get(name)!;
}
export const useAction = useMutation;

export class ConvexReactClient {
  query = async (query: Query, args?: unknown) => read(getFunctionName(query), args);
  mutation = async (query: Query) => write(getFunctionName(query));
  action = this.mutation;
  connectionState = () => ({ isWebSocketConnected: true });
  subscribeToConnectionState = () => noop;
}
const client = new ConvexReactClient();
export const useConvex = () => client;
export const useConvexConnectionState = client.connectionState;
