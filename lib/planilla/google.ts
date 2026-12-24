import 'server-only';
import { createSign } from 'node:crypto';

type Credenciales = { client_email: string; private_key: string };

let cache: { token: string; vence: number } | null = null;

/** Email de la cuenta de servicio: con ese hay que compartir las planillas como Editor. */
export function emailServicio(): string | null {
  try {
    return credenciales().client_email;
  } catch {
    return null;
  }
}

export function planillaConfigurada(): boolean {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
}

function credenciales(): Credenciales {
  const crudo = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!crudo) throw new Error('Falta GOOGLE_SERVICE_ACCOUNT_JSON');
  let c: Credenciales;
  try {
    c = JSON.parse(crudo);
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON no es un JSON válido (pegá el archivo completo)');
  }
  if (!c.client_email || !c.private_key) throw new Error('Al JSON de la cuenta de servicio le falta client_email o private_key');
  return { client_email: c.client_email, private_key: c.private_key.replace(/\\n/g, '\n') };
}

// Plantilla_Spazio_2026: la planilla original donde trabaja el equipo.
const ORIGEN_POR_DEFECTO = '1ppckkUctylxwGsAm0cGToYjCkcEdgk7EUTcxdH9lqQA';
export const idOrigen = () => idPlanilla(process.env.PLANILLA_ORIGEN_ID) ?? ORIGEN_POR_DEFECTO;
/**
 * Dónde escribe la app los pedidos nuevos: la misma planilla original.
 * PLANILLA_DESTINO_ID permite mandarlos a otra (por ejemplo, una copia de pruebas).
 * PLANILLA_ID (la copia que se usó al principio) ya no se usa.
 */
export const idDestino = () => idPlanilla(process.env.PLANILLA_DESTINO_ID) ?? idOrigen();
export const escribeEnOriginal = () => idDestino() === idOrigen();

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');

// Token de acceso de la cuenta de servicio (JWT firmado, flujo oficial de Google).
async function token(): Promise<string> {
  if (cache && cache.vence > Date.now() + 60_000) return cache.token;
  const c = credenciales();
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const cuerpo = b64(
    JSON.stringify({
      iss: c.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: ahora,
      exp: ahora + 3600,
    }),
  );
  const firma = createSign('RSA-SHA256').update(`${cabecera}.${cuerpo}`).sign(c.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${cabecera}.${cuerpo}.${b64(firma)}`,
    }),
  });
  if (!r.ok) throw new Error(`Google no aceptó la cuenta de servicio (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  cache = { token: j.access_token, vence: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** Acepta el ID solo, el link completo de la planilla, o el valor con espacios/comillas. */
export function idPlanilla(crudo: string | undefined): string | null {
  if (!crudo) return null;
  const limpio = crudo.trim().replace(/^["']|["']$/g, '').trim();
  const m = limpio.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  const id = limpio.match(/[a-zA-Z0-9_-]{20,}/);
  return id ? id[0] : null;
}

export async function sheets(ruta: string, init?: RequestInit, idPedido?: string) {
  const id = idPedido ?? idDestino();
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${ruta}`, {
    ...init,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (r.status === 403) {
    const t = await r.text();
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(t))
      throw new Error('Falta activar la "Google Sheets API" en el proyecto de Google Cloud');
    throw new Error('La cuenta de servicio no tiene acceso: compartile la planilla como Editor');
  }
  if (r.status === 404)
    throw new Error(`No se encontró la planilla (ID usado: ${id.slice(0, 6)}…${id.slice(-4)}, ${id.length} caracteres): revisá PLANILLA_DESTINO_ID / PLANILLA_ORIGEN_ID`);
  if (!r.ok) throw new Error(`Google Sheets ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

const rango = (a1: string) => encodeURIComponent(a1);

export async function leer(a1: string): Promise<string[][]> {
  const j = (await sheets(`/values/${rango(a1)}?valueRenderOption=FORMATTED_VALUE`)) as { values?: string[][] };
  return j.values ?? [];
}


/** Lee la planilla original con los números sin formato y las fechas como texto. */
export async function leerOrigen(a1: string): Promise<(string | number | boolean)[][]> {
  const q = 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING';
  const j = (await sheets(`/values/${rango(a1)}?${q}`, undefined, idOrigen())) as { values?: (string | number | boolean)[][] };
  return j.values ?? [];
}

export async function escribir(a1: string, valores: (string | number | null)[][]): Promise<void> {
  await sheets(`/values/${rango(a1)}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    body: JSON.stringify({ range: a1, majorDimension: 'ROWS', values: valores }),
  });
}

type Rango = { sheetId: number; startRowIndex?: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number };
type Hoja = { properties: { sheetId: number; title: string }; tables?: { tableId: string; name: string; range: Rango }[] };

/**
 * Si la hoja tiene una tabla (Insertar → Tabla) que termina antes de `hastaFila`
 * (número de fila de la planilla, 1 = encabezado), la agranda para que la incluya.
 */
export async function extenderTabla(hoja: string, hastaFila: number, planilla?: string): Promise<void> {
  const j = (await sheets(`?fields=${encodeURIComponent('sheets(properties(sheetId,title),tables(tableId,name,range))')}`, undefined, planilla)) as { sheets: Hoja[] };
  const h = j.sheets.find((s) => s.properties.title === hoja);
  const tabla = h?.tables?.find((t) => (t.range.startColumnIndex ?? 0) === 0) ?? h?.tables?.[0];
  if (!tabla || (tabla.range.endRowIndex ?? 0) >= hastaFila) return;
  await sheets(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [{ updateTable: { table: { tableId: tabla.tableId, range: { ...tabla.range, endRowIndex: hastaFila } }, fields: 'range' } }],
    }),
  }, planilla);
}

export async function escribirVarios(datos: { range: string; values: (string | number | null)[][] }[]): Promise<void> {
  if (!datos.length) return;
  await sheets(`/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: datos }),
  });
}
