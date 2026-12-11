import { describe, expect, it } from "vitest";
import { getFamiliaChartData as getProjectChartData } from "./transacciones";
import { getFamiliaChartData as getSalesChartData } from "./sales_transacciones";

function chartContext(tables, read = () => {}) {
    return { db: {
        async get(id) {
            read();
            return tables.transacciones.find(transaction => transaction._id === id) ?? null;
        },
        query(table) {
            read();
            const filters = [];
            const result = {
                withIndex(_index, predicate) {
                    const builder = { eq(key, value) { filters.push([key, value]); return builder; } };
                    predicate(builder);
                    return result;
                },
                async collect() { return tables[table].filter(row => filters.every(([key, value]) => row[key] === value)); },
            };
            return result;
        },
    } };
}

describe.each([
    ["project", getProjectChartData, "partidas", "pagos", "transaccion_id", "Pagado"],
    ["sales", getSalesChartData, "sales_partidas", "sales_pagos", "sales_transaccion_id", "Cobrado"],
])("%s cumulative chart dates", (_name, query, partidaTable, pagoTable, transactionKey, status) => {
    it("preserves years and daily closing totals across overlapping dates and a year boundary", async () => {
        const transactions = [
            { _id: "last", fecha: "04/10/2026", status },
            { _id: "first", fecha: "05/01/2025", status },
            { _id: "new-year", fecha: "2026-01-05", status },
            { _id: "year-end", fecha: "2025-12-31", status },
            { _id: "fall", fecha: "2025-10-04", status },
            { _id: "same-day", fecha: "5/1/2026", status },
            { _id: "pending", fecha: "2026-10-05", status: "Pendiente" },
        ];
        const tables = {
            [partidaTable]: [{ _id: "work", proyecto: "project", sales_proyecto: "project", familia: "MANO DE OBRA" }],
            transacciones: transactions.map(transaction => ({ ...transaction, proyecto: "project" })),
            [pagoTable]: transactions.map((transaction, index) => ({
                _id: `pago-${index}`, _creationTime: index,
                partida_id: "work", sales_partida_id: "work", [transactionKey]: transaction._id, monto: 1_000,
            })),
        };
        const result = await query._handler(chartContext(tables), { proyecto_id: "project", familia: "MANO DE OBRA" });

        expect(result).toEqual({ dataPoints: [
            { date: "2025-01-05", monto: 1_000 },
            { date: "2025-10-04", monto: 2_000 },
            { date: "2025-12-31", monto: 3_000 },
            { date: "2026-01-05", monto: 4_000 },
            { date: "2026-01-05", monto: 5_000 },
            { date: "2026-10-04", monto: 6_000 },
        ], total: 6_000 });
    });
});

it("returns an empty construction chart under the read limit for a budget with 6,878 partidas and no paid transactions", async () => {
    const partidas = Array.from({ length: 6_878 }, (_, index) => ({ _id: `partida-${index}`, proyecto: "project" }));
    let reads = 0;
    const ctx = chartContext({ partidas, transacciones: [], pagos: [] }, () => {
        if (++reads > 4_096) throw new Error("Too many reads in a single function execution");
    });

    await expect(getProjectChartData._handler(ctx, { proyecto_id: "project" })).resolves.toEqual({ dataPoints: [], total: 0 });
    expect(reads).toBe(1);
});

it("uses project indexes for thousands of paid transactions and still applies the chart filters", async () => {
    const transacciones = Array.from({ length: 4_200 }, (_, index) => ({
        _id: `transaction-${index}`, proyecto: "project", fecha: "2026-12-10", status: "Pagado",
    }));
    const pagos = transacciones.map((transaction, index) => ({
        _id: `payment-${index}`, _creationTime: index, proyecto_id: "project", transaccion_id: transaction._id,
        partida_id: index % 2 === 0 ? "work" : "materials", monto: 1,
    }));
    const partidas = [
        { _id: "work", proyecto: "project", nombre: "OBRA", familia: "MANO DE OBRA", sub_partida: "ESTRUCTURA" },
        { _id: "materials", proyecto: "project", nombre: "OBRA", familia: "MATERIALES", sub_partida: "ACERO" },
    ];
    let reads = 0;
    const ctx = chartContext({ partidas, transacciones, pagos }, () => { reads++; });
    const result = await getProjectChartData._handler(ctx, {
        proyecto_id: "project", partidas: ["OBRA"], familias: ["MANO DE OBRA"], sub_partidas: ["ESTRUCTURA"],
    });

    expect(reads).toBe(3);
    expect(result.dataPoints).toHaveLength(2_100);
    expect(result.dataPoints.at(-1)).toEqual({ date: "2026-12-10", monto: 2_100 });
    expect(result.total).toBe(2_100);
});
