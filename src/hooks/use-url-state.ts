import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { areSearchParamsEqual, mergeSearchParams } from "@/lib/deepLinks";

export { useSafeLocationSearch } from "@/hooks/use-safe-location-search";

export type UrlUpdateOptions = {
  replace?: boolean;
};

export function useUrlSearchParamsSync() {
  const [searchParams, setSearchParams] = useSearchParams();

  const updateParams = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      options: UrlUpdateOptions = { replace: true },
    ) => {
      setSearchParams(
        (prev) => {
          const next = mergeSearchParams(prev, updates);
          return areSearchParamsEqual(prev, next) ? prev : next;
        },
        { replace: options.replace ?? true },
      );
    },
    [setSearchParams],
  );

  const setParam = useCallback(
    (
      key: string,
      value: string | null | undefined,
      options?: UrlUpdateOptions,
    ) => {
      updateParams({ [key]: value }, options);
    },
    [updateParams],
  );

  const deleteParam = useCallback(
    (key: string, options?: UrlUpdateOptions) => {
      updateParams({ [key]: null }, options);
    },
    [updateParams],
  );

  return {
    searchParams,
    setSearchParams,
    updateParams,
    setParam,
    deleteParam,
  };
}

export function useUrlParam<T extends string>(
  key: string,
  defaultValue: T,
  options?: {
    allowed?: readonly T[];
    replace?: boolean;
  },
): [T, (nextValue: T, overrideOptions?: UrlUpdateOptions) => void] {
  const { searchParams, setParam } = useUrlSearchParamsSync();
  const raw = searchParams.get(key);
  const value =
    raw && (!options?.allowed || (options.allowed as readonly string[]).includes(raw))
      ? (raw as T)
      : defaultValue;

  const setValue = useCallback(
    (nextValue: T, overrideOptions?: UrlUpdateOptions) => {
      setParam(
        key,
        nextValue === defaultValue ? null : nextValue,
        { replace: overrideOptions?.replace ?? options?.replace ?? true },
      );
    },
    [defaultValue, key, options?.replace, setParam],
  );

  return [value, setValue];
}
