# OGC Dashboard en Claude

El conector remoto publica las consultas de obra, presupuesto, partidas, avance y requisiciones en `/mcp`. También incluye búsqueda en el catálogo de requisiciones y seguimiento de revisión, pago y entrega entre obras. Convex verifica la cuenta del piloto, su rol y su acceso a las obras de cada consulta. El seguimiento abre el reporte protegido en OGC, con descarga en Excel o PDF.

La captura desde Claude se habilita con `ogc:requisiciones:write` y una tarjeta interactiva de MCP Apps. La vista previa vence a los 15 minutos. Pulsar **Crear requisición** asigna el folio y deja la requisición pendiente de revisión en OGC. Si la tarjeta no está disponible, el conector devuelve el enlace al formulario de OGC. La herramienta `verificar_conexion` distingue entre una pausa del entorno y una autorización de captura pendiente. Si Claude interrumpe el consentimiento, vuelve a conectar desde Claude y pide la vista previa de nuevo.

Una vista previa nueva sustituye al borrador equivalente que esté pendiente. **Descartar** invalida el borrador en OGC. Si se interrumpió la respuesta al pulsar **Crear requisición**, usa **Consultar resultado** desde la misma tarjeta. Si ya existe una requisición igual generada en los últimos 15 minutos, la tarjeta muestra el folio y permite preparar otra mediante un clic adicional.

**Consultar resultado** funciona con acceso de lectura para el titular de la tarjeta, incluso cuando la captura está pausada. OGC comprueba la cuenta, la obra y la clave de la vista previa. El comprobante de una confirmación queda disponible durante 24 horas.

**Seguimiento** pagina por fecha de registro entre las obras autorizadas. Una página puede quedar vacía al aplicar filtros y seguir teniendo un cursor válido. La primera solicitud intenta calcular el resumen completo. En las siguientes puedes pedirlo con `incluir_resumen: true`. `total_requisiciones` y `por_obra` se devuelven como `null` cuando el resumen no está disponible. Acota el filtro por fechas u obras para calcular y exportar un reporte que rebasa los límites de resumen.

## Pruebas locales

Desde `integrations/mcp`, con Node.js 22.18 o posterior, ejecuta `npm ci`, `npm test`, `npm run typecheck` y `npm run build`. Las pruebas del servicio simulan Clerk y Convex para validar el protocolo, los permisos del cliente y la firma.

Desde la raíz del repositorio, valida la ruta y las lecturas sobre datos de prueba con `npx vitest run --config vitest.config.ts --configLoader runner convex/mcp.test.mjs`. `npm run typecheck:convex` comprueba los tipos del backend.

## Configuración de prueba

