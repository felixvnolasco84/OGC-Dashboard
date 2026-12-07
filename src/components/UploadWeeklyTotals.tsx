import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { weeklyTotalsData, calculateTotal, getNonZeroEntries } from "@/utils/uploadWeeklyTotals";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CheckCircle2, Upload, Trash2, BarChart3 } from "lucide-react";
import { Id } from "../../convex/_generated/dataModel";

interface UploadWeeklyTotalsProps {
  proyectoId: Id<"desarrollos"> | null;
  proyectoNombre: string;
}

export function UploadWeeklyTotals({ proyectoId, proyectoNombre }: UploadWeeklyTotalsProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [uploadResult, setUploadResult] = useState<{ success: boolean; message: string } | null>(null);
  
  const uploadTotals = useMutation(api.weekly_projected_totals.uploadWeeklyTotals);
  const deleteTotals = useMutation(api.weekly_projected_totals.deleteByProject);
  const managed = useQuery(api.projectionImportHistory.isManaged, proyectoId ? { target: { kind: "expense", project_id: proyectoId } } : "skip");

  const handleUpload = async () => {
    if (!proyectoId) {
      setUploadResult({ success: false, message: "Por favor selecciona un proyecto primero" });
      return;
    }

    setIsUploading(true);
    setUploadResult(null);

    try {
      const result = await uploadTotals({
        proyecto: proyectoId,
        weeklyData: weeklyTotalsData,
      });

      setUploadResult({
        success: true,
        message: result.message,
      });
    } catch (error) {
      setUploadResult({
        success: false,
        message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = () => {
    if (!proyectoId) {
      setUploadResult({ success: false, message: "Por favor selecciona un proyecto primero" });
      return;
    }
    setConfirmDeleteOpen(true);
  };

  const confirmDelete = async () => {
    if (!proyectoId) return;
    setConfirmDeleteOpen(false);
    setIsUploading(true);
    setUploadResult(null);

    try {
      const result = await deleteTotals({
        proyecto: proyectoId,
      });

      setUploadResult({
        success: true,
        message: result.message,
      });
    } catch (error) {
      setUploadResult({
        success: false,
        message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const totalAmount = calculateTotal();
  const nonZeroEntries = getNonZeroEntries();

  return (
    <Card className="w-full max-w-2xl mx-auto">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 shrink-0" />
          Cargar Totales Semanales Proyectados
        </CardTitle>
        <CardDescription>
          Carga los totales semanales agregados de las proyecciones de tu Excel
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Statistics */}
        <div className="responsive-metrics">
          <div className="bg-background p-4 rounded-lg">
            <p className="text-xs text-muted-foreground mb-1">Total Semanas</p>
            <p className="text-2xl font-semibold">{weeklyTotalsData.length}</p>
          </div>
          <div className="bg-background p-4 rounded-lg">
            <p className="text-xs text-muted-foreground mb-1">Semanas con Datos</p>
            <p className="text-2xl font-semibold">{nonZeroEntries.length}</p>
          </div>
          <div className="bg-background p-4 rounded-lg">
            <p className="text-xs text-muted-foreground mb-1">Total Proyectado</p>
            <p className="text-lg font-semibold">
              ${new Intl.NumberFormat('es-MX').format(Math.round(totalAmount))}
            </p>
          </div>
        </div>

        {/* Project Selection Status */}
        <div className="bg-info-muted border border-info-border rounded-lg p-4">
          <p className="text-sm text-info">
            <strong>Proyecto seleccionado:</strong>{' '}
            {proyectoId ? proyectoNombre : 'Ninguno'}
          </p>
          {!proyectoId && (
            <p className="text-xs text-info mt-1">
              Por favor selecciona un proyecto antes de cargar los datos.
            </p>
          )}
        </div>

        {/* Data Preview */}
        <div>
          <p className="text-sm font-medium mb-2">Vista previa de datos:</p>
          <div className="bg-background p-4 rounded-lg max-h-48 overflow-y-auto">
            <div className="space-y-1 text-xs font-mono">
              <div className="flex justify-between border-b pb-1 mb-2">
                <span className="font-semibold">Fecha</span>
                <span className="font-semibold">Monto</span>
              </div>
              {weeklyTotalsData.slice(0, 5).map((item, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{item.date}</span>
                  <span>{item.amount}</span>
                </div>
              ))}
              <p className="text-center text-muted-foreground pt-2">
                ... y {weeklyTotalsData.length - 5} semanas más
              </p>
            </div>
          </div>
        </div>

        {/* Upload Result */}
        {uploadResult && (
          <Alert variant={uploadResult.success ? "default" : "destructive"}>
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{uploadResult.message}</AlertDescription>
          </Alert>
        )}

        {/* Action Buttons */}
        {managed && <p className="border border-border p-3 text-sm">Este proyecto conserva historial de Excel. Actualiza sus cifras desde <a className="underline" href="/admin/flujo">Proyecciones de gasto</a>.</p>}
        <div className="flex flex-col gap-3 min-[420px]:flex-row">
          <Button
            onClick={handleUpload}
            disabled={isUploading || !proyectoId || managed !== false}
            className="flex-1"
          >
            <Upload className="mr-2 h-4 w-4" />
            {isUploading ? 'Cargando...' : 'Cargar Datos'}
          </Button>
          <Button
            onClick={handleDelete}
            disabled={isUploading || !proyectoId || managed !== false}
            variant="destructive"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Eliminar
          </Button>
        </div>

        {/* Instructions */}
        <div className="bg-warning-muted border border-warning-border rounded-lg p-4">
          <p className="text-xs text-warning">
            <strong>Nota:</strong> Este proceso reemplazará todos los totales semanales existentes
            para el proyecto seleccionado. Los datos se cargarán automáticamente desde el archivo
            de configuración.
          </p>
        </div>
      </CardContent>
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar totales semanales</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Estás seguro de que quieres eliminar todos los totales semanales de este proyecto?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
