'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  CATEGORIAS_FALLA,
  GRAVEDADES,
  NOMBRE_ESTADO_CONTROL,
  PUNTOS_CONTROL,
  PUNTOS_EMBALAJE,
  categoriaSugerida,
  faltaParaAprobar,
  faltaParaEmbalar,
  puntosRevisados,
  type Checks,
} from '@/lib/embalaje';
import { fechaHora } from '@/lib/fechas';
import { createClient } from '@/lib/supabase/client';
import type { ControlCalidad, FallaCalidad } from '@/lib/tipos';
import { aprobarControl, embalarControl, guardarRevision, reabrirControl, registrarFoto, reportarFalla, resolverFalla, type Resultado } from '../actions';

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
// Una mesa: revisar → aprobar → embalar
// ---------------------------------------------------------------------
export function MesaControl({
  pedidoId,
  control,
  titulo,
  detalle,
  fallas,
  fotos,
  nombres,
  abiertoInicial,
}: {
  pedidoId: string;
  control: ControlCalidad;
  titulo: string;
  detalle: string;
  fallas: FallaCalidad[];
  fotos: Foto[];
  nombres: Record<string, string>;
  abiertoInicial: boolean;
}) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const [checks, setChecks] = useState<Checks>(control.checks ?? {});
  const [obs, setObs] = useState(control.observaciones ?? '');
  const [embalaje, setEmbalaje] = useState<Record<string, boolean>>(control.checks_embalaje ?? {});
  const [bultos, setBultos] = useState(control.bultos ?? 1);
  const [fallaDe, setFallaDe] = useState<string | null>(null); // punto del control que falló ('' = otra falla)
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendiente, iniciar] = useTransition();

  // Cuando vuelve lo guardado del servidor, la pantalla toma esos valores.
  useEffect(() => {
    setChecks(control.checks ?? {});
    setObs(control.observaciones ?? '');
    setEmbalaje(control.checks_embalaje ?? {});
    setBultos(control.bultos ?? 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.actualizado_en]);

  const abiertas = fallas.filter((f) => f.estado === 'abierta');
  const estado = control.estado;
  const revisando = estado === 'pendiente' || estado === 'en_revision' || estado === 'con_falla';
  const fotosMesa = fotos.filter((f) => f.control_id === control.id && !f.falla_id);

  function correr(accion: () => Promise<Resultado>) {
    setResultado(null);
    iniciar(async () => setResultado(await accion()));
  }

  function marcar(punto: string, valor: 'ok' | 'falla') {
    if (valor === 'falla') {
      setFallaDe(punto);
      return;
    }
    const nuevos = { ...checks, [punto]: 'ok' as const };
    setChecks(nuevos);
    if (fallaDe === punto) setFallaDe(null);
    correr(() => guardarRevision(control.id, nuevos, obs));
  }

  const faltaAprobar = faltaParaAprobar(checks, abiertas.length);
  const faltaEmbalar = faltaParaEmbalar(estado, embalaje, abiertas.length);

  return (
    <section className={`card emb-mesa emb-mesa-${estado}`}>
      <button type="button" className="emb-mesa-cabecera" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto}>
        <span className="emb-mesa-nombre">
          <strong>{titulo}</strong>
          {detalle && <span className="small quiet">{detalle}</span>}
        </span>
        <span className={`chip emb-chip-${estado}`}>{NOMBRE_ESTADO_CONTROL[estado]}</span>
      </button>

      {abierto && (
        <div className="seccion emb-mesa-cuerpo">
          {revisando && (
            <>
              <p className="small quiet" style={{ margin: '0 0 8px' }}>
                Probá cada punto y tocá <strong>Bien</strong> o <strong>Falla</strong>. Revisados {puntosRevisados(checks)} de {PUNTOS_CONTROL.length}.
              </p>
              <ul className="lista emb-checks">
                {PUNTOS_CONTROL.map((pt) => (
                  <li key={pt.id} className={`emb-check emb-check-${checks[pt.id] ?? 'nada'}`}>
                    <div className="emb-check-txt">
                      <strong>{pt.nombre}</strong>
                      <span className="xs quiet">{pt.ayuda}</span>
                    </div>
                    <div className="emb-check-botones">
                      <button type="button" className="btn emb-si" aria-pressed={checks[pt.id] === 'ok'} disabled={pendiente} onClick={() => marcar(pt.id, 'ok')}>
                        ✓ Bien
                      </button>
                      <button type="button" className="btn emb-no" aria-pressed={checks[pt.id] === 'falla'} disabled={pendiente} onClick={() => marcar(pt.id, 'falla')}>
                        ✗ Falla
                      </button>
                    </div>
                    {fallaDe === pt.id && (
                      <FormFalla
                        pedidoId={pedidoId}
                        controlId={control.id}
                        punto={pt.id}
                        onCancelar={() => setFallaDe(null)}
                        onListo={(r) => {
                          setFallaDe(null);
                          setResultado(r);
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>

              {abiertas.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div className="etiqueta" style={{ marginBottom: 6 }}>Fallas sin resolver</div>
                  <ListaFallas fallas={abiertas} fotos={fotos} nombres={nombres} compacta />
                </div>
              )}

              {fallaDe === '' ? (
                <FormFalla
                  pedidoId={pedidoId}
                  controlId={control.id}
                  punto={null}
                  onCancelar={() => setFallaDe(null)}
                  onListo={(r) => {
                    setFallaDe(null);
                    setResultado(r);
                  }}
                />
              ) : (
                <button type="button" className="btn btn-texto btn-chico" style={{ marginTop: 8 }} onClick={() => setFallaDe('')}>
                  + Reportar otra falla
                </button>
              )}

              <div className="campo" style={{ marginTop: 12 }}>
                <label htmlFor={`obs-${control.id}`}>Observaciones (opcional)</label>
                <textarea
                  id={`obs-${control.id}`}
                  value={obs}
                  rows={2}
                  placeholder="Algo para que sepa administración o el fletero"
                  onChange={(e) => setObs(e.target.value)}
                  onBlur={() => obs !== (control.observaciones ?? '') && correr(() => guardarRevision(control.id, checks, obs))}
                />
              </div>

              {faltaAprobar.length > 0 && puntosRevisados(checks) > 0 && <p className="xs quiet" style={{ margin: '10px 0 0' }}>{faltaAprobar.join(' · ')}</p>}
              <button
                type="button"
                className="btn btn-primario btn-bloque emb-btn-grande"
                disabled={pendiente || faltaAprobar.length > 0}
                onClick={() => correr(() => aprobarControl(control.id))}
              >
                {pendiente ? 'Guardando…' : 'Aprobar mesa'}
              </button>
            </>
          )}

          {estado === 'aprobada' && (
            <>
              <p className="small quiet" style={{ margin: '0 0 8px' }}>
                Control aprobado{control.revisado_por ? ` por ${nombres[control.revisado_por] ?? '—'}` : ''}
                {control.revisado_en ? ` · ${fechaHora(control.revisado_en)}` : ''}. Ahora embalala:
              </p>
              <ul className="lista emb-checks">
                {PUNTOS_EMBALAJE.map((pt) => (
                  <li key={pt.id}>
                    <label className={`emb-tilde${embalaje[pt.id] ? ' emb-tilde-on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={Boolean(embalaje[pt.id])}
                        onChange={(e) => setEmbalaje((x) => ({ ...x, [pt.id]: e.target.checked }))}
                      />
                      <span>{pt.nombre}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="emb-bultos">
                <span className="etiqueta">Bultos</span>
                <button type="button" className="btn emb-btn" onClick={() => setBultos((b) => Math.max(1, b - 1))} aria-label="Uno menos">
                  −
                </button>
                <span className="emb-bultos-n num">{bultos}</span>
                <button type="button" className="btn emb-btn" onClick={() => setBultos((b) => Math.min(99, b + 1))} aria-label="Uno más">
                  +
                </button>
              </div>
              <div className="acciones" style={{ marginTop: 10 }}>
                <BotonFoto pedidoId={pedidoId} marca={{ control_id: control.id }} texto="Foto del embalaje" />
              </div>
              <Fotos fotos={fotosMesa} />
              <button
                type="button"
                className="btn btn-primario btn-bloque emb-btn-grande"
                disabled={pendiente || faltaEmbalar.length > 0}
                onClick={() => correr(() => embalarControl(control.id, embalaje, bultos))}
              >
                {pendiente ? 'Guardando…' : 'Confirmar: quedó embalada'}
              </button>
              <div className="acciones" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                <button type="button" className="btn btn-texto btn-chico" onClick={() => setFallaDe('')}>
                  + Reportar una falla
                </button>
                <button type="button" className="btn btn-fantasma btn-chico" disabled={pendiente} onClick={() => correr(() => reabrirControl(control.id))}>
                  Volver a revisar
                </button>
              </div>
              {fallaDe === '' && (
                <FormFalla
                  pedidoId={pedidoId}
                  controlId={control.id}
                  punto={null}
                  onCancelar={() => setFallaDe(null)}
                  onListo={(r) => {
                    setFallaDe(null);
                    setResultado(r);
                  }}
                />
              )}
            </>
          )}

          {estado === 'embalada' && (
            <>
              <p className="small" style={{ margin: 0 }}>
                Embalada{control.embalado_por ? ` por ${nombres[control.embalado_por] ?? '—'}` : ''}
                {control.embalado_en ? ` · ${fechaHora(control.embalado_en)}` : ''}
                {control.bultos ? ` · ${control.bultos} ${control.bultos === 1 ? 'bulto' : 'bultos'}` : ''}
              </p>
              {control.revisado_por && (
                <p className="xs quiet" style={{ margin: '2px 0 0' }}>
                  Control aprobado por {nombres[control.revisado_por] ?? '—'}
                  {control.revisado_en ? ` · ${fechaHora(control.revisado_en)}` : ''}
                </p>
              )}
              {control.observaciones && <p className="small quiet" style={{ margin: '6px 0 0' }}>{control.observaciones}</p>}
              <Fotos fotos={fotosMesa} />
              <div className="acciones" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-fantasma btn-chico"
                  disabled={pendiente}
                  onClick={() => confirm('¿Reabrir esta mesa? Vuelve a quedar sin embalar.') && correr(() => reabrirControl(control.id))}
                >
                  Reabrir
                </button>
                <button type="button" className="btn btn-texto btn-chico" onClick={() => setFallaDe('')}>
                  + Reportar una falla
                </button>
              </div>
              {fallaDe === '' && (
                <FormFalla
                  pedidoId={pedidoId}
                  controlId={control.id}
                  punto={null}
                  onCancelar={() => setFallaDe(null)}
                  onListo={(r) => {
                    setFallaDe(null);
                    setResultado(r);
                  }}
                />
              )}
            </>
          )}

          <div style={{ marginTop: 10 }}>
            <Mensaje r={resultado} />
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------
// Reportar una falla
// ---------------------------------------------------------------------
function FormFalla({
  pedidoId,
  controlId,
  punto,
  onCancelar,
  onListo,
}: {
  pedidoId: string;
  controlId: string;
  punto: string | null;
  onCancelar: () => void;
  onListo: (r: Resultado) => void;
}) {
  const [categoria, setCategoria] = useState(punto ? categoriaSugerida(punto) : 'otro');
  const [gravedad, setGravedad] = useState('media');
  const [descripcion, setDescripcion] = useState('');
  const [archivos, setArchivos] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function guardar() {
    setError(null);
    iniciar(async () => {
      const r = await reportarFalla(controlId, { categoria, gravedad, descripcion, punto });
      if (r.error || !r.id) {
        setError(r.error ?? 'No se pudo registrar la falla.');
        return;
      }
      for (const f of archivos) {
        const e = await subirFoto(pedidoId, f, { control_id: controlId, falla_id: r.id });
        if (e) setError(e);
      }
      router.refresh();
      onListo(r);
    });
  }

  return (
    <div className="emb-falla-form">
      <div className="etiqueta">¿Qué tipo de falla?</div>
      <div className="segmentado">
        {CATEGORIAS_FALLA.map((c) => (
          <label key={c.id}>
            <input type="radio" name={`cat-${controlId}`} checked={categoria === c.id} onChange={() => setCategoria(c.id)} />
            {c.nombre}
          </label>
        ))}
      </div>
      <div className="etiqueta">¿Qué tan grave?</div>
      <div className="segmentado">
        {GRAVEDADES.map((g) => (
          <label key={g.id} title={g.ayuda}>
            <input type="radio" name={`grav-${controlId}`} checked={gravedad === g.id} onChange={() => setGravedad(g.id)} />
            {g.nombre}
          </label>
        ))}
      </div>
      <p className="xs quiet" style={{ margin: 0 }}>{GRAVEDADES.find((g) => g.id === gravedad)?.ayuda}</p>
      <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={2} placeholder="Ej: el vidrio tiene una raya en la esquina" autoFocus />
      <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => setArchivos(Array.from(e.target.files ?? []))} />
      <div className="acciones">
        <button type="button" className="btn emb-btn" onClick={() => input.current?.click()}>
          📷 {archivos.length ? `${archivos.length} foto${archivos.length > 1 ? 's' : ''}` : 'Agregar foto'}
        </button>
      </div>
      {error && <p className="error-form">{error}</p>}
      <div className="acciones">
        <button type="button" className="btn btn-primario emb-btn" disabled={pendiente || !descripcion.trim()} onClick={guardar}>
          {pendiente ? 'Guardando…' : 'Registrar falla'}
        </button>
        <button type="button" className="btn btn-fantasma emb-btn" onClick={onCancelar} disabled={pendiente}>
          Cancelar
        </button>
      </div>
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
