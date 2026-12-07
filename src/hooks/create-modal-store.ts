import { create } from "zustand";

export interface SimpleModalStore {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export function createSimpleModalStore() {
  return create<SimpleModalStore>((set) => ({
    isOpen: false,
    onOpen: () => set({ isOpen: true }),
    onClose: () => set({ isOpen: false }),
  }));
}

export type IdModalStore<
  TKey extends string,
  TId,
  TEmpty extends null | undefined,
> = Record<TKey, TId | TEmpty> & {
  isOpen: boolean;
  onOpen: (id: TId) => void;
  onClose: () => void;
};

export function createIdModalStore<
  TKey extends string,
  TId,
  TEmpty extends null | undefined = null,
>(key: TKey, emptyValue: TEmpty) {
  return create<IdModalStore<TKey, TId, TEmpty>>(
    (set) =>
      ({
        isOpen: false,
        [key]: emptyValue,
        onOpen: (id: TId) =>
          set({
            isOpen: true,
            [key]: id,
          } as Partial<IdModalStore<TKey, TId, TEmpty>>),
        onClose: () =>
          set({
            isOpen: false,
            [key]: emptyValue,
          } as Partial<IdModalStore<TKey, TId, TEmpty>>),
      }) as IdModalStore<TKey, TId, TEmpty>,
  );
}

export type PayloadModalStore<
  TPayload extends Record<string, unknown>,
  TArgs extends unknown[],
> = TPayload & {
  isOpen: boolean;
  onOpen: (...args: TArgs) => void;
  onClose: () => void;
};

export function createPayloadModalStore<
  TPayload extends Record<string, unknown>,
  TArgs extends unknown[],
>(
  initialPayload: TPayload,
  mapArgs: (...args: TArgs) => Partial<TPayload>,
  options: { resetOnClose?: boolean } = {},
) {
  const { resetOnClose = true } = options;
  return create<PayloadModalStore<TPayload, TArgs>>((set) => ({
    isOpen: false,
    ...initialPayload,
    onOpen: (...args: TArgs) =>
      set({
        isOpen: true,
        ...mapArgs(...args),
      } as Partial<PayloadModalStore<TPayload, TArgs>>),
    onClose: () =>
      set(
        (resetOnClose
          ? { isOpen: false, ...initialPayload }
          : { isOpen: false }) as Partial<PayloadModalStore<TPayload, TArgs>>,
      ),
  }));
}

export type OpenCloseModalStore<
  TPayload extends Record<string, unknown>,
  TArgs extends unknown[],
> = TPayload & {
  isOpen: boolean;
  open: (...args: TArgs) => void;
  close: () => void;
};

export function createOpenCloseModalStore<
  TPayload extends Record<string, unknown>,
  TArgs extends unknown[],
>(
  initialPayload: TPayload,
  mapArgs: (...args: TArgs) => Partial<TPayload>,
  options: { resetOnClose?: boolean } = {},
) {
  const { resetOnClose = true } = options;
  return create<OpenCloseModalStore<TPayload, TArgs>>((set) => ({
    isOpen: false,
    ...initialPayload,
    open: (...args: TArgs) =>
      set({
        isOpen: true,
        ...mapArgs(...args),
      } as Partial<OpenCloseModalStore<TPayload, TArgs>>),
    close: () =>
      set(
        (resetOnClose
          ? { isOpen: false, ...initialPayload }
          : { isOpen: false }) as Partial<OpenCloseModalStore<TPayload, TArgs>>,
      ),
  }));
}

export type FormModalStore<
  TExtra extends Record<string, unknown>,
  TFormData extends Record<string, unknown>,
  TArgs extends unknown[] = [],
> = TExtra & {
  isOpen: boolean;
  formData: TFormData;
  onOpen: (...args: TArgs) => void;
  onClose: () => void;
  updateFormData: (data: Partial<TFormData>) => void;
  resetForm: () => void;
};

export function createFormModalStore<
  TExtra extends Record<string, unknown>,
  TFormData extends Record<string, unknown>,
  TArgs extends unknown[] = [],
>(config: {
  initialExtra: TExtra;
  initialFormData: TFormData;
  onOpen: (...args: TArgs) => Partial<TExtra> & { formData?: TFormData };
  onCloseExtra?: Partial<TExtra>;
  onOpenState?: (
    state: FormModalStore<TExtra, TFormData, TArgs>,
  ) => Partial<TExtra>;
}) {
  const { initialExtra, initialFormData, onOpen, onCloseExtra, onOpenState } = config;
  return create<FormModalStore<TExtra, TFormData, TArgs>>((set) => ({
    ...initialExtra,
    isOpen: false,
    formData: initialFormData,
    onOpen: (...args: TArgs) =>
      set((state) =>
        ({
          ...(onOpenState ? onOpenState(state) : {}),
          isOpen: true,
          formData: { ...initialFormData },
          ...onOpen(...args),
        }) as Partial<FormModalStore<TExtra, TFormData, TArgs>>,
      ),
    onClose: () =>
      set({
        ...(onCloseExtra ?? initialExtra),
        isOpen: false,
        formData: initialFormData,
      } as Partial<FormModalStore<TExtra, TFormData, TArgs>>),
    updateFormData: (data: Partial<TFormData>) =>
      set(
        (state) =>
          ({
            formData: { ...state.formData, ...data },
          }) as Partial<FormModalStore<TExtra, TFormData, TArgs>>,
      ),
    resetForm: () =>
      set({
        formData: initialFormData,
      } as Partial<FormModalStore<TExtra, TFormData, TArgs>>),
  }));
}
