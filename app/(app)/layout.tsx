import { AvisosEnVivo } from '@/components/avisos-en-vivo';
import { BotonBuscar } from '@/components/boton-buscar';
import { Buscador } from '@/components/buscador';
import { Sidebar, SoloEmbalaje, TabBar } from '@/components/navegacion';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { puedeFinanzas } from '@/lib/finanzas/permisos';
import { debeCambiarContrasena, miembroActual } from '@/lib/sesion';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { miembro, supabase } = await miembroActual();
  // Contraseña provisoria: antes de usar la app tiene que crear la suya.
  if (await debeCambiarContrasena(supabase)) redirect('/cambiar-contrasena');
  const { count } = await supabase
    .from('notificaciones')
    .select('id', { count: 'exact', head: true })
    .eq('usuario_id', miembro.id)
    .is('leida_en', null);
  const avisos = count ?? 0;
  const finanzas = await puedeFinanzas();
  const soloEmbalaje = miembro.rol === 'embalaje';
  if (soloEmbalaje) {
    const ruta = (await headers()).get('x-ruta') ?? '';
    if (!ruta.startsWith('/embalaje') || ruta.startsWith('/embalaje/control')) redirect('/embalaje');
  }
  return (
    <div className="shell">
      <Sidebar nombre={miembro.nombre} avisos={avisos} rol={miembro.rol} finanzas={finanzas} />
      <main className="main">
        <div className="contenido">
          {!soloEmbalaje && <BotonBuscar className="buscar-movil" />}
          {children}
        </div>
      </main>
      <TabBar avisos={avisos} rol={miembro.rol} />
      <AvisosEnVivo usuarioId={miembro.id} />
      {soloEmbalaje ? <SoloEmbalaje /> : <Buscador finanzas={finanzas} />}
    </div>
  );
}
