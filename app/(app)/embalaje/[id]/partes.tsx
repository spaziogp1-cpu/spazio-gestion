'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { CATEGORIAS_FALLA, GRAVEDADES, NOMBRE_ESTADO_CONTROL } from '@/lib/embalaje';
import { fechaHora } from '@/lib/fechas';
import { createClient } from '@/lib/supabase/client';
import type { ControlCalidad, FallaCalidad } from '@/lib/tipos';
import { confirmarEmbalada, embalarTodo, marcarFabricado, reabrirControl, registrarFoto, reportarFalla, resolverFalla, type Resultado } from '../actions';

export type Foto = { id: string; nombre: string; url: string | null; control_id: string | null; falla_id: string | null };

// ---------------------------------------------------------------------
// Fotos: se sacan con la cámara del celular y se guardan en los archivos del pedido.
// ---------------------------------------------------------------------
async function subirFoto(pedidoId: string, f: File, marca: { control_id?: string | null; falla_id?: string | null }): Promise<string | null> {
  if (f.size > 20 * 1024 * 1024) return `${f.name} pesa más de 20 MB.`;
  const supabase = createClient();
  const limpio = f.name.normalize('NFD').replace(/[^\w.-]+/g, '_') || 'foto.jpg';
  const ruta = `pedidos/${pedidoId}/${crypto.randomUUID()}-${limpio}`;
  const { error } = await supabase.storage.from('archivos').upload(ruta, f, { contentType: f.type || undefined });
  if (error) return 'No se pudo subir la foto.';
  const r = await registrarFoto(pedidoId, { nombre: f.name, ruta, tipo_mime: f.type || null, tamano: f.size, ...marca });
  return r.error ?? null;
}

function BotonFoto({ pedidoId, marca, texto = 'Sacar foto' }: { pedidoId: string; marca: { control_id?: string | null; falla_id?: string | null }; texto?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  async function subir(files: FileList | null) {
    if (!files?.length) return;
    setSubiendo(true);
    setError(null);
    for (const f of Array.from(files)) {
      const e = await subirFoto(pedidoId, f, marca);
      if (e) setError(e);
    }
    setSubiendo(false);
    if (input.current) input.current.value = '';
    router.refresh();
  }
  return (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => subir(e.target.files)} />
      <button type="button" className="btn emb-btn" disabled={subiendo} onClick={() => input.current?.click()}>
        {subiendo ? 'Subiendo…' : `📷 ${texto}`}
      </button>
      {error && <span className="xs" style={{ color: 'var(--danger)' }}>{error}</span>}
    </>
  );
}

function Fotos({ fotos }: { fotos: Foto[] }) {
  if (!fotos.length) return null;
  return (
    <div className="emb-fotos">
      {fotos.map((f) => (
        <a key={f.id} href={f.url ?? undefined} target="_blank" rel="noreferrer" className="emb-foto" style={f.url ? { backgroundImage: `url("${f.url}")` } : undefined} title={f.nombre} />
      ))}
    </div>
  );
}

function Mensaje({ r }: { r: Resultado | null }) {
  if (!r) return null;
  if (r.error) return <p className="error-form">{r.error}</p>;
  if (r.ok) return <p className="aviso aviso-ok">{r.ok}</p>;
  return null;
}

