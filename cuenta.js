// Rush Up · Mi cuenta: entrar con Google, datos personales, pedidos y borrar la cuenta.
(() => {
  const $ = s => document.querySelector(s);
  const entrar = $('[data-entrar]'), dentro = $('[data-dentro]'), error = $('[data-error]');
  const volver = new URLSearchParams(location.search).get('volver');
  const din = n => '$' + Number(n).toFixed(2).replace('.', ',');
  const ESTADOS = { nuevo: 'Recibido', confirmado: 'Confirmado', entregado: 'Entregado', cancelado: 'Cancelado' };

  const pedir = async (ruta, opciones = {}) => {
    const r = await fetch(ruta, { credentials: 'same-origin', ...opciones, headers: { 'content-type': 'application/json', ...(opciones.headers || {}) } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Algo falló. Intenta de nuevo.');
    return d;
  };
  const avisar = (el, texto) => { el.textContent = texto; el.hidden = !texto; };

  let renovar = () => {};

  async function arrancar() {
    let s;
    try { s = await pedir('/api/sesion'); } catch { avisar(error, 'No pudimos conectar con la tienda.'); entrar.hidden = false; return; }
    if (s.usuario) return mostrarCuenta(s);
    entrar.hidden = false;
    if (!s.google) { avisar(error, 'El inicio de sesión se activa muy pronto. Mientras tanto puedes pedir sin cuenta.'); return; }
    // El nonce vence en una hora: se renueva cada 30 minutos, al volver a una pestaña vieja y después de un intento fallido.
    let pedido = 0;
    const listo = async () => {
      const { nonce } = await pedir('/api/nonce');
      pedido = Date.now();
      google.accounts.id.initialize({ client_id: s.google, nonce, callback: alEntrar, ux_mode: 'popup', context: 'signin', itp_support: true });
      google.accounts.id.renderButton($('[data-boton-google]'), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'es', width: 280 });
    };
    const preparar = () => listo().catch(() => avisar(error, 'No pudimos conectar con la tienda. Recarga la página.'));
    renovar = preparar;
    const siViejo = () => { if (pedido && !document.hidden && Date.now() - pedido > 30 * 60e3) preparar(); };
    setInterval(siViejo, 60e3);
    document.addEventListener('visibilitychange', siViejo);
    if (window.google?.accounts?.id) preparar();
    else $('#gsi').addEventListener('load', preparar, { once: true });
  }

  async function alEntrar({ credential }) {
    avisar(error, '');
    try {
      const r = await pedir('/api/entrar', { method: 'POST', body: JSON.stringify({ credential }) });
      if (volver === 'admin' && r.admin) location.href = '/admin';
      else location.reload();
    } catch (e) { avisar(error, e.message); renovar(); }
  }

  function mostrarCuenta(s) {
    const u = s.usuario;
    dentro.hidden = false;
    $('[data-nombre]').textContent = [u.nombre, u.apellido].filter(Boolean).join(' ') || 'Tu cuenta';
    $('[data-correo]').textContent = u.email;
    const foto = $('[data-foto]');
    if (u.foto) { foto.src = u.foto; foto.hidden = false; }
    if (s.admin) $('[data-panel]').hidden = false;
    if (volver === 'admin' && s.admin) { location.href = '/admin'; return; }
    if (volver === 'admin' && !s.admin) avisar($('[data-aviso-admin]'), 'Esta cuenta no tiene acceso al panel. Si debería tenerlo, pide a Paul o a José que agreguen tu correo.');

    const f = $('[data-perfil]');
    for (const k of ['nombre', 'apellido', 'telefono', 'sexo', 'fecha_nacimiento']) f.elements[k].value = u[k] || '';
    if (u.telefono && /^58\d{10}$/.test(u.telefono)) f.elements.telefono.value = '0' + u.telefono.slice(2);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const ok = f.querySelector('[data-ok]'), mal = f.querySelector('[data-mal]');
      avisar(ok, ''); avisar(mal, '');
      const datos = Object.fromEntries(['nombre', 'apellido', 'telefono', 'sexo', 'fecha_nacimiento'].map(k => [k, f.elements[k].value.trim() || null]));
      try { await pedir('/api/perfil', { method: 'PUT', body: JSON.stringify(datos) }); avisar(ok, 'Listo, guardamos tus datos.'); $('[data-nombre]').textContent = `${datos.nombre} ${datos.apellido}`; }
      catch (er) { avisar(mal, er.message); }
    });

    pedir('/api/mis-pedidos').then(lista => {
      const ul = $('[data-pedidos]');
      if (!lista.length) { ul.innerHTML = ''; const li = document.createElement('li'); li.textContent = 'Todavía no tienes pedidos con esta cuenta.'; ul.append(li); return; }
      ul.replaceChildren(...lista.map(p => {
        const li = document.createElement('li');
        const t = document.createElement('strong'); t.textContent = `${p.codigo} · ${ESTADOS[p.estado] || p.estado} · ${din(p.total)}`;
        const d = document.createElement('span'); d.textContent = p.detalle || '';
        const f2 = document.createElement('small'); f2.textContent = new Date(p.creado.replace(' ', 'T') + 'Z').toLocaleString('es-VE', { dateStyle: 'medium', timeStyle: 'short' });
        li.append(t, d, f2); return li;
      }));
    }).catch(() => {});

    $('[data-salir]').addEventListener('click', async () => { await pedir('/api/salir', { method: 'POST' }).catch(() => {}); location.href = '/'; });

    const borrar = $('[data-borrar]');
    borrar.addEventListener('click', async () => {
      if (!('seguro' in borrar.dataset)) { borrar.dataset.seguro = ''; borrar.textContent = '¿Seguro? Toca otra vez para borrar tu cuenta'; return; }
      try { await pedir('/api/perfil', { method: 'DELETE' }); location.href = '/'; }
      catch (er) { borrar.textContent = er.message; }
    });
  }

  arrancar();
})();
