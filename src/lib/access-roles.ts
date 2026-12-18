const roleHierarchy = { admin: 5, user: 4, finance: 3, viewer: 2, contratista: 1 };

export type RequiredRole = keyof typeof roleHierarchy;

type RoleAccess = { requiredRole: RequiredRole; allowedRoles?: readonly string[] };

export const projectModuleRoles = {
  presupuesto: { requiredRole: "viewer" },
  programa: { requiredRole: "contratista" },
  requisiciones: { requiredRole: "contratista", allowedRoles: ["almacenista"] },
  contratos: { requiredRole: "contratista" },
} as const satisfies Record<string, RoleAccess>;

export function hasRoleAccess(userRole: string, { requiredRole, allowedRoles }: RoleAccess) {
  const level = Object.prototype.hasOwnProperty.call(roleHierarchy, userRole) ? roleHierarchy[userRole as RequiredRole] : 0;
  return Boolean(allowedRoles?.includes(userRole)) || level >= roleHierarchy[requiredRole];
}
