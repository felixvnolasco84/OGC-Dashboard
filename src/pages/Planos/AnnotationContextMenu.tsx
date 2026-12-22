import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Camera,
  CheckSquare,
  FileText,
  HelpCircle,
  Link2,
  Loader2,
  Map,
  MessageSquare,
  Plus,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { MentionableUser, PlanoAnnotation, PlanoDetail } from "./planosTypes";

type ActiveLinkDialog =
  | null
  | "tarea"
  | "rfi"
  | "plano"
  | "documento"
  | "foto";

type AnnotationContextMenuProps = {
  projectId: Id<"desarrollos">;
  plan: PlanoDetail;
  annotation: PlanoAnnotation;
  mentionableUsers: MentionableUser[];
  canWrite: boolean;
  onFocusComment: () => void;
};

export default function AnnotationContextMenu({
  projectId,
  plan,
  annotation,
  mentionableUsers,
  canWrite,
  onFocusComment,
}: AnnotationContextMenuProps) {
  const [activeDialog, setActiveDialog] = useState<ActiveLinkDialog>(null);
  const [submitting, setSubmitting] = useState(false);

  // Selection states
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [selectedRfiId, setSelectedRfiId] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [targetPage, setTargetPage] = useState("1");
  const [selectedDocId, setSelectedDocId] = useState("");
  const [selectedPhotoId, setSelectedPhotoId] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoCaption, setPhotoCaption] = useState("");
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Quick-create task states
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskPriority, setTaskPriority] = useState("Media");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskAssigneeId, setTaskAssigneeId] = useState("");

  // Quick-create RFI states
  const [rfiSubject, setRfiSubject] = useState("");
  const [rfiQuestion, setRfiQuestion] = useState("");
  const [rfiManagerId, setRfiManagerId] = useState("");
  const [rfiDueDate, setRfiDueDate] = useState("");

  const resources = useQuery(
    api.planoLinks.getLinkableResources,
    activeDialog ? { proyecto: projectId } : "skip",
  );
  const linkEntity = useMutation(api.planoLinks.linkEntity);
  const attachPhoto = useMutation(api.planoLinks.attachPhotoToAnnotation);
  const generateUploadUrl = useMutation(api.planos.generateUploadUrl);
  const createTask = useMutation(api.tareas.create);
  const createRfi = useMutation(api.rfis.create);

  const openDialog = (kind: Exclude<ActiveLinkDialog, null>) => {
    setActiveDialog(kind);
    if (kind === "tarea") {
      setSelectedTaskId("");
      setTaskTitle(`Seguimiento plano ${plan.numero || plan.titulo} (P${annotation.pagina})`);
      setTaskDesc(annotation.comentario);
      setTaskPriority("Media");
      setTaskDueDate("");
      setTaskAssigneeId("");
    }
    if (kind === "rfi") {
      setSelectedRfiId("");
      setRfiSubject(`Aclaración ${plan.numero || plan.titulo} (P${annotation.pagina})`);
      setRfiQuestion(annotation.comentario);
      setRfiManagerId("");
      setRfiDueDate("");
    }
    if (kind === "plano") {
      setSelectedPlanId("");
      setTargetPage("1");
    }
    if (kind === "documento") setSelectedDocId("");
    if (kind === "foto") {
      setSelectedPhotoId("");
      setPhotoFile(null);
      setPhotoCaption("");
    }
  };

  const handleLinkExisting = async (
    target_type: "tarea" | "rfi" | "plano" | "documento" | "foto",
    target_id: string,
    extra?: { target_page?: number; caption?: string },
  ) => {
    if (!target_id) return;
    setSubmitting(true);
    try {
      await linkEntity({
        anotacion_id: annotation._id,
        target_type,
        target_id,
        target_page: extra?.target_page,
        caption: extra?.caption,
      });
      setActiveDialog(null);
      toast.success("Vínculo agregado a la anotación");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible vincular el elemento");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAndLinkTask = async () => {
    if (!taskTitle.trim()) return toast.error("Escribe un título para la tarea");
    setSubmitting(true);
    try {
      const taskId = await createTask({
        proyecto: projectId,
        titulo: taskTitle.trim(),
        descripcion: taskDesc.trim() || undefined,
        asignados: taskAssigneeId ? [taskAssigneeId as Id<"users">] : [],
        prioridad: taskPriority,
        fecha_limite: taskDueDate || undefined,
        status: "Pendiente",
      });
      await linkEntity({
        anotacion_id: annotation._id,
        target_type: "tarea",
        target_id: taskId,
        caption: taskTitle.trim(),
      });
      setActiveDialog(null);
      toast.success("Tarea creada y vinculada al plano");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible crear la tarea");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAndLinkRfi = async () => {
    if (!rfiSubject.trim() || !rfiQuestion.trim()) {
      return toast.error("Completa el asunto y la pregunta del RFI");
    }
    setSubmitting(true);
    try {
      const rfiId = await createRfi({
        proyecto: projectId,
        subject: rfiSubject.trim(),
        question: rfiQuestion.trim(),
        drawing_number: plan.numero || plan.titulo,
        rfi_manager_id: rfiManagerId ? (rfiManagerId as Id<"users">) : undefined,
        assignee_ids: rfiManagerId ? [rfiManagerId as Id<"users">] : [],
        required_assignee_ids: [],
        distribution_user_ids: [],
        due_date: rfiDueDate || undefined,
        cost_impact: "unknown",
        schedule_impact: "unknown",
        is_private: false,
        submit_for_review: Boolean(rfiManagerId),
      });
      await linkEntity({
        anotacion_id: annotation._id,
        target_type: "rfi",
        target_id: rfiId,
        caption: rfiSubject.trim(),
      });
      setActiveDialog(null);
      toast.success("RFI creado y vinculado al plano");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible crear el RFI");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadAndAttachPhoto = async () => {
    if (!photoFile) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(photoFile.type)) {
      return toast.error("Formato no compatible. Usa JPG, PNG o WebP");
    }
    setSubmitting(true);
    try {
      const uploadUrl = await generateUploadUrl({ proyecto: projectId });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": photoFile.type },
        body: photoFile,
      });
      if (!response.ok) throw new Error("No fue posible subir la foto");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      await attachPhoto({
        anotacion_id: annotation._id,
        storage_id: storageId,
        nombre: photoFile.name,
        type: photoFile.type,
        size: photoFile.size,
        caption: photoCaption.trim() || photoFile.name,
      });
      setActiveDialog(null);
      toast.success("Foto adjuntada a la anotación");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No fue posible adjuntar la foto");
    } finally {
      setSubmitting(false);
    }
  };

  if (!canWrite) return null;

  const responsibleCandidates = mentionableUsers.filter(
    (u) => u.role === "admin" || u.role === "user",
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 rounded-sm border-border bg-card text-foreground shadow-none"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Vincular
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 rounded-sm">
          <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
            Se vinculará a la anotación seleccionada
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={onFocusComment}>
            <MessageSquare className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Comentario
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={() => openDialog("tarea")}>
            <CheckSquare className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Vincular tarea
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={() => openDialog("rfi")}>
            <HelpCircle className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Vincular RFI
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={() => openDialog("plano")}>
            <Map className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Vincular a otro plano
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={() => openDialog("documento")}>
            <FileText className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Vincular documento
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-10 gap-2" onSelect={() => openDialog("foto")}>
            <Camera className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
            Adjuntar foto
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Task dialog */}
      <Dialog open={activeDialog === "tarea"} onOpenChange={(open) => !open && !submitting && setActiveDialog(null)}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Vincular tarea</DialogTitle>
            <DialogDescription>Asocia una tarea existente o crea una nueva vinculada a esta anotación.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="existing">
            <TabsList className="grid w-full grid-cols-2 rounded-sm">
              <TabsTrigger value="existing" className="rounded-sm">Existente</TabsTrigger>
              <TabsTrigger value="create" className="rounded-sm">Crear nueva</TabsTrigger>
            </TabsList>
            <TabsContent value="existing" className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label>Selecciona una tarea</Label>
                <Select value={selectedTaskId} onValueChange={setSelectedTaskId}>
                  <SelectTrigger><SelectValue placeholder="Elegir tarea del proyecto..." /></SelectTrigger>
                  <SelectContent>
                    {(resources?.tareas || []).map((t) => (
                      <SelectItem key={t._id} value={t._id}>
                        {t.titulo} ({t.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button
                  type="button"
                  disabled={submitting || !selectedTaskId}
                  onClick={() => {
                    const match = resources?.tareas.find((t) => t._id === selectedTaskId);
                    void handleLinkExisting("tarea", selectedTaskId, { caption: match?.titulo });
                  }}
                >
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Vincular
                </Button>
              </DialogFooter>
            </TabsContent>
            <TabsContent value="create" className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="link-task-title">Título</Label>
                <Input id="link-task-title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="link-task-desc">Descripción</Label>
                <Textarea id="link-task-desc" rows={3} value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Prioridad</Label>
                  <Select value={taskPriority} onValueChange={setTaskPriority}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Baja">Baja</SelectItem>
                      <SelectItem value="Media">Media</SelectItem>
                      <SelectItem value="Alta">Alta</SelectItem>
                      <SelectItem value="Urgente">Urgente</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="link-task-due">Fecha límite</Label>
                  <Input id="link-task-due" type="date" value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Responsable (opcional)</Label>
                <Select value={taskAssigneeId || "none"} onValueChange={(v) => setTaskAssigneeId(v === "none" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="Sin asignar" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sin asignar</SelectItem>
                    {mentionableUsers.map((u) => (
                      <SelectItem key={u._id} value={u._id}>{u.name || u.email}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button type="button" disabled={submitting || !taskTitle.trim()} onClick={() => void handleCreateAndLinkTask()}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                  Crear y vincular
                </Button>
              </DialogFooter>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* RFI dialog */}
      <Dialog open={activeDialog === "rfi"} onOpenChange={(open) => !open && !submitting && setActiveDialog(null)}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Vincular RFI</DialogTitle>
            <DialogDescription>Conecta un RFI existente o genera uno nuevo con referencia directa a este plano.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="existing">
            <TabsList className="grid w-full grid-cols-2 rounded-sm">
              <TabsTrigger value="existing" className="rounded-sm">Existente</TabsTrigger>
              <TabsTrigger value="create" className="rounded-sm">Crear nuevo</TabsTrigger>
            </TabsList>
            <TabsContent value="existing" className="mt-4 space-y-4">
              <div className="space-y-2">
                <Label>Selecciona un RFI</Label>
                <Select value={selectedRfiId} onValueChange={setSelectedRfiId}>
                  <SelectTrigger><SelectValue placeholder="Elegir RFI..." /></SelectTrigger>
                  <SelectContent>
                    {(resources?.rfis || []).map((r) => (
                      <SelectItem key={r._id} value={r._id}>
                        {r.code} · {r.subject}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button
                  type="button"
                  disabled={submitting || !selectedRfiId}
                  onClick={() => {
                    const match = resources?.rfis.find((r) => r._id === selectedRfiId);
                    void handleLinkExisting("rfi", selectedRfiId, { caption: match ? `${match.code} ${match.subject}` : undefined });
                  }}
                >
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Vincular
                </Button>
              </DialogFooter>
            </TabsContent>
            <TabsContent value="create" className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="link-rfi-subject">Asunto</Label>
                <Input id="link-rfi-subject" value={rfiSubject} onChange={(e) => setRfiSubject(e.target.value)} maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="link-rfi-question">Pregunta técnica</Label>
                <Textarea id="link-rfi-question" rows={3} value={rfiQuestion} onChange={(e) => setRfiQuestion(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Responsable (opcional)</Label>
                  <Select value={rfiManagerId || "draft"} onValueChange={(v) => setRfiManagerId(v === "draft" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Guardar como borrador" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">Guardar como borrador</SelectItem>
                      {responsibleCandidates.map((u) => (
                        <SelectItem key={u._id} value={u._id}>{u.name || u.email}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="link-rfi-due">Fecha límite</Label>
                  <Input id="link-rfi-due" type="date" value={rfiDueDate} onChange={(e) => setRfiDueDate(e.target.value)} />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Se prellenará el plano: <strong>{plan.numero || plan.titulo}</strong>.
              </p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button type="button" disabled={submitting || !rfiSubject.trim() || !rfiQuestion.trim()} onClick={() => void handleCreateAndLinkRfi()}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                  Crear y vincular
                </Button>
              </DialogFooter>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Plan dialog */}
      <Dialog open={activeDialog === "plano"} onOpenChange={(open) => !open && !submitting && setActiveDialog(null)}>
        <DialogContent className="max-w-md rounded-sm">
          <DialogHeader>
            <DialogTitle>Vincular a otro plano</DialogTitle>
            <DialogDescription>Crea una referencia cruzada hacia otra lámina o detalle constructivo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Plano destino</Label>
              <Select value={selectedPlanId} onValueChange={setSelectedPlanId}>
                <SelectTrigger><SelectValue placeholder="Elegir plano..." /></SelectTrigger>
                <SelectContent>
                  {(resources?.planos || []).map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {[p.numero, p.titulo, p.revision ? `Rev. ${p.revision}` : ""].filter(Boolean).join(" · ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="link-target-page">Número de página destino</Label>
              <Input id="link-target-page" type="number" min={1} max={1000} value={targetPage} onChange={(e) => setTargetPage(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
            <Button
              type="button"
              disabled={submitting || !selectedPlanId}
              onClick={() => {
                const parsedPage = Math.max(1, Number.parseInt(targetPage, 10) || 1);
                const match = resources?.planos.find((p) => p._id === selectedPlanId);
                void handleLinkExisting("plano", selectedPlanId, {
                  target_page: parsedPage,
                  caption: match?.titulo,
                });
              }}
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Vincular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Document dialog */}
      <Dialog open={activeDialog === "documento"} onOpenChange={(open) => !open && !submitting && setActiveDialog(null)}>
        <DialogContent className="max-w-md rounded-sm">
          <DialogHeader>
            <DialogTitle>Vincular documento</DialogTitle>
            <DialogDescription>Enlaza una especificación, contrato o memoria técnica del proyecto.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>Documento del proyecto</Label>
            <Select value={selectedDocId} onValueChange={setSelectedDocId}>
              <SelectTrigger><SelectValue placeholder="Elegir documento..." /></SelectTrigger>
              <SelectContent>
                {(resources?.documentos || []).map((d) => (
                  <SelectItem key={d._id} value={d._id}>{d.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
            <Button
              type="button"
              disabled={submitting || !selectedDocId}
              onClick={() => {
                const match = resources?.documentos.find((d) => d._id === selectedDocId);
                void handleLinkExisting("documento", selectedDocId, { caption: match?.nombre });
              }}
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Vincular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Photo dialog */}
      <Dialog open={activeDialog === "foto"} onOpenChange={(open) => !open && !submitting && setActiveDialog(null)}>
        <DialogContent className="max-w-lg rounded-sm">
          <DialogHeader>
            <DialogTitle>Adjuntar foto</DialogTitle>
            <DialogDescription>Sube evidencia desde tu dispositivo o selecciona una foto existente de Bitácora.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="upload">
            <TabsList className="grid w-full grid-cols-2 rounded-sm">
              <TabsTrigger value="upload" className="rounded-sm">Subir nueva</TabsTrigger>
              <TabsTrigger value="bitacora" className="rounded-sm">De Bitácora</TabsTrigger>
            </TabsList>
            <TabsContent value="upload" className="mt-4 space-y-3">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex min-h-24 w-full flex-col items-center justify-center gap-2 border border-dashed border-border bg-card p-4 text-sm text-subtle-foreground"
              >
                <Upload className="h-5 w-5" aria-hidden="true" />
                <span>{photoFile ? photoFile.name : "Seleccionar imagen (JPG, PNG, WebP)"}</span>
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              />
              <div className="space-y-1.5">
                <Label htmlFor="link-photo-caption">Pie de foto (opcional)</Label>
                <Input id="link-photo-caption" value={photoCaption} onChange={(e) => setPhotoCaption(e.target.value)} maxLength={200} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button type="button" disabled={submitting || !photoFile} onClick={() => void handleUploadAndAttachPhoto()}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Adjuntar foto
                </Button>
              </DialogFooter>
            </TabsContent>
            <TabsContent value="bitacora" className="mt-4 space-y-3">
              <div className="max-h-60 grid grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {(resources?.fotos || []).length === 0 ? (
                  <p className="col-span-full py-6 text-center text-xs text-muted-foreground">No hay fotos registradas en este proyecto.</p>
                ) : (
                  (resources?.fotos || []).map((f) => (
                    <button
                      key={f._id}
                      type="button"
                      onClick={() => setSelectedPhotoId(f._id)}
                      className={`overflow-hidden rounded-sm border text-left transition ${selectedPhotoId === f._id ? "border-foreground ring-2 ring-foreground/20" : "border-border"}`}
                    >
                      {f.url ? (
                        <img src={f.url} alt={f.nombre} className="h-20 w-full object-cover" />
                      ) : (
                        <div className="flex h-20 items-center justify-center bg-muted"><Camera className="h-5 w-5 text-subtle-foreground" /></div>
                      )}
                      <p className="truncate p-1.5 text-[11px] text-foreground">{f.nombre}</p>
                    </button>
                  ))
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActiveDialog(null)} disabled={submitting}>Cancelar</Button>
                <Button
                  type="button"
                  disabled={submitting || !selectedPhotoId}
                  onClick={() => {
                    const match = resources?.fotos.find((f) => f._id === selectedPhotoId);
                    void handleLinkExisting("foto", selectedPhotoId, { caption: match?.nombre });
                  }}
                >
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Vincular foto
                </Button>
              </DialogFooter>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  );
}
