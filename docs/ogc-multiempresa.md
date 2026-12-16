# OGC multiempresa

Cada persona entra con su cuenta de Clerk y selecciona una empresa en la barra lateral. Los roles y las obras asignadas pertenecen a su membresía en Convex. `rodrigo@ogc.mx` y `felix@polygonag.com` pueden crear empresas cuando su correo principal está verificado y el alta está habilitada. La persona que crea la empresa recibe la primera membresía de administrador y puede invitar a otras personas desde **Usuarios**.

## Preparar el entorno de prueba

1. Habilitar Organizations y los slugs en la instancia de Clerk correspondiente. Desactivar la creación de organizaciones desde el cliente y la creación automática. Mantener la membresía opcional durante la transición en el SDK actual. En OGC, los datos de negocio requieren una empresa activa cuando el modo multiempresa está habilitado. [Configuración de Clerk Organizations](https://clerk.com/docs/guides/organizations/configure)
2. Conservar los atributos actuales del JWT `convex` y agregar `"org_id": "{{org.id}}"`, `"email": "{{user.primary_email_address}}"` y `"email_verified": "{{user.email_verified}}"`. Durante la preparación de la base, conservar el template productivo anterior hasta que el entorno esté listo para cambiar. [Plantillas JWT de Clerk](https://clerk.com/docs/guides/sessions/jwt-templates)
3. Configurar `CLERK_SECRET_KEY`, `APP_URL`, `CLERK_WEBHOOK_SIGNING_SECRET` y un secreto aleatorio `OGC_WORKSPACE_FILE_SECRET` de al menos 32 caracteres en Convex. Registrar el webhook firmado `/clerk/workspaces` para `organizationMembership.deleted` y `organization.deleted`. [Webhooks de Clerk](https://clerk.com/docs/guides/development/webhooks/overview)
4. Crear OGC en el Dashboard de Clerk y usar su ID para ejecutar `workspaceMigration:registerLegacy` en el deployment objetivo. Confirmar que el plan de Clerk cubre el padrón de usuarios antes de vincularlo.

## Incorporar la empresa existente

Ejecutar estas funciones internas desde el dashboard de Convex o `convex run` contra el deployment de prueba. Los cursores permiten repetir o reanudar cada lote.

- `workspaceMigration:auditLegacyProjects` recibe `{ "cursor": null, "sales": false }`. Completar las páginas para obra y ventas y revisar los ámbitos históricos. OGC conserva los IDs de proyecto, los ámbitos de permisos existentes, los archivos y las referencias de auditoría. Sus datos sin empresa siguen en la partición histórica de OGC.
- `workspaceMigration:syncLegacyMembershipPage` recibe `{ "cursor": null, "apply": false }`. Revisar los usuarios duplicados y los IDs sin correspondencia. Ejecutar los lotes con `apply: true` para vincular cuentas existentes a OGC en Clerk, preservando sus roles de Convex. Volver a generar las invitaciones pendientes desde **Usuarios** si necesitan un enlace de organización.
- Ejecutar `workspaceMigration:activateLegacy` con `{ "clerkOrg": "org_REEMPLAZAR" }` cuando el padrón esté conciliado. Habilitar `OGC_WORKSPACES_ENABLED=true` en Convex y publicar el frontend con `VITE_OGC_WORKSPACES_ENABLED=true`. Activar `OGC_WORKSPACE_CREATION_ENABLED=true` después de validar el selector y los módulos con una segunda empresa de prueba. Para pausar nuevas altas, desactivar solamente `OGC_WORKSPACE_CREATION_ENABLED`.

## Integraciones y archivos

- En el entorno MCP, configurar `OGC_WORKSPACES_ENABLED=true`, habilitar `user:org:read` en el cliente OAuth existente y volver a autorizar Claude eligiendo la empresa. Cada llamada usa la empresa principal del consentimiento y comprueba la membresía vigente. El administrador puede habilitar o desactivar el conector de su empresa desde OGC. [Organizaciones en OAuth de Clerk](https://clerk.com/docs/guides/configure/auth-strategies/oauth/verify-oauth-tokens)
- Para WhatsApp, vincular un emisor autorizado a la nueva empresa mediante `workspaces:configureWhatsAppSender`. El escenario de Make debe enviar desde el `sender_id` devuelto por la reclamación de una entrega y usar ese mismo emisor en sus eventos. Configurar el consentimiento del contacto y habilitar el canal en cada proyecto.
- Las empresas nuevas usan cargas y enlaces de archivos ligados a la empresa. Los enlaces verifican los permisos vigentes al abrirse y tienen una vigencia de 24 horas. El Excel original del presupuesto conserva su descarga autenticada y el flujo de reanudación existente. La carga general de archivos en nuevas empresas usa el límite HTTP de Convex. [Archivos en Convex](https://docs.convex.dev/file-storage/serve-files)
