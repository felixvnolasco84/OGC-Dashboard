import type { MeasureUnit } from "./planosTypes";

export type NormalizedPoint = {
  x: number;
  y: number;
};

export type CalibrationSpec = {
  point_a: NormalizedPoint;
  point_b: NormalizedPoint;
  aspect_ratio: number;
  known_distance: number;
  unit: MeasureUnit;
};

/**
 * Converts normalized [0..1] sheet coordinates to an aspect-ratio-corrected
 * Cartesian space where Euclidean distance and area are isotropic.
 */
export function toAspectPoint(point: NormalizedPoint, aspectRatio: number): NormalizedPoint {
  const safeRatio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  return { x: point.x * safeRatio, y: point.y };
}

/**
 * Computes how many real-world units correspond to 1 unit in aspect-corrected space.
 */
export function computeUnitsPerAspectUnit(calibration: CalibrationSpec): number {
  const a = toAspectPoint(calibration.point_a, calibration.aspect_ratio);
  const b = toAspectPoint(calibration.point_b, calibration.aspect_ratio);
  const normDist = Math.hypot(b.x - a.x, b.y - a.y);
  if (normDist <= 0 || !Number.isFinite(calibration.known_distance) || calibration.known_distance <= 0) {
    return 0;
  }
  return calibration.known_distance / normDist;
}

export function computeSegmentDistance(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  calibration: CalibrationSpec,
  aspectRatio?: number,
): number {
  const ratio = aspectRatio ?? calibration.aspect_ratio;
  const scale = computeUnitsPerAspectUnit(calibration);
  if (scale <= 0) return 0;
  const a = toAspectPoint(p1, ratio);
  const b = toAspectPoint(p2, ratio);
  return Math.hypot(b.x - a.x, b.y - a.y) * scale;
}

export function computePolylineDistance(
  points: NormalizedPoint[],
  calibration: CalibrationSpec,
  aspectRatio?: number,
): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += computeSegmentDistance(points[i - 1], points[i], calibration, aspectRatio);
  }
  return total;
}

/**
 * Shoelace formula in aspect-corrected space scaled by scale^2.
 */
export function computePolygonArea(
  points: NormalizedPoint[],
  calibration: CalibrationSpec,
  aspectRatio?: number,
): number {
  if (points.length < 3) return 0;
  const ratio = aspectRatio ?? calibration.aspect_ratio;
  const scale = computeUnitsPerAspectUnit(calibration);
  if (scale <= 0) return 0;
  const projected = points.map((p) => toAspectPoint(p, ratio));
  let sum = 0;
  for (let i = 0; i < projected.length; i += 1) {
    const cur = projected[i];
    const next = projected[(i + 1) % projected.length];
    sum += cur.x * next.y - next.x * cur.y;
  }
  return (Math.abs(sum) / 2) * scale * scale;
}

export function formatMeasurement(value: number, unit: string, isArea = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const decimals = unit === "mm" ? 0 : safe >= 100 ? 1 : 2;
  const formatted = safe.toLocaleString("es-MX", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return isArea ? `${formatted} ${unit}²` : `${formatted} ${unit}`;
}
