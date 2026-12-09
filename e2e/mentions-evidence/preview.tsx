import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../../src/components/ui/sheet";
import { Badge } from "../../src/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "../../src/components/ui/tabs";
import { History, MessageSquare } from "lucide-react";
import MentionNotificationCenter from "../../src/components/mentions/MentionNotificationCenter";
import MentionCommentComposer from "../../src/components/mentions/MentionCommentComposer";
import MentionText from "../../src/components/mentions/MentionText";
import type {
  CommentMentionDraft,
  MentionableUser,
} from "../../src/components/mentions/mentionTypes";
import RFIDetailPage from "../../src/pages/RFIs/RFIDetailPage";
import BitacoraGalleryModal from "../../src/components/Bitacora/BitacoraGalleryModal";
import ProgramaObraComentarios from "../../src/pages/Programa Obra/ProgramaObraComentarios";
import type { ProgramaItem } from "../../src/pages/Programa Obra/programa-obra-types";
import { RequisicionStatusDialogs } from "../../src/pages/ProyectoRequisiciones/RequisicionStatusDialogs";
import type { ProyectoRequisicion } from "../../src/pages/ProyectoRequisiciones/requisicionesTypes";
import type { Id } from "../../convex/_generated/dataModel";
import "../../src/index.css";
import "../../src/responsive.css";

const stubUsers: MentionableUser[] = [
  {
    _id: "user-ana" as Id<"users">,
    clerkId: "clerk-ana",
    name: "Ana López",
    email: "ana.lopez@ogc.mx",
    role: "admin",
    identity_incomplete: false,
  },
  {
    _id: "user-luis" as Id<"users">,
    clerkId: "clerk-luis",
    name: "Luis Pérez",
    email: "luis.perez@ogc.mx",
    role: "user",
    identity_incomplete: false,
  },
  {
    _id: "user-carla" as Id<"users">,
    clerkId: "clerk-carla",
    name: "Carla Ruiz",
    email: "carla.ruiz@constructora.mx",
    role: "contratista",
    identity_incomplete: false,
  },
  {
    _id: "user-roberto" as Id<"users">,
    clerkId: "clerk-roberto",
    name: "Roberto Díaz",
    email: "roberto.diaz@ogc.mx",
    role: "finance",
    identity_incomplete: false,
  },
];

const photoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#cfd6d8"/><rect y="610" width="1200" height="190" fill="#8b8273"/><path d="M180 610V150H840V610" fill="#b7afa0" stroke="#5b6162" stroke-width="14"/><path d="M180 305H840M180 460H840M345 150V610M510 150V610M675 150V610" fill="none" stroke="#6d7373" stroke-width="12"/><rect x="910" y="240" width="22" height="370" fill="#6f7576"/><path d="M875 260H995M875 385H995M875 510H995" stroke="#6f7576" stroke-width="12"/></svg>`;

function NotificationsEvidenceView() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 flex h-11 items-center justify-between border-b border-border bg-card px-4">
        <span className="text-sm font-medium text-foreground">
          OGC · Torre Norte
        </span>
        <div className="flex items-center gap-2">
          <MentionNotificationCenter iconOnly />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 p-8">
        <h1 className="text-xl font-medium text-foreground">
          Resumen del proyecto
        </h1>
        <p className="text-sm text-muted-foreground">
          Centro global de menciones con acceso directo a cada módulo.
        </p>
      </main>
    </div>
  );
}

