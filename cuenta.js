// Rush Up · Mi cuenta: entrar con Google, datos personales, pedidos y borrar la cuenta.
(() => {
  const $ = s => document.querySelector(s);
  const entrar = $('[data-entrar]'), dentro = $('[data-dentro]'), error = $('[data-error]');
  const consulta = new URLSearchParams(location.search), volver = consulta.get('volver');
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
    // Google no permite iniciar sesión dentro del navegador de Instagram, Facebook o TikTok.
    if (/Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|; wv\)/i.test(navigator.userAgent)) {
      $('[data-en-app]').hidden = false;
      $('[data-copiar]').addEventListener('click', e => navigator.clipboard.writeText(location.origin + '/cuenta').then(() => { e.target.textContent = 'Copiado'; }, () => { e.target.textContent = location.host + '/cuenta'; }));
      return;
    }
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

  // ---------- Mis datos: una pregunta a la vez, todo opcional ----------
  let U = null;
  const caja = $('[data-datos]');
  const h = (tag, attrs = {}, ...hijos) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value') el.value = v; else if (k === 'checked') el.checked = !!v; else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== false));
    return el;
  };
  const telLocal = t => /^58\d{10}$/.test(t || '') ? `0${t.slice(2, 5)} ${t.slice(5)}` : (t || '');
  const campo = (rotulo, attrs) => h('label', { class: 'campo' }, h('span', {}, rotulo), h('input', attrs));
  const opciones = (nombre, lista, actual) => h('div', { class: 'mio-opciones', role: 'group' }, lista.map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: nombre, value: v, checked: v === actual }), h('span', {}, t))));
  const elegido = (f, n) => f.querySelector(`[name="${n}"]:checked`)?.value || '';
  const OBJETIVO = [['musculo', 'Ganar músculo'], ['definir', 'Definir'], ['energia', 'Más energía'], ['recuperacion', 'Recuperarme mejor']];
  const SEXO = [['mujer', 'Mujer'], ['hombre', 'Hombre'], ['otro', 'Otro']];
  const deLista = (lista, v) => lista.find(o => o[0] === v)?.[1] || '';
  const PREGUNTAS = [
    { titulo: '¿Cómo te llamas?', porque: 'Para saludarte bien y poner tu nombre en el pedido.', rotulo: 'Tu nombre', dibujo: 1,
      campos: () => h('div', { class: 'formulario__doble' }, campo('Nombre', { name: 'nombre', autocomplete: 'given-name', maxlength: 60, value: U.nombre }), campo('Apellido', { name: 'apellido', autocomplete: 'family-name', maxlength: 60, value: U.apellido })),
      lee: f => ({ nombre: f.elements.nombre.value.trim(), apellido: f.elements.apellido.value.trim() }), ve: () => [U.nombre, U.apellido].filter(Boolean).join(' '), nada: { nombre: '', apellido: '' } },
    { titulo: '¿A qué WhatsApp te escribimos?', porque: 'Solo para confirmar tu pedido y avisarte cuándo sale.', rotulo: 'Tu WhatsApp', dibujo: 5,
      campos: () => campo('WhatsApp', { name: 'telefono', type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 20, placeholder: '0414 1234567', value: telLocal(U.telefono) }),
      lee: f => ({ telefono: f.elements.telefono.value.trim() }), ve: () => telLocal(U.telefono), nada: { telefono: '' } },
    { titulo: '¿Qué buscas con tu entrenamiento?', porque: 'Así te asesoramos según lo que quieres lograr.', rotulo: 'Tu objetivo', dibujo: 3,
      campos: () => opciones('objetivo', OBJETIVO, U.objetivo), lee: f => ({ objetivo: elegido(f, 'objetivo') }), ve: () => deLista(OBJETIVO, U.objetivo), nada: { objetivo: '' } },
    { titulo: '¿Dónde te lo entregamos?', porque: 'Lo dejamos listo para que no lo escribas en cada pedido.', rotulo: 'Tu entrega', dibujo: 4,
      campos: () => campo('Dirección o punto de referencia', { name: 'entrega', maxlength: 200, autocomplete: 'street-address', value: U.entrega }),
      lee: f => ({ entrega: f.elements.entrega.value.trim() }), ve: () => U.entrega, nada: { entrega: '' } },
    { titulo: '¿Cuándo naciste?', porque: 'Para conocer mejor a quienes nos compran.', rotulo: 'Tu fecha de nacimiento', dibujo: 1,
      campos: () => campo('Fecha de nacimiento', { name: 'fecha_nacimiento', type: 'date', value: U.fecha_nacimiento || '' }),
      lee: f => ({ fecha_nacimiento: f.elements.fecha_nacimiento.value || null }), ve: () => U.fecha_nacimiento ? new Date(U.fecha_nacimiento + 'T12:00:00').toLocaleDateString('es-VE', { day: 'numeric', month: 'long', year: 'numeric' }) : '', nada: { fecha_nacimiento: null } },
    { titulo: '¿Cómo te identificas?', porque: 'Nos ayuda a saber quién nos visita y qué traer.', rotulo: 'Cómo te identificas', dibujo: 2,
      campos: () => opciones('sexo', SEXO, U.sexo), lee: f => ({ sexo: elegido(f, 'sexo') || null }), ve: () => deLista(SEXO, U.sexo), nada: { sexo: null } },
  ];
  const cabeza = (dibujo, titulo, texto) => {
    const t = h('h2', { class: 'titulo titulo--m', tabindex: '-1' }, titulo);
    return h('div', { class: 'mio-pregunta' }, h('span', { class: 'mio-pregunta__dibujo' }, h('img', { src: `marca/stickman-${dibujo}.svg`, alt: '' })), h('div', {}, t, h('p', {}, texto)));
  };
  const saludar = () => { $('[data-hola]').textContent = U.nombre ? `Hola, ${U.nombre.split(' ')[0]}` : 'Hola'; };
  const guardar = async datos => { U = { ...U, ...(await pedir('/api/perfil', { method: 'PUT', body: JSON.stringify(datos) })).usuario }; saludar(); };
  const enfocar = () => caja.querySelector('h2').focus({ preventScroll: true });

  // suelta = se abrió desde el resumen para cambiar un solo dato
  function preguntar(i, suelta = false) {
    const q = PREGUNTAS[i], ultima = i === PREGUNTAS.length - 1;
    const mal = h('p', { class: 'formulario__error', role: 'alert', hidden: true });
    const enviar = h('button', { class: 'boton', type: 'submit' }, suelta ? 'Guardar' : ultima ? 'Terminar' : 'Guardar y seguir');
    const seguir = async () => {
      if (suelta) resumen('Guardado');
      else if (!ultima) preguntar(i + 1);
      else { await guardar({ listo: true }); resumen(); }
      enfocar();
    };
    const hacer = accion => async () => {
      enviar.disabled = true; avisar(mal, '');
      try { await accion(); } catch (e) { avisar(mal, e.message); enviar.disabled = false; }
    };
    const enlace = (texto, onclick) => h('button', { class: 'texto-boton', type: 'button', onclick }, texto);
    const f = h('form', { class: 'formulario', novalidate: true }, q.campos(), mal, h('div', { class: 'mio-pregunta__acciones' }, enviar,
      suelta ? enlace('Volver sin cambiar', () => { resumen(); enfocar(); }) : enlace(ultima ? 'Ahora no' : 'Saltar esta', hacer(seguir)),
      suelta && q.ve() ? enlace('Quitar este dato', hacer(async () => { await guardar(q.nada); await seguir(); })) : null,
      !suelta && i ? enlace('Volver a la anterior', () => { preguntar(i - 1); enfocar(); }) : null));
    f.addEventListener('submit', e => { e.preventDefault(); hacer(async () => { await guardar(q.lee(f)); await seguir(); })(); });
    const pasos = suelta ? null : h('div', { class: 'mio-pasos', role: 'img', 'aria-label': `Pregunta ${i + 1} de ${PREGUNTAS.length}` }, PREGUNTAS.map((_, j) => h('i', { class: j <= i ? 'hecho' : null })));
    caja.replaceChildren(...[pasos, cabeza(q.dibujo, q.titulo, q.porque), f].filter(Boolean));
  }

  function resumen(mensaje) {
    const faltan = PREGUNTAS.some(q => !q.ve());
    caja.replaceChildren(cabeza(1, mensaje || 'Tus datos', faltan ? 'Lo que dejaste en blanco se queda así, sin problema. Si quieres, lo agregas aquí.' : 'Con esto tu próximo pedido ya sale casi lleno.'),
      h('ul', { class: 'mis-datos' }, PREGUNTAS.map((q, i) => { const v = q.ve(); return h('li', {}, h('button', { type: 'button', onclick: () => { preguntar(i, true); enfocar(); } }, h('span', {}, h('small', {}, q.rotulo), h('b', { class: v ? null : 'mio-vacio' }, v || 'Sin llenar')), h('em', {}, v ? 'Cambiar' : 'Agregar'))); })));
  }

  function mostrarCuenta(s) {
    U = s.usuario;
    dentro.hidden = false;
    saludar();
    $('[data-correo]').textContent = U.email;
    const cara = $('[data-cara]'), inicial = (U.nombre || U.email)[0].toUpperCase();
    cara.textContent = inicial;
    if (U.foto) { const img = h('img', { alt: '', width: 68, height: 68, referrerpolicy: 'no-referrer', onerror: () => { cara.textContent = inicial; } }); img.src = U.foto; cara.replaceChildren(img); }
    if (s.admin) $('[data-panel]').hidden = false;
    if (volver === 'admin' && s.admin) { location.href = '/admin'; return; }
    if (!s.admin && (volver === 'admin' || consulta.get('aviso') === 'no-admin')) avisar($('[data-aviso-admin]'), `El panel es solo para el equipo de Rush Up y ${U.email} no está en la lista. Si debería estar, pídele a Paul que agregue ese correo. Tu cuenta funciona normal.`);
    if (U.listo) resumen();
    else { let i = 0; while (i < PREGUNTAS.length - 1 && PREGUNTAS[i].ve()) i++; preguntar(i); }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();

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
