import { describe, expect, it } from "vitest";
import {
  computePolygonArea,
  computePolylineDistance,
  computeSegmentDistance,
  computeUnitsPerAspectUnit,
  formatMeasurement,
  type CalibrationSpec,
} from "./planMeasurements";

describe("planMeasurements geometry helpers", () => {
  const landscapeCalibration: CalibrationSpec = {
    point_a: { x: 0.1, y: 0.5 },
    point_b: { x: 0.6, y: 0.5 }, // 0.5 of sheet width
    aspect_ratio: 2, // width is 2x height (e.g. 2000 x 1000 px)
    known_distance: 10, // 10 meters across half the width -> full sheet is 20m x 10m
    unit: "m",
  };

  it("computes accurate linear scale across aspect ratios", () => {
    // 0.5 * 2 = 1.0 aspect unit = 10 m -> scale = 10
    expect(computeUnitsPerAspectUnit(landscapeCalibration)).toBeCloseTo(10, 6);

    // Full vertical height (1.0 normalized y) on a 20m x 10m sheet must equal 10m
    expect(
      computeSegmentDistance({ x: 0.2, y: 0 }, { x: 0.2, y: 1 }, landscapeCalibration),
    ).toBeCloseTo(10, 6);

    // Diagonal of a 4m x 3m room: dx = 0.2 (4m), dy = 0.3 (3m) -> 5m
    expect(
      computeSegmentDistance({ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.4 }, landscapeCalibration),
    ).toBeCloseTo(5, 6);
  });

  it("computes polyline distance across multiple segments", () => {
    const pts = [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 }, // 4m right
      { x: 0.3, y: 0.4 }, // 3m down
    ];
    expect(computePolylineDistance(pts, landscapeCalibration)).toBeCloseTo(7, 6);
  });

  it("computes accurate polygon area with Shoelace formula", () => {
    // 4m wide (0.2 of 20m) x 3m tall (0.3 of 10m) = 12 m²
    const rect = [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.4 },
      { x: 0.1, y: 0.4 },
    ];
    expect(computePolygonArea(rect, landscapeCalibration)).toBeCloseTo(12, 6);

    // Right triangle half of the rectangle = 6 m²
    const tri = [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.4 },
    ];
    expect(computePolygonArea(tri, landscapeCalibration)).toBeCloseTo(6, 6);
  });

  it("handles degenerate inputs safely and formats values with units", () => {
    expect(computePolygonArea([{ x: 0, y: 0 }, { x: 1, y: 0 }], landscapeCalibration)).toBe(0);
    expect(computePolylineDistance([{ x: 0, y: 0 }], landscapeCalibration)).toBe(0);
    expect(
      computeUnitsPerAspectUnit({
        ...landscapeCalibration,
        point_b: landscapeCalibration.point_a,
      }),
    ).toBe(0);
    expect(formatMeasurement(12.345, "m", false)).toBe("12.35 m");
    expect(formatMeasurement(38.2, "m", true)).toBe("38.20 m²");
    expect(formatMeasurement(450.7, "mm", false)).toBe("451 mm");
  });
});
