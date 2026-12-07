import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { Refrigerio, DetalleIngredienteRefrigerio } from './entidades/refrigerio.entidad';
import { CrearRefrigerioDto } from './dtos/crear-refrigerio.dto';
import { DesignarDuplaDto } from './dtos/designar-dupla.dto';
import { ActualizarRefrigerioDto } from './dtos/actualizar-refrigerio.dto';
import { RendirRefrigerioDto } from './dtos/rendir-refrigerio.dto';
import { RevisarSupervisorDto } from './dtos/revisar-supervisor.dto';
import { AprobarAdministracionDto } from './dtos/aprobar-administracion.dto';
import { ConfirmarRecojoDto } from './dtos/confirmar-recojo.dto';
import { Becario } from '../becarios/entidades/becario.entidad';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';
import { NotificacionesServicio } from '../notificaciones/notificaciones.servicio';
import { TiempoRealGateway } from '../tiempo-real/tiempo-real.gateway';
import { obtenerFechaHoraBolivia } from '../../utilidades/fecha-bolivia.utilidad';

export const COSTO_RACION_POR_PERSONA_BS = 5.0;

export interface PlanillaReposicionRefrigerio {
  codigo_formulario: string;
  refrigerio_id: number;
  fecha: string;
  concepto: string;
  cantidad_raciones: number;
  costo_unitario_bs: number;
  costo_total_bs: number;
  presupuesto_referencial_bs: number;
  porcentaje_devolucion: number;
  monto_devolucion_bs: number;
  modalidad_preparacion: string;
  dupla_encargados: {
    encargado_1: {
      id: number | null;
      nombre: string | null;
    };
    encargado_2: {
      id: number | null;
      nombre: string | null;
    };
  };
  receptor_devolucion: {
    id: number | null;
    nombre: string | null;
    fecha_entrega: Date | null;
    entregado_por_usuario_id: number | null;
  };
  detalle_ingredientes: DetalleIngredienteRefrigerio[];
  responsable: {
    id: number;
    nombre: string;
    correo: string;
  };
  contexto_operativo: {
    evento?: string | null;
    lugar_practica?: string | null;
  };
  trazabilidad_supervisor?: {
    revisado_por_id: number | null;
    fecha_revision: Date | null;
    observacion: string | null;
  };
  firmas_conformidad: Record<string, unknown>[];
  total_firmas: number;
  registros_conformidad?: Record<string, unknown>[];
  total_registros_conformidad?: number;
  estado_reposicion: string;
  moneda: 'BOB (Bolivianos)';
  responsable_entrega?: string | null;
  observaciones?: string | null;
  fecha_emision_planilla: string;
}

export interface RespuestaMiTurno {
  es_encargado: boolean;
  refrigerio_activo: Refrigerio | null;
  companero_dupla: {
    id: number;
    nombre: string;
  } | null;
  estado_reposicion: string | null;
  monto_devolucion_bs: number;
  porcentaje_devolucion: number;
  receptor_devolucion: {
    id: number | null;
    nombre: string | null;
    es_uno_mismo: boolean;
  } | null;
}

