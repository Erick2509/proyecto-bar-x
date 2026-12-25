# Proyecto Bar X V51 — Promociones automáticas por producto

## Uso desde administración

1. Entra a **Inventario → Agregar producto** o **Editar**.
2. En **Descuento del producto (opcional)**, escribe el porcentaje (0 a 20%, hasta dos decimales).
3. Si deseas exigir una cantidad, escribe el mínimo de unidades (entero desde 1). Si lo dejas en blanco, el descuento se aplica desde una unidad. Ambos campos vacíos equivalen a precio normal. Un mínimo mayor que uno sin porcentaje se considera incompleto. Puedes pulsar **Quitar descuento** para limpiar ambos campos.
4. La vista previa calcula el precio al comprar el mínimo. Guarda el producto normalmente.
5. En **Configuración → Permisos de descuento** (o **Empleados → Permisos de descuento**), activa o desactiva las promociones automáticas y descuentos adicionales de todos los empleados. El administrador conserva acceso a sus descuentos, incluso cuando los empleados no tienen permiso.

### Ejemplo de Pilsen

Precio unitario S/ 2.00, 20% desde 6 unidades:

| Cantidad | Subtotal | Descuento | Total |
|---:|---:|---:|---:|
| 5 | S/ 10.00 | S/ 0.00 | S/ 10.00 |
| 6 | S/ 12.00 | S/ 2.40 | S/ 9.60 |
| 7 | S/ 14.00 | S/ 2.80 | S/ 11.20 |

Al alcanzar el mínimo, se descuenta toda la cantidad **de ese producto en esa venta**, no solo las unidades que lo superan ni las cantidades de otros productos/ventas. Si el empleado pierde permiso, las promociones quedan guardadas pero no aplicables; al reactivarlo se vuelven a mostrar y calcular.

## Qué se conserva y qué cambia

- Se conserva la V50: confirmaciones dinámicas, control de operaciones y permiso global, junto con cierre de jornada y reinicio asistido V49.
- Se muestran promociones en inventario, catálogo disponible y nueva venta, con unidades pendientes, ahorro y total neto.
- Los descuentos adicionales del cobro permanecen opcionales y se calculan sobre el importe después de promociones. El total de descuentos de empleados no puede superar 20% del subtotal bruto. El administrador puede aplicar descuentos adicionales superiores al 20%, manteniendo un total positivo. Las promociones configurables de producto se limitan a 20% para conservar la política previa.
- Los cálculos usan céntimos. El ahorro automático se calcula por línea de producto y se limita por redondeo a un máximo de 20% del importe bruto de la línea, incluidos importes de pocos céntimos.
- La transacción vuelve a leer los productos y, cuando corresponde, el permiso global. Si precio, promoción o permiso cambiaron después de una confirmación, se rechaza el cobro que no coincide con el importe confirmado. El stock no se reduce hasta confirmar una venta válida.
- Los documentos históricos conservan su precio, cantidad y totales. Las ventas nuevas guardan la promoción aplicada a cada línea, subtotal bruto y neto de línea, descuento automático, descuento adicional y cobro final. Los reportes Excel distinguen descuentos por producto y adicionales; la hoja de productos muestra importes antes de descontar el descuento adicional no asignado por producto.
- Los productos anteriores sin campos de promoción conservan precio normal. No hay migración masiva ni reinicio obligatorio. Se actualizó la caché PWA a V51.

## Instalación

1. Haz una copia de la versión anterior y un respaldo de los datos. Prueba primero en Firebase de ensayo.
2. Publica el archivo completo **firestore.rules** V51 en Firestore Database → Rules. Las nuevas reglas permiten y validan los campos de promoción del producto y desglose de venta; mantienen el permiso global y límite de empleados.
3. Publica el contenido de la carpeta proyecto-bar-x-main en tu hosting habitual. Actualiza la web/PWA en todos los dispositivos (los clientes antiguos todavía no entienden las promociones por producto). No restablezcas datos para actualizar.
4. Crea un producto de ensayo y verifica el ejemplo descrito con dos empleados, con permiso activo y desactivado, y utilizando pago único y separado. Verifica el historial y Excel.
5. Si el sistema ya fue publicado con V50, no hace falta recrear cuentas ni productos. Conserva el archivo anterior para rollback coordinado.

## Verificación local

- Sintaxis de JavaScript y pruebas estáticas/controles V38, V40, V47, V49 y V50.
- `node tests/v51-promotions.cjs`: validación de campos, alta y edición con Firestore simulado, compatibilidad con productos originales, umbral, carritos mixtos, sincronización global con dos empleados, administrador, revocación, rechazo de una confirmación obsoleta, pago dividido, acumulación, historial y eliminación de promoción.
- `node tests/v51-ui-state.cjs`: controladores y HTML generado para formulario, vista previa, carrito, cobro, ajuste en vivo de precios/permisos y pagos divididos, con DOM simulado.
- Pendiente: prueba visual en navegador real (Chromium no está instalado completamente en el entorno), verificación del lenguaje de reglas en el emulador de Firebase y aceptación en dispositivos conectados al proyecto de ensayo. No se modificaron datos en producción.
- La arquitectura sigue siendo PWA cliente-Firestore. Las reglas comprueban los permisos y los importes agregados, no reconstruyen cada línea de una venta con datos del catálogo de manera independiente. Para protección contable frente a clientes autenticados manipulados se requiere un backend confiable.
