export const RFI_EMAIL_NOTIFICATION_TYPES = [
  "submitted_for_review",
  "opened",
  "response_added",
  "official_response_selected",
  "closed",
  "reopened",
  "due_soon",
  "due_today",
  "overdue",
] as const;

export type RfiEmailNotificationType =
  (typeof RFI_EMAIL_NOTIFICATION_TYPES)[number];

export type RfiEmailTemplateData = {
  type: RfiEmailNotificationType;
  recipientName: string;
  actorName: string;
  projectName: string;
  rfiCode: string;
  rfiSubject: string;
  rfiQuestion?: string;
  statusLabel: string;
  dueDate?: string;
  detail?: string;
  rfiUrl: string;
  logoUrl: string;
  occurredAt: number;
  mockPosition?: { current: number; total: number };
};

export const RFI_EMAIL_NOTIFICATION_MATRIX: ReadonlyArray<{
  type: RfiEmailNotificationType;
  label: string;
  actorAction: string;
  subject: string;
  headline: string;
  defaultDetail: string;
}> = [
  {
    type: "submitted_for_review",
    label: "Revisión solicitada",
    actorAction: "envió una RFI a revisión",
    subject: "RFI pendiente de revisión",
    headline: "RFI PENDIENTE DE REVISIÓN",
    defaultDetail:
      "Se envió esta RFI para tu revisión como responsable antes de abrirla al equipo.",
  },
  {
    type: "opened",
    label: "RFI abierta",
    actorAction: "abrió una RFI",
    subject: "Nueva RFI abierta para respuesta",
    headline: "NUEVA RFI ABIERTA",
    defaultDetail:
      "La RFI fue revisada y abierta. Consulta la pregunta y registra tu respuesta antes de la fecha límite.",
  },
  {
    type: "response_added",
    label: "Nueva respuesta",
    actorAction: "agregó una respuesta",
    subject: "Nueva respuesta en RFI",
    headline: "NUEVA RESPUESTA EN RFI",
    defaultDetail: "Se registró una nueva respuesta en la conversación de esta RFI.",
  },
  {
    type: "official_response_selected",
    label: "Respuesta oficial",
    actorAction: "marcó una respuesta oficial",
    subject: "Respuesta oficial seleccionada en RFI",
    headline: "RESPUESTA OFICIAL REGISTRADA",
    defaultDetail:
      "El responsable seleccionó una respuesta oficial para esta RFI.",
  },
  {
    type: "closed",
    label: "RFI cerrada",
    actorAction: "cerró una RFI",
    subject: "RFI cerrada",
    headline: "RFI CERRADA",
    defaultDetail:
      "Esta RFI fue cerrada con respuesta oficial registrada.",
  },
  {
    type: "reopened",
    label: "RFI reabierta",
    actorAction: "reabrió una RFI",
    subject: "RFI reabierta",
    headline: "RFI REABIERTA",
    defaultDetail:
      "Esta RFI volvió a estado abierto para dar seguimiento adicional.",
  },
  {
    type: "due_soon",
    label: "Próxima a vencer",
    actorAction: "envió un recordatorio",
    subject: "Una RFI vence en los próximos 3 días",
    headline: "RFI PRÓXIMA A VENCER",
    defaultDetail:
      "Quedan pocos días para responder y cerrar esta RFI.",
  },
  {
    type: "due_today",
    label: "Vence hoy",
    actorAction: "envió un recordatorio",
    subject: "Una RFI vence hoy",
    headline: "ESTA RFI VENCE HOY",
    defaultDetail:
      "La fecha límite de esta RFI es hoy. Revisa las respuestas pendientes.",
  },
  {
    type: "overdue",
    label: "RFI vencida",
    actorAction: "detectó una RFI vencida",
    subject: "Una RFI está vencida",
    headline: "RFI VENCIDA SIN CERRAR",
    defaultDetail:
      "La fecha límite ya pasó y esta RFI continúa abierta.",
  },
];

