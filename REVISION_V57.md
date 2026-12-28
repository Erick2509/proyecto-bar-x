# V57 — Cierre previo, promociones y productos adaptativos

## Cambios
- Antes de confirmar el cierre se consulta Firebase y se presentan Efectivo, Yape/Plin (sumados), Tarjeta y Monto total de venta. Se excluyen ventas anuladas, se incluyen pagos separados y los importes son netos de promociones. El fondo inicial y gastos no se mezclan con las ventas.
- No se habilita Confirmar cierre hasta verificar los datos. Si falla la consulta, hay un botón para reintentar. Si una venta cambia los importes o la cantidad de ventas antes de guardar el cierre, se actualiza la vista y se exige otra confirmación. Se mantiene el comprobante V56 de ocho conceptos. Como en V56, una operación concurrente entre la última consulta y la escritura de cierre requiere especial cuidado: finalizar la atención antes de cerrar.
- Se reducen lecturas redundantes de documentos en las reglas de ventas, movimientos y productos, una posible causa del rechazo de promociones por los límites de acceso de Firestore. Se mantienen el permiso global y la promoción vigente autorizada por administrador, validaciones de importes, jornada y caja propias, y bloqueo del descuento adicional. El error de permisos se traduce a español; el carrito no se vacía ante rechazo y no se recobra automáticamente.
- Formulario de alta y edición de productos ensanchado hasta 1040 px, en dos paneles en escritorio (datos/stock y promoción/imagen), una columna a partir de 760 px hacia abajo. Cabecera y acciones visibles al desplazarse. Los demás diálogos mantienen su diseño normal.
- Caché PWA V57, sin cambio de esquema de productos/ventas/jornadas ni reinicio.

## Pruebas realizadas
18 suites automatizadas Node.js aprobadas con simulación de Firebase y controles estáticos/DOM simulado. Sintaxis de todos los JS principales aprobada. Casos incluidos:
- 6 unidades de S/10, 10% desde 6: subtotal S/60, descuento S/6, pago efectivo S/54, salida de 6 unidades.
- Permiso global/individual, monto fijo, porcentaje alto, pago separado, carrito mixto, rechazo por permiso conserva stock y carrito.
- Vista previa sin conexión (bloqueada), jornada sin ventas (S/0), pagos Yape/Plin/Tarjeta/Efectivo, anuladas, cambio de ventas entre vista previa y cierre, confirmación y resumen.
- Modal dedicado para alta y edición, estructura de dos paneles y media query de una columna; regresiones de autenticación, navegación, inventario, gastos, reinicio y resumen V56.

**Pendientes de validación de entorno:** no hay emulador de Firestore ni ejecutable Chromium instalado en esta sesión; no se ejecutó una prueba contra las reglas reales ni se pudo verificar visualmente el navegador. La causa exacta del rechazo en producción no se puede confirmar a partir de la captura; además de las mejoras de las reglas, publicar la versión correcta es indispensable.

Pruebas locales sin servicios externos (desde la carpeta del proyecto):
```sh
for f in tests/*.cjs; do
  [ "$f" = tests/v49-ui.cjs ] || node "$f" || exit 1
done
```

Pruebas adicionales opcionales en un equipo de desarrollo con Node/Java y paquetes instalados:
```sh
npm install --no-save @firebase/rules-unit-testing firebase firebase-tools playwright
npx playwright install chromium
node tests/v49-ui.cjs
npx firebase emulators:exec --only firestore --project demo-barx-v57 --config firebase.emulator.json "node tests/emulator/v57-rules.cjs"
```
La última usa exclusivamente datos ficticios y un emulador en localhost, nunca el proyecto real.

## Actualización
1. Haz una copia de respaldo del sistema actual y de las reglas vigentes.
2. Reemplaza los archivos de la web V56 por V57 en el repositorio de despliegue.
3. Firebase Console → Firestore Database → Rules: copia íntegramente el archivo firestore.rules de esta versión y pulsa Publicar.
4. Espera el despliegue de Vercel. Recarga con Ctrl+F5 en los equipos y cierra/reabre la PWA.
5. Prueba con un usuario empleado, una jornada abierta y un producto con promoción autorizada. Verifica los importes antes de cobrar y el resumen antes de finalizar. No reinicies el sistema ni borres datos.
