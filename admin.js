// Rush Up · panel de administración. Todo se pinta con textContent: lo que viene de la base nunca se interpreta como HTML.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const din = n => n === null || n === undefined ? '—' : '$' + Number(n).toFixed(2).replace('.', ',');
  const fechaCorta = t => t ? new Date(t.replace(' ', 'T') + 'Z').toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  const ESTADOS_PEDIDO = { nuevo: 'Nuevo', confirmado: 'Confirmado (descuenta existencias)', entregado: 'Entregado', cancelado: 'Cancelado' };
  const OBJ = { musculo: 'Ganar músculo', definir: 'Definir', energia: 'Más energía', recuperacion: 'Recuperación' };
  const COLOR = { lila: 'Lila', naranja: 'Naranja', azul: 'Azul', verde: 'Verde' };
  let meta = null;

  // h('div', {class: 'x', onclick: f}, hijo1, 'texto', ...)
  function h(tag, attrs = {}, ...hijos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }

  async function api(ruta, opciones = {}) {
    const r = await fetch('/api/admin/' + ruta, { credentials: 'same-origin', ...opciones, headers: opciones.body instanceof Blob ? opciones.headers : { 'content-type': 'application/json', ...(opciones.headers || {}) } });
    if (r.status === 401) { location.href = '/cuenta?volver=admin'; throw new Error('Inicia sesión'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Algo falló. Intenta de nuevo.');
    return d;
  }
  const enviar = (ruta, metodo, datos) => api(ruta, { method: metodo, body: JSON.stringify(datos) });

  let tostada;
  function avisar(texto, malo = false) {
    tostada ??= document.body.appendChild(h('p', { class: 'panel-tostada', role: 'status', 'aria-live': 'polite' }));
    tostada.textContent = texto; tostada.classList.toggle('panel-tostada--mala', malo); tostada.classList.add('visible');
    clearTimeout(avisar.t); avisar.t = setTimeout(() => tostada.classList.remove('visible'), 3500);
  }
  const intentar = f => async (...a) => { try { await f(...a); } catch (e) { avisar(e.message, true); } };

  // Botón que pide un segundo toque para acciones que borran.
  function botonSeguro(texto, confirmar, accion, clase = 'boton boton--chico boton--linea panel-peligro') {
    const b = h('button', { type: 'button', class: clase }, texto);
    b.addEventListener('click', intentar(async () => {
      if (!('seguro' in b.dataset)) { b.dataset.seguro = ''; b.textContent = confirmar; setTimeout(() => { delete b.dataset.seguro; b.textContent = texto; }, 4000); return; }
      await accion();
    }));
    return b;
  }

  // ---------- Pestañas ----------
  const vistas = { productos: pintarProductos, pedidos: pintarPedidos, clientes: pintarClientes, admins: pintarAdmins, ajustes: pintarAjustes, actividad: pintarActividad };
  function ir(nombre) {
    for (const b of document.querySelectorAll('[data-pestana]')) b.setAttribute('aria-selected', String(b.dataset.pestana === nombre));
    const zona = $('[data-zona]');
    zona.replaceChildren(h('p', { class: 'panel-cargando' }, 'Cargando…'));
    history.replaceState(null, '', '#' + nombre);
    intentar(vistas[nombre])(zona);
  }

  async function arrancar() {
    meta = await api('resumen');
    $('[data-yo]').textContent = `${meta.yo.email}${meta.yo.dueno ? ' · dueño' : ''}`;
    $('[data-cifras]').replaceChildren(
      ...[['Productos', meta.productos], ['Unidades en existencia', meta.unidades], ['Pedidos nuevos', meta.pedidos_nuevos], ['Clientes', meta.clientes], ['Cuentas', meta.cuentas]]
        .map(([t, n]) => h('div', { class: 'panel-cifra' }, h('strong', {}, String(n)), h('span', {}, t))));
    for (const b of document.querySelectorAll('[data-pestana]')) b.addEventListener('click', () => ir(b.dataset.pestana));
    $('[data-salir]').addEventListener('click', async () => { await fetch('/api/salir', { method: 'POST', credentials: 'same-origin' }); location.href = '/'; });
    const inicio = location.hash.slice(1);
    ir(vistas[inicio] ? inicio : 'productos');
  }

  // ---------- Productos ----------
  async function pintarProductos(zona) {
    const lista = await api('productos');
    const filtro = h('input', { type: 'search', class: 'panel-buscar', placeholder: 'Buscar producto o marca', 'aria-label': 'Buscar producto' });
    const filas = lista.map(p => {
      const stock = p.variantes.filter(v => v.estado === 'disponible').reduce((s, v) => s + v.stock, 0);
      const estado = !p.visible ? ['Oculto', 'oculto'] : { disponible: ['Disponible', 'ok'], agotado: ['Agotado', 'agotado'], camino: ['En camino', 'camino'] }[p.estado];
      const fila = h('tr', { 'data-busca': `${p.marca} ${p.nombre} ${p.slug}`.toLowerCase() },
        h('td', {}, h('img', { class: 'panel-mini', src: '/' + (p.variantes[0]?.foto || 'marca/isotipo.svg'), alt: '', width: 40, height: 60, loading: 'lazy' })),
        h('td', {}, h('strong', {}, p.nombre), h('br'), h('small', {}, p.marca)),
        h('td', {}, p.categoria),
        h('td', { class: 'num' }, din(p.precio)),
        h('td', { class: 'num' }, String(stock)),
        h('td', {}, h('span', { class: `panel-estado panel-estado--${estado[1]}` }, estado[0])),
        h('td', {}, h('button', { type: 'button', class: 'boton boton--chico', onclick: () => editarProducto(p) }, 'Editar')));
      return fila;
    });
    filtro.addEventListener('input', () => { const q = filtro.value.trim().toLowerCase(); for (const f of filas) f.hidden = q && !f.dataset.busca.includes(q); });
    zona.replaceChildren(
      h('div', { class: 'panel-barra' }, filtro, h('button', { type: 'button', class: 'boton', onclick: () => editarProducto(null) }, '+ Nuevo producto')),
      h('div', { class: 'panel-tabla' }, h('table', {},
        h('thead', {}, h('tr', {}, ...['', 'Producto', 'Categoría', 'Precio', 'Existencias', 'Estado', ''].map(t => h('th', {}, t)))),
        h('tbody', {}, filas))),
      h('p', { class: 'panel-ayuda' }, 'Un producto sale como Disponible cuando tiene precio y algún sabor “a la venta” con existencias. Con todo en cero sale Agotado; los sabores “en camino” muestran el botón de avisar.'));
  }

  const opciones = (mapa, actual) => Object.entries(mapa).map(([v, t]) => h('option', { value: v, selected: v === actual || null }, t));

  function editarProducto(p) {
    const nuevo = !p;
    p ??= { marca: '', nombre: '', slug: '', corto: '', dato: '', descripcion: '', categoria: meta.categorias[0], objetivos: [], color: 'lila', precio: null, visible: 1, variantes: [] };
    const dialogo = h('dialog', { class: 'panel-dialogo' });
    const f = h('form', { class: 'formulario' },
      h('div', { class: 'formulario__doble' },
        h('label', { class: 'campo' }, h('span', {}, 'Marca'), h('input', { name: 'marca', value: p.marca, required: true, maxlength: 60 })),
        h('label', { class: 'campo' }, h('span', {}, 'Nombre del producto'), h('input', { name: 'nombre', value: p.nombre, required: true, maxlength: 100 }))),
      nuevo ? h('label', { class: 'campo' }, h('span', {}, 'Dirección de la página ', h('small', {}, 'solo minúsculas, números y guiones; no se puede cambiar después')),
        h('input', { name: 'slug', required: true, maxlength: 80, pattern: '[a-z0-9-]+', placeholder: 'por-ejemplo-whey-2-lb' })) : h('p', { class: 'panel-ayuda' }, 'Página: ', h('a', { href: `/${p.slug}.html`, target: '_blank', rel: 'noopener', class: 'enlace' }, `${p.slug}.html`)),
      h('div', { class: 'formulario__doble' },
        h('label', { class: 'campo' }, h('span', {}, 'Precio en dólares'), h('input', { name: 'precio', value: p.precio ?? '', inputmode: 'decimal', placeholder: 'Vacío = sin precio todavía' })),
        h('label', { class: 'campo' }, h('span', {}, 'Categoría'), h('select', { name: 'categoria' }, opciones(Object.fromEntries(meta.categorias.map(c => [c, c])), p.categoria))),
        h('label', { class: 'campo' }, h('span', {}, 'Color de fondo'), h('select', { name: 'color' }, opciones(COLOR, p.color)))),
      h('fieldset', { class: 'panel-grupo' }, h('legend', {}, 'Objetivos (filtros del catálogo y asesor)'),
        ...Object.entries(OBJ).map(([v, t]) => h('label', { class: 'casilla' }, h('input', { type: 'checkbox', name: 'objetivos', value: v, checked: p.objetivos.includes(v) }), t))),
      h('label', { class: 'campo' }, h('span', {}, 'Frase corta de la ficha'), h('input', { name: 'corto', value: p.corto, maxlength: 160, placeholder: 'Proteína aislada e hidrolizada.' })),
      h('label', { class: 'campo' }, h('span', {}, 'Texto de la tarjeta del catálogo'), h('input', { name: 'dato', value: p.dato, maxlength: 220 })),
      (nuevo || !p.pagina_propia) ? h('label', { class: 'campo' }, h('span', {}, 'Descripción larga ', h('small', {}, 'opcional; sale en la página del producto')), h('textarea', { name: 'descripcion', maxlength: 4000 }, p.descripcion || '')) : null,
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', name: 'visible', checked: !!p.visible }), 'Visible en la tienda'),
      h('div', { class: 'panel-acciones' },
        h('button', { type: 'submit', class: 'boton' }, nuevo ? 'Crear producto' : 'Guardar cambios'),
        h('button', { type: 'button', class: 'boton boton--linea', onclick: () => dialogo.close() }, 'Cerrar'),
        nuevo ? null : botonSeguro('Borrar producto', 'Toca otra vez para borrar', async () => {
          const r = await api(`productos/${p.id}`, { method: 'DELETE' });
          avisar(r.oculto ? 'Tenía pedidos: lo ocultamos en vez de borrarlo.' : 'Producto borrado.');
          dialogo.close(); ir('productos');
        })));
    f.addEventListener('submit', intentar(async e => {
      e.preventDefault();
      const el = f.elements;
      const datos = { marca: el.marca.value, nombre: el.nombre.value, precio: el.precio.value.trim() === '' ? null : el.precio.value.trim(), categoria: el.categoria.value, color: el.color.value,
        objetivos: [...f.querySelectorAll('input[name="objetivos"]:checked')].map(x => x.value), corto: el.corto.value, dato: el.dato.value, visible: el.visible.checked };
      if (el.descripcion) datos.descripcion = el.descripcion.value;
      if (nuevo) {
        datos.slug = el.slug.value.trim();
        const r = await enviar('productos', 'POST', datos);
        avisar('Producto creado. Ahora agrégale sus sabores y existencias.');
        dialogo.close();
        const lista = await api('productos');
        editarProducto(lista.find(x => x.id === r.id));
        return;
      }
      await enviar(`productos/${p.id}`, 'PUT', datos);
      avisar('Cambios guardados.');
    }));

    const cuerpo = [h('h2', { class: 'titulo titulo--m' }, nuevo ? 'Nuevo producto' : `${p.marca} ${p.nombre}`), f];
    if (!nuevo) cuerpo.push(seccionVariantes(p));
    dialogo.append(...cuerpo);
    dialogo.addEventListener('close', () => { dialogo.remove(); if (!nuevo) ir('productos'); });
    document.body.append(dialogo);
    dialogo.showModal();
  }

  function seccionVariantes(p) {
    const lista = h('div', { class: 'panel-variantes' });
    const pintar = vs => lista.replaceChildren(...vs.map(v => filaVariante(p, v)), filaVariante(p, null));
    pintar(p.variantes);
    return h('section', { class: 'panel-seccion' },
      h('h3', { class: 'titulo titulo--s' }, 'Sabores, presentaciones y existencias'),
      h('p', { class: 'panel-ayuda' }, '“A la venta” con existencias en 0 sale como agotado. “En camino” muestra el botón de avisar y no se puede pedir. Las existencias bajan solas al confirmar un pedido.'),
      lista);
  }

  function filaVariante(p, v) {
    const nueva = !v;
    v ??= { sabor: '', tam: '', gramos: '', porciones: '', estado: 'disponible', stock: 0, foto: '' };
    const foto = h('img', { class: 'panel-mini', src: '/' + (v.foto || 'marca/isotipo.svg'), alt: '', width: 40, height: 60 });
    const campoFoto = h('input', { type: 'hidden', name: 'foto', value: v.foto || '' });
    const archivo = h('input', { type: 'file', accept: 'image/webp,image/png,image/jpeg', class: 'solo-lector', 'aria-label': 'Subir foto' });
    archivo.addEventListener('change', intentar(async () => {
      const a = archivo.files[0]; if (!a) return;
      if (a.size > 2 * 1024 * 1024) throw new Error('La foto pesa más de 2 MB');
      const r = await api('fotos', { method: 'POST', body: a, headers: { 'content-type': a.type } });
      campoFoto.value = r.foto; foto.src = '/' + r.foto;
      avisar('Foto subida. Toca “Guardar” en esa fila.');
    }));
    const stock = h('input', { name: 'stock', type: 'number', min: 0, step: 1, value: v.stock, inputmode: 'numeric', class: 'panel-stock' });
    const paso = d => () => { stock.value = Math.max(0, (parseInt(stock.value, 10) || 0) + d); };
    const f = h('form', { class: `panel-variante${nueva ? ' panel-variante--nueva' : ''}` },
      h('label', { class: 'panel-foto', title: 'Cambiar foto' }, foto, archivo, h('span', {}, 'Foto')), campoFoto,
      h('label', { class: 'campo' }, h('span', {}, nueva ? 'Nuevo sabor o presentación' : 'Sabor'), h('input', { name: 'sabor', value: v.sabor, required: true, maxlength: 60 })),
      h('label', { class: 'campo' }, h('span', {}, 'Tamaño'), h('input', { name: 'tam', value: v.tam, maxlength: 60, placeholder: '1,5 lb (682 g)' })),
      h('label', { class: 'campo' }, h('span', {}, 'Porciones'), h('input', { name: 'porciones', value: v.porciones ?? '', inputmode: 'numeric', maxlength: 4 })),
      h('label', { class: 'campo' }, h('span', {}, 'Estado'), h('select', { name: 'estado' }, opciones({ disponible: 'A la venta', camino: 'En camino' }, v.estado))),
      h('div', { class: 'campo' }, h('span', {}, 'Existencias'), h('div', { class: 'panel-pasos' },
        h('button', { type: 'button', class: 'panel-paso', onclick: paso(-1), 'aria-label': 'Una menos' }, '−'), stock, h('button', { type: 'button', class: 'panel-paso', onclick: paso(1), 'aria-label': 'Una más' }, '+'))),
      h('div', { class: 'panel-acciones' },
        h('button', { type: 'submit', class: 'boton boton--chico' }, nueva ? 'Agregar' : 'Guardar'),
        nueva ? null : botonSeguro('Quitar', 'Toca otra vez', async () => { await api(`variantes/${v.id}`, { method: 'DELETE' }); avisar('Sabor quitado.'); f.remove(); })));
    f.addEventListener('submit', intentar(async e => {
      e.preventDefault();
      const el = f.elements;
      const datos = { sabor: el.sabor.value, tam: el.tam.value, gramos: (el.tam.value.match(/\(([^)]+)\)/) || [, el.tam.value])[1], porciones: el.porciones.value.trim() || null, estado: el.estado.value, stock: parseInt(el.stock.value, 10), foto: el.foto.value };
      if (!Number.isInteger(datos.stock) || datos.stock < 0) throw new Error('Las existencias tienen que ser 0 o más');
      if (nueva) {
        const r = await enviar('variantes', 'POST', { ...datos, producto_id: p.id });
        avisar('Sabor agregado.');
        v = { ...datos, id: r.id };
        f.replaceWith(filaVariante(p, v), filaVariante(p, null));
      } else {
        await enviar(`variantes/${v.id}`, 'PUT', datos);
        avisar('Guardado.');
      }
    }));
    return f;
  }

  // ---------- Pedidos ----------
  async function pintarPedidos(zona) {
    const lista = await api('pedidos');
    if (!lista.length) { zona.replaceChildren(h('p', { class: 'panel-vacio' }, 'Todavía no hay pedidos. Cuando alguien pida desde la tienda, sale aquí antes de abrir WhatsApp.')); return; }
    zona.replaceChildren(
      h('p', { class: 'panel-ayuda' }, 'Al pasar un pedido a “Confirmado” se descuentan las existencias. Si después lo cancelas, vuelven.'),
      h('div', { class: 'panel-tabla' }, h('table', {},
        h('thead', {}, h('tr', {}, ...['Pedido', 'Fecha', 'Cliente', 'Productos', 'Total', 'Estado'].map(t => h('th', {}, t)))),
        h('tbody', {}, lista.map(p => {
          const sel = h('select', { 'aria-label': `Estado de ${p.codigo}` }, opciones(ESTADOS_PEDIDO, p.estado));
          sel.addEventListener('change', intentar(async () => {
            try { await enviar(`pedidos/${p.id}`, 'PUT', { estado: sel.value }); avisar(`${p.codigo}: ${ESTADOS_PEDIDO[sel.value]}`); p.estado = sel.value; }
            catch (e) { sel.value = p.estado; throw e; }
          }));
          return h('tr', {},
            h('td', {}, h('strong', {}, p.codigo)), h('td', {}, fechaCorta(p.creado)),
            h('td', {}, `${p.nombre} ${p.apellido}`, h('br'), h('a', { class: 'enlace', href: `https://wa.me/${p.telefono}`, target: '_blank', rel: 'noopener' }, '+' + p.telefono)),
            h('td', {}, p.detalle || '', p.nota ? h('small', { class: 'panel-nota' }, 'Nota: ' + p.nota) : null),
            h('td', { class: 'num' }, din(p.total)), h('td', {}, sel));
        })))));
  }

  // ---------- Clientes ----------
  const edad = f => { if (!f) return ''; const n = new Date(f + 'T00:00:00'), h0 = new Date(); let a = h0.getFullYear() - n.getFullYear(); if (h0 < new Date(h0.getFullYear(), n.getMonth(), n.getDate())) a--; return String(a); };
  const SEXO = { mujer: 'Mujer', hombre: 'Hombre', otro: 'Otro' };
  async function pintarClientes(zona) {
    const lista = await api('clientes');
    const exportar = () => {
      const cab = ['Nombre', 'Apellido', 'Teléfono', 'Sexo', 'Fecha de nacimiento', 'Edad', 'Correo', 'Con cuenta', 'Pedidos', 'Comprado (USD)', 'Último pedido'];
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const filas = lista.map(c => [c.nombre, c.apellido, '+' + c.telefono, SEXO[c.sexo] || '', c.fecha_nacimiento || '', edad(c.fecha_nacimiento), c.email || '', c.con_cuenta ? 'Sí' : 'No', c.pedidos, c.comprado, c.ultimo || '']);
      const csv = '\ufeff' + [cab, ...filas].map(f => f.map(esc).join(',')).join('\r\n');
      const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `rushup-clientes-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    if (!lista.length) { zona.replaceChildren(h('p', { class: 'panel-vacio' }, 'Todavía no hay clientes. Se guardan solos cuando alguien pide desde la tienda o completa su cuenta.')); return; }
    zona.replaceChildren(
      h('div', { class: 'panel-barra' }, h('p', { class: 'panel-ayuda' }, `${lista.length} clientes. Datos personales: úsalos solo para atender pedidos.`), h('button', { type: 'button', class: 'boton boton--linea', onclick: exportar }, 'Descargar en Excel (CSV)')),
      h('div', { class: 'panel-tabla' }, h('table', {},
        h('thead', {}, h('tr', {}, ...['Cliente', 'Teléfono', 'Sexo', 'Edad', 'Correo', 'Pedidos', 'Comprado', 'Último'].map(t => h('th', {}, t)))),
        h('tbody', {}, lista.map(c => h('tr', {},
          h('td', {}, h('strong', {}, `${c.nombre} ${c.apellido}`), c.con_cuenta ? h('small', { class: 'panel-estado panel-estado--ok' }, 'cuenta') : null),
          h('td', {}, h('a', { class: 'enlace', href: `https://wa.me/${c.telefono}`, target: '_blank', rel: 'noopener' }, '+' + c.telefono)),
          h('td', {}, SEXO[c.sexo] || '—'), h('td', { class: 'num' }, edad(c.fecha_nacimiento) || '—'), h('td', {}, c.email || '—'),
          h('td', { class: 'num' }, String(c.pedidos)), h('td', { class: 'num' }, din(c.comprado)), h('td', {}, fechaCorta(c.ultimo))))))));
  }

  // ---------- Administradores ----------
  async function pintarAdmins(zona) {
    const lista = await api('admins');
    const partes = [
      h('p', { class: 'panel-ayuda' }, 'Quien esté en esta lista entra al panel al iniciar sesión con Google con ese correo. Si todavía no tiene cuenta, el acceso le queda listo para cuando entre por primera vez.'),
      h('ul', { class: 'panel-lista' }, lista.map(a => h('li', {},
        h('div', {}, h('strong', {}, a.email), a.dueno ? h('span', { class: 'panel-estado panel-estado--ok' }, 'dueño') : null, h('br'),
          h('small', {}, a.ultimo_acceso ? `${a.nombre || ''} ${a.apellido || ''} · último acceso ${fechaCorta(a.ultimo_acceso)}` : 'Todavía no ha entrado')),
        meta.yo.dueno && !a.dueno ? botonSeguro('Quitar acceso', 'Toca otra vez para quitar', async () => { await api(`admins/${encodeURIComponent(a.email)}`, { method: 'DELETE' }); avisar('Acceso quitado.'); ir('admins'); }) : null))),
    ];
    if (meta.yo.dueno) {
      const f = h('form', { class: 'formulario panel-agregar' },
        h('label', { class: 'campo' }, h('span', {}, 'Dar acceso de administrador a un correo de Google'), h('input', { name: 'email', type: 'email', required: true, placeholder: 'correo@gmail.com', autocomplete: 'off' })),
        h('button', { type: 'submit', class: 'boton' }, 'Dar acceso'));
      f.addEventListener('submit', intentar(async e => { e.preventDefault(); await enviar('admins', 'POST', { email: f.elements.email.value }); avisar('Listo: ese correo ya es administrador.'); ir('admins'); }));
      partes.push(f);
    } else partes.push(h('p', { class: 'panel-ayuda' }, 'Solo los dueños pueden dar o quitar el acceso.'));
    zona.replaceChildren(...partes);
  }

  // ---------- Ajustes ----------
  async function pintarAjustes(zona) {
    const a = await api('ajustes');
    const f = h('form', { class: 'formulario panel-agregar' },
      h('label', { class: 'campo' }, h('span', {}, 'Número de WhatsApp de la tienda ', h('small', {}, 'con código de país, sin + ni espacios')), h('input', { name: 'whatsapp', value: a.whatsapp || '', inputmode: 'tel', disabled: !meta.yo.dueno })),
      a.whatsapp === '580000000000' ? h('p', { class: 'formulario__error' }, 'Todavía es el número de prueba. Pon el real para que los pedidos te lleguen.') : null,
      meta.yo.dueno ? h('button', { type: 'submit', class: 'boton' }, 'Guardar') : h('p', { class: 'panel-ayuda' }, 'Solo los dueños cambian los ajustes.'));
    f.addEventListener('submit', intentar(async e => { e.preventDefault(); await enviar('ajustes', 'PUT', { whatsapp: f.elements.whatsapp.value }); avisar('Número guardado: todos los botones de WhatsApp ya usan este.'); ir('ajustes'); }));
    zona.replaceChildren(f);
  }

  // ---------- Actividad ----------
  async function pintarActividad(zona) {
    const lista = await api('auditoria');
    zona.replaceChildren(
      h('p', { class: 'panel-ayuda' }, 'Todo lo que se cambia desde el panel queda anotado aquí, con quién y cuándo.'),
      h('ul', { class: 'panel-lista panel-lista--compacta' }, lista.map(x => h('li', {}, h('span', {}, h('strong', {}, x.accion), ` · ${x.email}`), h('small', {}, `${fechaCorta(x.creado)} · ${x.detalle}`)))));
  }

  arrancar().catch(e => { $('[data-zona]').replaceChildren(h('p', { class: 'formulario__error' }, e.message)); });
})();
