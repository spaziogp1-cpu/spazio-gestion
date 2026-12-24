'use client';

import { useRef, useState, useTransition } from 'react';
import { fechaCorta, fechaHora } from '@/lib/fechas';
import type { DatosMes } from '@/lib/finanzas/datos';
import {
  categorias, clave, grupoDe, medios, PAGO_CC, PROVEEDORES_CC, RECIBIDO_CC, resumir, SIN_CATEGORIA,
  type FilaMensual, type Movimiento, type Tipo,
} from '@/lib/finanzas/tipos';
import { plata } from '@/lib/formato';
import { createClient } from '@/lib/supabase/client';
import { borrarMovimiento, conectarHuber, guardarMovimiento, sincronizarAhora, traerMes, verAdjunto, type EstadoFin } from './actions';

const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const mover = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);

export function Finanzas({ inicial, hoy }: { inicial: DatosMes; hoy: string }) {
  const [d, setD] = useState(inicial);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turno = useRef(0);

  async function traer(mes: string) {
    const n = ++turno.current;
    setCargando(true);
    try {
      const nuevo = await traerMes(mes);
      if (n !== turno.current) return; // ya se pidió otro mes
      setD(nuevo);
      setError(null);
      window.history.replaceState(null, '', `/finanzas?mes=${mes}`);
    } catch {
      if (n === turno.current) setError('No se pudo actualizar la pantalla. Revisá la conexión y recargá.');
    }
    if (n === turno.current) setCargando(false);
  }
  // Trae lo guardado ya mismo y, unos segundos después, si llegó a Huber.
  async function alCambiar() {
    await traer(d.mes);
    const n = turno.current;
    setTimeout(() => n === turno.current && traer(d.mes), 5000);
  }

  const delMes = d.anual.filter((f) => f.mes === d.mes);
  const r = resumir(delMes);
  const meses = [...new Set(d.anual.map((f) => f.mes))].sort().reverse();
  const { huber } = d;

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Ingresos y egresos</h1>
          <p className="sub">Privado: solo lo ven Teo y Agui</p>
        </div>
        {huber.conectada && <Sincronizar cuando={huber.ultimoOk ? fechaHora(huber.ultimoOk) : null} alTerminar={() => traer(d.mes)} />}
      </div>

      {(error ?? d.error) && <p className="aviso aviso-mal" style={{ marginBottom: 12 }}>{error ?? d.error}</p>}
      {!huber.conectada && !d.error && <ConectarHuber email={huber.email} alTerminar={() => traer(d.mes)} />}
      {huber.conectada && huber.ultimoError && (
        <p className="aviso aviso-mal" style={{ marginBottom: 12 }}>
          No se pudo sincronizar con Huber: {huber.ultimoError}
          {huber.email && /acceso/.test(huber.ultimoError) ? ` (${huber.email})` : ''} Lo que cargues queda guardado acá y se reintenta solo.
        </p>
      )}

      <nav className="acciones" aria-label="Mes" style={{ marginBottom: 12 }}>
        <button type="button" className="btn btn-chico" onClick={() => traer(mover(d.mes, -1))} aria-label="Mes anterior">
          ‹
        </button>
        <strong style={{ minWidth: 132, textAlign: 'center' }} aria-live="polite">
          {NOMBRES[Number(d.mes.slice(5)) - 1]} {d.mes.slice(0, 4)}
        </strong>
        {d.mes < hoy.slice(0, 7) && (
          <button type="button" className="btn btn-chico" onClick={() => traer(mover(d.mes, 1))} aria-label="Mes siguiente">
            ›
          </button>
        )}
        {cargando && <span className="small quiet">Actualizando…</span>}
      </nav>

      <div className="fin-kpis">
        <Kpi nombre="Ingresos" valor={r.ingresos} color="var(--ok)" />
        <Kpi nombre="Gastos del negocio" valor={r.gastos} pie={`${plata(r.variables)} variables · ${plata(r.fijos)} fijos`} />
        <Kpi nombre="Resultado" valor={r.resultado} color={r.resultado < 0 ? 'var(--danger)' : 'var(--ok)'} pie={`Con retiros de ${plata(r.retiros)}, queda ${plata(r.queda)}`} />
        <Kpi nombre="Ventas del mes" valor={d.ventas.total} pie={`${d.ventas.cantidad} pedidos en la app`} />
      </div>

      <NuevoMovimiento hoy={hoy} alCambiar={alCambiar} />

      <div className="grid-ficha">
        <div className="col" style={{ minWidth: 0 }}>
          <Movimientos key={d.mes} movs={d.movs} hoy={hoy} alCambiar={alCambiar} />
        </div>
        <div className="col" style={{ minWidth: 0 }}>
          <PorCategoria filas={delMes} />
          {meses.length > 1 && (
            <section className="card">
              <div className="card-titulo">
                <h2>Mes a mes</h2>
              </div>
              <div className="seccion" style={{ overflowX: 'auto' }}>
                <table className="tabla fin-meses">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      <th className="der">Ingresos</th>
                      <th className="der">Gastos</th>
                      <th className="der">Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meses.map((m) => {
                      const x = resumir(d.anual.filter((f) => f.mes === m));
                      return (
                        <tr key={m}>
                          <td>{NOMBRES[Number(m.slice(5)) - 1]}</td>
                          <td className="der num">{plata(x.ingresos)}</td>
                          <td className="der num">{plata(x.gastos)}</td>
                          <td className="der num" style={{ color: x.resultado < 0 ? 'var(--danger)' : 'var(--ok)' }}>{plata(x.resultado)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {d.sinFecha > 0 && (
            <p className="small quiet">
              {d.sinFecha === 1 ? 'Hay 1 fila en Huber sin fecha: no entra' : `Hay ${d.sinFecha} filas en Huber sin fecha: no entran`} en ningún mes.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function Kpi({ nombre, valor, pie, color }: { nombre: string; valor: number; pie?: string; color?: string }) {
  return (
    <div className="card card-pad">
      <div className="quiet small">{nombre}</div>
      <div className="fin-monto num" style={{ color }}>{plata(valor)}</div>
      {pie && <div className="xs quiet">{pie}</div>}
    </div>
  );
}

/** Corre una acción del servidor y muestra el resultado. */
function useAccion(alTerminar: () => void) {
  const [ocupado, setOcupado] = useState(false);
  const [r, setR] = useState<EstadoFin>({});
  async function correr(f: () => Promise<EstadoFin>) {
    setOcupado(true);
    setR(await f().catch(() => ({ error: 'Se cortó la conexión. Probá de nuevo.' })));
    setOcupado(false);
    alTerminar();
  }
  return { ocupado, r, correr };
}

function ConectarHuber({ email, alTerminar }: { email: string | null; alTerminar: () => void }) {
  const { ocupado: conectando, r: estado, correr } = useAccion(alTerminar);
  const [link, setLink] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => conectarHuber(link));
      }}
      className="card card-pad form-bloque" style={{ marginBottom: 12 }}>
      <h2>Conectar la planilla Huber</h2>
      <p className="small">
        Pegá el link de la planilla y la app trae todo lo anotado. {email && <>Si no la puede abrir, compartila como Editor con <strong style={{ overflowWrap: 'anywhere' }}>{email}</strong>.</>}
      </p>
      <div className="campo">
        <label htmlFor="fin-link">Link de Huber</label>
        <input id="fin-link" name="link" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" required />
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      <div>
        <button className="btn btn-primario" disabled={conectando}>
          {conectando ? 'Trayendo todo…' : 'Conectar'}
        </button>
      </div>
    </form>
  );
}

function Sincronizar({ cuando, alTerminar }: { cuando: string | null; alTerminar: () => void }) {
  const { ocupado: pendiente, r, correr } = useAccion(alTerminar);
  return (
    <div style={{ textAlign: 'right' }}>
      <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => correr(sincronizarAhora)}>
        {pendiente ? 'Actualizando…' : 'Actualizar con Huber'}
      </button>
      <div className="xs quiet" role="status" style={{ marginTop: 4, color: r.error ? 'var(--danger)' : undefined }}>
        {r.error ?? r.ok ?? (cuando ? `Al día: ${cuando}` : '')}
      </div>
    </div>
  );
}

function NuevoMovimiento({ hoy, alCambiar }: { hoy: string; alCambiar: () => void }) {
  const [abierto, setAbierto] = useState<Tipo | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  if (abierto)
    return (
      <section className="card card-pad" style={{ margin: '12px 0', maxWidth: 640 }}>
        <FormMovimiento
          key={abierto}
          tipo={abierto}
          hoy={hoy}
          alCerrar={(msg) => {
            setAbierto(null);
            setOk(msg ?? null);
            if (msg) alCambiar();
          }}
        />
      </section>
    );
  return (
    <div className="acciones" style={{ margin: '12px 0' }}>
      <button type="button" className="btn btn-primario" onClick={() => setAbierto('egreso')}>
        + Egreso
      </button>
      <button type="button" className="btn" onClick={() => setAbierto('ingreso')}>
        + Ingreso
      </button>
      {ok && (
        <span className="small" role="status" style={{ color: 'var(--ok)' }}>
          {ok}
        </span>
      )}
    </div>
  );
}

function FormMovimiento({ tipo, m, hoy, alCerrar }: { tipo: Tipo; m?: Movimiento; hoy: string; alCerrar: (msg?: string) => void }) {
  const [estado, setEstado] = useState<EstadoFin>({});
  const [guardando, setGuardando] = useState(false);
  // Mismo id en cada intento: si se corta la conexión y se vuelve a tocar Guardar, no se carga dos veces.
  const [idNuevo] = useState(() => crypto.randomUUID());
  const [categoria, setCategoria] = useState(m ? (m.categoria ?? SIN_CATEGORIA) : '');
  const [adjunto, setAdjunto] = useState<{ ruta: string; nombre: string } | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = (x: string) => `fin-${x}-${m?.id ?? 'n'}`;
  const pideProveedor = tipo === 'egreso' && [PAGO_CC, RECIBIDO_CC, 'Proveedores'].includes(categoria);
  const conMedio = categoria !== RECIBIDO_CC;

  async function mandar(confirmado: boolean) {
    if (guardando || !form.current?.reportValidity()) return;
    const fd = new FormData(form.current);
    fd.set('tipo', tipo);
    fd.set('confirmado', confirmado ? '1' : '');
    if (adjunto) {
      fd.set('adjunto_ruta', adjunto.ruta);
      fd.set('adjunto_nombre', adjunto.nombre);
    }
    fd.set('id_nuevo', idNuevo);
    setGuardando(true);
    setEstado({});
    let r: EstadoFin;
    try {
      r = await guardarMovimiento(m?.id ?? null, fd);
    } catch {
      r = { error: 'Se cortó la conexión. Volvé a tocar Guardar: no se carga dos veces.' };
    }
    setGuardando(false);
    if (r.ok) {
      alCerrar(r.ok);
    } else setEstado(r);
  }

  async function subir(f: File | undefined) {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return setErrorFoto('El archivo pesa más de 20 MB.');
    setErrorFoto(null);
    setSubiendo(true);
    const limpio = f.name.normalize('NFD').replace(/[^\w.-]+/g, '_');
    const ruta = `${crypto.randomUUID()}-${limpio}`;
    const { error } = await createClient().storage.from('finanzas').upload(ruta, f, { contentType: f.type || undefined });
    setSubiendo(false);
    if (archivo.current) archivo.current.value = '';
    if (error) return setErrorFoto('No se pudo subir. Probá de nuevo.');
    setAdjunto({ ruta, nombre: f.name });
  }

  return (
    <form
      ref={form}
      className="form-bloque"
      onSubmit={(e) => {
        e.preventDefault();
        mandar(false);
      }}
    >
      <h2>{m ? 'Corregir' : 'Nuevo'} {tipo}</h2>
      <div className="fila fila-2m">
        <div className="campo">
          <label htmlFor={id('monto')}>Monto</label>
          <input
            id={id('monto')} name="monto" type="text" inputMode="decimal" className="num" placeholder="$" required autoFocus={!m}
            defaultValue={m?.monto != null ? String(m.monto).replace('.', ',') : ''}
          />
        </div>
        <div className="campo">
          <label htmlFor={id('fecha')}>Fecha</label>
          <input id={id('fecha')} name="fecha" type="date" max={hoy} defaultValue={m ? (m.fecha ?? '') : hoy} required />
        </div>
      </div>
      <div className="fila fila-2m">
        <div className="campo">
          <label htmlFor={id('cat')}>Categoría</label>
          <select id={id('cat')} name="categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} required>
            <option value="" disabled>Elegí…</option>
            {categorias(tipo).map((c) => (
              <option key={c} value={c}>{c === RECIBIDO_CC ? `${c} (mercadería recibida)` : c}</option>
            ))}
            <option value={SIN_CATEGORIA}>{SIN_CATEGORIA} (cambio de efectivo, dólares)</option>
          </select>
        </div>
        {conMedio && (
          <div className="campo">
            <label htmlFor={id('medio')}>{tipo === 'ingreso' ? 'Dónde entró' : 'De dónde salió'}</label>
            <select id={id('medio')} name="medio" defaultValue={m?.medio ?? ''} required>
              <option value="" disabled>Elegí…</option>
              {medios(tipo).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      {pideProveedor && (
        <div className="campo">
          <label htmlFor={id('prov')}>Proveedor{categoria === 'Proveedores' ? ' (opcional)' : ''}</label>
          <select id={id('prov')} name="proveedor" defaultValue={m?.proveedor ?? ''} required={categoria !== 'Proveedores'}>
            <option value="">Elegí…</option>
            {PROVEEDORES_CC.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>
      )}
      <div className="campo">
        <label htmlFor={id('desc')}>{tipo === 'ingreso' ? 'Cliente o detalle' : 'Detalle'}</label>
        <input id={id('desc')} name="descripcion" type="text" maxLength={500} defaultValue={m?.descripcion ?? ''} />
      </div>
      {m?.nota && (
        <div className="campo">
          <label htmlFor={id('nota')}>Nota</label>
          <input id={id('nota')} name="nota" type="text" maxLength={500} defaultValue={m.nota} />
        </div>
      )}
      <div className="acciones">
        <input ref={archivo} type="file" accept="image/*,application/pdf" hidden onChange={(e) => subir(e.target.files?.[0])} />
        <button type="button" className="btn btn-chico" disabled={subiendo} onClick={() => archivo.current?.click()}>
          {subiendo ? 'Subiendo…' : adjunto || m?.adjunto_ruta ? 'Cambiar comprobante' : '+ Foto o PDF del comprobante'}
        </button>
        {adjunto && <span className="small quiet">{adjunto.nombre}</span>}
        {errorFoto && <span className="small" style={{ color: 'var(--danger)' }}>{errorFoto}</span>}
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.repetido && (
        <p className="aviso" role="status" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>
          {estado.repetido}{' '}
          <button type="button" className="btn btn-chico" disabled={guardando} onClick={() => mandar(true)}>
            Sí, guardar igual
          </button>
        </p>
      )}
      <div className="acciones">
        <button className="btn btn-primario" disabled={guardando || subiendo}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="btn" onClick={() => alCerrar()}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Movimientos({ movs, hoy, alCambiar }: { movs: Movimiento[]; hoy: string; alCambiar: () => void }) {
  const [ver, setVer] = useState<'todos' | Tipo>('todos');
  const [q, setQ] = useState('');
  const [editando, setEditando] = useState<string | null>(null);
  const [cuantos, setCuantos] = useState(60);
  const palabras = clave(q).split(' ').filter(Boolean);
  const lista = movs.filter(
    (m) =>
      (ver === 'todos' || m.tipo === ver) &&
      palabras.every((p) => clave([m.categoria ?? SIN_CATEGORIA, m.proveedor, m.medio, m.descripcion, m.nota, m.monto].filter(Boolean).join(' ')).includes(p)),
  );
  return (
    <section className="card">
      <div className="card-titulo">
        <h2>Movimientos</h2>
        <span className="quiet small">{lista.length}</span>
      </div>
      <div className="seccion">
        <div className="filtros" style={{ marginBottom: 10 }}>
          {(['todos', 'egreso', 'ingreso'] as const).map((t) => (
            <button key={t} type="button" className="filtro" aria-current={ver === t ? 'true' : undefined} onClick={() => setVer(t)}>
              {t === 'todos' ? 'Todos' : t === 'egreso' ? 'Egresos' : 'Ingresos'}
            </button>
          ))}
        </div>
        <input type="search" aria-label="Buscar movimientos" placeholder="Buscar cliente, categoría, cuenta…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {lista.length === 0 ? (
        <p className="vacio">{movs.length ? 'Nada coincide con la búsqueda.' : 'Todavía no hay movimientos este mes.'}</p>
      ) : (
        <ul className="lista">
          {lista.slice(0, cuantos).map((m) => (
            <li key={m.id}>
              {editando === m.id ? (
                <div className="seccion" style={{ borderBottom: '1px solid var(--line)' }}>
                  <FormMovimiento tipo={m.tipo} m={m} hoy={hoy} alCerrar={(msg) => {
                      setEditando(null);
                      if (msg) alCambiar();
                    }}
                  />
                  <Borrar
                    id={m.id}
                    alBorrar={() => {
                      setEditando(null);
                      alCambiar();
                    }}
                  />
                </div>
              ) : (
                <FilaMovimiento m={m} alEditar={() => setEditando(m.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {lista.length > cuantos && (
        <div className="seccion">
          <button type="button" className="btn btn-bloque" onClick={() => setCuantos((n) => n + 100)}>
            Ver más ({lista.length - cuantos})
          </button>
        </div>
      )}
    </section>
  );
}

function FilaMovimiento({ m, alEditar }: { m: Movimiento; alEditar: () => void }) {
  const aparte = grupoDe(m.tipo, m.categoria) === 'aparte';
  const titulo = m.descripcion ?? m.proveedor ?? m.categoria ?? SIN_CATEGORIA;
  const detalle = [m.categoria ?? SIN_CATEGORIA, m.descripcion ? m.proveedor : null, m.medio === '-' ? null : m.medio].filter((x) => x && x !== titulo);
  return (
    <div className="fin-fila">
      <button type="button" className="fin-fila-btn" onClick={alEditar} aria-label={`Corregir ${titulo}`}>
        <span className="fin-fila-txt">
          <span style={{ fontWeight: 600 }}>{titulo}</span>
          <span className="small quiet">
            {[fechaCorta(m.fecha), ...detalle].join(' · ')}
            {m.pendiente && ' · falta en Huber'}
          </span>
          {m.nota && <span className="xs quiet">{m.nota}</span>}
        </span>
        <span className="num" style={{ fontWeight: 600, whiteSpace: 'nowrap', color: aparte ? 'var(--ink-3)' : m.tipo === 'ingreso' ? 'var(--ok)' : undefined }}>
          {m.monto == null ? <span style={{ color: 'var(--warn)' }}>sin monto</span> : `${m.tipo === 'ingreso' ? '+' : '−'}${plata(m.monto)}`}
        </span>
      </button>
      {m.adjunto_ruta && <VerAdjunto id={m.id} />}
    </div>
  );
}

function VerAdjunto({ id }: { id: string }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-texto btn-chico"
      disabled={pendiente}
      onClick={() => {
        // La pestaña se abre con el clic: si se abre después de esperar, el celular la bloquea.
        const w = window.open('', '_blank');
        iniciar(async () => {
          const r = await verAdjunto(id);
          if (r.url && w) w.location.href = r.url;
          else {
            w?.close();
            setError(true);
          }
        });
      }}
    >
      {error ? 'No se pudo abrir' : 'Ver comprobante'}
    </button>
  );
}

function Borrar({ id, alBorrar }: { id: string; alBorrar: () => void }) {
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function borrar() {
    if (!confirm('¿Borrar este movimiento? También se borra de Huber.')) return;
    setPendiente(true);
    const r = await borrarMovimiento(id).catch(() => ({ error: 'Se cortó la conexión. Probá de nuevo.' }));
    setPendiente(false);
    if (r.error) setError(r.error);
    else alBorrar();
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        className="btn btn-fantasma btn-chico btn-peligro"
        disabled={pendiente}
        onClick={borrar}
      >
        {pendiente ? 'Borrando…' : 'Borrar'}
      </button>
      {error && <span className="small" style={{ color: 'var(--danger)' }}>{error}</span>}
    </div>
  );
}

function PorCategoria({ filas }: { filas: FilaMensual[] }) {
  const egresos = filas.filter((f) => f.tipo === 'egreso').sort((a, b) => Number(b.total) - Number(a.total));
  const cuentan = egresos.filter((f) => grupoDe('egreso', f.categoria) !== 'aparte');
  const aparte = egresos.filter((f) => grupoDe('egreso', f.categoria) === 'aparte');
  const max = Math.max(1, ...cuentan.map((f) => Number(f.total)));
  if (!egresos.length) return null;
  return (
    <section className="card">
      <div className="card-titulo">
        <h2>En qué se fue</h2>
      </div>
      <div className="seccion barras">
        {cuentan.map((f) => (
          <div key={f.categoria}>
            <div className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
              <span>{f.categoria}</span>
              <span className="num">{plata(f.total)}</span>
            </div>
            <div className="barra-pista">
              <span className="barra-relleno" style={{ width: `${(Number(f.total) / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      {aparte.length > 0 && (
        <div className="seccion">
          <p className="small quiet" style={{ marginBottom: 6 }}>No cuentan en el resultado, igual que en Huber:</p>
          {aparte.map((f) => (
            <div key={f.categoria ?? 'sin'} className="small quiet" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{f.categoria === RECIBIDO_CC ? 'Mercadería recibida en CC' : (f.categoria ?? SIN_CATEGORIA)}</span>
              <span className="num">{plata(f.total)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