// ---------------------------------------------------------------------
// Una mesa: se revisa a ojo y se confirma con un toque.
// Si vio algo, lo escribe. "Tiene un problema" la deja frenada hasta que se arregle.
// ---------------------------------------------------------------------
export function MesaControl({
  pedidoId,
  control,
  titulo,
  detalle,
  fallas,
  fotos,
  nombres,
}: {
  pedidoId: string;
  control: ControlCalidad;
  titulo: string;
  detalle: string;
  fallas: FallaCalidad[];
  fotos: Foto[];
  nombres: Record<string, string>;
}) {
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendiente, iniciar] = useTransition();
  const abiertas = fallas.filter((f) => f.estado === 'abierta');
  const fotosMesa = fotos.filter((f) => f.control_id === control.id);
  const embalada = control.estado === 'embalada';

  function correr(accion: () => Promise<Resultado>) {
    setResultado(null);
    iniciar(async () => {
      const r = await accion();
      setResultado(r);
      if (!r.error) setTexto('');
    });
  }

  return (
    <section className={`card emb-mesa emb-mesa-${control.estado}`}>
      <div className="emb-mesa-cabecera">
        <span className="emb-mesa-nombre">
          <strong>{titulo}</strong>
          {detalle && <span className="small quiet">{detalle}</span>}
        </span>
        <span className={`chip emb-chip-${control.estado}`}>{NOMBRE_ESTADO_CONTROL[control.estado]}</span>
      </div>

      <div className="seccion emb-mesa-cuerpo">
        {embalada ? (
          <>
            <p className="small" style={{ margin: 0 }}>
              Embalada{control.embalado_por ? ` por ${nombres[control.embalado_por] ?? '—'}` : ''}
              {control.embalado_en ? ` · ${fechaHora(control.embalado_en)}` : ''}
            </p>
            {control.observaciones && <p className="small quiet" style={{ margin: '4px 0 0' }}>📝 {control.observaciones}</p>}
            <Fotos fotos={fotosMesa} />
            <div className="acciones" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-fantasma btn-chico"
                disabled={pendiente}
                onClick={() => confirm('¿Deshacer? La mesa vuelve a quedar sin embalar.') && correr(() => reabrirControl(control.id))}
              >
                Deshacer
              </button>
            </div>
          </>
        ) : (
          <>
            {abiertas.map((f) => (
              <div key={f.id} className="emb-falla emb-falla-abierta">
                <strong className="small">Problema avisado</strong>
                <p className="small" style={{ margin: '2px 0 0' }}>{f.descripcion}</p>
                <p className="xs faint" style={{ margin: '2px 0 0' }}>
                  {f.reportada_por ? `${nombres[f.reportada_por] ?? '—'} · ` : ''}
                  {fechaHora(f.creado_en)}
                </p>
                <Fotos fotos={fotos.filter((x) => x.falla_id === f.id)} />
              </div>
            ))}

            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={2}
              placeholder={abiertas.length ? '¿Cómo se arregló? (opcional)' : '¿Viste algo mal? Escribilo acá (opcional)'}
              aria-label="Observación"
            />

            {abiertas.length > 0 ? (
              <button
                type="button"
                className="btn btn-primario btn-bloque emb-btn-grande"
                disabled={pendiente}
                onClick={() => correr(() => confirmarEmbalada(control.id, texto, true))}
              >
                {pendiente ? 'Guardando…' : '✓ Ya se arregló, quedó embalada'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primario btn-bloque emb-btn-grande"
                  disabled={pendiente}
                  onClick={() => correr(() => confirmarEmbalada(control.id, texto))}
                >
                  {pendiente ? 'Guardando…' : '✓ Está bien, quedó embalada'}
                </button>
                <button
                  type="button"
                  className="btn btn-bloque emb-btn emb-btn-problema"
                  disabled={pendiente}
                  onClick={() => {
                    if (!texto.trim()) {
                      setResultado({ error: 'Escribí arriba qué tiene la mesa.' });
                      return;
                    }
                    correr(() => reportarFalla(control.id, { categoria: 'otro', gravedad: 'media', descripcion: texto }));
                  }}
                >
                  ⚠ Tiene un problema, no se puede entregar así
                </button>
              </>
            )}

            <div className="acciones">
              <BotonFoto pedidoId={pedidoId} marca={{ control_id: control.id, falla_id: abiertas[0]?.id ?? null }} texto="Foto (opcional)" />
            </div>
            <Fotos fotos={fotosMesa.filter((f) => !f.falla_id)} />
          </>
        )}
        <Mensaje r={resultado} />
      </div>
    </section>
  );
}

// El pedido sigue "En fabricación": quien está en el taller avisa que ya se terminó.
export function MarcarFabricado({ pedidoId, productos, proveedores }: { pedidoId: string; productos: string; proveedores: string }) {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <section className="card card-pad" style={{ marginBottom: 14 }}>
      <div className="etiqueta">Todavía figura en fabricación</div>
      <p className="small" style={{ margin: '4px 0 0' }}>{productos || 'Sin productos cargados'}</p>
      {proveedores && <p className="xs faint" style={{ margin: '2px 0 0' }}>{proveedores}</p>}
      <p className="small quiet" style={{ margin: '8px 0 0' }}>Si ya está terminado, marcalo y después embalá las mesas.</p>
      <button
        type="button"
        className="btn btn-primario btn-bloque emb-btn-grande"
        disabled={pendiente}
        onClick={() => confirm('¿Confirmás que este pedido ya está fabricado?') && iniciar(async () => setResultado(await marcarFabricado(pedidoId)))}
      >
        {pendiente ? 'Guardando…' : '✓ Ya está fabricado'}
      </button>
      <Mensaje r={resultado} />
    </section>
  );
}

