import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { Badge } from "../../src/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../../src/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../src/components/ui/tabs";
import { Focus, History, MessageSquare, Package } from "lucide-react";
import CommentThread, {
  type CommentRecord,
} from "../../src/components/comments/CommentThread";
import type { MentionableUser } from "../../src/components/mentions/mentionTypes";
import RFIDetailPage from "../../src/pages/RFIs/RFIDetailPage";
import type { Id } from "../../convex/_generated/dataModel";
import "../../src/index.css";
import "../../src/responsive.css";

const users: MentionableUser[] = [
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

const now = Date.UTC(2026, 11, 7, 19, 30);

function PlanosEvidenceView() {
  const [comments, setComments] = useState<CommentRecord[]>([
    {
      id: "plano-c1",
      text: "Validar cruce de ducto en eje C-4 con @Luis Pérez antes de emitir rev. 03.",
      author: "Ana López",
      createdAt: now - 45 * 60 * 1000,
      revision: 1,
      canManage: true,
      mentionedUsers: [
        {
          user_id: "user-luis" as Id<"users">,
          name: "Luis Pérez",
          email: "luis.perez@ogc.mx",
          start: 40,
          end: 51,
          label: "@Luis Pérez",
        },
      ],
    },
    {
      id: "plano-c2",
      text: "Cota verificada en campo según plano estructural E-201.",
      author: "Carla Ruiz",
      createdAt: now - 20 * 60 * 1000,
      revision: 1,
      canManage: false,
    },
  ]);

  return (
    <div className="min-h-screen bg-card text-foreground">
      <div className="border-b border-border px-8 py-5">
        <p className="text-xs text-muted-foreground">Torre Norte · Plano</p>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-2xl font-normal">
            A-102 · Planta Arquitectónica Nivel 2
          </h1>
          <Badge variant="outline">Vigente</Badge>
        </div>
      </div>
      <div className="grid min-h-[calc(100vh-6rem)] grid-cols-[minmax(0,1fr)_410px]">
        <section className="flex items-center justify-center border-r border-border bg-muted/30 p-8">
          <div className="w-full max-w-xl border border-border bg-card p-6">
            <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>Página 1 / 4</span>
              <span>Rev. 02 · Arquitectura</span>
            </div>
            <svg
              viewBox="0 0 640 380"
              className="w-full border border-border bg-background"
              aria-label="Plano esquemático"
            >
              <rect x="40" y="40" width="560" height="300" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
              <line x1="220" y1="40" x2="220" y2="340" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="6 4" />
              <line x1="420" y1="40" x2="420" y2="340" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="6 4" />
              <line x1="40" y1="190" x2="600" y2="190" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="6 4" />
              <rect x="370" y="145" width="95" height="70" fill="none" stroke="#2563eb" strokeWidth="2.5" rx="8" />
              <text x="382" y="136" fill="#2563eb" fontSize="13" fontFamily="sans-serif">
                Eje C-4 · Observación #1
              </text>
            </svg>
          </div>
        </section>
        <aside className="flex flex-col bg-card" data-comment-panel="true">
          <Tabs value="comments" className="h-full">
            <TabsList className="grid h-auto w-full grid-cols-2 rounded-none border-b border-border bg-card p-0">
              <TabsTrigger
                value="annotations"
                className="min-h-12 gap-1.5 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground"
              >
                <Focus className="h-4 w-4" />
                Anotaciones
              </TabsTrigger>
              <TabsTrigger
                value="comments"
                className="min-h-12 gap-1.5 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground"
              >
                <MessageSquare className="h-4 w-4" />
                Comentarios
                <span className="border border-border bg-muted px-1.5 py-0.5 text-xs">
                  {comments.length}
                </span>
              </TabsTrigger>
            </TabsList>
            <TabsContent value="comments" className="m-0 p-4">
              <CommentThread
                destination="Plano · A-102 Planta Arquitectónica Nivel 2"
                description="Conversación general de este plano."
                deleteNotice="El plano y sus anotaciones se conservan."
                available
                online
                canCreate
                mentionableUsers={users}
                compact
                defaultComposer
                comments={comments}
                onAdd={async () => undefined}
                onEdit={async (original, draft) => {
                  setComments((prev) =>
                    prev.map((c) =>
                      c.id === original.id
                        ? { ...c, text: draft.text, revision: c.revision + 1 }
                        : c,
                    ),
                  );
                }}
                onDelete={async () => undefined}
              />
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  );
}

function TareasEvidenceView() {
  const [comments, setComments] = useState<CommentRecord[]>([
    {
      id: "task-c1",
      text: "Confirmar volumen de concreto con @Luis Pérez antes del viernes.",
      author: "Ana López",
      createdAt: now - 60 * 60 * 1000,
      revision: 1,
      canManage: true,
      mentionedUsers: [
        {
          user_id: "user-luis" as Id<"users">,
          name: "Luis Pérez",
          email: "luis.perez@ogc.mx",
          start: 34,
          end: 45,
          label: "@Luis Pérez",
        },
      ],
    },
  ]);

  Object.assign(window, {
    __simulateTaskConflict: () => {
      setComments([
        {
          id: "task-c1",
          text: "Volumen actualizado a 145 m³ con @Luis Pérez y @Carla Ruiz.",
          author: "Ana López",
          createdAt: now - 60 * 60 * 1000,
          revision: 2,
          canManage: true,
        },
      ]);
    },
  });

  return (
    <div className="min-h-screen bg-background p-8">
      <Sheet open onOpenChange={() => undefined}>
        <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-2xl">
          <SheetHeader className="border-b border-border p-6 text-left">
            <div className="flex items-center gap-2">
              <Badge variant="outline">Alta</Badge>
              <Badge variant="outline">En progreso</Badge>
            </div>
            <SheetTitle className="text-left text-2xl font-normal">
              Revisar estimación de instalaciones hidráulicas
            </SheetTitle>
            <SheetDescription className="text-left">
              Instalaciones · Creada por Ana López · Torre Norte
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
              <TabsContent value="comments" className="mt-4">
                <CommentThread
                  destination="Tarea · Revisar estimación de instalaciones hidráulicas"
                  description="Conversación colaborativa de esta tarea."
                  deleteNotice="La tarea, sus subtareas y el historial se conservan."
                  available
                  online
                  canCreate
                  mentionableUsers={users}
                  compact
                  defaultComposer
                  comments={comments}
                  onAdd={async () => undefined}
                  onEdit={async () => undefined}
                  onDelete={async () => undefined}
                />
              </TabsContent>
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function RequisicionesEvidenceView() {
  const [comments] = useState<CommentRecord[]>([
    {
      id: "req-c1",
      text: "Confirmar recepción parcial de acero en bodega con @Carla Ruiz.",
      author: "Ana López",
      createdAt: now - 90 * 60 * 1000,
      revision: 1,
      canManage: true,
      mentionedUsers: [
        {
          user_id: "user-carla" as Id<"users">,
          name: "Carla Ruiz",
          email: "carla.ruiz@constructora.mx",
          start: 51,
          end: 62,
          label: "@Carla Ruiz",
        },
      ],
    },
    {
      id: "req-c2",
      text: "Factura revisada y programada para pago semanal (@Roberto Díaz).",
      author: "Luis Pérez",
      createdAt: now - 30 * 60 * 1000,
      revision: 1,
      canManage: false,
      mentionedUsers: [
        {
          user_id: "user-roberto" as Id<"users">,
          name: "Roberto Díaz",
          email: "roberto.diaz@ogc.mx",
          start: 50,
          end: 63,
          label: "@Roberto Díaz",
        },
      ],
    },
  ]);

  return (
    <div className="min-h-screen bg-background p-8">
      <Sheet open onOpenChange={() => undefined}>
        <SheetContent
          data-square-modal=""
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-2xl"
        >
          <SheetHeader className="space-y-4 border-b border-border p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-none bg-disabled text-sm text-foreground">
                  C
                </div>
                <div>
                  <p className="text-sm text-foreground">Carla Ruiz</p>
                  <p className="text-xs text-muted-foreground">05/12/2026</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-none border border-info-border bg-info-muted px-3 py-1 text-xs text-info">
                  En proceso
                </span>
                <span className="rounded-none border border-success-border bg-success-muted px-3 py-1 text-xs text-success">
                  Aprobada
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <SheetTitle className="text-left text-xl font-normal">
                  Detalle de Requisición · REQ-042
                </SheetTitle>
                <SheetDescription className="text-left text-sm">
                  2 familia(s) • 4 item(s)
                </SheetDescription>
              </div>
              <div className="flex items-center gap-2 text-sm text-foreground">
                <Package className="h-4 w-4 text-muted-foreground" />
                Material
              </div>
            </div>
          </SheetHeader>
          <Tabs value="comments">
            <TabsList className="grid h-auto w-full grid-cols-2 rounded-none border-b border-border bg-card p-0">
              <TabsTrigger
                value="detail"
                className="min-h-11 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground"
              >
                Detalle
              </TabsTrigger>
              <TabsTrigger
                value="comments"
                className="min-h-11 gap-2 rounded-none border-b-2 border-transparent bg-card data-[state=active]:border-foreground"
              >
                <MessageSquare className="h-4 w-4" />
                Comentarios
                <span className="border border-border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  {comments.length}
                </span>
              </TabsTrigger>
            </TabsList>
            <TabsContent value="comments" className="mt-0 p-6">
              <CommentThread
                destination="Requisición REQ-042"
                description="Conversación colaborativa de esta requisición. El historial de estados y revisiones se conserva aparte."
                deleteNotice="La requisición, sus documentos y el historial de estados se conservan."
                available
                online
                canCreate
                mentionableUsers={users}
                compact
                squareModal
                defaultComposer
                comments={comments}
                onAdd={async () => undefined}
                onEdit={async () => undefined}
                onDelete={async () => undefined}
              />
            </TabsContent>
          </Tabs>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const view = new URLSearchParams(location.search).get("view") || "planos";

function App() {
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
      {view === "planos" && <PlanosEvidenceView />}
      {view === "tareas" && <TareasEvidenceView />}
      {(view === "requisiciones" || view === "requisiciones-delete") && (
        <RequisicionesEvidenceView />
      )}
    </MemoryRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <App />
    <Toaster />
  </TooltipProvider>,
);