function TareasEvidenceView() {
  const [commentText, setCommentText] = useState("");
  const [mentions, setMentions] = useState<CommentMentionDraft[]>([]);

  return (
    <div className="min-h-screen bg-background p-8">
      <Sheet open onOpenChange={() => undefined}>
        <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-2xl">
          <SheetHeader className="border-b border-border p-6 text-left">
            <div className="flex items-center gap-2">
              <Badge variant="outline">Alta</Badge>
              <Badge variant="outline">En progreso</Badge>
            </div>
            <SheetTitle className="text-xl font-medium">
              Revisar estimación de instalaciones hidráulicas
            </SheetTitle>
            <SheetDescription>
              Torre Norte · Especialidad: Instalaciones
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-6 p-6">
            <Tabs value="comments">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="comments" className="gap-2">
                  <MessageSquare className="h-4 w-4" />
                  Comentarios
                </TabsTrigger>
                <TabsTrigger value="history" className="gap-2">
                  <History className="h-4 w-4" />
                  Historial
                </TabsTrigger>
              </TabsList>
              <div className="mt-4 space-y-4">
                <MentionCommentComposer
                  id="task-evidence-composer"
                  value={commentText}
                  mentions={mentions}
                  mentionableUsers={stubUsers}
                  submitting={false}
                  onChange={(value, nextMentions) => {
                    setCommentText(value);
                    setMentions(nextMentions);
                  }}
                  onSubmit={() => undefined}
                  placeholder="Agregar comentario. Usa @ para etiquetar"
                />

                <div className="border border-border p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        Ana López
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        07 dic, 14:15
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-6 text-foreground">
                    <MentionText
                      text="@Luis Pérez ¿puedes validar las cantidades del catálogo antes de enviar a revisión?"
                      mentionedUsers={[
                        {
                          user_id: "user-luis" as Id<"users">,
                          name: "Luis Pérez",
                          email: "luis.perez@ogc.mx",
                          start: 0,
                          end: 11,
                          label: "@Luis Pérez",
                        },
                      ]}
                    />
                  </p>
                </div>
              </div>
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function BitacoraEvidenceView() {
  const photos = [
    {
      _id: "photo-1",
      client_id: "photo-1",
      server_id: "photo-1",
      nombre: "Colado muro norte · Foto 1",
      descripcion: "Armado y cimbra en muro norte · Nivel 2",
      url: `data:image/svg+xml,${encodeURIComponent(photoSvg)}`,
      available_offline: false,
      pending: false,
    },
  ];
  return (
    <BitacoraGalleryModal
      isOpen
      onClose={() => undefined}
      photos={photos as any}
      initialIndex={0}
      initialCommentsOpen
      logTitle="Estructura · Muro norte"
      logDate="07 Dic, 2026"
      logResponsable="Ana López"
      online
    />
  );
}

function ProgramaEvidenceView() {
  const item = {
    id: "schedule-1",
    partida: "Estructura",
    presupuesto: 1200000,
    pagado: 450000,
    avanceReal: 45,
    financiero: 37.5,
    expanded: false,
    level: 0,
    children: [],
    schedule: {
      _id: "schedule-1" as Id<"programa_obra">,
      fecha_inicio: "01/12/2026",
      fecha_fin: "31/12/2026",
    },
  } as unknown as ProgramaItem;

  return (
    <div className="min-h-screen bg-background p-8">
      <ProgramaObraComentarios
        item={item}
        proyectoId={"proj-1" as Id<"desarrollos">}
        onClose={() => undefined}
      />
    </div>
  );
}

function RequisicionesEvidenceView() {
  const [comment, setComment] = useState("");
  const [mentions, setMentions] = useState<CommentMentionDraft[]>([]);
  const req = {
    _id: "req-42" as Id<"requisiciones">,
    proyecto: "proj-1" as Id<"desarrollos">,
    folio: "REQ-042",
    tipo: "material",
    status: "En proceso",
    status_entrega: "Pendiente",
    status_revision: "Aprobada",
    solicitante_nombre: "Carla Ruiz",
    fecha_solicitud: "05/12/2026",
  } as ProyectoRequisicion;

  return (
    <div className="min-h-screen bg-background p-8">
      <RequisicionStatusDialogs
        remissionReqId={null}
        remissionPhotos={[]}
        isUploadingRemission={false}
        onCloseRemission={() => undefined}
        onAddRemissionPhotos={() => undefined}
        onRemoveRemissionPhoto={() => undefined}
        onUploadRemissionPhotos={() => undefined}
        onsitePaymentReqId={null}
        onsitePaymentAmount=""
        onsitePaymentReason=""
        isRequestingOnsitePayment={false}
        onCloseOnsitePayment={() => undefined}
        onOnsiteAmountChange={() => undefined}
        onOnsiteReasonChange={() => undefined}
        onRequestOnsitePayment={() => undefined}
        statusHistoryDialogOpen
        onStatusHistoryOpenChange={() => undefined}
        pendingStatusChange={{
          requisicionId: req._id,
          paymentStatus: "Pagado",
          title: "Cambiar pago a Pagado · REQ-042",
          description:
            "El comentario y el comprobante de pago son opcionales. El cambio quedará en el historial.",
        }}
        pendingRequisicion={req}
        pendingTransition={{
          changed: true,
          before: "En proceso",
          rows: [
            { label: "Estado de pago", before: "En proceso", after: "Pagado" },
          ],
        }}
        isReviewUser
        isMarkingAsPaid
        isReceivingMaterials={false}
        confirmedPaymentPayee="Aceros del Norte S.A."
        onConfirmedPaymentPayeeChange={() => undefined}
        confirmedPaymentAmount="48500.00"
        onConfirmedPaymentAmountChange={() => undefined}
        materialsReceivedBy=""
        onMaterialsReceivedByChange={() => undefined}
        statusHistoryComment={comment}
        onStatusHistoryCommentChange={setComment}
        statusHistoryMentions={mentions}
        onStatusHistoryMentionsChange={setMentions}
        statusHistoryDocument={null}
        onStatusHistoryDocumentChange={() => undefined}
        isSubmittingStatusHistory={false}
        onResetStatusHistoryDialog={() => undefined}
        onConfirmStatusHistory={() => undefined}
        onReviewApproval={() => undefined}
        deleteDialogOpen={false}
        onDeleteDialogOpenChange={() => undefined}
        onDelete={() => undefined}
      />
    </div>
  );
}

const view = new URLSearchParams(location.search).get("view") || "notifications";

function EvidenceApp() {
  if (view === "rfis") {
    return (
      <MemoryRouter initialEntries={["/proyecto/proj-1/rfis/rfi-14?tab=responses"]}>
        <Routes>
          <Route
            path="/proyecto/:proyectoId/rfis/:rfiId"
            element={<RFIDetailPage />}
          />
        </Routes>
      </MemoryRouter>
    );
  }

  return (
    <MemoryRouter initialEntries={["/"]}>
      {view === "notifications" && <NotificationsEvidenceView />}
      {view === "tareas" && <TareasEvidenceView />}
      {view === "bitacora" && <BitacoraEvidenceView />}
      {view === "programa" && <ProgramaEvidenceView />}
      {view === "requisiciones" && <RequisicionesEvidenceView />}
    </MemoryRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <EvidenceApp />
    <Toaster />
  </TooltipProvider>,
);
