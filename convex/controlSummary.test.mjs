import { describe, expect, it } from "vitest";
import { getControlSummary, getControlSummaryScope, getControlProjectSummary } from "./desarrollos";
import { buildControlSummary } from "./domains/desarrollos/controlSummary";

const excelSerial = (year, month, day) =>
  (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000;

function database(input = {}, { documentLimit = Infinity } = {}) {
  const reads = { documents: 0 };
  const recordRead = (documents) => {
    reads.documents += documents.length;
    if (reads.documents > documentLimit) {
      throw new Error("Too many documents read in a single function execution");
    }
    return documents;
  };
  const tables = structuredClone({
    desarrollos: [],
    partidas: [],
    transacciones: [],
    pagos: [],
    weekly_projected_totals: [],
    programa_obra: [],
    programa_obra_detalle: [],
    programa_obra_activities: [],
    project_locations: [],
    ...input,
    users: [
      {
        _id: "user",
        clerkId: "control-test-user",
        email: "control-test@example.com",
        role: "admin",
        allowed_desarrollos: [],
      },
    ],
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "control-test-user" }) },
    db: {
      async get(id) {
        return recordRead(Object.values(tables).flat().filter((doc) => doc._id === id))[0] || null;
      },
      query(table) {
        const filters = [];
        const query = {
          withIndex(_index, predicate) {
            const builder = {
              eq(key, value) {
                filters.push([key, value]);
                return builder;
              },
            };
            predicate?.(builder);
            return query;
          },
          async collect() {
            return recordRead(
              (tables[table] || []).filter((doc) =>
                filters.every(([key, value]) => doc[key] === value),
              ),
            );
          },
          async first() {
            return (
              recordRead(
                (tables[table] || [])
                  .filter((doc) => filters.every(([key, value]) => doc[key] === value))
                  .slice(0, 1),
              )[0] || null
            );
          },
        };
        return query;
      },
    },
  };
  return { ctx, tables, reads };
}

