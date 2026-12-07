export function safeCurrencyCode(currency?: string | null): string {
  const normalized = (currency || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : "MXN";
}

export function currencyFractionDigits(currency: string, locale = "es-MX") {
  return new Intl.NumberFormat(locale, { style: "currency", currency: safeCurrencyCode(currency) })
    .resolvedOptions().maximumFractionDigits ?? 2;
}

export function roundMoney(value: number, currency: string) {
  const factor = 10 ** currencyFractionDigits(currency);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function sumMoney(values: number[], currency: string) {
  const factor = 10 ** currencyFractionDigits(currency);
  return values.reduce((sum, value) => sum + Math.round((value + Number.EPSILON) * factor), 0) / factor;
}

export function formatMoney(value: number, currency: string, locale = "es-MX") {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: safeCurrencyCode(currency),
  }).format(value);
}

export interface FormatCurrencyOptions {
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  includeCurrency?: boolean;
  fallback?: string;
  locale?: string;
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currency: string = "MXN",
  options?: FormatCurrencyOptions
): string {
  if (amount === null || amount === undefined || amount === "") {
    return options?.fallback ?? formatCurrency(0, currency, options);
  }
  const numeric = typeof amount === "string" ? parseFloat(amount) : amount;
  if (!Number.isFinite(numeric)) {
    return options?.fallback ?? formatCurrency(0, currency, options);
  }
  const safeCurrency = safeCurrencyCode(currency);
  const minimumFractionDigits = options?.minimumFractionDigits ?? 2;
  const maximumFractionDigits = options?.maximumFractionDigits ?? Math.max(2, minimumFractionDigits);
  const formatted = new Intl.NumberFormat(options?.locale ?? "es-MX", {
    style: "currency",
    currency: safeCurrency,
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(numeric);
  if (options?.includeCurrency && !formatted.includes(safeCurrency)) {
    return `${formatted} ${safeCurrency}`;
  }
  return formatted;
}

export function formatCurrencyCompact(
  amount: number | string | null | undefined,
  currency: string = "MXN",
  fallback?: string
): string {
  return formatCurrency(amount, currency, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    fallback,
  });
}

// Accept percentage points (15 means 15%). Keep rounding in the display only.
export function formatPercentage(value: number): string {
  return `${new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0)}%`;
}

export function parseMoneyInput(input: string, currency: string, locale = "es-MX"): number | null {
  const safeCurrency = safeCurrencyCode(currency);
  const fractionDigits = currencyFractionDigits(safeCurrency, locale);
  const raw = input.replace(new RegExp(safeCurrency, "gi"), "").replace(/[$€£\s\u00a0\u202f]/g, "");
  const groupSeparator = new Intl.NumberFormat(locale).formatToParts(1000)
    .find((part) => part.type === "group")?.value;
  let normalized = groupSeparator ? raw.split(groupSeparator).join("") : raw;
  if (groupSeparator === "," && !raw.includes(".") && /^\d*,\d{0,2}$/.test(raw)) {
    normalized = raw.replace(",", ".");
  } else {
    normalized = normalized.replace(",", ".");
  }
  if (!new RegExp(`^\\d*(?:\\.\\d{0,${fractionDigits}})?$`).test(normalized)) return null;
  if (normalized === ".") return 0;
  const parsed = Number(normalized || 0);
  return Number.isFinite(parsed) ? roundMoney(parsed, safeCurrency) : null;
}
