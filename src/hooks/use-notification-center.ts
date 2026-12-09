import { create } from "zustand";

export type NotificationCenterFilter =
  | "all"
  | "unread"
  | "mentions"
  | "tareas"
  | "rfis"
  | "requisiciones"
  | "planos";

type NotificationCenterState = {
  open: boolean;
  filter: NotificationCenterFilter;
  openCenter: (filter?: NotificationCenterFilter) => void;
  closeCenter: () => void;
  setOpen: (open: boolean) => void;
  setFilter: (filter: NotificationCenterFilter) => void;
};

export const useNotificationCenter = create<NotificationCenterState>((set) => ({
  open: false,
  filter: "all",
  openCenter: (filter = "all") => set({ open: true, filter }),
  closeCenter: () => set({ open: false }),
  setOpen: (open) => set({ open }),
  setFilter: (filter) => set({ filter }),
}));
