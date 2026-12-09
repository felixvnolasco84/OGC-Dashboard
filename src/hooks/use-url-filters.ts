import type { SetURLSearchParams } from "react-router";

export function readUrlParam(params: URLSearchParams, key: string, fallback = ""): string {
    const value = params.get(key);
    return value !== null ? value : fallback;
}

export function readUrlEnum<T extends string>(
    params: URLSearchParams,
    key: string,
    allowed: readonly T[],
    fallback: T,
): T {
    const value = params.get(key);
    if (!value) return fallback;
    return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function readUrlBool(params: URLSearchParams, key: string): boolean {
    const value = params.get(key);
    return value === "1" || value === "true";
}

export function readUrlPositiveInt(
    params: URLSearchParams,
    key: string,
    fallback: number,
    allowed?: readonly number[],
): number {
    const raw = params.get(key);
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    if (allowed && !allowed.includes(parsed)) return fallback;
    return parsed;
}

export function mergeUrlParams(
    prev: URLSearchParams,
    updates: Record<string, string | null | undefined>,
    defaults: Record<string, string> = {},
): URLSearchParams {
    const next = new URLSearchParams(prev);
    for (const [key, rawValue] of Object.entries(updates)) {
        const value = rawValue ?? "";
        const defaultValue = defaults[key];
        if (value === "" || (defaultValue !== undefined && value === defaultValue)) {
            next.delete(key);
        } else {
            next.set(key, value);
        }
    }
    return next;
}

export function syncUrlParams(
    setSearchParams: SetURLSearchParams,
    updates: Record<string, string | null | undefined>,
    defaults: Record<string, string> = {},
    options?: { replace?: boolean },
) {
    setSearchParams(
        (prev) => {
            const next = mergeUrlParams(prev, updates, defaults);
            return next.toString() === prev.toString() ? prev : next;
        },
        { replace: options?.replace ?? true },
    );
}
