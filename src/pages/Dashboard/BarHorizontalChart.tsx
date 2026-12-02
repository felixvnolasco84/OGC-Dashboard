import { Doc } from 'convex/_generated/dataModel'
import { useMemo } from 'react'
import { Chart } from 'react-charts'
import styles from './material-analysis.module.css'

interface DataPoint {
  primary: string
  secondary: number
}

interface Series {
  label: string
  data: DataPoint[]
}

interface GroupedData {
  [key: string]: number
}

export default function BarHorizontalChart({ constructionData }: { constructionData: Doc<"partidas">[] }) {
  // Group and sum data by subPartida
  const groupedData = useMemo(() => {
    return constructionData.reduce<GroupedData>((acc, item) => {
      const key = item.sub_partida
      acc[key] = (acc[key] || 0) + Number(item.presupuesto_aprobado)
      return acc
    }, {})
  }, [constructionData])

  const topItems = useMemo(
    () => Object.entries(groupedData).sort(([, first], [, second]) => second - first).slice(0, 20),
    [groupedData],
  )

  const data: Series[] = useMemo(() => [{
    label: 'Total ($)',
    data: topItems.map(([name, amount]) => ({
      primary: name.length > 40 ? name.slice(0, 40) + '...' : name,
      secondary: amount,
    })),
  }], [topItems])

  // Calculate totals for the summary cards
  const summaryTotals = useMemo(() => {
    const totals = Object.values(groupedData).reduce(
      (sum, total) => sum + Number(total),
      0
    )
    
    const pending = constructionData.reduce(
      (sum, item) => sum + Number(item.presupuesto_aprobado),
      0
    )
    
    return {
      total: totals,
      items: Object.keys(groupedData).length,
      pending
    }
  }, [groupedData, constructionData])

  // Axes configuration
  const primaryAxis = useMemo(
    () => ({
      getValue: (datum: DataPoint) => datum.primary,
      position: 'left' as const,
    }),
    []
  )

  const secondaryAxes = useMemo(
    () => [
      {
        getValue: (datum: DataPoint) => datum.secondary,
        position: 'bottom' as const,
        formatters: {
          scale: (value: number) => `$${(value || 0).toLocaleString('es-MX', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}`
        }
      },
    ],
    []
  )

  return (
    <div className={`w-full min-w-0 ${styles.analysis}`}>
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-foreground mb-2">
          Análisis de Materiales de Construcción
        </h2>
        <p className="text-muted-foreground">
          Resumen de costos por tipo de material (Top 20)
        </p>
      </div>
      
      {topItems.length === 0 ? (
        <p className="border border-border bg-card p-4 text-sm text-muted-foreground">No hay materiales registrados en esta familia.</p>
      ) : <div className="rounded-lg bg-card p-4 shadow-lg sm:p-6">
        <div className="responsive-metrics mb-6">
          <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
            <h4 className="text-sm font-medium text-blue-700 mb-1">Valor Total</h4>
            <p className="text-2xl font-bold text-blue-900">
              {summaryTotals.total.toLocaleString('es-MX', {
                style: 'currency',
                currency: 'MXN',
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              })}
            </p>
          </div>
          <div className="bg-green-50 p-4 rounded-lg border border-green-100">
            <h4 className="text-sm font-medium text-green-700 mb-1">Tipos de Materiales</h4>
            <p className="text-2xl font-bold text-green-900">
              {summaryTotals.items}
            </p>
          </div>
          <div className="bg-orange-50 p-4 rounded-lg border border-orange-100">
            <h4 className="text-sm font-medium text-orange-700 mb-1">Por Liquidar</h4>
            <p className="text-2xl font-bold text-orange-900">
              {summaryTotals.pending.toLocaleString('es-MX', {
                style: 'currency',
                currency: 'MXN',
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              })}
            </p>
          </div>
        </div>

        <ul className={`divide-y divide-border border-y border-border ${styles.materials}`} aria-label="Materiales con mayor valor total">
          {topItems.map(([name, amount]) => (
            <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
              <span className="font-medium tabular-nums">{amount.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}</span>
            </li>
          ))}
        </ul>

        <div className={`h-[600px] w-full ${styles.chart}`}>
          <Chart
            options={{
              data,
              primaryAxis,
              secondaryAxes,
              defaultColors: ['#3B82F6'],
              padding: {
                left: 300,
                right: 50,
                top: 20,
                bottom: 40
              },
              dark: false
            }}
          />
        </div>

        <div className="mt-4 text-xs text-muted-foreground text-center">
          Mostrando los {topItems.length} materiales con mayor valor total
        </div>
      </div>}
    </div>
  )
}
