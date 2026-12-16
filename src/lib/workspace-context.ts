import { createContext, useContext } from "react";

export type Company = { id: string; name: string };

export const WorkspaceMenuContext = createContext<{
  active?: Company;
  workspaceId?: string;
  companies: Company[];
  canCreate: boolean;
  switchCompany: (id: string) => Promise<void>;
} | null>(null);

export function useWorkspaceStorageKey(key: string) {
  const workspaceId = useContext(WorkspaceMenuContext)?.workspaceId;
  return workspaceId ? `${key}:${workspaceId}` : key;
}
