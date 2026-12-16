'use client';

import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { hoyAR } from '@/lib/fechas';
import { borrarPagoProveedor, registrarPagoProveedor, type EstadoProv } from '../actions';

const MEDIOS = ['Transferencia', 'Efectivo', 'Cheque', 'Mercado Pago'];

export function FormPagoProveedor({ proveedorId, nombre, saldo }: { proveedorId: string; nombre: string; saldo: number }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, accion, guardando] = useActionState<EstadoProv, FormData>(registrarPagoProveedor.bind(null, proveedorId), {});
  const [medio, setMedio] = useState(MEDIOS[0]);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (estado.ok) {
      form.current?.reset();
      setAbierto(false);
    }
  }, [estado]);

  if (!abierto)
    return (
      <div className="acciones" style={{ alignItems: 'center' }}>
        <button type="button" className="btn btn-primario" onClick={() => setAbierto(true)}>
          + Registrar pago a {nombre}
        </button>
        {estado.ok && <span className="small" style={{ color: 'var(--ok)' }}>{estado.ok}</span>}
      </div>
    );

  return (
    <form
      ref={form}
      className="form-bloque"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set('medio', medio);
        startTransition(() => accion(fd));
      }}
    >
      <div className="fila fila-2m">
        <div className="campo">
          <label htmlFor="pg_monto">Monto pagado</label>
          <input
            id="pg_monto"
            name="monto"
            type="text"
            inputMode="numeric"
            className="num"
            placeholder="$"
            defaultValue={saldo > 0 ? String(Math.round(saldo)) : ''}
            autoFocus
          />
        </div>
        <div className="campo">
          <label htmlFor="pg_fecha">Fecha</label>
          <input id="pg_fecha" name="fecha" type="date" defaultValue={hoyAR()} />
        </div>
      </div>
      <div className="campo">
        <span className="etiqueta">Medio</span>
        <div className="segmentado">
          {MEDIOS.map((m) => (
            <label key={m}>
              <input type="radio" name="medio_radio" value={m} checked={medio === m} onChange={() => setMedio(m)} />
              {m}
            </label>
          ))}
        </div>
      </div>
      <div className="campo">
        <label htmlFor="pg_nota">Nota (opcional)</label>
        <input id="pg_nota" name="nota" type="text" placeholder="Factura 0001-123, pago a cuenta…" />
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      <div className="acciones">
        <button className="btn btn-primario btn-chico" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Registrar pago'}
        </button>
        <button type="button" className="btn btn-chico" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function BorrarPagoProveedor({ id }: { id: string }) {
  const [pendiente, iniciar] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-fantasma btn-chico btn-peligro"
      style={{ minHeight: 24, padding: '0 6px' }}
      disabled={pendiente}
      aria-label="Borrar pago"
      onClick={() => confirm('¿Borrar este pago?') && iniciar(async () => void (await borrarPagoProveedor(id)))}
    >
      ×
    </button>
  );
}
