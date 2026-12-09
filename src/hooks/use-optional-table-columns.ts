import { useCallback, useEffect, useMemo, useState } from "react";

const LAPTOP_QUERY = "(max-width: 1535px)";
const STORAGE_PREFIX = "ogc:table-columns:";

function readStoredOverrides<T extends string>(
    storageKey: string | undefined,
    columns: readonly { id: T; label: string }[],
): Partial<Record<T, boolean>> {
    if (!storageKey || typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const validIds = new Set<string>(columns.map((column) => column.id));
        const result: Partial<Record<T, boolean>> = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (validIds.has(key) && typeof value === "boolean") {
                result[key as T] = value;
            }
        }
        return result;
    } catch {
        return {};
    }
}

function writeStoredOverrides<T extends string>(
    storageKey: string | undefined,
    overrides: Partial<Record<T, boolean>>,
) {
    if (!storageKey || typeof window === "undefined") return;
    try {
        if (Object.keys(overrides).length === 0) {
            window.localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`);
        } else {
            window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify(overrides));
        }
    } catch {
        // Ignore storage quota / privacy mode errors
    }
}

export function useIsLaptopWidth() {
    const [matches, setMatches] = useState(() =>
        typeof window !== "undefined" ? window.matchMedia(LAPTOP_QUERY).matches : false,
    );

    useEffect(() => {
        const media = window.matchMedia(LAPTOP_QUERY);
        const onChange = () => setMatches(media.matches);
        onChange();
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, []);

    return matches;
}

export function useOptionalTableColumns<T extends string>(
    columns: readonly { id: T; label: string }[],
    options?: { storageKey?: string },
) {
    const storageKey = options?.storageKey;
    const isLaptop = useIsLaptopWidth();
    const [overrides, setOverrides] = useState<Partial<Record<T, boolean>>>(() =>
        readStoredOverrides(storageKey, columns),
    );

    useEffect(() => {
        setOverrides(readStoredOverrides(storageKey, columns));
    }, [storageKey, columns]);

    const isVisible = useCallback(
        (id: T) => {
            const override = overrides[id];
            if (override !== undefined) return override;
            return !isLaptop;
        },
        [isLaptop, overrides],
    );

    const toggle = useCallback(
        (id: T) => {
            setOverrides((current) => {
                const currentlyVisible = current[id] !== undefined ? Boolean(current[id]) : !isLaptop;
                const next = { ...current, [id]: !currentlyVisible };
                writeStoredOverrides(storageKey, next);
                return next;
            });
        },
        [isLaptop, storageKey],
    );

    const reset = useCallback(() => {
        setOverrides({});
        writeStoredOverrides(storageKey, {});
    }, [storageKey]);

    const hasOverrides = useMemo(() => Object.keys(overrides).length > 0, [overrides]);

    const visibleCount = useMemo(
        () => columns.filter((column) => isVisible(column.id)).length,
        [columns, isVisible],
    );

    return { isVisible, toggle, reset, hasOverrides, visibleCount, isLaptop };
}