// Embala de una vez todas las mesas que no tienen problemas.
export function EmbalarTodo({ pedidoId, cuantas }: { pedidoId: string; cuantas: number }) {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <div style={{ marginBottom: 14 }}>
      <button
        type="button"
        className="btn btn-primario btn-bloque emb-btn-grande"
        style={{ marginTop: 0 }}
        disabled={pendiente}
        onClick={() => iniciar(async () => setResultado(await embalarTodo(pedidoId)))}
      >
        {pendiente ? 'Guardando…' : `✓ Todo bien: embalar las ${cuantas} mesas`}
      </button>
      <Mensaje r={resultado} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Lista de fallas (en la mesa y al pie del pedido)
// ---------------------------------------------------------------------
export function ListaFallas({ fallas, fotos, nombres, compacta = false }: { fallas: FallaCalidad[]; fotos: Foto[]; nombres: Record<string, string>; compacta?: boolean }) {
  const orden = [...fallas].sort((a, b) => (a.estado === b.estado ? 0 : a.estado === 'abierta' ? -1 : 1));
  return (
    <ul className="lista emb-fallas">
      {orden.map((f) => (
        <FilaFalla key={f.id} f={f} fotos={fotos.filter((x) => x.falla_id === f.id)} nombres={nombres} compacta={compacta} />
      ))}
    </ul>
  );
}

function FilaFalla({ f, fotos, nombres, compacta }: { f: FallaCalidad; fotos: Foto[]; nombres: Record<string, string>; compacta: boolean }) {
  const [resolviendo, setResolviendo] = useState(false);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const categoria = CATEGORIAS_FALLA.find((c) => c.id === f.categoria)?.nombre ?? f.categoria;
  const gravedad = GRAVEDADES.find((g) => g.id === f.gravedad)?.nombre ?? f.gravedad;

  return (
    <li className={`emb-falla emb-falla-${f.estado} emb-gravedad-${f.gravedad}`}>
      <div className="acciones" style={{ justifyContent: 'space-between' }}>
        <strong className="small">
          {categoria} · {gravedad}
        </strong>
        <span className={`chip ${f.estado === 'abierta' ? 'chip-atrasado' : 'chip-lista'}`}>{f.estado === 'abierta' ? 'Abierta' : 'Resuelta'}</span>
      </div>
      <p className="small" style={{ margin: '4px 0' }}>{f.descripcion}</p>
      {!compacta && (
        <p className="xs faint" style={{ margin: 0 }}>
          {f.reportada_por ? `${nombres[f.reportada_por] ?? '—'} · ` : ''}
          {fechaHora(f.creado_en)}
        </p>
      )}
      <Fotos fotos={fotos} />
      {f.estado === 'resuelta' && (
        <p className="xs quiet" style={{ margin: '4px 0 0' }}>
          Resuelta{f.resuelta_por ? ` por ${nombres[f.resuelta_por] ?? '—'}` : ''}
          {f.resuelta_en ? ` · ${fechaHora(f.resuelta_en)}` : ''}: {f.resolucion}
        </p>
      )}
      {f.estado === 'abierta' &&
        (resolviendo ? (
          <div className="emb-falla-form">
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} placeholder="Cómo se resolvió (ej: se cambió el vidrio)" autoFocus />
            {error && <p className="error-form">{error}</p>}
            <div className="acciones">
              <button
                type="button"
                className="btn btn-primario emb-btn"
                disabled={pendiente || !texto.trim()}
                onClick={() =>
                  iniciar(async () => {
                    const r = await resolverFalla(f.id, texto);
                    if (r.error) setError(r.error);
                    else setResolviendo(false);
                  })
                }
              >
                {pendiente ? 'Guardando…' : 'Marcar resuelta'}
              </button>
              <button type="button" className="btn btn-fantasma emb-btn" onClick={() => setResolviendo(false)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-chico" style={{ marginTop: 6 }} onClick={() => setResolviendo(true)}>
            Ya está resuelta
          </button>
        ))}
    </li>
  );
}
