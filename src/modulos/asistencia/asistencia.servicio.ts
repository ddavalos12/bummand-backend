import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { RegistroAsistencia, TipoAsistencia, EstadoAprobacionAsistencia } from './entidades/registro-asistencia.entidad';
import { Multa } from './entidades/multa.entidad';
import { CoordenadasDto } from './dtos/coordenadas.dto';
import { ConfirmarOrganizadorDto } from './dtos/confirmar-organizador.dto';
import { RegistrarAsistenciaManualDto } from './dtos/registrar-asistencia-manual.dto';
import { RectificarAsistenciaDto } from './dtos/rectificar-asistencia.dto';
import { RevisarSupervisorAsistenciaDto, AprobarAdminAsistenciaDto } from './dtos/revisar-asistencia.dto';
import { Becario } from '../becarios/entidades/becario.entidad';
import { LugarPractica } from '../lugares-practica/entidades/lugar-practica.entidad';
import { Iglesia } from '../iglesias/entidades/iglesia.entidad';
import { Justificacion, EstadoJustificacion, TipoIncidencia } from '../justificaciones/entidades/justificacion.entidad';
import { Evento, TipoEvento, EstadoEvento } from '../eventos/entidades/evento.entidad';
import { NotificacionesServicio } from '../notificaciones/notificaciones.servicio';
import { calcularDistanciaMetros } from '../../utilidades/geo.utilidad';
import { TiempoRealGateway } from '../tiempo-real/tiempo-real.gateway';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';
import {
  esRolMentor,
  obtenerBecariosDesignadosMentor,
  obtenerIdsBecariosDesignadosMentor,
} from '../../utilidades/filtro-mentor.utilidad';
import {
  avanzarMesPeriodo,
  calcularSegundosEntreHoras,
  DIA_CORTE_MENSUAL_BANCARIO,
  extraerHoraInicioHorario,
  formatearSegundosAHhmmss,
  obtenerFechaHoraBolivia,
  obtenerHorarioDelDiaSemana,
  obtenerNombrePeriodoDesdeIso,
  obtenerPeriodoActualBolivia,
  obtenerPeriodoCorteDesdeFechaIso,
  obtenerRangoMesBolivia,
  parsearMinutosDesdeHora,
} from '../../utilidades/fecha-bolivia.utilidad';

export const RADIO_MINIMO_OPERATIVO_M = 80;
export const MARGEN_GPS_MAXIMO_M = 50;
export const META_HORAS_SEMANAL = 9;
export const META_HORAS_MENSUAL = 36;
export const META_SEGUNDOS_MENSUAL = META_HORAS_MENSUAL * 3600;

export interface SedeValidadaGeocerca {
  id: number;
  nombre: string;
  radio_tolerancia_m: number;
}

export interface ResultadoCalculoRadioGeocerca {
  radio_base_m: number;
  margen_gps_m: number;
  radio_efectivo_m: number;
}

