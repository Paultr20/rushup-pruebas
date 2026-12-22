// El catálogo vive en la base (D1). Aquí se lee y se pinta con el mismo marcado que tenían las páginas estáticas.
import { esc, dinero } from './util.js';
import { VITRINA_MARCA, WA_SVG, CARRO_SVG, GARANTIAS, MAS } from './plantillas.js';

// Productos que ya tenían página propia en el sitio estático. Las demás fichas se pintan sobre una plantilla.
export const PAGINAS_ESTATICAS = new Set([
  'dymatize-iso-100', 'on-gold-standard', 'c4-sport-ripped', 'c4-sport', 'cellucor-c4-whey', 'cellucor-creatina-monohidratada',
  'finaflex-creatina-monohidratada', 'on-gold-standard-1-lb', 'on-gold-standard-4-lb', 'bsn-syntha-6',
  'optimum-nutrition-amino-energy', 'xtend-bcaa', 'hydroxycut',
]);

// Cada producto sale con su estado ya resuelto:
//   disponible: hay al menos un sabor con existencias y el producto tiene precio.
//   agotado:    tiene sabores a la venta pero todos en cero.
//   camino:     todavía no llegó (o no tiene precio).
export function preparar(p, variantes) {
  const conPrecio = p.precio !== null && p.precio > 0;
  const vs = variantes.map(v => ({ ...v, estadoFinal: v.estado === 'camino' || !conPrecio ? 'camino' : v.stock > 0 ? 'disponible' : 'agotado' }));
  const venta = vs.filter(v => v.estadoFinal !== 'camino');
  const camino = vs.filter(v => v.estadoFinal === 'camino');
  const hay = venta.filter(v => v.estadoFinal === 'disponible');
  const estado = hay.length ? 'disponible' : venta.length ? 'agotado' : 'camino';
  const principal = hay[0] || venta[0] || camino[0] || null;
  return { ...p, variantes: vs, venta, camino, hay, estado, principal };
}

