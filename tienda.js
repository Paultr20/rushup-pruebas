// Rush Up · tienda con cuentas. Se carga después de app.js y usa sus piezas (wa, dinero, canasta).
// Antes de abrir WhatsApp, el pedido se guarda en la tienda con los datos de quien compra; así queda la base de clientes.
// Si la tienda no responde, el botón sigue funcionando como antes: WhatsApp con el pedido escrito.
(() => {
  const CLAVE_CANASTA = 'rushup-canasta-v1', CLAVE_DATOS = 'rushup-mis-datos';
  let sesion = null;
  const pedirSesion = fetch('/api/sesion', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null)
    .then(s => { sesion = s; return s; });

  const nodo = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto) e.textContent = texto; return e; };

  // Botón de perfil: con sesión muestra la foto (o la inicial) y abre un menú con la cuenta y, para el equipo, el panel.
  pedirSesion.then(s => {
    const boton = document.querySelector('[data-perfil-boton]');
    if (!boton || !s?.usuario) return;
    const u = s.usuario, nombre = [u.nombre, u.apellido].filter(Boolean).join(' ') || 'Tu cuenta';
    const inicial = () => nodo('span', 'perfil__inicial', (u.nombre || u.email)[0].toUpperCase());
    if (u.foto) {
      const img = nodo('img'); img.alt = ''; img.width = img.height = 40; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.replaceWith(inicial()), { once: true });
      img.src = u.foto; boton.replaceChildren(img);
    } else boton.replaceChildren(inicial());
    boton.classList.add('perfil--dentro');
    boton.setAttribute('aria-label', `Mi cuenta, ${nombre}`);

    if (s.admin && !document.querySelector('.barra-equipo')) {
      const barra = nodo('div', 'barra-equipo'), fila = nodo('div', 'contenedor barra-equipo__fila'), ir = nodo('a', '', 'Ir al panel');
      ir.href = '/admin'; const texto = nodo('span', '', 'Vista de cliente'); texto.append(nodo('span', 'barra-equipo__largo', ': así ven la tienda quienes te compran')); fila.append(texto, ir); barra.append(fila);
      document.querySelector('.cabecera')?.before(barra);
    }

    if (!('popover' in HTMLElement.prototype)) return;   // sin menú, el botón lleva a Mi cuenta
    const menu = nodo('div', 'perfil-menu'); menu.popover = 'auto'; menu.id = 'perfil-menu';
    const quien = nodo('div', 'perfil-menu__quien'); quien.append(nodo('strong', '', nombre), nodo('span', '', u.email));
    const lista = nodo('nav'); lista.setAttribute('aria-label', 'Tu cuenta');
    const enlace = (texto, href, clase) => { const a = nodo('a', clase, texto); a.href = href; lista.append(a); };
    if (s.admin) enlace('Panel de la tienda', '/admin', 'perfil-menu__panel');
    enlace('Mis datos', '/cuenta#datos'); enlace('Mis pedidos', '/cuenta#pedidos');
    const salir = nodo('button', '', 'Cerrar sesión'); salir.type = 'button';
    salir.addEventListener('click', async () => { await fetch('/api/salir', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); location.href = '/'; });
    lista.append(salir); menu.append(quien, lista); document.body.append(menu);
    lista.addEventListener('click', e => { if (e.target.closest('a')) menu.hidePopover(); });
    boton.setAttribute('role', 'button'); boton.setAttribute('aria-haspopup', 'true'); boton.setAttribute('aria-expanded', 'false');
    menu.addEventListener('toggle', e => boton.setAttribute('aria-expanded', String(e.newState === 'open')));
    let abiertoAlPulsar = false;
    boton.addEventListener('pointerdown', () => { abiertoAlPulsar = menu.matches(':popover-open'); });
    const alternar = e => {
      e.preventDefault();
      if (abiertoAlPulsar || menu.matches(':popover-open')) { abiertoAlPulsar = false; if (menu.matches(':popover-open')) menu.hidePopover(); return; }
      const r = boton.getBoundingClientRect(), ancho = document.documentElement.clientWidth;
      menu.style.top = `${r.bottom + 8}px`; menu.style.right = `${Math.max(12, Math.min(ancho - r.right, ancho - Math.min(288, ancho - 24) - 12))}px`;
      menu.showPopover(); lista.querySelector('a').focus({ preventScroll: true });
    };
    boton.addEventListener('click', alternar);
    boton.addEventListener('keydown', e => { if (e.key === ' ') alternar(e); });
  });

  const leerJSON = (clave, defecto) => { try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; } };

  // ---------- Formulario de datos antes de pedir ----------
  let dialogo, formulario, aviso, resumen, alternativa, enviar, pendiente = null;
  function crearDialogo() {
    dialogo = document.createElement('dialog');
    dialogo.className = 'canasta pedido-datos';
    dialogo.setAttribute('aria-labelledby', 'pedido-datos-titulo');
    dialogo.innerHTML = `
      <div class="canasta__cabeza"><h2 class="titulo titulo--m" id="pedido-datos-titulo">Tus datos</h2><form method="dialog"><button class="abre-menu" type="submit">Cerrar</button></form></div>
      <p class="pedido-datos__resumen" data-resumen></p>
      <form class="formulario" novalidate>
        <div class="formulario__doble">
          <label class="campo"><span>Nombre</span><input name="nombre" autocomplete="given-name" required maxlength="60"></label>
          <label class="campo"><span>Apellido</span><input name="apellido" autocomplete="family-name" required maxlength="60"></label>
        </div>
        <label class="campo"><span>Teléfono (WhatsApp)</span><input name="telefono" type="tel" inputmode="tel" autocomplete="tel" required maxlength="20" placeholder="0414 1234567"></label>
        <div class="formulario__doble">
          <label class="campo"><span>Sexo <small>opcional</small></span><select name="sexo"><option value="">Prefiero no decir</option><option value="mujer">Mujer</option><option value="hombre">Hombre</option><option value="otro">Otro</option></select></label>
          <label class="campo"><span>Fecha de nacimiento <small>opcional</small></span><input name="fecha_nacimiento" type="date"></label>
        </div>
        <label class="campo"><span>Nota para la tienda <small>opcional</small></span><input name="nota" maxlength="300" placeholder="Por ejemplo: entrega después de las 5"></label>
        <label class="casilla"><input type="checkbox" name="recordar" checked> Recordar mis datos en este dispositivo</label>
        <p class="formulario__error" data-aviso role="alert" hidden></p>
        <button class="boton boton--ancho" type="submit" data-enviar>Seguir a WhatsApp</button>
        <p class="formulario__pie">Guardamos tu pedido y tus datos para atenderte. <a class="enlace" href="cuenta.html">Crea tu cuenta</a> para ver tus pedidos.</p>
        <p class="formulario__pie" data-alternativa hidden><a class="enlace" target="_blank" rel="noopener">Mandar el pedido por WhatsApp sin guardarlo</a></p>
      </form>`;
    document.body.append(dialogo);
    formulario = dialogo.querySelector('form.formulario'); aviso = dialogo.querySelector('[data-aviso]'); resumen = dialogo.querySelector('[data-resumen]');
    alternativa = dialogo.querySelector('[data-alternativa]'); enviar = dialogo.querySelector('[data-enviar]');
    if (!('closedBy' in HTMLDialogElement.prototype)) dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(); });
    formulario.addEventListener('submit', mandar);
  }

  function rellenar() {
    const guardados = leerJSON(CLAVE_DATOS, {});
    const u = sesion?.usuario || {};
    for (const campo of ['nombre', 'apellido', 'telefono', 'sexo', 'fecha_nacimiento']) {
      const el = formulario.elements[campo];
      if (!el.value) el.value = u[campo] || guardados[campo] || '';
    }
    if (u.entrega && !formulario.elements.nota.value) formulario.elements.nota.value = `Entrega: ${u.entrega}`;
  }

  function abrir(items, enlaceDeRespaldo, desdeCanasta) {
    if (!dialogo) crearDialogo();
    pendiente = { items, desdeCanasta };
    const unidades = items.reduce((s, i) => s + i.n, 0);
    resumen.textContent = `${unidades} ${unidades === 1 ? 'producto' : 'productos'}. Con tus datos guardamos el pedido y te pasamos a WhatsApp con todo escrito.`;
    aviso.hidden = true; alternativa.hidden = true;
    alternativa.querySelector('a').href = enlaceDeRespaldo;
    enviar.disabled = false; enviar.textContent = 'Seguir a WhatsApp';
    pedirSesion.then(rellenar);
    rellenar();
    document.querySelector('dialog[data-canasta][open]')?.close();
    dialogo.showModal();
  }

  async function mandar(e) {
    e.preventDefault();
    const f = formulario.elements;
    const cliente = { nombre: f.nombre.value.trim(), apellido: f.apellido.value.trim(), telefono: f.telefono.value.trim(), sexo: f.sexo.value || null, fecha_nacimiento: f.fecha_nacimiento.value || null };
    if (!cliente.nombre || !cliente.apellido || !cliente.telefono) { mostrar('Escribe tu nombre, tu apellido y tu teléfono.'); return; }
    enviar.disabled = true; enviar.textContent = 'Guardando tu pedido…';
    try {
      const r = await fetch('/api/pedidos', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: pendiente.items, cliente, nota: f.nota.value.trim() }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { mostrar(d.error || 'No pudimos guardar el pedido.', r.status >= 500); return; }
      try {
        if (f.recordar.checked) localStorage.setItem(CLAVE_DATOS, JSON.stringify({ nombre: cliente.nombre, apellido: cliente.apellido, telefono: cliente.telefono }));
        else localStorage.removeItem(CLAVE_DATOS);
        if (pendiente.desdeCanasta) localStorage.setItem(CLAVE_CANASTA, '[]');
      } catch { /* sin permiso para guardar */ }
      enviar.textContent = `Pedido ${d.codigo} guardado. Abriendo WhatsApp…`;
      location.href = d.whatsapp;
    } catch {
      mostrar('No hay conexión con la tienda.', true);
    }
  }

  function mostrar(texto, conRespaldo = false) {
    aviso.textContent = texto; aviso.hidden = false;
    alternativa.hidden = !conRespaldo;
    enviar.disabled = false; enviar.textContent = 'Seguir a WhatsApp';
  }

  // ---------- Qué se pide: la canasta entera o el producto de la ficha ----------
  document.addEventListener('click', e => {
    const boton = e.target.closest('[data-canasta-pedir], [data-pedir]');
    if (!boton || typeof HTMLDialogElement !== 'function') return;
    let items, desdeCanasta = false;
    if (boton.matches('[data-canasta-pedir]')) {
      const lineas = leerJSON(CLAVE_CANASTA, []);
      if (!Array.isArray(lineas) || !lineas.length) return;
      if (lineas.some(l => l.slug === 'combos')) return;   // los combos todavía se piden directo por WhatsApp
      items = lineas.map(l => ({ slug: l.slug, sabor: l.sabor, n: l.n }));
      desdeCanasta = true;
    } else {
      const pedido = document.querySelector('[data-pedido]');
      const sabor = pedido?.querySelector('input[name="sabor"]:checked');
      if (!pedido || !sabor || document.body.dataset.estado !== 'disponible') return;
      const n = Math.max(1, parseInt(pedido.querySelector('input[name="cantidad"]')?.value, 10) || 1);
      items = [{ slug: pedido.dataset.slug, sabor: sabor.value, n }];
    }
    e.preventDefault();
    abrir(items, boton.href, desdeCanasta);
  });
})();
