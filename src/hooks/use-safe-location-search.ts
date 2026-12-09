import { useCallback, useEffect, useMemo, useState } from "react";
import { areSearchParamsEqual, mergeSearchParams } from "@/lib/deepLinks";

const LOCATION_SEARCH_EVENT = "ogc:location-search-change";

function readWindowSearch(): string {
  if (typeof window === "undefined") return "";
  return window.location.search || "";
}

export type SafeLocationUpdateOptions = {
  replace?: boolean;
};

/**
 * Router-free query parameter synchronization hook for surfaces like BitacoraPage
 * that can mount outside `<BrowserRouter>` (e.g. OfflineBitacoraApp).
 */
export function useSafeLocationSearch() {
  const [search, setSearch] = useState<string>(readWindowSearch);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromLocation = () => {
      setSearch(readWindowSearch());
    };
    window.addEventListener("popstate", syncFromLocation);
    window.addEventListener(LOCATION_SEARCH_EVENT, syncFromLocation);
    return () => {
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener(LOCATION_SEARCH_EVENT, syncFromLocation);
    };
  }, []);

  const searchParams = useMemo(() => new URLSearchParams(search), [search]);

  const updateParams = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      options: SafeLocationUpdateOptions = { replace: true },
    ) => {
      if (typeof window === "undefined") return;
      const current = new URLSearchParams(window.location.search);
      const next = mergeSearchParams(current, updates);
      if (areSearchParamsEqual(current, next)) return;

      const query = next.toString();
      const nextSearch = query ? `?${query}` : "";
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      try {
        if (options.replace === false) {
          window.history.pushState(window.history.state, "", nextUrl);
        } else {
          window.history.replaceState(window.history.state, "", nextUrl);
        }
      } catch {
        // Ignore history restrictions in constrained environments.
      }
      setSearch(nextSearch);
      window.dispatchEvent(new Event(LOCATION_SEARCH_EVENT));
    },
    [],
  );

  const setParam = useCallback(
    (
      key: string,
      value: string | null | undefined,
      options?: SafeLocationUpdateOptions,
    ) => {
      updateParams({ [key]: value }, options);
    },
    [updateParams],
  );

  const deleteParam = useCallback(
    (key: string, options?: SafeLocationUpdateOptions) => {
      updateParams({ [key]: null }, options);
    },
    [updateParams],
  );

  return {
    searchParams,
    updateParams,
    setParam,
    deleteParam,
  };
}
