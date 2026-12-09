import { jsPDF } from "jspdf";
import type {
  ReportLogbookPhoto,
  ReportProgramActivity,
  ReportSection,
} from "../../reportTypes";


export type PdfColor = [number, number, number];

export type ImageAsset = { data: Uint8Array | string; format: "JPEG" | "PNG" };


export const PAGE_WIDTH = 215.9;

export const PAGE_HEIGHT = 279.4;

export const MARGIN = 13;

export const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;


// Palette shared with TareasPage.
export const COLORS = {
  text: [61, 61, 58] as PdfColor,
  secondary: [137, 137, 130] as PdfColor,
  tertiary: [165, 165, 160] as PdfColor,
  border: [230, 230, 230] as PdfColor,
  background: [251, 251, 251] as PdfColor,
  hover: [245, 245, 243] as PdfColor,
  pending: [173, 173, 173] as PdfColor,
  blue: [118, 175, 217] as PdfColor,
  green: [80, 172, 102] as PdfColor,
  greenDark: [37, 106, 52] as PdfColor,
  greenPale: [232, 246, 235] as PdfColor,
  danger: [128, 36, 36] as PdfColor,
  dangerPale: [248, 241, 241] as PdfColor,
  white: [255, 255, 255] as PdfColor,
};


export const currency = (value: number, code: string) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: code || "MXN",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);


export const compactCurrency = (value: number, code: string) => {
  const safe = Number.isFinite(value) ? value : 0;
  const absolute = Math.abs(safe);
  if (absolute >= 1_000_000) return `${safe < 0 ? "-" : ""}$${(absolute / 1_000_000).toFixed(1)}M`;
  if (absolute >= 1_000) return `${safe < 0 ? "-" : ""}$${(absolute / 1_000).toFixed(0)}K`;
  return currency(safe, code);
};


export const number = (value: number, digits = 1) =>
  new Intl.NumberFormat("es-MX", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(Number.isFinite(value) ? value : 0);


export const metric = (value: number | null, digits = 2) =>
  value === null || !Number.isFinite(value) ? "N/D" : number(value, digits);


export const formatDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date).replace(/\./g, "");
};


export const formatChartDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date).replace(/\./g, "");
};


export const formatControlChartDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
};


export const niceAxisMax = (value: number) => {
  const safe = Math.max(1, value);
  const roughStep = safe / 3;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const niceStep = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return niceStep * magnitude * 3;
};


export const axisCurrency = (value: number) => {
  if (value >= 1_000_000) return `$${number(value / 1_000_000, value % 1_000_000 === 0 ? 0 : 1)}M`;
  return `$${number(value / 1_000, 0)}K`;
};


export const progressAxisMax = (value: number) => {
  const safe = Math.max(1, value);
  const roughStep = safe / 8;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const niceStep = normalized <= 1
    ? 1
    : normalized <= 2
      ? 2
      : normalized <= 2.5
        ? 2.5
        : normalized <= 5
          ? 5
          : 10;
  return Math.ceil(safe / (niceStep * magnitude)) * niceStep * magnitude;
};


