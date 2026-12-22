import { lazy, Suspense, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Box, Eye, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFileSize } from "@/lib/attachments";
import { formatDateTime } from "@/lib/format";
import type { Modelo3DItem } from "./planosTypes";

const Model3DViewer = lazy(() => import("./Model3DViewer"));

const ACCEPTED_FORMATS = ["ifc", "glb", "gltf", "obj"] as const;
type SupportedFormat = (typeof ACCEPTED_FORMATS)[number];

function detectFormat(fileName: string): SupportedFormat | null {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext && (ACCEPTED_FORMATS as readonly string[]).includes(ext)) {
    return ext as SupportedFormat;
  }
  return null;
}

export default function Modelos3DSection({
  projectId,
  canWrite,
  currentUserId,
  isAdmin,
}: {
  projectId: Id<"desarrollos">;
  canWrite: boolean;
  currentUserId?: Id<"users">;
  isAdmin: boolean;
}) {
  const models = useQuery(api.modelos3d.getByProject, { proyecto: projectId }) as Modelo3DItem[] | undefined;
  const generateUploadUrl = useMutation(api.modelos3d.generateUploadUrl);
  const createModel = useMutation(api.modelos3d.create);
  const removeModel = useMutation(api.modelos3d.remove);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [nombre, setNombre] = useState("");
  const [disciplina, setDisciplina] = useState("");
  const [revision, setRevision] = useState("");
  const [activeModel, setActiveModel] = useState<Modelo3DItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Modelo3DItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleFileChange = (file?: File) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (ext === "rvt" || ext === "skp") {
      toast.error(`Los archivos .${ext.toUpperCase()} requieren Autodesk APS.`, {
        description: "Exporta tu modelo desde Revit/SketchUp a .IFC o .GLB para abrirlo en el visor 3D nativo.",
      });
      return;
    }
    const format = detectFormat(file.name);
    if (!format) {
      toast.error("Formato no compatible. Usa .IFC, .GLB, .GLTF o .OBJ");
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      toast.error("El modelo debe pesar menos de 150 MB");
      return;
    }
    setSelectedFile(file);
    if (!nombre.trim()) {
      setNombre(file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim());
    }
  };

  const handleUpload = async () => {
    if (!selectedFile || !nombre.trim()) return;
    const format = detectFormat(selectedFile.name);
    if (!format) return;
    setUploading(true);
    try {
      const uploadUrl = await generateUploadUrl({ proyecto: projectId });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": selectedFile.type || "application/octet-stream" },
        body: selectedFile,
      });
      if (!response.ok) throw new Error("No fue posible subir el modelo 3D");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      await createModel({
        proyecto: projectId,
        storage_id: storageId,
        nombre_archivo: selectedFile.name,
        nombre: nombre.trim(),
        disciplina: disciplina.trim() || undefined,
        revision: revision.trim() || undefined,
        formato: format,
        size: selectedFile.size,
      });
      setUploadOpen(false);
      setSelectedFile(null);
      setNombre("");
      setDisciplina("");
      setRevision("");
      toast.success("Modelo 3D cargado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible cargar el modelo 3D");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeModel({ modelo_id: deleteTarget._id });
      if (activeModel?._id === deleteTarget._id) setActiveModel(null);
      setDeleteTarget(null);
      toast.success("Modelo 3D eliminado");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible eliminar el modelo");
    } finally {
      setDeleting(false);
    }
  };

  if (activeModel) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-96 items-center justify-center rounded-sm border border-border bg-card">
            <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
          </div>
        }
      >
        <Model3DViewer model={activeModel} onClose={() => setActiveModel(null)} />
      </Suspense>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-card p-4">
        <div>
          <p className="text-sm font-medium text-foreground">Visualizador 3D / BIM</p>
          <p className="text-xs text-muted-foreground">
            Compatible con <strong>.IFC</strong>, <strong>.GLB</strong>, <strong>.GLTF</strong> y <strong>.OBJ</strong> (hasta 150 MB). Navegación orbital, recorrido, cortes, medición 3D, árbol de elementos y propiedades.
          </p>
        </div>
        {canWrite && (
          <Button type="button" size="sm" onClick={() => setUploadOpen(true)} className="gap-1.5 rounded-sm shadow-none">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Subir modelo 3D
          </Button>
        )}
      </div>

      {models === undefined ? (
        <div className="flex min-h-48 items-center justify-center rounded-sm border border-border bg-card">
          <Loader2 className="h-6 w-6 animate-spin text-subtle-foreground" />
        </div>
      ) : models.length === 0 ? (
        <div className="rounded-sm border border-dashed border-border bg-card px-6 py-16 text-center">
          <Box className="mx-auto h-9 w-9 text-subtle-foreground" aria-hidden="true" />
          <p className="mt-4 text-sm font-medium text-foreground">Aún no hay modelos 3D</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Sube un modelo exportado en .IFC o .GLB para validar el proyecto antes de ejecutarlo en obra.
          </p>
          {canWrite && (
            <Button type="button" size="sm" onClick={() => setUploadOpen(true)} className="mt-5 gap-2 rounded-sm shadow-none">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Subir primer modelo 3D
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {models.map((model) => {
            const canManage = isAdmin || (currentUserId && model.uploaded_by_id === currentUserId);
            return (
              <div key={model._id} className="flex flex-col justify-between rounded-sm border border-border bg-card p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40 text-subtle-foreground">
                    <Box className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-medium text-foreground">{model.nombre}</p>
                      <Badge variant="outline" className="rounded-sm px-1.5 py-0 text-[10px] uppercase font-normal">
                        .{model.formato}
                      </Badge>
                    </div>
                    <p className="mt-1 truncate text-xs text-subtle-foreground">
                      {[model.disciplina, model.revision ? `Rev. ${model.revision}` : undefined, formatFileSize(model.size)].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {formatDateTime(model.created_at)} · {model.uploaded_by_name}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
                  <Button type="button" size="sm" onClick={() => setActiveModel(model)} className="gap-1.5 rounded-sm shadow-none">
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Abrir en 3D
                  </Button>
                  {canManage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleteTarget(model)}
                      className="h-8 w-8 rounded-sm text-subtle-foreground hover:text-danger"
                      aria-label={`Eliminar ${model.nombre}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={uploadOpen} onOpenChange={(open) => !uploading && setUploadOpen(open)}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Subir modelo 3D</DialogTitle>
            <DialogDescription>
              Sube archivos .IFC, .GLB, .GLTF o .OBJ (hasta 150 MB). Para Revit o SketchUp exporta primero a IFC o GLB.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-24 w-full flex-col items-center justify-center gap-2 border border-dashed border-border bg-card p-4 text-sm text-subtle-foreground"
            >
              <Upload className="h-5 w-5" aria-hidden="true" />
              <span>{selectedFile ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})` : "Seleccionar archivo 3D"}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".ifc,.glb,.gltf,.obj"
              className="sr-only"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <div className="space-y-1.5">
              <Label htmlFor="model3d-name">Nombre</Label>
              <Input id="model3d-name" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Modelo estructural Torre A" maxLength={160} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="model3d-disc">Disciplina</Label>
                <Input id="model3d-disc" value={disciplina} onChange={(e) => setDisciplina(e.target.value)} placeholder="Estructura" maxLength={80} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="model3d-rev">Revisión</Label>
                <Input id="model3d-rev" value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="01" maxLength={40} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)} disabled={uploading}>Cancelar</Button>
            <Button type="button" onClick={() => void handleUpload()} disabled={uploading || !selectedFile || !nombre.trim()}>
              {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Subir modelo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-md rounded-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar modelo 3D</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará “{deleteTarget?.nombre}” y su archivo almacenado. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