1. Crea un proyecto Next.js en Vercel con `integrations/mcp` como directorio raíz y Node.js 22.x. Asigna una URL HTTPS estable a la que Claude pueda llegar. Usa esa misma URL con `/mcp` en Vercel, Clerk y Claude, sin barra final. [MCP en Vercel](https://vercel.com/docs/mcp/deploy-mcp-servers-to-vercel)
2. En la instancia **de prueba** de Clerk, agrega la URL en **Agents → MCP servers** y confirma que **Include Audience** esté habilitado. Registra una aplicación OAuth para Claude con esa audiencia, `Public` y `Require PKCE` activados, token de acceso opaco y callback exacto `https://claude.ai/api/mcp/auth_callback`. Crea el permiso `ogc:read`, asígnalo a la aplicación y anúncialo en los metadatos de OAuth. Usa las credenciales del mismo ambiente que reconoce el dashboard de prueba. [Configuración MCP de Clerk](https://clerk.com/docs/nextjs/guides/ai/mcp/build-mcp-server) · [OAuth en Clerk](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth)
3. Configura la integración en un despliegue Convex de prueba con obras, partidas, programa, requisiciones y una cuenta existente en `users`. Crea un secreto aleatorio con `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` y guárdalo como variable de entorno en ambos servicios. Usa un secreto diferente para cada ambiente.

### Variables del servicio en Vercel

| Variable | Valor |
| --- | --- |
| `MCP_RESOURCE_URL` | URL pública exacta que termina en `/mcp` |
| `MCP_CLERK_CLIENT_ID` | ID de la aplicación OAuth dedicada a Claude |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clave pública de la instancia Clerk |
| `CLERK_SECRET_KEY` | Clave privada de la misma instancia, guardada como secreto de Vercel |
| `CONVEX_SITE_URL` | Origen HTTPS de las HTTP Actions del ambiente, normalmente `https://<despliegue>.convex.site` |
| `OGC_MCP_BRIDGE_SECRET` | Secreto de firma compartido con Convex |
| `MCP_REQUISICIONES_WRITE_OAUTH` | `true` para anunciar y registrar las herramientas de captura cuando el scope ya esté configurado en Clerk |

### Variables del despliegue Convex

| Variable | Valor |
| --- | --- |
| `APP_URL` | Origen HTTPS del dashboard que corresponde al despliegue |
| `OGC_MCP_APP_URL` | Opcional. Origen HTTPS del dashboard de pruebas que usarán los enlaces MCP cuando difiera de `APP_URL` |
| `OGC_MCP_PILOT_CLERK_ID` | ID `user_…` de la cuenta principal del piloto |
| `OGC_MCP_READ_CLERK_IDS` | IDs `user_…` de cuentas adicionales con acceso de consulta, separados por comas |
| `OGC_MCP_BRIDGE_SECRET` | El mismo secreto de firma configurado en Vercel |
| `OGC_MCP_ENABLED` | Establecer a `true` cuando el entorno esté listo para probar |
| `MCP_RESOURCE_URL` | Misma URL pública de Vercel. OGC la muestra en Integraciones → MCP |
| `MCP_CLERK_CLIENT_ID` | Mismo ID público de la aplicación OAuth. Convex lo vuelve a verificar en la captura |
| `OGC_MCP_REQUISICIONES_WRITE_ENABLED` | `true` para permitir preparar y confirmar requisiciones. Cambiar a `false` pausa la captura y mantiene las lecturas |

## Conectar y habilitar el piloto

1. Verifica que `/.well-known/oauth-protected-resource/mcp` devuelva el recurso y el permiso correctos y que `/mcp` responda con un desafío OAuth cuando la solicitud no lleve token. En Claude, agrega **OGC Dashboard** como conector remoto, elige **OAuth → Your own OAuth client**, ingresa el ID del cliente y autoriza con la cuenta de prueba. En Claude Team o Enterprise, configura primero el conector desde el espacio de la organización con el rol que permite añadir conectores. [Configuración en Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
2. Pide a Claude listar tus obras, el presupuesto y las partidas de una obra, su avance y las requisiciones pendientes de revisión. Compara los datos con OGC y abre los enlaces. Comprueba dos obras con nombres similares, la página siguiente, un proyecto sin datos, la renovación de la sesión y el rechazo de una cuenta de prueba distinta. Revoca la autorización en Clerk y verifica que el token anterior ya no permita lecturas.
3. Para probar la captura, crea el scope `ogc:requisiciones:write` en la instancia Clerk de prueba, anúncialo y permite que la aplicación OAuth dedicada lo solicite. Configura `MCP_RESOURCE_URL` y `MCP_CLERK_CLIENT_ID` en Convex. Despliega Convex primero y ejecuta `migrations:backfillRequisitionFolios` hasta que devuelva `isDone: true`, pasando `continueCursor` como `cursor` de la página siguiente. Despliega el dashboard y luego el servicio MCP del mismo entorno. Activa `MCP_REQUISICIONES_WRITE_OAUTH` en Vercel y habilita `OGC_MCP_REQUISICIONES_WRITE_ENABLED` en Convex para la prueba. Vuelve a autorizar el conector en Claude si solicita el nuevo permiso. [Permisos OAuth por herramienta en Clerk](https://clerk.com/docs/nextjs/guides/ai/mcp/step-up-scopes)
4. Prepara una requisición en una obra de prueba con destinatarios de prueba. Confírmala desde la tarjeta y abre el folio en OGC. Verifica que quedó pendiente de revisión y que volver a confirmar la misma vista previa devuelve el mismo folio. Prueba una cuenta sin acceso y comprueba que el interruptor de escritura deja disponibles las consultas. Compara una consulta de seguimiento entre obras con sus descargas Excel y PDF.
5. Conserva la cuenta principal en `OGC_MCP_PILOT_CLERK_ID` de Convex. Para añadir cuentas de consulta, verifica que estén vinculadas a Clerk en OGC y agrega sus IDs a `OGC_MCP_READ_CLERK_IDS` de Convex. Para revocar una cuenta de consulta, retira su ID de esa lista. Claude puede conservar herramientas en caché hasta que se actualice la lista, y Convex comprueba los permisos en cada llamada.

Después de cambiar herramientas o parámetros, abre **Plugins → Tus plugins** en Claude. En las acciones del conector elige **Actualizar lista de herramientas** y valida el cambio en una conversación nueva. Una conversación anterior puede conservar los parámetros que se cargaron al inicio.

## Publicación y recuperación en producción

1. Comprueba cuál es el despliegue de Convex usado por el dashboard publicado y qué despliegue de Vercel sirve el dominio público del conector. Guarda la referencia del despliegue de Vercel para una eventual reversión.
2. Mantén `MCP_REQUISICIONES_WRITE_OAUTH=true` en **Production** del proyecto Vercel del conector. Convex decide si la captura está disponible mediante `OGC_MCP_REQUISICIONES_WRITE_ENABLED`.
3. Publica Convex primero y el conector de Vercel después. Desde `integrations/mcp`, ejecuta `npm run check:deployment -- https://ogc-dashboard-mcp-staging.vercel.app/mcp`. Comprueba en Claude la conexión y una consulta de lectura con cada perfil. La cuenta principal debe ver captura si otorgó el consentimiento. La cuenta de consulta debe recibir `sin_permiso` para captura.
4. Para pausar solo la captura, establece `OGC_MCP_REQUISICIONES_WRITE_ENABLED=false`; para detener toda la integración, establece `OGC_MCP_ENABLED=false` en Convex. Si una publicación falla, restaura primero el despliegue anterior del conector. Conserva sus variables de acceso en Vercel mientras sea una opción de reversión y comprueba que coincidan con Convex antes de restaurarlo.

## Diagnóstico

Busca la referencia que devuelve Claude o `X-OGC-Diagnostic-Id` en Vercel y Convex. Los eventos `ogc_mcp_peticion`, `ogc_mcp_capacidad`, `ogc_mcp_consulta` y `ogc_mcp_convex` separan autenticación, acceso, ejecución y respuesta del backend. Los registros incluyen estado y duración de las consultas, con los datos de obra y las credenciales excluidos.

Si Claude pide terminar la conexión en el navegador, completa la autorización allí y vuelve al chat. Si informa que la sesión expiró, vuelve a conectar desde Claude y pide verificar la conexión con OGC. Un error `no_disponible` incluye un código de servicio y una referencia de soporte. Para una confirmación de requisición con resultado incierto, usa **Consultar resultado** de la tarjeta original y verifica su folio en OGC.
