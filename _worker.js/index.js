// Rush Up en Cloudflare Pages (modo avanzado): este Worker recibe las páginas y la API; las fotos, estilos y
// scripts de marca/ los sirve Pages directo (ver _routes.json).
import { api } from './api.js';
import { sesionActual } from './auth.js';
import { transformar, fichaNueva } from './paginas.js';
import { fallo, slugValido } from './util.js';

const SEGURIDAD = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  // El botón de Google abre una ventana propia: necesita poder comunicarse de vuelta.
  'cross-origin-opener-policy': 'same-origin-allow-popups',
  'strict-transport-security': 'max-age=31536000',
};

// Política estricta para las páginas con sesión: solo scripts propios y los de Google para el botón.
const CSP_PRIVADA = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://*.googleusercontent.com",
  "frame-src https://accounts.google.com/gsi/",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

function conSeguridad(respuesta, { privada = false, html = false, personal = false } = {}) {
  const r = new Response(respuesta.body, respuesta);
  for (const [k, v] of Object.entries(SEGURIDAD)) r.headers.set(k, v);
  if (privada) { r.headers.set('content-security-policy', CSP_PRIVADA); r.headers.set('cache-control', 'no-store'); }
  else if (html) r.headers.set('cache-control', personal ? 'private, no-cache' : 'public, max-age=0, must-revalidate');
  if (html || privada) { r.headers.delete('etag'); r.headers.delete('last-modified'); r.headers.append('vary', 'Cookie'); }
  return r;
}

// Páginas que existen como archivo en el sitio (todo lo demás puede ser un producto nuevo).
const PAGINAS_SITIO = new Set(["admin", "asesor", "bsn-syntha-6", "c4-sport", "c4-sport-ripped", "canasta", "cellucor-c4-whey", "cellucor-creatina-monohidratada", "combos", "cuenta", "dymatize-iso-100", "envios-y-pagos", "finaflex-creatina-monohidratada", "guia-creatina", "guia-iso100-o-gold-standard", "guia-pre-entreno", "guia-proteina-original", "guia-tipos-de-whey", "guias", "hydroxycut", "index", "on-gold-standard", "on-gold-standard-1-lb", "on-gold-standard-4-lb", "optimum-nutrition-amino-energy", "originales", "preguntas-frecuentes", "suplementos", "xtend-bcaa"]);

const nombreDeRuta = p => (p === '/' || p === '/index' || p === '/index.html') ? 'index' : p.replace(/^\//, '').replace(/\.html$/, '');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ruta = url.pathname;
    try {
      if (ruta.startsWith('/api/')) return conSeguridad(await api(request, env, url));

      if (ruta.startsWith('/fotos/')) {
        const clave = ruta.slice(7);
        if (!/^[\w-]{8,40}$/.test(clave)) return new Response('No existe', { status: 404 });
        const { value, metadata } = await env.FOTOS.getWithMetadata(clave, { type: 'stream', cacheTtl: 3600 });
        if (!value) return new Response('No existe', { status: 404 });
        return conSeguridad(new Response(value, { headers: { 'content-type': metadata?.tipo || 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } }));
      }

      const nombre = nombreDeRuta(ruta);

      // El panel solo se entrega a quien tiene sesión de administrador. Lo demás, a iniciar sesión.
      if (nombre === 'admin') {
        const s = await sesionActual(env, request);
        if (!s) return Response.redirect(`${url.origin}/cuenta?volver=admin`, 302);
        if (!s.admin) return Response.redirect(`${url.origin}/cuenta?aviso=no-admin`, 302);
        const r = await env.ASSETS.fetch(new Request(`${url.origin}/admin`, request));
        return conSeguridad(r, { privada: true });
      }

      // La página se arma con datos de la base y de la sesión: un 304 del archivo devolvería una versión vieja.
      const cabeceras = new Headers(request.headers);
      cabeceras.delete('if-none-match'); cabeceras.delete('if-modified-since');
      const sesion = sesionActual(env, request).catch(() => null);   // sin cookie no consulta nada

      // Producto creado desde el panel (no tiene archivo propio): su ficha se pinta sobre una plantilla.
      if (request.method === 'GET' && slugValido(nombre) && !PAGINAS_SITIO.has(nombre)) {
        const nuevo = await env.DB.prepare('SELECT 1 FROM productos WHERE slug = ? AND pagina_propia = 0 AND visible = 1').bind(nombre).first();
        if (nuevo) {
          const plantilla = await env.ASSETS.fetch(new Request(`${url.origin}/c4-sport-ripped`, { headers: cabeceras }));
          const pagina = await fichaNueva(env, nombre, plantilla, await sesion);
          if (pagina) return conSeguridad(pagina, { html: true, personal: !!(await sesion) });
        }
      }

      const recurso = await env.ASSETS.fetch(new Request(request, { headers: cabeceras }));
      const esHTML = (recurso.headers.get('content-type') || '').includes('text/html');
      if (recurso.status !== 200 || !esHTML) return recurso;

      if (nombre === 'cuenta') return conSeguridad(await transformar(env, recurso, nombre, await sesion), { privada: true });
      const pagina = await transformar(env, recurso, nombre, await sesion);
      if (!pagina) return Response.redirect(`${url.origin}/suplementos`, 302);   // producto oculto desde el panel
      return conSeguridad(pagina, { html: true, personal: !!(await sesion) });
    } catch (e) {
      console.error(e);
      if (ruta.startsWith('/api/')) return conSeguridad(fallo(500, 'Algo falló de nuestro lado. Intenta de nuevo.'));
      return env.ASSETS.fetch(request);   // si la base falla, la tienda se sigue viendo con lo estático
    }
  },
};