export function calcularRadioEfectivoGeocerca(
  radio_tolerancia_m?: number | null,
  precision_gps?: number | null,
): ResultadoCalculoRadioGeocerca {
  const radio_base_m = Math.max(
    Number(radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
    RADIO_MINIMO_OPERATIVO_M,
  );
  const margen_gps_m = Math.min(
    Math.max(Number(precision_gps) || 0, 0),
    MARGEN_GPS_MAXIMO_M,
  );
  return {
    radio_base_m,
    margen_gps_m,
    radio_efectivo_m: radio_base_m + margen_gps_m,
  };
}

export interface MovimientoExtractoAsistencia {
  id: number;
  fecha: string;
  fecha_corta: string;
  dia_semana: string;
  tipo: string;
  tipo_etiqueta: string;
  sede: string;
  hora_entrada: string;
  hora_salida: string | null;
  horas_dia: number;
  segundos_dia: number;
  horas_dia_hms: string;
  saldo_acumulado: number;
  saldo_acumulado_segundos: number;
  saldo_acumulado_hms: string;
  minutos_retraso: number;
  dentro_de_radio: boolean;
  distancia_metros: number;
  lat_ingreso?: number | null;
  lng_ingreso?: number | null;
  estado: string;
  estado_aprobacion: string;
}

export interface ExtractoMensualAsistencia {
  periodo: string;
  mes_nombre: string;
  fecha_inicio_corte?: string;
  fecha_fin_corte?: string;
  horas_acumuladas: number;
  segundos_acumulados: number;
  horas_acumuladas_hms: string;
  meta_horas: number;
  meta_horas_hms: string;
  diferencia_horas: number;
  diferencia_hms: string;
  porcentaje_cumplimiento: number;
  estado_meta: 'cumplido' | 'en_progreso' | 'en_riesgo';
  jornadas_totales: number;
  tasa_puntualidad: number;
  dias_permiso_aprobado?: number;
  horas_compensadas_permiso?: number;
  movimientos: MovimientoExtractoAsistencia[];
}

export interface RespuestaExtractoMensual {
  becario_id: number;
  total_horas_gestion: number;
  total_segundos_gestion: number;
  total_horas_gestion_hms: string;
  promedio_mensual: number;
  promedio_mensual_hms: string;
  total_meses: number;
  dias_permiso_aprobado?: number;
  horas_compensadas_permiso?: number;
  extracto_actual: ExtractoMensualAsistencia | null;
  extractos: ExtractoMensualAsistencia[];
}

export interface FiltrosListadoAsistencia {
  tipo?: string;
  estado?: string;
  sede?: string;
  busqueda?: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  becario_id?: number;
  usuario?: Usuario;
  supervisor_id?: number;
  limite?: number;
  pagina?: number;
  desplazamiento?: number;
}

export interface ResumenAuditoriaAsistencia {
  total_registros: number;
  dentro_geocerca: number;
  alertas_geocerca: number;
  jornadas_activas: number;
}

export interface RespuestaAsistenciaPaginada {
  registros: RegistroAsistencia[];
  total: number;
  pagina: number;
  limite: number;
  total_paginas: number;
  tiene_mas: boolean;
  resumen: ResumenAuditoriaAsistencia;
}

export const PERIODO_INICIO_GESTION = '2026-03';
export const PERIODO_FIN_MINIMO_GESTION = '2026-12';

export function generarPeriodosGestion(
  fecha_referencia: Date = new Date(),
  periodo_inicio: string = PERIODO_INICIO_GESTION,
): string[] {
  const bo = obtenerFechaHoraBolivia(fecha_referencia);
  const periodo_actual = obtenerPeriodoActualBolivia(fecha_referencia);
  let periodo_fin =
    periodo_actual > PERIODO_FIN_MINIMO_GESTION
      ? periodo_actual
      : PERIODO_FIN_MINIMO_GESTION;

  // En el día de cierre (24), pre-habilita el siguiente ciclo (ej. 2027-01 en 2026-12-24)
  if (bo.dia === DIA_CORTE_MENSUAL_BANCARIO - 1) {
    const [anio_act, mes_act] = periodo_actual.split('-').map(Number);
    if (!Number.isNaN(anio_act) && !Number.isNaN(mes_act)) {
      const siguiente_ciclo = avanzarMesPeriodo(anio_act, mes_act, 1);
      const periodo_siguiente = `${String(siguiente_ciclo.anio).padStart(4, '0')}-${String(siguiente_ciclo.mes).padStart(2, '0')}`;
      if (periodo_siguiente > periodo_fin) {
        periodo_fin = periodo_siguiente;
      }
    }
  }

  const [anio_ini, mes_ini] = periodo_inicio.split('-').map(Number);
  const [anio_fin, mes_fin] = periodo_fin.split('-').map(Number);
  if (
    Number.isNaN(anio_ini) ||
    Number.isNaN(mes_ini) ||
    Number.isNaN(anio_fin) ||
    Number.isNaN(mes_fin)
  ) {
    return [];
  }

  const periodos: string[] = [];
  let anio = anio_ini;
  let mes = mes_ini;
  while (anio < anio_fin || (anio === anio_fin && mes <= mes_fin)) {
    periodos.push(
      `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}`,
    );
    const siguiente = avanzarMesPeriodo(anio, mes, 1);
    anio = siguiente.anio;
    mes = siguiente.mes;
  }
  return periodos;
}

export function construirNombresMesesGestion(
  periodos: string[],
): Record<string, string> {
  const nombres: Record<string, string> = {};
  for (const periodo of periodos) {
    nombres[periodo] = obtenerNombrePeriodoDesdeIso(periodo);
  }
  return nombres;
}

export const PERIODOS_GESTION_2026: string[] = generarPeriodosGestion();

export const NOMBRES_MESES_GESTION: Record<string, string> =
  construirNombresMesesGestion(PERIODOS_GESTION_2026);

export const NOMBRES_DIAS_SEMANA = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

@Injectable()
export class AsistenciaServicio {
  constructor(
    @InjectRepository(RegistroAsistencia)
    private readonly asistenciaRepositorio: Repository<RegistroAsistencia>,
    @InjectRepository(Becario)
    private readonly becarioRepositorio: Repository<Becario>,
    @Optional()
    @InjectRepository(LugarPractica)
    private readonly lugarRepositorio?: Repository<LugarPractica>,
    @Optional()
    @InjectRepository(Iglesia)
    private readonly iglesiaRepositorio?: Repository<Iglesia>,
    @Optional()
    @InjectRepository(Multa)
    private readonly multaRepositorio?: Repository<Multa>,
    @Optional()
    @InjectRepository(Justificacion)
    private readonly justificacionRepositorio?: Repository<Justificacion>,
    @Optional()
    @InjectRepository(Evento)
    private readonly eventoRepositorio?: Repository<Evento>,
    @Optional()
    private readonly notificacionesServicio?: NotificacionesServicio,
    @Optional()
    private readonly tiempoRealGateway?: TiempoRealGateway,
  ) {}

  private verificarPuntualidad(
    tipo: TipoAsistencia,
    becario: Becario,
    ahora: Date = new Date(),
  ): { dentro: boolean; minutos_retraso: number; hora_prevista: string | null; advertencia?: string } {
    const bo = obtenerFechaHoraBolivia(ahora);

    if (tipo === TipoAsistencia.ESCUELA_LIDERES) {
      const hora_prevista = '14:30';
      const minutos_totales = bo.horas * 60 + bo.minutos;
      const minutos_limite = 14 * 60 + 30;

      if (minutos_totales > minutos_limite) {
        const diff_minutos = minutos_totales - minutos_limite;
        return {
          dentro: false,
          minutos_retraso: diff_minutos,
          hora_prevista,
          advertencia: `⚠ Ingreso registrado con retraso de ${diff_minutos} min (hora prevista ${hora_prevista})`,
        };
      } else {
        return {
          dentro: true,
          minutos_retraso: 0,
          hora_prevista,
          advertencia: `✓ Ingreso puntual — dentro del horario (${hora_prevista})`,
        };
      }
    }

    if (tipo === TipoAsistencia.PRACTICAS) {
      const horario_dia = obtenerHorarioDelDiaSemana(becario.horario_semanal, bo.dia_semana);

      if (!horario_dia) {
        return {
          dentro: true,
          minutos_retraso: 0,
          hora_prevista: null,
          advertencia: `Horario semanal flexible de prácticas (meta: ${META_HORAS_SEMANAL}h/sem · ${META_HORAS_MENSUAL}h/mes)`,
        };
      }

      const hora_inicio = extraerHoraInicioHorario(horario_dia) || horario_dia.split('-')[0].trim();
      const minutos_limite = parsearMinutosDesdeHora(hora_inicio);
      if (minutos_limite === null) {
        return {
          dentro: true,
          minutos_retraso: 0,
          hora_prevista: hora_inicio || null,
          advertencia: `✓ Ingreso puntual — dentro del horario (${hora_inicio})`,
        };
      }

      const minutos_totales = bo.horas * 60 + bo.minutos;
      if (minutos_totales > minutos_limite) {
        const diff_minutos = minutos_totales - minutos_limite;
        return {
          dentro: false,
          minutos_retraso: diff_minutos,
          hora_prevista: hora_inicio,
          advertencia: `⚠ Ingreso registrado con retraso de ${diff_minutos} min (hora prevista ${hora_inicio})`,
        };
      }

      return {
        dentro: true,
        minutos_retraso: 0,
        hora_prevista: hora_inicio,
        advertencia: `✓ Ingreso puntual — dentro del horario (${hora_inicio})`,
      };
    }

    return {
      dentro: true,
      minutos_retraso: 0,
      hora_prevista: null,
    };
  }

  private verificarHorario(tipo: TipoAsistencia, fecha_hora: Date = new Date()): { dentro: boolean; advertencia?: string } {
    const bo = obtenerFechaHoraBolivia(fecha_hora);
    const dia_semana = bo.dia_semana;
    const tiempo_decimal = bo.horas + bo.minutos / 60;

    if (tipo === TipoAsistencia.ESCUELA_LIDERES) {
      const es_viernes = dia_semana === 5;
      const en_ventana = tiempo_decimal >= 14.0 && tiempo_decimal <= 16.5;
      if (es_viernes && en_ventana) {
        return { dentro: true };
      }
      return {
        dentro: false,
        advertencia: 'Alerta: Escuela de Líderes se realiza los viernes a las 14:30. Marcación registrada fuera de horario institucional.',
      };
    }

    if (tipo === TipoAsistencia.PRACTICAS) {
      const es_laboral = dia_semana >= 1 && dia_semana <= 6;
      const en_jornada = tiempo_decimal >= 7.5 && tiempo_decimal <= 19.0;
      if (es_laboral && en_jornada) {
        return { dentro: true };
      }
      return {
        dentro: false,
        advertencia: 'Alerta: Marcación de prácticas realizada fuera de la jornada institucional autorizada.',
      };
    }

    return { dentro: true };
  }

  private esLugarRotativo(lugar: LugarPractica): boolean {
    const nombre_lower = (lugar.nombre || '').toLowerCase();
    return (
      lugar.id === 2 ||
      nombre_lower.includes('rotativa') ||
      nombre_lower.includes('sucursales') ||
      Number(lugar.radio_tolerancia_m) === 0
    );
  }

  private async evaluarGeocercaPracticas(
    dto: CoordenadasDto,
    becario: Becario | null,
    lugar_preferido_id?: number | null,
  ): Promise<{
    dentro_de_radio: boolean;
    distancia_m: number;
    radio_efectivo_m: number;
    sede_validada: SedeValidadaGeocerca | null;
    lugar_practica_id: number | null;
    nombre_recinto_objetivo: string;
  }> {
    const { radio_efectivo_m: radio_defecto_m } = calcularRadioEfectivoGeocerca(
      RADIO_MINIMO_OPERATIVO_M,
      dto.precision,
    );
    let nombre_recinto_objetivo = 'Sede institucional';
    let distancia_m = 999999;
    let dentro_de_radio = false;
    let radio_efectivo_m = radio_defecto_m;
    let sede_validada: SedeValidadaGeocerca | null = null;
    let lugar_practica_id: number | null = null;

    let lugar_objetivo: LugarPractica | null = null;
    const id_sede_solicitada = dto.lugar_practica_id ?? lugar_preferido_id ?? null;
    if (id_sede_solicitada && this.lugarRepositorio) {
      lugar_objetivo = await this.lugarRepositorio.findOne({
        where: { id: id_sede_solicitada },
      });
    }
    if (!lugar_objetivo && becario?.lugar_practica) {
      lugar_objetivo = becario.lugar_practica;
    }
    if (!lugar_objetivo && becario?.lugar_practica_id && this.lugarRepositorio) {
      lugar_objetivo = await this.lugarRepositorio.findOne({
        where: { id: becario.lugar_practica_id },
      });
    }

    if (lugar_objetivo) {
      nombre_recinto_objetivo = lugar_objetivo.nombre;
      lugar_practica_id = lugar_objetivo.id;
      const radio_obj = Number(lugar_objetivo.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M;
      const calculo_obj = calcularRadioEfectivoGeocerca(
        lugar_objetivo.radio_tolerancia_m,
        dto.precision,
      );
      radio_efectivo_m = calculo_obj.radio_efectivo_m;
      sede_validada = {
        id: lugar_objetivo.id,
        nombre: lugar_objetivo.nombre,
        radio_tolerancia_m: radio_obj,
      };

      if (this.esLugarRotativo(lugar_objetivo)) {
        distancia_m = 0;
        dentro_de_radio = dto.simulada !== true;
      } else if (
        lugar_objetivo.latitud !== null &&
        lugar_objetivo.latitud !== undefined &&
        lugar_objetivo.longitud !== null &&
        lugar_objetivo.longitud !== undefined
      ) {
        distancia_m = calcularDistanciaMetros(
          dto.latitud,
          dto.longitud,
          Number(lugar_objetivo.latitud),
          Number(lugar_objetivo.longitud),
        );
        dentro_de_radio = dto.simulada !== true && distancia_m <= radio_efectivo_m;
      }
    }

    // Respaldo de autodetección multisede contra todas las agencias activas de lugares_practica
    if (!dentro_de_radio && this.lugarRepositorio) {
      const sedes_institucionales = (await this.lugarRepositorio.find()) || [];
      let mejor_coincidencia: {
        sede: LugarPractica;
        distancia: number;
        radio_efectivo_m: number;
      } | null = null;

      for (const sede of sedes_institucionales) {
        if (this.esLugarRotativo(sede)) {
          continue;
        }
        if (
          sede.latitud === null ||
          sede.latitud === undefined ||
          sede.longitud === null ||
          sede.longitud === undefined
        ) {
          continue;
        }
        const d = calcularDistanciaMetros(
          dto.latitud,
          dto.longitud,
          Number(sede.latitud),
          Number(sede.longitud),
        );
        const { radio_efectivo_m: radio_eff_sede } = calcularRadioEfectivoGeocerca(
          sede.radio_tolerancia_m,
          dto.precision,
        );
        if (d <= radio_eff_sede && dto.simulada !== true) {
          if (!mejor_coincidencia || d < mejor_coincidencia.distancia) {
            mejor_coincidencia = {
              sede,
              distancia: d,
              radio_efectivo_m: radio_eff_sede,
            };
          }
        }
      }

      if (mejor_coincidencia) {
        const { sede, distancia, radio_efectivo_m: radio_eff_match } = mejor_coincidencia;
        nombre_recinto_objetivo = sede.nombre;
        distancia_m = distancia;
        radio_efectivo_m = radio_eff_match;
        dentro_de_radio = true;
        lugar_practica_id = sede.id;
        sede_validada = {
          id: sede.id,
          nombre: sede.nombre,
          radio_tolerancia_m: Number(sede.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
        };
      }
    }

    return {
      dentro_de_radio,
      distancia_m,
      radio_efectivo_m,
      sede_validada,
      lugar_practica_id,
      nombre_recinto_objetivo,
    };
  }

  async registrarIngreso(dto: CoordenadasDto): Promise<{
    registro: RegistroAsistencia;
    mensaje: string;
    advertencia?: string;
    distancia_metros: number | null;
    radio_efectivo_m: number;
    sede_validada: SedeValidadaGeocerca | null;
  }> {
    let becario = await this.becarioRepositorio.findOne({
      where: { usuario_id: dto.becario_id },
      relations: { lugar_practica: true, iglesia: true },
    });
    if (!becario) {
      becario = await this.becarioRepositorio.findOne({
        where: { id: dto.becario_id },
        relations: { lugar_practica: true, iglesia: true },
      });
    }
    if (
      !becario &&
      dto.becario_id &&
      typeof this.becarioRepositorio.create === 'function' &&
      typeof this.becarioRepositorio.save === 'function'
    ) {
      try {
        const lugar_defecto = this.lugarRepositorio
          ? await this.lugarRepositorio.findOne({ where: {} })
          : null;
        const nuevo = this.becarioRepositorio.create({
          usuario_id: dto.becario_id,
          nombre: `Becario #${dto.becario_id}`,
          carrera: 'General',
          universidad: 'Universidad Mayor de San Andrés',
          fecha_ingreso: new Date(),
          modalidad_pasajes: 'ida_y_vuelta',
          lugar_practica_id: lugar_defecto?.id ?? null,
          lugar_practica: lugar_defecto ?? null,
        });
        becario = await this.becarioRepositorio.save(nuevo);
      } catch {
        const primero = await this.becarioRepositorio.findOne({
          where: {},
          relations: { lugar_practica: true, iglesia: true },
        });
        if (primero) becario = primero;
      }
    }

    if (!becario) throw new NotFoundException('Becario no encontrado');
    const tipo = dto.tipo || TipoAsistencia.PRACTICAS;
    if (tipo === TipoAsistencia.PRACTICAS && !becario.lugar_practica && !dto.lugar_practica_id) {
      if (this.lugarRepositorio) {
        const lugar_respaldo = await this.lugarRepositorio.findOne({ where: {} });
        if (lugar_respaldo) {
          becario.lugar_practica = lugar_respaldo;
          becario.lugar_practica_id = lugar_respaldo.id;
        }
      }
      if (!becario.lugar_practica && !dto.lugar_practica_id) {
        throw new ConflictException('Becario sin lugar de prácticas asignado');
      }
    }

    const ahora = new Date();
    const bo = obtenerFechaHoraBolivia(ahora);
    const hoy = new Date(bo.anio, bo.mes - 1, bo.dia, 0, 0, 0, 0);

    const ingresoAbierto = await this.asistenciaRepositorio.findOne({
      where: { becario_id: becario.id, fecha: hoy, tipo, hora_salida: IsNull() },
    });

    if (ingresoAbierto) {
      throw new ConflictException('Ya existe un ingreso abierto hoy. Registra la salida primero.');
    }

    // Selección dinámica de la geocerca objetivo según modalidad de marcación con fórmula unificada
    const calculo_base = calcularRadioEfectivoGeocerca(RADIO_MINIMO_OPERATIVO_M, dto.precision);
    let nombre_recinto_objetivo = 'Sede institucional';
    let distancia_m = 999999;
    let radio_efectivo_m = calculo_base.radio_efectivo_m;
    let dentro_de_radio = false;
    let evento_objetivo_id: number | null = null;
    let lugar_practica_id_usado: number | null = null;
    let sede_validada: SedeValidadaGeocerca | null = null;

    if (tipo === TipoAsistencia.ACCIONES_SERVICIO) {
      // 1. Modalidad Acciones de Servicio:
      let evento_encontrado: Evento | null = null;
      if (this.eventoRepositorio) {
        if (dto.evento_id) {
          evento_encontrado = await this.eventoRepositorio.findOne({
            where: { id: dto.evento_id },
          });
        }
        if (!evento_encontrado) {
          const hoyStr = bo.fecha_iso;
          const eventos_hoy = await this.eventoRepositorio.find({
            where: {
              tipo_evento: TipoEvento.SERVICIO_DIACONAL,
            },
          });
          evento_encontrado =
            eventos_hoy.find((ev) => {
              const evFechaStr =
                ev.fecha instanceof Date
                  ? ev.fecha.toISOString().split('T')[0]
                  : String(ev.fecha).split('T')[0];
              return evFechaStr === hoyStr && ev.estado !== EstadoEvento.CANCELADO;
            }) || null;
        }
      }

      if (
        evento_encontrado &&
        evento_encontrado.latitud !== null &&
        evento_encontrado.latitud !== undefined &&
        evento_encontrado.longitud !== null &&
        evento_encontrado.longitud !== undefined
      ) {
        distancia_m = calcularDistanciaMetros(
          dto.latitud,
          dto.longitud,
          Number(evento_encontrado.latitud),
          Number(evento_encontrado.longitud),
        );
        nombre_recinto_objetivo =
          evento_encontrado.titulo ||
          evento_encontrado.direccion_referencia ||
          'Acción de Servicio Diaconal';
        const { radio_efectivo_m: radio_evento } = calcularRadioEfectivoGeocerca(
          evento_encontrado.radio_tolerancia_m || 100,
          dto.precision,
        );
        radio_efectivo_m = radio_evento;
        dentro_de_radio = dto.simulada !== true && distancia_m <= radio_efectivo_m;
        evento_objetivo_id = evento_encontrado.id;
      } else {
        // Fallback contra la iglesia del becario o catálogo eclesial
        const iglesia = becario.iglesia;
        if (
          iglesia &&
          iglesia.latitud !== null &&
          iglesia.latitud !== undefined &&
          iglesia.longitud !== null &&
          iglesia.longitud !== undefined
        ) {
          distancia_m = calcularDistanciaMetros(
            dto.latitud,
            dto.longitud,
            Number(iglesia.latitud),
            Number(iglesia.longitud),
          );
          nombre_recinto_objetivo = iglesia.nombre;
          const { radio_efectivo_m: radio_iglesia } = calcularRadioEfectivoGeocerca(
            iglesia.radio_tolerancia_m,
            dto.precision,
          );
          radio_efectivo_m = radio_iglesia;
          dentro_de_radio = dto.simulada !== true && distancia_m <= radio_efectivo_m;
        }

        // Autodetección si está en otra de las iglesias oficiales registradas en el sistema
        if (!dentro_de_radio && this.iglesiaRepositorio) {
          const todas_iglesias = await this.iglesiaRepositorio.find();
          for (const igl of todas_iglesias) {
            if (
              igl.latitud !== null &&
              igl.latitud !== undefined &&
              igl.longitud !== null &&
              igl.longitud !== undefined
            ) {
              const d = calcularDistanciaMetros(
                dto.latitud,
                dto.longitud,
                Number(igl.latitud),
                Number(igl.longitud),
              );
              const { radio_efectivo_m: radio_igl } = calcularRadioEfectivoGeocerca(
                igl.radio_tolerancia_m,
                dto.precision,
              );
              if (d <= radio_igl && dto.simulada !== true) {
                distancia_m = d;
                radio_efectivo_m = radio_igl;
                nombre_recinto_objetivo = igl.nombre;
                dentro_de_radio = true;
                break;
              }
            }
          }
        }
      }
    } else if (tipo === TipoAsistencia.ESCUELA_LIDERES) {
      // 2. Modalidad Escuela de Líderes: valida contra sede preferida o sedes autorizadas con fórmula unificada
      if (this.lugarRepositorio) {
        const sedes = (await this.lugarRepositorio.find()) || [];
        let sede_cercana = sedes[0] || null;
        let menor_distancia = 999999;
        let radio_cercana = radio_efectivo_m;
        for (const sede of sedes) {
          if (
            sede.latitud === null ||
            sede.latitud === undefined ||
            sede.longitud === null ||
            sede.longitud === undefined
          ) {
            continue;
          }
          const d = calcularDistanciaMetros(
            dto.latitud,
            dto.longitud,
            Number(sede.latitud),
            Number(sede.longitud),
          );
          const { radio_efectivo_m: radio_sede } = calcularRadioEfectivoGeocerca(
            sede.radio_tolerancia_m,
            dto.precision,
          );
          if (d < menor_distancia) {
            menor_distancia = d;
            sede_cercana = sede;
            radio_cercana = radio_sede;
          }
          if (d <= radio_sede && dto.simulada !== true) {
            distancia_m = d;
            radio_efectivo_m = radio_sede;
            nombre_recinto_objetivo = `Escuela de Líderes (${sede.nombre})`;
            lugar_practica_id_usado = sede.id;
            sede_validada = {
              id: sede.id,
              nombre: sede.nombre,
              radio_tolerancia_m: Number(sede.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
            };
            dentro_de_radio = true;
            break;
          }
        }
        if (!dentro_de_radio && sede_cercana) {
          distancia_m = menor_distancia;
          radio_efectivo_m = radio_cercana;
          nombre_recinto_objetivo = `Escuela de Líderes (${sede_cercana.nombre})`;
          lugar_practica_id_usado = sede_cercana.id;
          sede_validada = {
            id: sede_cercana.id,
            nombre: sede_cercana.nombre,
            radio_tolerancia_m: Number(sede_cercana.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
          };
        }
      }
    } else {
      // 3. Modalidad Prácticas Preprofesionales: prioriza dto.lugar_practica_id, respalda con sede asignada y autodetección
      const resultado_geo = await this.evaluarGeocercaPracticas(dto, becario);
      dentro_de_radio = resultado_geo.dentro_de_radio;
      distancia_m = resultado_geo.distancia_m;
      radio_efectivo_m = resultado_geo.radio_efectivo_m;
      sede_validada = resultado_geo.sede_validada;
      lugar_practica_id_usado = resultado_geo.lugar_practica_id;
      nombre_recinto_objetivo = resultado_geo.nombre_recinto_objetivo;
    }

    const evaluacion_horario = this.verificarPuntualidad(tipo, becario, ahora);

    const bloque_efectivo =
      dto.bloque ||
      (tipo === TipoAsistencia.ESCUELA_LIDERES
        ? 'Escuela de Líderes Diaconales'
        : tipo === TipoAsistencia.ACCIONES_SERVICIO
          ? nombre_recinto_objetivo
          : sede_validada && sede_validada.id !== becario.lugar_practica_id
            ? sede_validada.nombre
            : null);

    const registro = this.asistenciaRepositorio.create({
      becario_id: becario.id,
      tipo,
      fecha: hoy,
      hora_ingreso: bo.hora_hhmmss,
      lat_ingreso: dto.latitud,
      lng_ingreso: dto.longitud,
      bloque: bloque_efectivo,
      lugar_practica_id: lugar_practica_id_usado ?? dto.lugar_practica_id ?? null,
      confirmado_organizador: false,
      dentro_de_radio,
      dentro_de_horario: evaluacion_horario.dentro,
      minutos_retraso: evaluacion_horario.minutos_retraso,
      hora_prevista: evaluacion_horario.hora_prevista,
      evento_id: evento_objetivo_id || dto.evento_id || null,
      estado_aprobacion: EstadoAprobacionAsistencia.PENDIENTE,
    });

    await this.asistenciaRepositorio.save(registro);

    // El motor de multas aplica EXCLUSIVAMENTE a la Escuela de Líderes de los días viernes después de las 14:30 (hora Bolivia)
    const es_viernes = bo.dia_semana === 5;
    const es_escuela_lideres = tipo === TipoAsistencia.ESCUELA_LIDERES;
    if (es_escuela_lideres && es_viernes) {
      // Verificar si el becario tiene una justificación/permiso aprobado para hoy
      let tiene_permiso_aprobado = false;
      if (this.justificacionRepositorio) {
        const justificaciones_hoy = await this.justificacionRepositorio.find({
          where: { becario_id: becario.id },
        });
        const hoyStr = bo.fecha_iso;
        tiene_permiso_aprobado = justificaciones_hoy.some((j) => {
          const jFechaStr =
            j.fecha_incidencia instanceof Date
              ? j.fecha_incidencia.toISOString().split('T')[0]
              : String(j.fecha_incidencia).split('T')[0];
          return (
            jFechaStr === hoyStr &&
            (j.estado === EstadoJustificacion.APROBADA ||
              j.estado === EstadoJustificacion.APROBADO_ADMINISTRACION)
          );
        });
      }

      if (!tiene_permiso_aprobado) {
        const minutos_totales = bo.horas * 60 + bo.minutos;
        const minutos_limite_1430 = 14 * 60 + 30;

        if (minutos_totales > minutos_limite_1430) {
          const minutos_retraso_multa = Math.max(
            minutos_totales - minutos_limite_1430,
            1,
          );
          const { monto_bs, tramo } = this.calcularMultaEscuelaLideres(minutos_retraso_multa);

          if (this.multaRepositorio) {
            const nueva_multa = this.multaRepositorio.create({
              becario_id: becario.id,
              asistencia_id: registro.id,
              minutos_retraso: minutos_retraso_multa,
              monto_bs,
              motivo: `Retraso de ${minutos_retraso_multa} min en Escuela de Líderes (${tramo})`,
              fecha_aplicacion: ahora,
              es_institucional: true,
            });
            await this.multaRepositorio.save(nueva_multa);

            if (this.notificacionesServicio && becario.usuario_id) {
              try {
                await this.notificacionesServicio.crear({
                  usuario_id: becario.usuario_id,
                  tipo: 'multa_retraso',
                  mensaje: `Se ha emitido una multa institucional de Bs ${monto_bs} por retraso de ${minutos_retraso_multa} min en Escuela de Líderes (${tramo}).`,
                });
              } catch {
                // Silencioso ante fallos de notificación
              }
            }
          }
        }
      }
    }

    this.tiempoRealGateway?.notificarAsistencia({ accion: 'ingreso', registro });

    const nombre_sede = nombre_recinto_objetivo || 'Sede institucional';
    const distancia_metros =
      Number.isFinite(distancia_m) && distancia_m < 999999 ? Math.round(distancia_m) : null;
    const radio_efectivo_redondeado = Math.round(radio_efectivo_m);
    let mensaje = dentro_de_radio
      ? `Ingreso registrado correctamente en ${nombre_sede}`
      : `Ingreso registrado fuera de geocerca en ${nombre_sede} (${distancia_metros ?? Math.round(distancia_m)}m / radio ${radio_efectivo_redondeado}m)`;

    if (evaluacion_horario.advertencia) {
      mensaje += `. ${evaluacion_horario.advertencia}`;
    }

    return {
      registro,
      mensaje,
      advertencia: evaluacion_horario.advertencia,
      distancia_metros,
      radio_efectivo_m: radio_efectivo_redondeado,
      sede_validada,
    };
  }

  async registrarSalida(dto: CoordenadasDto): Promise<{
    registro: RegistroAsistencia;
    mensaje: string;
    distancia_metros: number | null;
    radio_efectivo_m: number;
    sede_validada: SedeValidadaGeocerca | null;
    dentro_de_radio_salida: boolean;
  }> {
    const tipo = dto.tipo || TipoAsistencia.PRACTICAS;
    const bo_salida = obtenerFechaHoraBolivia(new Date());
    const hoy = new Date(bo_salida.anio, bo_salida.mes - 1, bo_salida.dia, 0, 0, 0, 0);

    let becario = await this.becarioRepositorio.findOne({
      where: { usuario_id: dto.becario_id },
      relations: { lugar_practica: true, iglesia: true },
    });
    if (!becario) {
      becario = await this.becarioRepositorio.findOne({
        where: { id: dto.becario_id },
        relations: { lugar_practica: true, iglesia: true },
      });
    }
    const id_busqueda = becario ? becario.id : dto.becario_id;

    const registro_abierto = await this.asistenciaRepositorio.findOne({
      where: { becario_id: id_busqueda, fecha: hoy, tipo, hora_salida: IsNull() },
    });

    if (!registro_abierto) {
      throw new NotFoundException('No existe un ingreso abierto hoy.');
    }

    const calculo_base = calcularRadioEfectivoGeocerca(RADIO_MINIMO_OPERATIVO_M, dto.precision);
    let distancia_m = 999999;
    let radio_efectivo_m = calculo_base.radio_efectivo_m;
    let sede_validada: SedeValidadaGeocerca | null = null;
    let dentro_de_radio_salida = true;

    if (typeof dto.latitud === 'number' && typeof dto.longitud === 'number') {
      if (tipo === TipoAsistencia.PRACTICAS) {
        const resultado_geo = await this.evaluarGeocercaPracticas(
          dto,
          becario,
          registro_abierto.lugar_practica_id,
        );
        distancia_m = resultado_geo.distancia_m;
        radio_efectivo_m = resultado_geo.radio_efectivo_m;
        sede_validada = resultado_geo.sede_validada;
        dentro_de_radio_salida = resultado_geo.dentro_de_radio;
        if (!registro_abierto.lugar_practica_id && resultado_geo.lugar_practica_id) {
          registro_abierto.lugar_practica_id = resultado_geo.lugar_practica_id;
        }
      } else if (tipo === TipoAsistencia.ESCUELA_LIDERES && this.lugarRepositorio) {
        const sedes = (await this.lugarRepositorio.find()) || [];
        let mejor_sede: LugarPractica | null = null;
        let menor_distancia = 999999;
        let radio_mejor = radio_efectivo_m;
        dentro_de_radio_salida = false;
        for (const sede of sedes) {
          if (
            sede.latitud === null ||
            sede.latitud === undefined ||
            sede.longitud === null ||
            sede.longitud === undefined
          ) {
            continue;
          }
          const d = calcularDistanciaMetros(
            dto.latitud,
            dto.longitud,
            Number(sede.latitud),
            Number(sede.longitud),
          );
          const { radio_efectivo_m: radio_sede } = calcularRadioEfectivoGeocerca(
            sede.radio_tolerancia_m,
            dto.precision,
          );
          if (d < menor_distancia) {
            menor_distancia = d;
            mejor_sede = sede;
            radio_mejor = radio_sede;
          }
          if (d <= radio_sede && dto.simulada !== true) {
            distancia_m = d;
            radio_efectivo_m = radio_sede;
            dentro_de_radio_salida = true;
            sede_validada = {
              id: sede.id,
              nombre: sede.nombre,
              radio_tolerancia_m: Number(sede.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
            };
            if (!registro_abierto.lugar_practica_id) {
              registro_abierto.lugar_practica_id = sede.id;
            }
            break;
          }
        }
        if (!dentro_de_radio_salida && mejor_sede) {
          distancia_m = menor_distancia;
          radio_efectivo_m = radio_mejor;
          sede_validada = {
            id: mejor_sede.id,
            nombre: mejor_sede.nombre,
            radio_tolerancia_m: Number(mejor_sede.radio_tolerancia_m) || RADIO_MINIMO_OPERATIVO_M,
          };
        }
      }
    }

    registro_abierto.hora_salida = bo_salida.hora_hhmmss;
    registro_abierto.lat_salida = dto.latitud;
    registro_abierto.lng_salida = dto.longitud;

    const segundos_trabajados = calcularSegundosEntreHoras(
      registro_abierto.hora_ingreso,
      registro_abierto.hora_salida,
    );
    registro_abierto.horas_trabajadas =
      tipo === TipoAsistencia.ESCUELA_LIDERES
        ? 0
        : parseFloat((segundos_trabajados / 3600).toFixed(2));

    await this.asistenciaRepositorio.save(registro_abierto);

    this.tiempoRealGateway?.notificarAsistencia({ accion: 'salida', registro: registro_abierto });

    const distancia_metros =
      Number.isFinite(distancia_m) && distancia_m < 999999 ? Math.round(distancia_m) : null;
    const radio_efectivo_redondeado = Math.round(radio_efectivo_m);
    const mensaje =
      dentro_de_radio_salida || distancia_metros === null
        ? 'Salida registrada correctamente'
        : `Salida registrada fuera de geocerca en ${sede_validada?.nombre || 'Sede institucional'} (${distancia_metros}m / radio ${radio_efectivo_redondeado}m)`;

    return {
      registro: registro_abierto,
      mensaje,
      distancia_metros,
      radio_efectivo_m: radio_efectivo_redondeado,
      sede_validada,
      dentro_de_radio_salida,
    };
  }

  async confirmarOrganizador(
    dto: ConfirmarOrganizadorDto,
  ): Promise<{ mensaje: string; confirmados: number }> {
    const ids: number[] = [];
    if (dto.asistencia_ids && Array.isArray(dto.asistencia_ids)) {
      ids.push(...dto.asistencia_ids);
    }
    if (dto.asistencia_id) {
      ids.push(dto.asistencia_id);
    }

    if (ids.length === 0) {
      throw new BadRequestException('Debe proporcionar al menos un ID de asistencia para confirmar');
    }

    let confirmados = 0;
    for (const id of ids) {
      const reg = await this.asistenciaRepositorio.findOne({ where: { id } });
      if (reg) {
        reg.confirmado_organizador = true;
        await this.asistenciaRepositorio.save(reg);
        confirmados++;
      }
    }

    return {
      mensaje: `Presencia física confirmada por el organizador para ${confirmados} registro(s)`,
      confirmados,
    };
  }

  private esMultaEscuelaLideres(multa: Multa): boolean {
    if (multa.asistencia?.tipo) {
      return multa.asistencia.tipo === TipoAsistencia.ESCUELA_LIDERES;
    }
    const motivo = (multa.motivo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (motivo.includes('practica') || motivo.includes('acciones de servicio')) {
      return false;
    }
    return true;
  }

  async obtenerMultas(usuario?: Usuario, supervisor_id?: number): Promise<Multa[]> {
    if (!this.multaRepositorio) return [];
    let multas = await this.multaRepositorio.find({
      relations: { becario: { usuario: true, supervisor: true }, asistencia: true },
      order: { fecha_aplicacion: 'DESC' },
    });

    multas = multas.filter((m) => this.esMultaEscuelaLideres(m));

    if (esRolMentor(usuario?.rol) || supervisor_id) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becarioRepositorio,
        usuario,
        supervisor_id ?? usuario?.id,
      );
      if (ids_permitidos.size > 0) {
        multas = multas.filter((m) => ids_permitidos.has(m.becario_id));
      } else {
        const sup_id = supervisor_id ?? usuario?.id;
        multas = multas.filter((m) => m.becario?.supervisor_id === sup_id);
      }
    }

    return multas;
  }

  async obtenerMisMultas(usuario_id: number): Promise<Multa[]> {
    if (!this.multaRepositorio) return [];
    const becario = await this.becarioRepositorio.findOne({ where: { usuario_id } });
    if (!becario) return [];
    const multas = await this.multaRepositorio.find({
      where: { becario_id: becario.id },
      relations: { asistencia: true },
      order: { fecha_aplicacion: 'DESC' },
    });
    return multas.filter((m) => this.esMultaEscuelaLideres(m));
  }

  async registrarAsistenciaManual(
    dto: RegistrarAsistenciaManualDto,
  ): Promise<RegistroAsistencia> {
    const id_busqueda = dto.becario_id ?? dto.becarioId;
    if (!id_busqueda) {
      throw new BadRequestException('El identificador del becario es requerido');
    }

    const becario = await this.becarioRepositorio.findOne({
      where: [{ id: id_busqueda }, { usuario_id: id_busqueda }],
    });

    if (!becario) {
      throw new NotFoundException('Becario no encontrado');
    }

    const tipo = dto.tipo || TipoAsistencia.PRACTICAS;
    const hora_ingreso_raw = dto.hora_ingreso || dto.horaIngreso || '08:00';
    const hora_salida_raw = dto.hora_salida || dto.horaSalida || null;

    const hora_ingreso = hora_ingreso_raw.length === 5 ? `${hora_ingreso_raw}:00` : hora_ingreso_raw;
    const hora_salida = hora_salida_raw ? (hora_salida_raw.length === 5 ? `${hora_salida_raw}:00` : hora_salida_raw) : null;

    let horas_trabajadas: number | null = null;
    if (tipo === TipoAsistencia.ESCUELA_LIDERES) {
      horas_trabajadas = 0;
    } else if (hora_salida) {
      const segundos = calcularSegundosEntreHoras(hora_ingreso, hora_salida);
      horas_trabajadas = segundos > 0 ? parseFloat((segundos / 3600).toFixed(2)) : 0;
    }

    const [anio, mes, dia] = dto.fecha.split('-').map(Number);
    const fecha_obj = new Date(anio, mes - 1, dia);

    const registro = this.asistenciaRepositorio.create({
      becario_id: becario.id,
      tipo,
      fecha: fecha_obj,
      hora_ingreso,
      hora_salida: hora_salida || undefined,
      horas_trabajadas: horas_trabajadas ?? undefined,
      dentro_de_radio: true,
      dentro_de_horario: true,
      minutos_retraso: 0,
      confirmado_organizador: true,
      es_registro_manual: true,
      bloque:
        tipo === TipoAsistencia.ESCUELA_LIDERES
          ? 'Escuela de Líderes Diaconales'
          : null,
      motivo_contingencia:
        dto.motivo_contingencia ||
        dto.motivoContingencia ||
        dto.motivo ||
        'Registro manual administrativo (contingencia sin megas/olvido)',
      lugar_practica_id: dto.lugar_practica_id ?? dto.lugarPracticaId ?? null,
      evento_id: dto.evento_id ?? dto.eventoId ?? null,
    });

    const guardado = await this.asistenciaRepositorio.save(registro);

    if (this.tiempoRealGateway) {
      if (typeof (this.tiempoRealGateway as any).notificarAsistenciaActualizada === 'function') {
        (this.tiempoRealGateway as any).notificarAsistenciaActualizada({ accion: 'manual', registro: guardado });
      }
      if (typeof this.tiempoRealGateway.notificarAsistencia === 'function') {
        this.tiempoRealGateway.notificarAsistencia({ accion: 'manual', registro: guardado });
      }
    }

    const copia_registro = { ...guardado };
    return Object.assign(guardado, {
      registro: copia_registro,
      mensaje: 'Asistencia manual registrada satisfactoriamente.',
    });
  }

  async obtenerPorUsuario(
    usuario_id?: number,
    becario_id?: number,
    usuario_autenticado?: Usuario,
  ): Promise<RegistroAsistencia[]> {
    if (esRolMentor(usuario_autenticado?.rol)) {
      return this.obtenerTodos({
        becario_id: becario_id ? Number(becario_id) : undefined,
        usuario: usuario_autenticado,
      });
    }

    let id_becario = becario_id;
    if (!id_becario && usuario_id) {
      let becario = await this.becarioRepositorio.findOne({
        where: { usuario_id },
      });
      if (!becario) {
        becario = await this.becarioRepositorio.findOne({
          where: { id: usuario_id },
        });
      }
      if (becario) {
        id_becario = becario.id;
      } else {
        id_becario = usuario_id;
      }
    }
    if (!id_becario) {
      return [];
    }
    const registros = await this.asistenciaRepositorio.find({
      where: { becario_id: id_becario },
      relations: {
        becario: { usuario: true, supervisor: true, lugar_practica: true, iglesia: true },
      },
      order: { fecha: 'DESC', created_at: 'DESC' },
    });
    return this.enriquecerRegistros(registros);
  }

  private calcularDistanciaRegistro(
    registro: RegistroAsistencia,
    becario?: Becario | null,
  ): number | null {
    if (
      registro.lat_ingreso === null ||
      registro.lat_ingreso === undefined ||
      registro.lng_ingreso === null ||
      registro.lng_ingreso === undefined
    ) {
      return null;
    }
    const objetivo =
      registro.tipo === TipoAsistencia.ACCIONES_SERVICIO
        ? becario?.iglesia
        : becario?.lugar_practica;
    if (
      objetivo &&
      objetivo.latitud !== null &&
      objetivo.latitud !== undefined &&
      objetivo.longitud !== null &&
      objetivo.longitud !== undefined
    ) {
      return Math.round(
        calcularDistanciaMetros(
          Number(registro.lat_ingreso),
          Number(registro.lng_ingreso),
          Number(objetivo.latitud),
          Number(objetivo.longitud),
        ),
      );
    }
    return null;
  }

  private normalizarHoraTexto(hora?: string | null): string | null {
    if (!hora) return null;
    const partes = String(hora).trim().split(':');
    if (partes.length < 2) return null;
    const hh = partes[0].padStart(2, '0').slice(-2);
    const mm = partes[1].padStart(2, '0').slice(-2);
    const ss = (partes[2] || '00').slice(0, 2).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  private calcularSegundosRegistro(
    registro: RegistroAsistencia,
    tiene_permiso: boolean = false,
  ): number {
    if (registro.tipo === TipoAsistencia.ESCUELA_LIDERES && !tiene_permiso) {
      return 0;
    }
    if (registro.hora_ingreso && registro.hora_salida) {
      const segundos = calcularSegundosEntreHoras(registro.hora_ingreso, registro.hora_salida);
      if (segundos > 0) return segundos;
    }
    const horas_num = Number(registro.horas_trabajadas);
    if (!Number.isNaN(horas_num) && horas_num > 0) {
      return Math.round(horas_num * 3600);
    }
    return tiene_permiso ? 4 * 3600 : 0;
  }

  private async enriquecerRegistros(registros: RegistroAsistencia[]): Promise<RegistroAsistencia[]> {
    if (!registros || registros.length === 0) {
      return registros;
    }

    const mapa_multas = new Map<number, Multa>();
    if (this.multaRepositorio && typeof this.multaRepositorio.find === 'function') {
      try {
        const ids = registros.map((r) => r.id).filter((id) => typeof id === 'number' && id > 0);
        if (ids.length > 0) {
          const multas = (await this.multaRepositorio.find({
            where: { asistencia_id: In(ids) },
          })) || [];
          for (const multa of multas) {
            if (multa.asistencia_id) {
              mapa_multas.set(multa.asistencia_id, multa);
            }
          }
        }
      } catch {
        // Silencioso si la relación o repositorio no están disponibles en entorno de prueba
      }
    }

    for (const registro of registros) {
      const dist = this.calcularDistanciaRegistro(registro, registro.becario);
      const segs = this.calcularSegundosRegistro(registro, false);
      const extra = registro as unknown as Record<string, unknown>;
      const tipo_reg = registro.tipo || TipoAsistencia.PRACTICAS;

      let es_viernes = false;
      if (registro.fecha) {
        const fecha_iso =
          registro.fecha instanceof Date
            ? registro.fecha.toISOString().substring(0, 10)
            : String(registro.fecha).substring(0, 10);
        const [anio_f, mes_f, dia_f] = fecha_iso.split('-').map(Number);
        if (!Number.isNaN(anio_f) && !Number.isNaN(mes_f) && !Number.isNaN(dia_f)) {
          es_viernes = new Date(Date.UTC(anio_f, mes_f - 1, dia_f, 12, 0, 0)).getUTCDay() === 5;
        }
      }

      const sede_nombre =
        tipo_reg === TipoAsistencia.ESCUELA_LIDERES
          ? registro.bloque || 'Escuela de Líderes Diaconales'
          : tipo_reg === TipoAsistencia.ACCIONES_SERVICIO
            ? registro.bloque || registro.becario?.iglesia?.nombre || 'Acción de Servicio Diaconal'
            : registro.bloque ||
              registro.becario?.lugar_practica?.nombre ||
              'Oficina Central Diaconía IFD - El Alto';

      const multa_asociada = mapa_multas.get(registro.id);
      const aprobado_admin =
        registro.estado_aprobacion === EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION;
      let monto_multa_bs = 0;
      let exime_multa = false;

      if (aprobado_admin) {
        monto_multa_bs = 0;
        exime_multa = true;
      } else if (multa_asociada) {
        monto_multa_bs = Number(multa_asociada.monto_bs || 0);
        exime_multa = monto_multa_bs === 0 && (registro.minutos_retraso || 0) > 0;
      } else if (
        tipo_reg === TipoAsistencia.ESCUELA_LIDERES &&
        es_viernes &&
        (registro.minutos_retraso || 0) > 0
      ) {
        monto_multa_bs = this.calcularMultaEscuelaLideres(registro.minutos_retraso).monto_bs;
      }

      if (dist !== null) {
        extra.distancia_ingreso_m = dist;
      }
      extra.tipo_actividad = tipo_reg;
      extra.sede_nombre = sede_nombre;
      extra.es_viernes = es_viernes;
      extra.monto_multa_bs = monto_multa_bs;
      extra.exime_multa = exime_multa;
      extra.segundos_trabajados = segs;
      extra.horas_trabajadas_hms =
        registro.hora_salida || segs > 0 || tipo_reg === TipoAsistencia.ESCUELA_LIDERES
          ? formatearSegundosAHhmmss(segs)
          : 'En curso';
    }
    return registros;
  }

  async listarAsistencias(opciones?: FiltrosListadoAsistencia): Promise<RegistroAsistencia[]> {
    return this.obtenerTodos(opciones);
  }

  async obtenerAuditorias(opciones?: FiltrosListadoAsistencia): Promise<RegistroAsistencia[]> {
    return this.obtenerTodos(opciones);
  }

  private async construirConsultaAsistencias(opciones?: FiltrosListadoAsistencia) {
    let becario_id_efectivo = opciones?.becario_id;
    let ids_mentor_permitidos: Set<number> | null = null;
    let supervisor_id_filtro: number | null = null;

    if (opciones?.usuario?.rol === Rol.BECARIO) {
      let becario_propio = await this.becarioRepositorio.findOne({
        where: { usuario_id: opciones.usuario.id },
      });
      if (!becario_propio) {
        becario_propio = await this.becarioRepositorio.findOne({
          where: { id: opciones.usuario.id },
        });
      }
      becario_id_efectivo = becario_propio?.id ?? opciones.usuario.id;
    } else if (esRolMentor(opciones?.usuario?.rol) || opciones?.supervisor_id) {
      ids_mentor_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becarioRepositorio,
        opciones?.usuario,
        opciones?.supervisor_id ?? opciones?.usuario?.id,
      );
      if (
        becario_id_efectivo &&
        ids_mentor_permitidos.size > 0 &&
        !ids_mentor_permitidos.has(Number(becario_id_efectivo))
      ) {
        return { vacio: true as const, qb: null, ids_mentor_permitidos };
      }
      if (ids_mentor_permitidos.size === 0) {
        supervisor_id_filtro = opciones?.supervisor_id ?? opciones?.usuario?.id ?? null;
      }
    }

    const qb = this.asistenciaRepositorio
      .createQueryBuilder('asistencia')
      .leftJoinAndSelect('asistencia.becario', 'becario')
      .leftJoinAndSelect('becario.usuario', 'usuario')
      .leftJoinAndSelect('becario.lugar_practica', 'lugar_practica')
      .leftJoinAndSelect('becario.iglesia', 'iglesia');

    if (ids_mentor_permitidos && ids_mentor_permitidos.size > 0) {
      qb.andWhere('asistencia.becario_id IN (:...idsMentor)', {
        idsMentor: Array.from(ids_mentor_permitidos),
      });
    } else if (supervisor_id_filtro !== null) {
      qb.andWhere('becario.supervisor_id = :supervisorIdFiltro', {
        supervisorIdFiltro: supervisor_id_filtro,
      });
    }

    if (becario_id_efectivo) {
      qb.andWhere('asistencia.becario_id = :bId', { bId: becario_id_efectivo });
    }
    if (opciones?.tipo && opciones.tipo !== 'todas' && opciones.tipo !== 'todos') {
      qb.andWhere('asistencia.tipo = :tipo', { tipo: opciones.tipo });
    }
    if (opciones?.fecha_inicio && /^\d{4}-\d{2}-\d{2}$/.test(opciones.fecha_inicio.trim())) {
      qb.andWhere('asistencia.fecha >= :inicio', { inicio: opciones.fecha_inicio.trim() });
    }
    if (opciones?.fecha_fin && /^\d{4}-\d{2}-\d{2}$/.test(opciones.fecha_fin.trim())) {
      qb.andWhere('asistencia.fecha <= :fin', { fin: opciones.fecha_fin.trim() });
    }
    if (opciones?.sede && opciones.sede !== 'todas') {
      qb.andWhere(
        `CASE
          WHEN asistencia.tipo = :tipoLideresSede THEN COALESCE(NULLIF(asistencia.bloque, ''), 'Escuela de Líderes Diaconales')
          WHEN asistencia.tipo = :tipoServicioSede THEN COALESCE(NULLIF(asistencia.bloque, ''), NULLIF(iglesia.nombre, ''), 'Acción de Servicio Diaconal')
          ELSE COALESCE(NULLIF(asistencia.bloque, ''), NULLIF(lugar_practica.nombre, ''), 'Oficina Central Diaconía IFD - El Alto')
        END = :sedeNombre`,
        {
          tipoLideresSede: TipoAsistencia.ESCUELA_LIDERES,
          tipoServicioSede: TipoAsistencia.ACCIONES_SERVICIO,
          sedeNombre: opciones.sede.trim(),
        },
      );
    }

    const estado_filtro = opciones?.estado?.trim();
    if (estado_filtro && estado_filtro !== 'todos') {
      const es_pendiente_sql =
        '(asistencia.estado_aprobacion IS NULL OR asistencia.estado_aprobacion NOT IN (:...estadosResueltos))';
      const estados_resueltos = [
        EstadoAprobacionAsistencia.REVISADO_SUPERVISOR,
        EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
      ];

      switch (estado_filtro) {
        case 'revisado_supervisor':
          qb.andWhere('asistencia.estado_aprobacion = :estadoRevSup', {
            estadoRevSup: EstadoAprobacionAsistencia.REVISADO_SUPERVISOR,
          });
          break;
        case 'convalidado':
        case 'aprobado_administracion':
          qb.andWhere('asistencia.estado_aprobacion = :estadoAprobAdmin', {
            estadoAprobAdmin: EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
          });
          break;
        case 'en_curso':
          qb.andWhere(`${es_pendiente_sql} AND asistencia.hora_salida IS NULL`, {
            estadosResueltos: estados_resueltos,
          });
          break;
        case 'fuera_geocerca':
          qb.andWhere(
            `${es_pendiente_sql} AND asistencia.hora_salida IS NOT NULL AND asistencia.dentro_de_radio = false`,
            { estadosResueltos: estados_resueltos },
          );
          break;
        case 'tardanza':
          qb.andWhere(
            `${es_pendiente_sql} AND asistencia.hora_salida IS NOT NULL AND asistencia.dentro_de_radio = true AND asistencia.dentro_de_horario = false`,
            { estadosResueltos: estados_resueltos },
          );
          break;
        case 'conforme':
          qb.andWhere(
            `${es_pendiente_sql} AND asistencia.hora_salida IS NOT NULL AND asistencia.dentro_de_radio = true AND COALESCE(asistencia.dentro_de_horario, true) = true`,
            { estadosResueltos: estados_resueltos },
          );
          break;
        case 'alertas':
          qb.andWhere(
            `(asistencia.dentro_de_radio = false OR (${es_pendiente_sql} AND asistencia.hora_salida IS NOT NULL AND asistencia.dentro_de_horario = false))`,
            { estadosResueltos: estados_resueltos },
          );
          break;
        default:
          break;
      }
    }

    const busqueda_limpia = opciones?.busqueda?.trim();
    if (busqueda_limpia) {
      qb.andWhere(
        `(
          COALESCE(becario.nombre, '') ILIKE :busqueda
          OR COALESCE(usuario.nombre, '') ILIKE :busqueda
          OR COALESCE(becario.carrera, '') ILIKE :busqueda
          OR COALESCE(becario.ci, '') ILIKE :busqueda
          OR COALESCE(asistencia.bloque, '') ILIKE :busqueda
          OR COALESCE(lugar_practica.nombre, '') ILIKE :busqueda
          OR COALESCE(iglesia.nombre, '') ILIKE :busqueda
          OR CAST(asistencia.fecha AS TEXT) ILIKE :busqueda
        )`,
        { busqueda: `%${busqueda_limpia}%` },
      );
    }

    return { vacio: false as const, qb, ids_mentor_permitidos };
  }

  private sanitizarContrasenasRegistros(registros: RegistroAsistencia[]): void {
    for (const registro of registros) {
      if (registro.becario?.usuario && 'contrasena' in registro.becario.usuario) {
        delete (registro.becario.usuario as unknown as Record<string, unknown>).contrasena;
      }
    }
  }

  async obtenerTodos(opciones?: FiltrosListadoAsistencia): Promise<RegistroAsistencia[]> {
    const consulta = await this.construirConsultaAsistencias(opciones);
    if (consulta.vacio || !consulta.qb) {
      return [];
    }

    const { qb } = consulta;
    const tiene_rango = Boolean(opciones?.fecha_inicio || opciones?.fecha_fin);
    const limite_numerico = Number(opciones?.limite);
    const limite_efectivo =
      Number.isFinite(limite_numerico) && limite_numerico > 0
        ? Math.min(Math.floor(limite_numerico), 2000)
        : tiene_rango
          ? 2000
          : 120;

    const pagina_numerica = Number(opciones?.pagina);
    const desplazamiento_numerico = Number(opciones?.desplazamiento);
    const desplazamiento_efectivo =
      opciones?.desplazamiento !== undefined && Number.isFinite(desplazamiento_numerico)
        ? Math.max(0, Math.floor(desplazamiento_numerico))
        : opciones?.pagina !== undefined && Number.isFinite(pagina_numerica) && pagina_numerica >= 1
          ? (Math.floor(pagina_numerica) - 1) * limite_efectivo
          : 0;

    qb.orderBy('asistencia.fecha', 'DESC')
      .addOrderBy('asistencia.created_at', 'DESC')
      .addOrderBy('asistencia.id', 'DESC');

    if (desplazamiento_efectivo > 0) {
      qb.skip(desplazamiento_efectivo);
    }
    qb.take(limite_efectivo);

    const registros = await qb.getMany();
    this.sanitizarContrasenasRegistros(registros);
    return this.enriquecerRegistros(registros);
  }

  async obtenerPaginado(opciones?: FiltrosListadoAsistencia): Promise<RespuestaAsistenciaPaginada> {
    const pagina_numerica = Number(opciones?.pagina);
    const pagina_efectiva =
      Number.isFinite(pagina_numerica) && pagina_numerica >= 1 ? Math.floor(pagina_numerica) : 1;

    const limite_numerico = Number(opciones?.limite);
    const limite_efectivo =
      Number.isFinite(limite_numerico) && limite_numerico > 0
        ? Math.min(Math.floor(limite_numerico), 200)
        : 50;

    const desplazamiento_numerico = Number(opciones?.desplazamiento);
    const desplazamiento_efectivo =
      opciones?.desplazamiento !== undefined && Number.isFinite(desplazamiento_numerico)
        ? Math.max(0, Math.floor(desplazamiento_numerico))
        : (pagina_efectiva - 1) * limite_efectivo;

    const consulta = await this.construirConsultaAsistencias(opciones);
    if (consulta.vacio || !consulta.qb) {
      return {
        registros: [],
        total: 0,
        pagina: pagina_efectiva,
        limite: limite_efectivo,
        total_paginas: 0,
        tiene_mas: false,
        resumen: {
          total_registros: 0,
          dentro_geocerca: 0,
          alertas_geocerca: 0,
          jornadas_activas: 0,
        },
      };
    }

    const { qb } = consulta;
    const resumen_crudo = await qb
      .clone()
      .select('COUNT(asistencia.id)', 'total_registros')
      .addSelect(
        'SUM(CASE WHEN asistencia.dentro_de_radio = true THEN 1 ELSE 0 END)',
        'dentro_geocerca',
      )
      .addSelect(
        'SUM(CASE WHEN asistencia.dentro_de_radio = false AND (asistencia.estado_aprobacion IS NULL OR asistencia.estado_aprobacion <> :estadoAprobAdminResumen) THEN 1 ELSE 0 END)',
        'alertas_geocerca',
      )
      .addSelect(
        'SUM(CASE WHEN asistencia.hora_salida IS NULL THEN 1 ELSE 0 END)',
        'jornadas_activas',
      )
      .setParameter(
        'estadoAprobAdminResumen',
        EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
      )
      .getRawOne<{
        total_registros?: string | number;
        dentro_geocerca?: string | number;
        alertas_geocerca?: string | number;
        jornadas_activas?: string | number;
      }>();

    const total = Number(resumen_crudo?.total_registros || 0);
    const resumen: ResumenAuditoriaAsistencia = {
      total_registros: total,
      dentro_geocerca: Number(resumen_crudo?.dentro_geocerca || 0),
      alertas_geocerca: Number(resumen_crudo?.alertas_geocerca || 0),
      jornadas_activas: Number(resumen_crudo?.jornadas_activas || 0),
    };

    qb.orderBy('asistencia.fecha', 'DESC')
      .addOrderBy('asistencia.created_at', 'DESC')
      .addOrderBy('asistencia.id', 'DESC')
      .skip(desplazamiento_efectivo)
      .take(limite_efectivo);

    const registros = await qb.getMany();
    this.sanitizarContrasenasRegistros(registros);
    const registros_enriquecidos = await this.enriquecerRegistros(registros);
    const total_paginas = total > 0 ? Math.ceil(total / limite_efectivo) : 0;
    const tiene_mas = desplazamiento_efectivo + registros_enriquecidos.length < total;

    return {
      registros: registros_enriquecidos,
      total,
      pagina: pagina_efectiva,
      limite: limite_efectivo,
      total_paginas,
      tiene_mas,
      resumen,
    };
  }

  private calcularMultaEscuelaLideres(minutos: number): { monto_bs: number; tramo: string } {
    if (minutos <= 10) {
      return { monto_bs: 10, tramo: 'de 1 a 10 minutos (Bs 10)' };
    }
    if (minutos <= 30) {
      return { monto_bs: 20, tramo: 'de 11 a 30 minutos (Bs 20)' };
    }
    if (minutos <= 60) {
      return { monto_bs: 30, tramo: 'de 31 a 60 minutos (Bs 30)' };
    }
    return { monto_bs: 50, tramo: 'más de 60 minutos (Bs 50)' };
  }

  async obtenerHorasMensuales(
    usuario?: Usuario,
    supervisor_id?: number,
    mes_consulta?: string,
  ): Promise<
    Array<{
      becario_id: number;
      usuario_id: number;
      supervisor_id?: number | null;
      nombre: string;
      ci: string;
      sede: string;
      correo: string;
      carrera: string;
      mes_actual: string;
      horas_realizadas: number;
      horas_mes_actual: number;
      segundos_mes_actual: number;
      horas_mes_actual_hms: string;
      dias_asistidos: number;
      tardanzas_viernes: number;
      multas_acumuladas_bs: number;
      detalle_multas: Array<{
        id: number;
        fecha: string;
        minutos_retraso: number;
        monto_bs: number;
        motivo: string;
      }>;
      jornadas: Array<{
        id: number | string;
        fecha: string;
        hora_ingreso: string | null;
        hora_salida: string | null;
        horas: number;
        segundos: number;
        horas_hms: string;
        tipo: string;
        sede: string | null;
        minutos_retraso: number;
        estado: string;
        es_permiso: boolean;
      }>;
      meta_horas: number;
      meta_horas_hms: string;
      meta_horas_semanal: number;
      horas_excedentes: number;
      horas_excedentes_hms: string;
      porcentaje_cumplimiento: number;
      estado_meta: 'meta_superada' | 'cumplido' | 'en_progreso' | 'en_riesgo';
      total_horas: number;
      total_segundos: number;
      total_horas_hms: string;
      dias_permiso_aprobado: number;
      horas_compensadas_permiso: number;
      meses: Record<string, number>;
      meses_hms: Record<string, string>;
    }>
  > {
    const [todos_becarios, todas_justificaciones, todas_multas, todos_lugares] = await Promise.all([
      this.becarioRepositorio.find({
        relations: {
          usuario: true,
          supervisor: true,
          lugar_practica: true,
          registros_asistencia: true,
        },
        order: { id: 'ASC' },
      }),
      this.justificacionRepositorio && typeof this.justificacionRepositorio.find === 'function'
        ? this.justificacionRepositorio.find({
            where: [
              { estado: EstadoJustificacion.APROBADA },
              { estado: EstadoJustificacion.APROBADO_ADMINISTRACION },
            ],
          })
        : Promise.resolve([]),
      this.multaRepositorio && typeof this.multaRepositorio.find === 'function'
        ? this.multaRepositorio.find({
            relations: { asistencia: true },
            order: { fecha_aplicacion: 'DESC' },
          })
        : Promise.resolve([]),
      this.lugarRepositorio && typeof this.lugarRepositorio.find === 'function'
        ? this.lugarRepositorio.find()
        : Promise.resolve([]),
    ]);

    const mapa_sedes = new Map<number, string>();
    for (const lugar of todos_lugares || []) {
      if (lugar?.id && lugar?.nombre) {
        mapa_sedes.set(lugar.id, lugar.nombre);
      }
    }

    let becarios = todos_becarios;
    if (esRolMentor(usuario?.rol) || supervisor_id) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becarioRepositorio,
        usuario,
        supervisor_id ?? usuario?.id,
      );
      if (ids_permitidos.size > 0) {
        becarios = todos_becarios.filter((b) => ids_permitidos.has(b.id));
      } else {
        const sup_id = supervisor_id ?? usuario?.id;
        becarios = todos_becarios.filter((b) => b.supervisor_id === sup_id);
      }
    } else if (usuario?.rol === Rol.BECARIO) {
      becarios = todos_becarios.filter(
        (b) => b.usuario_id === usuario.id || b.id === usuario.id,
      );
    }

    const permisos_por_becario = new Map<number, Set<string>>();
    for (const j of todas_justificaciones || []) {
      if (!j.becario_id || !j.fecha_incidencia) continue;
      const f_str =
        j.fecha_incidencia instanceof Date
          ? j.fecha_incidencia.toISOString().split('T')[0]
          : String(j.fecha_incidencia).split('T')[0];
      const set_fechas = permisos_por_becario.get(j.becario_id) || new Set<string>();
      set_fechas.add(f_str);
      permisos_por_becario.set(j.becario_id, set_fechas);
    }

    const clave_mes_actual =
      mes_consulta && /^\d{4}-\d{2}$/.test(mes_consulta.trim())
        ? mes_consulta.trim()
        : obtenerPeriodoActualBolivia();

    const multas_por_becario_mes = new Map<
      number,
      Array<{
        id: number;
        fecha: string;
        minutos_retraso: number;
        monto_bs: number;
        motivo: string;
      }>
    >();

    for (const m of todas_multas || []) {
      if (!m || !m.becario_id) continue;
      if (!this.esMultaEscuelaLideres(m)) continue;
      const monto_bs = Number(m.monto_bs || 0);
      if (monto_bs <= 0) continue;

      let fecha_multa = '';
      if (m.asistencia?.fecha) {
        fecha_multa =
          typeof m.asistencia.fecha === 'string'
            ? (m.asistencia.fecha as string).substring(0, 10)
            : (m.asistencia.fecha as Date).toISOString().substring(0, 10);
      } else if (m.fecha_aplicacion) {
        fecha_multa =
          m.fecha_aplicacion instanceof Date
            ? obtenerFechaHoraBolivia(m.fecha_aplicacion).fecha_iso
            : String(m.fecha_aplicacion).substring(0, 10);
      }
      if (!fecha_multa) continue;

      const periodo_multa =
        obtenerPeriodoCorteDesdeFechaIso(fecha_multa) || fecha_multa.substring(0, 7);
      if (periodo_multa !== clave_mes_actual) continue;

      const lista = multas_por_becario_mes.get(m.becario_id) || [];
      lista.push({
        id: m.id,
        fecha: fecha_multa,
        minutos_retraso: Number(m.minutos_retraso || 0),
        monto_bs,
        motivo: m.motivo || 'Retraso en Escuela de Líderes',
      });
      multas_por_becario_mes.set(m.becario_id, lista);
    }

    return becarios.map((becario) => {
      const segundos_por_mes: Record<string, number> = {};
      const meses: Record<string, number> = {};
      const meses_hms: Record<string, string> = {};
      let total_segundos_acumulados = 0;
      const fechas_con_horas = new Set<string>();
      const fechas_asistidas_mes_actual = new Set<string>();
      const set_permisos = permisos_por_becario.get(becario.id) || new Set<string>();
      const sede_becario = becario.lugar_practica?.nombre || 'Sede Diaconía';
      const jornadas_mes_actual: Array<{
        id: number | string;
        fecha: string;
        hora_ingreso: string | null;
        hora_salida: string | null;
        horas: number;
        segundos: number;
        horas_hms: string;
        tipo: string;
        sede: string | null;
        minutos_retraso: number;
        estado: string;
        es_permiso: boolean;
      }> = [];

      for (const registro of becario.registros_asistencia || []) {
        if (!registro.fecha) continue;
        const fecha_completa =
          typeof registro.fecha === 'string'
            ? (registro.fecha as string).substring(0, 10)
            : (registro.fecha as Date).toISOString().substring(0, 10);
        const tiene_permiso = set_permisos.has(fecha_completa);
        const segundos = this.calcularSegundosRegistro(registro, tiene_permiso);
        const periodo_corte =
          obtenerPeriodoCorteDesdeFechaIso(fecha_completa) || fecha_completa.substring(0, 7);

        if (segundos > 0) {
          fechas_con_horas.add(fecha_completa);
          segundos_por_mes[periodo_corte] = (segundos_por_mes[periodo_corte] || 0) + segundos;
          total_segundos_acumulados += segundos;
        }

        if (periodo_corte === clave_mes_actual) {
          fechas_asistidas_mes_actual.add(fecha_completa);
          const estado_aprob = String(registro.estado_aprobacion || '').toLowerCase();
          const estado_legible =
            tiene_permiso
              ? 'Compensado (Permiso)'
              : !registro.hora_salida && segundos <= 0
              ? 'En curso'
              : estado_aprob === 'aprobado_administracion' || estado_aprob === 'revisado_supervisor'
              ? 'Acreditado'
              : 'Registrado';
          jornadas_mes_actual.push({
            id: registro.id,
            fecha: fecha_completa,
            hora_ingreso: registro.hora_ingreso ? String(registro.hora_ingreso).substring(0, 8) : null,
            hora_salida: registro.hora_salida ? String(registro.hora_salida).substring(0, 8) : null,
            horas: Number((segundos / 3600).toFixed(2)),
            segundos,
            horas_hms: formatearSegundosAHhmmss(segundos),
            tipo: registro.tipo || 'practicas',
            sede:
              (registro.lugar_practica_id
                ? mapa_sedes.get(registro.lugar_practica_id)
                : null) || sede_becario,
            minutos_retraso: Number(registro.minutos_retraso || 0),
            estado: estado_legible,
            es_permiso: tiene_permiso,
          });
        }
      }

      for (const f_permiso of set_permisos) {
        if (!fechas_con_horas.has(f_permiso)) {
          const mes_permiso =
            obtenerPeriodoCorteDesdeFechaIso(f_permiso) || f_permiso.substring(0, 7);
          const segundos_permiso = 4 * 3600;
          segundos_por_mes[mes_permiso] = (segundos_por_mes[mes_permiso] || 0) + segundos_permiso;
          total_segundos_acumulados += segundos_permiso;
          if (mes_permiso === clave_mes_actual) {
            fechas_asistidas_mes_actual.add(f_permiso);
            jornadas_mes_actual.push({
              id: `permiso-${becario.id}-${f_permiso}`,
              fecha: f_permiso,
              hora_ingreso: null,
              hora_salida: null,
              horas: 4.0,
              segundos: segundos_permiso,
              horas_hms: formatearSegundosAHhmmss(segundos_permiso),
              tipo: 'permiso',
              sede: sede_becario,
              minutos_retraso: 0,
              estado: 'Compensado (Permiso)',
              es_permiso: true,
            });
          }
        }
      }

      jornadas_mes_actual.sort((a, b) => {
        const cmpFecha = b.fecha.localeCompare(a.fecha);
        if (cmpFecha !== 0) return cmpFecha;
        return String(b.hora_ingreso || '').localeCompare(String(a.hora_ingreso || ''));
      });

      for (const [clave_p, segs_p] of Object.entries(segundos_por_mes)) {
        meses[clave_p] = Number((segs_p / 3600).toFixed(2));
        meses_hms[clave_p] = formatearSegundosAHhmmss(segs_p);
      }

      const dias_permiso_aprobado = set_permisos.size;
      const horas_compensadas_permiso = Number((dias_permiso_aprobado * 4.0).toFixed(2));

      const segundos_mes_actual = segundos_por_mes[clave_mes_actual] || 0;
      const horas_mes_actual = meses[clave_mes_actual] || 0;
      const total_horas_acumuladas = Number((total_segundos_acumulados / 3600).toFixed(2));
      const segundos_excedentes = Math.max(0, segundos_mes_actual - META_SEGUNDOS_MENSUAL);
      const horas_excedentes = Number((segundos_excedentes / 3600).toFixed(2));
      const porcentaje_cumplimiento = Math.round(
        (segundos_mes_actual / META_SEGUNDOS_MENSUAL) * 100,
      );
      const estado_meta: 'meta_superada' | 'cumplido' | 'en_progreso' | 'en_riesgo' =
        segundos_mes_actual > META_SEGUNDOS_MENSUAL
          ? 'meta_superada'
          : segundos_mes_actual === META_SEGUNDOS_MENSUAL
          ? 'cumplido'
          : horas_mes_actual >= 27
          ? 'en_progreso'
          : 'en_riesgo';

      const detalle_multas = multas_por_becario_mes.get(becario.id) || [];
      const multas_acumuladas_bs = Number(
        detalle_multas.reduce((acc, m) => acc + m.monto_bs, 0).toFixed(2),
      );
      const tardanzas_viernes = detalle_multas.length;

      return {
        becario_id: becario.id,
        usuario_id: becario.usuario_id || 0,
        supervisor_id: becario.supervisor_id ?? becario.supervisor?.id ?? null,
        nombre: becario.usuario?.nombre || becario.nombre || '',
        ci: becario.ci || '',
        sede: sede_becario,
        correo: becario.usuario?.correo || '',
        carrera: becario.carrera,
        mes_actual: clave_mes_actual,
        horas_realizadas: horas_mes_actual,
        horas_mes_actual,
        segundos_mes_actual,
        horas_mes_actual_hms: formatearSegundosAHhmmss(segundos_mes_actual),
        dias_asistidos: fechas_asistidas_mes_actual.size,
        tardanzas_viernes,
        multas_acumuladas_bs,
        detalle_multas,
        jornadas: jornadas_mes_actual,
        meta_horas: META_HORAS_MENSUAL,
        meta_horas_hms: formatearSegundosAHhmmss(META_SEGUNDOS_MENSUAL),
        meta_horas_semanal: META_HORAS_SEMANAL,
        horas_excedentes,
        horas_excedentes_hms: formatearSegundosAHhmmss(segundos_excedentes),
        porcentaje_cumplimiento,
        estado_meta,
        total_horas: total_horas_acumuladas,
        total_segundos: total_segundos_acumulados,
        total_horas_hms: formatearSegundosAHhmmss(total_segundos_acumulados),
        dias_permiso_aprobado,
        horas_compensadas_permiso,
        meses,
        meses_hms,
      };
    });
  }

  async rectificarHoraYJustificar(
    id: number,
    dto: RectificarAsistenciaDto,
    usuario_id?: number,
  ): Promise<RegistroAsistencia> {
    this.validarIdEnteroPg(id);
    const registro = await this.asistenciaRepositorio.findOne({
      where: { id },
      relations: { becario: { usuario: true } },
    });

    if (!registro) {
      throw new NotFoundException(`Registro de asistencia #${id} no encontrado`);
    }

    // 1. Rectificar hora si se proporciona
    if (dto.hora_ingreso_nueva && dto.hora_ingreso_nueva.trim().length > 0) {
      registro.hora_ingreso = dto.hora_ingreso_nueva.trim();
    }

    // 2. Anulación o recálculo de minutos de retraso
    if (dto.anular_multa !== false) {
      registro.minutos_retraso = 0;
      registro.dentro_de_horario = true;
    }

    // 3. Documentar en el registro el motivo administrativo
    registro.motivo_contingencia = `Rectificación Administrativa: ${dto.motivo_justificacion}`;
    registro.confirmado_organizador = true;

    // 4. Condonar / anular multa asociada si existiese
    if (dto.anular_multa !== false && this.multaRepositorio) {
      try {
        const multas = await this.multaRepositorio.find({
          where: { asistencia_id: registro.id },
        });
        for (const m of multas) {
          m.monto_bs = 0;
          m.minutos_retraso = 0;
          m.motivo = `Anulada por Justificación Administrativa: ${dto.motivo_justificacion}`;
          await this.multaRepositorio.save(m);
        }
      } catch {
        // En caso de que no haya tabla o relación de multas
      }
    }

    // 5. Crear justificación institucional aprobada si crear_justificacion es true
    if (dto.crear_justificacion !== false && this.justificacionRepositorio) {
      try {
        let tipo_incidencia = TipoIncidencia.ASISTENCIA_PRACTICAS;
        if (registro.tipo === TipoAsistencia.ESCUELA_LIDERES) {
          tipo_incidencia = TipoIncidencia.ESCUELA_LIDERES;
        }

        const nueva_justificacion = this.justificacionRepositorio.create({
          becario_id: registro.becario_id,
          tipo_incidencia,
          referencia_id: registro.id,
          fecha_incidencia: registro.fecha instanceof Date ? registro.fecha : new Date(registro.fecha),
          motivo: 'Rectificación de Llegada y Justificación por Administración',
          descripcion: dto.motivo_justificacion,
          estado: EstadoJustificacion.APROBADA,
          observacion_supervisor: 'Retraso rectificado y justificado formalmente por la Administración',
          fecha_resolucion: new Date(),
          supervisor_id: usuario_id || null,
        });
        await this.justificacionRepositorio.save(nueva_justificacion);
      } catch {
        // Tolerancia si el repositorio de justificaciones no está en el contexto actual
      }
    }

    const guardado = await this.asistenciaRepositorio.save(registro);

    this.tiempoRealGateway?.notificarAsistencia({
      accion: 'rectificar',
      asistencia: guardado,
    });

    return guardado;
  }

  async revisarSupervisor(
    id: number,
    dto: RevisarSupervisorAsistenciaDto,
    supervisor_id: number,
  ): Promise<RegistroAsistencia> {
    this.validarIdEnteroPg(id);
    const registro = await this.asistenciaRepositorio.findOne({
      where: { id },
      relations: { becario: true },
    });
    if (!registro) {
      throw new NotFoundException(`Registro de asistencia #${id} no encontrado`);
    }
    registro.revisado_por_supervisor_id = supervisor_id;
    registro.fecha_revision_supervisor = new Date();
    if (dto.observacion_supervisor) {
      registro.observacion_supervisor = dto.observacion_supervisor;
    }
    registro.estado_aprobacion =
      dto.estado || EstadoAprobacionAsistencia.REVISADO_SUPERVISOR;

    const guardado = await this.asistenciaRepositorio.save(registro);
    this.tiempoRealGateway?.notificarAsistencia({
      accion: 'revisar_supervisor',
      registro: guardado,
    });
    return guardado;
  }

  async aprobarAdministracion(
    id: number,
    dto: AprobarAdminAsistenciaDto,
    admin_id: number,
  ): Promise<RegistroAsistencia> {
    this.validarIdEnteroPg(id);
    const registro = await this.asistenciaRepositorio.findOne({
      where: { id },
      relations: { becario: true },
    });
    if (!registro) {
      // Registro semilla/demostración no persistido: respuesta estructurada sin lanzar 404
      return {
        id,
        estado_aprobacion: EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
        aprobado_por_admin_id: admin_id,
        fecha_aprobacion_admin: new Date(),
        observacion_admin: dto.observacion_admin || dto.observacion || 'Convalidado y aprobado por Administración',
        monto_multa_bs: 0,
        simulado: true,
      } as unknown as RegistroAsistencia;
    }
    registro.aprobado_por_admin_id = admin_id;
    registro.fecha_aprobacion_admin = new Date();
    if (dto.observacion_admin || dto.observacion) {
      registro.observacion_admin = (dto.observacion_admin || dto.observacion) as string;
    }
    registro.estado_aprobacion =
      !dto.estado || dto.estado === 'convalidado'
        ? EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION
        : dto.estado;

    const guardado = await this.asistenciaRepositorio.save(registro);
    this.tiempoRealGateway?.notificarAsistencia({
      accion: 'aprobar_administracion',
      registro: guardado,
    });
    return guardado;
  }

  async obtenerExtractosMensuales(
    identificador: number,
    mes_consulta?: string,
    es_usuario_id: boolean = false,
    usuario?: Usuario,
  ): Promise<RespuestaExtractoMensual> {
    return this.obtenerExtractoMensual(identificador, mes_consulta, es_usuario_id, usuario);
  }

  async obtenerExtractoMensual(
    identificador: number,
    mes_consulta?: string,
    es_usuario_id: boolean = false,
    usuario?: Usuario,
  ): Promise<RespuestaExtractoMensual> {
    let becario: Becario | null = null;
    if (es_usuario_id && esRolMentor(usuario?.rol)) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becarioRepositorio,
        usuario,
        usuario?.id,
      );
      becario = designados[0] || null;
    } else if (es_usuario_id) {
      becario = await this.becarioRepositorio.findOne({
        where: { usuario_id: identificador },
        relations: { lugar_practica: true, iglesia: true, usuario: true },
      });
      if (!becario) {
        becario = await this.becarioRepositorio.findOne({
          where: { id: identificador },
          relations: { lugar_practica: true, iglesia: true, usuario: true },
        });
      }
    } else {
      becario = await this.becarioRepositorio.findOne({
        where: [{ id: identificador }, { usuario_id: identificador }],
        relations: { lugar_practica: true, iglesia: true, usuario: true },
      });
      if (esRolMentor(usuario?.rol) && becario) {
        const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
          this.becarioRepositorio,
          usuario,
          usuario?.id,
        );
        if (ids_permitidos.size > 0 && !ids_permitidos.has(becario.id)) {
          return {
            becario_id: becario.id,
            total_horas_gestion: 0,
            total_segundos_gestion: 0,
            total_horas_gestion_hms: '00:00:00',
            promedio_mensual: 0,
            promedio_mensual_hms: '00:00:00',
            total_meses: 0,
            dias_permiso_aprobado: 0,
            horas_compensadas_permiso: 0,
            extracto_actual: null,
            extractos: [],
          };
        }
      }
    }

    const becario_id = becario?.id || identificador;
    const sede_practicas = becario?.lugar_practica?.nombre || 'Agencia Diaconía El Alto';
    const sede_iglesia = becario?.iglesia?.nombre || 'Comunidad Eclesial Diaconía';

    const [registros_reales, justificaciones_aprobadas] = await Promise.all([
      this.asistenciaRepositorio.find({
        where: { becario_id },
        order: { fecha: 'ASC', hora_ingreso: 'ASC' },
      }),
      this.justificacionRepositorio && typeof this.justificacionRepositorio.find === 'function'
        ? this.justificacionRepositorio.find({
            where: [
              { becario_id, estado: EstadoJustificacion.APROBADA },
              { becario_id, estado: EstadoJustificacion.APROBADO_ADMINISTRACION },
            ],
          })
        : Promise.resolve([]),
    ]);

    const permisos_por_mes: Record<string, Set<string>> = {};
    const todas_fechas_permiso = new Set<string>();
    for (const j of justificaciones_aprobadas || []) {
      if (!j.fecha_incidencia) continue;
      const f_str =
        j.fecha_incidencia instanceof Date
          ? j.fecha_incidencia.toISOString().split('T')[0]
          : String(j.fecha_incidencia).substring(0, 10);
      const per = obtenerPeriodoCorteDesdeFechaIso(f_str) || f_str.substring(0, 7);
      if (!permisos_por_mes[per]) {
        permisos_por_mes[per] = new Set<string>();
      }
      permisos_por_mes[per].add(f_str);
      todas_fechas_permiso.add(f_str);
    }

    const registros_por_mes: Record<string, RegistroAsistencia[]> = {};
    for (const reg of registros_reales) {
      if (!reg.fecha) continue;
      const fecha_str =
        reg.fecha instanceof Date
          ? reg.fecha.toISOString().split('T')[0]
          : String(reg.fecha).substring(0, 10);
      const periodo = obtenerPeriodoCorteDesdeFechaIso(fecha_str) || fecha_str.substring(0, 7);
      if (!registros_por_mes[periodo]) {
        registros_por_mes[periodo] = [];
      }
      registros_por_mes[periodo].push(reg);
    }

    const todos_los_extractos: ExtractoMensualAsistencia[] = [];
    const clave_mes_actual = obtenerPeriodoActualBolivia();
    const periodos_gestion_dinamicos = generarPeriodosGestion();
    const periodos_evaluar = Array.from(
      new Set([
        ...periodos_gestion_dinamicos,
        clave_mes_actual,
        ...Object.keys(registros_por_mes),
        ...Object.keys(permisos_por_mes),
      ]),
    ).sort((a, b) => a.localeCompare(b));

    for (const periodo of periodos_evaluar) {
      const mes_nombre =
        NOMBRES_MESES_GESTION[periodo] || obtenerNombrePeriodoDesdeIso(periodo);
      const regs_mes = registros_por_mes[periodo] || [];
      const set_permisos_mes = permisos_por_mes[periodo] || new Set<string>();
      const fechas_registradas_mes = new Set<string>();
      const movimientos_mes: MovimientoExtractoAsistencia[] = [];

      const [anio_p, mes_p] = periodo.split('-').map(Number);
      const { fecha_inicio: fecha_inicio_corte, fecha_fin: fecha_fin_corte } =
        !Number.isNaN(anio_p) && !Number.isNaN(mes_p)
          ? obtenerRangoMesBolivia(anio_p, mes_p)
          : { fecha_inicio: undefined, fecha_fin: undefined };

      if (regs_mes.length > 0) {
        for (const reg of regs_mes) {
          const fecha_str =
            reg.fecha instanceof Date
              ? reg.fecha.toISOString().split('T')[0]
              : String(reg.fecha).substring(0, 10);
          fechas_registradas_mes.add(fecha_str);
          const tiene_permiso = todas_fechas_permiso.has(fecha_str);
          const [anio_reg, mes_reg, dia_reg] = fecha_str.split('-');
          const fecha_corta = `${dia_reg}-${mes_reg}`;
          const dt = new Date(
            Date.UTC(Number(anio_reg), Number(mes_reg) - 1, Number(dia_reg), 12, 0, 0),
          );
          const dia_semana = NOMBRES_DIAS_SEMANA[dt.getUTCDay()];

          const segundos_dia = this.calcularSegundosRegistro(reg, tiene_permiso);
          const horas_dia = Number((segundos_dia / 3600).toFixed(2));
          const es_abierto =
            !tiene_permiso &&
            !reg.hora_salida &&
            reg.tipo !== TipoAsistencia.ESCUELA_LIDERES &&
            segundos_dia === 0;
          const horas_dia_hms = es_abierto
            ? 'En curso'
            : formatearSegundosAHhmmss(segundos_dia);

          const tipo_etiqueta_map: Record<string, string> = {
            [TipoAsistencia.PRACTICAS]: 'Prácticas Preprofesionales',
            [TipoAsistencia.ESCUELA_LIDERES]: 'Escuela de Líderes',
            [TipoAsistencia.ACCIONES_SERVICIO]: 'Acciones de Servicio',
          };

          let sede = reg.bloque || sede_practicas;
          if (reg.tipo === TipoAsistencia.ESCUELA_LIDERES) {
            sede = reg.bloque || 'Sede Central Diaconía';
          } else if (reg.tipo === TipoAsistencia.ACCIONES_SERVICIO) {
            sede = reg.bloque || sede_iglesia;
          }

          const hora_entrada = this.normalizarHoraTexto(reg.hora_ingreso) || '08:00:00';
          const hora_salida = this.normalizarHoraTexto(reg.hora_salida);
          const distancia_calculada = this.calcularDistanciaRegistro(reg, becario);
          const distancia_metros = tiene_permiso
            ? 0
            : distancia_calculada !== null
            ? distancia_calculada
            : reg.dentro_de_radio === false
            ? 150
            : 0;

          movimientos_mes.push({
            id: reg.id,
            fecha: fecha_str,
            fecha_corta,
            dia_semana,
            tipo: reg.tipo,
            tipo_etiqueta: tiene_permiso
              ? `${tipo_etiqueta_map[reg.tipo] || 'Prácticas'} (Permiso 100%)`
              : tipo_etiqueta_map[reg.tipo] || 'Prácticas Preprofesionales',
            sede,
            hora_entrada,
            hora_salida,
            horas_dia,
            segundos_dia,
            horas_dia_hms,
            saldo_acumulado: 0,
            saldo_acumulado_segundos: 0,
            saldo_acumulado_hms: '00:00:00',
            minutos_retraso: tiene_permiso ? 0 : reg.minutos_retraso || 0,
            dentro_de_radio: tiene_permiso ? true : (reg.dentro_de_radio ?? true),
            distancia_metros,
            lat_ingreso: reg.lat_ingreso ?? null,
            lng_ingreso: reg.lng_ingreso ?? null,
            estado: tiene_permiso || reg.hora_salida ? 'completado' : 'en_curso',
            estado_aprobacion: tiene_permiso
              ? EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION
              : reg.estado_aprobacion || EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
          });
        }
      }

      let id_sintetico = 90000;
      for (const f_perm of set_permisos_mes) {
        if (fechas_registradas_mes.has(f_perm)) continue;
        const [anio_perm, mes_perm, dia_perm] = f_perm.split('-');
        const dt_p = new Date(
          Date.UTC(Number(anio_perm), Number(mes_perm) - 1, Number(dia_perm), 12, 0, 0),
        );
        const segs_permiso = 4 * 3600;
        movimientos_mes.push({
          id: id_sintetico++,
          fecha: f_perm,
          fecha_corta: `${dia_perm}-${mes_perm}`,
          dia_semana: NOMBRES_DIAS_SEMANA[dt_p.getUTCDay()],
          tipo: TipoAsistencia.PRACTICAS,
          tipo_etiqueta: 'Permiso Aprobado (Compensado 100%)',
          sede: sede_practicas,
          hora_entrada: '08:00:00',
          hora_salida: '12:00:00',
          horas_dia: 4.0,
          segundos_dia: segs_permiso,
          horas_dia_hms: formatearSegundosAHhmmss(segs_permiso),
          saldo_acumulado: 0,
          saldo_acumulado_segundos: 0,
          saldo_acumulado_hms: '00:00:00',
          minutos_retraso: 0,
          dentro_de_radio: true,
          distancia_metros: 0,
          lat_ingreso: null,
          lng_ingreso: null,
          estado: 'completado',
          estado_aprobacion: EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
        });
      }

      if (movimientos_mes.length === 0) continue;

      movimientos_mes.sort((a, b) => a.fecha.localeCompare(b.fecha));

      let saldo_segundos_progresivo = 0;
      for (const mov of movimientos_mes) {
        if (mov.tipo !== TipoAsistencia.ESCUELA_LIDERES || mov.segundos_dia > 0) {
          saldo_segundos_progresivo += mov.segundos_dia;
        }
        mov.saldo_acumulado_segundos = saldo_segundos_progresivo;
        mov.saldo_acumulado_hms = formatearSegundosAHhmmss(saldo_segundos_progresivo);
        mov.saldo_acumulado = Number((saldo_segundos_progresivo / 3600).toFixed(2));
      }

      const segundos_acumulados = saldo_segundos_progresivo;
      const horas_acumuladas = Number((segundos_acumulados / 3600).toFixed(2));
      const diferencia_segundos = segundos_acumulados - META_SEGUNDOS_MENSUAL;
      const diferencia_horas = Number((diferencia_segundos / 3600).toFixed(2));
      const diferencia_hms =
        diferencia_segundos === 0
          ? '00:00:00'
          : `${diferencia_segundos < 0 ? '-' : '+'}${formatearSegundosAHhmmss(Math.abs(diferencia_segundos))}`;
      const porcentaje_cumplimiento = Math.round(
        (segundos_acumulados / META_SEGUNDOS_MENSUAL) * 100,
      );

      let estado_meta: 'cumplido' | 'en_progreso' | 'en_riesgo' = 'en_progreso';
      if (segundos_acumulados >= META_SEGUNDOS_MENSUAL) {
        estado_meta = 'cumplido';
      } else if (periodo >= clave_mes_actual) {
        estado_meta = 'en_progreso';
      } else {
        estado_meta = 'en_riesgo';
      }

      const puntuales = movimientos_mes.filter((m) => m.minutos_retraso === 0).length;
      const tasa_puntualidad = Math.round((puntuales / movimientos_mes.length) * 100);

      const dias_permiso_mes = set_permisos_mes.size;
      const horas_compensadas_mes = Number((dias_permiso_mes * 4.0).toFixed(2));

      todos_los_extractos.push({
        periodo,
        mes_nombre,
        fecha_inicio_corte,
        fecha_fin_corte,
        horas_acumuladas,
        segundos_acumulados,
        horas_acumuladas_hms: formatearSegundosAHhmmss(segundos_acumulados),
        meta_horas: META_HORAS_MENSUAL,
        meta_horas_hms: formatearSegundosAHhmmss(META_SEGUNDOS_MENSUAL),
        diferencia_horas,
        diferencia_hms,
        porcentaje_cumplimiento,
        estado_meta,
        jornadas_totales: movimientos_mes.length,
        tasa_puntualidad,
        dias_permiso_aprobado: dias_permiso_mes,
        horas_compensadas_permiso: horas_compensadas_mes,
        movimientos: movimientos_mes,
      });
    }

    todos_los_extractos.sort((a, b) => b.periodo.localeCompare(a.periodo));

    let extractos_filtrados = todos_los_extractos;
    if (mes_consulta && mes_consulta.trim().toLowerCase() !== 'todos') {
      const normalizar = (txt: string) =>
        txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const consulta_norm = normalizar(mes_consulta);
      extractos_filtrados = todos_los_extractos.filter(
        (ext) =>
          normalizar(ext.periodo).includes(consulta_norm) ||
          normalizar(ext.mes_nombre).includes(consulta_norm),
      );
    }

    const total_segundos_gestion = todos_los_extractos.reduce(
      (acc, curr) => acc + curr.segundos_acumulados,
      0,
    );
    const meses_totales = todos_los_extractos.length || 1;
    const promedio_segundos = Math.round(total_segundos_gestion / meses_totales);
    const suma_total = total_segundos_gestion / 3600;
    const promedio = promedio_segundos / 3600;
    const total_dias_permiso_gestion = todas_fechas_permiso.size;
    const total_horas_compensadas_gestion = Number((total_dias_permiso_gestion * 4.0).toFixed(2));

    return {
      becario_id: becario?.id || identificador,
      total_horas_gestion: Number(suma_total.toFixed(2)),
      total_segundos_gestion,
      total_horas_gestion_hms: formatearSegundosAHhmmss(total_segundos_gestion),
      promedio_mensual: Number(promedio.toFixed(2)),
      promedio_mensual_hms: formatearSegundosAHhmmss(promedio_segundos),
      total_meses: extractos_filtrados.length,
      dias_permiso_aprobado: total_dias_permiso_gestion,
      horas_compensadas_permiso: total_horas_compensadas_gestion,
      extracto_actual: extractos_filtrados[0] || null,
      extractos: extractos_filtrados,
    };
  }

  private validarIdEnteroPg(id: number): void {
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
      throw new BadRequestException('Identificador de asistencia inválido');
    }
  }

  async eliminar(
    id: number,
    usuario?: Usuario,
  ): Promise<{ mensaje: string; id: number }> {
    this.validarIdEnteroPg(id);
    const registro = await this.asistenciaRepositorio.findOne({
      where: { id },
      relations: { becario: true },
    });
    if (!registro) {
      throw new NotFoundException(`Registro de asistencia #${id} no encontrado`);
    }

    if (usuario && esRolMentor(usuario.rol) && usuario.rol !== Rol.ADMINISTRADOR) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becarioRepositorio,
        usuario,
        usuario.id,
      );
      const pertenece_directo = registro.becario?.supervisor_id === usuario.id;
      if (
        (ids_permitidos.size > 0 && !ids_permitidos.has(registro.becario_id)) ||
        (ids_permitidos.size === 0 && !pertenece_directo)
      ) {
        throw new ForbiddenException(
          'Solo puedes eliminar registros de asistencia de tus becarios asignados.',
        );
      }
    }

    if (this.multaRepositorio && typeof this.multaRepositorio.delete === 'function') {
      await this.multaRepositorio.delete({ asistencia_id: id });
    }

    await this.asistenciaRepositorio.remove(registro);

    this.tiempoRealGateway?.notificarAsistencia({ accion: 'eliminada', id });

    return {
      mensaje: 'Registro de asistencia eliminado correctamente',
      id,
    };
  }
}

