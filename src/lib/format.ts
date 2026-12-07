export {
  currencyFractionDigits,
  formatCurrency,
  formatCurrencyCompact,
  formatMoney,
  formatPercentage,
  parseMoneyInput,
  roundMoney,
  safeCurrencyCode,
  sumMoney,
  type FormatCurrencyOptions,
} from "./money";

export type DateInput = Date | number | string | null | undefined;

export function parseDisplayDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;

  const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const parsed = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    const parsed = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface FormatDateOptions {
  fallback?: string;
  day?: "numeric" | "2-digit";
  month?: "numeric" | "2-digit" | "short" | "long";
  year?: "numeric" | "2-digit";
  timeZone?: string;
  includeYear?: boolean;
}

export function formatDate(value: DateInput, options?: FormatDateOptions): string {
  const fallback = options?.fallback ?? "—";
  const parsed = parseDisplayDate(value);
  if (!parsed) {
    return typeof value === "string" && value.trim() ? value : fallback;
  }
  const formatOptions: Intl.DateTimeFormatOptions = {
    day: options?.day ?? "2-digit",
    month: options?.month ?? "short",
    ...(options?.includeYear === false ? {} : { year: options?.year ?? "numeric" }),
    ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
  };
  return new Intl.DateTimeFormat("es-MX", formatOptions).format(parsed);
}

export interface FormatDateTimeOptions {
  fallback?: string;
  day?: "numeric" | "2-digit";
  month?: "numeric" | "2-digit" | "short" | "long";
  year?: "numeric" | "2-digit";
  hour?: "numeric" | "2-digit";
  minute?: "numeric" | "2-digit";
  dateStyle?: "short" | "medium" | "long";
  timeStyle?: "short" | "medium";
  timeZone?: string;
  includeYear?: boolean;
}

export function formatDateTime(value: DateInput, options?: FormatDateTimeOptions): string {
  const fallback = options?.fallback ?? "—";
  const parsed = parseDisplayDate(value);
  if (!parsed) return fallback;
  if (options?.dateStyle || options?.timeStyle) {
    return new Intl.DateTimeFormat("es-MX", {
      dateStyle: options.dateStyle ?? "medium",
      timeStyle: options.timeStyle ?? "short",
      ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    }).format(parsed);
  }
  return new Intl.DateTimeFormat("es-MX", {
    day: options?.day ?? "2-digit",
    month: options?.month ?? "short",
    ...(options?.includeYear === false ? {} : { year: options?.year ?? "numeric" }),
    hour: options?.hour ?? "2-digit",
    minute: options?.minute ?? "2-digit",
    ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
  }).format(parsed);
}

export function formatDmyDate(value: Date): string {
  const day = String(value.getDate()).padStart(2, "0");
  const month = String(value.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${value.getFullYear()}`;
}

export function formatYmdToDmy(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return "Hace un momento";
  if (minutes < 60) return `Hace ${minutes} minuto${minutes > 1 ? "s" : ""}`;
  if (hours < 24) return `Hace ${hours} hora${hours > 1 ? "s" : ""}`;
  if (days < 7) return `Hace ${days} día${days > 1 ? "s" : ""}`;
  return formatDateTime(timestamp);
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes";
  const units = ["Bytes", "KB", "MB", "GB"];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** unitIndex).toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