describe("getControlSummary", () => {
  it("consolidates non-canceled projects in MXN with unified series, weighted EVM, and grouped top variances", async () => {
    const f = database({
      desarrollos: [
        {
          _id: "p-mxn",
          nombre: "Obra Cabos MXN",
          ubicacion: "Los Cabos",
          status: "Activo",
          moneda_principal: "MXN",
          honorarios_monto: 100,
        },
        {
          _id: "p-usd",
          nombre: "Obra Cabos USD",
          ubicacion: "Los Cabos",
          status: "Entregado",
          moneda_principal: "USD",
          honorarios_monto: 10,
        },
        {
          _id: "p-canceled",
          nombre: "Obra Cancelada",
          ubicacion: "Los Cabos",
          status: "Cancelado",
          moneda_principal: "MXN",
          honorarios_monto: 9999,
        },
        {
          _id: "p-cdmx",
          nombre: "Obra CDMX",
          ubicacion: "Ciudad de México",
          status: "Activo",
          moneda_principal: "MXN",
          honorarios_monto: 5000,
        },
      ],
      partidas: [
        {
          _id: "m-1",
          proyecto: "p-mxn",
          nivel: 1,
          nombre: "Albañilerías",
          presupuesto_original: 1000,
          presupuesto_aprobado: 1000,
          pagado: 400,
        },
        {
          _id: "m-2",
          proyecto: "p-mxn",
          nivel: 1,
          nombre: "Cimentación",
          presupuesto_original: 500,
          presupuesto_aprobado: 500,
          pagado: 700,
        },
        {
          _id: "u-1",
          proyecto: "p-usd",
          nivel: 1,
          nombre: "ALBAÑILERIAS",
          presupuesto_original: 100,
          presupuesto_aprobado: 100,
          pagado: 50,
        },
        {
          _id: "u-2",
          proyecto: "p-usd",
          nivel: 1,
          nombre: "Acabados",
          presupuesto_original: 100,
          presupuesto_aprobado: 100,
          pagado: 20,
        },
        {
          _id: "c-1",
          proyecto: "p-canceled",
          nivel: 1,
          nombre: "Cancelada",
          presupuesto_original: 50000,
          presupuesto_aprobado: 50000,
          pagado: 25000,
        },
        {
          _id: "d-1",
          proyecto: "p-cdmx",
          nivel: 1,
          nombre: "Obra CDMX",
          presupuesto_original: 80000,
          presupuesto_aprobado: 80000,
          pagado: 10000,
        },
      ],
      transacciones: [
        {
          _id: "tx-1",
          proyecto: "p-mxn",
          fecha: "10/01/2026",
          status: "Pagado",
          monto_total: 400,
          moneda: "MXN",
          tipo_cambio: "1",
        },
        {
          _id: "tx-2",
          proyecto: "p-mxn",
          fecha: "2026-01-20",
          status: "Pagado",
          monto_total: 700,
          moneda: "MXN",
          tipo_cambio: "1",
        },
        {
          _id: "tx-3",
          proyecto: "p-usd",
          fecha: "15/01/2026",
          status: "Pagado",
          monto_total: 50,
          moneda: "USD",
          tipo_cambio: "",
        },
        {
          _id: "tx-pending",
          proyecto: "p-usd",
          fecha: "18/01/2026",
          status: "Por pagar",
          monto_total: 999,
          moneda: "USD",
          tipo_cambio: "20",
        },
        {
          _id: "tx-canceled",
          proyecto: "p-canceled",
          fecha: "12/01/2026",
          status: "Pagado",
          monto_total: 25000,
          moneda: "MXN",
          tipo_cambio: "1",
        },
      ],
      weekly_projected_totals: [
        {
          _id: "wp-1",
          proyecto: "p-mxn",
          week_date: excelSerial(2026, 1, 10),
          weekly_total: 500,
          position: 0,
        },
        {
          _id: "wp-2",
          proyecto: "p-mxn",
          week_date: excelSerial(2026, 1, 24),
          weekly_total: 1000,
          position: 1,
        },
        {
          _id: "wp-3",
          proyecto: "p-usd",
          week_date: excelSerial(2026, 1, 10),
          weekly_total: 100,
          position: 0,
        },
        {
          _id: "wp-4",
          proyecto: "p-usd",
          week_date: excelSerial(2026, 1, 17),
          weekly_total: 100,
          position: 1,
        },
        {
          _id: "wp-canceled",
          proyecto: "p-canceled",
          week_date: excelSerial(2026, 1, 10),
          weekly_total: 99999,
          position: 0,
        },
      ],
      programa_obra: [
        {
          _id: "sched-mxn",
          proyecto: "p-mxn",
          partida_id: "m-1",
          fecha_inicio: "01/01/2026",
          fecha_fin: "01/06/2026",
          orden: 1,
          peso: 100,
        },
        {
          _id: "sched-usd",
          proyecto: "p-usd",
          partida_id: "u-1",
          fecha_inicio: "15/02/2026",
          fecha_fin: "01/09/2026",
          orden: 1,
          peso: 100,
        },
      ],
      programa_obra_detalle: [
        {
          _id: "det-mxn",
          proyecto: "p-mxn",
          programa_obra_id: "sched-mxn",
          nivel: 2,
          peso: 100,
          avance_porcentaje: 50,
        },
        {
          _id: "det-usd",
          proyecto: "p-usd",
          programa_obra_id: "sched-usd",
          nivel: 2,
          peso: 100,
          avance_porcentaje: 25,
        },
      ],
    });

    const result = await getControlSummary._handler(f.ctx, {
      locationKey: "Los Cabos",
      usdToMxn: 20,
      eurToMxn: 22,
    });

    const args = { locationKey: "Los Cabos", usdToMxn: 20, eurToMxn: 22 };
    const projectIds = await getControlSummaryScope._handler(database(f.tables).ctx, args);
    expect(projectIds).toEqual(["p-mxn", "p-usd"]);
    const partials = await Promise.all(projectIds.map(projectId => getControlProjectSummary._handler(database(f.tables).ctx, { ...args, projectId })));
    expect(buildControlSummary(partials)).toEqual(result);
    expect(await getControlProjectSummary._handler(database(f.tables).ctx, { ...args, projectId: "p-canceled" })).toBeNull();

    expect(result.projectCount).toBe(2);
    expect(result.currency).toBe("MXN");

    // Budget: p-mxn (1500 approved, 400+700+100=1200 spent, 100 honorarios)
    //       + p-usd @20 (200*20=4000 approved, (70+10)*20=1600 spent, 10*20=200 honorarios)
    expect(result.budget.presupuestoAprobado).toBe(5500);
    expect(result.budget.gastoTotal).toBe(2800);
    expect(result.budget.porGastar).toBe(2700);
    expect(result.budget.honorariosMonto).toBe(300);
    expect(result.budget.indirectosMonto).toBe(0);

    // Weighted EVM: EV = 1500*0.5 + 4000*0.25 = 750 + 1000 = 1750
    expect(result.earnedValue.approvedBudget).toBe(5500);
    expect(result.earnedValue.earnedValue).toBeCloseTo(1750, 6);
    expect(result.earnedValue.actualCost).toBe(2800);
    expect(result.earnedValue.physicalProgressPercent).toBeCloseTo((1750 / 5500) * 100, 6);
    expect(result.earnedValue.cpi).toBeCloseTo(1750 / 2800, 6);
    expect(result.earnedValue.eac).toBeCloseTo(5500 / (1750 / 2800), 6);

    // Unified real series (single running cumulative sum across both projects)
    expect(result.progressChartData).toEqual([
      { date: "2026-01-10", gastoTotal: 400 },
      { date: "2026-01-15", gastoTotal: 1400 }, // + 50 USD * 20
      { date: "2026-01-20", gastoTotal: 2100 }, // + 700 MXN
    ]);

    // Unified projected series (2026-01-10 combines 500 MXN + 100*20 MXN = 2500)
    expect(result.projectedSeries).toEqual([
      { date: "2026-01-10", amount: 2500 },
      { date: "2026-01-17", amount: 4500 }, // + 100 USD * 20
      { date: "2026-01-24", amount: 5500 }, // + 1000 MXN
    ]);

    // Grouped level-1 partidas across projects by normalized name:
    // "albanilerias": 1000 + 2000 = 3000 presupuesto, 400 + 1000 = 1400 pagado => varianza -1600
    // "acabados": 2000 presupuesto, 400 pagado => varianza -1600
    // "cimentacion": 500 presupuesto, 700 pagado => varianza +200
    expect(result.topVariancePartidas).toHaveLength(3);
    expect(result.topVariancePartidas.map((row) => row.partida)).toEqual([
      "Acabados",
      "Albañilerías",
      "Cimentación",
    ]);
    const albanilerias = result.topVariancePartidas.find((row) => row.partida === "Albañilerías");
    expect(albanilerias).toMatchObject({
      presupuesto: 3000,
      pagado: 1400,
      varianza: -1600,
    });
  });

  it("builds programaGeneral with date bounds, extensions, delays, archived filtering, and unscheduled projects last", async () => {
    const f = database({
      desarrollos: [
        {
          _id: "p-no-prog",
          nombre: "A - Obra Sin Programa",
          ubicacion: "Los Cabos",
          status: "Activo",
          moneda_principal: "MXN",
        },
        {
          _id: "p-delayed",
          nombre: "B - Obra Retrasada",
          ubicacion: "Los Cabos",
          status: "Activo",
          moneda_principal: "MXN",
        },
      ],
      partidas: [
        {
          _id: "part-1",
          proyecto: "p-delayed",
          nivel: 1,
          nombre: "Cimentación",
          presupuesto_aprobado: 1000,
          pagado: 500,
        },
        {
          _id: "part-arch",
          proyecto: "p-delayed",
          nivel: 1,
          nombre: "Archivada",
          presupuesto_aprobado: 500,
          pagado: 0,
        },
      ],
      programa_obra: [
        {
          _id: "sched-1",
          proyecto: "p-delayed",
          partida_id: "part-1",
          fecha_inicio: "01/01/2025",
          fecha_fin: "01/03/2025",
          orden: 1,
          peso: 100,
        },
        {
          _id: "sched-arch",
          proyecto: "p-delayed",
          partida_id: "part-arch",
          fecha_inicio: "01/01/2024",
          fecha_fin: "01/02/2024",
          archived: true,
          peso: 100,
        },
      ],
      programa_obra_detalle: [
        {
          _id: "det-1",
          proyecto: "p-delayed",
          programa_obra_id: "sched-1",
          nivel: 2,
          peso: 100,
          avance_porcentaje: 40,
          fecha_inicio: "01/01/2025",
          fecha_fin: "01/03/2025",
          tiempo_extra_cantidad: 15,
          tiempo_extra_unidad: "dias",
        },
      ],
    });

    const result = await getControlSummary._handler(f.ctx, { locationKey: "Los Cabos" });
    expect(result.programaGeneral.totalProjects).toBe(2);
    expect(result.programaGeneral.projectsWithSchedule).toBe(1);
    expect(result.programaGeneral.projectsWithoutSchedule).toBe(1);
    expect(result.programaGeneral.delayedProjectsCount).toBe(1);
    expect(result.programaGeneral.delayedPartidasCount).toBe(1);
    expect(result.programaGeneral.overallProgressPercent).toBeCloseTo(
      result.earnedValue.physicalProgressPercent,
      2,
    );

    expect(result.programaGeneral.projects.map((p) => p.id)).toEqual(["p-delayed", "p-no-prog"]);
    const [delayedProject, unscheduledProject] = result.programaGeneral.projects;
    expect(delayedProject).toMatchObject({
      hasSchedule: true,
      fechaInicio: "2025-01-01",
      fechaFin: "2025-03-01",
      extensionFin: "2025-03-16",
      avanceReal: 40,
      isDelayed: true,
      delayedPartidasCount: 1,
      totalPartidasCount: 1,
      programStatus: "delayed",
    });
    expect(delayedProject.partidas).toHaveLength(1);
    expect(delayedProject.partidas[0].partida).toBe("Cimentación");
    expect(unscheduledProject).toMatchObject({
      hasSchedule: false,
      fechaInicio: null,
      fechaFin: null,
      programStatus: "no_schedule",
      partidas: [],
    });
  });

  it("returns clean zero state when location has no non-canceled projects", async () => {
    const f = database({
      desarrollos: [
        { _id: "p-canceled", nombre: "Cancelada", ubicacion: "Los Cabos", status: "Cancelado" },
      ],
    });

    const result = await getControlSummary._handler(f.ctx, { locationKey: "Los Cabos" });
    expect(result).toEqual({
      projectCount: 0,
      currency: "MXN",
      budget: {
        presupuestoAprobado: 0,
        gastoTotal: 0,
        porGastar: 0,
        indirectosMonto: 0,
        honorariosMonto: 0,
      },
      earnedValue: {
        approvedBudget: 0,
        physicalProgressPercent: 0,
        earnedValue: 0,
        actualCost: 0,
        cpi: null,
        eac: null,
      },
      progressChartData: [],
      projectedSeries: [],
      topVariancePartidas: [],
      programaGeneral: {
        totalProjects: 0,
        projectsWithSchedule: 0,
        projectsWithoutSchedule: 0,
        delayedProjectsCount: 0,
        delayedPartidasCount: 0,
        overallProgressPercent: 0,
        projects: [],
      },
    });
  });
});
