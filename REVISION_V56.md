# V56 — Resumen simplificado de jornadas

## Interfaz
El resumen financiero es idéntico para todos los perfiles, en el inicio con jornada activa, Jornada y Caja, el detalle histórico y el comprobante de cierre. Los únicos conceptos son, en este orden:
1. Efectivo inicial.
2. Descuentos aplicados.
3. Efectivo.
4. Yape/Plin.
5. Tarjeta.
6. Gastos.
7. Total efectivo = efectivo inicial + efectivo cobrado en ventas.
8. Total de ventas = efectivo cobrado + Yape + Plin + tarjeta.

Los descuentos ya están considerados en lo efectivamente cobrado. Los gastos se muestran aparte: no se descuentan del total efectivo ni del total de ventas tal como se solicitó. El total de efectivo no equivale a un arqueo de dinero físico después de gastos u otros movimientos.

El detalle solo muestra la identificación de la jornada en el título, los ocho importes y Cerrar. Apertura, cierre, duración, responsable y estado se conservan en el historial de jornadas. En caso de fallo de consulta se muestra un aviso y opción Reintentar, no se oculta el error.

## Acciones retiradas
- Ingreso de efectivo y retiro de efectivo manuales (formularios, botones, creación desde Store y reglas para nuevas operaciones).
- Conteo manual de efectivo, diferencia y actividad de caja en la pantalla de jornada y en su comprobante.
- El cierre mantiene confirmación, progreso, verificación de ventas/gastos y el bloqueo del turno vinculado. No se registra como contado un saldo calculado: los campos real/diferencia de cierres nuevos se guardan nulos.
- Los registros de ingresos/retiros y conteos existentes permanecen en Firebase, respaldos y cálculos internos de auditoría. No se borran ni se reinterpretan como venta. Si un turno antiguo todavía está abierto, se verifican sus movimientos anteriores al cerrarlo.

## Datos
Las jornadas nuevas almacenan totalDescuentos y totalGastos, además de los montos por método y el fondo inicial. Un detalle de una jornada cerrada con resumen completo requiere una sola consulta al servidor. Para jornadas antiguas sin esos campos, se consultan sus ventas y gastos. Las anulaciones y ajustes de gastos posteriores al cierre mantienen los nuevos campos actualizados sin inventar montos contados. Las ventas anuladas no suman ni sus descuentos. Se preservan las mejoras V55 sobre promociones, velocidad y empleados.

## Instalación
Actualiza el repositorio GitHub con esta versión y publica el archivo firestore.rules completo en Firebase Console > Firestore Database > Reglas. Conviene hacer ambas actualizaciones juntas y sin cierres/cobros en curso: las reglas V56 requieren los nuevos datos de cierre y no permiten conteo o movimientos manuales de versiones anteriores. Recarga todos los navegadores y PWA (Ctrl+F5 en PC y cierra/reabre en móvil). No restablezcas la base.

## Verificación local
18 scripts de pruebas Node (incluidos los de versiones anteriores adaptados al nuevo cierre); sintaxis JS validada. Se comprueba:
- Orden exacto de los ocho conceptos y ausencia de acciones obsoletas.
- Suma de métodos, pago separado, promociones, montos iniciales, gastos separados y exclusión de ventas/gastos anulados.
- Jornada histórica, jornada abierta y cerrada, administrador y empleado; la consulta rápida de un resumen guardado.
- Cierre con y sin bloqueo previo, falla de lectura de ventas/gastos o movimientos históricos, no cerrar otra jornada, confirmación, progreso, cierre sin conteo.
- Anulación posterior al cierre, devolución de stock, edición/eliminación de gastos y actualización de descuentos, sin generar una diferencia ficticia.
- Regresiones de autenticación, descuentos, inventario, navegación y reinicio.

Pendiente: el entorno no tiene Chromium funcional ni Firebase Emulator configurado; la verificación visual en navegador real y reglas en producción quedan pendientes. El cierre sigue utilizando la arquitectura de consultas previas a la transacción; no se ha validado una venta simultánea sobre la misma jornada mientras otra pestaña la cierra. Es conveniente terminar los cobros antes de confirmar el cierre.
