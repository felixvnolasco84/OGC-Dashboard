import { useMemo, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import { rfiReviewSnapshot } from "../../convex/rfiReviewSnapshot";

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

const users = [
  {
    _id: "user-ana",
    clerkId: "clerk-ana",
    name: "Ana López",
    email: "ana.lopez@ogc.mx",
    role: "admin",
    identity_incomplete: false,
  },
  {
    _id: "user-luis",
    clerkId: "clerk-luis",
    name: "Luis Pérez",
    email: "luis.perez@ogc.mx",
    role: "user",
    identity_incomplete: false,
  },
  {
    _id: "user-carla",
    clerkId: "clerk-carla",
    name: "Carla Ruiz",
    email: "carla.ruiz@constructora.mx",
    role: "contratista",
    identity_incomplete: false,
  },
  {
    _id: "user-roberto",
    clerkId: "clerk-roberto",
    name: "Roberto Díaz",
    email: "roberto.diaz@ogc.mx",
    role: "finance",
    identity_incomplete: false,
  },
];

const now = Date.UTC(2026, 11, 7, 19, 30);

const notifications = [
  {
    _id: "notif-1",
    source_table: "mention_notifications",
    module: "tareas",
    module_label: "Tareas",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "Revisar estimación de instalaciones hidráulicas",
    target_url: "/proyecto/proj-1/tareas?tarea=task-1",
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    comment_excerpt: "@Ana López ¿podemos validar los precios unitarios antes del cierre semanal?",
    created_at: now - 15 * 60 * 1000,
    is_unread: true,
  },
  {
    _id: "notif-2",
    source_table: "mention_notifications",
    module: "rfis",
    module_label: "RFIs",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "RFI-014 · Confirmación de armado en losa nivel 3",
    target_url: "/proyecto/proj-1/rfis/rfi-14?tab=responses",
    actor_id: "user-carla",
    actor_name: "Carla Ruiz",
    comment_excerpt: "@Ana López @Luis Pérez adjunto el detalle estructural revisado en campo.",
    created_at: now - 48 * 60 * 1000,
    is_unread: true,
  },
  {
    _id: "notif-3",
    source_table: "mention_notifications",
    module: "bitacora_foto",
    module_label: "Bitácora",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "Colado de muro norte · Nivel 2",
    context_label: "Fotografía",
    target_url: "/proyecto/proj-1/bitacora?photo=photo-1",
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    comment_excerpt: "@Ana López verificar el apuntalamiento antes de retirar la cimbra.",
    created_at: now - 2 * 60 * 60 * 1000,
    is_unread: true,
  },
  {
    _id: "notif-4",
    source_table: "mention_notifications",
    module: "programa_obra",
    module_label: "Programa de Obra",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "Estructura",
    context_label: "Partida",
    target_url: "/proyecto/proj-1/programa?commentType=partida&commentParent=schedule-1",
    actor_id: "user-roberto",
    actor_name: "Roberto Díaz",
    comment_excerpt: "@Ana López ajustar fecha fin por entrega de acero de refuerzo.",
    created_at: now - 4 * 60 * 60 * 1000,
    is_unread: true,
  },
  {
    _id: "notif-5",
    source_table: "mention_notifications",
    module: "requisiciones",
    module_label: "Requisiciones",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "REQ-042",
    target_url: "/proyecto/proj-1/requisiciones?requisicion=req-42",
    actor_id: "user-roberto",
    actor_name: "Roberto Díaz",
    comment_excerpt: "Pago programado para mañana; @Ana López confirmar recepción en obra.",
    created_at: now - 24 * 60 * 60 * 1000,
    read_at: now - 20 * 60 * 60 * 1000,
    is_unread: false,
  },
  {
    _id: "notif-6",
    source_table: "mention_notifications",
    module: "planos",
    module_label: "Planos",
    proyecto: "proj-1",
    proyecto_nombre: "Torre Norte",
    target_title: "A-102 · Planta Arquitectónica Nivel 2",
    context_label: "Página 1",
    target_url: "/proyecto/proj-1/planos/plano-1?annotation=ann-1",
    actor_id: "user-carla",
    actor_name: "Carla Ruiz",
    comment_excerpt: "@Ana López revisar eje C-4 por cruce con ducto de aire.",
    created_at: now - 48 * 60 * 60 * 1000,
    read_at: now - 40 * 60 * 60 * 1000,
    is_unread: false,
  },
];

const rfi = {
  _id: "rfi-14",
  _creationTime: now - 3 * 24 * 60 * 60 * 1000,
  proyecto: "proj-1",
  prefix: "RFI",
  number: 14,
  revision_number: 0,
  creator_id: "user-carla",
  rfi_manager_id: "user-ana",
  subject: "Confirmación de armado en losa nivel 3",
  question: "¿Se aprueba la sustitución de varilla #5 por #6 en nervaduras del eje B?",
  background: "Por disponibilidad en sitio se propone el ajuste manteniendo el área de acero equivalente.",
  status: "open",
  assignee_ids: ["user-ana", "user-luis"],
  required_assignee_ids: ["user-ana"],
  distribution_user_ids: ["user-carla"],
  due_date: "2026-12-12",
  is_private: false,
  cost_impact: "no",
  schedule_impact: "no",
  created_at: now - 3 * 24 * 60 * 60 * 1000,
  updated_at: now - 30 * 60 * 1000,
};

const rfiResponses = [
  {
    _id: "resp-1",
    rfi_id: "rfi-14",
    proyecto: "proj-1",
    author_id: "user-luis",
    author_name: "Luis Pérez",
    body: "Se valida el cambio de diámetro conservando la separación indicada. @Carla Ruiz favor de registrar el frente en bitácora antes del colado.",
    mentioned_user_ids: ["user-carla"],
    mentioned_users: [
      {
        user_id: "user-carla",
        name: "Carla Ruiz",
        email: "carla.ruiz@constructora.mx",
        start: 62,
        end: 73,
        label: "@Carla Ruiz",
      },
    ],
    is_official: true,
    created_at: now - 2 * 60 * 60 * 1000,
    updated_at: now - 2 * 60 * 60 * 1000,
    attachments: [],
  },
];

const photoComments = [
  {
    _id: "pc-1",
    photo_id: "photo-1",
    user_id: "user-ana",
    user_name: "Ana López",
    comment: "@Luis Pérez por favor confirmar el recubrimiento libre en la cara norte antes del vaciado.",
    mentioned_user_ids: ["user-luis"],
    mentioned_users: [
      {
        user_id: "user-luis",
        name: "Luis Pérez",
        email: "luis.perez@ogc.mx",
        start: 0,
        end: 11,
        label: "@Luis Pérez",
      },
    ],
    created_at: now - 3 * 60 * 60 * 1000,
    revision: 1,
    can_manage: true,
  },
];

const programComments = [
  {
    _id: "prog-c-1",
    proyecto: "proj-1",
    parent_type: "partida",
    parent_id: "schedule-1",
    comentario: "@Ana López coordinar inspección estructural previa al colado del nivel 2.",
    mentioned_user_ids: ["user-ana"],
    mentioned_users: [
      {
        user_id: "user-ana",
        name: "Ana López",
        email: "ana.lopez@ogc.mx",
        start: 0,
        end: 10,
        label: "@Ana López",
      },
    ],
    fecha_inicio: "08/12/2026",
    fecha_fin: "12/12/2026",
    created_by_name: "Roberto Díaz",
    created_at: now - 5 * 60 * 60 * 1000,
    revision: 1,
  },
];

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
      case "mentions:getMentionableUsers":
        return users;
      case "mentions:getNotifications":
        return notifications;
      case "mentions:getUnreadCount":
        return notifications.filter((item) => item.is_unread).length;
      case "rfis:getDetail":
        return {
          rfi: {
            ...rfi,
            code: "RFI-014",
            derived_status: "open",
            manager: users[0],
            creator: users[2],
            assignees: [users[0], users[1]],
            official_response_count: 1,
            response_count: rfiResponses.length,
            attachment_count: 0,
            last_activity_at: rfi.updated_at,
            is_unread: false,
            is_my_responsibility: true,
          },
          review_snapshot: rfiReviewSnapshot(rfi, rfiResponses, []),
          responses: rfiResponses,
          attachments: [],
          history: [],
          permissions: {
            can_edit: false,
            can_delete: false,
            can_submit: false,
            can_open: false,
            can_respond: true,
            can_mark_official: false,
            can_close: true,
            can_reopen: false,
            can_attach: true,
          },
        };
      case "rfis:getFormOptions":
        return {
          project: { _id: "proj-1", nombre: "Torre Norte" },
          current_user: users[0],
          can_create: true,
          users,
          partidas: [{ _id: "part-1", nombre: "Estructura", nivel: 1 }],
        };
      case "bitacora:getPhotoCommentContext":
        return { available: true, canCreate: true, proyectoId: "proj-1" };
      case "bitacora:getPhotoComments":
        return photoComments;
      case "programa_obra:getComentarioContext":
        return { available: true, canWrite: true };
      case "programa_obra:getComentariosByProyecto":
        return programComments;
      default:
        return [];
    }
  }, [name, args === "skip"]);
}

export function useMutation(reference: Parameters<typeof getFunctionName>[0]) {
  const name = getFunctionName(reference);
  return useMemo(
    () => async (_args: Row) => {
      if (name === "mentions:markRead") {
        return { success: true, updated: 0, has_more: false };
      }
      publish();
      return { success: true, changed: true };
    },
    [name],
  );
}
