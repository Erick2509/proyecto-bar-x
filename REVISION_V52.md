# Proyecto Bar X V52 — Descuento en soles, stock flexible y navegación ágil

## Descuentos de producto

En **Inventario → Agregar producto / Editar**, selecciona un modo opcional:

- **Porcentaje (%)**: por ejemplo, 20%.
- **Monto fijo por unidad (S/)**: por ejemplo, S/ 0.50 por cada unidad.
- **Cantidad mínima opcional**: a partir de cuántas unidades del mismo producto en una venta se aplica el descuento. Si está en blanco, desde una unidad. Para desactivar la promoción, pulsa Quitar descuento y guarda.
- Ambos modos son excluyentes. El descuento de producto conserva el límite del 20% de V51 (en monto fijo, hasta el 20% del precio unitario). El acumulado de promociones y descuento adicional del empleado continúa limitado a 20% del subtotal bruto. El administrador conserva su permiso de aplicar descuento adicional superior a 20% en el cobro, dejando un total positivo.

Ejemplo: Pilsen S/ 2.50, monto fijo S/ 0.50 por unidad desde 6 unidades. Cinco unidades cuestan S/ 12.50, seis cuestan S/ 12.00 (S/ 15.00 bruto − S/ 3.00), y doce cuestan S/ 24.00. Un 20% desde seis unidades produce el mismo resultado en el ejemplo. La promoción aplica a todas las unidades del producto al llegar al mínimo. La vista previa, carrito, pago, historial y reportes conservan el desglose.

El interruptor global **Configuración o Empleados → Permisos de descuento** sigue controlando ambos tipos para todos los empleados. El administrador mantiene acceso. La venta relee precio, promoción, stock y permiso aplicable en la transacción; si la cotización confirmada cambia, exige reconfirmar. Un producto V51 configurado con porcentaje no pierde su promoción.

## Entradas de inventario

En **Inventario → + Stock** y en el registro de movimientos de tipo Entrada:

- **Con gasto · registrar compra:** escribe la cantidad y el costo unitario de esta compra. Aumenta el stock, registra el movimiento y genera un gasto por cantidad × costo. El costo maestro permanece intacto.
- **Sin gasto · solo inventario:** escribe la cantidad y una observación opcional. El campo de costo de la entrada se oculta. Aumenta el stock y registra el movimiento sin generar ningún gasto ni movimiento de efectivo.
- El formulario indica el stock resultante y el gasto (o ausencia de gasto) antes de confirmar. Las operaciones siguen siendo atómicas mediante Firestore, con bloqueo de doble envío y confirmación real.
- Al crear productos con stock inicial positivo también se puede elegir Con gasto/Sin gasto. Si se elige Con gasto se requiere un costo positivo. Si no se inicia con stock no se crea gasto.
- Los movimientos de entrada nuevos guardan gastoGenerado, gastoMonto y, cuando existe, gastoId. El historial indica el modo de ingreso original; los movimientos históricos sin estos datos se conservan. Gastos anteriores no se alteran.

Ejemplo: 12 unidades × S/ 1.50 con gasto → S/ 18.00 en Gastos más 12 unidades en Inventario. Si se elige Sin gasto → solo las 12 unidades en Inventario.

## Navegación y experiencia de uso

- La lectura de mantenimiento por cada clic se reemplaza por una escucha de Firestore autenticada y compartida durante la sesión. Si el estado no está confirmado o hay mantenimiento, se bloquean las pantallas operativas. La verificación de servidor para operaciones sensibles, el reinicio y las reglas de Firestore se conservan.
- Consultas de historial por fecha en lotes de hasta seis simultáneas por colección, independientes entre colecciones. No requiere crear nuevos índices. Se reutilizan consultas coincidentes y resultados recientes; si una consulta falla, no se marca como cargada con éxito.
- Los apartados de catálogo y ventas muestran sus datos operativos sin esperar consultas históricas. Al volver a apartados ya cargados se muestra la información de sesión mientras se comprueban los datos; se informa si hay actualización pendiente o fallida. La primera consulta de un historial grande todavía depende de la conexión y de Firestore.
- Una respuesta anterior no sobrescribe la última pantalla pedida. Se agrupan refrescos de listeners y se conservan filtros/paginación al refrescar el mismo apartado. El detalle de jornada muestra carga inmediata y permite cancelar su consulta visual.
- Mantiene V51/V50/V49: confirmaciones de progreso, operaciones con errores visibles, descuentos sincronizados, cierre de jornada y reinicio asistido. Caché PWA V52.

## Actualizar

1. Guarda una copia de V51 y un respaldo de los datos. No es necesario reiniciar ni eliminar datos para instalar V52.
2. Publica el archivo **firestore.rules** completo V52 en Firestore Database → Rules: incluye el monto fijo como campo permitido y validado del producto, con compatibilidad V51.
3. Publica el contenido de proyecto-bar-x-main en el hosting habitual. Actualiza las PWA instaladas en todos los dispositivos; las versiones anteriores no interpretan el descuento por monto.
4. Comprueba en Firebase de ensayo creación/edición, ambos descuentos, permiso global, entrada con/sin gasto, stock inicial, historial y cierre. No se modificó el proyecto Firebase de producción.

## Pruebas

- Sintaxis de JavaScript y suites locales estáticas / simuladas de V38, V40, V47, V49, V50 y V51.
- tests/v52-stock-promotions.cjs: creación y modificación de promociones, límite, cantidad mínima, empleados y permiso global, transacciones, stock inicial, entrada con/sin gastos, costo maestro, autorización y trazabilidad.
- tests/v52-ui-state.cjs: formularios y vista previa, monto o porcentaje, entradas con/sin gasto, carrito y confirmación de entrada, DOM simulado.
- tests/v52-navigation.cjs: navegación rápida, respuesta fuera de orden, vistas recientes, escucha de mantenimiento, pérdida de conexión, nueva sesión.
- tests/v52-queries.cjs: ejecución concurrente de 31 fechas de ventas y 30 de jornadas, reutilización de caché, propagación de errores y reintento. No es una medición de latencia en producción.
- Pendiente: inspección visual en navegador real (el ejecutable Chromium no está instalado completamente en el entorno), pruebas de reglas en el emulador de Firebase y medición de tiempos reales/dispositivos. Las reglas comprueban permisos y montos agregados; un backend confiable sería necesario para validar de manera independiente cada línea frente a clientes autenticados manipulados.
