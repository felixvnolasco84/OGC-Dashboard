import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { Chart } from "react-charts";
import ProgressChart from "./ProgressChart";

vi.mock("convex/react", () => ({ useQuery: vi.fn() }));
vi.mock("react-charts", () => ({ Chart: vi.fn(() => null) }));

function projection(date, cumulative_total) {
    const week_date = (Date.parse(date) - Date.UTC(1899, 11, 30)) / 86_400_000;
    return { week_date, cumulative_total };
}

function renderTooltip({ date, data, projections = [], selectedRangoFecha = "Todo el tiempo" }) {
    useQuery.mockImplementation((query, args) => (
        args !== "skip" && getFunctionName(query) === "weekly_projected_totals:getCumulativeTotals"
            ? projections
            : undefined
    ));
    renderToStaticMarkup(React.createElement(ProgressChart, {
        data,
        proyectoId: "project",
        selectedRangoFecha,
    }));

    const options = Chart.mock.lastCall[0].options;
    const cutoff = new Date(`${date}T12:00:00`).getTime();
    const focusedPoint = options.data.flatMap(series => series.data)
        .find(point => point.primary.getTime() === cutoff);
    expect(focusedPoint).toBeDefined();
    return renderToStaticMarkup(options.tooltip.render({ focusedDatum: { primaryValue: focusedPoint.primary } }));
}

function tooltipAmount(tooltip, label) {
    return tooltip.match(new RegExp(label + "</span></div><span[^>]*>([^<]+)</span>"))?.[1];
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-25T18:00:00"));
});
afterEach(() => vi.useRealTimers());

describe("ProgressChart cumulative spending comparison", () => {
    it("shows the same day's closing real balance and the latest projection through that day", () => {
        const tooltip = renderTooltip({
            date: "2026-10-19",
            data: [
                { date: "2026-10-18", gastoTotal: 9_028_840 },
                { date: "19 Oct 2026", gastoTotal: 9_200_000 },
                { date: "19/10/2026", gastoTotal: 9_166_505 },
                { date: "2026-10-20", gastoTotal: 9_400_000 },
            ],
            projections: [projection("2026-10-13", 11_000_000), projection("2026-10-20", 12_498_818)],
        });

        expect(tooltip).toContain('dateTime="2026-10-19"');
        expect(tooltipAmount(tooltip, "Real acumulado")).toBe("$9,166,505");
        expect(tooltipAmount(tooltip, "Proyectado acumulado")).toBe("$11,000,000");
    });

    it("carries real spending forward from before the visible date range, including a balance of zero", () => {
        const renderWithStartingBalance = (gastoTotal) => renderTooltip({
            date: "2026-10-20",
            data: [
                { date: "2026-10-01", gastoTotal: 1_500 },
                { date: "2026-10-12", gastoTotal },
                { date: "2026-10-22", gastoTotal: 2_000 },
            ],
            projections: [projection("2026-10-20", 4_000)],
            selectedRangoFecha: "Ultimos 7 dias",
        });

        const tooltip = renderWithStartingBalance(1_000);
        expect(tooltipAmount(tooltip, "Real acumulado")).toBe("$1,000");
        expect(tooltipAmount(tooltip, "Proyectado acumulado")).toBe("$4,000");
        expect(tooltipAmount(renderWithStartingBalance(0), "Real acumulado")).toBe("$0");
    });

    it("distinguishes a missing projection from zero at the start of a plan", () => {
        const input = { date: "2026-10-19", data: [{ date: "2026-10-19", gastoTotal: 1_000 }] };
        expect(tooltipAmount(renderTooltip(input), "Proyectado acumulado")).toBe("Sin datos");
        const beforePlan = renderTooltip({ ...input, projections: [projection("2026-10-20", 4_000)] });
        expect(tooltipAmount(beforePlan, "Proyectado acumulado")).toBe("$0");
    });
});
