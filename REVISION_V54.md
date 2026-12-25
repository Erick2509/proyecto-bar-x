# V54 — Acceso independiente de empleados y recuperación de errores

## Causa encontrada en V53

- El observador de Firebase Auth esperaba leer el perfil en Firestore sin manejar el rechazo de la promesa. Si la lectura fallaba, el arranque no finalizaba y el formulario podía quedar sin sus controladores.
- Las reglas de `users` exigían que la cuenta tuviera un perfil activo para leer incluso su propio documento. Un perfil inexistente o inactivo provocaba un error de permisos en lugar de un resultado explicable.
- La persistencia predeterminada de Firebase Auth compartía la autenticación entre pestañas de un mismo perfil de navegador. Navegadores o dispositivos diferentes ya debían poder usar cuentas diferentes.
- El correo debe ser completo (no solamente «admin»). La advertencia de caché Firestore sobre varias pestañas no explica el error de permisos.
- No se verificaron las reglas que están publicadas actualmente en el proyecto real.

## Cambios

1. La pantalla vincula sus controles antes de comprobar la sesión anterior y muestra progreso y mensajes específicos. La recuperación inicial tiene una sola suscripción; el inicio explícito no duplica lecturas.
2. La sesión se guarda con persistencia SESSION, independiente por pestaña. La recarga de esa pestaña conserva la sesión si el navegador lo permite. Al cerrar la pestaña o ventana se termina la persistencia de sesión; inicia sesión nuevamente al volver a abrirla. Al actualizar desde sesiones locales antiguas, cerrar y volver a abrir sesión en cada dispositivo.
3. La identidad y el estado del perfil se comprueban contra Firestore, no solo desde caché. Si faltan permisos, perfil o rol, se limpia la sesión de esa instancia y se muestra el motivo. Un empleado inactivo no puede entrar.
4. Las reglas permiten a una cuenta autenticada consultar únicamente su propio perfil incluso cuando falta o está inactivo; solo el administrador activo puede listar usuarios, modificar perfiles y controlar permisos. Las demás colecciones conservan sus restricciones.
5. Se conservan las funciones V53 (promociones, descuentos globales, stock con o sin gasto y navegación), y se actualiza la versión de la caché web.

## Instalación sin borrar datos

1. Descomprime el ZIP y actualiza los archivos de tu repositorio utilizado por Vercel.
2. En Firebase Console, selecciona **proyecto-bar-x** → Firestore Database → Reglas. Reemplaza el contenido por el archivo completo `firestore.rules` de esta versión y pulsa **Publicar**. No uses reglas abiertas.
3. Espera que Vercel despliegue el repositorio. Recarga la página con Ctrl+F5. Si hay una PWA, cierra y reabre la aplicación. Cierra la sesión anterior y vuelve a entrar.
4. En Firebase → Authentication → Users, comprueba que cada empleado tenga su propio correo. Su UID debe coincidir exactamente con el identificador de documento en Firestore Database → colección `users`. Campos de perfil: `email`, `role` ('admin' o 'empleado'), `nombres`, `apellidos`, `dni`, `telefono`, `estado` ('Activo'). Si reiniciaste el sistema, la cuenta de Authentication puede seguir existiendo aunque el perfil operativo haya sido borrado; verifica antes de intentar recrearla. El administrador puede restaurar el perfil faltante con su UID correcto en Firebase Console. No cambies de rol una cuenta que no deba ser administradora.
5. Prueba desde Chrome y Edge y desde un celular: entra con correos de empleados distintos; verifica que cada uno conserve su propia jornada, que stock y descuentos se sincronicen y que cerrar sesión en un dispositivo no cierre la de los otros.

## Comprobaciones

- Pruebas V54 con Firebase simulado: tres sesiones independientes, restauración válida, permisos denegados, perfil ausente/inactivo o rol inválido, error al cargar datos, correo incompleto, contraseña incorrecta y reintento.
- Pruebas de regresión Node de versiones anteriores incluidas en el ZIP.
- Pendiente: navegador real y pruebas con Firebase Emulator/producción. La V54 no se ha desplegado ni ha modificado los datos actuales. El entorno no dispone de un ejecutable Chromium funcional.
