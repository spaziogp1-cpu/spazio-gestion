import 'server-only';
import { credencialesGoogle, tokenGoogle } from '@/lib/google/cuenta-servicio';
import carpetas from './carpetas.json';
import { varianteDe } from './analizar';

// La carpeta PLANOS del Drive (de Fede). Con la cuenta de servicio de la app (GOOGLE_SERVICE_ACCOUNT_JSON)
// se buscan también los planos que se suban después y se bajan sin salir de la app. Para eso la carpeta
// tiene que estar compartida (lector) con el email de la cuenta de servicio. Sin eso, la app usa la lista
// de planos que trae incorporada y manda al link del Drive.

const ALCANCE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3/files';

export const idsCarpeta = (carpeta: string): string[] => (carpetas as Record<string, string[]>)[carpeta] ?? [];
export const linkCarpeta = (carpeta: string) => {
  const id = idsCarpeta(carpeta)[0];
  return id ? `https://drive.google.com/drive/folders/${id}` : null;
};
export const linkDescarga = (id: string) => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;

export const hayCuentaServicio = () => !!credencialesGoogle();

/** "120x80x40.pdf" → [120, 80, 40]. */
export function medidasArchivo(nombre: string): number[] | null {
  const m = nombre.replace(/\.pdf$/i, '').match(/^([0-9]+(?:[.,][0-9]+)?)x([0-9]+(?:[.,][0-9]+)?)(?:x([0-9]+(?:[.,][0-9]+)?))?/);
  if (!m) return null;
  return m.slice(1).filter(Boolean).map((v) => Number(v.replace(',', '.')));
}

/** Busca en las carpetas del modelo, en vivo, un PDF con esas medidas y esa variante. */
export async function buscarEnDrive(carpeta: string, medidas: number[], variante: string): Promise<{ id: string; nombre: string } | null> {
  if (!hayCuentaServicio()) return null;
  const token = await tokenGoogle(ALCANCE);
  for (const id of idsCarpeta(carpeta)) {
    const q = `'${id}' in parents and mimeType = 'application/pdf' and trashed = false`;
    const url = `${API}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!r.ok) throw new Error(`Drive no dejó listar la carpeta (${r.status})`);
    const { files } = (await r.json()) as { files: { id: string; name: string }[] };
    const f = files.find((f) => {
      const m = medidasArchivo(f.name);
      return m && m.length === medidas.length && m.every((x, i) => Math.abs(x - medidas[i]) < 0.05) && varianteDe(f.name) === variante;
    });
    if (f) return { id: f.id, nombre: f.name };
  }
  return null;
}

/** Baja un archivo del Drive con la cuenta de servicio (null si no tiene acceso). */
export async function bajarDeDrive(id: string): Promise<Uint8Array | null> {
  if (!hayCuentaServicio()) return null;
  try {
    const token = await tokenGoogle(ALCANCE);
    const r = await fetch(`${API}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return null;
  }
}
