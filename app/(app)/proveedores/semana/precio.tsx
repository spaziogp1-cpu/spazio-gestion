'use client';

import { useState, useTransition } from 'react';
import { plata } from '@/lib/formato';
import { actualizarMonto } from '../actions';

/** Precio del pedido al proveedor, editable desde la planilla semanal. */
export function PrecioSemana({ pedidoId, ppId, precio }: { pedidoId: string | null; ppId: string; precio: number | null }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(precio != null ? String(Math.round(precio)) : '');
  const [error, setError] = useState(false);
  const [pendiente, iniciar] = useTransition();

  const guardar = () =>
    iniciar(async () => {
      const r = await actualizarMonto(pedidoId, ppId, valor);
      setError(!!r.error);
      if (!r.error) setEditando(false);
    });

  if (!editando)
    return (
      <button
        type="button"
        className="btn btn-fantasma btn-chico num"
        style={{ minHeight: 24, padding: '0 4px', color: precio != null ? 'var(--ink)' : 'var(--warn)', fontWeight: precio != null ? 500 : 600 }}
        onClick={() => setEditando(true)}
        title="Precio que nos cobra el proveedor"
      >
        {precio != null ? plata(precio) : '+ precio'}
      </button>
    );

  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <input
        type="text"
        inputMode="numeric"
        className="num"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') guardar();
          if (e.key === 'Escape') setEditando(false);
        }}
        autoFocus
        aria-label="Precio"
        placeholder="$"
        style={{ minHeight: 30, width: 110, borderColor: error ? 'var(--danger)' : undefined }}
      />
      <button type="button" className="btn btn-chico btn-primario" style={{ minHeight: 30 }} disabled={pendiente} onClick={guardar}>
        {pendiente ? '…' : 'OK'}
      </button>
    </span>
  );
}
