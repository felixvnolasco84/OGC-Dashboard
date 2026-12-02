# Auditoría responsive de OGC Dashboard

28 de noviembre de 2026. Esta revisión amplía la [primera entrega de Tareas y P&L](responsive-review-2026-11-28.md). La línea base del código fue `5970da1`, con los ajustes de esa entrega ya presentes en el espacio de trabajo.

## Qué cambió

| Mejora | Antes | Después | Evidencia |
| --- | --- | --- | --- |
| **Menú general** | A 320 px, el panel cubría 288 px y solo dejaba una franja de 32 px fuera del menú para cerrarlo con el dedo. El selector de proyecto aparecía como un icono sin nombre accesible en la página de inicio. | El panel incorpora un botón «Cerrar menú» de 44 px. Al cerrarlo, el foco vuelve al botón de navegación. El selector anuncia su función o el nombre del proyecto activo. | [Antes](../output/responsive-platform-2026-11-28/antes/menu-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/menu-320.png) |
| **Asistente de proyectos** | En móvil, el panel saltaba al final del mensaje introductorio. El cierre quedaba junto a un botón cuyo espacio se superponía, y salir perdía el foco del lanzador. | Un chat vacío empieza arriba. El encabezado deja sitio al cierre y coloca el historial y el botón de nuevo chat en una segunda fila en pantallas estrechas. El foco vuelve al lanzador al salir. | [Antes](../output/responsive-platform-2026-11-28/antes/asistente-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/asistente-320.png) |
| **Reportes** | A 320 px, «Historial» quedaba fuera de la franja visible de pestañas. | Las tres vistas caben en móvil, con espacio para ocupar otra fila si aumenta el texto. Se comprobó el cambio de pestaña por teclado y la actualización del parámetro de navegación. | [Antes](../output/responsive-platform-2026-11-28/antes/proyecto-project-reportes-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/proyecto-project-reportes-320.png) |
| **Registro de RFIs** | Con el menú abierto a 1440 px, el área principal desbordaba 22 px y la fila recortaba el estado y el acceso al detalle. En móvil, parte de los filtros quedaba fuera de vista. | La lista usa el ancho disponible para elegir entre tabla y tarjetas. Los filtros ocupan más de una fila cuando hace falta. Estado, acciones y títulos largos tienen espacio en su presentación correspondiente. | [Antes móvil](../output/responsive-platform-2026-11-28/antes/proyecto-project-rfis-320.png) · [Después móvil](../output/responsive-platform-2026-11-28/despues/proyecto-project-rfis-320.png) · [Antes escritorio](../output/responsive-platform-2026-11-28/antes/proyecto-project-rfis-1440.png) · [Después escritorio](../output/responsive-platform-2026-11-28/despues/proyecto-project-rfis-1440.png) |
| **Administración de totales semanales** | «Eliminar» desbordaba 31 px a 320 px, incluso tras seleccionar una obra. La etiqueta del selector no estaba asociada al control. | «Cargar Datos» y «Eliminar» se apilan en pantallas estrechas. El selector tiene una etiqueta accesible. Se verificó la activación de los botones con un proyecto ficticio seleccionado. | [Antes](../output/responsive-platform-2026-11-28/antes/admin-acciones-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/admin-acciones-320.png) |
| **Carga heredada de Excel** | Un nombre largo de archivo añadía 576 px de desbordamiento a 320 px y desplazaba los botones fuera de la vista. | El nombre se ajusta al ancho y las acciones se apilan. «Explorar Archivos» abre el selector del sistema con Enter. Cancelar permite volver a elegir el archivo. | [Antes](../output/responsive-platform-2026-11-28/antes/upload-archivo-seleccionado-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/upload-archivo-seleccionado-320.png) |
| **Dashboard heredado** | El informe consultaba movimientos con identificadores fijos inválidos en Convex y la gráfica fallaba cuando la familia estaba vacía. Con datos ficticios, la gráfica reservaba 350 px para márgenes laterales incluso en un móvil de 320 px. | Los movimientos usan el proyecto accesible elegido por el usuario. El análisis muestra un estado vacío o una lista con nombres e importes completos en espacios estrechos. La gráfica se conserva cuando hay ancho para leerla. | [Antes móvil](../output/responsive-platform-2026-11-28/antes/dashboard-con-datos-320.png) · [Después móvil](../output/responsive-platform-2026-11-28/despues/dashboard-con-datos-320.png) · [Gráfica de móvil antes](../output/responsive-platform-2026-11-28/antes/dashboard-materiales-320.png) · [Lista de móvil después](../output/responsive-platform-2026-11-28/despues/dashboard-materiales-320.png) · [Escritorio](../output/responsive-platform-2026-11-28/despues/dashboard-con-datos-1440.png) |
| **Requisiciones** | «Recibidas» exigía deslizar horizontalmente y el usuario podía ver solo una parte de los cuatro estados. | Las cuatro pestañas con sus conteos se muestran en dos columnas en móvil. «Recibidas» se puede seleccionar directamente desde esa vista. | [Antes](../output/responsive-platform-2026-11-28/antes/proyecto-project-requisiciones-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/proyecto-project-requisiciones-320.png) |
| **Autorizaciones** | «IMSS y SIROC» se salía de la franja visible a 320 px. | Las secciones pasan a dos columnas con ajuste de texto. Se comprobó el acceso directo a «IMSS y SIROC». | [Antes](../output/responsive-platform-2026-11-28/antes/proyecto-project-autorizaciones-320.png) · [Después](../output/responsive-platform-2026-11-28/despues/proyecto-project-autorizaciones-320.png) |
| **Planos** | En la biblioteca, «Planos revisados» quedaba fuera del ancho visible. La cabecera de anotaciones y comentarios tenía poco espacio para los botones y sus contadores. | Los filtros de biblioteca se distribuyen en filas. En el visor se compactaron los iconos, los contadores y el espaciado. | [Biblioteca antes](../output/responsive-platform-2026-11-28/antes/proyecto-project-planos-320.png) · [Biblioteca después](../output/responsive-platform-2026-11-28/despues/proyecto-project-planos-320.png) · [Visor antes](../output/responsive-platform-2026-11-28/antes/comentarios-de-plano-320.png) · [Visor después](../output/responsive-platform-2026-11-28/despues/comentarios-de-plano-320.png) |
| **Listados de documentos** | El listado global de ventas y el listado de proyecto de obra reservaban columnas de escritorio incluso cuando sus filas ya eran tarjetas. Los nombres largos se partían en una columna estrecha. | La tarjeta recibe el ancho efectivo de la lista. Las columnas recuperan su distribución de escritorio cuando la vista vuelve a ser tabla. | [Ventas antes](../output/responsive-platform-2026-11-28/antes/sales-documentos-archivo-320.png) · [Ventas después](../output/responsive-platform-2026-11-28/despues/sales-documentos-archivo-320.png) · [Obra antes](../output/responsive-platform-2026-11-28/antes/proyecto-project-documentos-archivo-320.png) · [Obra después](../output/responsive-platform-2026-11-28/despues/proyecto-project-documentos-archivo-320.png) |

