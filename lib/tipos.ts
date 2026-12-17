export type Miembro = {
  id: string;
  nombre: string;
  alias_planilla: string | null;
  email: string;
  rol: 'admin' | 'equipo' | 'vendedor' | 'embalaje';
};

export type Cliente = {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  dni: string | null;
  direccion: string | null;
  localidad: string | null;
  codigo_postal: string | null;
  notas: string | null;
};

export type PedidoResumen = {
  id: string;
  numero: number;
  cliente_id: string;
  tipo_venta: string;
  canal: string;
  responsable_id: string | null;
  etapa: string;
  fecha_venta: string;
  fecha_limite: string;
  fecha_entrega_programada: string | null;
  hora_entrega_programada?: string | null;
  fecha_entrega_real: string | null;
  envio: string;
  direccion_entrega: string | null;
  forma_pago: string | null;
  total: number;
  precio_envio_cliente: number;
  observaciones: string | null;
  pauta: boolean | null;
  campana: string | null;
  dm_inbound: string | null;
  creado_en: string;
  cliente_nombre: string;
  cliente_telefono: string | null;
  cliente_localidad: string | null;
  responsable_nombre: string | null;
  pagado: number;
  saldo: number;
  atrasado: boolean;
  dias_restantes: number;
  productos: string;
  prov_pendientes: number;
  prov_recibidos: number;
  prov_resumen: string;
};

export type Proveedor = { id: string; nombre: string; plazo_dias: number };

export type PedidoProveedor = {
  id: string;
  pedido_id: string | null;
  proveedor_id: string;
  detalle: string | null;
  estado: 'pedido' | 'recibido' | 'cancelado';
  fecha_pedido: string;
  fecha_esperada: string | null;
  fecha_recepcion: string | null;
  link_drive: string | null;
  nota: string | null;
  cantidad: string | null;
  monto: number | null;
  proveedor_nombre: string;
  pedido_numero: number | null;
  pedido_etapa: string | null;
  pedido_fecha_limite: string | null;
  cliente_nombre: string | null;
  es_stock: boolean;
  demorado: boolean;
};

export type PedidoCosto = {
  pedido_id: string;
  numero: number;
  cliente_nombre: string;
  fecha_venta: string;
  etapa: string;
  total: number;
  costo_proveedores: number;
  prov_con_precio: number;
  prov_sin_precio: number;
  costo_planilla: number | null;
  costo_total: number | null;
  origen_costo: 'proveedores' | 'planilla' | 'sin_costo';
};

export type CuentaProveedor = {
  proveedor_id: string;
  nombre: string;
  que_provee: string | null;
  activo: boolean;
  total_pedido: number;
  total_pagado: number;
  saldo: number;
  cantidad_pedidos: number;
  sin_precio: number;
  ultimo_movimiento: string | null;
};

export type PagoProveedor = {
  id: string;
  proveedor_id: string;
  fecha: string;
  monto: number;
  medio: string | null;
  nota: string | null;
  creado_en: string;
};

export type Item = {
  id: string;
  producto: string;
  modelo: string | null;
  color: string | null;
  puntas: string | null;
  tapa: string | null;
  material: string | null;
  medidas: string | null;
  cantidad: number;
  precio: number | null;
  apto_fotos: boolean;
};

export type Pago = {
  id: string;
  tipo: string;
  monto: number;
  medio: string | null;
  fecha: string;
  nota: string | null;
};

export type Comentario = {
  id: string;
  texto: string;
  creado_en: string;
  autor: { nombre: string } | null;
};

export type Archivo = {
  id: string;
  nombre: string;
  ruta: string;
  tipo_mime: string | null;
  tamano: number | null;
  creado_en: string;
};

export type Evento = {
  id: number;
  entidad: string;
  accion: string;
  campo: string | null;
  valor_anterior: string | null;
  valor_nuevo: string | null;
  usuario_email: string | null;
  creado_en: string;
};

export type Tarea = {
  id: string;
  titulo: string;
  descripcion: string | null;
  responsable_id: string | null;
  creado_por: string | null;
  prioridad: 'baja' | 'media' | 'alta';
  vencimiento: string | null;
  hora?: string | null; // HH:MM:SS, opcional
  estado: 'pendiente' | 'en_curso' | 'bloqueada' | 'hecha';
  bloqueo: string | null;
  pedido_id: string | null;
  visita_id: string | null;
  objetivo_id: string | null;
  completada_en: string | null;
  creado_en: string;
  responsable_nombre: string | null;
  creador_nombre: string | null;
  pedido_numero: number | null;
  pedido_cliente: string | null;
  objetivo_titulo: string | null;
  visita_nombre: string | null;
  vencida: boolean;
  auto?: string | null;
};

export type Objetivo = {
  id: string;
  titulo: string;
  descripcion: string | null;
  tipo: 'numerico' | 'proyecto';
  responsable_id: string | null;
  metrica: 'ventas' | 'facturacion' | null;
  periodo: 'semana' | 'mes' | null;
  meta: number | null;
  fecha_limite: string | null;
  estado: 'activo' | 'cumplido' | 'cancelado';
  creado_en: string;
};

export type Visita = {
  id: string;
  cliente_id: string | null;
  nombre: string;
  telefono: string | null;
  fecha: string;
  hora: string | null;
  con_turno: boolean;
  motivo: string | null;
  atiende_id: string | null;
  estado: 'agendada' | 'confirmada' | 'vino' | 'no_vino' | 'cancelada';
  resultado: 'compro' | 'presupuesto' | 'pensando' | 'no_interesado' | null;
  notas: string | null;
  pedido_id: string | null;
  creado_en: string;
  /** 'web': lo reservó el cliente desde el link de turnos (necesita la migración 0021). */
  origen?: string;
  email?: string | null;
};

export type MuebleStock = {
  id: string;
  producto: string;
  modelo: string | null;
  color: string | null;
  puntas: string | null;
  tapa: string | null;
  material: string | null;
  medidas: string | null;
  cantidad: number;
  precio: number | null;
  ubicacion: string;
  foto_ruta: string | null;
  notas: string | null;
  descuento_automatico?: boolean;
  creado_en: string;
  actualizado_en: string;
};

// Embalaje y control de calidad (migración 0034).
export type ControlCalidad = {
  id: string;
  pedido_id: string;
  item_id: string;
  unidad: number;
  estado: 'pendiente' | 'en_revision' | 'con_falla' | 'aprobada' | 'embalada';
  checks: Record<string, 'ok' | 'falla'>;
  checks_embalaje: Record<string, boolean>;
  bultos: number | null;
  observaciones: string | null;
  revisado_por: string | null;
  revisado_en: string | null;
  embalado_por: string | null;
  embalado_en: string | null;
  actualizado_en: string;
};

export type FallaCalidad = {
  id: string;
  pedido_id: string;
  control_id: string | null;
  categoria: string;
  descripcion: string;
  gravedad: 'leve' | 'media' | 'grave';
  estado: 'abierta' | 'resuelta';
  resolucion: string | null;
  tarea_id: string | null;
  reportada_por: string | null;
  resuelta_por: string | null;
  resuelta_en: string | null;
  creado_en: string;
};

export type EmbalajeResumen = {
  pedido_id: string;
  unidades: number;
  controles: number;
  aprobadas: number;
  embaladas: number;
  en_curso: number;
  fallas_abiertas: number;
  fallas_graves: number;
  fallas_total: number;
  bultos: number;
  ultimo_movimiento: string | null;
  estado_control: 'sin_empezar' | 'en_proceso' | 'con_fallas' | 'embalado';
};
