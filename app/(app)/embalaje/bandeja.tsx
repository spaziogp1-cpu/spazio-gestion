'use client';

import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChipEtapa } from '@/components/pedido-fila';
import { NOMBRE_ESTADO_PEDIDO, VISTAS_BANDEJA, coincideBusqueda, type EstadoPedidoControl, type VistaBandeja } from '@/lib/embalaje';

export type FilaBandeja = {
  id: string;
  numero: number;
  cliente: string;
  productos: string;
  proveedores: string;
  etapa: string;
  envio: string;
  sale: { texto: string; urgente: boolean; dias: number };
  unidades: number;
  embaladas: number;
  problemas: number;
  estado: EstadoPedidoControl;
  vista: VistaBandeja;
  buscar: string;
};

const CLAVE_VISTA = 'embalaje:vista';

export function Bandeja({ filas, verInicial }: { filas: FilaBandeja[]; verInicial: VistaBandeja }) {
  const [ver, setVer] = useState<VistaBandeja>(verInicial);
  const [q, setQ] = useState('');
  const consulta = useDeferredValue(q);
  const input = useRef<HTMLInputElement>(null);

  // Al volver de un pedido, queda en la misma pestaña.
  useEffect(() => {
    try {
      const v = sessionStorage.getItem(CLAVE_VISTA) as VistaBandeja | null;
      if (v && VISTAS_BANDEJA.some((x) => x.id === v) && verInicial === 'trabajar') setVer(v);
    } catch {}
  }, [verInicial]);
  function elegir(v: VistaBandeja) {
    setVer(v);
    try {
      sessionStorage.setItem(CLAVE_VISTA, v);
    } catch {}
  }

  const buscando = consulta.trim().length > 0;
  const cuenta = useMemo(
    () => Object.fromEntries(VISTAS_BANDEJA.map((v) => [v.id, filas.filter((f) => f.vista === v.id).length])) as Record<VistaBandeja, number>,
    [filas],
  );
  // Buscando, se busca en todas las pestañas a la vez.
  const visibles = useMemo(
    () =>
      filas
        .filter((f) => (buscando ? coincideBusqueda(f.buscar, consulta) : f.vista === ver))
        .sort((a, b) => a.sale.dias - b.sale.dias || a.numero - b.numero),
    [filas, buscando, consulta, ver],
  );

  return (
    <>
      <div className="emb-buscador">
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar: número, cliente, modelo, medida, color…"
          aria-label="Buscar pedido"
          autoComplete="off"
          enterKeyHint="search"
        />
        {q && (
          <button
            type="button"
            className="btn btn-fantasma emb-buscador-limpiar"
            aria-label="Borrar búsqueda"
            onClick={() => {
              setQ('');
              input.current?.focus();
            }}
          >
            ✕
          </button>
        )}
      </div>

      {buscando ? (
        <p className="small quiet" style={{ margin: '0 0 10px' }}>
          {visibles.length === 0 ? 'No se encontró nada' : `${visibles.length} ${visibles.length === 1 ? 'pedido' : 'pedidos'}`} en todas las pestañas
        </p>
      ) : (
        <nav className="filtros" aria-label="Vistas">
          {VISTAS_BANDEJA.map((v) => (
            <button key={v.id} type="button" className="filtro" aria-current={ver === v.id ? 'true' : undefined} onClick={() => elegir(v.id)}>
              {v.nombre} <span className="n">{cuenta[v.id]}</span>
            </button>
          ))}
        </nav>
      )}

      {visibles.length === 0 ? (
        <div className="card vacio">
          {buscando
            ? 'Probá con otra palabra: el número, el apellido, el modelo o la medida.'
            : ver === 'trabajar'
              ? 'No hay pedidos fabricados esperando embalaje.'
              : ver === 'fabricando'
                ? 'No hay pedidos en fabricación.'
                : ver === 'fallas'
                  ? 'No hay pedidos con problemas.'
                  : 'Todavía no hay pedidos embalados.'}
        </div>
      ) : (
        <ul className="lista emb-bandeja">
          {visibles.map((f) => (
            <li key={f.id}>
              <Link href={`/embalaje/${f.id}`} className={`card emb-tarjeta${f.estado === 'con_fallas' ? ' emb-tarjeta-falla' : ''}`}>
                <div className="emb-tarjeta-arriba">
                  <span className="emb-numero mono">#{f.numero}</span>
                  <span className={`chip emb-chip-${f.estado}`}>{NOMBRE_ESTADO_PEDIDO[f.estado]}</span>
                </div>
                <div className="emb-cliente">{f.cliente}</div>
                <div className="emb-productos">{f.productos || 'Sin productos cargados'}</div>
                {f.proveedores && <div className="xs faint" style={{ marginTop: 2 }}>{f.proveedores}</div>}
                <div className="emb-meta">
                  <span className={f.sale.urgente ? 'emb-urgente' : undefined}>{f.sale.texto}</span>
                  <span>{f.envio}</span>
                </div>
                <div className="emb-progreso" aria-label={`${f.embaladas} de ${f.unidades} embaladas`}>
                  <div className="emb-progreso-pista">
                    <span style={{ width: `${f.unidades ? Math.round((f.embaladas / f.unidades) * 100) : 0}%` }} />
                  </div>
                  <span className="small num">
                    {f.embaladas}/{f.unidades} embaladas
                  </span>
                </div>
                <div className="acciones emb-etiquetas">
                  <ChipEtapa etapa={f.etapa} />
                  {f.problemas > 0 && (
                    <span className="chip chip-atrasado">
                      {f.problemas} {f.problemas === 1 ? 'problema' : 'problemas'}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
