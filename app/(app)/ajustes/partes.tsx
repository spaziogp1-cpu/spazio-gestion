'use client';

import { startTransition, useActionState, useState, useTransition } from 'react';
import { cambiarMiContrasena, crearClaveIA, traerDePlanillaOriginal, definirContrasena, enviarmeResumen, guardarMiembro, guardarAvisos, guardarParametros, guardarDriveRemitos, guardarReparto, guardarTurnos, guardarVehiculo, probarGoogleMaps, importarTiendaNube, probarPlanilla, probarReporte, recalcularPlazosCromado, revocarClaveIA, type EstadoAjustes } from './actions';

type Miembro = { id: string; nombre: string; alias_planilla: string | null; email: string; telefono: string | null; rol: string; activo: boolean };

function enviar(accion: (fd: FormData) => void) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => accion(fd));
  };
}

export function FormMiembro({ m, editable }: { m: Miembro | null; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarMiembro.bind(null, m?.id ?? null), {});

  if (!abierto)
    return m ? (
      <div className="item acciones" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontWeight: 600 }}>
            {m.nombre} {m.rol === 'admin' && <span className="chip">admin</span>} {m.rol === 'vendedor' && <span className="chip">vendedor</span>} {!m.activo && <span className="chip chip-cancelado">sin acceso</span>}
          </div>
          <div className="small quiet">{[m.email, m.telefono, m.alias_planilla && `en la planilla: ${m.alias_planilla}`].filter(Boolean).join(' · ')}</div>
        </div>
        {editable && (
          <button type="button" className="btn btn-chico" onClick={() => setAbierto(true)}>
            Editar
          </button>
        )}
      </div>
    ) : editable ? (
      <button type="button" className="btn btn-chico" style={{ marginTop: 8 }} onClick={() => setAbierto(true)}>
        + Agregar persona
      </button>
    ) : null;

  return (
    <form onSubmit={enviar(accion)} className="item form-bloque">
      <div className="fila fila-2">
        <div className="campo">
          <label>Nombre</label>
          <input name="nombre" type="text" defaultValue={m?.nombre} required />
        </div>
        <div className="campo">
          <label>Email con el que entra</label>
          <input name="email" type="email" defaultValue={m?.email} required />
        </div>
      </div>
      <div className="fila fila-2">
        <div className="campo">
          <label>Celular (para WhatsApp)</label>
          <input name="telefono" type="tel" defaultValue={m?.telefono ?? ''} placeholder="11 2345-6789" />
        </div>
        <div className="campo">
          <label>Cómo figura en la planilla</label>
          <input name="alias_planilla" type="text" defaultValue={m?.alias_planilla ?? ''} placeholder="Tete, Agui…" />
        </div>
      </div>
      <div className="acciones" style={{ alignItems: 'center' }}>
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" name="activo" defaultChecked={m?.activo ?? true} /> Tiene acceso
        </label>
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          Rol
          <select name="rol" defaultValue={m?.rol ?? 'equipo'}>
            <option value="equipo">Equipo</option>
            <option value="vendedor">Vendedor (no ve costos)</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      <div className="acciones">
        <button className="btn btn-primario btn-chico" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="btn btn-chico" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </div>
      {m && <ContrasenaDe miembroId={m.id} />}
    </form>
  );
}

export function FormParametros({ valores, editable }: { valores: Record<string, string>; editable: boolean }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarParametros, {});
  return (
    <form onSubmit={enviar(accion)} className="form-bloque">
      <p className="small quiet">
        Días hábiles de producción desde la venta. La fecha límite del pedido usa el máximo; el remito muestra el rango.
      </p>
      <div className="fila fila-2m">
        <div className="campo">
          <label>Sin estructura cromada (días hábiles)</label>
          <div className="acciones">
            <input name="plazo_normal_min" type="number" min={1} defaultValue={valores.plazo_normal_min ?? '20'} disabled={!editable} aria-label="Mínimo" />
            <span>a</span>
            <input name="plazo_normal_max" type="number" min={1} defaultValue={valores.plazo_normal_max ?? '25'} disabled={!editable} aria-label="Máximo" />
          </div>
        </div>
        <div className="campo">
          <label>Con estructura cromada (días hábiles)</label>
          <div className="acciones">
            <input name="plazo_cromado_min" type="number" min={1} defaultValue={valores.plazo_cromado_min ?? '30'} disabled={!editable} aria-label="Mínimo" />
            <span>a</span>
            <input name="plazo_cromado_max" type="number" min={1} defaultValue={valores.plazo_cromado_max ?? '35'} disabled={!editable} aria-label="Máximo" />
          </div>
        </div>
      </div>
      <div className="fila fila-3">
        <div className="campo">
          <label>Avisar antes del vencimiento (días)</label>
          <input name="aviso_dias_antes" type="number" min={0} defaultValue={valores.aviso_dias_antes ?? '3'} disabled={!editable} />
        </div>
      </div>
      <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" name="whatsapp_activo" defaultChecked={valores.whatsapp_activo === 'si'} disabled={!editable} /> Mandar el resumen
        diario por WhatsApp (si no, llega solo por email)
      </label>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {editable && (
        <div>
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            Guardar
          </button>
        </div>
      )}
    </form>
  );
}

