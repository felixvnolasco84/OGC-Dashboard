# Revisión responsive de OGC Dashboard

28 de noviembre de 2026 · Línea base `5970da1`.

Esta revisión retoma la [implementación responsive de septiembre](responsive-rollout.md). Se priorizaron dos flujos con problemas reproducibles. El panel de Notificaciones se usa desde Tareas generales y de proyecto. El estado de resultados de P&L requiere tanto la lectura de un periodo en pantallas estrechas como la comparación entre meses.

## Antes y después

| Mejora | Antes | Después |
| --- | --- | --- |
| **1. Notificaciones de Tareas** | A 320 px, las cuatro pestañas compartían una fila. Tres etiquetas excedían el ancho de su pestaña y «Asignaciones» quedaba recortada. El botón de cierre se superponía a «Marcar leídas». | Debajo de 480 px, las pestañas se distribuyen en dos filas con áreas táctiles de 44 px. El encabezado reserva espacio para el cierre. La búsqueda tiene un nombre accesible, «Solo no leídas» anuncia su estado y Escape devuelve el foco al botón que abrió el panel. |
| **2. Estado de resultados de P&L** | A 320 px, «Mostrar matriz comparativa» quedaba 2,538 px debajo del encabezado de la sección. La columna fija ocupaba 180 de los 286 px visibles. A 1024 px con la barra lateral expandida, la matriz era la única presentación. | El botón queda a 102 px del encabezado a 320 px. La columna fija ocupa 112 de los 286 px visibles y el desplazamiento horizontal funciona por teclado dentro de la matriz. Con menos de 960 px disponibles en la sección, el informe abre en resumen y ofrece la matriz como opción. Al volver al resumen se recupera el periodo elegido. Con más espacio, la matriz se muestra directamente. |

## Capturas

| Vista | Antes | Después |
| --- | --- | --- |
| Notificaciones a 320 px | [Antes](../output/responsive-review-2026-11-28/antes-tareas-notificaciones-320.png) | [Después](../output/responsive-review-2026-11-28/despues-tareas-notificaciones-320.png) |
| Notificaciones a 1440 px | [Antes](../output/responsive-review-2026-11-28/antes-tareas-notificaciones-1440.png) | [Después](../output/responsive-review-2026-11-28/despues-tareas-notificaciones-1440.png) |
| P&L, acceso a la matriz a 320 px | [Antes](../output/responsive-review-2026-11-28/antes-pnl-estado-320.png) | [Después](../output/responsive-review-2026-11-28/despues-pnl-estado-320.png) |
| P&L, matriz abierta a 320 px | [Antes](../output/responsive-review-2026-11-28/antes-pnl-matriz-320.png) | [Después](../output/responsive-review-2026-11-28/despues-pnl-matriz-320.png) |
| P&L a 1024 px con espacio reservado para el menú lateral | [Antes](../output/responsive-review-2026-11-28/antes-pnl-estado-1024.png) | [Después](../output/responsive-review-2026-11-28/despues-pnl-estado-1024.png) |
| P&L a 1440 px con espacio reservado para el menú lateral | [Antes](../output/responsive-review-2026-11-28/antes-pnl-estado-1440.png) | [Después](../output/responsive-review-2026-11-28/despues-pnl-estado-1440.png) |

Chrome renderizó los componentes de la aplicación con datos ficticios a 320, 390, 768, 1024 y 1440 px. A 1024 y 1440 px se simularon los 256 px del menú lateral expandido. La revisión se hizo sin sesión de producción y sin dispositivo físico. Las mediciones incluyen el ancho de la página y la matriz, el ajuste de las etiquetas y la distancia al botón. [Mediciones antes](../output/responsive-review-2026-11-28/antes-mediciones.json) · [Mediciones después](../output/responsive-review-2026-11-28/despues-mediciones.json).

## Cómo revertir una mejora

Cada parche contiene los cambios de su módulo y su prueba. Desde la raíz del repositorio, ejecuta primero la línea con `--check` de la mejora que quieras revertir. Si termina correctamente, ejecuta la segunda. Para recuperar una mejora revertida, aplica el mismo parche sin `--reverse`.

**Notificaciones de Tareas**

```powershell
git apply --reverse --check output/responsive-review-2026-11-28/tareas-notificaciones.patch
git apply --reverse output/responsive-review-2026-11-28/tareas-notificaciones.patch
```

**Estado de resultados de P&L**

```powershell
git apply --reverse --check output/responsive-review-2026-11-28/pnl-estado-resultados.patch
git apply --reverse output/responsive-review-2026-11-28/pnl-estado-resultados.patch
```

## Verificación

- `node scripts/test-task-filters-ui.mjs` comprobó selección de las cuatro pestañas a 320 px, tamaño táctil, separación de acciones y retorno de foco. También pasó la regresión de filtros, alcances y modo lector.
- `npm run test:pnl-ui` comprobó acceso a la matriz, desplazamiento local con teclado, columna fija, recuperación del periodo y respuesta al ancho de contenido con el menú lateral simulado. También pasó la regresión de importes, porcentajes, filtros y configuración.
- `npm run test:pnl` pasó 57 pruebas de cálculo y registró una omitida.
- `npm run test:responsive-ui` pasó la regresión compartida en 13 anchos entre 320 y 1440 px.
- `npm run build -- --configLoader runner` completó TypeScript, el paquete de producción y la PWA.
- `git apply --reverse --check` pasó para ambos parches.
