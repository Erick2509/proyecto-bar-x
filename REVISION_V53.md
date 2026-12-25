# Proyecto Bar X V53 — Interruptores individuales y promociones sin tope del 20%

## Administrador

En Inventario → Agregar/Editar producto puedes elegir:

- Porcentaje: desde 0 hasta 99.99%, con dos decimales.
- Monto fijo en soles por unidad: inferior al precio de venta.
- Cantidad mínima: opcional; si se omite, se aplica desde una unidad. Al alcanzar el umbral se descuentan todas las unidades de ese producto en la venta.
- Interruptor **Activar promoción**: una promoción nueva se guarda desactivada si no enciendes el interruptor. Puedes mantener porcentaje/monto y mínimo preparados sin ofrecerlos todavía. Quitar descuento limpia los valores y apaga el interruptor.

En la lista de Inventario de escritorio y en las tarjetas móviles hay un interruptor por producto para activar/desactivar sin entrar al formulario. Solo un administrador activo puede modificarlo. Una promoción no configurada no puede activarse: primero utiliza Editar. Los cambios piden confirmación y se espera la respuesta de Firebase. El historial de ventas no cambia.

Ejemplo: Pilsen S/ 3.00; 50% desde 6 unidades. Antes de llegar a seis, cinco cuestan S/ 15.00. Con seis, el subtotal es S/ 18.00, el descuento S/ 9.00 y el total a cobrar S/ 9.00. Un monto fijo de S/ 1.50 por unidad desde seis obtiene el mismo resultado. Las promociones automáticamente calculadas preservan al menos un céntimo de importe por línea.

## Empleados

- Si el interruptor individual está activo **y** el permiso general Configuración/Empleados → Permisos de descuento está activado, el empleado ve un indicador verde con el descuento y cantidad mínima en el catálogo y nueva venta.
- Si está desactivado individualmente o el permiso global está apagado, el indicador señala que no hay descuento disponible. No se muestran los valores guardados de promociones inactivas en la interfaz del empleado.
- Los empleados no tienen interruptores de producto ni pueden editar su porcentaje, monto fijo o mínimo. El Store y las reglas impiden a empleados cambiar configuraciones de producto.
- Al vender, la promoción se calcula automáticamente al alcanzar el mínimo. Las promociones autorizadas por el administrador pueden superar el 20%.
- Se conserva la opción previa de descuento adicional manual del empleado cuando el permiso global está activo. Solo puede completar hasta el 20% del subtotal bruto, no ampliar una promoción que alcanza o supera ese límite. No se bloquea una venta válida con una promoción automática superior al 20%. El administrador mantiene su permiso de descuento adicional, con importe final positivo.
- Si el permiso cambia antes de cobrar, el carrito/pago se actualiza; una confirmación que ya estaba abierta con otro importe exige revisar y reconfirmar. El cambio global no borra ni cambia la configuración individual.
- El administrador mantiene sus promociones individuales activas aun si desactiva el permiso de empleados (igual que en V52).

## Compatibilidad y persistencia

- Nuevo campo booleano descuentoActivo. Las promociones de V51/V52 sin este campo conservan su estado activo implícito; no se necesita migrar documentos ni reiniciar datos.
- El monto fijo y porcentaje continúan siendo excluyentes para cada producto. Los descuentos se guardan como hasta ahora por línea de venta, con desglose, subtotal bruto y total final.
- Las confirmaciones V49/V50, stock con/sin gasto y navegación V52 se conservan.
- La transacción relee todos los productos, precios, stock, interruptores y el permiso global. El cambio individual se escribe en una transacción independiente y audita.
- Firestore protege el estado y la configuración del producto con permisos de administrador. Para ventas de empleado superiores al 20%, las reglas también contrastan una línea de promoción autorizada con el producto vigente, verifican su cantidad, valor y el estado activo y limitan el descuento manual. Si la venta tiene una sola línea, se contrasta además su descuento total. En carritos mixtos, las reglas no pueden reconstruir independientemente todas las líneas bajo los límites de Firestore; el cliente habitual realiza esas verificaciones en la transacción. Para garantizar la contabilidad ante clientes autenticados manipulados, se requiere un backend confiable. Los datos de catálogo están autorizados para lectura a empleados; ocultar los valores inactivos es una decisión de interfaz, no una restricción de acceso por campo.

## Instalación y verificación

1. Respalda la V52 y los datos (preferiblemente en un proyecto de ensayo).
2. Publica el archivo completo firestore.rules de V53 en Firestore Database → Rules. Los cambios son necesarios para permitir el campo descuentoActivo y promociones superiores al 20% autorizadas.
3. Publica el contenido de proyecto-bar-x-main en el hosting habitual. Actualiza todos los navegadores/PWA a V53; la caché cambia a proyecto-x-v53. Los clientes antiguos no obedecen el interruptor individual.
4. Comprueba con dos empleados y un administrador que ambos interruptores operen, incluidas promociones de 50% y monto fijo, cantidad mínima, pago dividido, cambio mientras se cobra y cierre de jornada. No es necesario borrar los datos.
5. Las pruebas locales no han modificado ni desplegado tu Firebase de producción.

## Pruebas locales

- Sintaxis de todos los JavaScript y suites de regresión V38/V40/V47/V49/V50/V51/V52.
- tests/v53-promotions.cjs: alta, porcentaje 50%/99.99%, monto fijo superior al antiguo límite, activación/desactivación individual, permiso global de 2 empleados, restricciones de rol, cantidad mínima, cobros con porcentaje alto, autorización de la línea, pago dividido, venta mixta, cambio de datos concurrente, compatibilidad V52 e historial.
- tests/v53-ui-state.cjs: formulario, interruptor, tabla/tarjeta administrativa, indicador empleado de solo lectura, cart/pago y eliminación de promoción ante cambios en vivo, descuento adicional, con DOM simulado.
- Pendiente: pruebas visuales con navegador real (Chromium no está instalado completamente en este entorno), validación y pruebas de reglas en Firebase Emulator Suite, y aceptación con dispositivos reales de una base de ensayo. Las pruebas locales son simulaciones; no sustituyen esas comprobaciones.
