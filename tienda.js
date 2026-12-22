// Rush Up · tienda con cuentas. Se carga después de app.js y usa sus piezas (wa, dinero, canasta).
// Antes de abrir WhatsApp, el pedido se guarda en la tienda con los datos de quien compra; así queda la base de clientes.
// Si la tienda no responde, el botón sigue funcionando como antes: WhatsApp con el pedido escrito.
(() => {
  const CLAVE_CANASTA = 'rushup-canasta-v1', CLAVE_DATOS = 'rushup-mis-datos';
  let sesion = null;
  const pedirSesion = fetch('/api/sesion', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null)
    .then(s => { sesion = s; return s; });

  // "Mi cuenta" en la cabecera muestra el nombre cuando hay sesión.
  pedirSesion.then(s => {
    const enlace = document.querySelector('[data-enlace-cuenta]');
    if (enlace && s?.usuario) enlace.textContent = s.usuario.nombre ? `Hola, ${s.usuario.nombre.split(' ')[0]}` : 'Mi cuenta';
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
