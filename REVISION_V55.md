# V55 — Promociones automáticas y navegación más rápida

## Cobro sencillo
- Se retiraron del cobro el selector soles/porcentaje, el campo de importe y el margen de descuento adicional.
- Los descuentos nuevos son exclusivamente los que configura el administrador en cada producto: porcentaje o soles, mínimo de unidades e interruptor individual. Se mantiene el interruptor global para empleados.
- El administrador tampoco agrega descuento manual al momento de cobrar; para cambiar la promoción utiliza Inventario.
- La ventana de pago destaca el importe a cobrar, el ahorro si corresponde y cuatro botones de pago accesibles. El pago dividido recalcula el saldo con la promoción vigente.
- Si un precio o promoción cambia mientras se cobra, la transacción vuelve a comprobar el catálogo, el permiso global y el stock. Se conserva la revisión del importe y no se aplica un descuento adicional.
- Las ventas anteriores, incluidos sus descuentos históricos, conservan los importes y se pueden consultar/exportar sin alteraciones.

## Rendimiento
- Por empleado, la consulta inicial de Mis ventas (31 fechas de venta y 30 fechas de jornadas) pasa de hasta 61 consultas a 3 agrupadas en el escenario de prueba. El historial de cajas también agrupa sus 14 fechas.
- Un filtro de varios días utiliza consultas por grupos de hasta 30 fechas, siempre con el identificador del empleado. La caché por fecha permite reutilizar resultados y se limpia al cambiar de sesión.
- Cuando se muestra la pantalla inicial, se prepara el historial de ventas, jornadas y caja en segundo plano. Una vez recuperados, se abren con los datos disponibles y se actualizan según su vigencia. Inventario sigue usando el catálogo sincronizado en vivo.
- Se evita volver a dibujar pantallas por cambios que no les afectan.
- El cierre de jornada y el registro de ventas conservan sus validaciones en el servidor. La actualización no desactiva el mantenimiento ni los permisos.
- Si Firebase no admite alguna consulta agrupada por índice, se recurre al método anterior de fechas exactas. Esto mantiene el funcionamiento, aunque podría reducir la mejora de velocidad hasta crear el índice correspondiente. En ese caso, usa el enlace de creación de índice que Firebase muestra o crea los índices compuestos en Firestore → Índices: colección sales (empleadoId ascendente, fecha ascendente), jornadas (usuarioId ascendente, fechaApertura ascendente), cashSessions (usuarioId ascendente, fecha ascendente). No elimines índices existentes.

## Seguridad y alcance
- El Store rechaza un importe adicional en nuevas ventas, para empleados y administradores, antes de escribir datos.
- Las reglas nuevas exigen que el importe adicional sea cero, la suma del descuento sea la promoción, y que una venta con descuento indique una línea que corresponde a una promoción activa. Solo los administradores pueden configurar promociones.
- Las reglas contrastan esa línea con el catálogo; no pueden reconstruir una cantidad arbitraria de líneas de un carrito dentro de los límites de acceso de Firestore. El cliente habitual verifica todas las líneas dentro de la transacción; para proteger completamente contra clientes autenticados que manipulen escrituras directas de carritos mixtos, se requiere un backend confiable.
- La restauración administrativa autorizada sigue permitiendo recuperar ventas históricas sin alterar sus datos.

## Instalación (sin reiniciar ni borrar inventario)
1. Reemplaza los archivos de Proyecto Bar X en el repositorio GitHub que despliega Vercel.
2. En Firebase Console, proyecto proyecto-bar-x → Firestore Database → Reglas, publica el contenido completo del archivo firestore.rules de esta versión. Hazlo junto con la nueva web, preferentemente sin cobros en curso: las versiones anteriores no admiten la nueva validación para todas sus promociones.
3. Espera el despliegue de Vercel, recarga con Ctrl+F5 y cierra/reabre las aplicaciones instaladas en los celulares. Comprueba que todos usan la nueva versión (caché V55).
4. Prueba con una cuenta de empleado la navegación, una promoción con mínimo de unidades y un pago dividido. Comprueba que no aparezca la opción de descuento adicional y que ambos interruptores de admin funcionen. No es necesario restablecer la base.

## Pruebas
17 pruebas Node correctas: sesiones separadas, controles administrativos, promoción porcentual/fija, interrupción por cambio de precio, rechazo de descuento adicional para las dos clases de cuenta, pagos divididos, interfaz simulada, navegación, consultas agrupadas, reintento de índice, caché y precarga entre sesiones. Sintaxis JavaScript comprobada.
Pendiente: validación de reglas con Firebase Emulator y pruebas reales en producción. No se ha utilizado la base de datos del usuario. El entorno no tiene un Chromium funcional para ejecutar tests visuales; no se han medido tiempos reales en Vercel o celulares.
