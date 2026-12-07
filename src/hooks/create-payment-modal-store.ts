import { create } from "zustand";

export interface HierarchicalSubPartida<TPartidaId extends string> {
  id: string;
  partida_id: TPartidaId | "";
  sub_partida: string;
  monto: number;
}

export interface HierarchicalFamilia<TPartidaId extends string> {
  id: string;
  familia: string;
  subPartidas: HierarchicalSubPartida<TPartidaId>[];
  isExpanded: boolean;
  monto?: number;
  partida_id?: TPartidaId | "";
  isDirect?: boolean;
}

export interface HierarchicalPartida<
  TPartidaId extends string,
  TFamilia extends HierarchicalFamilia<TPartidaId>,
> {
  id: string;
  partida: string;
  familias: TFamilia[];
  isExpanded: boolean;
}

export interface HierarchicalPaymentModalStore<
  TContext,
  TPartidaId extends string,
  TFamilia extends HierarchicalFamilia<TPartidaId>,
  TPartida extends HierarchicalPartida<TPartidaId, TFamilia>,
> {
  paymentContext?: TContext;
  partidas: TPartida[];
  isOpen: boolean;
  onOpen: (context: TContext) => void;
  onClose: () => void;
  addPartida: () => void;
  removePartida: (partidaId: string) => void;
  updatePartida: (partidaId: string, partida: string) => void;
  togglePartidaExpanded: (partidaId: string) => void;
  addFamilia: (partidaId: string) => void;
  removeFamilia: (partidaId: string, familiaId: string) => void;
  updateFamilia: (partidaId: string, familiaId: string, familia: string) => void;
  toggleFamiliaExpanded: (partidaId: string, familiaId: string) => void;
  toggleFamiliaDirect: (partidaId: string, familiaId: string) => void;
  updateFamiliaDirectPayment: (
    partidaId: string,
    familiaId: string,
    data: { monto?: number; partida_id?: TPartidaId | "" },
  ) => void;
  addSubPartida: (partidaId: string, familiaId: string) => void;
  removeSubPartida: (partidaId: string, familiaId: string, subPartidaId: string) => void;
  updateSubPartida: (
    partidaId: string,
    familiaId: string,
    subPartidaId: string,
    data: Partial<HierarchicalSubPartida<TPartidaId>>,
  ) => void;
  resetForm: () => void;
}

function nextNodeId(): string {
  return Date.now().toString() + Math.random();
}

export function createHierarchicalPaymentModalStore<
  TContext,
  TPartidaId extends string,
  TFamilia extends HierarchicalFamilia<TPartidaId>,
  TPartida extends HierarchicalPartida<TPartidaId, TFamilia>,
>(options: {
  includeIsDirect?: boolean;
  resetChildrenOnSelect?: boolean;
}) {
  const { includeIsDirect = false, resetChildrenOnSelect = true } = options;

  const createEmptySubPartida = (): HierarchicalSubPartida<TPartidaId> => ({
    id: nextNodeId(),
    partida_id: "",
    sub_partida: "",
    monto: 0,
  });

  const createEmptyFamilia = (): TFamilia =>
    ({
      id: nextNodeId(),
      familia: "",
      subPartidas: [createEmptySubPartida()],
      isExpanded: true,
      monto: 0,
      partida_id: "",
      ...(includeIsDirect ? { isDirect: false } : {}),
    }) as TFamilia;

  const createEmptyPartida = (): TPartida =>
    ({
      id: nextNodeId(),
      partida: "",
      familias: [createEmptyFamilia()],
      isExpanded: true,
    }) as TPartida;

  const mapFamilia = (
    partidas: TPartida[],
    partidaId: string,
    familiaId: string,
    updater: (familia: TFamilia) => TFamilia,
  ): TPartida[] =>
    partidas.map((p) =>
      p.id === partidaId
        ? { ...p, familias: p.familias.map((f) => (f.id === familiaId ? updater(f) : f)) }
        : p,
    );

  return create<HierarchicalPaymentModalStore<TContext, TPartidaId, TFamilia, TPartida>>(
    (set) => ({
      isOpen: false,
      partidas: [createEmptyPartida()],

      onOpen: (paymentContext: TContext) =>
        set({ isOpen: true, paymentContext, partidas: [createEmptyPartida()] }),

      onClose: () =>
        set({ isOpen: false, paymentContext: undefined, partidas: [createEmptyPartida()] }),

      addPartida: () =>
        set((state) => ({ partidas: [...state.partidas, createEmptyPartida()] })),

      removePartida: (partidaId: string) =>
        set((state) => ({ partidas: state.partidas.filter((p) => p.id !== partidaId) })),

      updatePartida: (partidaId: string, partida: string) =>
        set((state) => ({
          partidas: state.partidas.map((p) =>
            p.id === partidaId
              ? {
                  ...p,
                  partida,
                  ...(resetChildrenOnSelect ? { familias: [createEmptyFamilia()] } : {}),
                }
              : p,
          ),
        })),

      togglePartidaExpanded: (partidaId: string) =>
        set((state) => ({
          partidas: state.partidas.map((p) =>
            p.id === partidaId ? { ...p, isExpanded: !p.isExpanded } : p,
          ),
        })),

      addFamilia: (partidaId: string) =>
        set((state) => ({
          partidas: state.partidas.map((p) =>
            p.id === partidaId
              ? { ...p, familias: [...p.familias, createEmptyFamilia()] }
              : p,
          ),
        })),

      removeFamilia: (partidaId: string, familiaId: string) =>
        set((state) => ({
          partidas: state.partidas.map((p) =>
            p.id === partidaId
              ? { ...p, familias: p.familias.filter((f) => f.id !== familiaId) }
              : p,
          ),
        })),

      updateFamilia: (partidaId: string, familiaId: string, familia: string) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            familia,
            ...(resetChildrenOnSelect
              ? { monto: 0, partida_id: "", subPartidas: [createEmptySubPartida()] }
              : {}),
          })),
        })),

      toggleFamiliaExpanded: (partidaId: string, familiaId: string) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            isExpanded: !f.isExpanded,
          })),
        })),

      toggleFamiliaDirect: (partidaId: string, familiaId: string) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            isDirect: !f.isDirect,
          })),
        })),

      updateFamiliaDirectPayment: (partidaId, familiaId, data) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            ...data,
          })),
        })),

      addSubPartida: (partidaId: string, familiaId: string) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            subPartidas: [...f.subPartidas, createEmptySubPartida()],
          })),
        })),

      removeSubPartida: (partidaId: string, familiaId: string, subPartidaId: string) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            subPartidas: f.subPartidas.filter((sp) => sp.id !== subPartidaId),
          })),
        })),

      updateSubPartida: (partidaId, familiaId, subPartidaId, data) =>
        set((state) => ({
          partidas: mapFamilia(state.partidas, partidaId, familiaId, (f) => ({
            ...f,
            subPartidas: f.subPartidas.map((sp) =>
              sp.id === subPartidaId ? { ...sp, ...data } : sp,
            ),
          })),
        })),

      resetForm: () => set({ partidas: [createEmptyPartida()] }),
    }),
  );
}
