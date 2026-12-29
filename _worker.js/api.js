// API de la tienda. Todo lo que cambia datos exige que la petición venga de la propia tienda (Origin) y,
// en /api/admin, una sesión de un correo que esté en la tabla de administradores.
import { json, fallo, leerJSON, texto, entero, precio, telefono, fecha, slugValido, SEXOS, COLORES, aleatorio } from './util.js';
import { verificarGoogle, nuevoNonce, leerNonce, borrarNonce, crearSesion, cerrarSesion, sesionActual } from './auth.js';
import { cargarCatalogo, preparar } from './catalogo.js';
import { ajustes } from './paginas.js';

const CATEGORIAS = ['Proteínas', 'Creatinas', 'Pre-entrenos', 'Aminoácidos', 'Control de peso', 'Vitaminas', 'Accesorios', 'Otros'];
const OBJETIVOS = ['musculo', 'definir', 'energia', 'recuperacion'];
const ESTADOS_PEDIDO = ['nuevo', 'confirmado', 'entregado', 'cancelado'];
const FOTO_MAX = 2 * 1024 * 1024;

const anotar = (env, email, accion, detalle) =>
  env.DB.prepare('INSERT INTO auditoria (email, accion, detalle) VALUES (?, ?, ?)').bind(email, accion, JSON.stringify(detalle).slice(0, 2000)).run();

