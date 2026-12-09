import { useMemo, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";

type Row = Record<string, any>;

let tick = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const publish = () => {
  tick += 1;
  listeners.forEach((listener) => listener());
};

const now = Date.UTC(2026, 11, 8, 9, 0);

const users = [
  {
    _id: "user-ana",
    clerkId: "clerk-ana",
    name: "Ana López",
    email: "ana.lopez@ogc.mx",
    role: "admin",
  },
  {
    _id: "user-luis",
    clerkId: "clerk-luis",
    name: "Luis Pérez",
    email: "luis.perez@ogc.mx",
    role: "user",
  },
  {
    _id: "user-carla",
    clerkId: "clerk-carla",
    name: "Carla Ruiz",
    email: "carla.ruiz@constructora.mx",
    role: "contratista",
  },
  {
    _id: "user-roberto",
    clerkId: "clerk-roberto",
    name: "Roberto Díaz",
    email: "roberto.diaz@ogc.mx",
    role: "finance",
  },
];

const project = {
  _id: "proj-1",
  nombre: "Torre Norte",
  descripcion: "Desarrollo residencial",
  image: "",
  organization_id: "org-1",
};

const feedItems = [
  {
    id: "in_app:rfi-1",
    source: "in_app",
    source_id: "rfi-inapp-1",
    kind: "activity",
    module: "rfis",
    module_label: "RFIs",
    event_type: "submitted_for_review",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    entity_id: "rfi-14",
    target_title: "RFI-014 · Armado de losa nivel 3",
    action_text: "envió una RFI a tu revisión",
    excerpt: "Confirmar si se mantiene varilla del #5 @ 15 cm en zona norte.",
    target_url: "/proyecto/proj-1/rfis/rfi-14",
    actor_name: "Carla Ruiz",
    created_at: now - 12 * 60 * 1000,
    is_unread: true,
  },
  {
    id: "mention:tarea-1",
    source: "mention",
    source_id: "mention-t1",
    kind: "mention",
    module: "tareas",
    module_label: "Tareas",
    event_type: "mention",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    entity_id: "task-1",
    target_title: "Validar estimación hidráulica",
    action_text: "te mencionó en",
    excerpt: "@Ana López ¿validamos los precios unitarios antes del cierre?",
    target_url: "/proyecto/proj-1/tareas?tarea=task-1",
    actor_name: "Luis Pérez",
    created_at: now - 28 * 60 * 1000,
    is_unread: true,
  },
  {
    id: "tarea:hist-2",
    source: "tarea",
    source_id: "hist-2",
    kind: "activity",
    module: "tareas",
    module_label: "Tareas",
    event_type: "assignment",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    entity_id: "task-2",
    target_title: "Minuta semanal de obra",
    action_text: "te asignó a la tarea",
    context_label: "En progreso",
    target_url: "/proyecto/proj-1/tareas?tarea=task-2",
    actor_name: "Roberto Díaz",
    created_at: now - 55 * 60 * 1000,
    is_unread: true,
  },
  {
    id: "requisicion:del-1",
    source: "requisicion",
    source_id: "del-1",
    kind: "activity",
    module: "requisiciones",
    module_label: "Requisiciones",
    event_type: "review_approved",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    entity_id: "req-1",
    target_title: "REQ-042 · Acero de refuerzo 3/8\"",
    action_text: "aprobó la requisición",
    excerpt: "Autorizada para programación de pago esta semana.",
    context_label: "En proceso",
    target_url: "/proyecto/proj-1/requisiciones?requisicion=req-1",
    actor_name: "Roberto Díaz",
    created_at: now - 2 * 60 * 60 * 1000,
    is_unread: true,
  },
  {
    id: "in_app:plano-1",
    source: "in_app",
    source_id: "plano-inapp-1",
    kind: "activity",
    module: "planos",
    module_label: "Planos",
    event_type: "annotation_resolved",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    entity_id: "plano-1",
    target_title: "E-04 · Planta Estructural N3",
    action_text: "resolvió una anotación en página 2",
    excerpt: "Actualizada la cota del eje C-4 conforme a revisión.",
    target_url: "/proyecto/proj-1/planos/plano-1?annotation=ann-1",
    actor_name: "Luis Pérez",
    created_at: now - 4 * 60 * 60 * 1000,
    is_unread: false,
  },
];

const rfis = [
  {
    _id: "rfi-14",
    proyecto: "proj-1",
    prefix: "RFI",
    number: 14,
    revision_number: 0,
    code: "RFI-014",
    subject: "Confirmación de armado en losa nivel 3",
    question: "Confirmar si se mantiene varilla del #5 @ 15 cm en zona norte.",
    status: "open",
    derived_status: "overdue",
    due_date: "2026-12-05",
    created_at: now - 5 * 86_400_000,
    updated_at: now - 12 * 60 * 1000,
    last_activity_at: now - 12 * 60 * 1000,
    is_unread: true,
    is_my_responsibility: true,
    creator_id: "user-carla",
    rfi_manager_id: "user-ana",
    assignee_ids: ["user-luis"],
    required_assignee_ids: [],
    distribution_user_ids: [],
    cost_impact: "no",
    schedule_impact: "yes",
    is_private: false,
    official_response_count: 0,
    response_count: 1,
    attachment_count: 1,
    first_attachment: { nombre: "Detalle-E04.pdf" },
    manager: users[0],
    creator: users[2],
    assignees: [users[1]],
  },
  {
    _id: "rfi-13",
    proyecto: "proj-1",
    prefix: "RFI",
    number: 13,
    revision_number: 0,
    code: "RFI-013",
    subject: "Especificación de impermeabilizante en azotea",
    question: "Validar ficha técnica propuesta para pretil perimetral.",
    status: "pending_manager_review",
    derived_status: "pending_manager_review",
    due_date: "2026-12-12",
    created_at: now - 2 * 86_400_000,
    updated_at: now - 35 * 60 * 1000,
    last_activity_at: now - 35 * 60 * 1000,
    is_unread: true,
    is_my_responsibility: true,
    creator_id: "user-luis",
    rfi_manager_id: "user-ana",
    assignee_ids: ["user-carla"],
    required_assignee_ids: [],
    distribution_user_ids: [],
    cost_impact: "unknown",
    schedule_impact: "no",
    is_private: false,
    official_response_count: 0,
    response_count: 0,
    attachment_count: 0,
    first_attachment: null,
    manager: users[0],
    creator: users[1],
    assignees: [users[2]],
  },
  {
    _id: "rfi-12",
    proyecto: "proj-1",
    prefix: "RFI",
    number: 12,
    revision_number: 0,
    code: "RFI-012",
    subject: "Altura de registro pluvial en acceso",
    question: "Confirmar nivel de rasante definitivo.",
    status: "closed",
    derived_status: "closed",
    due_date: "2026-12-01",
    created_at: now - 9 * 86_400_000,
    updated_at: now - 3 * 86_400_000,
    last_activity_at: now - 3 * 86_400_000,
    is_unread: false,
    is_my_responsibility: false,
    creator_id: "user-carla",
    rfi_manager_id: "user-luis",
    assignee_ids: ["user-ana"],
    required_assignee_ids: [],
    distribution_user_ids: [],
    cost_impact: "no",
    schedule_impact: "no",
    is_private: false,
    official_response_count: 1,
    response_count: 2,
    attachment_count: 0,
    first_attachment: null,
    manager: users[1],
    creator: users[2],
    assignees: [users[0]],
  },
];

export function useConvexAuth() {
  return { isAuthenticated: true, isLoading: false };
}

export function useConvexConnectionState() {
  useSyncExternalStore(subscribe, () => tick);
  return { isWebSocketConnected: true };
}

export function useQuery(
  reference: Parameters<typeof getFunctionName>[0],
  args?: unknown,
) {
  useSyncExternalStore(subscribe, () => tick);
  const name = getFunctionName(reference);
  return useMemo(() => {
    if (args === "skip") return undefined;
    switch (name) {
      case "users:getCurrentUser":
        return users[0];
      case "desarrollos:getById":
        return project;
      case "desarrollos:getAll":
        return [project];
      case "notifications:getFeed":
        return feedItems;
      case "notifications:getUnreadSummary":
        return {
          total: 4,
          mentions: 1,
          byModule: {
            tareas: 2,
            rfis: 1,
            requisiciones: 1,
            planos: 0,
            bitacora_foto: 0,
            programa_obra: 0,
          },
        };
      case "rfis:listByProject":
        return rfis;
      case "rfis:getUnreadSummary":
        return {
          total: 2,
          hasOverdue: true,
          hasActionRequired: true,
          hasUpdates: true,
        };
      case "rfis:getFormOptions":
        return {
          project: { _id: "proj-1", nombre: "Torre Norte" },
          current_user: users[0],
          can_create: true,
          users,
          partidas: [{ _id: "part-1", nombre: "Estructura", nivel: 1 }],
        };
      case "requisicion_history:getUnreadSummary":
        return { total: 1, hasNew: true, hasUpdated: false };
      case "tareas:getAllUnreadSummary":
        return {
          total: 2,
          hasAssignments: true,
          hasMentions: true,
          hasComments: false,
          hasUpdates: false,
        };
      default:
        return [];
    }
  }, [name, args === "skip"]);
}

export function useMutation(_reference: Parameters<typeof getFunctionName>[0]) {
  return useMemo(
    () => async (_args: Row) => {
      publish();
      return { success: true, updated: 1 };
    },
    [],
  );
}
