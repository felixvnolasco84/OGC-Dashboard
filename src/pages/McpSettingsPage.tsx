import { useMutation, useQuery } from "convex/react";
import { Copy, Plug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "../../convex/_generated/api";

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">
        {label}
        <input readOnly value={value} onFocus={event => event.target.select()} className="mt-1 block w-full rounded-md border bg-background px-3 py-2 font-mono text-sm" />
      </label>
      <Button variant="outline" size="sm" onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success(`${label} copiado`);
        } catch {
          toast.error("Selecciona y copia el valor directamente.");
        }
      }}><Copy className="size-4" /> Copiar {label === "URL del servidor" ? "URL" : "ID"}</Button>
    </div>
  );
}

export default function McpSettingsPage() {
  const settings = useQuery(api.mcpRequisitions.settings);
  const setMcpEnabled = useMutation(api.workspaces.setMcpEnabled);
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 md:px-8">
      <header>
        <p className="text-sm text-muted-foreground">Integraciones</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Plug className="size-5" aria-hidden="true" /> OGC Dashboard en Claude
        </h1>
      </header>
      {!settings && <p role="status">Cargando configuración…</p>}
      {settings?.status === "sin_acceso" && <p className="rounded-lg border p-4 text-sm">Esta cuenta todavía no tiene acceso al piloto.</p>}
      {settings?.status === "no_disponible" && <p className="rounded-lg border p-4 text-sm">El conector no está habilitado en este entorno.</p>}
      {settings?.status === "desactivado" && <p className="rounded-lg border p-4 text-sm">Claude está desactivado para esta empresa.</p>}
      {(settings?.status === "desactivado" || settings?.status === "ok") && settings.canManage && (
        <Button variant="outline" onClick={() => void setMcpEnabled({ enabled: settings.status === "desactivado" })
          .catch(() => toast.error("No se pudo actualizar la conexión de esta empresa."))}>
          {settings.status === "desactivado" ? "Habilitar Claude para esta empresa" : "Desactivar Claude para esta empresa"}
        </Button>
      )}
      {settings?.status === "ok" && (
        <>
          <section className="space-y-4 rounded-lg border bg-card p-5" aria-label="Datos del conector">
            <CopyField label="URL del servidor" value={settings.url} />
            <CopyField label="ID público del cliente OAuth" value={settings.clientId} />
            <p className="text-sm text-muted-foreground">
              {settings.captura ? "Consultas y captura habilitadas para tu cuenta."
                : settings.estadoCaptura === "pausada" ? "Consultas habilitadas. La captura está pausada en OGC."
                : "Acceso de consulta habilitado para tu cuenta."}
            </p>
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Configurar en Claude</h2>
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Abre <strong>Configuración → Conectores</strong> en Claude y agrega un conector personalizado.</li>
              <li>Usa el nombre <strong>OGC Dashboard</strong> y pega la URL del servidor.</li>
              <li>Selecciona tu propio cliente OAuth, pega el ID público y deja vacío el campo de secreto.</li>
              <li>Pulsa <strong>Conectar</strong> y autoriza con tu cuenta OGC en la pestaña del navegador.</li>
              <li>Activa el conector en una conversación{settings.captura ? " y confirma las nuevas requisiciones desde su tarjeta" : ""}.</li>
            </ol>
            <p className="text-sm text-muted-foreground">
              Si la conexión queda pendiente, revisa la pestaña del navegador. Puedes cancelar el intento pendiente y volver a conectar desde Claude en el navegador.
              Una vez conectado, pídele a Claude que verifique la conexión con OGC. Si aparece una referencia de soporte, compártela con OGC.
            </p>
            <a className="text-sm font-medium underline underline-offset-2" href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp" target="_blank" rel="noreferrer">Guía de conectores de Claude</a>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Prueba en el chat</h2>
            <ul className="space-y-2 text-sm">
              <li className="rounded-md border px-3 py-2">¿Qué obras tengo disponibles en OGC?</li>
              <li className="rounded-md border px-3 py-2">Verifica si mi conexión de OGC permite capturar requisiciones.</li>
              <li className="rounded-md border px-3 py-2">¿Qué requisiciones de mis obras están pendientes de revisión?</li>
              {settings.captura && <li className="rounded-md border px-3 py-2">Prepara una requisición de 20 bultos de cemento para Cimentación. Muéstrame la vista previa.</li>}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
