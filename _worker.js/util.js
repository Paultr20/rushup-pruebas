// Utilidades compartidas: respuestas, escapado, validación y lectura segura del cuerpo.

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

export const fallo = (status, mensaje) => json({ error: mensaje }, status);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c]);

export const dinero = n => '$' + Number(n).toFixed(2).replace('.', ',');

// Lee JSON con tope de tamaño. Devuelve null si no es JSON válido.
export async function leerJSON(request, tope = 64 * 1024) {
  const largo = Number(request.headers.get('content-length') || 0);
  if (largo > tope) return null;
  const texto = await request.text();
  if (texto.length > tope) return null;
  try { return JSON.parse(texto); } catch { return null; }
}

// Texto limpio: sin caracteres de control, recortado y con tope.
export function texto(v, max, { obligatorio = false } = {}) {
  if (v === undefined || v === null) return obligatorio ? null : '';
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) return null;
  if (obligatorio && !s) return null;
  return s;
}

export function entero(v, min, max) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function precio(v) {
  if (v === null || v === '' || v === undefined) return { ok: true, valor: null };
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (!Number.isFinite(n) || n < 0 || n > 100000) return { ok: false };
  return { ok: true, valor: Math.round(n * 100) / 100 };
}

export const SEXOS = ['mujer', 'hombre', 'otro'];

// Teléfono venezolano o internacional: solo dígitos, con o sin +.
export function telefono(v) {
  if (typeof v !== 'string') return null;
  let d = v.replace(/[\s().-]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (!/^\d{10,15}$/.test(d)) return null;
  if (d.startsWith('0')) d = '58' + d.slice(1);   // 0414… → 58414…
  return d;
}

export function fecha(v) {
  if (v === null || v === undefined || v === '') return { ok: true, valor: null };
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { ok: false };
  const d = new Date(v + 'T00:00:00Z');
  const anio = d.getUTCFullYear(), hoy = new Date().getUTCFullYear();
  if (isNaN(d) || anio < hoy - 110 || anio > hoy - 10) return { ok: false };
  return { ok: true, valor: v };
}

export const slugValido = s => typeof s === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(s);

export const COLORES = ['lila', 'naranja', 'azul', 'verde'];

export async function sha256(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function aleatorio(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function leerCookie(request, nombre) {
  const c = request.headers.get('cookie') || '';
  for (const parte of c.split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return null;
}