export async function cargarCatalogo(env, { todos = false } = {}) {
  const [ps, vs] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM productos ${todos ? '' : 'WHERE visible = 1'} ORDER BY orden, id`),
    env.DB.prepare('SELECT * FROM variantes ORDER BY producto_id, orden, id'),
  ]);
  const porProducto = new Map();
  for (const v of vs.results) {
    if (!porProducto.has(v.producto_id)) porProducto.set(v.producto_id, []);
    porProducto.get(v.producto_id).push(v);
  }
  return ps.results.map(p => preparar(p, porProducto.get(p.id) || []));
}

export async function cargarProducto(env, slug) {
  const p = await env.DB.prepare('SELECT * FROM productos WHERE slug = ? AND visible = 1').bind(slug).first();
  if (!p) return null;
  const { results } = await env.DB.prepare('SELECT * FROM variantes WHERE producto_id = ? ORDER BY orden, id').bind(p.id).all();
  return preparar(p, results);
}

export const enlace = p => `${p.slug}.html`;
const porPorcion = (p, v) => (p.precio && v?.porciones ? `${dinero(p.precio / v.porciones)} por porción` : '');
const foto = v => esc(v?.foto || 'marca/isotipo.svg');

// ---------- Tarjeta del catálogo ----------
export function tarjeta(p) {
  const v = p.principal;
  const alt = `${p.nombre_completo}${v ? ', ' + v.sabor : ''}`;
  const fotoTag = `<img style="view-transition-name: foto-${esc(p.slug)}" class="vitrina__foto" src="${foto(v)}" alt="${esc(alt)}" width="580" height="900" loading="lazy" decoding="async">`;
  const cabeza = `<li class="producto${p.estado === 'disponible' ? '' : ' producto--camino'}" data-objetivos="${esc(p.objetivos)}" data-categoria="${esc(p.categoria)}" data-marca="${esc(p.marca)}">`;
  const pie = `<p class="producto__marca">${esc(p.marca)}</p>
<h3 class="producto__nombre"><a href="${enlace(p)}">${esc(p.nombre)}</a></h3>
<p class="producto__dato">${esc(p.dato || p.corto)}</p>`;
  if (p.estado !== 'disponible') {
    const cinta = p.estado === 'agotado' ? 'Agotado' : 'En camino';
    const aviso = p.estado === 'agotado' ? 'Te avisamos cuando vuelva' : 'Te avisamos cuando llegue';
    return `${cabeza}
<div class="vitrina vitrina--${esc(p.color)}">${VITRINA_MARCA}${fotoTag}<span class="pronto__cat">${cinta}</span></div>
${pie}
<p class="producto__precio"><span class="producto__aviso">${aviso}</span><span class="producto__ir" aria-hidden="true">Ver</span></p>
</li>`;
  }
  const id = `rapido-${esc(p.slug)}`;
  const lineas = p.hay.map(s => `<li class="rapido__linea" data-rapido-linea data-sabor="${esc(s.sabor)}" data-tam="${esc(s.tam)}" data-foto="${foto(s)}" data-tope="${Math.min(12, s.stock)}"><span>${esc(s.sabor)}</span><button class="boton boton--chico" type="button" data-rapido-agregar aria-label="Agregar ${esc(s.sabor)}">Agregar</button><div class="cantidad cantidad--chica" data-rapido-cuantos hidden><button type="button" data-menos>−</button><output></output><button type="button" data-mas>+</button></div></li>`).join('');
  return `${cabeza}
<div class="vitrina vitrina--${esc(p.color)}">${VITRINA_MARCA}${fotoTag}</div>
<div class="producto__rapido" data-rapido data-slug="${esc(p.slug)}" data-producto="${esc(p.nombre_completo)}" data-precio="${p.precio}" data-color="${esc(p.color)}" hidden><button class="rapido__mas" type="button" popovertarget="${id}" data-rapido-abre aria-label="Agregar ${esc(p.nombre_completo)} a la canasta: elegir sabor">${MAS}<span class="rapido__n" data-rapido-total hidden></span></button>
<div class="sabores-rapidos" popover id="${id}">
<p class="producto__marca">${esc(p.marca)}</p><p class="titulo titulo--s">${esc(p.nombre)}</p>
<ul>${lineas}</ul>
<p class="sabores-rapidos__pie"><a class="enlace" href="${enlace(p)}">Ver el producto</a><button class="boton boton--chico boton--linea" type="button" popovertarget="${id}" popovertargetaction="hide">Listo</button></p>
</div></div>
${pie}
<p class="producto__precio"><span class="precio">${dinero(p.precio)}</span>${porPorcion(p, p.principal) ? `<span class="por-porcion">${porPorcion(p, p.principal)}</span>` : ''}<span class="producto__ir" aria-hidden="true">Ver</span></p>
</li>`;
}

// ---------- Ficha del producto: el contenido de [data-pedido] ----------
const chip = (v, marcar, conEstado) => {
  const estado = conEstado && v.estadoFinal !== 'disponible' ? ` data-estado="${v.estadoFinal}"` : '';
  const nota = conEstado && v.estadoFinal === 'agotado' ? '<small>Agotado</small>' : '';
  return `<label class="chip"><input type="radio" name="sabor" value="${esc(v.sabor)}" data-foto="${foto(v)}" data-tam="${esc(v.tam)}" data-gramos="${esc(v.gramos)}"${v.porciones ? ` data-porciones="${v.porciones}"` : ''}${v.estadoFinal === 'disponible' ? ` data-tope="${Math.min(12, v.stock)}"` : ''}${estado}${marcar ? ' checked' : ''}><span>${esc(v.sabor)}${nota}</span></label>`;
};

export function ficha(p, numero) {
  const v = p.principal;
  const wa = t => `https://wa.me/${numero}?text=${encodeURIComponent(t)}`;
  const enVenta = p.estado !== 'camino';
  // Con el producto a la venta, arriba van los sabores a la venta y abajo los que vienen en camino.
  const arriba = enVenta ? p.venta : p.camino;
  const abajo = enVenta ? p.camino : [];
  const etiqueta = { disponible: ['etiqueta', 'Disponible'], agotado: ['etiqueta etiqueta--agotado', 'Agotado'], camino: ['etiqueta etiqueta--pronto', 'En camino'] }[p.estado];
  const precioHTML = enVenta ? `<div class="ficha__precio"><span class="precio precio--xl ficha__importe">${dinero(p.precio)}</span>${v?.porciones ? `<span class="ficha__porcion"><strong>${v.porciones} porciones</strong>${porPorcion(p, v)}</span>` : ''}</div>` : '';
  const tope = Math.max(1, Math.min(12, v?.stock || 1));
  const aviso = p.estado === 'camino'
    ? ['Todavía no ha llegado.', 'Toca el botón y te escribimos por WhatsApp apenas esté, con el precio.', 'Avísame cuando llegue', 'llegue']
    : ['Se agotó.', 'Toca el botón y te escribimos por WhatsApp apenas vuelva.', 'Avísame cuando vuelva', 'vuelva'];
  const conSabor = p.variantes.length > 1 && v ? ` (${v.sabor})` : '';
  const pedir = enVenta ? `<div class="ficha__pedir" data-solo="disponible">
<fieldset class="opciones"><legend>Cantidad</legend><div class="cantidad"><button type="button" data-paso="-1" aria-label="Quitar uno">−</button><label class="solo-lector" for="cantidad">Cantidad</label><input id="cantidad" name="cantidad" type="number" inputmode="numeric" min="1" max="${tope}" value="1"><button type="button" data-paso="1" aria-label="Agregar uno">+</button></div></fieldset>
<a class="boton boton--ancho" data-pedir href="${esc(wa(`Hola Rush Up, quiero pedir: ${p.nombre_completo} (${v?.tam || ''}). Sabor: ${v?.sabor || ''}. Cantidad: 1.`))}">${WA_SVG}Pedir por WhatsApp</a>
<button class="boton boton--linea boton--ancho" type="button" data-agregar hidden>${CARRO_SVG}Agregar a la canasta</button>
<p class="ficha__en-canasta" data-en-canasta role="status" hidden><span data-en-canasta-texto></span> <button class="enlace enlace--boton" type="button" data-abre-canasta>Ver canasta</button></p>
</div>` : '';
  const camino = abajo.length ? `<fieldset class="opciones opciones--camino"><legend>${abajo.length} ${abajo.length === 1 ? 'sabor más' : 'sabores más'}, en camino</legend>
<p class="opciones__ayuda">Elige uno y pide que te avisemos cuando llegue.</p>
<div class="chips">${abajo.map(x => chip(x, false, true)).join('')}</div>
</fieldset>` : '';
  return `<div><p class="producto__marca">${esc(p.marca)}</p><h1 class="titulo titulo--l">${esc(p.nombre)}</h1><p class="bajada suave ficha__corto">${esc(p.corto)} <span data-tamano-texto>${esc(v?.tam || '')}</span>.</p></div>
${precioHTML}
<p class="ficha__estado"><span class="${etiqueta[0]}" data-estado-etiqueta>${etiqueta[1]}</span></p>
${arriba.length ? `<fieldset class="opciones"><legend>Sabor</legend>
<div class="chips">${arriba.map((x, i) => chip(x, x === v || (!arriba.includes(v) && i === 0), enVenta)).join('')}</div>
</fieldset>` : ''}
<div class="ficha__compra" data-accion-principal>
${pedir}
<div class="ficha__avisar" data-solo="aviso">
<p><strong data-aviso-titulo>${aviso[0]}</strong> <span data-aviso-texto>${aviso[1]}</span></p>
<a class="boton boton--ancho" data-avisar href="${esc(wa(`Hola Rush Up, avísenme cuando ${aviso[3]} ${p.nombre_completo}${conSabor}.`))}">${WA_SVG}<span data-avisar-texto>${aviso[2]}</span></a>
</div>
</div>
${camino}
<p class="opciones__nota" data-sabor-nota hidden></p>
${GARANTIAS}`;
}
