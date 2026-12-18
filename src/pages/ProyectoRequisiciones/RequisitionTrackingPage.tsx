import { useMemo, useState, type FormEvent } from "react";
import { useConvex, useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Download } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/money";
import { operationalPendingLabels, parseTrackingParams, trackingParams, trackingStatuses } from "@/lib/requisition-tracking";
import { api } from "../../../convex/_generated/api";

const controlStyle = "h-9 w-full rounded-md border bg-background px-2 text-sm";
const cell = "px-3 py-2 align-top";
const filterLabels = { revision: "Revisión", pago: "Pago", entrega: "Entrega" } as const;
const money = (value: number | null) => formatCurrency(value, "MXN", { fallback: "Sin importe registrado" });

export default function RequisitionTrackingPage() {
  const [params, setParams] = useSearchParams();
  const filters = parseTrackingParams(params);
  const cursor = params.get("pagina") ?? undefined;
  const projects = useQuery(api.requisitionTracking.projects);
  const page = useQuery(api.requisitionTracking.page, { filtros: filters, cursor });
  const filtersKey = JSON.stringify(filters);
  const reportRequests = useMemo(
    () => ({
      report: {
        query: api.requisitionTracking.report,
        args: { filtros: JSON.parse(filtersKey) as typeof filters, limite: 1 },
      },
    }),
    [filtersKey],
  );
  const reportResult = useQueries(reportRequests).report as FunctionReturnType<typeof api.requisitionTracking.report> | Error | undefined;
  const reportFailed = reportResult instanceof Error;
  const report = reportFailed ? undefined : reportResult;
  const convex = useConvex();
  const [downloading, setDownloading] = useState(false);
  const data = page?.estado === "ok" || page?.estado === "sin_resultados" ? page : undefined;
  const summary = report?.estado === "ok" || report?.estado === "sin_resultados" ? report : undefined;
  const issue = page && "mensaje" in page ? page.mensaje : undefined;
  const options = [...(projects ?? [])].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  function updateFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const [key, value] of data) if (typeof value === "string" && value.trim()) params.append(key, value.trim());
    setParams(trackingParams(parseTrackingParams(params)));
  }

  async function download(format: "excel" | "pdf") {
    setDownloading(true);
    try {
      const snapshot = await convex.query(api.requisitionTracking.report, { filtros: filters, exportar: true });
      if (snapshot.estado !== "ok" || !snapshot.items.length) {
        toast.error("mensaje" in snapshot ? snapshot.mensaje : "No hay requisiciones para exportar.");
        return;
      }
      if (snapshot.revision_reporte !== summary?.revision_reporte) {
        toast.info("El reporte cambió. Revisa los resultados actualizados antes de descargar.");
        return;
      }
      const { downloadTracking } = await import("./requisitionTrackingExport");
      await downloadTracking(format, snapshot);
    } catch {
      toast.error("No se pudo generar el reporte. Inténtalo de nuevo.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 md:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Seguimiento de requisiciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">Consulta revisión, pago y entrega en tus obras.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!summary?.total_requisiciones || downloading} onClick={() => void download("excel")}>
            <Download className="size-4" /> Excel
          </Button>
          <Button variant="outline" disabled={!summary?.total_requisiciones || downloading} onClick={() => void download("pdf")}>
            <Download className="size-4" /> PDF
          </Button>
        </div>
      </header>

      <form key={trackingParams(filters).toString()} onSubmit={updateFilters} className="space-y-4 rounded-lg border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-sm">Desde <span className="text-muted-foreground">(fecha de registro)</span>
            <input type="date" name="desde" defaultValue={filters.desde} className={controlStyle} />
          </label>
          <label className="space-y-1 text-sm">Hasta <span className="text-muted-foreground">(fecha de registro)</span>
            <input type="date" name="hasta" defaultValue={filters.hasta} className={controlStyle} />
          </label>
          <label className="space-y-1 text-sm">Folio
            <input name="folio" maxLength={80} defaultValue={filters.folio} className={controlStyle} />
          </label>
          <label className="space-y-1 text-sm">Pendiente operativo
            <select name="pendiente_operativo" defaultValue={filters.pendiente_operativo ?? ""} className={controlStyle}>
              <option value="">Cualquiera</option>
              {Object.entries(operationalPendingLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {Object.entries(trackingStatuses).map(([key, statuses]) => {
            const field = key as keyof typeof trackingStatuses;
            return (
              <label key={field} className="space-y-1 text-sm">{filterLabels[field]}
                <select name={field} defaultValue={filters[field] ?? ""} className={controlStyle}>
                  <option value="">Cualquier estado</option>
                  {statuses.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            );
          })}
        </div>
        <details className="rounded-md border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">
            {filters.obras?.length ? `Obras seleccionadas (${filters.obras.length})` : "Todas las obras"}
          </summary>
          {projects === undefined ? <p className="pt-2 text-muted-foreground">Cargando obras…</p> : (
            <fieldset className="mt-2 grid max-h-56 gap-2 overflow-auto sm:grid-cols-2">
              <legend className="sr-only">Obras del reporte</legend>
              {options.map(project => (
                <label key={project._id} className="flex items-center gap-2">
                  <input type="checkbox" name="obra" value={project._id} defaultChecked={filters.obras?.includes(project._id)} />
                  {project.nombre}
                </label>
              ))}
            </fieldset>
          )}
        </details>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={projects === undefined}>Aplicar filtros</Button>
          <Button type="button" variant="ghost" onClick={event => {
            event.currentTarget.form?.reset();
            setParams(new URLSearchParams());
          }}>Limpiar filtros</Button>
        </div>
      </form>

      {!page && <p role="status" className="text-sm text-muted-foreground">Cargando requisiciones…</p>}
      {issue && <div className="flex flex-wrap items-center gap-3 rounded-md border p-4 text-sm">
        <p role="status">{issue}</p>
        {cursor && <Button variant="outline" onClick={() => setParams(trackingParams(filters))}>Primera página</Button>}
      </div>}
      {data && (
        <section aria-label="Resultados" className="space-y-4">
          <p aria-live="polite" className="text-sm font-medium">
            {summary ? `${summary.total_requisiciones} requisiciones con estos filtros`
              : reportFailed ? "No se pudo calcular el resumen. Ajusta los filtros para intentarlo de nuevo." : report?.estado === "limite_reporte" ? report.mensaje : !report ? "Calculando el total del reporte…" : "El resumen no está disponible."}
          </p>
          {summary && summary.por_obra.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {summary.por_obra.map(project => (
                <li className="rounded-lg border bg-card p-3 text-sm" key={project.obra_id}>
                  <p className="font-medium">{project.obra}</p>
                  <p className="mt-1">{money(project.subtotal_estimado_mxn)} <span className="text-muted-foreground">· Estimado (MXN)</span></p>
                  <p className="text-muted-foreground">{project.requisiciones} requisiciones · {project.renglones_por_cotizar} renglones por cotizar</p>
                </li>
              ))}
            </ul>
          )}
          {data.items.length === 0 ? <p className="text-sm text-muted-foreground">{data.siguiente_cursor ? "Sin coincidencias en esta página." : "No hay más coincidencias."}</p> : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted text-muted-foreground">
                  <tr>{["Folio", "Obra", "Solicitud", "Entrega solicitada", "Revisión", "Pago", "Entrega", "Estimado (MXN)", "Por cotizar"].map(label =>
                    <th key={label} scope="col" className={cell}>{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.items.map(row => (
                    <tr key={row.requisicion_id}>
                      <td className={cell}><Link className="font-medium underline underline-offset-2" to={row.url}>{row.folio ?? "Ver requisición"}</Link></td>
                      <td className={cell}>{row.obra}</td>
                      <td className={cell}>{row.fecha_solicitud}</td>
                      <td className={cell}>{row.fecha_entrega ?? "Sin fecha"}</td>
                      <td className={cell}>{row.revision ?? "Sin registro"}</td>
                      <td className={cell}>{row.pago}</td>
                      <td className={cell}>{row.entrega}</td>
                      <td className={cell}>{money(row.subtotal_estimado_mxn)}</td>
                      <td className={cell}>{row.renglones_por_cotizar ?? "Sin calcular"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(cursor || data.siguiente_cursor) && (
            <nav aria-label="Paginación de requisiciones" className="flex gap-2">
              {cursor && <Button variant="outline" onClick={() => setParams(trackingParams(filters))}>Primera página</Button>}
              {data.siguiente_cursor && <Button variant="outline" onClick={() => {
                const next = trackingParams(filters);
                next.set("pagina", data.siguiente_cursor!);
                setParams(next);
              }}>Siguiente página</Button>}
            </nav>
          )}
        </section>
      )}
    </main>
  );
}