## Cobertura de la plataforma

El navegador recorrió el router y el menú reales en 48 patrones de ruta, con 53 casos y 265 mediciones de ancho. Se usaron 320, 390, 768, 1024 y 1440 px en Chrome. Las variantes adicionales cubrieron el formulario de invitación, la portada de almacenista, el acceso denegado, la edición de un borrador de RFI y el dashboard con materiales. Las capturas de los puntos corregidos incluyen móvil o escritorio según dónde se reproducía el problema. [Mediciones antes](../output/responsive-platform-2026-11-28/antes.json) · [Línea base complementaria](../output/responsive-platform-2026-11-28/antes-legacy.json) · [Mediciones después](../output/responsive-platform-2026-11-28/final.json).

| Familia | Superficies recorridas |
| --- | --- |
| Acceso | Inicio de sesión, registro, invitación con y sin ticket ficticio, y estado de acceso denegado. Los componentes de inicio y registro que entrega Clerk se sustituyeron por una muestra local en el recorrido automatizado. |
| General | Inicio, proyectos de obra y de ventas, transacciones globales, proveedores, P&L, documentos globales, tareas, navegación, asistente, menciones y creación de proyecto. |
| Obra | Presupuesto, Control, Reportes, Programa con actividad, Tareas, biblioteca y visor de Planos con una lámina ficticia, Documentos, Transacciones, Proveedores, detalle de partida, Flujo con registros, Bitácora con una entrada, Requisiciones, listado y detalle de RFIs, creación y edición de RFIs y Autorizaciones. |
| Ventas | Documentos de proyecto con un archivo, presupuesto, transacciones con un movimiento, Control, flujo con dos semanas, proyecciones de cobro y gestión de proyectos y usuarios. |
| Administración y rutas heredadas | Proyecciones de gasto, totales semanales, usuarios, invitación de usuario, carga heredada y dashboard con y sin materiales. `/legal` y `/aviso-de-privacidad` renderizan un área de contenido vacía y requieren contenido para evaluar su diseño. |