export async function api(request, env, url) {
  const ruta = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  const metodo = request.method;

  // Defensa contra peticiones cruzadas: lo que escribe tiene que venir de esta misma tienda.
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    const origen = request.headers.get('origin');
    if (!origen || origen !== url.origin) return fallo(403, 'Origen no permitido');
  }

  const sesion = await sesionActual(env, request);

  // ---------- Público ----------
  if (ruta === 'sesion' && metodo === 'GET') {
    return json({
      usuario: sesion ? sesion.usuario : null,
      admin: sesion?.admin ? { dueno: sesion.admin.dueno } : null,
      google: env.GOOGLE_CLIENT_ID || null,
    });
  }

  if (ruta === 'nonce' && metodo === 'GET') {
    const { nonce, cookie } = nuevoNonce();
    return json({ nonce }, 200, { 'set-cookie': cookie });
  }

  if (ruta === 'entrar' && metodo === 'POST') {
    if (!env.GOOGLE_CLIENT_ID) return fallo(503, 'El inicio de sesión todavía no está configurado');
    const cuerpo = await leerJSON(request, 8192);
    let datos;
    try { datos = await verificarGoogle(cuerpo?.credential, env.GOOGLE_CLIENT_ID, leerNonce(request)); }
    catch (e) { console.warn('entrar con Google:', e.message); return fallo(401, 'No pudimos confirmar tu cuenta de Google. Intenta de nuevo.'); }
    const email = datos.email.toLowerCase();
    const foto = typeof datos.picture === 'string' && datos.picture.startsWith('https://') ? datos.picture.slice(0, 500) : '';
    let u = await env.DB.prepare('SELECT id, google_sub FROM usuarios WHERE google_sub = ? OR email = ?').bind(datos.sub, email).first();
    if (u && u.google_sub !== datos.sub) return fallo(409, 'Ese correo ya está unido a otra cuenta de Google.');
    if (u) {
      await env.DB.prepare(`UPDATE usuarios SET email = ?, foto = ?, ultimo_acceso = datetime('now') WHERE id = ?`).bind(email, foto, u.id).run();
    } else {
      u = await env.DB.prepare(`INSERT INTO usuarios (email, google_sub, nombre, apellido, foto) VALUES (?, ?, ?, ?, ?) RETURNING id`)
        .bind(email, datos.sub, (datos.given_name || '').slice(0, 60), (datos.family_name || '').slice(0, 60), foto).first();
    }
    const cookie = await crearSesion(env, u.id);
    const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    h.append('set-cookie', cookie); h.append('set-cookie', borrarNonce);
    const admin = await env.DB.prepare('SELECT dueno FROM admins WHERE email = ?').bind(email).first();
    return new Response(JSON.stringify({ ok: true, admin: !!admin }), { headers: h });
  }

  if (ruta === 'salir' && metodo === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': await cerrarSesion(env, request) });
  }

  if (ruta === 'catalogo' && metodo === 'GET') {
    const cat = await cargarCatalogo(env);
    return json(cat.map(p => ({
      slug: p.slug, marca: p.marca, nombre: p.nombre, precio: p.precio, estado: p.estado, color: p.color,
      variantes: p.variantes.map(v => ({ sabor: v.sabor, tam: v.tam, foto: v.foto, estado: v.estadoFinal, tope: v.estadoFinal === 'disponible' ? Math.min(12, v.stock) : 0 })),
    })));
  }

  if (ruta === 'pedidos' && metodo === 'POST') return crearPedido(request, env, sesion);

  // ---------- Cliente con sesión ----------
  if (ruta === 'perfil') {
    if (!sesion) return fallo(401, 'Inicia sesión');
    if (metodo === 'PUT') {
      // Todo es opcional y llega por partes: solo se toca lo que viene en la petición.
      const b = await leerJSON(request);
      if (!b || typeof b !== 'object' || Array.isArray(b)) return fallo(400, 'Datos inválidos');
      const n = {};
      if ('nombre' in b) { n.nombre = texto(b.nombre, 60); if (n.nombre === null) return fallo(400, 'Revisa tu nombre'); }
      if ('apellido' in b) { n.apellido = texto(b.apellido, 60); if (n.apellido === null) return fallo(400, 'Revisa tu apellido'); }
      if ('telefono' in b) { n.telefono = b.telefono ? telefono(b.telefono) : ''; if (n.telefono === null) return fallo(400, 'Revisa el teléfono: solo números, con código de área (por ejemplo 0414 1234567)'); }
      if ('sexo' in b) { n.sexo = b.sexo || null; if (n.sexo && !SEXOS.includes(n.sexo)) return fallo(400, 'Elige una de las opciones'); }
      if ('fecha_nacimiento' in b) { const nac = fecha(b.fecha_nacimiento); if (!nac.ok) return fallo(400, 'Revisa la fecha de nacimiento'); n.fecha_nacimiento = nac.valor; }
      if ('objetivo' in b) { n.objetivo = b.objetivo || ''; if (n.objetivo && !OBJETIVOS.includes(n.objetivo)) return fallo(400, 'Elige una de las opciones'); }
      if ('entrega' in b) { n.entrega = texto(b.entrega, 200); if (n.entrega === null) return fallo(400, 'La dirección es muy larga'); }
      if ('listo' in b) n.listo = b.listo ? 1 : 0;
      const campos = Object.keys(n);
      if (!campos.length) return fallo(400, 'No hay nada que guardar');
      await env.DB.prepare(`UPDATE usuarios SET ${campos.map(c => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...campos.map(c => n[c]), sesion.usuario.id).run();
      const u = { ...sesion.usuario, ...n };
      if (u.telefono && u.nombre && campos.some(c => c !== 'listo')) await guardarCliente(env, { ...u, usuario_id: u.id });
      return json({ ok: true, usuario: u });
    }
    if (metodo === 'DELETE') {
      // Borra la cuenta. Los pedidos quedan registrados para la tienda, sin el enlace a la cuenta.
      await env.DB.batch([
        env.DB.prepare('UPDATE clientes SET usuario_id = NULL, email = NULL WHERE usuario_id = ?').bind(sesion.usuario.id),
        env.DB.prepare('DELETE FROM usuarios WHERE id = ?').bind(sesion.usuario.id),
      ]);
      return json({ ok: true }, 200, { 'set-cookie': await cerrarSesion(env, request) });
    }
  }

  if (ruta === 'mis-pedidos' && metodo === 'GET') {
    if (!sesion) return fallo(401, 'Inicia sesión');
    const { results } = await env.DB.prepare(
      `SELECT p.codigo, p.estado, p.total, p.creado, (SELECT group_concat(cantidad || ' x ' || producto || ', ' || sabor, '; ') FROM pedido_items WHERE pedido_id = p.id) AS detalle
       FROM pedidos p WHERE p.usuario_id = ? ORDER BY p.id DESC LIMIT 50`).bind(sesion.usuario.id).all();
    return json(results);
  }

  // ---------- Administración ----------
  if (ruta.startsWith('admin/')) {
    if (!sesion) return fallo(401, 'Inicia sesión');
    if (!sesion.admin) return fallo(403, 'Esta cuenta no es administradora');
    return admin(request, env, ruta.slice(6), metodo, sesion);
  }

  return fallo(404, 'No existe');
}

async function guardarCliente(env, c) {
  return env.DB.prepare(
    `INSERT INTO clientes (telefono, nombre, apellido, sexo, fecha_nacimiento, email, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(telefono) DO UPDATE SET nombre = excluded.nombre, apellido = excluded.apellido,
       sexo = COALESCE(excluded.sexo, clientes.sexo), fecha_nacimiento = COALESCE(excluded.fecha_nacimiento, clientes.fecha_nacimiento),
       email = COALESCE(excluded.email, clientes.email), usuario_id = COALESCE(excluded.usuario_id, clientes.usuario_id), actualizado = datetime('now')
     RETURNING id`
  ).bind(c.telefono, c.nombre, c.apellido, c.sexo ?? null, c.fecha_nacimiento ?? null, c.email ?? null, c.usuario_id ?? null).first();
}

// El pedido se guarda antes de abrir WhatsApp. Precios y existencias se toman de la base, nunca del navegador.
async function crearPedido(request, env, sesion) {
  const b = await leerJSON(request, 16 * 1024);
  if (!b || !Array.isArray(b.items) || !b.items.length || b.items.length > 20) return fallo(400, 'El pedido está vacío');
  const c = b.cliente || {};
  const nombre = texto(c.nombre, 60, { obligatorio: true }), apellido = texto(c.apellido, 60, { obligatorio: true });
  const tel = telefono(c.telefono || '');
  const sexo = c.sexo ? (SEXOS.includes(c.sexo) ? c.sexo : undefined) : null;
  const nac = fecha(c.fecha_nacimiento);
  const nota = texto(b.nota, 300);
  if (!nombre || !apellido) return fallo(400, 'Escribe tu nombre y tu apellido');
  if (!tel) return fallo(400, 'Revisa el teléfono: solo números, con código de área (por ejemplo 0414 1234567)');
  if (sexo === undefined || !nac.ok || nota === null) return fallo(400, 'Revisa tus datos');

  // Freno a pedidos en ráfaga desde el mismo teléfono.
  const recientes = await env.DB.prepare(`SELECT count(*) n FROM pedidos p JOIN clientes c ON c.id = p.cliente_id WHERE c.telefono = ? AND p.creado > datetime('now', '-1 hour')`).bind(tel).first();
  if (recientes.n >= 5) return fallo(429, 'Ya recibimos varios pedidos de este número. Escríbenos por WhatsApp y lo vemos.');

  const cat = await cargarCatalogo(env);
  const porSlug = new Map(cat.map(p => [p.slug, p]));
  const lineas = [];
  for (const it of b.items) {
    const p = porSlug.get(it?.slug);
    const v = p?.variantes.find(x => x.sabor === it?.sabor);
    const n = entero(it?.n, 1, 12);
    if (!p || !v || !n) return fallo(409, 'Algo de tu canasta ya no está en el catálogo. Revísala y vuelve a intentar.');
    if (v.estadoFinal !== 'disponible') return fallo(409, `${p.nombre_completo} (${v.sabor}) ${v.estadoFinal === 'camino' ? 'todavía no ha llegado' : 'se agotó'}. Quítalo de la canasta para seguir.`);
    const ya = lineas.filter(l => l.v.id === v.id).reduce((s, l) => s + l.n, 0);
    if (ya + n > v.stock) return fallo(409, `De ${p.nombre_completo} (${v.sabor}) nos quedan ${v.stock}.`);
    lineas.push({ p, v, n });
  }
  const total = Math.round(lineas.reduce((s, l) => s + l.p.precio * l.n, 0) * 100) / 100;

  const cliente = await guardarCliente(env, { telefono: tel, nombre, apellido, sexo, fecha_nacimiento: nac.valor, email: sesion?.usuario.email, usuario_id: sesion?.usuario.id });
  const temporal = 'T-' + aleatorio(9);
  const pedido = await env.DB.prepare('INSERT INTO pedidos (codigo, cliente_id, usuario_id, total, nota) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(temporal, cliente.id, sesion?.usuario.id ?? null, total, nota).first();
  const codigo = 'RU-' + String(pedido.id).padStart(6, '0');
  await env.DB.batch([
    env.DB.prepare('UPDATE pedidos SET codigo = ? WHERE id = ?').bind(codigo, pedido.id),
    ...lineas.map(l => env.DB.prepare('INSERT INTO pedido_items (pedido_id, variante_id, producto, sabor, tam, precio, cantidad) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(pedido.id, l.v.id, l.p.nombre_completo, l.v.sabor, l.v.tam, l.p.precio, l.n)),
    env.DB.prepare(`INSERT INTO pedido_historial (pedido_id, de, a, por) VALUES (?, NULL, 'nuevo', 'cliente')`).bind(pedido.id),
  ]);

  const din = n => '$' + n.toFixed(2).replace('.', ',');
  const mensaje = [`Hola Rush Up, quiero hacer el pedido ${codigo}:`,
    ...lineas.map(l => `- ${l.n} x ${l.p.nombre_completo}, ${l.v.sabor} (${l.v.tam}): ${din(l.n * l.p.precio)}`),
    `Total: ${din(total)}`, `A nombre de ${nombre} ${apellido}.`, nota ? `Nota: ${nota}` : ''].filter(Boolean).join('\n');
  const conf = await ajustes(env);
  return json({ codigo, total, whatsapp: `https://wa.me/${conf.whatsapp || '584162255639'}?text=${encodeURIComponent(mensaje)}` }, 201);
}

// ---------- Panel ----------
function leerProducto(b, parcial) {
  const out = {};
  const campos = { marca: 60, nombre: 100, corto: 160, dato: 220, descripcion: 4000 };
  for (const [k, max] of Object.entries(campos)) {
    if (b[k] === undefined && parcial) continue;
    const v = texto(b[k], max, { obligatorio: k === 'marca' || k === 'nombre' });
    if (v === null) return { error: `Revisa el campo ${k}` };
    out[k] = v;
  }
  if (b.categoria !== undefined || !parcial) {
    if (!CATEGORIAS.includes(b.categoria)) return { error: 'Elige una categoría' };
    out.categoria = b.categoria;
  }
  if (b.objetivos !== undefined || !parcial) {
    const o = Array.isArray(b.objetivos) ? b.objetivos : [];
    if (o.some(x => !OBJETIVOS.includes(x))) return { error: 'Objetivo inválido' };
    out.objetivos = [...new Set(o)].join(' ');
  }
  if (b.color !== undefined || !parcial) {
    if (!COLORES.includes(b.color)) return { error: 'Color inválido' };
    out.color = b.color;
  }
  if (b.precio !== undefined || !parcial) {
    const pr = precio(b.precio);
    if (!pr.ok) return { error: 'Precio inválido' };
    out.precio = pr.valor;
  }
  if (b.orden !== undefined) {
    const o = entero(b.orden, 0, 9999);
    if (o === null) return { error: 'Orden inválido' };
    out.orden = o;
  }
  if (b.visible !== undefined) out.visible = b.visible ? 1 : 0;
  return { datos: out };
}

function leerVariante(b, parcial) {
  const out = {};
  for (const [k, max, ob] of [['sabor', 60, true], ['tam', 60, false], ['gramos', 30, false]]) {
    if (b[k] === undefined && parcial) continue;
    const v = texto(b[k], max, { obligatorio: ob });
    if (v === null) return { error: k === 'sabor' ? 'Escribe el sabor o la presentación' : `Revisa el campo ${k}` };
    out[k] = v;
  }
  if (b.porciones !== undefined || !parcial) {
    if (b.porciones === null || b.porciones === '') out.porciones = null;
    else { const n = entero(b.porciones, 1, 1000); if (n === null) return { error: 'Porciones inválidas' }; out.porciones = n; }
  }
  if (b.stock !== undefined || !parcial) {
    const n = entero(b.stock ?? 0, 0, 100000);
    if (n === null) return { error: 'Las existencias tienen que ser un número entero, 0 o más' };
    out.stock = n;
  }
  if (b.estado !== undefined || !parcial) {
    if (!['disponible', 'camino'].includes(b.estado)) return { error: 'Estado inválido' };
    out.estado = b.estado;
  }
  if (b.foto !== undefined) {
    if (typeof b.foto !== 'string' || !/^(marca\/[\w.-]+\.(webp|png|jpe?g|svg)|fotos\/[\w-]+)?$/.test(b.foto)) return { error: 'Foto inválida' };
    out.foto = b.foto;
  }
  if (b.orden !== undefined) {
    const o = entero(b.orden, 0, 999);
    if (o === null) return { error: 'Orden inválido' };
    out.orden = o;
  }
  return { datos: out };
}

const actualizar = (tabla, id, datos) => {
  const k = Object.keys(datos);
  return { sql: `UPDATE ${tabla} SET ${k.map(c => `${c} = ?`).join(', ')}, actualizado = datetime('now') WHERE id = ?`, valores: [...k.map(c => datos[c]), id] };
};

async function admin(request, env, ruta, metodo, sesion) {
  const yo = sesion.usuario.email;
  const partes = ruta.split('/');
  const id = partes[1] !== undefined ? Number(partes[1]) : null;
  if (partes[1] !== undefined && partes[0] !== 'admins' && !Number.isInteger(id)) return fallo(400, 'Id inválido');

  if (ruta === 'resumen' && metodo === 'GET') {
    const r = await env.DB.prepare(`SELECT
      (SELECT count(*) FROM productos) productos, (SELECT count(*) FROM productos WHERE visible = 0) ocultos,
      (SELECT coalesce(sum(stock), 0) FROM variantes WHERE estado = 'disponible') unidades,
      (SELECT count(*) FROM clientes) clientes, (SELECT count(*) FROM usuarios) cuentas,
      (SELECT count(*) FROM pedidos WHERE estado = 'nuevo') pedidos_nuevos`).first();
    return json({ ...r, yo: { email: yo, dueno: sesion.admin.dueno }, categorias: CATEGORIAS, objetivos: OBJETIVOS, colores: COLORES });
  }

  // Productos
  if (partes[0] === 'productos') {
    if (metodo === 'GET' && id === null) {
      const cat = await cargarCatalogo(env, { todos: true });
      return json(cat.map(p => ({ ...p, objetivos: p.objetivos ? p.objetivos.split(' ') : [], variantes: p.variantes.map(({ estadoFinal, ...v }) => ({ ...v, estadoFinal })), venta: undefined, camino: undefined, hay: undefined, principal: undefined })));
    }
    if (metodo === 'POST' && id === null) {
      const b = await leerJSON(request);
      if (!b) return fallo(400, 'Datos inválidos');
      const slug = typeof b.slug === 'string' ? b.slug.trim().toLowerCase() : '';
      if (!slugValido(slug)) return fallo(400, 'La dirección solo puede tener letras minúsculas, números y guiones');
      const r = leerProducto(b, false);
      if (r.error) return fallo(400, r.error);
      const d = { ...r.datos, nombre_completo: `${r.datos.marca} ${r.datos.nombre}` };
      try {
        const k = Object.keys(d);
        const nuevo = await env.DB.prepare(`INSERT INTO productos (slug, ${k.join(', ')}, orden) VALUES (?, ${k.map(() => '?').join(', ')}, (SELECT coalesce(max(orden), 0) + 1 FROM productos)) RETURNING id`)
          .bind(slug, ...k.map(c => d[c])).first();
        await anotar(env, yo, 'crear producto', { slug });
        return json({ id: nuevo.id }, 201);
      } catch (e) {
        if (String(e).includes('UNIQUE')) return fallo(409, 'Ya hay un producto con esa dirección');
        throw e;
      }
    }
    if (metodo === 'PUT' && id !== null) {
      const b = await leerJSON(request);
      if (!b) return fallo(400, 'Datos inválidos');
      const r = leerProducto(b, true);
      if (r.error) return fallo(400, r.error);
      const actual = await env.DB.prepare('SELECT marca, nombre FROM productos WHERE id = ?').bind(id).first();
      if (!actual) return fallo(404, 'No existe');
      const d = r.datos;
      if (d.marca !== undefined || d.nombre !== undefined) d.nombre_completo = `${d.marca ?? actual.marca} ${d.nombre ?? actual.nombre}`;
      if (!Object.keys(d).length) return json({ ok: true });
      const { sql, valores } = actualizar('productos', id, d);
      await env.DB.prepare(sql).bind(...valores).run();
      await anotar(env, yo, 'editar producto', { id, ...d, descripcion: d.descripcion ? '(texto)' : undefined });
      return json({ ok: true });
    }
    if (metodo === 'DELETE' && id !== null) {
      const p = await env.DB.prepare('SELECT slug FROM productos WHERE id = ?').bind(id).first();
      if (!p) return fallo(404, 'No existe');
      const conPedidos = await env.DB.prepare('SELECT count(*) n FROM pedido_items i JOIN variantes v ON v.id = i.variante_id WHERE v.producto_id = ?').bind(id).first();
      if (conPedidos.n) {
        await env.DB.prepare(`UPDATE productos SET visible = 0, actualizado = datetime('now') WHERE id = ?`).bind(id).run();
        await anotar(env, yo, 'ocultar producto (tenía pedidos)', { slug: p.slug });
        return json({ ok: true, oculto: true });
      }
      await env.DB.prepare('DELETE FROM productos WHERE id = ?').bind(id).run();
      await anotar(env, yo, 'borrar producto', { slug: p.slug });
      return json({ ok: true });
    }
  }

  // Sabores o presentaciones de un producto, con sus existencias
  if (partes[0] === 'variantes') {
    if (metodo === 'POST' && id === null) {
      const b = await leerJSON(request);
      const pid = entero(b?.producto_id, 1, 1e9);
      if (!pid) return fallo(400, 'Falta el producto');
      const r = leerVariante(b, false);
      if (r.error) return fallo(400, r.error);
      try {
        const k = Object.keys(r.datos);
        const nuevo = await env.DB.prepare(`INSERT INTO variantes (producto_id, ${k.join(', ')}, orden) VALUES (?, ${k.map(() => '?').join(', ')}, (SELECT coalesce(max(orden), -1) + 1 FROM variantes WHERE producto_id = ?)) RETURNING id`)
          .bind(pid, ...k.map(c => r.datos[c]), pid).first();
        await anotar(env, yo, 'crear sabor', { producto_id: pid, ...r.datos });
        return json({ id: nuevo.id }, 201);
      } catch (e) {
        if (String(e).includes('UNIQUE')) return fallo(409, 'Ese producto ya tiene un sabor con ese nombre');
        if (String(e).includes('FOREIGN KEY')) return fallo(404, 'No existe el producto');
        throw e;
      }
    }
    if (metodo === 'PUT' && id !== null) {
      const b = await leerJSON(request);
      if (!b) return fallo(400, 'Datos inválidos');
      const r = leerVariante(b, true);
      if (r.error) return fallo(400, r.error);
      if (!Object.keys(r.datos).length) return json({ ok: true });
      const { sql, valores } = actualizar('variantes', id, r.datos);
      try {
        const res = await env.DB.prepare(sql).bind(...valores).run();
        if (!res.meta.changes) return fallo(404, 'No existe');
      } catch (e) {
        if (String(e).includes('UNIQUE')) return fallo(409, 'Ese producto ya tiene un sabor con ese nombre');
        throw e;
      }
      await anotar(env, yo, 'editar sabor', { id, ...r.datos });
      return json({ ok: true });
    }
    if (metodo === 'DELETE' && id !== null) {
      const res = await env.DB.prepare('DELETE FROM variantes WHERE id = ?').bind(id).run();
      if (!res.meta.changes) return fallo(404, 'No existe');
      await anotar(env, yo, 'borrar sabor', { id });
      return json({ ok: true });
    }
  }

  // Fotos subidas desde el panel. Se guardan en KV y se sirven en /fotos/<clave>.
  if (ruta === 'fotos' && metodo === 'POST') {
    const tipo = request.headers.get('content-type') || '';
    const largo = Number(request.headers.get('content-length') || 0);
    if (!['image/webp', 'image/png', 'image/jpeg'].includes(tipo)) return fallo(415, 'Sube una foto WEBP, PNG o JPG');
    if (largo > FOTO_MAX) return fallo(413, 'La foto pesa más de 2 MB');
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > FOTO_MAX || bytes.length < 100) return fallo(413, 'La foto pesa más de 2 MB');
    const firma = [...bytes.slice(0, 12)];
    const esWebp = firma[0] === 0x52 && firma[1] === 0x49 && firma[8] === 0x57 && firma[9] === 0x45;
    const esPng = firma[0] === 0x89 && firma[1] === 0x50 && firma[2] === 0x4e && firma[3] === 0x47;
    const esJpg = firma[0] === 0xff && firma[1] === 0xd8 && firma[2] === 0xff;
    const real = esWebp ? 'image/webp' : esPng ? 'image/png' : esJpg ? 'image/jpeg' : null;
    if (!real) return fallo(415, 'El archivo no es una foto válida');
    const clave = aleatorio(12);
    await env.FOTOS.put(clave, bytes, { metadata: { tipo: real, por: yo } });
    await anotar(env, yo, 'subir foto', { clave, bytes: bytes.length });
    return json({ foto: `fotos/${clave}` }, 201);
  }

  // Administradores: solo los dueños (Paul y José) dan o quitan el rol.
  if (partes[0] === 'admins') {
    if (metodo === 'GET') {
      const { results } = await env.DB.prepare(`SELECT a.email, a.dueno, a.agregado_por, a.creado, u.nombre, u.apellido, u.ultimo_acceso
        FROM admins a LEFT JOIN usuarios u ON u.email = a.email ORDER BY a.dueno DESC, a.creado`).all();
      return json(results);
    }
    if (!sesion.admin.dueno) return fallo(403, 'Solo los dueños pueden dar o quitar el rol de administrador');
    if (metodo === 'POST') {
      const b = await leerJSON(request);
      const email = typeof b?.email === 'string' ? b.email.trim().toLowerCase() : '';
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) return fallo(400, 'Escribe un correo válido');
      await env.DB.prepare('INSERT INTO admins (email, agregado_por) VALUES (?, ?) ON CONFLICT(email) DO NOTHING').bind(email, yo).run();
      await anotar(env, yo, 'dar rol de administrador', { email });
      return json({ ok: true }, 201);
    }
    if (metodo === 'DELETE' && partes[1]) {
      const email = decodeURIComponent(partes[1]).toLowerCase();
      const fila = await env.DB.prepare('SELECT dueno FROM admins WHERE email = ?').bind(email).first();
      if (!fila) return fallo(404, 'Ese correo no es administrador');
      if (fila.dueno) return fallo(403, 'A un dueño no se le puede quitar el rol desde el panel');
      await env.DB.prepare('DELETE FROM admins WHERE email = ?').bind(email).run();
      await anotar(env, yo, 'quitar rol de administrador', { email });
      return json({ ok: true });
    }
  }

  if (ruta === 'clientes' && metodo === 'GET') {
    const { results } = await env.DB.prepare(`SELECT c.id, c.nombre, c.apellido, c.telefono, c.sexo, c.fecha_nacimiento, c.email, c.creado,
        (c.usuario_id IS NOT NULL) AS con_cuenta, count(p.id) AS pedidos,
        coalesce(sum(CASE WHEN p.estado IN ('confirmado', 'entregado') THEN p.total END), 0) AS comprado, max(p.creado) AS ultimo
      FROM clientes c LEFT JOIN pedidos p ON p.cliente_id = c.id GROUP BY c.id ORDER BY ultimo DESC NULLS LAST, c.id DESC LIMIT 1000`).all();
    return json(results);
  }

  if (partes[0] === 'pedidos') {
    if (metodo === 'GET' && id === null) {
      const { results } = await env.DB.prepare(`SELECT p.id, p.codigo, p.estado, p.total, p.nota, p.creado, c.nombre, c.apellido, c.telefono,
          (SELECT group_concat(cantidad || ' x ' || producto || ', ' || sabor, '; ') FROM pedido_items WHERE pedido_id = p.id) AS detalle
        FROM pedidos p JOIN clientes c ON c.id = p.cliente_id ORDER BY p.id DESC LIMIT 300`).all();
      return json(results);
    }
    // Al confirmar se descuentan las existencias; si se cancela un pedido confirmado, vuelven.
    if (metodo === 'PUT' && id !== null) {
      const b = await leerJSON(request);
      const nuevo = b?.estado;
      if (!ESTADOS_PEDIDO.includes(nuevo)) return fallo(400, 'Estado inválido');
      const p = await env.DB.prepare('SELECT estado FROM pedidos WHERE id = ?').bind(id).first();
      if (!p) return fallo(404, 'No existe');
      if (p.estado === nuevo) return json({ ok: true });
      const descontado = e => e === 'confirmado' || e === 'entregado';
      const { results: items } = await env.DB.prepare('SELECT variante_id, cantidad, producto, sabor FROM pedido_items WHERE pedido_id = ?').bind(id).all();
      const pasos = [];
      if (!descontado(p.estado) && descontado(nuevo)) {
        for (const it of items) {
          if (!it.variante_id) continue;
          const v = await env.DB.prepare('SELECT stock FROM variantes WHERE id = ?').bind(it.variante_id).first();
          if (!v || v.stock < it.cantidad) return fallo(409, `No alcanza: de ${it.producto} (${it.sabor}) quedan ${v ? v.stock : 0}. Ajusta las existencias o el pedido.`);
          pasos.push(env.DB.prepare(`UPDATE variantes SET stock = stock - ?, actualizado = datetime('now') WHERE id = ? AND stock >= ?`).bind(it.cantidad, it.variante_id, it.cantidad));
        }
      } else if (descontado(p.estado) && !descontado(nuevo)) {
        for (const it of items) if (it.variante_id) pasos.push(env.DB.prepare(`UPDATE variantes SET stock = stock + ?, actualizado = datetime('now') WHERE id = ?`).bind(it.cantidad, it.variante_id));
      }
      pasos.push(env.DB.prepare(`UPDATE pedidos SET estado = ?, actualizado = datetime('now') WHERE id = ?`).bind(nuevo, id));
      pasos.push(env.DB.prepare('INSERT INTO pedido_historial (pedido_id, de, a, por) VALUES (?, ?, ?, ?)').bind(id, p.estado, nuevo, yo));
      await env.DB.batch(pasos);
      await anotar(env, yo, 'cambiar estado de pedido', { id, de: p.estado, a: nuevo });
      return json({ ok: true });
    }
  }

  if (ruta === 'ajustes') {
    if (metodo === 'GET') return json(await ajustes(env));
    if (metodo === 'PUT') {
      if (!sesion.admin.dueno) return fallo(403, 'Solo los dueños cambian los ajustes');
      const b = await leerJSON(request);
      const num = telefono(b?.whatsapp || '');
      if (!num) return fallo(400, 'Escribe el número de WhatsApp con código de país, por ejemplo 584141234567');
      await env.DB.prepare(`INSERT INTO ajustes (clave, valor) VALUES ('whatsapp', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).bind(num).run();
      await anotar(env, yo, 'cambiar WhatsApp', { whatsapp: num });
      return json({ ok: true });
    }
  }

  if (ruta === 'auditoria' && metodo === 'GET') {
    const { results } = await env.DB.prepare('SELECT email, accion, detalle, creado FROM auditoria ORDER BY id DESC LIMIT 200').all();
    return json(results);
  }

  return fallo(404, 'No existe');
}

export { preparar };
