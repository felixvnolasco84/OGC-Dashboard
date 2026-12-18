import { ChartBar, File, ListTodo, Users } from "lucide-react";
import { Link } from "react-router";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/Sidebar";
import { preloadRoute } from "@/lib/route-preload";
import { cn } from "@/lib/utils";
import { hasRoleAccess } from "@/lib/access-roles";
import { GlobalTareaNotificationDot } from "./SidebarNotificationDots";
import RouteErrorBoundary from "@/components/ui/RouteErrorBoundary";

const ADMIN_GLOBAL_LINKS = [
  { to: "/pnl", label: "P&L", icon: ChartBar },
  { to: "/proveedores", label: "Proveedores", icon: Users },
  { to: "/documentos", label: "Documentos", icon: File },
] as const;

export function SidebarGlobalMenu({
  role,
  isActive,
}: {
  role?: string;
  isActive: (path: string) => boolean;
}) {
  return (
    <SidebarGroup className="mt-auto border-t border-border pt-2 text-left">
      <SidebarGroupContent>
        <SidebarMenu>
          {role === "admin" &&
            ADMIN_GLOBAL_LINKS.map((item) => (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton
                  asChild
                  tooltip={item.label}
                  className={cn(
                    "px-3 py-2 text-sm transition-colors",
                    isActive(item.to)
                      ? "text-foreground bg-muted font-medium"
                      : "text-muted-foreground hover:text-foreground hover:bg-background",
                  )}
                >
                  <Link
                    to={item.to}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                  >
                    <item.icon className="w-4 h-4" />
                    <span className="flex items-center justify-between w-full">
                      {item.label}
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          {role && hasRoleAccess(role, { requiredRole: "contratista" }) && <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip="Tareas"
              className={cn(
                "px-3 py-2 text-sm transition-colors",
                isActive("/tareas")
                  ? "text-foreground bg-muted font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-background",
              )}
            >
              <Link
                to="/tareas"
                onMouseEnter={() => preloadRoute("/tareas")}
                onFocus={() => preloadRoute("/tareas")}
              >
                <ListTodo className="w-4 h-4" />
                <span className="flex items-center justify-between w-full">
                  Tareas
                  <RouteErrorBoundary fallback={null} resetKey={isActive("/tareas") ? "tareas" : "global"}>
                    <GlobalTareaNotificationDot />
                  </RouteErrorBoundary>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
