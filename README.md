# Rush Up · sitio de pruebas

Copia de pruebas del modelo web de Rush Up. No es la tienda definitiva: tiene datos de ejemplo y está oculta a los buscadores.

## Cuentas, panel y base de datos (dic. 2026)

La tienda corre en Cloudflare Pages en modo avanzado: `_worker.js/` atiende las páginas y la API, y lo estático (`marca/`, estilos y scripts) lo sirve Pages directo (`_routes.json`).

- **Base de datos:** Cloudflare D1 `rushup-db` (productos, sabores con existencias, clientes, pedidos, cuentas, administradores y registro de actividad). Fotos subidas desde el panel: KV `rushup-fotos`, servidas en `/fotos/<clave>`.
- **Catálogo vivo:** la portada, `suplementos.html` y cada ficha se reescriben al vuelo con los datos de la base (precio, existencias, sabores, visible u oculto). Un producto creado en el panel sin página propia se pinta sobre la ficha de C4 Sport Ripped como plantilla.
- **Pedidos:** antes de abrir WhatsApp se piden nombre, apellido y teléfono (sexo y fecha de nacimiento opcionales) y el pedido se guarda con código `RU-000123`. Precios y existencias los decide el servidor. Al confirmar un pedido en el panel se descuentan las existencias; si se cancela, vuelven.
- **Cuentas:** opcionales, con Google (`cuenta.html`). El botón de perfil de la cabecera abre un menú (datos, pedidos, salir y, para el equipo, el panel); a los administradores además les sale una barra con "Ir al panel" en toda la tienda. Los datos se piden de a uno y todos son opcionales. Variable de entorno `GOOGLE_CLIENT_ID` en el proyecto de Pages.
- **Administradores:** tabla `admins`. Un correo en esa tabla entra a `/admin` al iniciar sesión con Google; se revisa en cada petición. Solo los dueños dan o quitan el rol y cambian los ajustes. Todo cambio queda en `auditoria`.
- **Seguridad:** sesión en cookie `__Host-` HttpOnly, Secure y SameSite=Lax; token de Google verificado con firma, audiencia, vigencia y nonce; toda escritura exige `Origin` de la propia tienda; CSP estricta en `/admin` y `/cuenta`; validación y escapado de todo lo que viene del navegador.

Herramientas usadas para generar piezas (fuera del repo): extracción del catálogo inicial, `_worker.js/plantillas.js` y las páginas `cuenta.html` y `admin.html` a partir de `canasta.html`.
