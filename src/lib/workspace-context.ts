import { createContext, useContext } from "react";

export type Company = { id: string; name: string };
export type CompanyInvitation = Company & { accept: () => Promise<void> };

export const WorkspaceMenuContext = createContext<{
  active?: Company;
  workspaceId?: string;
  companies: Company[];
  invitations: CompanyInvitation[];
  canCreate: boolean;
  busy: boolean;
  error: string;
  refreshInvitations: () => void;
  switchCompany: (id: string) => Promise<void>;
} | null>(null);

export function useWorkspaceStorageKey(key: string) {
  const workspaceId = useContext(WorkspaceMenuContext)?.workspaceId;
  return workspaceId ? `${key}:${workspaceId}` : key;
}