export const progressAxisCurrency = (value: number) => {
  if (value === 0) return "$0";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${number(value / 1_000, 0)}K`;
  return currency(value, "MXN");
};


export const hexToPdfColor = (value: string, fallback: PdfColor): PdfColor => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (!match) return fallback;
  return [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)];
};


export const selected = (sections: ReportSection[], section: ReportSection) =>
  sections.includes(section);


export const toneForMetric = (value: number | null, inverse = false): PdfColor => {
  if (value === null || !Number.isFinite(value)) return COLORS.text;
  const unfavorable = inverse ? value > 0 : value < 1;
  return unfavorable ? COLORS.danger : COLORS.greenDark;
};


export function monthStart(iso: string) {
  const [year, month] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, 1);
}


export function monthLabel(timestamp: number) {
  return new Intl.DateTimeFormat("es-MX", { month: "long", timeZone: "UTC" })
    .format(new Date(timestamp));
}


export function getProgramDisplayWindow(asOf: string) {
  const date = new Date(`${asOf}T00:00:00Z`);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const start = Date.UTC(safeDate.getUTCFullYear(), safeDate.getUTCMonth() - 1, 1);
  const endExclusive = Date.UTC(safeDate.getUTCFullYear(), safeDate.getUTCMonth() + 2, 1);
  return { start, endExclusive };
}


export function selectProgramActivities(
  activities: ReportProgramActivity[],
  asOf: string,
) {
  const { start, endExclusive } = getProgramDisplayWindow(asOf);
  return activities
    .filter((activity) => {
      if (!activity.start || !activity.end) return false;
      const activityStart = Date.parse(`${activity.start}T00:00:00Z`);
      const activityEnd = Date.parse(`${activity.end}T00:00:00Z`);
      const displayStart = Date.parse(`${activity.bar_start ?? activity.start}T00:00:00Z`);
      const displayEnd = Date.parse(`${activity.extension_end ?? activity.bar_end ?? activity.end}T00:00:00Z`);
      return Number.isFinite(activityStart)
        && Number.isFinite(activityEnd)
        && activityEnd >= activityStart
        && ((displayStart < endExclusive && displayEnd >= start)
          || (activity.delayed && activityEnd < start));
    });
}


export function summarizeWorkforceRoles(
  roles: Array<{ label: string; count: number | null }>,
) {
  if (roles.length <= 4) return roles;
  const sorted = [...roles].sort((left, right) => (right.count || 0) - (left.count || 0));
  const explicit = sorted.filter((role) => !/no desglosado|otros/i.test(role.label));
  const primary = explicit.slice(0, 3);
  const primarySet = new Set(primary);
  const remaining = sorted.filter((role) => !primarySet.has(role));
  return [
    ...primary,
    {
      label: "Otros/No desglosado",
      count: remaining.some((role) => role.count === null)
        ? null
        : remaining.reduce((sum, role) => sum + (role.count || 0), 0),
    },
  ];
}


export async function loadImageAsset(url: string): Promise<ImageAsset | null> {
  try {
    if (url.startsWith("data:image/")) {
      return { data: url, format: url.startsWith("data:image/png") ? "PNG" : "JPEG" };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6_000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    return {
      data: new Uint8Array(await response.arrayBuffer()),
      format: type.includes("png") || url.toLocaleLowerCase().includes(".png") ? "PNG" : "JPEG",
    };
  } catch {
    return null;
  }
}


export async function loadLogbookAssets(photos: ReportLogbookPhoto[]) {
  const urls = [...new Set(photos
    .map((photo) => photo.url)
    .filter((url): url is string => Boolean(url)))];
  const pairs = await Promise.all(urls.map(async (url) => [url, await loadImageAsset(url)] as const));
  return new Map(pairs.filter((pair): pair is readonly [string, ImageAsset] => Boolean(pair[1])));
}


// Rasterized directly from public/OGC-LOGO.svg so the server-side PDF
// generator can embed the official mark without relying on a browser DOM.
export const OGC_LOGO_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAVwAAAFYCAYAAAAfh0Q6AAAQAElEQVR4nOzdC5ycdX3v8d/cciGbhERiktmZTeClghdEVITSgAhargdsQUEQi3JR9Iji5SBt5dS2p3JOW6CicORgSjjiAYqtIEgADWCiCCgcGkFahG5md2az2ZCQ3Vx2Nzuz/f7DhAbc3exlnv/8Z57P+/V6+D+zO2x2Z575zm9+/+eSNsCzbDa7z/Dw8JJMJtOqMee+lEgk9tX6LK3P0vqsPdfduMft+e5n6PZWrW/X6jat7xp1e5vG7brtxl3r7mu6vUXrXVpKWor6WrFQKGw2wLOEATWmQD0wmUweoGBboputWnaHar66Ptvqr19BXNToltKeY6VSWVcsFn9hQI0RuJg0BWtewfo2rb5NYbpr0fpbtMywxrdTy1qF8uMaH3NjZ2fn01qvGDBJBC7GJZ/PH63QOaQasG916wrYFosXVxU/pvFX+tsf0foTHR0dzxswTgQuRtTa2npEKpV6n1aPqy4Y2UsK3kcUwPdr/QH1hp82YBQELpxELpd7m6rX4xQexyo83quvzTFMWLUv/ICW+9ULvl+94BcNqCJwY0oVbE4V7MkuYHXz/btn/1FzT2j5Sblcvk/h+xNDrBG4MaJJrv1UxZ6lcD1TyzKDb64H/FON9/X393+vp6dnvSFWCNwmt99++82eOXPm6Vr9iBbXLkgb6k7BO6zn4udavX3Hjh23E77xQOA2IfVjZ6qS/S96TX9EL+oT9aXphmC58NWwRsPtO3fuvL27u3uDoSkRuE1EfdmTFbQf1eqpCtp9DA1JwfuwljsGBgbuoPJtLgRug1u4cOHrM5nMpxS0n9LNxYamUg3f76bT6e+2t7f3GxoagdugVM2+L5VKXazVD2rJGJrdZgXv8qGhoWu7urrWGRoSgdtA5s+fP6elpeU8rbpq9s2G2KlOtt1bqVS+2dnZudJ9ydAwCNwGoEmwg9Uy+Kxea2dXz54FuPB1hxVf19fXt/wlMQSPwA2YgtYF7CVaDjdgbDeq6v2Gqt61hmARuAFS0F6oivZPtLrUgIn5uYL3KgXv9w3BIXADUd139iJ9TPySKtqcAVPjDin+74VC4W5DMAjcOqseCfZZrX5eQbvAgBpy5/HVckV1gg11RuDWiSra+QrYL2r5jG7ONSBaj2i5QhXvjw11Q+B6tmTJksXlcvkyBe2FHA0G31TtrlGP94pisfigwTsC15OFCxfOmj59+hVa/ZxxbgPUmQteveFfrop3jcEbAteDfD7vDlT4C3q0CI2C9z7X2uJKFX4QuBFSn/a92pi/peWtBgRKoesujPntrVu3Xr558+YthsgQuBFoa2s7QBvxVQra0wxoENpmX9Q2+6eqdm8wDhmOBIFbQ9VdvP5cG+1/1c1pBjQgBe9T2obPV/D+ylBTBG5tpNSn/aTGr2lD3c+ABlc9KfqKcrn85VKptNFQEwTuFCloj1bIuo9gBxrQZJS7WzVc0dHRcbVhygjcSdpXZs+e/Xda/bgCl8cRze5ZLReozfAzw6QRFJOgSbFz9c5/DZcWRwzdMjg4eOn69et7DBNG4E7AokWLlmYymRUK2qMNiCkVG5s0fFxthrsME0Lgjk9avVp3OO6faX2GAXDBe6uWz3R2dm4yjAuBuxe5XO49yWTyZmNSDBhJd6VS+bhC917DXhG4Y1BVe211n1oAY1Cle9OOHTsu2bhxY59hVATuCLLZ7IGpVOr7HJILjJ9Ct6TlHFW7DxlGlDS8Sltb2yfT6fSzhC0wMXrNZNV+e1CfDL9lGBEVbtW8efPmtrS03KSN5oMGYEpU6a7Vcrqq3ecMryBwpbW19Qi9M9+usM0bgJpQ4G7TcpFC93uGXVIWb0m1EK5Q0Lp9a/c1ADWj19Q0LafPnTu3dcuWLffrS2WLudhWuKpqX6eq9p84iAGIHi2Gl8Vy0iybzR6ksH2SsAX80GvtYC1P5nK5sy3GYtdS0BN+osL2AS53A/i1R4shpxbDDy2GYtVSUNh+WU/4lVrYHQ6oI7UXHh8cHDylu7t7g8VIXAI3rcmxmzSeYwCC4A6U0HB8R0fHry0mmj5wFbTzNNyt5UgDEBSF7nYNZyt077QYaOoerloIb1D7wJ0w+WADEBy9PjMazlRfd6i3t3e1NbmmrXBV2f6+hnu0zDUAwVO1e3sqlfrj9vb2fmtSTRm4+Xz+DzT8QO+eMw1AI3lyYGDghGadTGu6wFVl+2ENtxmAhuQm08rl8nGlUulZazJNtXuUwvaP3VnoDUDDcmcdU2thtV7PTXfGvqYJXE2QuROF38QVdIHGp5fxfhpWqz14mDWRpghche3Xk8nktQagmbhdOldls9mm2aWz0avBhD52fFvjhQagKalNuEPLSc1wJYmGDlyFrbu447kGoOlpIu2UYrF4jzWwhm0pKGxvMMIWiA21DX+g9uEfWgNryMBVI/0qo40AxIom0tLuHNatra1nWINquJaCwvYv9MB/1QDEkvq5QxpO7ujouN8aTEMFrsL2SwrbvzEAcdev4D1aofu4NZCGCVz1bi7Ux4kbDABe9pKWZYVC4WlrEA0RuJogO1fvZis4qAHAa7hzLvyeQvcFawDBB5gq2z9SZft9A4CRrVNBdqTaCyULXNCBq57tu1XUrtHqdAOAUShw/61SqRxZLBZftIAFu1vY4sWLl2hYaYQtgL1QYfamVCp1vz4RB31K1iADd+HChbMymcy9ehBfZwAwPu9UZrizBQb7yT3ES+yk5s+f/0M9cIcbAEyAcuPAOXPmZHp7e1dZgIILXPVtv+OuXW8AMAnKj6Pmzp37zJYtW56xwARVere1tX1OwzUGAFMzoIm0o0I7MCKYwFXYfkAP0Eq9OzXVVSgA1IfypKdcLr+rVCp1WCCCCNxFixYtnTZt2r9odbYBQO08U6lU3t3Z2bnDAhBCNZlW2P6zEbYAau8tIe25UPdJM7US/lpDw55uDUDY3J4Ls2fP3t7b2/szq7O6pr7Cdpn6LD/lHAkAouRO6SiHd3V1PWF1VLegy2az+6XT6bVaXWQAEL0XBgYG3t7d3b3N6qRuPVyFreurELYAfDlA80XfsDqqSw83n89/QV2ETxkAeKTcObSeB0V4bym0tra+I5VKParVaQYA/vUqeA9at25dl3nmu6WQVti6VgJhC6Be5lQqlf9ndSg4vbYU2traLtNwpgFAHanCXTpnzpydvb29q80jbwm/cOHC/adPn/4b4/y2AAJQvfrvoR0dHb82T7y1FDQ7uNwIWwCBUJWb1nKTeSw8vbQU8vn8mfrDvmQAEJasWgsb1FrwclaxyJN9wYIFLTNnznzO2OcWQIDUWtja39//xp6envUWschbCjNmzPhfRtgCCJQ+fbcop75lHkRa4ba1tb1L7x6Pc64EAKFTVp2gCbT7LEKRVrj6A/6BsAXQIG50LVCLUGSTZrlc7vxkMnmhAZOkN2x3kpE+LZu19GgpaSloeV5Lr5aU3s/3MaAGtC3NSaVSszSBttIiEkn1mc1m99Ev3q4/YIEBY3OHVz6jcP1NdXRn6H+6VCptHO8PaG1tfZ3e3PfV6jxtc7tG/Yw9b+9ad6Nu76/xQANGUS6X31EsFp+yCKQtAgrbrxC2GMEGBao7CfTPtH082tfXt3bz5s1bbIr04nhRw4vjvX81oH9fq0dpWabf5QgDqpRfV2k4ziJQ8wo3n89ntQG/YBzkEGsK1mFtB/+q1TUuZN3S2dn5nIVpuiZ4363RnRDfBfGR+t1fZ4gtfUI6UdtrzVsLUQTuCm2sHzPEkgLrFxpu13KbZnxL1pgS2o6P0nb8Ua1/yF5uSSBGtB3/WtvvIVqtWA3VNHBVJbxFw9OGWNHG+UsNt6kquFUf7zutuUzTBPApLny1nGyc6S42tF2fr9BdbjVU08BVVfCgNspjDHHQpQ3yek0wrNAEV8FiYN68eXNbWlrO0epHtJ0vMzS7LvX6D2hvb++3GqlZ4CpsT9VGeKeh2f1KlezV6m/dpvUhi6lsNpvX5Mq51bbDmw1NSUXFFapy/9JqpJaBu1Yb39sMTUcbnetj3a3xKgXtw4ZXUcvhJG37f63lEENTcfuCDw4OHtDd3b3BaqAmgasN7gSV3vcamo37KHWzKtq/UdD+1jAmvQ7O0evAVUP7G5qGQvc6VbmfsRqoSeCqun1Y7+5HG5qC26VLwwq9s19Wq3f2GMno9XCRXg9f1fpCQ8Ornqh8SS32upnyob3auN6tjet/GJqCNq5HVdGeoor229vEMFEVd27VGTNmXK8e7w69Ntz+veyT3sD0HCb1ukjX4pDfKVe4Ctw79Qudamho2qCKWi5T0N5iqJnqUW1/oteI+0hK8DYovTbcm2droVDYbFMwpQpXG9Ob9EtcyxnBGlq/NqYry+XymcVi8QlDTfX19e1QZXT/rFmz3AFBc/Wlt7uKydBQ9JxlXGtBz+Uqm4IpBSVHlTU2bUBrtZwe8CG3TSebzR6aTqfv0OoBhkbTt3379taNGzf22SRNusJ150zQsJx368ZTnRS7WpMAH9Y7do/BG1W861Xt3ujO1VDt76JxTM9kMr1btmxZY5M06bDUxnKZu+qlodG4vQ6OUdh+UeNOg3elUmm7Hv+L3QlS7OXnAw1CtcoXbAqHd0+qwl24cOEszcB+T4HLceUNRBvLSr3Ij1ML4VlD3enTxW9bWlrcVVHerIVz9DYAPU+zZs+e7a7y+5hNwqQq3GnTprnLns8yNAwF7SWqqk6snjsWgXDPh56XU/X8XOBmwg3BU/b9N5ukSQWu/sELDA1BL+JNWg5TVXutIVh6fr7jDo13F101BE3PU76tre0Um4QJB67bFUzD7xkawTot71EF9UtD8AqFwgt6ro5U6K4wBE3P0aSu1zjhwE0mk580BE8bxNODg4OH6QX8vKGRDOk5O08thisNITtlyZIli22CJjpplpk7d+7NXCk1bArbh3fs2HHchg0bpnRUDOpHkzI/0eSM67efyIFF4XHPiV5nm/U8rZ7I/zehCjeXy7lz3u5nCNk/qkL6wFR2zkYY1Nf9poazjd33gqQsdG2FCb0ZTihw9Q+cbwjZN9QH/LDxAm0aevO8tVwuH69qaqshNEs0eTahq/uOO3Cr/YoTDEHSC/KbCtvPGZpOsVh8UKF7tJ5jdukLz4TmtMYduGrif4JeUpj0QlyuSuizhqZVKpWe1PP8Pq3SKgrLGYsWLVow3jtPpKXwYUOIvquwpdUTA+rprlWl+0FDUDKZzLhP4DWuwNVk2RtU3L7dEBRVPD9QG+E8Q2yovbBKz/tZhmAoG88Z733HW+GebQjNj1TZfkhj2RAret7dFZO/YgjFodlstm08dxxX4CrBP2QIyZOqbP/IYnyZ8rjT8/8/NdxgCEI6nR5XUbrXwK22E7j8eSD0cbJHz8fJWh0wxJpC92INPzKEYFxF6XgqXNoJ4dipwD1l3bp1XQbs2nmocoa2iV8Y6u2d42kr7DVwVU2xd0Ig9MK6RDPVkzoPJ5qTfZJPrwAADgtJREFUtgd3ccOTtG381lBXait8ZG/3GTNwq+2Etxrqzp1BSpMl/9uA13BXkh0aGnJXzh401NNe2wpjBm4ymRz37g6IjsL2MYXtpE4Hh3jo6ur6jdoLf2aop3ftra0wZuC6fqGhrvQcbNPwh8b5EbAXai/8rYafGepmb22FUQN3X+GqovWnwP28qtuSAXs3PDg4+FFtM9sN9XLaWN8cNXBbWlqONdTbKlUtNxowTuvXr29XoXSpoS70ZneEK1ZH+/6ogasn7f2GunGtBC3nGjBBmkS7QdvOvQbv3Am+xipWx+rhErj19SVaCZgstRbOcxcQNXinzP2D0b43YuDmcrlW/U9vNNTLg+wChqno7u7eoOEzBu+UnR8Y7XvJUf6HURMakevfuXPnxw2YIne1CLdLocG3A9ra2g4Y6RujBe6ELhuBmrqyq6trnQG18WWDd3qjG7FoHa2HO2pJjEhtGRgY+FsDakRV7k+ZQKuLETP0dwI3n8+7M4O93lAPX1fvbZsBNVSpVC43+Ha8jXBF35Eq3GUG79wFApPJ5N8bUGPFYvEpbV+3GrxRW3ZWa2vr4a/9+kiBe5jBOz1Bf9Xe3t5vQAS0ff2pQperg3ikx/yo136NwA3D+kKhcJ0BEdH29YKG/2PwRp9YfydLXxW4uVxupgZOx+jfNcap9RCx/v7+r7nB4MvYgatEfpfK4IlcOh1TpI95Q5rUoPJA5Hp6etZrYJ7An6Xz5s2bu+cXXhWuevHTTvDvHzs7OzkEE14MDg7+nV7nFYMXs2bNOnLP26+tZglc/ziEF96sX7++R8M9Bl9elakEbh2p0nje7ZhugEfa7v7B4MVrJ85eCdz58+fPUf/2DQZv9Hh/wwDP1MK6W6HbY/DhPXveeCVw1Ws4wuDTwNatW28ywD93uaZbDD68PpvN5nffeCVw9Y53iMGnH27atKnXgDrQpyv2jPFkz7bCK4GrJ+DNBm/0BsfEBeqmUCg8o+FXhsgpWw/dvb5n4B5k8KZcLt9tQB0xeebNW3av7NlSONjghR7rx0ul0kYD6qivr8/1cXcaIrVnMbsrcNXU3c9d+8zghR5r2gmou5dEb/4PGSKlx/hADSm3vitw0+n0gQZv6N8iIA8ZIqUCK5XL5XZdcmdX4FYqFfq3nihsN3Z0dPzSgABoLuEhQ+SSyeSujE1Wb1DheqJ3uwcNCITmEtxFJjmDWMR2F7W7ArfaY4Af7IqDkAzp9b/aEKndu90mqzcIXH+eMCAsDxkitXtPhd27hRG4nuijBRUugqJtkjZX9HYFbiKfz2eVvkWDD+2FQmF/AwKjHNimHNjHEJnBwcHXJ4eGhhYZvFCvjHYCgqSw/bkhUplMZkkylUotNPhC4CJUbJsRU8GVT+udjcD1RL2yfzUgTC8YIpVMJglcn/RYdxgQJgI3Yqpw25L6D4HrT6cBYXreELW82y2MwPVAb2zDnZ2dJQMCVBBtokOGKLUlaSl443a9GzYgTEPKgoIhSnlaCv7QTkDo6ONGK5s2WgpeqHogcBE6AjdCyoCEayksMETOtXANCFilUmHiLGJu0myzwYfnDAgbgRsxF7g/MkSuXC6vMiBgqnAfM0QqqSD4isaXDJFRO2FFqVR61oCAaRt1B+b8f0MklAP/kiwWi51DQ0OH6Ma97vIvhlpyh/J+raOj4zwDGoAKsIuNK0DUnLtSt5aTEgYAe1i8ePGSdDp9iVbdVQo4ZePUbEokEncWCoUV7gaBCwCeJA0A4AWBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4AmBCwCeELgA4EnaAHjR2tp6RjKZ/PtEIpE1xM7w8HBPwgB4kc/nn1LYvt0QW1S4gD9UtjFHDxcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcATAhcAPCFwAcCTtAHwIpFIDBlijQoX8Ge1IdaocAFPhoaGzksmkw9oabUmMzw8nFYFf5JWDzWMKmEAUAPZbHafdDr9a63ubxgRLQUANVEqlbar0t1oGBUtBQA1kc/nv6i2wmGGUdFSADBlCtuLFbbXGcZE4AKYEoXtJxS23zHsFS0FAJPmwlbDjYZxocIFMCm5XO4cVbb/Vws5Mk5UuAAmrBq2NxO2E8ODBWBCWltbz0gmk7cpa9mtdIKocAGMWzVsbyVsJ4cKF8C4aILsVA3/pLBNGSaFChfAXlXD9vuE7dRQ4QIYkybITlDQ/lALBdoU8QACGJULW/Vs7zSyoiaocAGMSBNkx6ZSqXu1Os1QE7xrAfgd1bC9xwjbmqLCBfAqbW1tyzQ8oGWGoabYlw7AK1zYDg8P32eEbSTYxQPALpogO1zDjxOJxD6GSNDDBbArbBW0hG3ECFwg5hYvXvzOati2GCJF4AIx5sI2k8ms0iph6wF7KQAxpTbCwclkcrVW5xq8oMIFYsiFrVoIDxlh6xWBC8RMNps9yIWtlvkGr2gpADGiyvYNCtqfa1lg8I4KF4gJF7bVni1hWycELhADixYtWloN20WGuiFwgSbnwjaTyRC2AaCHCzSx1tbWnCrbR9SzzRnqjgoXaFIubFOplKtsCdtAcPIaoAktWbJksaraNVrd32JieHj4KQ1D+rvnWKA4PSPQZBYsWLCoUqk8bDEJWwXtjnK5fFxHR8c7tP4mLZ0WKAIXaCKaIFswc+ZMd1DDGy0+ji8Wi+58ENbZ2blDf/sjFih6uECTcGE7bdq0n2r1QIuHQVW2JypsV7/m6wMWKAIXaAK5XG5+Mpl0YXuQxYDaBkNaTttd2b7mewOqci1EBC7Q4FzYVk9EE5ewLWs4Xe2DlaPcZdACReACDWzevHlzqyeiOdhiwIWtJgTPUmV71xj3GaTCBVBTLmxnz57tPlLHJWwr1bC9Y6z7qbVChQugdhYsWNAyc+ZMF7bvtBgYftnH9ha21fvSwwVQGy5sZ8yY8WOLSdhWXaCe7S3jvC8VLoCpy2az+6RSKXfBx8MtJlSxfrqjo2P5eO+vx4bABTA11bC9L05hK5cqbK+3iQl2P1yONAMawNKlS2dUw3aZxcfXCoXCNTZBbi8FCxQVLhA4F7aanb8nTmGr0LxGle2f2ySwWxiAyZrmwlbjsRYTCszrFbaX2iSFvFsYLQUgXOl8Pn+nxStslytsP21T4HYLs0ARuECgFLZ36KPxCRYTCsrvKGzPt6nrt0ARuEB4Uq6yVdieZvFxh8L2IqsBtWCGLFD0cIGwpNra2m7VeKrFhCrbuxS2Z2m1YjWQSqVoKQDYq2Q1bM+wmKiG7elaLVuNhLxbGIELhMGF7c0Wr7BdWQ3bmrYA1FIgcAGMKlEN23MsPlYpbF2Puub9VgIXwGgSmiC70WIUtqps1ySTyZMtopPMZDIZLrED4He5sE0kEp+wmFDYPloul49XdRvZrluuwlWgW4gIXKBOFLbXxSls5Yn+/v739/T0bLcIKdAJXAD/qRq2F1tMqLJdu3Xr1mM3b9681SI2NDQ0oLaChYjABTxT2F4dp7CVZxW4xyhst5gH06dPZ9IMwK4r7H5dYft5iwkF7XMDAwPv7ezs3GSe7Ny5M9hJszDPYQY0IYXtMeotPmgxobB9Xn/vUevWresyz9ra2oYtQLQUAE8UQJstPtZVKpVjOjo6vIdtyGgpAJ4Ui8WnFLp/ac2vW22E9+nv7bT6CfKMYQQu4JEqvitU+V1pTUpvKD36+5Z1d3f/u9WRfo8gzxhG4AKeaQLpcncJGWsy+ps2lcvlo/X3/dbqL8g9FQhcoA7cJWSaKXRd2Lpdv0ql0rMWgEQiEeSeCgQuUCdNFLpbXNiqsl1r4aDCBfBqjR66+t237ty589jAwjbYc+ISuECdNWro6nferuX9XV1dT1h4CFwAI2vA0O1Xn/R4VbaPWoDo4QIYUwOF7mC5XD65UCissUDRUgCwV6GHrtu/tVKpnFYsFldZ2AhcAHsXaujqd3IXejxdbYSVFji1FAhcAOMTWujqd1FhWzlLv9dd1hgIXADjF0roDr/sY2oj3GENQr8vk2YAJqYauldbHenfv0hthFussRC4ACZOofuFelW6+nc/rbC90RoPLQUAk1On9sKl+nevtwbEpBmAKamGrq8AvLxQKDTyIce0FABMjUL301GHrn7+XylsG/2cvQQugKmLMnRd20I//6vW+AhcALURRei6n+faFtYEOJcCgJqqZejq5yx3P8+aB5NmAGqrRqF7i37OBdZEmDQDEIkphu4dmiD7mMZhay4ELoBoTCZ0df+7FLZnabViTYYKF0CkJhK6ut9K3f90rZatCSWTSQIXQLTGGbqrdL/TNA5Zk+IE5AC8GCt09fU1qv5OtkBn8WuICheAH9XQvW7Pr7mwLZfLx7e3t/dbk6tUKu0WoJQBaEq9vb0/mjNnTiqRSLxXYfvP/f39Z3R3d2+zGOjr61uvv31//e3vsHCs/w8AAAD//4WMn8cAAAAGSURBVAMAhX4u4e6As/8AAAAASUVORK5CYII=";


export const preciseCurrency = (value: number, code: string) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: code || "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);


export function paintWhitePage(doc: jsPDF, addPage = false) {
  if (addPage) doc.addPage();
  doc.setFillColor(...COLORS.white);
  doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, "F");
}


export function drawCoverMark(doc: jsPDF) {
  const centerX = PAGE_WIDTH / 2;
  const centerY = PAGE_HEIGHT / 2 - 4;
  const width = 22;
  const height = width * 85.882 / 87.127;
  doc.addImage(
    OGC_LOGO_DATA_URL,
    "PNG",
    centerX - width / 2,
    centerY - height / 2,
    width,
    height,
    "ogc-logo",
    "FAST",
  );
}


export function portraitSectionTitle(doc: jsPDF, title: string, y: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(...COLORS.text);
  doc.text(title.toUpperCase(), MARGIN, y);
}


export function outlineCard(doc: jsPDF, x: number, y: number, width: number, height: number) {
  doc.setFillColor(253, 253, 253);
  doc.setDrawColor(222, 222, 219);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, width, height, 1.2, 1.2, "FD");
}


export function drawPortraitMetricCards(
  doc: jsPDF,
  y: number,
  items: Array<{ label: string; value: string; tone?: PdfColor }>,
  height = 19,
) {
  const gap = 1.1;
  const width = (CONTENT_WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach((item, index) => {
    const x = MARGIN + index * (width + gap);
    outlineCard(doc, x, y, width, height);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.secondary);
    const label = doc.splitTextToSize(item.label, width - 7)[0] || item.label;
    doc.text(label, x + 3.8, y + 6.2);
    doc.setFontSize(item.value.length > 12 ? 10.2 : 13.2);
    doc.setTextColor(...(item.tone || COLORS.text));
    doc.text(doc.splitTextToSize(item.value, width - 7)[0] || item.value, x + 3.8, y + 14.8);
  });
}


export function drawPortraitSummary(doc: jsPDF, y: number, summary: string) {
  const height = 25.5;
  outlineCard(doc, MARGIN, y, CONTENT_WIDTH, height);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(...COLORS.secondary);
  const lines = doc.splitTextToSize(summary || "Sin resumen disponible.", CONTENT_WIDTH - 8).slice(0, 6);
  doc.text(lines, MARGIN + 3.8, y + 6.2, { lineHeightFactor: 1.12 });
}


export function normalizedLabel(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}


export function measureBulletedNarrativeCard(doc: jsPDF, bullets: string[]) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  const wrapped: string[][] = bullets.map((bullet) => doc.splitTextToSize(bullet, CONTENT_WIDTH - 19).slice(0, 3));
  const lineHeight = 3.9;
  const contentHeight = wrapped.reduce((sum, lines) => sum + Math.max(1, lines.length) * lineHeight + 1.4, 0);
  const height = Math.min(72, Math.max(30, contentHeight + 7));
  return { wrapped, lineHeight, height };
}


export function drawBulletedNarrativeCard(doc: jsPDF, y: number, bullets: string[]) {
  const { wrapped, lineHeight, height } = measureBulletedNarrativeCard(doc, bullets);
  outlineCard(doc, MARGIN, y, CONTENT_WIDTH, height);
  let textY = y + 7.2;
  wrapped.forEach((lines) => {
    doc.setFillColor(...COLORS.secondary);
    doc.circle(MARGIN + 5.2, textY - 1.2, 0.42, "F");
    doc.setTextColor(...COLORS.secondary);
    doc.text(lines, MARGIN + 10.5, textY, { lineHeightFactor: 1.08 });
    textY += Math.max(1, lines.length) * lineHeight + 1.4;
  });
  return height;
}


export function drawImageCover(
  doc: jsPDF,
  asset: ImageAsset | undefined,
  photo: ReportLogbookPhoto | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  doc.setFillColor(246, 246, 244);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.2);
  doc.roundedRect(x, y, width, height, 1.1, 1.1, "FD");
  if (!asset) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...COLORS.secondary);
    doc.text(photo ? "Vista previa no disponible" : "Sin evidencia", x + width / 2, y + height / 2, { align: "center" });
    return;
  }
  let saved = false;
  try {
    const properties = doc.getImageProperties(asset.data);
    const sourceRatio = properties.width / Math.max(1, properties.height);
    const targetRatio = width / height;
    const renderedWidth = sourceRatio > targetRatio ? height * sourceRatio : width;
    const renderedHeight = sourceRatio > targetRatio ? height : width / Math.max(0.01, sourceRatio);
    const renderedX = x + (width - renderedWidth) / 2;
    const renderedY = y + (height - renderedHeight) / 2;
    doc.saveGraphicsState();
    saved = true;
    doc.roundedRect(x, y, width, height, 1.1, 1.1, null);
    doc.clip();
    doc.discardPath();
    doc.addImage(asset.data, asset.format, renderedX, renderedY, renderedWidth, renderedHeight, undefined, "FAST");
    doc.restoreGraphicsState();
    saved = false;
  } catch {
    if (saved) doc.restoreGraphicsState();
  }
}
