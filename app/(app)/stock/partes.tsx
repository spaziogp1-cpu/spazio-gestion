'use client';

import Link from 'next/link';
import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { MATERIALES_SUGERIDOS, nombreDe, PRODUCTOS_SUGERIDOS, UBICACIONES_STOCK } from '@/lib/constantes';
import { plata } from '@/lib/formato';
import { createClient } from '@/lib/supabase/client';
import type { MuebleStock } from '@/lib/tipos';
import { ajustarCantidad, borrarMueble, guardarMueble, type EstadoStock } from './actions';

export function describirMueble(m: Pick<MuebleStock, 'producto' | 'modelo'>) {
  return [m.producto, m.modelo].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------
// Alta / edición de un mueble
// ---------------------------------------------------------------------
export function FormMueble({ m, fotoActual, alCerrar }: { m?: MuebleStock; fotoActual?: string | null; alCerrar?: () => void }) {
  const editando = Boolean(m);
  const [abierto, setAbierto] = useState(editando);
  const [estado, accion, guardando] = useActionState<EstadoStock, FormData>(guardarMueble.bind(null, m?.id ?? null), {});
  const form = useRef<HTMLFormElement>(null);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [foto, setFoto] = useState<{ ruta: string; vista: string } | null>(null);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);

  useEffect(() => {
    if (!estado.ok) return;
    form.current?.reset();
    setFoto(null);
    setQuitarFoto(false);
    if (editando) alCerrar?.();
    else setAbierto(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  async function subirFoto(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) {
      setErrorFoto('La foto pesa más de 20 MB.');
      return;
    }
    setErrorFoto(null);
    setSubiendo(true);
    const limpio = f.name.normalize('NFD').replace(/[^\w.-]+/g, '_');
    const ruta = `stock/${crypto.randomUUID()}-${limpio}`;
    const { error } = await createClient().storage.from('archivos').upload(ruta, f, { contentType: f.type || undefined });
    setSubiendo(false);
    if (inputFoto.current) inputFoto.current.value = '';
    if (error) {
      setErrorFoto('No se pudo subir la foto. Probá de nuevo.');
      return;
    }
    setFoto({ ruta, vista: URL.createObjectURL(f) });
    setQuitarFoto(false);
  }

  if (!abierto)
    return (
      <div className="acciones" style={{ marginBottom: 12, alignItems: 'center' }}>
        <button type="button" className="btn btn-primario" onClick={() => setAbierto(true)}>
          + Cargar mueble
        </button>
        {estado.ok && <span className="small" style={{ color: 'var(--ok)' }}>{estado.ok}</span>}
      </div>
    );

  const vista = foto?.vista ?? (quitarFoto ? null : fotoActual);

  return (
    <section className={editando ? 'form-bloque' : 'card card-pad'} style={editando ? undefined : { marginBottom: 12, maxWidth: 640 }}>
      <form
        ref={form}
        className="form-bloque"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          startTransition(() => accion(fd));
        }}
      >
        {!editando && (
          <div>
            <h2>Cargar mueble en stock</h2>
            <p className="quiet small">Muebles ya hechos, listos para vender y entregar en el momento.</p>
          </div>
        )}
        <input type="hidden" name="foto_ruta" value={foto?.ruta ?? ''} />
        <input type="hidden" name="quitar_foto" value={quitarFoto ? '1' : ''} />

        <datalist id="stock-productos">
          {PRODUCTOS_SUGERIDOS.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <datalist id="stock-materiales">
          {MATERIALES_SUGERIDOS.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>

        <div className="fila fila-2m">
          <div className="campo">
            <label htmlFor={`st-producto-${m?.id ?? 'n'}`}>Producto</label>
            <input id={`st-producto-${m?.id ?? 'n'}`} name="producto" list="stock-productos" placeholder="mesa ratona" defaultValue={m?.producto} required autoFocus={!editando} />
          </div>
          <div className="campo">
            <label htmlFor={`st-modelo-${m?.id ?? 'n'}`}>Modelo</label>
            <input id={`st-modelo-${m?.id ?? 'n'}`} name="modelo" placeholder="lucero, eclipse…" defaultValue={m?.modelo ?? ''} />
          </div>
        </div>
        <div className="fila fila-2m">
          <div className="campo">
            <label htmlFor={`st-medidas-${m?.id ?? 'n'}`}>Medidas</label>
            <input id={`st-medidas-${m?.id ?? 'n'}`} name="medidas" className="mono" placeholder="120x60x40" defaultValue={m?.medidas ?? ''} />
          </div>
          <div className="campo">
            <label htmlFor={`st-color-${m?.id ?? 'n'}`}>Color</label>
            <input id={`st-color-${m?.id ?? 'n'}`} name="color" placeholder="bronce, rosa…" defaultValue={m?.color ?? ''} />
          </div>
        </div>
        <div className="fila fila-2m">
          <div className="campo">
            <label htmlFor={`st-precio-${m?.id ?? 'n'}`}>Precio de venta</label>
            <input
              id={`st-precio-${m?.id ?? 'n'}`}
              name="precio"
              inputMode="numeric"
              className="num"
              placeholder="$"
              defaultValue={m?.precio != null ? String(Math.round(Number(m.precio))) : ''}
            />
          </div>
          {editando ? (
            <div className="campo">
              <span className="etiqueta">Cantidad</span>
              <span className="small quiet" style={{ paddingTop: 8 }}>
                {m!.cantidad} · se cambia con − / + en la tarjeta
              </span>
            </div>
          ) : (
            <div className="campo">
              <label htmlFor="st-cantidad-n">Cantidad</label>
              <input id="st-cantidad-n" name="cantidad" type="number" inputMode="numeric" min={1} defaultValue={1} />
            </div>
          )}
        </div>

        <div className="campo">
          <span className="etiqueta">Dónde está</span>
          <div className="segmentado">
            {UBICACIONES_STOCK.map((u) => (
              <label key={u.id}>
                <input type="radio" name="ubicacion" value={u.id} defaultChecked={(m?.ubicacion ?? 'showroom') === u.id} />
                {u.nombre}
              </label>
            ))}
          </div>
        </div>

        <details className="mas" open={Boolean(m && (m.material || m.puntas || m.tapa))}>
          <summary>Material, puntas y tapa</summary>
          <div className="fila fila-3" style={{ marginTop: 8 }}>
            <div className="campo">
              <label>Material</label>
              <input name="material" list="stock-materiales" placeholder="10mm, 5+5" defaultValue={m?.material ?? ''} />
            </div>
            <div className="campo">
              <label>Puntas</label>
              <input name="puntas" placeholder="rectas" defaultValue={m?.puntas ?? ''} />
            </div>
            <div className="campo">
              <label>Tapa</label>
              <input name="tapa" placeholder="c/ insertos" defaultValue={m?.tapa ?? ''} />
            </div>
          </div>
        </details>

        <div className="campo">
          <span className="etiqueta">Foto</span>
          {vista && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={vista} alt="" className="stock-foto-vista" />
          )}
          <div className="acciones">
            <input ref={inputFoto} type="file" accept="image/*" hidden onChange={(e) => subirFoto(e.target.files)} />
            <button type="button" className="btn btn-chico" disabled={subiendo} onClick={() => inputFoto.current?.click()}>
              {subiendo ? 'Subiendo…' : vista ? 'Cambiar foto' : '+ Sacar o elegir foto'}
            </button>
            {vista && (
              <button
                type="button"
                className="btn btn-fantasma btn-chico btn-peligro"
                onClick={() => {
                  setFoto(null);
                  setQuitarFoto(true);
                }}
              >
                Quitar foto
              </button>
            )}
          </div>
          {errorFoto && <span className="ayuda" style={{ color: 'var(--danger)' }}>{errorFoto}</span>}
        </div>

        <label className="acciones" style={{ alignItems: 'flex-start', gap: 8 }}>
          <input type="checkbox" name="descuento_automatico" defaultChecked={Boolean(m?.descuento_automatico)} style={{ marginTop: 3 }} />
          <span className="small">
            Se descuenta solo: cada venta que lleve este producto (desde el formulario, Tienda Nube o el asistente) baja una unidad de acá.
          </span>
        </label>

        <div className="campo">
          <label htmlFor={`st-notas-${m?.id ?? 'n'}`}>Notas</label>
          <textarea id={`st-notas-${m?.id ?? 'n'}`} name="notas" placeholder="Detalle, raspón, es la de exhibición…" defaultValue={m?.notas ?? ''} />
        </div>

        {estado.error && <p className="error-form">{estado.error}</p>}
        <div className="acciones">
          <button className="btn btn-primario" disabled={guardando || subiendo}>
            {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Cargar en stock'}
          </button>
          <button type="button" className="btn" onClick={() => (editando ? alCerrar?.() : setAbierto(false))}>
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------
// Tarjeta de un mueble en stock
// ---------------------------------------------------------------------
export function TarjetaMueble({ m, foto, esAdmin }: { m: MuebleStock; foto: string | null; esAdmin: boolean }) {
  const [editando, setEditando] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const agotado = m.cantidad <= 0;

  const ajustar = (cambio: number) =>
    iniciar(async () => {
      const r = await ajustarCantidad(m.id, cambio);
      setMsg(r.error ?? null);
    });

  if (editando)
    return (
      <div className="card card-pad">
        <FormMueble m={m} fotoActual={foto} alCerrar={() => setEditando(false)} />
      </div>
    );

  const detalle = [m.medidas, m.color, m.material, m.puntas, m.tapa].filter(Boolean).join(' · ');

  return (
    <article className="card stock-tarjeta" style={agotado ? { opacity: 0.65 } : undefined}>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt={describirMueble(m)} className="stock-foto" loading="lazy" />
      ) : (
        <div className="stock-foto stock-foto-vacia">Sin foto</div>
      )}
      <div className="card-pad form-bloque" style={{ gap: 8 }}>
        <div className="acciones" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <strong style={{ textTransform: 'capitalize' }}>{describirMueble(m)}</strong>
          {m.precio != null && <span className="num">{plata(m.precio)}</span>}
        </div>
        {detalle && <div className="small quiet">{detalle}</div>}
        <div className="xs faint">
          {nombreDe(UBICACIONES_STOCK, m.ubicacion)}
          {m.descuento_automatico ? ' · se descuenta solo con cada venta' : ''}
        </div>
        {m.notas && <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{m.notas}</div>}

        <div className="acciones" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="acciones" style={{ alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn btn-chico" aria-label="Restar uno" disabled={pendiente || agotado} onClick={() => ajustar(-1)}>
              −
            </button>
            <span className={agotado ? 'chip chip-cancelado' : 'chip chip-lista'}>{agotado ? 'Agotado' : `${m.cantidad} en stock`}</span>
            <button type="button" className="btn btn-chico" aria-label="Sumar uno" disabled={pendiente} onClick={() => ajustar(1)}>
              +
            </button>
          </div>
          {!agotado && (
            <Link href={`/pedidos/nuevo?stock=${m.id}`} className="btn btn-primario btn-chico">
              Vender
            </Link>
          )}
        </div>
        {msg && <span className="xs" style={{ color: 'var(--danger)' }}>{msg}</span>}

        <div className="acciones">
          <button type="button" className="btn btn-fantasma btn-chico" onClick={() => setEditando(true)}>
            Editar
          </button>
          {esAdmin && (
            <button
              type="button"
              className="btn btn-fantasma btn-chico btn-peligro"
              disabled={pendiente}
              onClick={() =>
                confirm(`¿Borrar ${describirMueble(m)} del stock? Se pierde también su historial.`) &&
                iniciar(async () => {
                  const r = await borrarMueble(m.id);
                  setMsg(r.error ?? null);
                })
              }
            >
              Borrar
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
