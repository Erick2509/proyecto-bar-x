# Proyecto Bar X V49 — Jornadas y reinicio asistidos

## Cambios

- **Empleados / cuentas operativas:** la lectura de movimientos de efectivo se filtra por el UID del usuario, en consonancia con las reglas de Firestore. Los gastos de la jornada abierta se autorizan usando el bloqueo de caja del propio usuario. No se otorga acceso general a gastos ni movimientos de otros usuarios.
- Al finalizar, se comprueba o crea el bloqueo de una caja antigua si falta, se exige una jornada propia abierta y se consultan del servidor las ventas, gastos y movimientos. Si falla una lectura, no se cierra. El cierre de caja, jornada y su bloqueo se mantiene transaccional.
- El empleado dispone de acceso directo a «Finalizar» en Mis jornadas. Debe ingresar el efectivo realmente contado (0 es válido). Se muestran los pasos del cierre, el estado final, ventas netas, esperado, contado y diferencia.
- El administrador verifica su contraseña directamente con Firebase Authentication **antes** de confirmar la limpieza. Éxito, error de credenciales y error de conexión se diferencian. No se conserva la contraseña ni se empieza a borrar al concluir la validación. La autorización de interfaz dura cinco minutos y se utiliza una sola vez.
- El reinicio presenta tres pasos, una confirmación explícita y progreso real por colecciones verificadas, nombre de la colección y documentos cuya eliminación se ha confirmado. El porcentaje es de colecciones, no de documentos. Se bloquea el cierre accidental del cuadro mientras se ejecuta.
- Se activa mantenimiento persistente, que impide operaciones normales de otros dispositivos, incluso si se interrumpe la limpieza. No se mezcla una restauración en curso con un reinicio. El mismo administrador puede volver a verificar su contraseña y reanudar. Los archivos de gastos eliminados y revisiones solo admiten borrado en este mantenimiento autorizado; no se vuelven editables.
- Se comprueban las 15 colecciones operativas en el servidor antes de informar éxito y quitar mantenimiento. Se conserva exclusivamente el perfil del administrador conectado. Las cuentas Firebase Authentication de otros usuarios no pueden borrarse desde esta aplicación web; el administrador puede gestionarlas en Firebase Console. El documento de mantenimiento se conserva inactivo y no es un dato operativo.
- La caché PWA se incrementó a V49. Se conservaron las funcionalidades de V48 y su configuración Firebase.

## Instalación / publicación

1. Antes de actualizar, crea y verifica un respaldo ZIP y conserva los archivos y reglas V48. Prueba la versión en un proyecto Firebase de ensayo, nunca con información comercial que necesites preservar.
2. En Firebase Console, selecciona el proyecto de prueba correcto, abre Firestore Database → Rules, sustituye por el contenido íntegro de `firestore.rules` de V49 y publica. Las reglas V49 y la web V49 deben desplegarse juntas.
3. Publica el contenido de la carpeta `proyecto-bar-x-main` en el hosting habitual. Abre la web en HTTPS y actualiza la página; en PWA cierra y abre la app para cargar la caché V49.
4. Usa el procedimiento de pruebas siguiente. No efectúes un reinicio sobre datos reales sin autorización expresa y un respaldo verificado.

## Validación realizada

- Sintaxis JavaScript y pruebas estáticas V38, V40 y V47 aprobadas (solo se adaptó la aserción histórica de caché para que acepte versiones posteriores).
- `node tests/v49-store.cjs`: pruebas de lógica con Firebase simulado: cierre empleado, recuperación de bloqueo ausente, pago dividido, gastos, fallo de lectura, control de autorización, reinicio por lotes, reanudación y bloqueo frente a restauración.
- `node tests/v49-ui-state.cjs`: pruebas del controlador de interfaz con DOM simulado.
- `tests/v49-ui.cjs`: test de navegador Playwright preparado, pendiente de ejecutar porque el ejecutable Chromium no estaba instalado en el entorno de trabajo. En otro equipo con Playwright y sus navegadores instalados: `node tests/v49-ui.cjs` (o usar CHROMIUM_PATH si corresponde).
- **No se publicó ni se ejecutó ningún cierre o reinicio sobre Firebase real.** Las reglas requieren validación con Firebase / emulador y el diseño necesita una comprobación visual en un navegador disponible.

## Pruebas de aceptación en Firebase de ensayo

1. Empleado activo: abre una jornada; vende con efectivo y Yape en pago separado, registra ingreso/retiro, anula una venta si corresponde (administrador) y prueba el cierre con efectivo 0 y con una diferencia. Confirma el cierre en Mis jornadas y la desaparición del bloqueo.
2. Comprueba una jornada que cruce la medianoche. Verifica que el cierre incluye todas las ventas y que el empleado no puede consultar gastos, movimientos de caja o jornadas ajenos mediante consultas no autorizadas.
3. Simula una caja antigua sin bloqueo; comprueba recuperación y cierre. Desconecta la red antes de confirmar: el cierre debe detenerse, mostrar error y no registrar falsamente éxito. Si la conexión se pierde tras enviar el cierre, revisa el historial antes de reintentar.
4. Configuración → Reiniciar y dejar sistema limpio: contraseña errónea, ausencia de conexión, contraseña correcta, cancelar confirmación y confirmar. Los primeros cuatro casos no deben borrar registros.
5. En un proyecto desechable con registros en todas las colecciones, ejecuta el reinicio. Comprueba el progreso, que otro empleado no puede operar durante mantenimiento, que los perfiles no administradores desaparecen y que solo se conserva el administrador actual.
6. Interrumpe el proceso en el proyecto de prueba, vuelve a entrar con el mismo administrador y reanuda tras verificar contraseña; el sistema debe permanecer en mantenimiento hasta confirmar la limpieza. Si la autorización reciente vence o la cuota se agota, debe pausarse y permitir reintento.
7. Comprueba que una restauración ZIP activa impide iniciar un reinicio y viceversa.
8. Comprueba que el tutorial inicial vuelve a activarse y que las ventas e inventario pueden configurarse de nuevo.

**Nota:** los descuentos de jornadas históricas conservan la limitación documentada en V48. No se modificó el modelo comercial ni se implementó eliminación de cuentas de Authentication.
