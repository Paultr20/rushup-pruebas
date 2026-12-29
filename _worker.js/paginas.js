// Reescribe al vuelo las páginas estáticas con los datos de la base: catálogo, portada, fichas y número de WhatsApp.
// La estructura y el diseño siguen siendo los de los archivos HTML; solo cambia lo que el panel puede editar.
import { esc } from './util.js';
import { cargarCatalogo, cargarProducto, tarjeta, ficha, PAGINAS_ESTATICAS } from './catalogo.js';

export async function ajustes(env) {
  const { results } = await env.DB.prepare('SELECT clave, valor FROM ajustes').all();
  return Object.fromEntries(results.map(r => [r.clave, r.valor]));
}

// La cabecera sale completa del servidor (foto, canasta y barra del equipo) para que nada aparezca ni se mueva después de cargar.
const ICONO_PERSONA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/></svg>';
const BARRA_EQUIPO = '<div class="barra-equipo"><div class="contenedor barra-equipo__fila"><span>Vista de cliente<span class="barra-equipo__largo">: así ven la tienda quienes te compran</span></span><a href="/admin">Ir al panel</a></div></div>';
function botonPerfil(sesion) {
  const u = sesion?.usuario;
  if (!u) return `<a class="perfil" href="cuenta.html" data-perfil-boton aria-label="Mi cuenta">${ICONO_PERSONA}</a>`;
  const nombre = [u.nombre, u.apellido].filter(Boolean).join(' ') || 'tu perfil';
  const foto = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(u.foto || '') ? `<img src="${esc(u.foto)}" alt="" width="40" height="40" referrerpolicy="no-referrer" fetchpriority="high">` : '';
  return `<a class="perfil perfil--dentro" href="cuenta.html" data-perfil-boton aria-label="Mi cuenta, ${esc(nombre)}"><span class="perfil__inicial" aria-hidden="true">${esc((u.nombre || u.email)[0].toUpperCase())}</span>${foto}</a>`;
}

// Lo que llevan todas las páginas: número de WhatsApp vigente, enlace a "Mi cuenta" y el script de la tienda.
function comun(rw, numero, sesion) {
  return rw
    .on('body', { element(el) { if (el.getAttribute('data-wa')) el.setAttribute('data-wa', numero); } })
    .on('a[href^="https://wa.me/"]', { element(el) { el.setAttribute('href', el.getAttribute('href').replace(/^https:\/\/wa\.me\/\d+/, `https://wa.me/${numero}`)); } })
    .on('head', { element(el) { el.append('<link rel="stylesheet" href="tienda.css"><link rel="preload" href="fuentes/GlacialIndifference-Bold.otf" as="font" type="font/otf" crossorigin>', { html: true }); } })
    .on('.cabecera__acciones', { element(el) { el.prepend(botonPerfil(sesion), { html: true }); } })
    .on('header.cabecera', { element(el) { if (sesion?.admin) el.before(BARRA_EQUIPO, { html: true }); } })
    .on('.cabecera img, .portada img', { element(el) { el.removeAttribute('loading'); } })
    .on('#menu ul', { element(el) { el.append('<li><a href="cuenta.html">Mi cuenta</a></li>', { html: true }); } })
    .on('script[src="app.js"]', { element(el) { el.after('<script src="tienda.js" defer></script>', { html: true }); } });
}

const reemplazar = html => ({ element(el) { el.setInnerContent(html, { html: true }); } });

export async function transformar(env, respuesta, ruta, sesion) {
  const conf = await ajustes(env);
  const numero = conf.whatsapp || '584162255639';
  let rw = comun(new HTMLRewriter(), numero, sesion);

  if (ruta === 'suplementos') {
    const cat = await cargarCatalogo(env);
    const listas = [cat.filter(p => p.estado === 'disponible'), cat.filter(p => p.estado !== 'disponible')];
    let i = 0;
    rw = rw.on('ul[data-rejilla]', { element(el) { const l = listas[i++] || []; el.setInnerContent(l.map(tarjeta).join(''), { html: true }); } });
  } else if (ruta === 'index') {
    const cat = await cargarCatalogo(env);
    const listas = [cat.filter(p => p.estado === 'disponible'), cat.filter(p => p.estado !== 'disponible').slice(0, 3)];
    let i = 0;
    rw = rw.on('#productos ul.rejilla', { element(el) { const l = listas[i++] || []; el.setInnerContent(l.map(tarjeta).join(''), { html: true }); } });
  } else if (PAGINAS_ESTATICAS.has(ruta)) {
    const p = await cargarProducto(env, ruta);
    if (!p) return null;   // oculto o borrado desde el panel
    rw = fichaSobre(rw, p, numero);
  }
  return rw.transform(respuesta);
}

function fichaSobre(rw, p, numero) {
  const v = p.principal;
  return rw
    .on('body', { element(el) { el.setAttribute('data-estado', p.estado); } })
    .on('[data-pedido]', {
      element(el) {
        if (p.precio) el.setAttribute('data-precio', String(p.precio)); else el.removeAttribute('data-precio');
        el.setAttribute('data-color', p.color);
        el.setAttribute('data-producto', p.nombre_completo);
        el.setInnerContent(ficha(p, numero), { html: true });
      },
    })
    .on('img[data-foto-principal]', { element(el) { if (v?.foto) { el.setAttribute('src', v.foto); el.setAttribute('alt', `${p.nombre_completo}, ${v.sabor}`); } } })
    .on('.ficha__galeria .vitrina', { element(el) { el.setAttribute('class', `vitrina vitrina--${p.color}`); } })
    .on('[data-pedir-texto]', { element(el) { if (p.precio) el.setInnerContent(`Pedir por WhatsApp, $${p.precio.toFixed(2).replace('.', ',')}`); } });
}

// Producto creado desde el panel, sin página propia: se pinta sobre la ficha de C4 Sport Ripped como plantilla.
export async function fichaNueva(env, slug, plantilla, sesion) {
  const p = await cargarProducto(env, slug);
  if (!p) return null;
  const conf = await ajustes(env);
  const numero = conf.whatsapp || '584162255639';
  const titulo = `${p.nombre_completo} original en Maracaibo | Rush Up`;
  const descripcion = `${p.nombre_completo}. ${p.corto}`.slice(0, 160);
  let miga = 0;
  let rw = comun(new HTMLRewriter(), numero, sesion);
  rw = fichaSobre(rw, p, numero)
    .on('title', reemplazar(esc(titulo)))
    .on('meta[name="description"], meta[property="og:description"]', { element(el) { el.setAttribute('content', descripcion); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', titulo); } })
    .on('link[rel="canonical"], meta[property="og:url"], script[type="application/ld+json"]', { element(el) { el.remove(); } })
    .on('ol.migas li', { element(el) { if (++miga === 3) el.setInnerContent(esc(p.nombre)); } })
    .on('section.tramo', { element(el) { el.remove(); } })
    .on('section.detalle-tramo', {
      element(el) {
        if (!p.descripcion) { el.remove(); return; }
        const parrafos = p.descripcion.split(/\n{2,}/).map(t => `<p>${esc(t).replace(/\n/g, '<br>')}</p>`).join('');
        el.replace(`<section class="tramo tramo--velo"><div class="contenedor"><div class="tramo__cabeza"><h2 class="titulo titulo--m">Sobre este producto</h2></div><div class="texto-largo">${parrafos}</div></div></section>`, { html: true });
      },
    });
  return rw.transform(plantilla);
}