La revisión aisló las consultas con datos ficticios y bloqueó las escrituras de negocio. La comprobación adicional del inicio y registro reales falló por resolución DNS de Clerk. La validación de cuentas reales, teclado físico y archivos de producción requiere un entorno conectado y datos de prueba. [Resultado de la comprobación de Clerk](../output/responsive-platform-2026-11-28/clerk-real.json).

## Reversión individual

Cada archivo aplica una mejora. Desde la raíz del repositorio, sustituye el nombre en las líneas de abajo por el parche que quieras revertir. Ejecuta la segunda línea cuando la comprobación de la primera sea correcta. El mismo parche, aplicado sin `--reverse`, recupera la mejora. Se probó la reversión y la reaplicación de cada parche sobre una copia de sus archivos.

```powershell
git apply --reverse --check output/responsive-platform-2026-11-28/parches/reportes.patch
git apply --reverse output/responsive-platform-2026-11-28/parches/reportes.patch
```

- [Menú](../output/responsive-platform-2026-11-28/parches/menu.patch)
- [Asistente](../output/responsive-platform-2026-11-28/parches/asistente.patch)
- [Reportes](../output/responsive-platform-2026-11-28/parches/reportes.patch)
- [RFIs](../output/responsive-platform-2026-11-28/parches/rfis.patch)
- [Totales semanales](../output/responsive-platform-2026-11-28/parches/admin-totales.patch)
- [Carga de Excel](../output/responsive-platform-2026-11-28/parches/carga-excel.patch)
- [Dashboard heredado](../output/responsive-platform-2026-11-28/parches/dashboard-heredado.patch)
- [Requisiciones](../output/responsive-platform-2026-11-28/parches/requisiciones.patch)
- [Autorizaciones](../output/responsive-platform-2026-11-28/parches/autorizaciones.patch)
- [Planos](../output/responsive-platform-2026-11-28/parches/planos.patch)
- [Listados de documentos](../output/responsive-platform-2026-11-28/parches/documentos.patch)

## Cómo repetir las comprobaciones

El navegador usa Chrome y el proyecto necesita sus dependencias instaladas. El script guarda los JSON y las capturas en `node_modules/.cache/platform-responsive` por defecto. Se puede cambiar el destino con `OGC_AUDIT_OUTPUT`. El modo de verificación comprueba límites del documento, acciones, navegación, carga local, cambio de datos y manejo de foco.

```powershell
$env:OGC_AUDIT_VERIFY = '1'
node scripts/audit-platform-responsive.mjs revision-local
npm run test:responsive-ui
npm run build -- --configLoader runner
```

## Resultado de las pruebas

- La auditoría general pasó sus 53 casos de navegación. El script comprobó 10 combinaciones de panel y ancho, el acceso a las pestañas de Reportes, Requisiciones, Autorizaciones y Planos, el estado visible de un RFI y las variantes de carga local y selección de proyecto.
- Compilación de producción, suite responsive de 13 anchos, Programa de Obra, biblioteca y visor de Planos, reglas de RFIs y 93 pruebas de Bitácora completadas.
- La suite de documentos de Autorizaciones completó sus 22 grupos de comprobaciones usando Chrome instalado, ya que el Chromium empaquetado de Playwright no estaba disponible.
- La suite antigua de Requisiciones se detiene al buscar «Marcar como Pagada». Se reprodujo el mismo fallo ejecutando la página original de `HEAD`, que ya llama a la acción «Registrar pago». La nueva verificación del router comprobó la presentación y el acceso al estado «Recibidas».
