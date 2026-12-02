# Interacciones responsive de OGC Dashboard

28 de noviembre de 2026. Esta etapa continúa la [auditoría de la plataforma](responsive-platform-2026-11-28.md). La línea base se tomó del espacio de trabajo con los ajustes anteriores aplicados.

## Antes y después

| Mejora | Antes | Después | Capturas |
| --- | --- | --- | --- |
| **Calendarios de Reportes y RFIs** | En horizontal a 667 × 256 px, los desplegables de fechas dejaban cerca de 100 px visibles. Al abrir con Enter, el foco quedaba fuera de los días. En Reportes, el calendario seguía abierto al elegir fecha. | Con poca altura, la fecha se elige en un diálogo con cabecera y cierre visibles mientras se desplaza el calendario. Con más altura se mantiene el desplegable anclado. Las flechas cambian de día, Enter confirma y el foco vuelve al campo. Se conservan los límites de fechas y las acciones «Limpiar» y «Hoy» de RFIs. | Reportes [antes](../output/responsive-interactions-2026-11-28/antes/reportes-fecha-320.png) y [después](../output/responsive-interactions-2026-11-28/despues/reportes-fecha-320.png). RFI [antes](../output/responsive-interactions-2026-11-28/antes/rfi-fecha-667.png) y [después](../output/responsive-interactions-2026-11-28/despues/rfi-fecha-667.png). [Calendario en escritorio](../output/responsive-interactions-2026-11-28/despues/reportes-fecha-1440.png). |
| **Galería de Bitácora** | La descripción y las miniaturas ocupaban toda la altura disponible con una nota larga. El área de imagen medía 0 px a 320 × 280 px y a 667 × 256 px. | La galería da prioridad a la imagen y compacta las miniaturas con poca altura. El área de imagen pasó a 129 px en vertical y 105 px en horizontal en las mismas ventanas. La descripción completa se puede desplazar con teclado, y cada fotografía comienza al principio de su texto. | Horizontal [antes](../output/responsive-interactions-2026-11-28/antes/bitacora-galeria-667.png) y [después](../output/responsive-interactions-2026-11-28/despues/bitacora-galeria-667.png). [Vertical](../output/responsive-interactions-2026-11-28/despues/bitacora-galeria-320.png) y [escritorio](../output/responsive-interactions-2026-11-28/despues/bitacora-galeria-1440.png). |
| **Comentarios del visor de Planos** | Escape cerraba el panel móvil sin devolver el foco al botón. Después de pasar al panel de escritorio, al volver al ancho móvil se abría el panel anterior. | Escape devuelve el foco al botón. Al volver al ancho móvil, el usuario decide cuándo abrir el panel y encuentra el borrador intacto. | Tras el cambio de ancho [antes](../output/responsive-interactions-2026-11-28/antes/planos-tras-rotacion-320.png) y [después](../output/responsive-interactions-2026-11-28/despues/planos-tras-rotacion-320.png). [Panel abierto después](../output/responsive-interactions-2026-11-28/despues/planos-comentarios-320.png). |

[Mediciones antes](../output/responsive-interactions-2026-11-28/antes/mediciones.json) y [mediciones después](../output/responsive-interactions-2026-11-28/despues/mediciones.json).

## Verificación

- La auditoría de interacciones pasó en Chrome con ventanas de 320 × 280, 667 × 256, 320 × 420 y 1440 × 900 px. Usó navegación, datos y archivos ficticios. El cambio de tamaño y la navegación por teclado se probaron en el navegador.
- El flujo actual «Registrar pago» de Requisiciones se abrió y canceló por teclado a 320 × 280 px. Ambos botones quedaron visibles y el simulador registró cero escrituras. La suite anterior conserva las expectativas de etiquetas retiradas que se documentaron en la auditoría previa. [Confirmación de pago](../output/responsive-interactions-2026-11-28/despues/requisicion-pago-320.png).
- Importación de proyecciones de gasto y cobro comprobada en sus tres entradas a 320, 390 y 1440 px. Pasaron historial, recuperación, confirmación y fallos con archivos de prueba. [Error simulado a 320 px](../output/responsive-interactions-2026-11-28/validacion/proyecciones-error-320.png).
- Pasaron la compilación de producción, la auditoría general de 53 casos de ruta, la edición de Bitácora con fotos, permisos y reconexión, y las 26 pruebas de reglas de Reportes. [Resultados del recorrido general](../output/responsive-interactions-2026-11-28/validacion/rutas.json).

La galería se verificó con imágenes de prueba y el visor de Planos con una lámina ficticia. La revisión en dispositivo físico y con cuentas reales requiere el entorno correspondiente.

## Reversión individual

Los parches se verificaron al revertir y reaplicar sobre una copia. Cada uno restablece el estado al inicio de esta etapa. Desde la raíz del repositorio, ejecuta primero la comprobación y luego la reversión para el archivo que elijas. Para recuperar una mejora, aplica su archivo sin `--reverse`.

```powershell
git apply --reverse --check output/responsive-interactions-2026-11-28/parches/calendarios.patch
git apply --reverse output/responsive-interactions-2026-11-28/parches/calendarios.patch
```

- [Calendarios](../output/responsive-interactions-2026-11-28/parches/calendarios.patch)
- [Galería de Bitácora](../output/responsive-interactions-2026-11-28/parches/galeria-bitacora.patch)
- [Panel de Planos](../output/responsive-interactions-2026-11-28/parches/panel-planos.patch)

```powershell
node scripts/test-responsive-interactions.mjs
```
