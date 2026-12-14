import { useEffect } from "react";
import { useLocation } from "react-router";

export const APP_TITLE = "OGC Dashboard";

const ROUTE_TITLES: Array<{ pattern: RegExp; title: string }> = [
  { pattern: /^\/$/, title: "Inicio" },
  { pattern: /^\/sign-in/, title: "Iniciar sesión" },
  { pattern: /^\/sign-up/, title: "Crear cuenta" },
  { pattern: /^\/accept-invitation/, title: "Aceptar invitación" },
  { pattern: /^\/proyectos\/?$/, title: "Proyectos" },
  { pattern: /^\/requisiciones\/seguimiento\/?$/, title: "Seguimiento de requisiciones" },
  { pattern: /^\/configuracion\/integraciones\/mcp\/?$/, title: "Integraciones MCP" },
  { pattern: /^\/sales-proyectos\/?$/, title: "Proyectos de Ventas" },
  { pattern: /^\/transacciones\/?$/, title: "Transacciones" },
  { pattern: /^\/sales-transacciones\/?$/, title: "Transacciones de Ventas" },
  { pattern: /^\/proveedores\/?$/, title: "Proveedores" },
  { pattern: /^\/pnl\/?$/, title: "P&L" },
  { pattern: /^\/documentos\/?$/, title: "Documentos" },
  { pattern: /^\/sales-documentos\/?$/, title: "Documentos de Ventas" },
  { pattern: /^\/tareas\/?$/, title: "Tareas" },
  { pattern: /^\/admin\/?$/, title: "Administración" },
  { pattern: /^\/admin\/flujo\/?$/, title: "Cargar Flujo" },
  { pattern: /^\/admin\/sales-flujo\/?$/, title: "Cargar Flujo de Ventas" },
  { pattern: /^\/usuarios\/nuevo\/?$/, title: "Agregar Usuario" },
  { pattern: /^\/usuarios\/?$/, title: "Usuarios" },
  { pattern: /^\/sales-gestion\/?$/, title: "Gestión de Ventas" },
  { pattern: /^\/sales-usuarios\/?$/, title: "Usuarios de Ventas" },
  { pattern: /^\/proyecto\/[^/]+\/presupuesto\/?$/, title: "Presupuesto" },
  { pattern: /^\/proyecto\/[^/]+\/control\/?$/, title: "Control" },
  { pattern: /^\/proyecto\/[^/]+\/reportes\/?$/, title: "Reportes" },
  { pattern: /^\/proyecto\/[^/]+\/programa\/?$/, title: "Programa de Obra" },
  { pattern: /^\/proyecto\/[^/]+\/tareas\/?$/, title: "Tareas del Proyecto" },
  { pattern: /^\/proyecto\/[^/]+\/planos(?:\/.*)?$/, title: "Planos" },
  { pattern: /^\/proyecto\/[^/]+\/documentos\/?$/, title: "Documentos del Proyecto" },
  { pattern: /^\/proyecto\/[^/]+\/transacciones\/?$/, title: "Transacciones del Proyecto" },
  { pattern: /^\/proyecto\/[^/]+\/proveedores\/?$/, title: "Proveedores del Proyecto" },
  { pattern: /^\/proyecto\/[^/]+\/partidas\/[^/]+\/?$/, title: "Detalle de Partida" },
  { pattern: /^\/proyecto\/[^/]+\/flujo\/?$/, title: "Flujo de Caja" },
  { pattern: /^\/proyecto\/[^/]+\/bitacora\/?$/, title: "Bitácora" },
  { pattern: /^\/proyecto\/[^/]+\/requisiciones\/?$/, title: "Requisiciones" },
  { pattern: /^\/proyecto\/[^/]+\/rfis\/nueva\/?$/, title: "Nuevo RFI" },
  { pattern: /^\/proyecto\/[^/]+\/rfis\/[^/]+\/editar\/?$/, title: "Editar RFI" },
  { pattern: /^\/proyecto\/[^/]+\/rfis\/[^/]+\/?$/, title: "Detalle de RFI" },
  { pattern: /^\/proyecto\/[^/]+\/rfis\/?$/, title: "RFIs" },
  { pattern: /^\/proyecto\/[^/]+\/autorizaciones\/?$/, title: "Autorizaciones de Obra" },
  { pattern: /^\/sales-proyecto\/[^/]+\/documentos\/?$/, title: "Documentos de Ventas" },
  { pattern: /^\/sales-proyecto\/[^/]+\/presupuesto\/?$/, title: "Presupuesto de Ventas" },
  { pattern: /^\/sales-proyecto\/[^/]+\/transacciones\/?$/, title: "Transacciones de Ventas" },
  { pattern: /^\/sales-proyecto\/[^/]+\/control\/?$/, title: "Control de Ventas" },
  { pattern: /^\/sales-proyecto\/[^/]+\/flujo\/?$/, title: "Flujo de Ventas" },
  { pattern: /^\/upload\/?$/, title: "Cargar Excel" },
  { pattern: /^\/dashboard\/?$/, title: "Dashboard" },
  { pattern: /^\/legal\/?$/, title: "Legales" },
  { pattern: /^\/aviso-de-privacidad\/?$/, title: "Aviso de Privacidad" },
];

export function resolveDocumentTitle(pathname: string): string {
  const match = ROUTE_TITLES.find((entry) => entry.pattern.test(pathname));
  return match ? `${match.title} | ${APP_TITLE}` : APP_TITLE;
}

export function useRouteDocumentTitle(customTitle?: string) {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = customTitle ? `${customTitle} | ${APP_TITLE}` : resolveDocumentTitle(pathname);
  }, [pathname, customTitle]);
}

export function DocumentTitleSync() {
  useRouteDocumentTitle();
  return null;
}
