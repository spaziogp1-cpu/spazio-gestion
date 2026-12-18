import { Marca } from '@/components/marca';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { debeCambiarContrasena, miembroActual } from '@/lib/sesion';
import FormCambiar from './form';

export const metadata: Metadata = { title: 'Creá tu contraseña' };

export default async function CambiarContrasenaPage() {
  const { supabase } = await miembroActual();
  if (!(await debeCambiarContrasena(supabase))) redirect('/');
  return (
    <main className="login">
      <div className="login-columna">
        <div className="login-marca">
          <Marca alto={56} />
        </div>
        <div className="card login-card">
          <FormCambiar />
          <form action="/auth/salir" method="post" style={{ marginTop: 12 }}>
            <button className="btn btn-texto btn-bloque">Salir</button>
          </form>
        </div>
      </div>
    </main>
  );
}