export function ProbarResumen() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <div>
        <button
          type="button"
          className="btn"
          disabled={pendiente}
          onClick={() =>
            iniciar(async () => {
              setEstado(await enviarmeResumen());
            })
          }
        >
          {pendiente ? 'Enviando…' : 'Enviarme el resumen de hoy'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

export function ProbarPlanilla() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <div>
        <button type="button" className="btn" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await probarPlanilla()))}>
          {pendiente ? 'Probando…' : 'Probar conexión y escribir pendientes'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

export function ImportarTiendaNube() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <div>
        <button type="button" className="btn" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await importarTiendaNube(7)))}>
          {pendiente ? 'Buscando…' : 'Traer ventas pagadas de los últimos 7 días'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

type ClaveIA = { id: string; nombre: string; ultimos: string; creada_en: string; ultimo_uso: string | null };

export function AsistenteIA({ claves }: { claves: ClaveIA[] }) {
  const [pendiente, iniciar] = useTransition();
  const [nueva, setNueva] = useState<{ clave?: string; url?: string; error?: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const crear = (nombre: string) =>
    iniciar(async () => {
      setCopiado(false);
      setNueva(await crearClaveIA(nombre));
    });
  return (
    <div className="form-bloque">
      {claves.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          {claves.map((c) => (
            <li key={c.id}>
              {c.nombre} · termina en <span className="num">{c.ultimos}</span> ·{' '}
              {c.ultimo_uso ? `usada ${new Date(c.ultimo_uso).toLocaleDateString('es-AR')}` : 'sin usar'}{' '}
              <button type="button" className="btn btn-fantasma btn-chico" disabled={pendiente} onClick={() => iniciar(async () => void (await revocarClaveIA(c.id)))}>
                Revocar
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="acciones">
        <button type="button" className="btn" disabled={pendiente} onClick={() => crear('Claude')}>
          {pendiente ? 'Creando…' : 'Conectar Claude'}
        </button>
        <button type="button" className="btn" disabled={pendiente} onClick={() => crear('ChatGPT')}>
          Conectar ChatGPT
        </button>
      </div>
      {nueva?.error && <p className="error-form">{nueva.error}</p>}
      {nueva?.url && (
        <div className="aviso aviso-ok" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong>Copiá esta dirección ahora: no se vuelve a mostrar.</strong>
          <code style={{ wordBreak: 'break-all', fontSize: 12 }}>{nueva.url}</code>
          <div>
            <button
              type="button"
              className="btn btn-chico"
              onClick={() => {
                void navigator.clipboard?.writeText(nueva.url!).then(() => setCopiado(true));
              }}
            >
              {copiado ? '✓ Copiada' : 'Copiar'}
            </button>
          </div>
          <span className="small">
            En Claude: Configuración → Conectores → Agregar conector personalizado. Nombre: Spazio, URL: esta dirección. Es personal: no la compartas.
          </span>
        </div>
      )}
    </div>
  );
}

// Un admin le define la contraseña inicial a alguien del equipo.
function ContrasenaDe({ miembroId }: { miembroId: string }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(definirContrasena.bind(null, miembroId), {});
  const [valor, setValor] = useState('');
  return (
    <div className="form-bloque" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <div className="campo">
        <label htmlFor={`pass-${miembroId}`}>Contraseña para entrar (mínimo 8 caracteres)</label>
        <div className="acciones" style={{ flexWrap: 'nowrap' }}>
          <input id={`pass-${miembroId}`} type="text" autoComplete="off" value={valor} onChange={(e) => setValor(e.target.value)} />
          <button
            type="button"
            className="btn btn-chico"
            disabled={guardando || valor.length < 8}
            onClick={() => {
              const fd = new FormData();
              fd.set('password', valor);
              startTransition(() => accion(fd));
            }}
          >
            {guardando ? 'Guardando…' : 'Definir'}
          </button>
        </div>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

// Cada persona crea o cambia su propia contraseña.
export function MiContrasena() {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(cambiarMiContrasena, {});
  return (
    <form onSubmit={enviar(accion)} className="form-bloque">
      <div className="fila fila-2">
        <div className="campo">
          <label htmlFor="mi-pass">Contraseña nueva</label>
          <input id="mi-pass" name="password" type="password" autoComplete="new-password" minLength={8} required />
        </div>
        <div className="campo">
          <label htmlFor="mi-pass2">Repetila</label>
          <input id="mi-pass2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
        </div>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
      <div>
        <button className="btn btn-primario btn-chico" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar contraseña'}
        </button>
      </div>
    </form>
  );
}

export function RecalcularCromado() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <p className="small quiet">Pasa los pedidos en curso con estructura cromada a la fecha límite nueva (venta + plazo máximo con cromado).</p>
      <div className="acciones">
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await recalcularPlazosCromado()))}>
          {pendiente ? 'Recalculando…' : 'Recalcular pedidos con cromado'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

export function TraerDeOriginal() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <div className="acciones">
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await traerDePlanillaOriginal(true)))}>
          Ver qué traería
        </button>
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await traerDePlanillaOriginal(false)))}>
          {pendiente ? 'Revisando…' : 'Traer ahora'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

const NOMBRES_DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function FormAvisos({ valores, editable }: { valores: Record<string, string>; editable: boolean }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarAvisos, {});
  const dias = (valores.reporte_dias ?? '1,2,3,4,5,6').split(',').map((d) => d.trim());
  return (
    <form onSubmit={enviar(accion)} className="form-bloque">
      <div className="fila fila-3">
        <div className="campo">
          <label htmlFor="av-manana">Reporte de la mañana</label>
          <input id="av-manana" name="reporte_manana_hora" type="time" step={300} defaultValue={valores.reporte_manana_hora ?? '08:30'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor="av-tarde">Reporte de la tarde</label>
          <input id="av-tarde" name="reporte_tarde_hora" type="time" step={300} defaultValue={valores.reporte_tarde_hora ?? '18:00'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor="av-min">Entregas y visitas (minutos antes)</label>
          <input id="av-min" name="recordatorio_minutos" type="number" min={5} max={240} defaultValue={valores.recordatorio_minutos ?? '40'} disabled={!editable} />
        </div>
      </div>
      <div className="campo" style={{ maxWidth: 260 }}>
        <label htmlFor="av-min-t">Tareas con hora (minutos antes)</label>
        <input id="av-min-t" name="recordatorio_tarea_minutos" type="number" min={5} max={240} defaultValue={valores.recordatorio_tarea_minutos ?? '30'} disabled={!editable} />
      </div>
      <div className="campo">
        <span className="etiqueta">Días con reporte</span>
        <div className="acciones" style={{ gap: 12 }}>
          {NOMBRES_DIAS.map((n, i) => (
            <label key={n} className="small" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" name={`dia_${i + 1}`} defaultChecked={dias.includes(String(i + 1))} disabled={!editable} /> {n}
            </label>
          ))}
        </div>
      </div>
      <div className="campo">
        <label htmlFor="av-zona">Zona horaria</label>
        <input id="av-zona" name="zona_horaria" type="text" defaultValue={valores.zona_horaria ?? 'America/Argentina/Buenos_Aires'} disabled={!editable} />
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {editable && (
        <div>
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            Guardar
          </button>
        </div>
      )}
    </form>
  );
}

export function ProbarReportes() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes & { id?: string }>({});
  const probar = (tipo: 'manana' | 'tarde') => iniciar(async () => setEstado(await probarReporte(tipo)));
  return (
    <div className="form-bloque">
      <div className="acciones">
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => probar('manana')}>
          Ver mi reporte de la mañana
        </button>
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => probar('tarde')}>
          Ver mi reporte de la tarde
        </button>
      </div>
      {estado.ok && (
        <p className="aviso aviso-ok">
          {estado.ok} {estado.id && <a href={`/avisos/${estado.id}`}>Abrirlo</a>}
        </p>
      )}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

export function FormTurnos({ valores, editable }: { valores: Record<string, string>; editable: boolean }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarTurnos, {});
  let horarios: Record<string, string> = {};
  try {
    horarios = JSON.parse(valores.turnos_horarios ?? '{}');
  } catch {
    horarios = {};
  }
  const cerrados = (valores.turnos_cerrados ?? '')
    .split(',')
    .filter(Boolean)
    .map((f) => f.split('-').reverse().join('/'))
    .join('\n');
  return (
    <form onSubmit={enviar(accion)} className="form-bloque">
      <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" name="turnos_activo" defaultChecked={(valores.turnos_activo ?? 'si') === 'si'} disabled={!editable} /> Tomar turnos online
      </label>
      <div className="campo">
        <span className="etiqueta">Horario de atención</span>
        {NOMBRES_DIAS.map((n, i) => {
          const [desde, hasta] = (horarios[String(i + 1)] ?? '').split('-');
          return (
            <div key={n} className="acciones" style={{ gap: 8, alignItems: 'center' }}>
              <label className="small" style={{ display: 'flex', gap: 4, alignItems: 'center', width: 64 }}>
                <input type="checkbox" name={`abre_${i + 1}`} defaultChecked={Boolean(desde)} disabled={!editable} /> {n}
              </label>
              <input type="time" step={900} name={`desde_${i + 1}`} defaultValue={desde || '10:00'} disabled={!editable} style={{ width: 120 }} aria-label={`${n} desde`} />
              <span className="quiet small">a</span>
              <input type="time" step={900} name={`hasta_${i + 1}`} defaultValue={hasta || '18:00'} disabled={!editable} style={{ width: 120 }} aria-label={`${n} hasta`} />
            </div>
          );
        })}
      </div>
      <div className="fila fila-2">
        <div className="campo">
          <label htmlFor="tu-dur">Duración de cada turno (minutos)</label>
          <input id="tu-dur" name="turnos_duracion" type="number" min={10} max={240} step={5} defaultValue={valores.turnos_duracion ?? '30'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor="tu-cupo">Visitas por horario</label>
          <input id="tu-cupo" name="turnos_cupo" type="number" min={1} max={10} defaultValue={valores.turnos_cupo ?? '1'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor="tu-ant">Anticipación mínima (horas)</label>
          <input id="tu-ant" name="turnos_anticipacion_horas" type="number" min={0} max={168} defaultValue={valores.turnos_anticipacion_horas ?? '3'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor="tu-dias">Se puede reservar hasta (días)</label>
          <input id="tu-dias" name="turnos_dias_adelante" type="number" min={1} max={90} defaultValue={valores.turnos_dias_adelante ?? '21'} disabled={!editable} />
        </div>
      </div>
      <div className="campo">
        <label htmlFor="tu-dir">Dirección del showroom</label>
        <input id="tu-dir" name="showroom_direccion" type="text" placeholder="Calle 123, Barrio, Ciudad" defaultValue={valores.showroom_direccion ?? ''} disabled={!editable} />
      </div>
      <div className="campo">
        <label htmlFor="tu-wa">WhatsApp de contacto</label>
        <input id="tu-wa" name="showroom_whatsapp" type="tel" placeholder="11 5555-1234" defaultValue={valores.showroom_whatsapp ?? ''} disabled={!editable} />
      </div>
      <div className="campo">
        <label htmlFor="tu-cerr">
          Días cerrados <span className="quiet">(además de los feriados; uno por renglón, como 24/12)</span>
        </label>
        <textarea id="tu-cerr" name="turnos_cerrados" rows={3} defaultValue={cerrados} disabled={!editable} />
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {editable && (
        <div>
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            Guardar
          </button>
        </div>
      )}
    </form>
  );
}

const UNIDADES_FORM: [string, string, number][] = [
  ['mesa ratona', 'Mesa ratona', 1],
  ['mesa auxiliar', 'Mesa auxiliar', 0.5],
  ['mesa de luz', 'Mesa de luz', 0.5],
  ['espejos', 'Espejo', 0.5],
  ['escritorio', 'Escritorio', 2],
  ['mesa alta', 'Mesa alta', 2],
  ['mesa alta grande', 'Mesa alta grande', 3],
  ['sillas', 'Silla (cada una)', 0.25],
  ['taburete', 'Taburete', 0.25],
  ['estanteria', 'Estantería', 2],
  ['otro', 'Otro producto', 1],
];

export function FormReparto({ valores, editable }: { valores: Record<string, string>; editable: boolean }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarReparto, {});
  const json = (k: string) => {
    try {
      return JSON.parse(valores[k] ?? '{}') as Record<string, number>;
    } catch {
      return {} as Record<string, number>;
    }
  };
  const unidades = json('entregas_unidades');
  const tiempos = json('entregas_tiempos');
  const etapa = valores.entregas_etapa_despacho ?? 'todas';
  return (
    <form onSubmit={enviar(accion)} className="form-bloque">
      <div className="campo">
        <span className="etiqueta">Un pedido entra a Entregas</span>
        <div className="acciones" style={{ gap: 14 }}>
          {[
            ['todas', 'En cualquier etapa'],
            ['lista', 'Desde Fabricada'],
            ['embalada', 'Desde Embalada'],
          ].map(([v, n]) => (
            <label key={v} className="small" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" name="entregas_etapa_despacho" value={v} defaultChecked={etapa === v} disabled={!editable} /> {n}
            </label>
          ))}
        </div>
      </div>
      <div className="campo">
        <label htmlFor="rep-dep">
          Depósito <span className="quiet">{valores.deposito_lat ? `(ubicado: ${Number(valores.deposito_lat).toFixed(4)}, ${Number(valores.deposito_lng).toFixed(4)})` : '(sin ubicar todavía)'}</span>
        </label>
        <input id="rep-dep" name="deposito_direccion" type="text" defaultValue={valores.deposito_direccion ?? 'Belaustegui 355, Villa Crespo, CABA'} disabled={!editable} />
      </div>
      <div className="campo">
        <span className="etiqueta">Carga de cada producto (1 = una mesa ratona; la Trafic lleva unas 5 y la Kangoo unas 3)</span>
        <div className="fila fila-3">
          {UNIDADES_FORM.map(([k, n, d]) => (
            <div className="campo" key={k}>
              <label htmlFor={`rep-u-${k}`} className="small">
                {n}
              </label>
              <input id={`rep-u-${k}`} name={`u_${k}`} type="number" min={0} max={20} step={0.25} defaultValue={unidades[k] ?? d} disabled={!editable} />
            </div>
          ))}
          <div className="campo">
            <label htmlFor="rep-largo" className="small">
              Mesa alta grande desde (cm de largo)
            </label>
            <input id="rep-largo" name="entregas_largo_grande" type="number" min={50} max={400} defaultValue={valores.entregas_largo_grande ?? '160'} disabled={!editable} />
          </div>
        </div>
      </div>
      <div className="campo">
        <span className="etiqueta">Minutos en cada parada</span>
        <div className="fila fila-2">
          {[
            ['t_base', 'base', 'Base (estacionar, bajar, firmar)', 15],
            ['t_por_unidad', 'por_unidad', 'Por cada unidad de carga', 10],
            ['t_por_piso', 'por_piso', 'Por piso, si no hay ascensor', 5],
            ['t_instalacion', 'instalacion', 'Si lleva instalación', 20],
          ].map(([name, k, n, d]) => (
            <div className="campo" key={name as string}>
              <label htmlFor={`rep-${name}`} className="small">
                {n as string}
              </label>
              <input id={`rep-${name}`} name={name as string} type="number" min={0} max={240} defaultValue={tiempos[k as string] ?? (d as number)} disabled={!editable} />
            </div>
          ))}
        </div>
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {editable && (
        <div>
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            Guardar
          </button>
        </div>
      )}
    </form>
  );
}

export type VehiculoAjustes = {
  id: string;
  nombre: string;
  fletero: string | null;
  telefono: string | null;
  capacidad: number;
  largo_max: number;
  ancho_max: number;
  alto_max: number;
  personas_max: number;
  jornada_desde: string;
  jornada_hasta: string;
  vuelve_deposito: boolean;
  dias: string;
  precio_entrega: number;
  descuento_desde: number;
  precio_descuento: number | null;
  activo: boolean;
};

export function FormVehiculo({ v, editable }: { v?: VehiculoAjustes; editable: boolean }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarVehiculo.bind(null, v?.id ?? null), {});
  const [abierto, setAbierto] = useState(!v);
  const dias = (v?.dias ?? '1,2,3,4,5').split(',');
  const k = v?.id ?? 'nuevo';
  if (!abierto)
    return (
      <div className="item acciones" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="item-titulo">
            {v!.nombre}
            {v!.fletero ? ` · ${v!.fletero}` : ''}
            {!v!.activo && <span className="chip" style={{ marginLeft: 6 }}>Inactivo</span>}
          </div>
          <div className="item-detalle">
            Carga {Number(v!.capacidad)} · mesa hasta {v!.largo_max} × {v!.ancho_max} × {v!.alto_max} cm · {v!.personas_max} personas · {v!.jornada_desde.slice(0, 5)} a {v!.jornada_hasta.slice(0, 5)}
            {Number(v!.precio_entrega) > 0 ? ` · $${Number(v!.precio_entrega).toLocaleString('es-AR')} por entrega` : ''}
          </div>
        </div>
        {editable && (
          <button type="button" className="btn btn-chico" onClick={() => setAbierto(true)}>
            Editar
          </button>
        )}
      </div>
    );
  return (
    <form onSubmit={enviar(accion)} className="form-bloque item">
      <div className="fila fila-3">
        <div className="campo">
          <label htmlFor={`ve-n-${k}`}>Vehículo</label>
          <input id={`ve-n-${k}`} name="nombre" type="text" defaultValue={v?.nombre ?? ''} placeholder="Trafic" disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-f-${k}`}>Fletero</label>
          <input id={`ve-f-${k}`} name="fletero" type="text" defaultValue={v?.fletero ?? ''} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-t-${k}`}>Teléfono</label>
          <input id={`ve-t-${k}`} name="telefono" type="tel" defaultValue={v?.telefono ?? ''} disabled={!editable} />
        </div>
      </div>
      <div className="fila fila-3">
        <div className="campo">
          <label htmlFor={`ve-c-${k}`}>Carga (en ratonas)</label>
          <input id={`ve-c-${k}`} name="capacidad" type="number" min={0.25} step={0.25} defaultValue={v?.capacidad ?? 3} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-p-${k}`}>Personas que puede llevar</label>
          <input id={`ve-p-${k}`} name="personas_max" type="number" min={1} max={6} defaultValue={v?.personas_max ?? 2} disabled={!editable} />
        </div>
        <div className="campo">
          <span className="etiqueta">Mesa embalada hasta (cm)</span>
          <div className="acciones" style={{ gap: 4, flexWrap: 'nowrap' }}>
            <input name="largo_max" type="number" aria-label="Largo" defaultValue={v?.largo_max ?? 176} disabled={!editable} style={{ width: 70 }} />
            <input name="ancho_max" type="number" aria-label="Ancho" defaultValue={v?.ancho_max ?? 117} disabled={!editable} style={{ width: 70 }} />
            <input name="alto_max" type="number" aria-label="Alto" defaultValue={v?.alto_max ?? 110} disabled={!editable} style={{ width: 70 }} />
          </div>
        </div>
      </div>
      <div className="fila fila-3">
        <div className="campo">
          <label htmlFor={`ve-jd-${k}`}>Jornada desde</label>
          <input id={`ve-jd-${k}`} name="jornada_desde" type="time" step={900} defaultValue={v?.jornada_desde.slice(0, 5) ?? '08:30'} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-jh-${k}`}>Jornada hasta</label>
          <input id={`ve-jh-${k}`} name="jornada_hasta" type="time" step={900} defaultValue={v?.jornada_hasta.slice(0, 5) ?? '18:30'} disabled={!editable} />
        </div>
        <div className="campo">
          <span className="etiqueta">Días</span>
          <div className="acciones" style={{ gap: 8 }}>
            {NOMBRES_DIAS.map((nd, i) => (
              <label key={nd} className="small" style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                <input type="checkbox" name={`dia_${i + 1}`} defaultChecked={dias.includes(String(i + 1))} disabled={!editable} /> {nd}
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="fila fila-3">
        <div className="campo">
          <label htmlFor={`ve-pr-${k}`}>Precio por entrega ($)</label>
          <input id={`ve-pr-${k}`} name="precio_entrega" type="number" min={0} defaultValue={v?.precio_entrega ?? 0} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-dd-${k}`}>Precio especial desde (entregas por viaje)</label>
          <input id={`ve-dd-${k}`} name="descuento_desde" type="number" min={1} max={50} defaultValue={v?.descuento_desde ?? 3} disabled={!editable} />
        </div>
        <div className="campo">
          <label htmlFor={`ve-pd-${k}`}>Precio especial por entrega ($)</label>
          <input id={`ve-pd-${k}`} name="precio_descuento" type="number" min={0} defaultValue={v?.precio_descuento ?? ''} disabled={!editable} />
        </div>
      </div>
      <div className="acciones" style={{ gap: 14 }}>
        <label className="small" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" name="vuelve_deposito" defaultChecked={v?.vuelve_deposito ?? true} disabled={!editable} /> Vuelve al depósito
        </label>
        <label className="small" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" name="activo" defaultChecked={v?.activo ?? true} disabled={!editable} /> Activo
        </label>
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {editable && (
        <div className="acciones">
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            {v ? 'Guardar' : 'Agregar vehículo'}
          </button>
          {v && (
            <button type="button" className="btn btn-chico btn-fantasma" onClick={() => setAbierto(false)}>
              Cerrar
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export function ProbarGoogleMaps() {
  const [pendiente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoAjustes>({});
  return (
    <div className="form-bloque">
      <div>
        <button type="button" className="btn btn-chico" disabled={pendiente} onClick={() => iniciar(async () => setEstado(await probarGoogleMaps()))}>
          {pendiente ? 'Probando…' : 'Probar conexión con Google'}
        </button>
      </div>
      {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
      {estado.error && <p className="error-form">{estado.error}</p>}
    </div>
  );
}

export function FormDriveRemitos({ url, codigo, pendientes }: { url: string | null; codigo: string; pendientes: number }) {
  const [estado, accion, guardando] = useActionState<EstadoAjustes, FormData>(guardarDriveRemitos, {});
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="form-bloque">
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
        <li>Conexión: {url ? '✓ conectado' : '✗ falta conectar'}</li>
        {pendientes > 0 && <li>Remitos esperando para subir: {pendientes}</li>}
      </ul>
      <details open={!url}>
        <summary className="small">Cómo conectarlo (una sola vez, con la cuenta dueña de la carpeta)</summary>
        <ol className="small" style={{ paddingLeft: 18 }}>
          <li>Entrá a script.google.com con tu cuenta de Google y tocá «Nuevo proyecto».</li>
          <li>Borrá lo que aparece, pegá el código de abajo y guardá.</li>
          <li>Arriba, elegí la función «autorizar» y tocá «Ejecutar». Aceptá los permisos de Drive.</li>
          <li>«Implementar» → «Nueva implementación» → tipo «Aplicación web». Ejecutar como: «Yo». Quién tiene acceso: «Cualquier persona». Implementar.</li>
          <li>Copiá la «URL de la aplicación web» (termina en /exec) y pegala acá abajo.</li>
        </ol>
        <div className="acciones" style={{ marginBottom: 6 }}>
          <button
            type="button"
            className="btn btn-chico"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(codigo);
                setCopiado(true);
                setTimeout(() => setCopiado(false), 2000);
              } catch {
                /* se puede copiar a mano */
              }
            }}
          >
            {copiado ? '¡Copiado!' : 'Copiar código'}
          </button>
        </div>
        <textarea readOnly value={codigo} rows={10} style={{ fontFamily: 'monospace', fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
      </details>
      <form onSubmit={enviar(accion)} className="form-bloque">
        <div className="campo">
          <label htmlFor="drive-url">URL de la aplicación web del script</label>
          <input id="drive-url" name="url" type="text" defaultValue={url ?? ''} placeholder="https://script.google.com/macros/s/…/exec" />
        </div>
        {estado.error && <p className="error-form">{estado.error}</p>}
        {estado.ok && <p className="aviso aviso-ok">{estado.ok}</p>}
        <div>
          <button className="btn btn-primario btn-chico" disabled={guardando}>
            {guardando ? 'Probando…' : 'Guardar y probar'}
          </button>
        </div>
      </form>
    </div>
  );
}
