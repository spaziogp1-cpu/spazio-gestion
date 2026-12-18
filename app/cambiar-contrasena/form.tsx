'use client';

import { useActionState } from 'react';
import { crearMiContrasena, type EstadoCambio } from './actions';

export default function FormCambiar() {
  const [estado, accion, guardando] = useActionState<EstadoCambio, FormData>(crearMiContrasena, {});
  return (
    <form action={accion} className="form-bloque">
      <h1>Creá tu contraseña</h1>
      <p className="quiet small">Entraste con una contraseña provisoria. Elegí una nueva para seguir; desde ahora vas a entrar con esa.</p>
      <div className="campo">
        <label htmlFor="password">Contraseña nueva (mínimo 8 caracteres)</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus />
      </div>
      <div className="campo">
        <label htmlFor="password2">Repetila</label>
        <input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
      </div>
      {estado.error && <p className="error-form">{estado.error}</p>}
      <button className="btn btn-primario btn-bloque" disabled={guardando}>
        {guardando ? 'Guardando…' : 'Guardar y entrar'}
      </button>
    </form>
  );
}
