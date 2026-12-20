# Proyecto Bar X V50 — Confirmaciones dinámicas y permiso global de descuento

## Novedades

- Todas las confirmaciones compartidas (ventas sencillas/divididas, anulaciones, gastos, stock, movimientos, desactivación de empleados, correo de restablecimiento, apertura de caja, cambio de permiso y recuperación ZIP) muestran un estado inmediato de procesamiento, bloquean controles y cierre durante la petición, conservan el error en el diálogo y muestran el resultado real. No se añaden demoras artificiales ni porcentajes inventados.
- Crear/editar empleados, productos y categorías, inicio/cierre de sesión y operaciones de respaldo también muestran feedback y protegen de pulsaciones repetidas. El cuadro de anulación pide el motivo de manera integrada, sin un prompt nativo. Se conservan el progreso real del cierre de jornada y del reinicio asistido V49.
- Si el navegador ya detecta que está sin conexión, las operaciones remotas gestionadas por el controlador no se inician. Si una petición tarda, aparece un mensaje de espera; no se habilita reintentar un cambio que todavía no tiene resultado. El tiempo de confirmación depende de Firebase, red y volumen de datos.
- **Configuración → Permisos de descuento** y **Empleados → Permisos de descuento** muestran el mismo interruptor global. Solo un administrador activo puede cambiarlo. Al activarlo todos los empleados, actuales y futuros, pueden aplicar descuentos (límite existente 20%); al desactivarlo pueden vender normalmente pero sin descuento. El administrador mantiene su propia opción. Las ventas previas no se modifican.
- Firestore conserva la política en `system/discountPolicy`. Si aún no existe, el comportamiento inicial es **activado** (compatibilidad con V49). Mientras el cliente no tenga confirmación del servidor, oculta la opción al empleado. El cambio se escucha en tiempo real; una revocación durante la preparación de un pago elimina el descuento pendiente, recalcula el total y ajusta las partes del pago dividido. Si ya está en el diálogo final, el servidor rechaza el descuento revocado y se pide volver al pago. No se cobra silenciosamente un importe distinto.
- La transacción de una venta con descuento de empleado lee la política vigente antes de escribir; si cambia concurrentemente, el SDK puede reintentar. Las reglas de Firestore también comprueban el permiso global, independientemente de la interfaz. Las ventas sin descuento no necesitan leer ese documento en la transacción. El límite del 20% se conserva.
- El permiso es una configuración de seguridad y se conserva durante el reinicio operativo V49. No está incluido en el ZIP de datos operativos ni será sobreescrito al recuperar registros históricos.
- Caché PWA V50.

## Instalación

1. Guarda la V49 y un respaldo de tus datos. Utiliza primero un proyecto Firebase desechable/de pruebas.
2. **Publica el archivo completo `firestore.rules` incluido en V50** en Firestore Database → Rules. Las nuevas reglas son necesarias para leer/escribir el interruptor y aplicar la restricción en el servidor.
3. Publica el contenido de `proyecto-bar-x-main` en tu hosting habitual, actualiza la página/PWA y abre Configuración o Empleados con un administrador.
4. Comprueba el estado del interruptor; puedes activarlo o desactivarlo con una confirmación. No hace falta cambiar perfiles individualmente ni crear una colección manualmente.
5. Prueba con dos empleados en dispositivos separados y también con el administrador. Conserva los datos y reglas anteriores hasta validar.

## Pruebas

- Sintaxis de todos los JS, pruebas estáticas V38, V40, V47 y pruebas de lógica y controlador V49 aprobadas.
- `node tests/v50-policy.cjs`: simulación de transacciones y listener compartido de dos empleados, permiso inicial, activación/desactivación, restricción de empleado, administrador exento, venta sin descuento, 20%, pago dividido, caché desconocida y conservación del historial.
- `node tests/v50-operations.cjs`: controlador de feedback con DOM simulado, spinner, bloqueo de doble clic y cierre, reintento después de error, éxito, desconexión previa, recalculo de descuento y pago dividido.
- **Pendiente:** pruebas en navegador real y reglas contra Firebase/emulador. Las simulaciones no constituyen una validación del lenguaje de reglas ni un despliegue. No se ejecutaron operaciones sobre datos reales.

## Lista de aceptación en Firebase de pruebas

- Iniciar sesión en dos empleados y un administrador. Cambiar el interruptor y verificar que ambos empleados se actualizan sin recargar.
- Desactivar con el formulario de pago de un empleado abierto y descuento aplicado; confirmar que el descuento desaparece y los montos se ajustan. Desactivar también cuando el diálogo final ya está abierto; el cobro con descuento debe ser rechazado sin reducir stock ni crear venta. Registrar después sin descuento.
- Activar y cobrar por efectivo y por pago dividido con descuento; validar que un empleado no puede superar el 20%. Comprobar que el administrador puede descontar con el permiso desactivado.
- En Firebase Emulator Suite, intentar escribir directamente el ajuste como empleado y crear una venta de empleado con descuento cuando el permiso está apagado. Ambos deben ser rechazados. Comprobar que las ventas previas y los reembolsos/anulaciones continúan funcionando.
- Probar los flujos de confirmación y guardado con red lenta, sin red, con errores de reglas y con doble clic. Comprobar que el estado visible corresponde a una operación real y que no hay duplicados. Validar escritorio y móvil.
- Probar cierre de jornada y reinicio según `REVISION_V49.md`. El reinicio conserva la política de descuentos.
