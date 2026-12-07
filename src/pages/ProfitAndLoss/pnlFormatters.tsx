import { ResponsiveCurrency } from "@/components/ui/responsive-currency";
import { formatNumber, safeNumber } from "./pnlCalculations";

export const formatMetricCurrency = (amount: number) => {
  const absolute = Math.abs(safeNumber(amount));
  const sign = amount < 0 ? "-" : "";
  const compact =
    absolute >= 1_000_000
      ? `${sign}$${(absolute / 1_000_000).toFixed(1)}M`
      : absolute >= 1_000
        ? `${sign}$${(absolute / 1_000).toFixed(1)}k`
        : `${sign}$${formatNumber(absolute)}`;
  return <ResponsiveCurrency amount={safeNumber(amount)} compact={compact} />;
};

export const formatTableCurrency = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  return formatMetricCurrency(amount);
};

export const formatAccountingCurrency = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  if (amount < 0) return <>({formatMetricCurrency(Math.abs(amount))})</>;
  return formatMetricCurrency(amount);
};