const COLORS = {
  background: "#FAFAFA",
  gray: "#716F6D",
  black: "#1D2436",
  white: "#FFFFFF",
  border: "#E5E3E1",
  avatar: "#EEEDEB",
} as const;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(value?: string) {
  if (!value) return "Sin fecha límite";
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

function formatDateTime(value: number) {
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function initials(value: string) {
  return (
    value
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "OG"
  );
}

function eventCopy(data: RfiEmailTemplateData) {
  const config = RFI_EMAIL_NOTIFICATION_MATRIX.find(
    (item) => item.type === data.type,
  );
  if (!config) {
    throw new Error(`Unsupported RFI notification type: ${data.type}`);
  }
  return {
    ...config,
    detail: data.detail?.trim() || config.defaultDetail,
  };
}

export function getRfiEmailSubject(data: RfiEmailTemplateData) {
  const copy = eventCopy(data);
  const prefix = data.mockPosition
    ? `[MOCK ${String(data.mockPosition.current).padStart(2, "0")}/${String(data.mockPosition.total).padStart(2, "0")}] `
    : "";
  return `${prefix}${copy.subject} · ${data.rfiCode} ${data.rfiSubject}`;
}

export function renderRfiEmail(data: RfiEmailTemplateData) {
  const copy = eventCopy(data);
  const recipientName = escapeHtml(data.recipientName || "Equipo OGC");
  const actorName = escapeHtml(data.actorName || "OGC Dashboard");
  const projectName = escapeHtml(data.projectName || "Proyecto");
  const rfiTitle = escapeHtml(`${data.rfiCode} · ${data.rfiSubject}`);
  const rfiQuestion = data.rfiQuestion ? escapeHtml(data.rfiQuestion) : "";
  const detail = escapeHtml(copy.detail);
  const rfiUrl = escapeHtml(data.rfiUrl);
  const logoUrl = escapeHtml(data.logoUrl);
  const actorInitials = escapeHtml(initials(data.actorName));
  const meta = [data.rfiCode, data.statusLabel, formatDate(data.dueDate)]
    .filter(Boolean)
    .map((item) => escapeHtml(String(item)));
  const mockLabel = data.mockPosition
    ? `<div style="margin:0 0 16px;color:${COLORS.gray};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;">Plantilla mock ${data.mockPosition.current} de ${data.mockPosition.total} · ${escapeHtml(copy.label)}</div>`
    : "";

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:${COLORS.background};color:${COLORS.black};font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.headline)} · ${rfiTitle}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;background:${COLORS.background};">
      <tr>
        <td align="center" style="padding:40px 18px 24px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:680px;">
            <tr>
              <td style="padding:0 0 28px 2px;">
                <img src="${logoUrl}" width="58" height="58" alt="OGC" style="display:block;width:58px;height:58px;object-fit:contain;border:0;" />
              </td>
            </tr>
            <tr>
              <td style="background:${COLORS.white};border:1px solid ${COLORS.border};border-radius:14px;padding:34px 40px 38px;">
                ${mockLabel}
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td valign="top" style="padding:0 20px 28px 0;font-size:16px;line-height:1.5;color:${COLORS.black};">${projectName}</td>
                    <td valign="top" align="right" style="padding:0 0 28px;">
                      <table role="presentation" cellspacing="0" cellpadding="0" align="right">
                        <tr>
                          <td valign="top"><div style="width:46px;height:46px;border-radius:50%;background:${COLORS.avatar};color:${COLORS.gray};font-size:14px;line-height:46px;text-align:center;">${actorInitials}</div></td>
                          <td valign="top" style="padding-left:13px;text-align:left;">
                            <div style="font-size:16px;line-height:1.35;color:${COLORS.gray};">${actorName}</div>
                            <div style="font-size:12px;line-height:1.5;color:${COLORS.gray};">${escapeHtml(copy.actorAction)}</div>
                            <div style="font-size:12px;line-height:1.5;color:${COLORS.gray};">${escapeHtml(formatDateTime(data.occurredAt))}</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
                <div style="margin:14px 0 22px;color:${COLORS.gray};font-size:12px;font-weight:700;letter-spacing:1.7px;line-height:1.45;">${escapeHtml(copy.headline)}</div>
                <div style="margin:0 0 9px;color:${COLORS.gray};font-size:14px;line-height:1.5;">${meta.join(" &nbsp;·&nbsp; ")}</div>
                <h1 style="margin:0 0 26px;color:${COLORS.black};font-size:25px;font-weight:400;line-height:1.28;">${rfiTitle}</h1>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;background:${COLORS.background};border-left:4px solid ${COLORS.gray};">
                  <tr>
                    <td style="padding:22px 20px;">
                      <div style="margin:0 0 12px;color:${COLORS.gray};font-size:11px;font-weight:700;letter-spacing:1.4px;">DETALLE</div>
                      <div style="color:${COLORS.black};font-size:14px;line-height:1.55;">${detail}</div>
                      ${rfiQuestion ? `<div style="margin-top:12px;color:${COLORS.gray};font-size:13px;line-height:1.5;">${rfiQuestion}</div>` : ""}
                    </td>
                  </tr>
                </table>
                <div style="margin:30px 0 0;color:${COLORS.gray};font-size:13px;line-height:1.5;">Hola ${recipientName}, este aviso corresponde a una RFI bajo tu seguimiento.</div>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:28px;">
                  <tr>
                    <td bgcolor="${COLORS.black}" style="border-radius:6px;">
                      <a href="${rfiUrl}" style="display:inline-block;padding:14px 25px;color:${COLORS.white};font-size:14px;font-weight:700;text-decoration:none;">Ver RFI en OGC</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:22px 14px 0;color:${COLORS.gray};font-size:11px;line-height:1.5;">
                Este correo fue enviado automáticamente por OGC Dashboard.<br />No respondas a este mensaje.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildRfiEmailMockData(
  type: RfiEmailNotificationType,
  position: { current: number; total: number },
  overrides: Partial<RfiEmailTemplateData> = {},
): RfiEmailTemplateData {
  const due = new Date();
  due.setDate(due.getDate() + (type === "overdue" ? -2 : type === "due_today" ? 0 : 3));
  const dueDate = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`;

  return {
    type,
    recipientName: "Felix Nolasco",
    actorName:
      type === "due_soon" || type === "due_today" || type === "overdue"
        ? "OGC Dashboard"
        : "Gerardo Acosta",
    projectName: "Larena - Acceso",
    rfiCode: "RFI-014",
    rfiSubject: "Especificación de refuerzo en losa de cimentación",
    rfiQuestion:
      "Confirmar si el armado en zona norte mantiene varilla del #5 @ 15 cm según plano E-04.",
    statusLabel:
      type === "submitted_for_review"
        ? "En revisión"
        : type === "closed"
          ? "Cerrada"
          : type === "overdue"
            ? "Vencida"
            : "Abierta",
    dueDate,
    rfiUrl: "https://dashboard.ogc.mx/proyecto/123/rfis/456",
    logoUrl: "https://dashboard.ogc.mx/OGC-LOGO.svg",
    occurredAt: Date.now(),
    mockPosition: position,
    ...overrides,
  };
}
