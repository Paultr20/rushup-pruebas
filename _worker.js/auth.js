// Entrar con Google, sesiones y roles.
// Google solo confirma quién es la persona (su correo). Si es administrador lo decide la tabla admins, en cada petición:
// quitar un correo de esa tabla le quita el acceso de inmediato, aunque tenga la sesión abierta.
import { sha256, aleatorio, leerCookie } from './util.js';

export const COOKIE = '__Host-rushup';
const COOKIE_NONCE = '__Secure-rushup-n';   // __Host- exige Path=/; este vive solo en /api/
const DIAS = 30;
const EMISORES = ['accounts.google.com', 'https://accounts.google.com'];

let llavesCache = { llaves: null, hasta: 0 };

async function llavesGoogle() {
  if (llavesCache.llaves && Date.now() < llavesCache.hasta) return llavesCache.llaves;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new Error('No se pudieron leer las llaves de Google');
  const { keys } = await r.json();
  const edad = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
  llavesCache = { llaves: keys, hasta: Date.now() + Math.min(Number(edad?.[1] || 3600), 21600) * 1000 };
  return keys;
}

const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const parte = s => JSON.parse(new TextDecoder().decode(b64url(s)));

// Verifica el token que entrega el botón de Google: firma RS256, emisor, audiencia, vigencia, correo verificado y nonce.
export async function verificarGoogle(token, clientId, nonceEsperado) {
  if (typeof token !== 'string' || token.length > 4096) throw new Error('token');
  const [h, p, f] = token.split('.');
  if (!h || !p || !f) throw new Error('token');
  const cabeza = parte(h), datos = parte(p);
  if (cabeza.alg !== 'RS256' || !cabeza.kid) throw new Error('alg');
  let jwk = (await llavesGoogle()).find(k => k.kid === cabeza.kid);
  if (!jwk) { llavesCache.hasta = 0; jwk = (await llavesGoogle()).find(k => k.kid === cabeza.kid); }
  if (!jwk) throw new Error('kid');
  const llave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valida = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', llave, b64url(f), new TextEncoder().encode(`${h}.${p}`));
  if (!valida) throw new Error('firma');
  const ahora = Math.floor(Date.now() / 1000);
  if (!EMISORES.includes(datos.iss)) throw new Error('iss');
  if (datos.aud !== clientId) throw new Error('aud');
  if (typeof datos.exp !== 'number' || datos.exp < ahora - 30) throw new Error('exp');
  if (typeof datos.iat !== 'number' || datos.iat > ahora + 300) throw new Error('iat');
  if (datos.email_verified !== true || typeof datos.email !== 'string') throw new Error('correo');
  if (!nonceEsperado || datos.nonce !== nonceEsperado) throw new Error('nonce');
  return datos;
}

const cookieSesion = (valor, maxAge) => `${COOKIE}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// Nonce de un solo uso para el botón de Google: viaja en una cookie HttpOnly y tiene que volver dentro del token.
export function nuevoNonce() {
  const n = aleatorio(24);
  return { nonce: n, cookie: `${COOKIE_NONCE}=${n}; Path=/api/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600` };
}
export const leerNonce = request => leerCookie(request, COOKIE_NONCE);
export const borrarNonce = `${COOKIE_NONCE}=; Path=/api/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export async function crearSesion(env, usuarioId) {
  const token = aleatorio(32);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sesiones WHERE usuario_id = ? AND expira < datetime('now')`).bind(usuarioId),
    env.DB.prepare(`INSERT INTO sesiones (token_hash, usuario_id, expira) VALUES (?, ?, datetime('now', '+${DIAS} days'))`).bind(await sha256(token), usuarioId),
  ]);
  return cookieSesion(token, DIAS * 86400);
}

export async function cerrarSesion(env, request) {
  const token = leerCookie(request, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sesiones WHERE token_hash = ?').bind(await sha256(token)).run();
  return cookieSesion('', 0);
}

// Devuelve { usuario, admin: null | { dueno } } o null si no hay sesión válida.
export async function sesionActual(env, request) {
  const token = leerCookie(request, COOKIE);
  if (!token || token.length > 100) return null;
  const fila = await env.DB.prepare(
    `SELECT u.id, u.email, u.nombre, u.apellido, u.telefono, u.sexo, u.fecha_nacimiento, u.foto, u.objetivo, u.entrega, u.listo, a.dueno AS dueno, a.email AS es_admin
     FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id LEFT JOIN admins a ON a.email = u.email
     WHERE s.token_hash = ? AND s.expira > datetime('now')`
  ).bind(await sha256(token)).first();
  if (!fila) return null;
  const { dueno, es_admin, ...usuario } = fila;
  return { usuario, admin: es_admin ? { dueno: dueno === 1 } : null };
}
