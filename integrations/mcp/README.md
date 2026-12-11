# OGC Dashboard en Claude

El conector remoto publica cinco herramientas de solo lectura en `/mcp`. Convex vuelve a verificar la cuenta del piloto, su rol y su acceso a la obra en cada consulta. Los resultados incluyen la fecha de consulta y enlaces al dashboard.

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
| `OGC_MCP_PILOT_CLERK_ID` | ID `user_…` del usuario habilitado |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clave pública de la instancia Clerk |
| `CLERK_SECRET_KEY` | Clave privada de la misma instancia, guardada como secreto de Vercel |
| `CONVEX_SITE_URL` | Origen HTTPS de las HTTP Actions del ambiente, normalmente `https://<despliegue>.convex.site` |
| `OGC_MCP_BRIDGE_SECRET` | Secreto de firma compartido con Convex |

### Variables del despliegue Convex

| Variable | Valor |
| --- | --- |
| `APP_URL` | Origen HTTPS del dashboard que corresponde al despliegue |
| `OGC_MCP_PILOT_CLERK_ID` | El mismo ID `user_…` configurado en Vercel |
| `OGC_MCP_BRIDGE_SECRET` | El mismo secreto de firma configurado en Vercel |
| `OGC_MCP_ENABLED` | Establecer a `true` cuando el entorno esté listo para probar |

## Conectar y habilitar el piloto

1. Verifica que `/.well-known/oauth-protected-resource/mcp` devuelva el recurso y el permiso correctos y que `/mcp` responda con un desafío OAuth cuando la solicitud no lleve token. En Claude, agrega **OGC Dashboard** como conector remoto, elige **OAuth → Your own OAuth client**, ingresa el ID del cliente y autoriza con la cuenta de prueba. En Claude Team o Enterprise, configura primero el conector desde el espacio de la organización con el rol que permite añadir conectores. [Configuración en Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
2. Pide a Claude listar tus obras, el presupuesto y las partidas de una obra, su avance y las requisiciones pendientes de revisión. Compara los datos con OGC y abre los enlaces. Comprueba dos obras con nombres similares, la página siguiente, un proyecto sin datos, la renovación de la sesión y el rechazo de una cuenta de prueba distinta. Revoca la autorización en Clerk y verifica que el token anterior ya no permita lecturas.
3. Tras validar el entorno de prueba, repite la configuración en producción con la instancia, URL, secreto y datos del ambiente. Conserva un solo ID de cuenta en `OGC_MCP_PILOT_CLERK_ID` y habilita las lecturas cuando el conector esté listo. Para suspenderlas de inmediato establece `OGC_MCP_ENABLED=false` en Convex. Busca `ogc_mcp_consulta` en Vercel para ver herramienta, resultado y duración de cada llamada.