@Injectable()
export class RefrigeriosServicio implements OnModuleInit {
  constructor(
    @InjectRepository(Refrigerio)
    private readonly refrigerio_repo: Repository<Refrigerio>,
    @Optional()
    @InjectRepository(Becario)
    private readonly becario_repo?: Repository<Becario>,
    @Optional()
    @InjectRepository(Usuario)
    private readonly usuario_repo?: Repository<Usuario>,
    @Optional()
    private readonly notificaciones_servicio?: NotificacionesServicio,
    @Optional()
    private readonly tiempo_real_gateway?: TiempoRealGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.FORZAR_SEMILLA_REFRIGERIOS !== 'true') {
      return;
    }
    try {
      await this.sembrarRefrigeriosInicialesSiEstaVacio();
    } catch {
      // Continuar si la sincronización de tablas aún está en proceso
    }
  }

  async sembrarRefrigeriosInicialesSiEstaVacio(): Promise<void> {
    const conteo = await this.refrigerio_repo.count();
    if (conteo > 0) return;

    let becarios_db: Becario[] = [];
    if (this.becario_repo) {
      becarios_db = await this.becario_repo.find({
        relations: { usuario: true },
        order: { id: 'ASC' },
        take: 10,
      });
    }

    const obtenerBecario = (indice: number, nombre_respaldo: string) => {
      if (becarios_db.length > indice) {
        return {
          id: becarios_db[indice].id,
          nombre: becarios_db[indice].nombre || becarios_db[indice].usuario?.nombre || nombre_respaldo,
        };
      }
      return { id: indice + 1, nombre: nombre_respaldo };
    };

    const dupla1_a = obtenerBecario(0, 'Adai Belen Huayta Cardozo');
    const dupla1_b = obtenerBecario(1, 'Alejandro Roberth Paredes Tarquino');

    const dupla2_a = obtenerBecario(2, 'Aydee Ruth Ali Condori');
    const dupla2_b = obtenerBecario(3, 'Carlos Oscar Luna Lizarraga');

    const dupla3_a = obtenerBecario(4, 'Daniel Davalos Quiñoñez');
    const dupla3_b = obtenerBecario(5, 'Nilda Amalia Churata Paye');

    const dupla4_a = obtenerBecario(6, 'Edgar Elias Alarcon Huanca');
    const dupla4_b = obtenerBecario(7, 'Isaias Daniel Herrera Mamani');

    let responsable_id = 1;
    if (this.usuario_repo) {
      const admin = await this.usuario_repo.findOne({ where: { rol: Rol.ADMINISTRADOR } });
      if (admin) responsable_id = admin.id;
    }

    const registros_semilla = [
      {
        fecha: new Date('2026-10-30'),
        descripcion: 'Viernes Formativo - Escuela de Líderes',
        cantidad_raciones: 23,
        costo_unitario_bs: 5.0,
        costo_total_bs: 115.0,
        presupuesto_referencial_bs: 115.0,
        porcentaje_devolucion: 100.0,
        monto_devolucion_bs: 115.0,
        responsable_id,
        responsable_entrega: 'Administración Central',
        observaciones: 'Programado para Escuela de Líderes (Oficina Central El Alto - Bloque B Auditorio)',
        becario_encargado_1_id: dupla4_a.id,
        becario_encargado_1_nombre: dupla4_a.nombre,
        becario_encargado_2_id: dupla4_b.id,
        becario_encargado_2_nombre: dupla4_b.nombre,
        becario_id: dupla4_a.id,
        becario_nombre: `${dupla4_a.nombre} y ${dupla4_b.nombre}`,
        modalidad_preparacion: 'cocina_diaconia',
        estado_reposicion: 'sorteado_programado',
      },
      {
        fecha: new Date('2026-10-23'),
        descripcion: 'Viernes Formativo - Escuela de Líderes',
        cantidad_raciones: 23,
        costo_unitario_bs: 5.0,
        costo_total_bs: 115.0,
        presupuesto_referencial_bs: 115.0,
        porcentaje_devolucion: 100.0,
        monto_devolucion_bs: 115.0,
        responsable_id,
        responsable_entrega: 'Administración Central',
        observaciones: 'Refrigerio preparado para la jornada de Escuela de Líderes (Oficina Central El Alto - Bloque B Auditorio)',
        becario_encargado_1_id: dupla1_a.id,
        becario_encargado_1_nombre: dupla1_a.nombre,
        becario_encargado_2_id: dupla1_b.id,
        becario_encargado_2_nombre: dupla1_b.nombre,
        becario_id: dupla1_a.id,
        becario_nombre: `${dupla1_a.nombre} y ${dupla1_b.nombre}`,
        modalidad_preparacion: 'cocina_diaconia',
        estado_reposicion: 'rendido_pendiente',
      },
      {
        fecha: new Date('2026-10-16'),
        descripcion: 'Viernes Formativo - Escuela de Líderes',
        cantidad_raciones: 23,
        costo_unitario_bs: 5.0,
        costo_total_bs: 115.0,
        presupuesto_referencial_bs: 115.0,
        porcentaje_devolucion: 100.0,
        monto_devolucion_bs: 115.0,
        responsable_id,
        responsable_entrega: 'Claudia Cabrera',
        observaciones: 'Refrigerio casero servido puntualmente (Oficina Central El Alto - Bloque A Administración)',
        becario_encargado_1_id: dupla2_a.id,
        becario_encargado_1_nombre: dupla2_a.nombre,
        becario_encargado_2_id: dupla2_b.id,
        becario_encargado_2_nombre: dupla2_b.nombre,
        becario_id: dupla2_a.id,
        becario_nombre: `${dupla2_a.nombre} y ${dupla2_b.nombre}`,
        modalidad_preparacion: 'traido_de_casa',
        becario_receptor_devolucion_id: dupla2_b.id,
        becario_receptor_devolucion_nombre: dupla2_b.nombre,
        fecha_entrega_devolucion: new Date('2026-10-17T15:00:00Z'),
        estado_reposicion: 'aprobado_administracion',
      },
      {
        fecha: new Date('2026-10-09'),
        descripcion: 'Viernes Formativo - Escuela de Líderes',
        cantidad_raciones: 23,
        costo_unitario_bs: 5.0,
        costo_total_bs: 115.0,
        presupuesto_referencial_bs: 115.0,
        porcentaje_devolucion: 100.0,
        monto_devolucion_bs: 115.0,
        responsable_id,
        responsable_entrega: 'Administración Central',
        observaciones: 'Refrigerio adquirido y distribuido (Oficina Central El Alto - Bloque B Auditorio)',
        becario_encargado_1_id: dupla3_a.id,
        becario_encargado_1_nombre: dupla3_a.nombre,
        becario_encargado_2_id: dupla3_b.id,
        becario_encargado_2_nombre: dupla3_b.nombre,
        becario_id: dupla3_a.id,
        becario_nombre: `${dupla3_a.nombre} y ${dupla3_b.nombre}`,
        modalidad_preparacion: 'compra_directa',
        estado_reposicion: 'aprobado_administracion',
      },
    ];

    for (const r of registros_semilla) {
      await this.refrigerio_repo.save(this.refrigerio_repo.create(r));
    }
  }

  private async resolverBecarioPorUsuario(usuario_id: number): Promise<Becario | null> {
    if (!this.becario_repo) return null;
    return this.becario_repo.findOne({ where: { usuario_id } });
  }

  private esBecarioParteDeDupla(refrigerio: Refrigerio, becario_id: number): boolean {
    const id_objetivo = Number(becario_id);
    return (
      Number(refrigerio.becario_encargado_1_id) === id_objetivo ||
      Number(refrigerio.becario_encargado_2_id) === id_objetivo ||
      Number(refrigerio.becario_id) === id_objetivo
    );
  }

  private async resolverIntegranteDupla(
    becario_id?: number | null,
    nombre_actual?: string | null,
  ): Promise<{ becario: Becario | null; nombre: string | null }> {
    const nombre_limpio = nombre_actual?.trim() || null;
    if (!becario_id || !this.becario_repo) {
      return { becario: null, nombre: nombre_limpio };
    }
    const becario = await this.becario_repo.findOne({ where: { id: becario_id } });
    return {
      becario,
      nombre: nombre_limpio || becario?.nombre || null,
    };
  }

  private async resolverResponsableIdInstitucional(
    becario_1?: Becario | null,
    becario_2?: Becario | null,
    dto_responsable_id?: number,
  ): Promise<number> {
    if (becario_1?.usuario_id) return becario_1.usuario_id;
    if (becario_2?.usuario_id) return becario_2.usuario_id;
    if (dto_responsable_id) return dto_responsable_id;
    if (this.usuario_repo) {
      const admin = await this.usuario_repo.findOne({ where: { rol: Rol.ADMINISTRADOR } });
      if (admin) return admin.id;
    }
    return 1;
  }

  private construirDetalleObservaciones(
    observacion_base: string | null,
    sede?: string,
    sede_nombre?: string,
    bloque?: string,
  ): string | null {
    const partes_lugar = [sede || sede_nombre, bloque].filter((v) => Boolean(v && v.trim()));
    if (partes_lugar.length === 0) return observacion_base;
    const detalle_lugar = partes_lugar.join(' - ');
    return observacion_base ? `${observacion_base} (${detalle_lugar})` : detalle_lugar;
  }

  async designarDupla(dto: DesignarDuplaDto, usuario?: Usuario): Promise<Refrigerio> {
    if (usuario?.rol === Rol.BECARIO) {
      throw new ForbiddenException(
        'Solo Administración o Supervisión puede designar la dupla encargada de refrigerios.',
      );
    }

    if (Number(dto.becario_encargado_1_id) === Number(dto.becario_encargado_2_id)) {
      throw new BadRequestException(
        'Los dos integrantes de la dupla encargada deben ser becarios distintos.',
      );
    }

    const [{ becario: b1, nombre: enc_1_nombre }, { becario: b2, nombre: enc_2_nombre }] =
      await Promise.all([
        this.resolverIntegranteDupla(dto.becario_encargado_1_id),
        this.resolverIntegranteDupla(dto.becario_encargado_2_id),
      ]);

    if (this.becario_repo && (!b1 || !b2)) {
      throw new NotFoundException('Uno o ambos becarios seleccionados para la dupla no existen.');
    }

    const conteo_becarios =
      dto.cantidad_raciones === undefined && typeof this.becario_repo?.count === 'function'
        ? await this.becario_repo.count().catch(() => 0)
        : 0;
    const raciones_ref =
      dto.cantidad_raciones !== undefined && Number(dto.cantidad_raciones) > 0
        ? Number(dto.cantidad_raciones)
        : conteo_becarios > 0
          ? conteo_becarios
          : 23;

    const resp_id = await this.resolverResponsableIdInstitucional(b1, b2);
    const nombre_1 = enc_1_nombre || `Becario #${dto.becario_encargado_1_id}`;
    const nombre_2 = enc_2_nombre || `Becario #${dto.becario_encargado_2_id}`;
    const obs = this.construirDetalleObservaciones(dto.observaciones?.trim() || null, dto.sede);

    const nuevo_turno = this.refrigerio_repo.create({
      fecha: new Date(dto.fecha),
      descripcion:
        dto.descripcion?.trim() ||
        'Turno de refrigerio asignado a dupla de becarios (pendiente de rendición)',
      cantidad_raciones: raciones_ref,
      costo_unitario_bs: 0,
      costo_total_bs: 0,
      presupuesto_referencial_bs: Number((raciones_ref * COSTO_RACION_POR_PERSONA_BS).toFixed(2)),
      porcentaje_devolucion: 100.0,
      monto_devolucion_bs: 0,
      responsable_id: resp_id,
      responsable_entrega: dto.responsable_entrega?.trim() || 'Coordinación General BUMAND',
      observaciones: obs,
      becario_encargado_1_id: dto.becario_encargado_1_id,
      becario_encargado_1_nombre: nombre_1,
      becario_encargado_2_id: dto.becario_encargado_2_id,
      becario_encargado_2_nombre: nombre_2,
      becario_id: dto.becario_encargado_1_id,
      becario_nombre: `${nombre_1} y ${nombre_2}`,
      modalidad_preparacion: 'cocina_diaconia',
      estado_reposicion: 'sorteado_programado',
    });

    const guardado = await this.refrigerio_repo.save(nuevo_turno);

    if (this.notificaciones_servicio) {
      const pares = [
        { becario: b1, companero: nombre_2 },
        { becario: b2, companero: nombre_1 },
      ];
      for (const par of pares) {
        if (par.becario?.usuario_id) {
          await this.notificaciones_servicio
            .crear({
              usuario_id: par.becario.usuario_id,
              tipo: 'refrigerio_designado',
              mensaje: `Fuiste designado junto a ${par.companero} para encargarte del refrigerio del viernes ${dto.fecha}. Ingresa a Mis Refrigerios para registrar y rendir el menú e insumos.`,
            })
            .catch(() => undefined);
        }
      }
    }

    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'creado', refrigerio: guardado });
    return guardado;
  }

  async crear(dto: CrearRefrigerioDto, usuario?: Usuario): Promise<Refrigerio> {
    if (usuario?.rol === Rol.BECARIO) {
      throw new ForbiddenException(
        'Solo Administración o Supervisión puede crear turnos de refrigerio; los becarios designados deben rendir el turno asignado a su dupla.',
      );
    }

    if (
      dto.becario_encargado_1_id &&
      dto.becario_encargado_2_id &&
      Number(dto.becario_encargado_1_id) === Number(dto.becario_encargado_2_id)
    ) {
      throw new BadRequestException(
        'Los dos integrantes de la dupla encargada deben ser becarios distintos.',
      );
    }

    const conteo_becarios =
      dto.cantidad_raciones === undefined && typeof this.becario_repo?.count === 'function'
        ? await this.becario_repo.count().catch(() => 0)
        : 0;
    const raciones =
      dto.cantidad_raciones !== undefined && Number(dto.cantidad_raciones) > 0
        ? Number(dto.cantidad_raciones)
        : conteo_becarios > 0
          ? conteo_becarios
          : 23;
    let unitario =
      dto.costo_unitario_bs !== undefined && Number(dto.costo_unitario_bs) > 0
        ? Number(dto.costo_unitario_bs)
        : COSTO_RACION_POR_PERSONA_BS;
    let total =
      dto.costo_total_bs !== undefined && Number(dto.costo_total_bs) > 0
        ? Number(dto.costo_total_bs)
        : 0;

    if (
      total > 0 &&
      raciones > 0 &&
      (dto.costo_unitario_bs === undefined ||
        Number(dto.costo_unitario_bs) <= 0 ||
        Math.abs(raciones * unitario - total) > 0.5)
    ) {
      unitario = Number((total / raciones).toFixed(2));
    } else if (total === 0 && raciones > 0) {
      total = Number((raciones * unitario).toFixed(2));
    }

    const presupuesto_ref = dto.presupuesto_referencial_bs !== undefined
      ? Number(dto.presupuesto_referencial_bs)
      : Number((raciones * COSTO_RACION_POR_PERSONA_BS).toFixed(2));

    const porcentaje_dev = dto.porcentaje_devolucion !== undefined
      ? Number(dto.porcentaje_devolucion)
      : 100.0;

    const monto_dev = dto.monto_devolucion_bs !== undefined
      ? Number(dto.monto_devolucion_bs)
      : total;

    const descripcion_final =
      dto.descripcion ||
      dto.evento_vinculado ||
      dto.actividad_viernes ||
      dto.menu_descripcion ||
      'Viernes Formativo - Escuela de Líderes';

    const obs = this.construirDetalleObservaciones(
      dto.observaciones ?? dto.menu_descripcion ?? null,
      dto.sede,
      dto.sede_nombre,
      dto.bloque,
    );

    const enc_1_id = dto.becario_encargado_1_id || dto.becario_id || null;
    const enc_2_id = dto.becario_encargado_2_id || null;

    let enc_1_nombre = dto.becario_encargado_1_nombre?.trim() || null;
    let enc_2_nombre = dto.becario_encargado_2_nombre?.trim() || null;
    if ((!enc_1_nombre || !enc_2_nombre) && dto.becario_nombre?.includes(' y ')) {
      const partes = dto.becario_nombre.split(' y ').map((p) => p.trim()).filter(Boolean);
      if (!enc_1_nombre && partes[0]) enc_1_nombre = partes[0];
      if (!enc_2_nombre && partes[1]) enc_2_nombre = partes[1];
    }
    if (!enc_1_nombre && dto.becario_nombre) {
      enc_1_nombre = dto.becario_nombre.trim();
    }

    const [{ becario: b1, nombre: nombre_resuelto_1 }, { becario: b2, nombre: nombre_resuelto_2 }] =
      await Promise.all([
        this.resolverIntegranteDupla(enc_1_id, enc_1_nombre),
        this.resolverIntegranteDupla(enc_2_id, enc_2_nombre),
      ]);

    enc_1_nombre = nombre_resuelto_1;
    enc_2_nombre = nombre_resuelto_2;

    const resp_id = await this.resolverResponsableIdInstitucional(b1, b2, dto.responsable_id);

    const nuevo_refrigerio = this.refrigerio_repo.create({
      fecha: new Date(dto.fecha),
      evento_id: dto.evento_id || null,
      lugar_practica_id: dto.lugar_practica_id || null,
      descripcion: descripcion_final,
      cantidad_raciones: raciones,
      costo_unitario_bs: unitario,
      costo_total_bs: total,
      presupuesto_referencial_bs: presupuesto_ref,
      porcentaje_devolucion: porcentaje_dev,
      monto_devolucion_bs: monto_dev,
      responsable_id: resp_id,
      responsable_entrega: dto.responsable_entrega?.trim() || 'Coordinación General BUMAND',
      observaciones: obs,
      becario_encargado_1_id: enc_1_id,
      becario_encargado_1_nombre: enc_1_nombre,
      becario_encargado_2_id: enc_2_id,
      becario_encargado_2_nombre: enc_2_nombre,
      becario_id: enc_1_id,
      becario_nombre:
        dto.becario_nombre ||
        (enc_1_nombre && enc_2_nombre
          ? `${enc_1_nombre} y ${enc_2_nombre}`
          : enc_1_nombre || null),
      modalidad_preparacion: dto.modalidad_preparacion || 'cocina_diaconia',
      detalle_ingredientes: dto.detalle_ingredientes || null,
      becario_receptor_devolucion_id: dto.becario_receptor_devolucion_id || null,
      becario_receptor_devolucion_nombre: dto.becario_receptor_devolucion_nombre || null,
      estado_reposicion: dto.estado_reposicion || (total > 0 ? 'rendido_pendiente' : 'sorteado_programado'),
      firmas_conformidad: dto.firmas_conformidad || null,
    });

    const guardado = await this.refrigerio_repo.save(nuevo_refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'creado', refrigerio: guardado });
    return guardado;
  }

  async listar(
    filtros?: { fecha_inicio?: string; fecha_fin?: string },
    usuario?: Usuario,
  ): Promise<Refrigerio[]> {
    const where: Record<string, unknown> = {};

    if (filtros?.fecha_inicio && filtros?.fecha_fin) {
      where.fecha = Between(new Date(filtros.fecha_inicio), new Date(filtros.fecha_fin));
    } else if (filtros?.fecha_inicio) {
      where.fecha = MoreThanOrEqual(new Date(filtros.fecha_inicio));
    } else if (filtros?.fecha_fin) {
      where.fecha = LessThanOrEqual(new Date(filtros.fecha_fin));
    }

    if (usuario?.rol === Rol.BECARIO) {
      const becario = await this.resolverBecarioPorUsuario(usuario.id);
      if (!becario) {
        return [];
      }
      return this.refrigerio_repo.find({
        where: [
          { ...where, becario_encargado_1_id: becario.id },
          { ...where, becario_encargado_2_id: becario.id },
          { ...where, becario_id: becario.id },
        ],
        relations: {
          responsable: true,
          evento: true,
          lugar_practica: true,
        },
        order: { fecha: 'DESC', id: 'DESC' },
      });
    }

    return this.refrigerio_repo.find({
      where: Object.keys(where).length > 0 ? where : undefined,
      relations: {
        responsable: true,
        evento: true,
        lugar_practica: true,
      },
      order: { fecha: 'DESC', id: 'DESC' },
    });
  }

  async confirmarRecojo(
    id: number,
    dto: ConfirmarRecojoDto,
    usuario?: Usuario,
  ): Promise<Refrigerio> {
    const refrigerio = await this.obtenerPorId(id, usuario);

    let becario_id = dto.becario_id;
    let nombre_becario = dto.nombre_becario;

    if (usuario) {
      if (usuario.rol === Rol.BECARIO) {
        const b = await this.resolverBecarioPorUsuario(usuario.id);
        if (!b) {
          throw new ForbiddenException('Tu cuenta de usuario no está vinculada a un becario activo.');
        }
        becario_id = b.id;
        nombre_becario = b.nombre || usuario.nombre;
      } else if (!becario_id) {
        becario_id = usuario.id;
        nombre_becario = nombre_becario || usuario.nombre;
      }
    }

    const fecha_hora_actual = dto.fecha_hora || new Date().toISOString();
    const hora_actual =
      dto.hora_recojo ||
      obtenerFechaHoraBolivia().hora_hhmmss.slice(0, 5);

    const nuevo_registro = {
      becario_id: becario_id || 1,
      nombre_becario: nombre_becario || 'Becario Participante',
      fecha_hora: fecha_hora_actual,
      hora_recojo: hora_actual,
      recogido: dto.recogido !== undefined ? dto.recogido : true,
      comentario: dto.comentario || 'Ración recogida y confirmada en sistema',
    };

    let firmas = Array.isArray(refrigerio.firmas_conformidad)
      ? [...refrigerio.firmas_conformidad]
      : [];

    const indice_existente = firmas.findIndex(
      (f: any) => f && Number(f.becario_id) === Number(nuevo_registro.becario_id),
    );
    if (indice_existente >= 0) {
      firmas[indice_existente] = { ...firmas[indice_existente], ...nuevo_registro };
    } else {
      firmas.push(nuevo_registro);
    }

    refrigerio.firmas_conformidad = firmas;

    const guardado = await this.refrigerio_repo.save(refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'actualizado', refrigerio: guardado });
    return guardado;
  }

  async obtenerPorId(id: number, usuario?: Usuario): Promise<Refrigerio> {
    const refrigerio = await this.refrigerio_repo.findOne({
      where: { id },
      relations: {
        responsable: true,
        evento: true,
        lugar_practica: true,
      },
    });

    if (!refrigerio) {
      throw new NotFoundException(`Refrigerio con ID ${id} no encontrado`);
    }

    if (usuario?.rol === Rol.BECARIO) {
      const becario = await this.resolverBecarioPorUsuario(usuario.id);
      if (!becario || !this.esBecarioParteDeDupla(refrigerio, becario.id)) {
        throw new ForbiddenException(
          'Solo los becarios de la dupla designada para este viernes pueden acceder a este registro.',
        );
      }
    }

    return refrigerio;
  }

  async actualizar(id: number, dto: ActualizarRefrigerioDto): Promise<Refrigerio> {
    const refrigerio = await this.obtenerPorId(id);

    if (dto.fecha) refrigerio.fecha = new Date(dto.fecha);
    if (dto.evento_id !== undefined) refrigerio.evento_id = dto.evento_id || null;
    if (dto.lugar_practica_id !== undefined) refrigerio.lugar_practica_id = dto.lugar_practica_id || null;
    if (dto.descripcion !== undefined) refrigerio.descripcion = dto.descripcion;
    if (dto.cantidad_raciones !== undefined) refrigerio.cantidad_raciones = Number(dto.cantidad_raciones);

    if (dto.costo_total_bs !== undefined && dto.costo_unitario_bs === undefined) {
      refrigerio.costo_total_bs = Number(dto.costo_total_bs);
      if (refrigerio.cantidad_raciones > 0) {
        refrigerio.costo_unitario_bs = Number((refrigerio.costo_total_bs / refrigerio.cantidad_raciones).toFixed(2));
      }
      refrigerio.monto_devolucion_bs = refrigerio.costo_total_bs;
    } else if (dto.costo_unitario_bs !== undefined && dto.costo_total_bs === undefined) {
      refrigerio.costo_unitario_bs = Number(dto.costo_unitario_bs);
      refrigerio.costo_total_bs = Number((refrigerio.cantidad_raciones * refrigerio.costo_unitario_bs).toFixed(2));
      refrigerio.monto_devolucion_bs = refrigerio.costo_total_bs;
    } else {
      if (dto.costo_unitario_bs !== undefined) refrigerio.costo_unitario_bs = Number(dto.costo_unitario_bs);
      if (dto.costo_total_bs !== undefined) {
        refrigerio.costo_total_bs = Number(dto.costo_total_bs);
        refrigerio.monto_devolucion_bs = refrigerio.costo_total_bs;
      } else if (dto.cantidad_raciones !== undefined && refrigerio.costo_unitario_bs > 0) {
        refrigerio.costo_total_bs = Number((refrigerio.cantidad_raciones * refrigerio.costo_unitario_bs).toFixed(2));
        refrigerio.monto_devolucion_bs = refrigerio.costo_total_bs;
      }
    }

    if (dto.responsable_id !== undefined) refrigerio.responsable_id = dto.responsable_id;
    if (dto.becario_encargado_1_id !== undefined) {
      refrigerio.becario_encargado_1_id = dto.becario_encargado_1_id || null;
      refrigerio.becario_id = dto.becario_encargado_1_id || null;
    }
    if (dto.becario_encargado_1_nombre !== undefined) {
      refrigerio.becario_encargado_1_nombre = dto.becario_encargado_1_nombre || null;
      refrigerio.becario_nombre = dto.becario_encargado_1_nombre || null;
    }
    if (dto.becario_encargado_2_id !== undefined) refrigerio.becario_encargado_2_id = dto.becario_encargado_2_id || null;
    if (dto.becario_encargado_2_nombre !== undefined) refrigerio.becario_encargado_2_nombre = dto.becario_encargado_2_nombre || null;

    if (dto.becario_id !== undefined && dto.becario_encargado_1_id === undefined) {
      refrigerio.becario_id = dto.becario_id || null;
      refrigerio.becario_encargado_1_id = dto.becario_id || null;
    }
    if (dto.becario_nombre !== undefined && dto.becario_encargado_1_nombre === undefined) {
      refrigerio.becario_nombre = dto.becario_nombre || null;
      refrigerio.becario_encargado_1_nombre = dto.becario_nombre || null;
    }

    if (dto.modalidad_preparacion !== undefined) refrigerio.modalidad_preparacion = dto.modalidad_preparacion;
    if (dto.detalle_ingredientes !== undefined) refrigerio.detalle_ingredientes = dto.detalle_ingredientes || null;
    if (dto.presupuesto_referencial_bs !== undefined) refrigerio.presupuesto_referencial_bs = Number(dto.presupuesto_referencial_bs);
    if (dto.porcentaje_devolucion !== undefined) refrigerio.porcentaje_devolucion = Number(dto.porcentaje_devolucion);
    if (dto.monto_devolucion_bs !== undefined) refrigerio.monto_devolucion_bs = Number(dto.monto_devolucion_bs);
    if (dto.becario_receptor_devolucion_id !== undefined) refrigerio.becario_receptor_devolucion_id = dto.becario_receptor_devolucion_id || null;
    if (dto.becario_receptor_devolucion_nombre !== undefined) refrigerio.becario_receptor_devolucion_nombre = dto.becario_receptor_devolucion_nombre || null;
    if (dto.estado_reposicion !== undefined) refrigerio.estado_reposicion = dto.estado_reposicion;
    if (dto.responsable_entrega !== undefined) refrigerio.responsable_entrega = dto.responsable_entrega || 'Coordinación General BUMAND';
    if (dto.observaciones !== undefined) refrigerio.observaciones = dto.observaciones ?? null;
    if (dto.firmas_conformidad !== undefined) refrigerio.firmas_conformidad = dto.firmas_conformidad || null;

    const guardado = await this.refrigerio_repo.save(refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'actualizado', refrigerio: guardado });
    return guardado;
  }

  async eliminar(id: number): Promise<{ mensaje: string }> {
    const refrigerio = await this.obtenerPorId(id);
    await this.refrigerio_repo.remove(refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'eliminado', id });
    return { mensaje: `Refrigerio con ID ${id} eliminado satisfactoriamente` };
  }

  async obtenerMiTurno(usuario_id: number, usuario?: Usuario): Promise<RespuestaMiTurno> {
    const respuesta_vacia: RespuestaMiTurno = {
      es_encargado: false,
      refrigerio_activo: null,
      companero_dupla: null,
      estado_reposicion: null,
      monto_devolucion_bs: 0,
      porcentaje_devolucion: 100,
      receptor_devolucion: null,
    };

    if (usuario && usuario.rol !== Rol.BECARIO) {
      return respuesta_vacia;
    }

    const becario = await this.resolverBecarioPorUsuario(usuario_id);
    if (!becario) {
      return respuesta_vacia;
    }

    const candidatos = await this.refrigerio_repo.find({
      where: [
        { becario_encargado_1_id: becario.id },
        { becario_encargado_2_id: becario.id },
        { becario_id: becario.id },
      ],
      order: { fecha: 'DESC', id: 'DESC' },
      relations: {
        evento: true,
        lugar_practica: true,
      },
    });

    const prioridades = ['sorteado_programado', 'rendido_pendiente', 'revisado_supervisor'];
    let refrigerio: Refrigerio | null = null;
    for (const estado of prioridades) {
      const encontrado = candidatos.find((c) => c.estado_reposicion === estado);
      if (encontrado) {
        refrigerio = encontrado;
        break;
      }
    }
    if (!refrigerio && candidatos.length > 0) {
      refrigerio = candidatos[0];
    }

    if (!refrigerio) {
      return respuesta_vacia;
    }

    let companero: { id: number; nombre: string } | null = null;
    if (refrigerio.becario_encargado_1_id === becario.id && refrigerio.becario_encargado_2_id) {
      companero = {
        id: refrigerio.becario_encargado_2_id,
        nombre: refrigerio.becario_encargado_2_nombre || `Becario #${refrigerio.becario_encargado_2_id}`,
      };
    } else if (refrigerio.becario_encargado_2_id === becario.id && refrigerio.becario_encargado_1_id) {
      companero = {
        id: refrigerio.becario_encargado_1_id,
        nombre: refrigerio.becario_encargado_1_nombre || `Becario #${refrigerio.becario_encargado_1_id}`,
      };
    }

    const receptor = refrigerio.becario_receptor_devolucion_id
      ? {
          id: refrigerio.becario_receptor_devolucion_id,
          nombre: refrigerio.becario_receptor_devolucion_nombre,
          es_uno_mismo: refrigerio.becario_receptor_devolucion_id === becario.id,
        }
      : null;

    return {
      es_encargado: true,
      refrigerio_activo: refrigerio,
      companero_dupla: companero,
      estado_reposicion: refrigerio.estado_reposicion,
      monto_devolucion_bs: Number(refrigerio.monto_devolucion_bs || 0),
      porcentaje_devolucion: Number(refrigerio.porcentaje_devolucion || 100),
      receptor_devolucion: receptor,
    };
  }

  async rendirRefrigerio(
    id: number,
    dto: RendirRefrigerioDto,
    usuario?: Usuario,
  ): Promise<Refrigerio> {
    const refrigerio = await this.obtenerPorId(id, usuario);

    if (usuario?.rol === Rol.BECARIO) {
      if (refrigerio.estado_reposicion === 'aprobado_administracion') {
        throw new BadRequestException(
          'Este refrigerio ya fue aprobado y desembolsado por Administración; no puede modificarse.',
        );
      }
      refrigerio.responsable_id = usuario.id;
    }

    const menu_texto = dto.descripcion?.trim() || dto.menu_detalle?.trim();
    if (menu_texto) {
      refrigerio.descripcion = menu_texto;
    }
    refrigerio.modalidad_preparacion = dto.modalidad_preparacion || refrigerio.modalidad_preparacion || 'general';
    refrigerio.detalle_ingredientes = dto.detalle_ingredientes || null;

    if (dto.cantidad_raciones && Number(dto.cantidad_raciones) > 0) {
      refrigerio.cantidad_raciones = Number(dto.cantidad_raciones);
    } else if (!refrigerio.cantidad_raciones || refrigerio.cantidad_raciones <= 0) {
      const conteo_becarios =
        typeof this.becario_repo?.count === 'function'
          ? await this.becario_repo.count().catch(() => 0)
          : 0;
      refrigerio.cantidad_raciones = conteo_becarios > 0 ? conteo_becarios : 23;
    }

    const total_ingredientes = Array.isArray(dto.detalle_ingredientes)
      ? dto.detalle_ingredientes.reduce((acc, item) => acc + (Number(item?.costo_bs) || 0), 0)
      : 0;
    const total_ingresado = dto.costo_total_bs !== undefined ? Number(dto.costo_total_bs) : 0;

    refrigerio.costo_total_bs =
      total_ingresado > 0
        ? total_ingresado
        : total_ingredientes > 0
          ? Number(total_ingredientes.toFixed(2))
          : Number((refrigerio.cantidad_raciones * COSTO_RACION_POR_PERSONA_BS).toFixed(2));

    if (refrigerio.cantidad_raciones > 0) {
      refrigerio.costo_unitario_bs = Number(
        (refrigerio.costo_total_bs / refrigerio.cantidad_raciones).toFixed(2),
      );
    }

    refrigerio.porcentaje_devolucion = 100.0;
    refrigerio.monto_devolucion_bs = refrigerio.costo_total_bs;
    if (dto.responsable_entrega !== undefined && dto.responsable_entrega.trim()) {
      refrigerio.responsable_entrega = dto.responsable_entrega.trim();
    } else if (!refrigerio.responsable_entrega) {
      refrigerio.responsable_entrega = 'Coordinación General BUMAND';
    }
    if (dto.observaciones !== undefined) {
      refrigerio.observaciones = this.construirDetalleObservaciones(
        dto.observaciones ?? null,
        dto.sede,
        dto.sede_nombre,
        dto.bloque,
      );
    } else if (dto.sede || dto.sede_nombre || dto.bloque) {
      refrigerio.observaciones = this.construirDetalleObservaciones(
        refrigerio.observaciones ?? null,
        dto.sede,
        dto.sede_nombre,
        dto.bloque,
      );
    }
    refrigerio.estado_reposicion = 'rendido_pendiente';

    const guardado = await this.refrigerio_repo.save(refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'rendido', refrigerio: guardado });
    return guardado;
  }

  async revisarSupervisor(
    id: number,
    dto: RevisarSupervisorDto,
    supervisor_id: number,
  ): Promise<Refrigerio> {
    const refrigerio = await this.obtenerPorId(id);

    refrigerio.estado_reposicion = 'revisado_supervisor';
    refrigerio.revisado_por_supervisor_id = supervisor_id;
    refrigerio.fecha_revision_supervisor = new Date();
    refrigerio.observacion_supervisor =
      dto.observacion || 'Rendición de insumos revisada y conforme por Supervisor';

    const guardado = await this.refrigerio_repo.save(refrigerio);
    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'actualizado', refrigerio: guardado });
    return guardado;
  }

  async aprobarAdministracion(
    id: number,
    dto: AprobarAdministracionDto,
    administrador_id: number,
  ): Promise<Refrigerio> {
    const refrigerio = await this.obtenerPorId(id);

    if (!dto.becario_receptor_devolucion_id) {
      throw new BadRequestException(
        'Es obligatorio especificar el becario receptor único a quien se entrega el reembolso del 100%.',
      );
    }

    let nombre_receptor = dto.becario_receptor_devolucion_nombre;
    if (!nombre_receptor) {
      if (refrigerio.becario_encargado_1_id === dto.becario_receptor_devolucion_id) {
        nombre_receptor = refrigerio.becario_encargado_1_nombre || undefined;
      } else if (refrigerio.becario_encargado_2_id === dto.becario_receptor_devolucion_id) {
        nombre_receptor = refrigerio.becario_encargado_2_nombre || undefined;
      }
    }

    if (!nombre_receptor && this.becario_repo) {
      const b = await this.becario_repo.findOne({
        where: { id: dto.becario_receptor_devolucion_id },
        relations: { usuario: true },
      });
      if (b) {
        nombre_receptor = b.nombre || b.usuario?.nombre || `Becario #${b.id}`;
      }
    }

    refrigerio.porcentaje_devolucion = 100.0;
    refrigerio.monto_devolucion_bs = Number(refrigerio.costo_total_bs);
    refrigerio.becario_receptor_devolucion_id = dto.becario_receptor_devolucion_id;
    refrigerio.becario_receptor_devolucion_nombre = nombre_receptor || `Becario #${dto.becario_receptor_devolucion_id}`;
    refrigerio.estado_reposicion = 'aprobado_administracion';
    refrigerio.fecha_entrega_devolucion = new Date();
    refrigerio.entregado_por_usuario_id = administrador_id;

    const guardado = await this.refrigerio_repo.save(refrigerio);

    // Enviar notificación a ambos integrantes de la dupla
    if (this.notificaciones_servicio && this.becario_repo) {
      const ids_dupla = [
        refrigerio.becario_encargado_1_id,
        refrigerio.becario_encargado_2_id,
      ].filter((id): id is number => typeof id === 'number');

      for (const id_b of ids_dupla) {
        const b = await this.becario_repo.findOne({
          where: { id: id_b },
          relations: { usuario: true },
        });

        if (b?.usuario_id) {
          const fecha_formato = refrigerio.fecha.toString().split('T')[0];
          await this.notificaciones_servicio.crear({
            usuario_id: b.usuario_id,
            tipo: 'refrigerio_aprobado',
            mensaje: `El reembolso del 100% (Bs ${refrigerio.monto_devolucion_bs.toFixed(2)}) del refrigerio del ${fecha_formato} fue aprobado y entregado a ${refrigerio.becario_receptor_devolucion_nombre}. Coordinen la distribución interna según el gasto rendido.`,
          }).catch(() => undefined);
        }
      }
    }

    this.tiempo_real_gateway?.notificarRefrigerio({ accion: 'actualizado', refrigerio: guardado });
    return guardado;
  }

  async generarPlanillaReposicion(
    id: number,
    usuario?: Usuario,
  ): Promise<PlanillaReposicionRefrigerio> {
    const refrigerio = await this.obtenerPorId(id, usuario);

    const firmas = Array.isArray(refrigerio.firmas_conformidad)
      ? refrigerio.firmas_conformidad
      : [];

    const dupla_texto = [
      refrigerio.becario_encargado_1_nombre || refrigerio.becario_nombre,
      refrigerio.becario_encargado_2_nombre,
    ]
      .filter(Boolean)
      .join(' y ');
    const responsable_es_admin_o_supervisor =
      refrigerio.responsable?.rol === Rol.ADMINISTRADOR ||
      refrigerio.responsable?.rol === Rol.SUPERVISOR;
    const nombre_responsable = responsable_es_admin_o_supervisor
      ? dupla_texto || 'Dupla Designada'
      : refrigerio.responsable?.nombre || dupla_texto || 'Responsable Asignado';

    return {
      codigo_formulario: `REP-REF-${refrigerio.id.toString().padStart(5, '0')}`,
      refrigerio_id: refrigerio.id,
      fecha: refrigerio.fecha.toString().split('T')[0],
      concepto: refrigerio.descripcion,
      cantidad_raciones: Number(refrigerio.cantidad_raciones),
      costo_unitario_bs: Number(refrigerio.costo_unitario_bs),
      costo_total_bs: Number(refrigerio.costo_total_bs),
      presupuesto_referencial_bs: Number(refrigerio.presupuesto_referencial_bs || 115.0),
      porcentaje_devolucion: Number(refrigerio.porcentaje_devolucion || 100.0),
      monto_devolucion_bs: Number(refrigerio.monto_devolucion_bs || refrigerio.costo_total_bs),
      modalidad_preparacion: refrigerio.modalidad_preparacion || 'cocina_diaconia',
      dupla_encargados: {
        encargado_1: {
          id: refrigerio.becario_encargado_1_id || refrigerio.becario_id,
          nombre: refrigerio.becario_encargado_1_nombre || refrigerio.becario_nombre,
        },
        encargado_2: {
          id: refrigerio.becario_encargado_2_id,
          nombre: refrigerio.becario_encargado_2_nombre,
        },
      },
      receptor_devolucion: {
        id: refrigerio.becario_receptor_devolucion_id,
        nombre: refrigerio.becario_receptor_devolucion_nombre,
        fecha_entrega: refrigerio.fecha_entrega_devolucion,
        entregado_por_usuario_id: refrigerio.entregado_por_usuario_id,
      },
      detalle_ingredientes: refrigerio.detalle_ingredientes || [],
      responsable: {
        id: refrigerio.responsable?.id || refrigerio.responsable_id,
        nombre: nombre_responsable,
        correo: refrigerio.responsable?.correo || 'diaconia@institucion.bo',
      },
      contexto_operativo: {
        evento: refrigerio.evento?.titulo || null,
        lugar_practica: refrigerio.lugar_practica?.nombre || null,
      },
      trazabilidad_supervisor: {
        revisado_por_id: refrigerio.revisado_por_supervisor_id,
        fecha_revision: refrigerio.fecha_revision_supervisor,
        observacion: refrigerio.observacion_supervisor,
      },
      firmas_conformidad: firmas,
      total_firmas: firmas.length,
      registros_conformidad: firmas,
      total_registros_conformidad: firmas.length,
      estado_reposicion: refrigerio.estado_reposicion || 'LISTO_PARA_DESEMBOLSO',
      moneda: 'BOB (Bolivianos)',
      responsable_entrega: refrigerio.responsable_entrega || 'Coordinación General BUMAND',
      observaciones: refrigerio.observaciones || null,
      fecha_emision_planilla: new Date().toISOString(),
    };
  }
}
