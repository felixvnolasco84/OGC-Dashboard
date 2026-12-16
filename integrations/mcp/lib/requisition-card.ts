export const requisitionCardUri = "ui://ogc/requisition-review-v3.html";
export const uiMimeType = "text/html;profile=mcp-app";

export const requisitionCard = String.raw`<!doctype html>
<html lang="es-MX">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root { color-scheme: light dark; font: 14px/1.5 var(--font-sans, system-ui); color: var(--color-text-primary, CanvasText); }
    body { margin: 0; }
    main { padding: 16px; border: 1px solid var(--color-border-primary, GrayText); border-radius: 12px; overflow-wrap: anywhere; }
    h1 { font-size: 18px; margin: 0; }
    p { margin: 6px 0; }
    ul { list-style: none; margin: 14px 0; padding: 0; max-height: 270px; overflow: auto; }
    li { padding: 8px 0; border-top: 1px solid var(--color-border-secondary, GrayText); }
    small { display: block; }
    footer { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    button, a { font: inherit; }
    button { border-radius: 8px; padding: 7px 12px; cursor: pointer; }
    button:disabled { cursor: default; opacity: .65; }
    #create { background: #135c55; color: #fff; border: 1px solid #135c55; }
    #dismiss { background: Canvas; color: CanvasText; border: 1px solid GrayText; }
    a { color: var(--color-text-primary, LinkText); }
    [hidden] { display: none; }
  </style>
</head>
<body>
<main>
  <h1>Revisar requisición</h1>
  <section id="preview" hidden>
    <p id="project"></p>
    <p id="details"></p>
    <p id="notes"></p>
    <ul id="lines" aria-label="Renglones"></ul>
    <p id="subtotal"></p>
    <p id="expiration"></p>
  </section>
  <p id="status" role="status">Cargando vista previa…</p>
  <footer>
    <button type="button" id="create" disabled>Crear requisición</button>
    <button type="button" id="dismiss" disabled>Descartar</button>
    <a id="previous" target="_blank" rel="noopener noreferrer" hidden>Ver requisición anterior</a>
    <a id="ogc" target="_blank" rel="noopener noreferrer" hidden>Abrir en OGC</a>
  </footer>
</main>
<script>
(() => {
  const get = id => document.getElementById(id);
  const create = get("create");
  const dismiss = get("dismiss");
  const status = get("status");
  const link = get("ogc");
  const previous = get("previous");
  const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", currencyDisplay: "code" });
  const pending = new Map();
  let sequence = 0;
  let connected = false;
  let hostOrigin = "*";
  let hostCapabilities = {};
  let draft;
  let sizeObserver;
  let reviewedId;
  let mode;
  let expiresAt;
  let expiryTimer;

  const send = message => window.parent.postMessage({ jsonrpc: "2.0", ...message }, hostOrigin);
  const notify = (method, params) => send({ method, params });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Se agotó el tiempo de espera."));
    }, 20000);
    pending.set(id, { resolve, reject, timeout });
    send({ id, method, params });
  });

  function showLink(url, element = link) {
    try {
      const target = new URL(url);
      if (target.protocol !== "https:" || target.username || target.password) return;
      element.href = target.href;
      element.hidden = false;
    } catch {}
  }

  function updateActions() {
    const active = Boolean(draft) && Date.now() < expiresAt;
    create.textContent = mode === "estado" ? "Consultar resultado"
      : mode === "repetir" ? "Preparar otra igual" : "Crear requisición";
    create.disabled = !mode || (mode !== "estado" && !active);
    dismiss.disabled = !active || !mode || mode === "estado";
  }

  function displayExpiry(value) {
    expiresAt = Date.parse(value);
    if (!Number.isFinite(expiresAt)) return;
    get("expiration").textContent = "Vence " + new Intl.DateTimeFormat("es-MX", {
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(expiresAt);
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => {
      if (mode !== "estado" && mode && draft) status.textContent = "Vista previa vencida. Pide una nueva a Claude.";
      updateActions();
    }, Math.max(0, expiresAt - Date.now()));
  }

  function render(result) {
    const data = result?.structuredContent;
    if (!["pendiente_confirmacion", "repeticion_requerida"].includes(data?.estado)) {
      if (!reviewedId) status.textContent = data?.mensaje || "Pide a Claude una nueva vista previa.";
      return;
    }
    if (reviewedId) return;
    const preview = data.vista_previa;
    if (!preview || !Array.isArray(preview.items)) return;
    showLink(data.url);
    get("project").textContent = preview.obra;
    get("details").textContent = (preview.tipo === "material" ? "Material" : "Equipo")
      + (preview.fecha_entrega ? " · Entrega solicitada " + preview.fecha_entrega : "");
    get("notes").textContent = preview.descripcion ?? "";
    let known = 0;
    let missing = 0;
    const rows = preview.items.map(line => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = line.sub_partida;
      const description = document.createElement("small");
      description.textContent = line.partida + " / " + line.familia + " · " + line.cantidad + " " + line.unidad;
      const amount = document.createElement("small");
      if (typeof line.monto === "number") {
        known += line.monto;
        amount.textContent = money.format(line.monto)
          + (line.origen_precio === "catalogo" ? " · Precio de catálogo" : " · Precio capturado en el chat");
      } else {
        missing++;
        amount.textContent = "Por cotizar";
      }
      row.append(name, description, amount);
      return row;
    });
    get("lines").replaceChildren(...rows);
    get("subtotal").textContent = (missing < rows.length ? "Importe estimado " + money.format(known) : "Importe por cotizar")
      + (missing && missing < rows.length ? " · " + missing + " por cotizar" : "");
    get("preview").hidden = false;
    const clave = result._meta?.clave;
    if (!hostCapabilities.serverTools || typeof clave !== "string" || !/^[a-f0-9]{64}$/.test(clave)) {
      status.textContent = "Abre OGC para capturar esta requisición.";
      return;
    }
    reviewedId = data.borrador_id;
    draft = { borrador_id: data.borrador_id, clave };
    displayExpiry(data.vence);
    if (data.estado === "repeticion_requerida") {
      showLink(data.url_previa, previous);
      status.textContent = "Ya se creó una requisición igual, folio " + data.folio_previo + ".";
      mode = "repetir";
    } else {
      status.textContent = "Al crearla, quedará pendiente de revisión en OGC.";
      mode = "confirmar";
    }
    updateActions();
  }

  window.addEventListener("message", event => {
    if (event.source !== window.parent || (hostOrigin !== "*" && event.origin !== hostOrigin)) return;
    const message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    const waiting = pending.get(message.id);
    if (waiting && !message.method) {
      if (!connected && event.origin !== "null") hostOrigin = event.origin;
      clearTimeout(waiting.timeout);
      pending.delete(message.id);
      if (message.error) waiting.reject(new Error("La solicitud no se completó."));
      else waiting.resolve(message.result);
      return;
    }
    if (!connected) return;
    if (message.method === "ui/notifications/tool-result") render(message.params);
    if (message.method === "ui/notifications/tool-cancelled" && !draft) {
      status.textContent = "Claude canceló la preparación.";
    }
    if (message.method === "ui/resource-teardown") {
      draft = undefined;
      mode = undefined;
      clearTimeout(expiryTimer);
      updateActions();
      sizeObserver?.disconnect();
      send({ id: message.id, result: {} });
      connected = false;
    }
  });

  const tool = {
    confirmar: "confirmar_requisicion", estado: "estado_borrador_requisicion",
    descartar: "descartar_requisicion", repetir: "repetir_requisicion",
  };

  async function act(command) {
    if (!draft || !command) return;
    const current = draft;
    mode = undefined;
    updateActions();
    status.textContent = command === "confirmar" ? "Creando requisición…" : "Consultando OGC…";
    try {
      const reply = await request("tools/call", { name: tool[command], arguments: current });
      if (draft !== current) return;
      const result = reply?.structuredContent;
      if (!result || result.estado === "no_disponible") {
        const reference = typeof result?.diagnostico === "string" ? " Referencia de soporte: " + result.diagnostico : "";
        status.textContent = "Consulta el resultado desde esta tarjeta para verificar si OGC asignó un folio." + reference;
        mode = "estado";
        updateActions();
        return;
      }
      if (result?.estado === "creada") {
        draft = undefined;
        showLink(result.url);
        status.textContent = "Requisición " + result.folio + " registrada en OGC.";
        void request("ui/update-model-context", { structuredContent: {
          folio: result.folio, url: result.url,
        } }).catch(() => {});
      } else if (result.estado === "pendiente_confirmacion") {
        mode = "confirmar";
        previous.hidden = true;
        displayExpiry(result.vence);
        status.textContent = "Vista previa disponible. Al crearla, quedará pendiente de revisión en OGC.";
      } else if (result.estado === "repeticion_requerida") {
        mode = "repetir";
        status.textContent = result.mensaje;
      } else if (result.estado === "captura_pausada" || (command === "confirmar" && result.estado === "sin_acceso")) {
        mode = "estado";
        status.textContent = result.estado === "captura_pausada" ? result.mensaje : "Consulta el resultado para verificar si OGC asignó un folio.";
      } else {
        status.textContent = result.mensaje || "Pide una nueva vista previa desde Claude.";
        draft = undefined;
      }
    } catch {
      if (draft !== current) return;
      status.textContent = "No se recibió el resultado. Consulta el estado desde esta tarjeta. Si Claude solicita autorización, conecta OGC y vuelve a consultar.";
      mode = "estado";
    }
    updateActions();
  }

  create.addEventListener("click", event => {
    if (event.isTrusted && !create.disabled) void act(mode);
  });

  dismiss.addEventListener("click", event => {
    if (event.isTrusted && !dismiss.disabled) void act("descartar");
  });
  for (const element of [link, previous]) {
    element.addEventListener("click", event => {
      if (!event.isTrusted || !hostCapabilities.openLinks) return;
      event.preventDefault();
      void request("ui/open-link", { url: element.href }).catch(() => {
        status.textContent = "Claude no pudo abrir el enlace. Pídele que te muestre la URL de OGC.";
      });
    });
  }

  void request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "OGC Dashboard", version: "0.3.0" },
    appCapabilities: { availableDisplayModes: ["inline"] },
  }).then(result => {
    hostCapabilities = result.hostCapabilities ?? {};
    connected = true;
    notify("ui/notifications/initialized", {});
    sizeObserver = new ResizeObserver(() => notify("ui/notifications/size-changed", {
      width: document.documentElement.clientWidth, height: Math.ceil(document.body.getBoundingClientRect().height),
    }));
    sizeObserver.observe(document.body);
  }).catch(() => { status.textContent = "La tarjeta no está disponible. Abre el enlace de OGC desde el chat."; });
})();
</script>
</body>
</html>`;
