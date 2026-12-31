import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Evaluacion, EstadoEvaluacion } from './entidades/evaluacion.entidad';
import { ModuloEvaluacion } from './entidades/modulo-evaluacion.entidad';
import { PeriodoEvaluacion, EstadoPeriodo } from './entidades/periodo-evaluacion.entidad';
import { Evaluador, TipoEvaluador } from './entidades/evaluador.entidad';
import { EvaluacionPastor } from './entidades/evaluacion-pastor.entidad';
import { PreguntaBienestar } from './entidades/pregunta-bienestar.entidad';
import { Cuestionario } from './entidades/cuestionario.entidad';
import { PreguntaCuestionario } from './entidades/pregunta-cuestionario.entidad';
import {
  CasoSeguimientoPastoral,
  EstadoCasoPastoral,
  PrioridadCasoPastoral,
} from './entidades/caso-seguimiento-pastoral.entidad';
import { PREGUNTAS_BIENESTAR_DEFECTO } from './constantes/preguntas-bienestar.constantes';
import {
  PREGUNTAS_MENTOR_ESCALA,
  PREGUNTAS_ABIERTAS_MENTOR,
} from './constantes/preguntas-mentor.constantes';
import {
  CRITERIOS_OFICIALES_TABLA,
  RANGOS_APROBACION_OFICIALES,
  REGISTROS_CONSOLIDADO_SEM_II,
  RegistroConsolidadoSemestral,
  CriteriosOficiales,
  RangoAprobacion,
} from './constantes/consolidado-semestral-datos.constantes';
import { CrearEvaluacionDto } from './dtos/crear-evaluacion.dto';
import { GuardarFormularioF03Dto } from './dtos/guardar-formulario-f03.dto';
import { SubirDocumentoFirmadoF03Dto } from './dtos/subir-documento-firmado-f03.dto';
import { CrearPeriodoEvaluacionDto } from './dtos/crear-periodo-evaluacion.dto';
import { ActualizarPeriodoEvaluacionDto } from './dtos/actualizar-periodo-evaluacion.dto';
import { ReceptorAcademicaDto } from './dtos/receptor-academica.dto';
import { ReceptorMentorQrDto } from './dtos/receptor-mentor-qr.dto';
import { ReceptorSocioeconomicaDto, RevisarSocioeconomicaDto } from './dtos/receptor-socioeconomica.dto';
import { CrearCuestionarioDto } from './dtos/crear-cuestionario.dto';
import { ActualizarCuestionarioDto } from './dtos/actualizar-cuestionario.dto';
import { CrearPreguntaCuestionarioDto } from './dtos/crear-pregunta-cuestionario.dto';
import { obtenerFechaHoraBolivia } from '../../utilidades/fecha-bolivia.utilidad';
import { esPeriodoSemestreIOculto } from '../../utilidades/periodo-evaluacion.utilidad';
import { ActualizarPreguntaCuestionarioDto } from './dtos/actualizar-pregunta-cuestionario.dto';
import { SolicitarCodigoTutorDto, VerificarCodigoTutorDto } from './dtos/verificacion-tutor.dto';
import { GuardarNotasEstudianteDto, SubirDocumentoAcademicoDto } from './dtos/guardar-notas-estudiante.dto';
import { PreEvaluarSupervisorDto, AccionPreEvaluacion } from './dtos/pre-evaluar-supervisor.dto';
import { ConvalidarAdministracionDto, AccionConvalidacion } from './dtos/convalidar-administracion.dto';
import {
  EntregarTareaLideresDto,
  RevisarEntregaLideresDto,
  GuardarTareaCatalogoLideresDto,
} from './dtos/escuela-lideres.dto';
import {
  ArchivoEvidenciaTarea,
  EntregaTareaLideres,
  EstadoEntregaTarea,
} from './entidades/entrega-tarea-lideres.entidad';
import {
  DocumentoSemestralBecario,
  TipoDocumentoSemestral,
  EstadoDocumentoSemestral,
} from '../becarios/entidades/documento-semestral-becario.entidad';
import { ConfiguracionInstitucional } from '../becarios/entidades/configuracion-institucional.entidad';
import { BibliaServicio } from '../biblia/biblia.servicio';
import { Becario } from '../becarios/entidades/becario.entidad';
import { Usuario, Rol, EstadoUsuario } from '../usuarios/entidades/usuario.entidad';
import { NotificacionesServicio } from '../notificaciones/notificaciones.servicio';
import { TiempoRealGateway } from '../tiempo-real/tiempo-real.gateway';
import { AlmacenamientoServicio } from '../almacenamiento/almacenamiento.servicio';
import { compararContrasena } from '../../utilidades/hash.utilidad';
import {
  esRolMentor,
  limpiarCi,
  normalizarTextoMentor,
  obtenerBecariosDesignadosMentor,
  obtenerIdsBecariosDesignadosMentor,
  obtenerSemillaDesignadaMentor,
} from '../../utilidades/filtro-mentor.utilidad';

export interface TareaCatalogoLideres {
  numero: number;
  codigo: string;
  titulo: string;
  modulo: string;
  descripcion: string;
  fecha_limite: string;
  ponderacion: number;
  publicada_apk: boolean;
  lecturas_pdf?: Array<{ nombre: string; url: string; tamano?: string }>;
  enlaces_lectura?: Array<{ titulo: string; url: string }>;
  lectura_pdf_url?: string | null;
  lectura_pdf_nombre?: string | null;
  enlace_lectura?: string | null;
}

export const TAREAS_CETI_CATALOGO: TareaCatalogoLideres[] = [];

export const PESOS_PONDERADOS_MODULOS: Record<
  number,
  { nombre: string; peso_porcentaje: number; evaluador_tipo: string }
> = {
  1: {
    nombre: 'Liderazgo en la Iglesia (Formulario F-03)',
    peso_porcentaje: 25,
    evaluador_tipo: 'Pastor de la Congregación',
  },
  2: {
    nombre: 'Autoevaluación Académica',
    peso_porcentaje: 20,
    evaluador_tipo: 'Estudiante Becario',
  },
  3: {
    nombre: 'Evaluación del Mentor / Prácticas',
    peso_porcentaje: 25,
    evaluador_tipo: 'Mentor Diaconía',
  },
  4: {
    nombre: 'Evaluación Escuela de Líderes',
    peso_porcentaje: 15,
    evaluador_tipo: 'Facilitador Pastoral',
  },
  5: {
    nombre: 'Evaluación Socioeconómica',
    peso_porcentaje: 15,
    evaluador_tipo: 'Trabajador Social',
  },
};

export interface DetalleModuloCalculo {
  modulo_id: number;
  nombre: string;
  evaluador_rol: string;
  peso_porcentaje: number;
  puntaje: number;
  contribucion_ponderada: number;
  estado: EstadoEvaluacion;
  observaciones?: string | null;
  promedio_academico?: number;
  materias_reprobadas?: number;
  archivo_record_academico?: string | null;
  archivo_historial_academico?: string | null;
  documentos?: Record<string, unknown> | null;
}

export interface ResultadoCalificacionTotal {
  becario_id: number;
  periodo_id: number;
  periodo_nombre?: string;
  calificacion_total_100: number;
  calificacion_vigesimal: number;
  total_porcentual?: number;
  total_vigesimal?: number;
  rendimiento: 'Sobresaliente' | 'Muy Bueno' | 'Bueno' | 'En Observación' | 'Insuficiente';
  modulos_evaluados: number;
  total_modulos: number;
  es_completa: boolean;
  detalles: DetalleModuloCalculo[];
  desglose_modulos?: DetalleModuloCalculo[];
  cita_biblica?: unknown;
}

@Injectable()
export class EvaluacionesServicio {
  private readonly codigos_tutor = new Map<
    number,
    {
      codigo: string;
      expira: number;
      supervisor_id?: number;
      supervisor_nombre: string;
      supervisor_correo: string;
    }
  >();

  private catalogo_tareas_memoria: TareaCatalogoLideres[] = [];
  private estructura_calificacion_memoria: Record<string, unknown> | null = null;

  constructor(
    @InjectRepository(Evaluacion)
    private readonly evaluacion_repo: Repository<Evaluacion>,
    @InjectRepository(ModuloEvaluacion)
    private readonly modulo_repo: Repository<ModuloEvaluacion>,
    @InjectRepository(PeriodoEvaluacion)
    private readonly periodo_repo: Repository<PeriodoEvaluacion>,
    @InjectRepository(Evaluador)
    private readonly evaluador_repo: Repository<Evaluador>,
    @InjectRepository(EvaluacionPastor)
    private readonly evaluacion_pastor_repo: Repository<EvaluacionPastor>,
    @Optional()
    @InjectRepository(PreguntaBienestar)
    private readonly pregunta_bienestar_repo?: Repository<PreguntaBienestar>,
    @Optional()
    @InjectRepository(Cuestionario)
    private readonly cuestionario_repo?: Repository<Cuestionario>,
    @Optional()
    @InjectRepository(PreguntaCuestionario)
    private readonly pregunta_cuestionario_repo?: Repository<PreguntaCuestionario>,
    @Optional()
    @InjectRepository(CasoSeguimientoPastoral)
    private readonly caso_pastoral_repo?: Repository<CasoSeguimientoPastoral>,
    @Optional()
    private readonly biblia_servicio?: BibliaServicio,
    @Optional()
    @InjectRepository(Becario)
    private readonly becario_repo?: Repository<Becario>,
    @Optional()
    @InjectRepository(DocumentoSemestralBecario)
    private readonly documento_semestral_repo?: Repository<DocumentoSemestralBecario>,
    @Optional()
    @InjectRepository(Usuario)
    private readonly usuario_repo?: Repository<Usuario>,
    @Optional()
    @InjectRepository(EntregaTareaLideres)
    private readonly entrega_tarea_repo?: Repository<EntregaTareaLideres>,
    @Optional()
    @InjectRepository(ConfiguracionInstitucional)
    private readonly configuracion_repo?: Repository<ConfiguracionInstitucional>,
    @Optional()
    private readonly notificaciones_servicio?: NotificacionesServicio,
    @Optional()
    private readonly tiempo_real_gateway?: TiempoRealGateway,
    @Optional()
    private readonly config_servicio?: ConfigService,
    @Optional()
    private readonly almacenamiento_servicio?: AlmacenamientoServicio,
  ) {}

  private esEvaluacionYaEnviada(estado?: EstadoEvaluacion | string | null): boolean {
    return Boolean(
      estado &&
        estado !== EstadoEvaluacion.PENDIENTE &&
        estado !== EstadoEvaluacion.BORRADOR &&
        estado !== EstadoEvaluacion.OBSERVADO,
    );
  }

  private calcularPuntajeAcademicoOficial20(
    promedio: number,
    materias_reprobadas = 0,
  ): number {
    const promedio_numerico = Number(promedio);
    const reprobadas = Math.max(0, Math.floor(Number(materias_reprobadas) || 0));
    if (!Number.isFinite(promedio_numerico) || promedio_numerico <= 0) {
      return 0;
    }
    if (reprobadas >= 2) {
      return 0;
    }
    if (reprobadas === 1) {
      return promedio_numerico > 51 ? 10 : 0;
    }
    if (promedio_numerico >= 75) {
      return 20;
    }
    return Number(
      Math.min(20, Math.max(0, (promedio_numerico / 75) * 20)).toFixed(2),
    );
  }

  private puedeRegistrarNotasAcademicas(evaluacion?: Evaluacion | null): boolean {
    if (!evaluacion) {
      return true;
    }
    if (!this.esEvaluacionYaEnviada(evaluacion.estado)) {
      return true;
    }
    if (evaluacion.estado === EstadoEvaluacion.EN_REVISION_ADMINISTRACION) {
      const promedio_actual =
        evaluacion.promedio_academico !== null &&
        evaluacion.promedio_academico !== undefined
          ? Number(evaluacion.promedio_academico)
          : 0;
      if (!Number.isFinite(promedio_actual) || promedio_actual <= 0) {
        return true;
      }
      const datos_form = (evaluacion.datos_formulario || {}) as Record<string, any>;
      if (
        datos_form.reapertura_por_observacion === true &&
        datos_form.promedio_actualizado_en_observacion !== true
      ) {
        return true;
      }
    }
    return false;
  }

  private async resolverBecarioIdParaConsulta(becario_o_usuario_id: number): Promise<number> {
    if (this.becario_repo?.findOne && becario_o_usuario_id) {
      const becario = await this.becario_repo.findOne({
        where: [{ id: becario_o_usuario_id }, { usuario_id: becario_o_usuario_id }],
      });
      if (becario) return becario.id;
    }
    return becario_o_usuario_id;
  }

  private async obtenerPeriodoAbiertoVigente(): Promise<PeriodoEvaluacion | null> {
    if (!this.periodo_repo) return null;
    if (typeof this.periodo_repo.find === 'function') {
      const abiertos = await this.periodo_repo.find({
        where: { estado: EstadoPeriodo.ABIERTO },
        order: { id: 'DESC' },
      });
      const vigente = (abiertos || []).find((p) => !esPeriodoSemestreIOculto(p));
      if (vigente) return vigente;
    }
    if (typeof this.periodo_repo.findOne === 'function') {
      const abierto = await this.periodo_repo.findOne({ where: { estado: EstadoPeriodo.ABIERTO } });
      if (abierto && !esPeriodoSemestreIOculto(abierto)) {
        return abierto;
      }
    }
    return null;
  }

  private async resolverPeriodoIdReal(
    periodo_id?: number,
    priorizar_abierto = false,
  ): Promise<number> {
    if (this.periodo_repo?.findOne) {
      if (periodo_id && periodo_id > 0) {
        const encontrado = await this.periodo_repo.findOne({ where: { id: periodo_id } });
        if (encontrado && !esPeriodoSemestreIOculto(encontrado)) {
          if (!priorizar_abierto || encontrado.estado !== EstadoPeriodo.CERRADO) {
            return encontrado.id;
          }
        }
      }
      const abierto = await this.obtenerPeriodoAbiertoVigente();
      if (abierto) return abierto.id;
    }
    return periodo_id && periodo_id > 0 && periodo_id !== 1 ? periodo_id : 2;
  }

  calcularCalificacionPonderadaDirecta(
    puntajes_por_modulo: Record<number, number>,
  ): {
    calificacion_total_100: number;
    calificacion_vigesimal: number;
    rendimiento: 'Sobresaliente' | 'Muy Bueno' | 'Bueno' | 'En Observación' | 'Insuficiente';
  } {
    let calificacion_acumulada = 0;
    for (const [id_str, config] of Object.entries(PESOS_PONDERADOS_MODULOS)) {
      const id = Number(id_str);
      const puntaje = Math.min(Math.max(puntajes_por_modulo[id] ?? 0, 0), 100);
      const contribucion = (puntaje * config.peso_porcentaje) / 100;
      calificacion_acumulada += contribucion;
    }

    const calificacion_total_100 = Number(calificacion_acumulada.toFixed(2));
    const calificacion_vigesimal = Number(((calificacion_total_100 * 20) / 100).toFixed(2));

    let rendimiento: 'Sobresaliente' | 'Muy Bueno' | 'Bueno' | 'En Observación' | 'Insuficiente' = 'Insuficiente';
    if (calificacion_total_100 >= 90) {
      rendimiento = 'Sobresaliente';
    } else if (calificacion_total_100 >= 80) {
      rendimiento = 'Muy Bueno';
    } else if (calificacion_total_100 >= 70) {
      rendimiento = 'Bueno';
    } else if (calificacion_total_100 >= 60) {
      rendimiento = 'En Observación';
    }

    return { calificacion_total_100, calificacion_vigesimal, rendimiento };
  }

  async calcularCalificacionTotal(
    becario_id: number,
    periodo_id: number,
  ): Promise<ResultadoCalificacionTotal> {
    const becario_id_real = await this.resolverBecarioIdParaConsulta(becario_id);
    const periodo_id_real = await this.resolverPeriodoIdReal(periodo_id);

    const [evaluaciones, periodo] = await Promise.all([
      this.evaluacion_repo.find({
        where: { becario_id: becario_id_real, periodo_id: periodo_id_real },
        relations: {
          modulo: true,
          evaluador: true,
          detalle_pastor: true,
        },
      }),
      this.periodo_repo.findOne({ where: { id: periodo_id_real } }),
    ]);

    const pesos_dinamicos: Record<number, number> = {
      1: periodo?.peso_liderazgo !== undefined && periodo?.peso_liderazgo !== null
        ? Number(periodo.peso_liderazgo)
        : PESOS_PONDERADOS_MODULOS[1].peso_porcentaje,
      2: periodo?.peso_academica !== undefined && periodo?.peso_academica !== null
        ? Number(periodo.peso_academica)
        : PESOS_PONDERADOS_MODULOS[2].peso_porcentaje,
      3: periodo?.peso_mentor !== undefined && periodo?.peso_mentor !== null
        ? Number(periodo.peso_mentor)
        : periodo?.peso_practicas !== undefined && periodo?.peso_practicas !== null
          ? Number(periodo.peso_practicas)
          : PESOS_PONDERADOS_MODULOS[3].peso_porcentaje,
      4: periodo?.peso_practicas !== undefined && periodo?.peso_practicas !== null
        ? Number(periodo.peso_practicas)
        : periodo?.peso_mentor !== undefined && periodo?.peso_mentor !== null
          ? Number(periodo.peso_mentor)
          : PESOS_PONDERADOS_MODULOS[4].peso_porcentaje,
      5: periodo?.peso_socioeconomica !== undefined && periodo?.peso_socioeconomica !== null
        ? Number(periodo.peso_socioeconomica)
        : PESOS_PONDERADOS_MODULOS[5].peso_porcentaje,
    };

    const detalles: DetalleModuloCalculo[] = [];
    let modulos_evaluados = 0;

    for (const [id_str, config] of Object.entries(PESOS_PONDERADOS_MODULOS)) {
      const modulo_id = Number(id_str);
      const peso_porcentaje = pesos_dinamicos[modulo_id] ?? config.peso_porcentaje;

      const evaluacion_encontrada = evaluaciones.find(
        (e) => e.modulo_id === modulo_id || e.modulo?.orden === modulo_id,
      );

      const puntaje = evaluacion_encontrada?.puntaje !== null && evaluacion_encontrada?.puntaje !== undefined
        ? Number(evaluacion_encontrada.puntaje)
        : 0;

      const estado = evaluacion_encontrada?.estado ?? EstadoEvaluacion.PENDIENTE;
      if (evaluacion_encontrada && evaluacion_encontrada.estado === EstadoEvaluacion.COMPLETADO) {
        modulos_evaluados++;
      }

      const contribucion_ponderada = Number(
        ((puntaje * peso_porcentaje) / 100).toFixed(2),
      );

      const datos_form_modulo =
        evaluacion_encontrada?.datos_formulario &&
        typeof evaluacion_encontrada.datos_formulario === 'object'
          ? (evaluacion_encontrada.datos_formulario as Record<string, unknown>)
          : null;
      const documentos_modulo =
        datos_form_modulo?.documentos &&
        typeof datos_form_modulo.documentos === 'object'
          ? (datos_form_modulo.documentos as Record<string, unknown>)
          : null;

      detalles.push({
        modulo_id,
        nombre: evaluacion_encontrada?.modulo?.nombre ?? config.nombre,
        evaluador_rol: config.evaluador_tipo,
        peso_porcentaje,
        puntaje,
        contribucion_ponderada,
        estado,
        observaciones: evaluacion_encontrada?.observaciones ?? null,
        ...(modulo_id === 2
          ? {
              promedio_academico:
                evaluacion_encontrada?.promedio_academico !== null &&
                evaluacion_encontrada?.promedio_academico !== undefined
                  ? Number(evaluacion_encontrada.promedio_academico)
                  : datos_form_modulo?.promedio_academico !== undefined &&
                      datos_form_modulo?.promedio_academico !== null
                    ? Number(datos_form_modulo.promedio_academico)
                    : 0,
              materias_reprobadas:
                datos_form_modulo?.materias_reprobadas !== undefined &&
                datos_form_modulo?.materias_reprobadas !== null
                  ? Number(datos_form_modulo.materias_reprobadas)
                  : 0,
              archivo_record_academico:
                evaluacion_encontrada?.archivo_record_academico ?? null,
              archivo_historial_academico:
                evaluacion_encontrada?.archivo_historial_academico ?? null,
              documentos: documentos_modulo,
            }
          : {}),
      });
    }

    const suma_ponderada = detalles.reduce((acc, d) => acc + d.contribucion_ponderada, 0);
    const calificacion_total_100 = Number(suma_ponderada.toFixed(2));
    const calificacion_vigesimal = Number(((calificacion_total_100 * 20) / 100).toFixed(2));

    let rendimiento: 'Sobresaliente' | 'Muy Bueno' | 'Bueno' | 'En Observación' | 'Insuficiente' = 'Insuficiente';
    if (calificacion_total_100 >= 90) {
      rendimiento = 'Sobresaliente';
    } else if (calificacion_total_100 >= 80) {
      rendimiento = 'Muy Bueno';
    } else if (calificacion_total_100 >= 70) {
      rendimiento = 'Bueno';
    } else if (calificacion_total_100 >= 60) {
      rendimiento = 'En Observación';
    }

    let cita_biblica: unknown = null;
    if (this.biblia_servicio) {
      try {
        cita_biblica = await this.biblia_servicio.obtenerVersiculoDiario();
      } catch {
        cita_biblica = null;
      }
    }

    return {
      becario_id: becario_id_real,
      periodo_id: periodo_id_real,
      periodo_nombre: periodo?.nombre ?? 'Periodo Activo',
      calificacion_total_100,
      calificacion_vigesimal,
      total_porcentual: calificacion_total_100,
      total_vigesimal: calificacion_vigesimal,
      rendimiento,
      modulos_evaluados,
      total_modulos: Object.keys(PESOS_PONDERADOS_MODULOS).length,
      es_completa: modulos_evaluados === Object.keys(PESOS_PONDERADOS_MODULOS).length,
      detalles,
      desglose_modulos: detalles,
      cita_biblica,
    };
  }

  async crear(crear_dto: CrearEvaluacionDto): Promise<Evaluacion> {
    const { detalle_pastor, ...resto_dto } = crear_dto;
    const nueva_evaluacion = this.evaluacion_repo.create(resto_dto);

    if (detalle_pastor && detalle_pastor.puntaje !== undefined && nueva_evaluacion.puntaje === undefined) {
      nueva_evaluacion.puntaje = detalle_pastor.puntaje;
      nueva_evaluacion.estado = EstadoEvaluacion.COMPLETADO;
    }
    if (detalle_pastor && detalle_pastor.observaciones && !nueva_evaluacion.observaciones) {
      nueva_evaluacion.observaciones = detalle_pastor.observaciones;
    }

    const evaluacion_guardada = await this.evaluacion_repo.save(nueva_evaluacion);

    if (detalle_pastor) {
      const nuevo_pastor = this.evaluacion_pastor_repo.create({
        evaluacion_id: evaluacion_guardada.id,
        pastor_nombre: detalle_pastor.pastor_nombre,
        pastor_correo: detalle_pastor.pastor_correo || null,
        pastor_celular: detalle_pastor.pastor_celular || null,
        iglesia_nombre: detalle_pastor.iglesia_nombre,
        iglesia_direccion: detalle_pastor.iglesia_direccion || null,
        campos_formulario: detalle_pastor.campos_formulario || null,
      });
      await this.evaluacion_pastor_repo.save(nuevo_pastor);
    }

    return this.obtenerPorId(evaluacion_guardada.id);
  }

  async registrarFormularioF03(
    id: number,
    dto: GuardarFormularioF03Dto,
    es_por_becario = false,
    usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    let evaluacion: Evaluacion | null = null;
    const es_rol_becario = usuario?.rol === Rol.BECARIO;
    const es_revisor_autorizado =
      usuario?.rol === Rol.ADMINISTRADOR || usuario?.rol === Rol.SUPERVISOR;
    const estado_dto_norm = String(dto.estado || '').trim().toLowerCase();
    const accion_dto_norm = String(dto.accion || '').trim().toLowerCase();
    const solicita_borrador =
      estado_dto_norm === 'borrador' || estado_dto_norm === EstadoEvaluacion.BORRADOR;
    const solicita_observar =
      !es_rol_becario &&
      (accion_dto_norm === 'observar' ||
        estado_dto_norm === EstadoEvaluacion.OBSERVADO ||
        estado_dto_norm === 'observada');
    const truncar = (valor: string | null | undefined, max: number): string | null =>
      valor !== undefined && valor !== null && String(valor).trim() !== ''
        ? String(valor).trim().slice(0, max)
        : null;

    const asegurarModulo1 = async (): Promise<number> => {
      if (this.modulo_repo?.find) {
        try {
          const modulos = await this.modulo_repo.find({ order: { orden: 'ASC' } });
          const mod1 = modulos.find((m) => m.id === 1 || m.orden === 1);
          if (mod1) return mod1.id;
          if (typeof this.modulo_repo.create === 'function' && typeof this.modulo_repo.save === 'function') {
            const creados = await this.listarModulos();
            if (creados.length > 0) return creados[0].id;
          }
        } catch {}
      }
      return 1;
    };

    const resolverPeriodoActivoId = async (): Promise<number> => {
      let periodo_activo_id = dto.periodo_id && dto.periodo_id !== 1 ? dto.periodo_id : 2;
      if (this.periodo_repo) {
        try {
          const p_activo = await this.obtenerPeriodoAbiertoVigente();
          if (p_activo) {
            periodo_activo_id = p_activo.id;
          } else if (typeof this.periodo_repo.find === 'function') {
            const todos_periodos = await this.periodo_repo.find({ order: { id: 'DESC' } });
            const visibles = (todos_periodos || []).filter((p) => !esPeriodoSemestreIOculto(p));
            if (visibles.length > 0) {
              periodo_activo_id = visibles[0].id;
            } else if (typeof this.periodo_repo.create === 'function' && typeof this.periodo_repo.save === 'function') {
              const bo = obtenerFechaHoraBolivia();
              const es_primer_semestre = bo.anio !== 2026 && bo.mes <= 6;
              const semestre_defecto = es_primer_semestre
                ? `Semestre I - ${bo.anio}`
                : `Semestre II - ${bo.anio}`;
              const creado = await this.periodo_repo.save(
                this.periodo_repo.create({
                  nombre: dto.periodo || semestre_defecto,
                  fecha_inicio: new Date(`${bo.anio}-${es_primer_semestre ? '01-01' : '07-01'}`),
                  fecha_fin: new Date(`${bo.anio}-${es_primer_semestre ? '06-30' : '12-31'}`),
                  estado: EstadoPeriodo.ABIERTO,
                  peso_academica: 20,
                  peso_liderazgo: 20,
                  peso_practicas: 20,
                  peso_mentor: 20,
                  peso_socioeconomica: 20,
                }),
              );
              if (creado?.id) periodo_activo_id = creado.id;
            }
          }
        } catch {}
      }
      return periodo_activo_id;
    };

    const resolverEvaluadorPastorId = async (): Promise<number> => {
      let evaluador_pastor = await this.evaluador_repo.findOne({
        where: { tipo: TipoEvaluador.PASTOR },
      });
      if (!evaluador_pastor) {
        evaluador_pastor = await this.evaluador_repo.findOne({ where: {} });
      }
      if (!evaluador_pastor) {
        const nuevo = this.evaluador_repo.create({
          nombre: truncar(dto.pastor_nombre, 150) || 'Pastor Evaluador',
          tipo: TipoEvaluador.PASTOR,
          correo: truncar(dto.pastor_correo, 150),
          telefono: truncar(dto.pastor_celular, 30),
        } as any);
        const guardado = await this.evaluador_repo.save(nuevo);
        evaluador_pastor = Array.isArray(guardado) ? guardado[0] : guardado;
      }
      return evaluador_pastor.id;
    };

    if (es_por_becario || dto.becario_id !== undefined) {
      const becario_referencia = dto.becario_id || id;
      let becario: Becario | null = null;

      if (this.becario_repo) {
        const normalizar = (txt?: string | null) =>
          txt ? txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() : '';
        const ci_buscado = dto.becario_ci ? dto.becario_ci.split(/[- ]/)[0].trim().toLowerCase() : '';
        const nombre_buscado = normalizar(dto.becario_nombre);

        if (ci_buscado && typeof this.becario_repo.find === 'function') {
          const todos_por_ci = await this.becario_repo.find({ relations: { usuario: true } });
          becario =
            todos_por_ci.find((b) => {
              const b_ci = b.ci ? b.ci.split(/[- ]/)[0].trim().toLowerCase() : '';
              return Boolean(b_ci && b_ci === ci_buscado);
            }) || null;
        }

        if (!becario && becario_referencia) {
          becario = await this.becario_repo.findOne({ where: { id: becario_referencia } });
          if (!becario) {
            becario = await this.becario_repo.findOne({ where: { usuario_id: becario_referencia } });
          }
        }

        if (!becario && (nombre_buscado || ci_buscado) && typeof this.becario_repo.find === 'function') {
          const todos_becarios = await this.becario_repo.find({ relations: { usuario: true } });
          becario =
            todos_becarios.find((b) => {
              const b_ci = b.ci ? b.ci.split(/[- ]/)[0].trim().toLowerCase() : '';
              const n_bd = normalizar(b.nombre);
              const n_usuario_bd = normalizar(b.usuario?.nombre);

              if (ci_buscado && b_ci && b_ci === ci_buscado) return true;
              if (nombre_buscado) {
                if (n_bd && (n_bd.includes(nombre_buscado) || nombre_buscado.includes(n_bd))) return true;
                if (n_usuario_bd && (n_usuario_bd.includes(nombre_buscado) || nombre_buscado.includes(n_usuario_bd))) {
                  return true;
                }
              }
              return false;
            }) || null;

          if (!becario && todos_becarios.length > 0) {
            becario = todos_becarios[0];
          }
        }

        if (!becario && typeof this.becario_repo.findOne === 'function') {
          // Fallback: ID de demostración o inexistente en BD -> primer becario activo (o cualquiera)
          becario =
            (await this.becario_repo.findOne({ where: { activo: true } as any, order: { id: 'ASC' } as any }).catch(() => null)) ||
            (await this.becario_repo.findOne({ where: {}, order: { id: 'ASC' } as any }).catch(() => null));
        }

        if (!becario && typeof this.becario_repo.create === 'function' && typeof this.becario_repo.save === 'function') {
          try {
            const nuevo_becario = this.becario_repo.create({
              nombre: truncar(dto.becario_nombre, 150) || `Becario #${becario_referencia}`,
              ci: truncar(dto.becario_ci, 20) || String(1000000 + becario_referencia),
              carrera: 'General',
              universidad: 'Universidad Mayor de San Andrés',
              fecha_ingreso: new Date(),
              modalidad_pasajes: 'ida_y_vuelta',
            });
            becario = await this.becario_repo.save(nuevo_becario);
          } catch {
            const cualquiera = await this.becario_repo.findOne({ where: {} });
            if (cualquiera) becario = cualquiera;
          }
        }
      }

      const periodo_activo_id = await resolverPeriodoActivoId();
      const modulo_1_id = await asegurarModulo1();

      if (becario) {
        evaluacion = await this.evaluacion_repo.findOne({
          where: { becario_id: becario.id, modulo_id: modulo_1_id, periodo_id: periodo_activo_id },
        });

        if (!evaluacion) {
          const evaluador_id = await resolverEvaluadorPastorId();
          evaluacion = this.evaluacion_repo.create({
            becario_id: becario.id,
            modulo_id: modulo_1_id,
            periodo_id: periodo_activo_id,
            evaluador_id,
            estado: solicita_borrador
              ? EstadoEvaluacion.BORRADOR
              : EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            fecha_evaluacion: new Date(),
          });
          evaluacion = await this.evaluacion_repo.save(evaluacion);
        }
      }
    } else {
      evaluacion = await this.evaluacion_repo.findOne({ where: { id } });
      if (evaluacion && evaluacion.modulo_id !== 1) {
        const periodo_activo_id = await resolverPeriodoActivoId();
        const modulo_1_id = await asegurarModulo1();
        const evaluacion_mod1 = await this.evaluacion_repo.findOne({
          where: { becario_id: evaluacion.becario_id, modulo_id: modulo_1_id, periodo_id: periodo_activo_id },
        });

        if (evaluacion_mod1) {
          evaluacion = evaluacion_mod1;
        } else {
          const evaluador_id = await resolverEvaluadorPastorId();
          evaluacion = this.evaluacion_repo.create({
            becario_id: evaluacion.becario_id,
            modulo_id: modulo_1_id,
            periodo_id: periodo_activo_id,
            evaluador_id,
            estado: EstadoEvaluacion.COMPLETADO,
            fecha_evaluacion: new Date(),
          });
          evaluacion = await this.evaluacion_repo.save(evaluacion);
        }
      } else if (!evaluacion) {
        return this.registrarFormularioF03(id, { ...dto, becario_id: id }, true, usuario);
      }
    }

    if (!evaluacion) {
      throw new NotFoundException(`No fue posible resolver o crear la evaluación F-03 para el identificador ${id}`);
    }

    let detalle = await this.evaluacion_pastor_repo.findOne({ where: { evaluacion_id: evaluacion.id } });
    if (!es_revisor_autorizado && !solicita_observar) {
      const estado_eval_actual = String(evaluacion.estado || '').toLowerCase();
      const ya_convalidada =
        evaluacion.estado === EstadoEvaluacion.COMPLETADO ||
        estado_eval_actual === 'aprobado' ||
        estado_eval_actual === 'aprobada' ||
        detalle?.campos_formulario?.convalidado === true;
      if (ya_convalidada) {
        throw new ConflictException(
          'El formulario F-03 ya fue convalidado por Administración y no puede modificarse',
        );
      }
    }

    const campos_extra: Record<string, unknown> = {};
    if (dto.frecuencia || dto.frecuencia_asistencia) {
      campos_extra.frecuencia_asistencia = dto.frecuencia_asistencia || dto.frecuencia;
    }
    if (dto.compromiso || dto.demuestra_compromiso) {
      campos_extra.demuestra_compromiso = dto.demuestra_compromiso || dto.compromiso;
    }
    if (dto.ocupa_cargo) campos_extra.ocupa_cargo = dto.ocupa_cargo;
    if (dto.cargo_iglesia || dto.cargo_2025 || dto.cargo_actual) {
      campos_extra.cargo_2025 = dto.cargo_2025 || dto.cargo_actual || dto.cargo_iglesia;
    }
    if (dto.cumplimiento || dto.cumplimiento_cargos) {
      campos_extra.cumplimiento_cargos = dto.cumplimiento_cargos || dto.cumplimiento;
    }
    if (dto.conviccion_llamado) campos_extra.conviccion_llamado = dto.conviccion_llamado;
    if (dto.ejemplo_congregacion) campos_extra.ejemplo_congregacion = dto.ejemplo_congregacion;
    if (dto.compromiso_capacitaciones) campos_extra.compromiso_capacitaciones = dto.compromiso_capacitaciones;
    if (dto.testimonio_cristiano) campos_extra.testimonio_cristiano = dto.testimonio_cristiano;
    if (dto.relacion_miembros) campos_extra.relacion_miembros = dto.relacion_miembros;
    if (dto.desarrollo_nuevos_lideres) campos_extra.desarrollo_nuevos_lideres = dto.desarrollo_nuevos_lideres;
    if (dto.fortalezas) campos_extra.fortalezas = dto.fortalezas;
    if (dto.debilidades) campos_extra.debilidades = dto.debilidades;
    if (dto.opinion_general) campos_extra.opinion_general = dto.opinion_general;
    if (dto.lider_nombre) campos_extra.lider_nombre = dto.lider_nombre;
    if (dto.lider_cargo) campos_extra.lider_cargo = dto.lider_cargo;
    if (dto.declara_nombre) campos_extra.declara_nombre = dto.declara_nombre;
    if (dto.declaracion_ci || dto.declara_ci) {
      campos_extra.declara_ci = dto.declara_ci || dto.declaracion_ci;
    }
    if (dto.declara_conforme !== undefined || dto.declara_aceptada !== undefined) {
      const valor_declara = Boolean(dto.declara_aceptada ?? dto.declara_conforme);
      campos_extra.declara_conforme = valor_declara;
      campos_extra.declara_aceptada = valor_declara;
    }
    if (dto.fecha_recepcion) campos_extra.fecha_recepcion = dto.fecha_recepcion;

    const solicita_solo_revision =
      !solicita_observar &&
      !solicita_borrador &&
      (dto.convalidado === false ||
        estado_dto_norm === 'en_revision' ||
        estado_dto_norm === 'pendiente');
    const es_convalidado =
      !solicita_observar && !solicita_borrador && !solicita_solo_revision;

    const motivo_observacion_f03 =
      dto.observaciones_administracion ||
      dto.observaciones ||
      'Evaluación F-03 observada por Administración. Por favor verifica el documento firmado y vuelve a subirlo.';

    const campos_formulario_unificados = this.normalizarCamposFormularioF03(
      {
        ...(dto.respuestas || {}),
        ...(dto.campos_formulario || {}),
        convalidado: es_convalidado,
        ...(solicita_observar
          ? {
              estado: EstadoEvaluacion.OBSERVADO,
              observaciones_administracion: motivo_observacion_f03,
            }
          : {}),
      },
      campos_extra,
    ) || { convalidado: es_convalidado };
    const tiene_campos = Object.keys(campos_formulario_unificados).length > 0;

    const iglesia_nombre_final = truncar(dto.iglesia_nombre, 150) || 'Iglesia Evangélica Local';
    const pastor_nombre_final = truncar(dto.pastor_nombre, 150) || 'Pastor Evaluador';
    const pastor_correo_final = truncar(dto.pastor_correo, 150);
    const pastor_celular_final = truncar(dto.pastor_celular, 30);
    const iglesia_direccion_final = truncar(dto.iglesia_direccion, 255);

    if (!detalle) {
      detalle = this.evaluacion_pastor_repo.create({
        evaluacion_id: evaluacion.id,
        pastor_nombre: pastor_nombre_final,
        pastor_correo: pastor_correo_final,
        pastor_celular: pastor_celular_final,
        iglesia_nombre: iglesia_nombre_final,
        iglesia_direccion: iglesia_direccion_final,
        campos_formulario: tiene_campos ? campos_formulario_unificados : (dto.campos_formulario || null),
      });
    } else {
      if (dto.pastor_nombre) detalle.pastor_nombre = pastor_nombre_final;
      if (dto.pastor_correo !== undefined) detalle.pastor_correo = pastor_correo_final;
      if (dto.pastor_celular !== undefined) detalle.pastor_celular = pastor_celular_final;
      if (dto.iglesia_nombre) detalle.iglesia_nombre = iglesia_nombre_final;
      if (dto.iglesia_direccion !== undefined) detalle.iglesia_direccion = iglesia_direccion_final;
      if (tiene_campos || dto.campos_formulario !== undefined) {
        detalle.campos_formulario = tiene_campos
          ? this.normalizarCamposFormularioF03({
              ...(detalle.campos_formulario || {}),
              ...campos_formulario_unificados,
            })
          : dto.campos_formulario || null;
      }
    }

    const pastor_guardado = await this.evaluacion_pastor_repo.save(detalle);

    if (dto.puntaje !== undefined) {
      const puntaje_num = Number(dto.puntaje);
      const puntaje_20 = puntaje_num > 20
        ? Number(((puntaje_num / 100) * 20).toFixed(2))
        : Number(puntaje_num.toFixed(2));
      evaluacion.puntaje = puntaje_20;
    }
    const estado_destino = solicita_observar
      ? EstadoEvaluacion.OBSERVADO
      : solicita_borrador
        ? evaluacion.estado === EstadoEvaluacion.EN_REVISION_ADMINISTRACION
          ? EstadoEvaluacion.EN_REVISION_ADMINISTRACION
          : EstadoEvaluacion.BORRADOR
        : es_convalidado
          ? EstadoEvaluacion.COMPLETADO
          : EstadoEvaluacion.EN_REVISION_ADMINISTRACION;
    evaluacion.estado = estado_destino;

    const datos_form_previos_f03 =
      (evaluacion.datos_formulario as Record<string, any>) || {};
    if (solicita_observar) {
      evaluacion.observaciones = motivo_observacion_f03;
      evaluacion.datos_formulario = {
        ...datos_form_previos_f03,
        observaciones_administracion: motivo_observacion_f03,
        observacion_administracion: {
          admin_id: usuario?.id ?? null,
          admin_nombre: usuario?.nombre ?? 'Administración Central',
          fecha_observacion: new Date().toISOString(),
          observaciones: motivo_observacion_f03,
        },
      };
    } else if (dto.observaciones_administracion !== undefined || dto.observaciones !== undefined) {
      evaluacion.observaciones = dto.observaciones_administracion ?? dto.observaciones ?? '';
    } else if (solicita_borrador) {
      if (!evaluacion.observaciones) {
        evaluacion.observaciones = 'Borrador F-03 en progreso.';
      }
    } else if (
      es_convalidado &&
      evaluacion.observaciones === 'Evaluación F-03 ministerial favorable por el pastor local.'
    ) {
      evaluacion.observaciones = 'Evaluación F-03 aprobada y convalidada en sistema.';
    } else if (!es_convalidado) {
      evaluacion.observaciones = 'Evaluación F-03 revisada y modificada. Pendiente de convalidación.';
    }
    evaluacion.fecha_evaluacion = new Date();
    await this.evaluacion_repo.save(evaluacion);

    if (solicita_observar && this.notificaciones_servicio && this.becario_repo?.findOne) {
      try {
        const becario_notif = await this.becario_repo.findOne({
          where: { id: evaluacion.becario_id },
        });
        if (becario_notif?.usuario_id) {
          await this.notificaciones_servicio.crear({
            usuario_id: becario_notif.usuario_id,
            tipo: 'evaluacion_observada',
            mensaje: `Tu Formulario F-03 fue observado por Administración: ${motivo_observacion_f03}`,
          });
        }
      } catch {
        // Notificación no bloqueante
      }
    }

    const estado_respuesta_f03 = solicita_observar
      ? EstadoEvaluacion.OBSERVADO
      : estado_destino === EstadoEvaluacion.BORRADOR
        ? EstadoEvaluacion.BORRADOR
        : es_convalidado
          ? 'completada'
          : 'en_revision';

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: solicita_observar
        ? 'f03_observado'
        : estado_destino === EstadoEvaluacion.BORRADOR
          ? 'f03_borrador_guardado'
          : es_convalidado
            ? 'f03_aprobado'
            : 'f03_en_revision',
      modulo_id: 1,
      becario_id: evaluacion.becario_id,
      evaluacion_id: evaluacion.id,
      puntaje: evaluacion.puntaje,
      estado: estado_respuesta_f03,
      convalidado: es_convalidado,
      observaciones: evaluacion.observaciones,
    });

    return Object.assign(pastor_guardado, {
      estado: estado_respuesta_f03,
      convalidado: es_convalidado,
      observaciones: evaluacion.observaciones || null,
      puntaje: evaluacion.puntaje !== null && evaluacion.puntaje !== undefined ? Number(evaluacion.puntaje) : null,
    });
  }

  async procesarReceptorF03(
    dto: GuardarFormularioF03Dto,
    usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    let becario_id = dto.becario_id;
    if (!becario_id && usuario) {
      if (usuario.rol === Rol.BECARIO && this.becario_repo) {
        const b = await this.becario_repo.findOne({ where: { usuario_id: usuario.id } });
        if (b) becario_id = b.id;
      }
      if (!becario_id) becario_id = usuario.id;
    }
    const id_referencia = becario_id || dto.evaluacion_id || 1;
    return this.registrarFormularioF03(
      id_referencia,
      { ...dto, becario_id: id_referencia },
      true,
      usuario,
    );
  }

  private normalizarCamposFormularioF03(
    campos?: Record<string, unknown> | null,
    extras?: Record<string, unknown>,
  ): Record<string, unknown> | null {
    if (!campos && (!extras || Object.keys(extras).length === 0)) {
      return null;
    }
    const base: Record<string, unknown> = {
      ...(extras || {}),
      ...(campos || {}),
    };
    if (base.declara_aceptada !== undefined || base.declara_conforme !== undefined) {
      const valor_declara = Boolean(base.declara_aceptada ?? base.declara_conforme);
      base.declara_aceptada = valor_declara;
      base.declara_conforme = valor_declara;
    }
    const sincronizarAlias = (clave_a: string, clave_b: string) => {
      const valor_a = base[clave_a];
      const valor_b = base[clave_b];
      const tiene_a = valor_a !== undefined && valor_a !== null && valor_a !== '';
      const tiene_b = valor_b !== undefined && valor_b !== null && valor_b !== '';
      if (tiene_a && !tiene_b) {
        base[clave_b] = valor_a;
      } else if (tiene_b && !tiene_a) {
        base[clave_a] = valor_b;
      }
    };
    sincronizarAlias('cargo_actual', 'cargo_2025');
    sincronizarAlias('frecuencia_asistencia', 'frecuencia');
    sincronizarAlias('demuestra_compromiso', 'compromiso');
    sincronizarAlias('cumplimiento_cargos', 'cumplimiento');
    sincronizarAlias('declara_ci', 'declaracion_ci');
    return base;
  }

  private extraerMetadataDocumentoFirmadoF03(
    evaluacion?: Evaluacion | null,
    detalle_pastor?: EvaluacionPastor | null,
  ): {
    url: string;
    nombre: string;
    mime_type: string;
    tamano: string;
    fecha_subida: string | null;
  } | null {
    const datos_form = (evaluacion?.datos_formulario || {}) as Record<string, any>;
    const campos_pastor = (detalle_pastor?.campos_formulario || {}) as Record<string, any>;
    const meta = datos_form?.documento_firmado_f03;

    const url =
      (typeof meta?.url === 'string' && meta.url.trim()) ||
      (typeof evaluacion?.archivo_pdf === 'string' && evaluacion.archivo_pdf.trim()) ||
      (typeof campos_pastor?.documento_firmado_url === 'string' &&
        campos_pastor.documento_firmado_url.trim()) ||
      '';

    if (!url) {
      return null;
    }

    return {
      url,
      nombre:
        meta?.nombre ||
        campos_pastor?.documento_firmado_nombre ||
        url.split('/').pop() ||
        'Formulario_F03_Firmado.pdf',
      mime_type:
        meta?.mime_type ||
        campos_pastor?.documento_firmado_mime ||
        (url.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
      tamano: meta?.tamano || campos_pastor?.documento_firmado_tamano || '',
      fecha_subida:
        meta?.fecha_subida || campos_pastor?.documento_firmado_fecha || null,
    };
  }

  async validarSubidaDocumentoFirmadoF03(
    dto: SubirDocumentoFirmadoF03Dto,
    usuario: Usuario,
  ): Promise<{ becario_id: number; periodo_id: number; evaluacion: Evaluacion | null }> {
    let becario_id = dto.becario_id;
    if (usuario.rol === Rol.BECARIO) {
      if (this.becario_repo) {
        const becario = await this.becario_repo.findOne({ where: { usuario_id: usuario.id } });
        if (becario) {
          becario_id = becario.id;
        }
      }
      if (!becario_id) {
        becario_id = usuario.id;
      }
    } else if (becario_id && this.becario_repo) {
      const becario = await this.becario_repo.findOne({
        where: [{ id: becario_id }, { usuario_id: becario_id }],
      });
      if (becario) {
        becario_id = becario.id;
      }
    }

    if (!becario_id) {
      throw new BadRequestException('No se pudo determinar el becario para vincular el F-03 firmado');
    }

    const periodo_id = await this.resolverPeriodoIdReal(dto.periodo_id, true);
    const modulo_1_id = 1;

    let evaluacion: Evaluacion | null = null;
    if (dto.evaluacion_id) {
      evaluacion = await this.evaluacion_repo.findOne({ where: { id: dto.evaluacion_id } });
    }
    if (!evaluacion) {
      evaluacion = await this.evaluacion_repo.findOne({
        where: { becario_id, periodo_id, modulo_id: modulo_1_id },
      });
    }

    if (
      evaluacion &&
      evaluacion.estado === EstadoEvaluacion.COMPLETADO &&
      usuario.rol === Rol.BECARIO
    ) {
      throw new ConflictException(
        'La evaluación F-03 ya fue convalidada por Administración y no puede modificarse.',
      );
    }

    return { becario_id, periodo_id, evaluacion };
  }

  async subirDocumentoFirmadoF03(
    dto: SubirDocumentoFirmadoF03Dto,
    archivo: {
      filename?: string;
      originalname?: string;
      mimetype?: string;
      size?: number;
      path?: string;
      url?: string;
    },
    usuario: Usuario,
  ): Promise<{
    exito: boolean;
    evaluacion_id: number;
    becario_id: number;
    archivo_pdf: string;
    documento_firmado: {
      url: string;
      nombre: string;
      mime_type: string;
      tamano: string;
      fecha_subida: string;
    };
  }> {
    if (!archivo) {
      throw new BadRequestException('Se requiere adjuntar el archivo F-03 firmado y sellado');
    }

    const modulo_1_id = 1;
    let { becario_id, periodo_id, evaluacion } = await this.validarSubidaDocumentoFirmadoF03(
      dto,
      usuario,
    );

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.PASTOR } });
      if (!evaluador) {
        evaluador = await this.evaluador_repo.findOne({ where: {} });
      }
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = await this.evaluador_repo.save(
          this.evaluador_repo.create({
            nombre: 'Pastor Evaluador',
            tipo: TipoEvaluador.PASTOR,
            correo: 'pastor@iglesia.bo',
          }),
        );
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    const archivo_nombre = archivo.originalname || archivo.filename || 'Formulario_F03_Firmado.pdf';
    const archivo_url =
      archivo.url ||
      (archivo.filename
        ? `/uploads/f03/${archivo.filename}`
        : archivo.path || `/uploads/f03/${archivo_nombre}`);
    const archivo_url_segura = archivo_url.slice(0, 255);
    const tamano_formateado = archivo.size
      ? `${(archivo.size / 1024).toFixed(1)} KB`
      : 'Adjunto';
    const fecha_subida = new Date().toISOString();
    const mime_type =
      archivo.mimetype ||
      (archivo_nombre.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    const metadata_documento = {
      url: archivo_url_segura,
      nombre: archivo_nombre,
      mime_type,
      tamano: tamano_formateado,
      fecha_subida,
      subido_por_usuario_id: usuario.id,
    };

    const datos_previos = (evaluacion?.datos_formulario as Record<string, any>) || {};
    const nuevos_datos_formulario = {
      ...datos_previos,
      documento_firmado_f03: metadata_documento,
    };

    if (!evaluacion) {
      // Se crea en BORRADOR para permitir completar y enviar luego el formulario digital F-03 sin 409
      evaluacion = this.evaluacion_repo.create({
        becario_id,
        periodo_id,
        modulo_id: modulo_1_id,
        evaluador_id,
        estado: EstadoEvaluacion.BORRADOR,
        archivo_pdf: archivo_url_segura,
        datos_formulario: nuevos_datos_formulario,
        observaciones: 'Documento F-03 firmado y sellado por la iglesia adjuntado.',
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.archivo_pdf = archivo_url_segura;
      evaluacion.datos_formulario = nuevos_datos_formulario;
      if (
        evaluacion.estado === EstadoEvaluacion.PENDIENTE ||
        evaluacion.estado === EstadoEvaluacion.OBSERVADO
      ) {
        evaluacion.estado = EstadoEvaluacion.BORRADOR;
      }
    }

    const evaluacion_guardada = await this.evaluacion_repo.save(evaluacion);

    if (this.evaluacion_pastor_repo) {
      const detalle = await this.evaluacion_pastor_repo.findOne({
        where: { evaluacion_id: evaluacion_guardada.id },
      });
      if (detalle) {
        detalle.campos_formulario = {
          ...(detalle.campos_formulario || {}),
          documento_firmado_url: archivo_url_segura,
          documento_firmado_nombre: archivo_nombre,
          documento_firmado_mime: mime_type,
          documento_firmado_tamano: tamano_formateado,
          documento_firmado_fecha: fecha_subida,
        };
        await this.evaluacion_pastor_repo.save(detalle);
      }
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'f03_documento_firmado_subido',
      modulo_id: 1,
      becario_id,
      evaluacion_id: evaluacion_guardada.id,
      archivo_pdf: archivo_url_segura,
    });

    return {
      exito: true,
      evaluacion_id: evaluacion_guardada.id,
      becario_id,
      archivo_pdf: archivo_url_segura,
      documento_firmado: {
        url: archivo_url_segura,
        nombre: archivo_nombre,
        mime_type,
        tamano: tamano_formateado,
        fecha_subida,
      },
    };
  }

  async obtenerDocumentoFirmadoF03(becario_id_entrada: number): Promise<{
    tiene_documento: boolean;
    evaluacion_id: number | null;
    becario_id: number;
    archivo_pdf: string | null;
    documento_firmado: {
      url: string;
      nombre: string;
      mime_type: string;
      tamano: string;
      fecha_subida: string | null;
    } | null;
  }> {
    let becario_id = becario_id_entrada;
    if (this.becario_repo) {
      const becario = await this.becario_repo.findOne({
        where: [{ id: becario_id_entrada }, { usuario_id: becario_id_entrada }],
      });
      if (becario) {
        becario_id = becario.id;
      }
    }

    const p_activo = await this.obtenerPeriodoAbiertoVigente();
    const periodo_id = p_activo ? p_activo.id : 2;

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, modulo_id: 1, periodo_id },
      relations: { detalle_pastor: true },
    });

    const documento_firmado = this.extraerMetadataDocumentoFirmadoF03(
      evaluacion,
      evaluacion?.detalle_pastor || null,
    );

    return {
      tiene_documento: Boolean(documento_firmado?.url),
      evaluacion_id: evaluacion?.id || null,
      becario_id,
      archivo_pdf: documento_firmado?.url || null,
      documento_firmado,
    };
  }

  async obtenerFormularioF03PorBecario(becario_id: number): Promise<EvaluacionPastor> {
    let becario_id_resuelto = becario_id;
    let becario_db: Becario | null = null;
    if (this.becario_repo) {
      becario_db = await this.becario_repo.findOne({
        where: [{ id: becario_id }, { usuario_id: becario_id }],
        relations: { usuario: true, iglesia: true },
      });
      if (becario_db) {
        becario_id_resuelto = becario_db.id;
      }
    }

    const p_activo = await this.obtenerPeriodoAbiertoVigente();
    const periodo_id = p_activo ? p_activo.id : 2;

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: becario_id_resuelto, modulo_id: 1, periodo_id },
      relations: { becario: { usuario: true, iglesia: true } },
    });

    if (!evaluacion || !this.evaluacion_pastor_repo) {
      const b = becario_db;
      const documento_firmado = this.extraerMetadataDocumentoFirmadoF03(evaluacion, null);
      return {
        evaluacion_id: evaluacion?.id || null,
        becario_id: becario_id_resuelto,
        estado: evaluacion?.estado || 'pendiente',
        puntaje: evaluacion?.puntaje ?? null,
        observaciones: evaluacion?.observaciones || null,
        archivo_pdf: documento_firmado?.url || evaluacion?.archivo_pdf || null,
        documento_firmado,
        pastor_nombre: b?.iglesia?.pastor_nombre || null,
        pastor_correo: b?.iglesia?.pastor_correo || null,
        pastor_celular: b?.iglesia?.pastor_telefono || null,
        iglesia_nombre: b?.iglesia?.nombre || null,
        iglesia_direccion: b?.iglesia?.direccion || null,
        campos_formulario: documento_firmado
          ? {
              documento_firmado_url: documento_firmado.url,
              documento_firmado_nombre: documento_firmado.nombre,
              documento_firmado_mime: documento_firmado.mime_type,
              documento_firmado_tamano: documento_firmado.tamano,
              documento_firmado_fecha: documento_firmado.fecha_subida,
            }
          : null,
        evaluacion: evaluacion || (b ? { becario: b } : null),
      } as any;
    }

    const pastor = await this.evaluacion_pastor_repo.findOne({
      where: { evaluacion_id: evaluacion.id },
      relations: { evaluacion: { becario: { usuario: true, iglesia: true } } },
    });

    const documento_firmado = this.extraerMetadataDocumentoFirmadoF03(evaluacion, pastor);

    if (!pastor) {
      const b = evaluacion.becario || becario_db;
      return {
        evaluacion_id: evaluacion.id,
        becario_id: becario_id_resuelto,
        estado: evaluacion.estado,
        puntaje: evaluacion.puntaje ?? null,
        observaciones: evaluacion.observaciones || null,
        archivo_pdf: documento_firmado?.url || evaluacion.archivo_pdf || null,
        documento_firmado,
        pastor_nombre: b?.iglesia?.pastor_nombre || null,
        pastor_correo: b?.iglesia?.pastor_correo || null,
        pastor_celular: b?.iglesia?.pastor_telefono || null,
        iglesia_nombre: b?.iglesia?.nombre || null,
        iglesia_direccion: b?.iglesia?.direccion || null,
        campos_formulario: documento_firmado
          ? {
              documento_firmado_url: documento_firmado.url,
              documento_firmado_nombre: documento_firmado.nombre,
              documento_firmado_mime: documento_firmado.mime_type,
              documento_firmado_tamano: documento_firmado.tamano,
              documento_firmado_fecha: documento_firmado.fecha_subida,
            }
          : null,
        evaluacion,
      } as any;
    }

    const campos_pastor_norm = this.normalizarCamposFormularioF03(pastor.campos_formulario);
    const b_pastor = pastor.evaluacion?.becario || evaluacion.becario || becario_db;
    const elegirTexto = (...candidatos: Array<unknown>): string | null => {
      for (const c of candidatos) {
        if (typeof c === 'string' && c.trim() !== '') return c.trim();
      }
      return null;
    };

    return Object.assign(pastor, {
      becario_id: becario_id_resuelto,
      estado: evaluacion.estado,
      puntaje: evaluacion.puntaje !== null && evaluacion.puntaje !== undefined ? Number(evaluacion.puntaje) : null,
      observaciones: evaluacion.observaciones || null,
      archivo_pdf: documento_firmado?.url || evaluacion.archivo_pdf || null,
      documento_firmado,
      pastor_nombre: elegirTexto(
        pastor.pastor_nombre,
        campos_pastor_norm?.pastor_nombre,
        b_pastor?.iglesia?.pastor_nombre,
      ),
      pastor_correo: elegirTexto(
        pastor.pastor_correo,
        campos_pastor_norm?.pastor_correo,
        b_pastor?.iglesia?.pastor_correo,
      ),
      pastor_celular: elegirTexto(
        pastor.pastor_celular,
        campos_pastor_norm?.pastor_celular,
        b_pastor?.iglesia?.pastor_telefono,
      ),
      iglesia_nombre: elegirTexto(
        pastor.iglesia_nombre,
        campos_pastor_norm?.iglesia_nombre,
        b_pastor?.iglesia?.nombre,
      ),
      iglesia_direccion: elegirTexto(
        pastor.iglesia_direccion,
        campos_pastor_norm?.iglesia_direccion,
        b_pastor?.iglesia?.direccion,
      ),
      campos_formulario: campos_pastor_norm,
    });
  }

  async obtenerNominaF03(
    usuario?: Usuario,
    supervisor_id?: number,
  ): Promise<Array<{
    becario_id: number;
    supervisor_id?: number | null;
    nombre: string;
    ci: string;
    evaluacion_id: number | null;
    puntaje: number | null;
    estado: string;
    convalidado?: boolean;
    observaciones?: string | null;
    iglesia_nombre: string | null;
    iglesia_direccion: string | null;
    pastor_nombre: string | null;
    pastor_correo: string | null;
    pastor_celular: string | null;
    campos_formulario: Record<string, unknown> | null;
    archivo_pdf: string | null;
    documento_firmado: {
      url: string;
      nombre: string;
      mime_type: string;
      tamano: string;
      fecha_subida: string | null;
    } | null;
    fecha_evaluacion: string | null;
  }>> {
    let becarios = this.becario_repo
      ? await this.becario_repo.find({
          relations: { usuario: true, iglesia: true, supervisor: true },
          order: { id: 'ASC' },
        })
      : [];

    if (esRolMentor(usuario?.rol) || supervisor_id) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        supervisor_id ?? usuario?.id,
        this.usuario_repo,
      );
      if (designados.length > 0) {
        const ids_set = new Set(designados.map((d) => d.id));
        becarios = becarios.filter((b) => ids_set.has(b.id));
      } else {
        const sup_id = supervisor_id ?? usuario?.id;
        becarios = becarios.filter((b) => b.supervisor_id === sup_id);
      }
    } else if (usuario?.rol === Rol.BECARIO) {
      becarios = becarios.filter(
        (b) => b.usuario_id === usuario.id || b.id === usuario.id,
      );
    }

    const p_activo = await this.obtenerPeriodoAbiertoVigente();
    const periodo_id = p_activo ? p_activo.id : 2;

    const evs_modulo1 = await this.evaluacion_repo.find({
      where: { modulo_id: 1, periodo_id },
    });

    const mapa_evs = new Map<number, Evaluacion>();
    for (const ev of evs_modulo1) {
      mapa_evs.set(ev.becario_id, ev);
    }

    const ids_evs = evs_modulo1.map((e) => e.id);
    const mapa_pastor = new Map<number, EvaluacionPastor>();
    if (ids_evs.length > 0) {
      const pastores = await this.evaluacion_pastor_repo.find({
        where: { evaluacion_id: In(ids_evs) },
      });
      for (const p of pastores) {
        mapa_pastor.set(p.evaluacion_id, p);
      }
    }

    const cargos_rotativos = [
      'Líder de Jóvenes',
      'Servidor en Diaconía',
      'Coordinador de Alabanza',
      'Maestro de Escuela Dominical',
      'Líder de Célula Universitaria',
    ];

    const resultado: Array<{
      becario_id: number;
      supervisor_id?: number | null;
      nombre: string;
      ci: string;
      evaluacion_id: number | null;
      puntaje: number | null;
      estado: string;
      convalidado: boolean;
      observaciones: string | null;
      iglesia_nombre: string | null;
      iglesia_direccion: string | null;
      pastor_nombre: string | null;
      pastor_correo: string | null;
      pastor_celular: string | null;
      campos_formulario: Record<string, unknown> | null;
      archivo_pdf: string | null;
      documento_firmado: {
        url: string;
        nombre: string;
        mime_type: string;
        tamano: string;
        fecha_subida: string | null;
      } | null;
      fecha_evaluacion: string | null;
    }> = [];

    for (const b of becarios) {
      const ev = mapa_evs.get(b.id) || null;
      const ev_pastor = ev ? mapa_pastor.get(ev.id) || null : null;

      const nombre_becario = b.usuario?.nombre || b.nombre || `Becario #${b.id}`;
      const iglesia_nombre = b.iglesia?.nombre || null;
      const iglesia_direccion = b.iglesia?.direccion || null;
      const pastor_nombre = b.iglesia?.pastor_nombre || null;
      const pastor_correo = b.iglesia?.pastor_correo || null;
      const pastor_celular = b.iglesia?.pastor_telefono || null;

      if (!ev) {
        resultado.push({
          becario_id: b.id,
          supervisor_id: b.supervisor_id ?? b.supervisor?.id ?? null,
          nombre: nombre_becario,
          ci: b.ci || '—',
          evaluacion_id: null,
          puntaje: null,
          estado: 'pendiente',
          convalidado: false,
          observaciones: null,
          iglesia_nombre,
          iglesia_direccion,
          pastor_nombre,
          pastor_correo,
          pastor_celular,
          campos_formulario: null,
          archivo_pdf: null,
          documento_firmado: null,
          fecha_evaluacion: null,
        });
        continue;
      }

      const campos_ev = this.normalizarCamposFormularioF03(ev_pastor?.campos_formulario) || {};
      const documento_firmado = this.extraerMetadataDocumentoFirmadoF03(ev, ev_pastor);
      const elegirTextoNomina = (...candidatos: Array<unknown>): string | null => {
        for (const c of candidatos) {
          if (typeof c === 'string' && c.trim() !== '') return c.trim();
        }
        return null;
      };
      const es_placeholder_autogenerado =
        ev.observaciones === 'Evaluación F-03 ministerial favorable por el pastor local.' &&
        campos_ev.convalidado !== true;
      const es_observado = ev.estado === EstadoEvaluacion.OBSERVADO;
      const es_borrador = ev.estado === EstadoEvaluacion.BORRADOR;
      const convalidado =
        es_observado ||
        es_borrador ||
        campos_ev.convalidado === false ||
        es_placeholder_autogenerado
          ? false
          : campos_ev.convalidado === true || ev.estado === EstadoEvaluacion.COMPLETADO;

      resultado.push({
        becario_id: b.id,
        supervisor_id: b.supervisor_id ?? b.supervisor?.id ?? null,
        nombre: nombre_becario,
        ci: b.ci || '—',
        evaluacion_id: ev.id,
        puntaje: ev.puntaje !== null && ev.puntaje !== undefined ? Number(ev.puntaje) : null,
        estado: es_observado
          ? EstadoEvaluacion.OBSERVADO
          : es_borrador
            ? EstadoEvaluacion.BORRADOR
            : convalidado
              ? 'completada'
              : 'en_revision',
        convalidado,
        observaciones: ev.observaciones || null,
        iglesia_nombre: elegirTextoNomina(
          ev_pastor?.iglesia_nombre,
          campos_ev.iglesia_nombre,
          iglesia_nombre,
        ),
        iglesia_direccion: elegirTextoNomina(
          ev_pastor?.iglesia_direccion,
          campos_ev.iglesia_direccion,
          iglesia_direccion,
        ),
        pastor_nombre: elegirTextoNomina(
          ev_pastor?.pastor_nombre,
          campos_ev.pastor_nombre,
          pastor_nombre,
        ),
        pastor_correo: elegirTextoNomina(
          ev_pastor?.pastor_correo,
          campos_ev.pastor_correo,
          pastor_correo,
        ),
        pastor_celular: elegirTextoNomina(
          ev_pastor?.pastor_celular,
          campos_ev.pastor_celular,
          pastor_celular,
        ),
        campos_formulario: this.normalizarCamposFormularioF03(ev_pastor?.campos_formulario),
        archivo_pdf: documento_firmado?.url || ev.archivo_pdf || null,
        documento_firmado,
        fecha_evaluacion: ev.fecha_evaluacion ? new Date(ev.fecha_evaluacion).toISOString() : null,
      });
    }

    return resultado;
  }

  async obtenerFormularioF03(evaluacion_id: number): Promise<EvaluacionPastor> {
    const detalle = await this.evaluacion_pastor_repo.findOne({
      where: { evaluacion_id },
      relations: { evaluacion: { becario: { usuario: true } } },
    });
    if (!detalle) {
      throw new NotFoundException(`Formulario F-03 para la evaluación con ID ${evaluacion_id} no encontrado`);
    }
    detalle.campos_formulario = this.normalizarCamposFormularioF03(detalle.campos_formulario);
    return detalle;
  }

  async obtenerSeguimiento(
    becario_id: number,
    periodo_id: number,
  ): Promise<ResultadoCalificacionTotal> {
    return this.calcularCalificacionTotal(becario_id, periodo_id);
  }

  async crearPeriodo(dto: CrearPeriodoEvaluacionDto): Promise<PeriodoEvaluacion> {
    const peso_academica = dto.peso_academica !== undefined ? Number(dto.peso_academica) : 20;
    const peso_liderazgo = dto.peso_liderazgo !== undefined ? Number(dto.peso_liderazgo) : 20;
    const peso_practicas = dto.peso_practicas !== undefined ? Number(dto.peso_practicas) : 20;
    const peso_mentor = dto.peso_mentor !== undefined ? Number(dto.peso_mentor) : 20;
    const peso_socioeconomica = dto.peso_socioeconomica !== undefined ? Number(dto.peso_socioeconomica) : 20;

    const suma = peso_academica + peso_liderazgo + peso_practicas + peso_mentor + peso_socioeconomica;
    if (Math.abs(suma - 100) > 0.01) {
      throw new BadRequestException(
        `La suma de los pesos porcentuales debe ser exactamente 100 (suma calculada: ${suma})`,
      );
    }

    const nuevo_periodo = this.periodo_repo.create({
      nombre: dto.nombre,
      fecha_inicio: new Date(dto.fecha_inicio),
      fecha_fin: new Date(dto.fecha_fin),
      peso_academica,
      peso_liderazgo,
      peso_practicas,
      peso_mentor,
      peso_socioeconomica,
      estado: EstadoPeriodo.ABIERTO,
    });

    return this.periodo_repo.save(nuevo_periodo);
  }

  async actualizarPeriodo(
    id: number,
    dto: ActualizarPeriodoEvaluacionDto,
  ): Promise<PeriodoEvaluacion> {
    const periodo = await this.periodo_repo.findOne({ where: { id } });
    if (!periodo) {
      throw new NotFoundException(`Periodo de evaluación con ID ${id} no encontrado`);
    }

    const peso_academica = dto.peso_academica !== undefined ? Number(dto.peso_academica) : Number(periodo.peso_academica ?? 20);
    const peso_liderazgo = dto.peso_liderazgo !== undefined ? Number(dto.peso_liderazgo) : Number(periodo.peso_liderazgo ?? 20);
    const peso_practicas = dto.peso_practicas !== undefined ? Number(dto.peso_practicas) : Number(periodo.peso_practicas ?? 20);
    const peso_mentor = dto.peso_mentor !== undefined ? Number(dto.peso_mentor) : Number(periodo.peso_mentor ?? 20);
    const peso_socioeconomica = dto.peso_socioeconomica !== undefined ? Number(dto.peso_socioeconomica) : Number(periodo.peso_socioeconomica ?? 20);

    const suma = peso_academica + peso_liderazgo + peso_practicas + peso_mentor + peso_socioeconomica;
    if (Math.abs(suma - 100) > 0.01) {
      throw new BadRequestException(
        `La suma de los pesos porcentuales debe ser exactamente 100 (suma calculada: ${suma})`,
      );
    }

    if (dto.nombre) periodo.nombre = dto.nombre;
    if (dto.fecha_inicio) periodo.fecha_inicio = new Date(dto.fecha_inicio);
    if (dto.fecha_fin) periodo.fecha_fin = new Date(dto.fecha_fin);
    periodo.peso_academica = peso_academica;
    periodo.peso_liderazgo = peso_liderazgo;
    periodo.peso_practicas = peso_practicas;
    periodo.peso_mentor = peso_mentor;
    periodo.peso_socioeconomica = peso_socioeconomica;

    return this.periodo_repo.save(periodo);
  }

  async cambiarEstadoPeriodo(id: number, estado: EstadoPeriodo): Promise<PeriodoEvaluacion> {
    const periodo = await this.periodo_repo.findOne({ where: { id } });
    if (!periodo) {
      throw new NotFoundException(`Periodo de evaluación con ID ${id} no encontrado`);
    }
    periodo.estado = estado;
    return this.periodo_repo.save(periodo);
  }

  async obtenerTodas(usuario?: Usuario, supervisor_id?: number): Promise<Evaluacion[]> {
    let evaluaciones = await this.evaluacion_repo.find({
      relations: {
        becario: { usuario: true, supervisor: true },
        modulo: true,
        periodo: true,
        evaluador: true,
        detalle_pastor: true,
      },
      order: { id: 'DESC' },
    });

    if (esRolMentor(usuario?.rol) || supervisor_id) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        supervisor_id ?? usuario?.id,
        this.usuario_repo,
      );
      if (ids_permitidos.size > 0) {
        evaluaciones = evaluaciones.filter((e) => ids_permitidos.has(e.becario_id));
      } else {
        const sup_id = supervisor_id ?? usuario?.id;
        evaluaciones = evaluaciones.filter((e) => e.becario?.supervisor_id === sup_id);
      }
    }

    return evaluaciones;
  }

  async obtenerPorId(id: number): Promise<Evaluacion> {
    const evaluacion = await this.evaluacion_repo.findOne({
      where: { id },
      relations: {
        becario: { usuario: true },
        modulo: true,
        periodo: true,
        evaluador: true,
        detalle_pastor: true,
      },
    });
    if (!evaluacion) {
      throw new NotFoundException(`Evaluación con ID ${id} no encontrada`);
    }
    return evaluacion;
  }

  async obtenerPorIdResiliente(id: number): Promise<Evaluacion> {
    const relaciones_pdf = {
      becario: { usuario: true, iglesia: true, supervisor: true },
      modulo: true,
      periodo: true,
      evaluador: true,
      detalle_pastor: true,
    };

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { id },
      relations: relaciones_pdf,
    });

    if (!evaluacion) {
      let becario_id_buscado = id;
      if (this.becario_repo) {
        const bec = await this.becario_repo.findOne({
          where: [{ id }, { usuario_id: id }],
        });
        if (bec) {
          becario_id_buscado = bec.id;
        }
      }

      evaluacion = await this.evaluacion_repo.findOne({
        where: { becario_id: becario_id_buscado, modulo_id: 1 },
        order: { id: 'DESC' },
        relations: relaciones_pdf,
      });

      if (!evaluacion) {
        evaluacion = await this.evaluacion_repo.findOne({
          where: { becario_id: becario_id_buscado },
          order: { id: 'DESC' },
          relations: relaciones_pdf,
        });
      }
    }

    if (!evaluacion) {
      evaluacion = await this.evaluacion_repo.findOne({
        where: { modulo_id: 1 },
        order: { id: 'ASC' },
        relations: relaciones_pdf,
      });
    }

    if (!evaluacion) {
      evaluacion = await this.evaluacion_repo.findOne({
        where: {},
        order: { id: 'ASC' },
        relations: relaciones_pdf,
      });
    }

    if (!evaluacion) {
      let becario: Becario | null = null;
      if (this.becario_repo) {
        becario = await this.becario_repo.findOne({
          where: [{ id }, { usuario_id: id }],
          relations: { usuario: true },
        });
      }

      evaluacion = {
        id: id || 0,
        becario_id: becario?.id || 0,
        becario: becario || ({ id: 0, usuario: { nombre: 'Sin registro' } } as any),
        modulo_id: 1,
        modulo: { id: 1, nombre: 'Liderazgo en la Iglesia (Formulario F-03)' } as any,
        periodo_id: 2,
        periodo: { id: 2, nombre: 'Gestión II-2026' } as any,
        evaluador: { nombre: 'Sin evaluador asignado', tipo: 'Supervisor' } as any,
        puntaje: 0,
        estado: EstadoEvaluacion.PENDIENTE,
        observaciones: 'Sin evaluación F-03 registrada en el sistema.',
        detalle_pastor: {
          campos_formulario: {},
        } as any,
      } as Evaluacion;
    }

    return evaluacion;
  }

  async obtenerPorBecario(becario_id: number): Promise<Evaluacion[]> {
    const becario_id_real = await this.resolverBecarioIdParaConsulta(becario_id);
    return this.evaluacion_repo.find({
      where: { becario_id: becario_id_real },
      relations: {
        modulo: true,
        periodo: true,
        evaluador: true,
        detalle_pastor: true,
      },
      order: { created_at: 'DESC' },
    });
  }

  async cambiarEstado(
    id: number,
    estado: EstadoEvaluacion,
    observaciones?: string,
  ): Promise<Evaluacion> {
    const evaluacion = await this.obtenerPorId(id);
    evaluacion.estado = estado;
    if (observaciones !== undefined) {
      evaluacion.observaciones = observaciones;
    }
    return this.evaluacion_repo.save(evaluacion);
  }

  async listarModulos(): Promise<ModuloEvaluacion[]> {
    const modulos = await this.modulo_repo.find({ order: { orden: 'ASC' } });
    if (modulos.length > 0) {
      return modulos;
    }

    const modulos_iniciales = [
      { orden: 1, nombre: 'Liderazgo en la Iglesia (Formulario F-03)', descripcion: 'Evaluación pastoral de compromiso, testimonio y liderazgo eclesial' },
      { orden: 2, nombre: 'Autoevaluación Académica', descripcion: 'Desempeño académico universitario y balance curricular' },
      { orden: 3, nombre: 'Evaluación del Mentor / Prácticas', descripcion: 'Desempeño en centro de prácticas o institución asignada' },
      { orden: 4, nombre: 'Evaluación Escuela de Líderes', descripcion: 'Participación y aprovechamiento en la Escuela de Líderes' },
      { orden: 5, nombre: 'Evaluación Socioeconómica', descripcion: 'Seguimiento de situación socioeconómica familiar' },
    ];
    for (const m of modulos_iniciales) {
      await this.modulo_repo.save(this.modulo_repo.create(m));
    }
    return this.modulo_repo.find({ order: { orden: 'ASC' } });
  }

  async listarPeriodos(): Promise<PeriodoEvaluacion[]> {
    const periodos = await this.periodo_repo.find({ order: { id: 'DESC' } });
    const visibles = periodos.filter((p) => !esPeriodoSemestreIOculto(p));
    if (visibles.length > 0) {
      return visibles;
    }

    const periodo_vigente = {
      nombre: 'Semestre II - 2026',
      fecha_inicio: new Date('2026-07-01'),
      fecha_fin: new Date('2026-12-31'),
      estado: EstadoPeriodo.ABIERTO,
    };
    await this.periodo_repo.save(this.periodo_repo.create(periodo_vigente));
    const periodos_actualizados = await this.periodo_repo.find({ order: { id: 'DESC' } });
    return periodos_actualizados.filter((p) => !esPeriodoSemestreIOculto(p));
  }

  async listarEvaluadores(): Promise<Evaluador[]> {
    return this.evaluador_repo.find({ order: { nombre: 'ASC' } });
  }

  async procesarReceptorAcademica(
    dto: ReceptorAcademicaDto,
    usuario?: Usuario,
  ): Promise<Evaluacion> {
    let becario_id_real = dto.becario_id;
    if (usuario?.rol === Rol.BECARIO) {
      if (this.becario_repo?.findOne) {
        const becario = await this.becario_repo.findOne({
          where: { usuario_id: usuario.id },
        });
        if (becario) {
          becario_id_real = becario.id;
        }
      }
      if (!becario_id_real) {
        becario_id_real = usuario.id;
      }
    } else if (becario_id_real) {
      becario_id_real = await this.resolverBecarioIdParaConsulta(becario_id_real);
    }

    if (!becario_id_real) {
      throw new BadRequestException(
        'No se pudo determinar el becario para registrar el promedio académico',
      );
    }

    const promedio = Number(Number(dto.promedio_academico).toFixed(2));

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.BECARIO } });
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: 'Autoevaluación Becario',
          tipo: TipoEvaluador.BECARIO,
          correo: 'becario@diaconia.bo',
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    const periodo_id_real = await this.resolverPeriodoIdReal(dto.periodo_id, true);

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: becario_id_real, periodo_id: periodo_id_real, modulo_id: 2 },
    });

    if (!this.puedeRegistrarNotasAcademicas(evaluacion)) {
      throw new ConflictException('El formulario ya fue enviado en este periodo');
    }

    const datos_previos = ((evaluacion?.datos_formulario || {}) as Record<string, any>);
    const materias_reprobadas =
      dto.materias_reprobadas !== undefined && dto.materias_reprobadas !== null
        ? Math.max(0, Math.floor(Number(dto.materias_reprobadas)))
        : Math.max(0, Math.floor(Number(datos_previos.materias_reprobadas ?? 0)));

    const puntaje_oficial_20 = this.calcularPuntajeAcademicoOficial20(
      promedio,
      materias_reprobadas,
    );
    const observaciones_calculadas =
      dto.observaciones ||
      (materias_reprobadas >= 2
        ? `Alerta académica: ${materias_reprobadas} materias reprobadas registradas (Promedio: ${promedio} pts). Puntaje oficial: 0/20 pts.`
        : materias_reprobadas === 1
          ? `Observación académica: 1 materia reprobada con promedio de ${promedio} pts. Puntaje oficial: ${puntaje_oficial_20}/20 pts.`
          : promedio >= 75
            ? `Meta académica contractual cumplida con promedio de ${promedio} puntos (${puntaje_oficial_20}/20 pts).`
            : `Alerta académica: El promedio registrado (${promedio}) se encuentra por debajo del estándar contractual de 75 puntos. Puntaje oficial: ${puntaje_oficial_20}/20 pts.`);

    const nuevos_datos_formulario = {
      ...datos_previos,
      promedio_academico: promedio,
      promedio_original:
        datos_previos.promedio_original !== undefined &&
        datos_previos.promedio_original !== null &&
        Number(datos_previos.promedio_original) > 0
          ? Number(datos_previos.promedio_original)
          : promedio,
      materias_reprobadas,
      puntaje_oficial_20,
      fecha_registro_promedio: new Date().toISOString(),
      ...(datos_previos.reapertura_por_observacion === true
        ? {
            reapertura_por_observacion: false,
            promedio_actualizado_en_observacion: true,
          }
        : {}),
    };

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id: becario_id_real,
        periodo_id: periodo_id_real,
        modulo_id: 2,
        evaluador_id,
        puntaje: puntaje_oficial_20,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        observaciones: observaciones_calculadas,
        promedio_academico: promedio,
        archivo_record_academico: dto.archivo_record_academico || null,
        archivo_historial_academico: dto.archivo_historial_academico || null,
        datos_formulario: nuevos_datos_formulario,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.puntaje = puntaje_oficial_20;
      evaluacion.estado = EstadoEvaluacion.EN_REVISION_ADMINISTRACION;
      evaluacion.observaciones = observaciones_calculadas;
      evaluacion.promedio_academico = promedio;
      if (dto.archivo_record_academico !== undefined) {
        evaluacion.archivo_record_academico = dto.archivo_record_academico || null;
      }
      if (dto.archivo_historial_academico !== undefined) {
        evaluacion.archivo_historial_academico = dto.archivo_historial_academico || null;
      }
      evaluacion.datos_formulario = nuevos_datos_formulario;
      evaluacion.fecha_evaluacion = new Date();
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'academica_promedio_registrado',
      modulo_id: 2,
      becario_id: becario_id_real,
      evaluacion_id: guardada.id,
      promedio_academico: promedio,
      materias_reprobadas,
      puntaje: puntaje_oficial_20,
      estado: guardada.estado,
    });

    return guardada;
  }

  async registrarNotasEstudiante(dto: GuardarNotasEstudianteDto, usuario?: Usuario): Promise<Evaluacion> {
    const becario = await this.becario_repo?.findOne({
      where: { id: dto.becario_id },
      relations: { supervisor: true },
    });

    if (!becario && this.becario_repo) {
      throw new NotFoundException(`No se encontró el becario con ID ${dto.becario_id}`);
    }

    const periodo_id_real = await this.resolverPeriodoIdReal(dto.periodo_id, true);

    const evaluacion_existente_mod2 = await this.evaluacion_repo.findOne({
      where: { becario_id: dto.becario_id, periodo_id: periodo_id_real, modulo_id: 2 },
    });
    if (!this.puedeRegistrarNotasAcademicas(evaluacion_existente_mod2)) {
      throw new ConflictException('El formulario ya fue enviado en este periodo');
    }

    if (this.documento_semestral_repo) {
      await this.documento_semestral_repo.delete({
        becario_id: dto.becario_id,
        periodo_id: periodo_id_real,
        tipo_documento: TipoDocumentoSemestral.KARDEX,
      });
      await this.documento_semestral_repo.save(
        this.documento_semestral_repo.create({
          becario_id: dto.becario_id,
          periodo_id: periodo_id_real,
          tipo_documento: TipoDocumentoSemestral.KARDEX,
          url_archivo: dto.archivo_kardex_url,
          nombre_archivo: dto.nombre_archivo_kardex,
          tamano_archivo: dto.tamano_archivo_kardex || null,
          estado: EstadoDocumentoSemestral.EN_REVISION,
        }),
      );

      await this.documento_semestral_repo.delete({
        becario_id: dto.becario_id,
        periodo_id: periodo_id_real,
        tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
      });
      await this.documento_semestral_repo.save(
        this.documento_semestral_repo.create({
          becario_id: dto.becario_id,
          periodo_id: periodo_id_real,
          tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
          url_archivo: dto.archivo_programacion_url,
          nombre_archivo: dto.nombre_archivo_programacion,
          tamano_archivo: dto.tamano_archivo_programacion || null,
          estado: EstadoDocumentoSemestral.EN_REVISION,
        }),
      );

      if (dto.archivo_carnet_url && dto.nombre_archivo_carnet) {
        await this.documento_semestral_repo.delete({
          becario_id: dto.becario_id,
          periodo_id: periodo_id_real,
          tipo_documento: TipoDocumentoSemestral.CARNET_IDENTIDAD,
        });
        await this.documento_semestral_repo.save(
          this.documento_semestral_repo.create({
            becario_id: dto.becario_id,
            periodo_id: periodo_id_real,
            tipo_documento: TipoDocumentoSemestral.CARNET_IDENTIDAD,
            url_archivo: dto.archivo_carnet_url,
            nombre_archivo: dto.nombre_archivo_carnet,
            tamano_archivo: dto.tamano_archivo_carnet || null,
            estado: EstadoDocumentoSemestral.EN_REVISION,
          }),
        );

        if (becario && this.becario_repo) {
          becario.url_carnet = dto.archivo_carnet_url;
          await this.becario_repo.save(becario);
        }
      }

      if (becario && this.becario_repo) {
        becario.url_kardex = dto.archivo_kardex_url;
        await this.becario_repo.save(becario);
      }
    }

    const suma_notas = dto.materias.reduce((acc, m) => acc + Number(m.nota || 0), 0);
    const promedio = dto.materias.length > 0 ? Number((suma_notas / dto.materias.length).toFixed(2)) : 0;
    const materias_reprobadas = dto.materias.filter((m) => Number(m.nota || 0) < 51).length;
    const puntaje = this.calcularPuntajeAcademicoOficial20(promedio, materias_reprobadas);

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.BECARIO } });
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: 'Autoevaluación Becario',
          tipo: TipoEvaluador.BECARIO,
          correo: 'becario@diaconia.bo',
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: dto.becario_id, periodo_id: periodo_id_real, modulo_id: 2 },
    });

    if (!this.puedeRegistrarNotasAcademicas(evaluacion)) {
      throw new ConflictException('El formulario ya fue enviado en este periodo');
    }

    const datos_previos_notas = ((evaluacion?.datos_formulario || {}) as Record<string, any>);
    const datos_formulario = {
      ...datos_previos_notas,
      materias: dto.materias.map((m, idx) => ({
        id: m.id || idx + 1,
        nombre: m.nombre,
        sigla: m.sigla || '',
        nota: Number(m.nota),
        estado: Number(m.nota) >= 51 ? 'aprobado' : 'reprobado',
        editado_por_supervisor: false,
        nota_original_estudiante: Number(m.nota),
      })),
      promedio_calculado: promedio,
      promedio_academico: promedio,
      promedio_original:
        datos_previos_notas.promedio_original !== undefined &&
        datos_previos_notas.promedio_original !== null &&
        Number(datos_previos_notas.promedio_original) > 0
          ? Number(datos_previos_notas.promedio_original)
          : promedio,
      materias_reprobadas,
      puntaje_oficial_20: puntaje,
      documentos: {
        ...(datos_previos_notas.documentos || {}),
        kardex_url: dto.archivo_kardex_url,
        kardex_nombre: dto.nombre_archivo_kardex,
        tamano_kardex: dto.tamano_archivo_kardex || null,
        programacion_url: dto.archivo_programacion_url,
        programacion_nombre: dto.nombre_archivo_programacion,
        tamano_programacion: dto.tamano_archivo_programacion || null,
        carnet_renovado_url: dto.archivo_carnet_url || null,
        carnet_renovado_nombre: dto.nombre_archivo_carnet || null,
      },
      observaciones_estudiante: dto.observaciones || '',
      fecha_envio_estudiante: new Date().toISOString(),
      ...(datos_previos_notas.reapertura_por_observacion === true
        ? {
            reapertura_por_observacion: false,
            promedio_actualizado_en_observacion: true,
          }
        : {}),
    };

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id: dto.becario_id,
        periodo_id: periodo_id_real,
        modulo_id: 2,
        evaluador_id,
        puntaje,
        estado: EstadoEvaluacion.EN_REVISION_SUPERVISOR,
        observaciones: dto.observaciones || `Notas declaradas por el estudiante (${promedio} pts). En espera de pre-evaluación del supervisor.`,
        promedio_academico: promedio,
        archivo_record_academico: dto.archivo_kardex_url,
        archivo_historial_academico: dto.archivo_programacion_url,
        datos_formulario,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.puntaje = puntaje;
      evaluacion.estado = EstadoEvaluacion.EN_REVISION_SUPERVISOR;
      evaluacion.observaciones = dto.observaciones || `Notas declaradas por el estudiante (${promedio} pts). En espera de pre-evaluación del supervisor.`;
      evaluacion.promedio_academico = promedio;
      evaluacion.archivo_record_academico = dto.archivo_kardex_url;
      evaluacion.archivo_historial_academico = dto.archivo_programacion_url;
      evaluacion.datos_formulario = datos_formulario;
      evaluacion.fecha_evaluacion = new Date();
    }

    const evaluacion_guardada = await this.evaluacion_repo.save(evaluacion);

    if (becario?.supervisor_id && this.notificaciones_servicio) {
      try {
        await this.notificaciones_servicio.crear({
          usuario_id: becario.supervisor_id,
          tipo: 'evaluacion_pendiente',
          mensaje: `El becario ${becario.nombre || 'estudiante'} ha presentado sus calificaciones y documentos semestrales para su pre-evaluación.`,
        });
      } catch (e) {
        // Envio no bloqueante
      }
    }

    return evaluacion_guardada;
  }

  async preEvaluarSupervisor(evaluacion_id: number, dto: PreEvaluarSupervisorDto, supervisor_usuario?: Usuario): Promise<Evaluacion> {
    const evaluacion = await this.evaluacion_repo.findOne({
      where: { id: evaluacion_id },
      relations: { becario: true },
    });

    if (!evaluacion) {
      throw new NotFoundException(`No se encontró la evaluación con ID ${evaluacion_id}`);
    }

    if (dto.accion === AccionPreEvaluacion.OBSERVAR) {
      evaluacion.estado = EstadoEvaluacion.OBSERVADO;
      evaluacion.observaciones = dto.observaciones_supervisor || 'Evaluación académica observada por el supervisor.';
      const form_actual = (evaluacion.datos_formulario as Record<string, any>) || {};
      evaluacion.datos_formulario = {
        ...form_actual,
        pre_evaluacion: {
          supervisor_id: supervisor_usuario?.id ?? null,
          supervisor_nombre: supervisor_usuario?.nombre ?? 'Supervisor',
          fecha_pre_evaluacion: new Date().toISOString(),
          observaciones: dto.observaciones_supervisor || '',
          resultado: 'observado',
        },
      };
      return this.evaluacion_repo.save(evaluacion);
    }

    const suma_notas = dto.materias.reduce((acc, m) => acc + Number(m.nota || 0), 0);
    const promedio = dto.materias.length > 0 ? Number((suma_notas / dto.materias.length).toFixed(2)) : 0;
    const puntaje = promedio >= 75 ? Math.min(Math.round(promedio), 100) : Math.round((promedio / 75) * 100);

    const form_actual = (evaluacion.datos_formulario as Record<string, any>) || {};
    evaluacion.datos_formulario = {
      ...form_actual,
      materias: dto.materias.map((m, idx) => ({
        id: m.id || idx + 1,
        nombre: m.nombre,
        sigla: m.sigla || '',
        nota: Number(m.nota),
        estado: Number(m.nota) >= 51 ? 'aprobado' : 'reprobado',
        editado_por_supervisor: Boolean(m.editado_por_supervisor),
        nota_original_estudiante: m.nota_original_estudiante !== undefined ? Number(m.nota_original_estudiante) : Number(m.nota),
      })),
      promedio_calculado: promedio,
      pre_evaluacion: {
        supervisor_id: supervisor_usuario?.id ?? null,
        supervisor_nombre: supervisor_usuario?.nombre ?? 'Mentor',
        fecha_pre_evaluacion: new Date().toISOString(),
        observaciones: dto.observaciones_supervisor || '',
        resultado: 'aprobado',
      },
    };

    evaluacion.promedio_academico = promedio;
    evaluacion.puntaje = puntaje;
    evaluacion.estado = EstadoEvaluacion.PRE_EVALUADO;
    evaluacion.observaciones = dto.observaciones_supervisor || `Pre-evaluación completada por mentor. Promedio: ${promedio} pts. Enviado a Administración.`;

    const guardada = await this.evaluacion_repo.save(evaluacion);
    Object.assign(guardada, {
      record_academico: guardada.archivo_record_academico,
      historial_academico: guardada.archivo_historial_academico,
    });

    if (evaluacion.becario?.usuario_id && this.notificaciones_servicio) {
      try {
        await this.notificaciones_servicio.crear({
          usuario_id: evaluacion.becario.usuario_id,
          tipo: 'evaluacion_pendiente',
          mensaje: `Tu mentor ha revisado y remitido tus notas (Promedio: ${promedio} pts) a Administración.`,
        });
      } catch (e) {
        // Envio no bloqueante
      }
    }

    return guardada;
  }

  async convalidarEvaluacionAcademica(evaluacion_id: number, dto: ConvalidarAdministracionDto, admin_usuario?: Usuario): Promise<Evaluacion> {
    const evaluacion = await this.evaluacion_repo.findOne({
      where: { id: evaluacion_id },
      relations: { becario: true },
    });

    if (!evaluacion) {
      throw new NotFoundException(`No se encontró la evaluación con ID ${evaluacion_id}`);
    }

    const accion = dto.accion ?? AccionConvalidacion.CONVALIDAR;
    const observaciones_admin = dto.observaciones_administracion ?? dto.observaciones;
    const form_actual = (evaluacion.datos_formulario as Record<string, any>) || {};

    if (accion === AccionConvalidacion.OBSERVAR) {
      const motivo_observacion =
        observaciones_admin ||
        'Evaluación académica observada por Administración. Por favor verifica tus documentos y promedio.';
      evaluacion.estado = EstadoEvaluacion.OBSERVADO;
      evaluacion.observaciones = motivo_observacion;
      evaluacion.datos_formulario = {
        ...form_actual,
        observaciones_administracion: motivo_observacion,
        reapertura_por_observacion: true,
        documentos_resubidos_en_observacion: {},
        promedio_actualizado_en_observacion: false,
        observacion_administracion: {
          admin_id: admin_usuario?.id ?? null,
          admin_nombre: admin_usuario?.nombre ?? 'Administración Central',
          fecha_observacion: new Date().toISOString(),
          observaciones: motivo_observacion,
        },
      };

      if (this.documento_semestral_repo && evaluacion.becario_id && evaluacion.periodo_id) {
        await this.documento_semestral_repo.update(
          { becario_id: evaluacion.becario_id, periodo_id: evaluacion.periodo_id },
          { estado: EstadoDocumentoSemestral.OBSERVADO, observacion: motivo_observacion },
        );
      }

      const observada = await this.evaluacion_repo.save(evaluacion);
      Object.assign(observada, {
        record_academico: observada.archivo_record_academico,
        historial_academico: observada.archivo_historial_academico,
      });

      if (evaluacion.becario?.usuario_id && this.notificaciones_servicio) {
        try {
          await this.notificaciones_servicio.crear({
            usuario_id: evaluacion.becario.usuario_id,
            tipo: 'evaluacion_observada',
            mensaje: `Tu evaluación académica fue observada por Administración: ${motivo_observacion}`,
          });
        } catch {
          // Envío no bloqueante
        }
      }

      this.tiempo_real_gateway?.notificarEvaluacion({
        accion: 'academica_observada',
        modulo_id: 2,
        becario_id: evaluacion.becario_id,
        evaluacion_id: evaluacion.id,
        estado: EstadoEvaluacion.OBSERVADO,
        observaciones: motivo_observacion,
      });

      return observada;
    }

    const promedio_previo =
      evaluacion.promedio_academico !== null && evaluacion.promedio_academico !== undefined
        ? Number(evaluacion.promedio_academico)
        : Number(form_actual.promedio_academico ?? 0);

    const tiene_promedio_dto =
      dto.promedio_academico !== undefined && dto.promedio_academico !== null;
    const tiene_reprobadas_dto =
      dto.materias_reprobadas !== undefined && dto.materias_reprobadas !== null;
    const hubo_edicion_administracion =
      Boolean(form_actual.hubo_edicion_administracion) ||
      tiene_promedio_dto ||
      tiene_reprobadas_dto;

    const promedio_final = tiene_promedio_dto
      ? Number(Number(dto.promedio_academico).toFixed(2))
      : promedio_previo;
    const materias_reprobadas_final = tiene_reprobadas_dto
      ? Math.max(0, Math.floor(Number(dto.materias_reprobadas)))
      : Math.max(0, Math.floor(Number(form_actual.materias_reprobadas ?? 0)));

    if (tiene_promedio_dto) {
      evaluacion.promedio_academico = promedio_final;
    }

    const puntaje_oficial_20 = this.calcularPuntajeAcademicoOficial20(
      promedio_final,
      materias_reprobadas_final,
    );

    if (
      tiene_promedio_dto ||
      tiene_reprobadas_dto ||
      evaluacion.puntaje === null ||
      evaluacion.puntaje === undefined ||
      Number(evaluacion.puntaje) <= 0 ||
      Number(evaluacion.puntaje) > 20
    ) {
      evaluacion.puntaje = puntaje_oficial_20;
    }

    evaluacion.estado = EstadoEvaluacion.COMPLETADO;
    evaluacion.datos_formulario = {
      ...form_actual,
      promedio_academico: promedio_final,
      promedio_original:
        form_actual.promedio_original !== undefined && form_actual.promedio_original !== null
          ? Number(form_actual.promedio_original)
          : promedio_previo,
      materias_reprobadas: materias_reprobadas_final,
      puntaje_oficial_20: Number(evaluacion.puntaje ?? puntaje_oficial_20),
      hubo_edicion_administracion,
      reapertura_por_observacion: false,
      convalidacion_administracion: {
        admin_id: admin_usuario?.id ?? null,
        admin_nombre: admin_usuario?.nombre ?? 'Administración Central',
        fecha_convalidacion: new Date().toISOString(),
        observaciones: observaciones_admin || 'Calificaciones y documentos convalidados oficialmente.',
        promedio_academico: promedio_final,
        materias_reprobadas: materias_reprobadas_final,
        puntaje_oficial_20: Number(evaluacion.puntaje ?? puntaje_oficial_20),
      },
    };

    if (observaciones_admin) {
      evaluacion.observaciones = observaciones_admin;
    }

    if (this.documento_semestral_repo && evaluacion.becario_id && evaluacion.periodo_id) {
      await this.documento_semestral_repo.update(
        { becario_id: evaluacion.becario_id, periodo_id: evaluacion.periodo_id },
        { estado: EstadoDocumentoSemestral.CONVALIDADO },
      );
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);
    Object.assign(guardada, {
      record_academico: guardada.archivo_record_academico,
      historial_academico: guardada.archivo_historial_academico,
      materias_reprobadas: materias_reprobadas_final,
      puntaje_oficial_20: Number(guardada.puntaje ?? puntaje_oficial_20),
    });

    if (evaluacion.becario?.usuario_id && this.notificaciones_servicio) {
      try {
        await this.notificaciones_servicio.crear({
          usuario_id: evaluacion.becario.usuario_id,
          tipo: 'evaluacion_pendiente',
          mensaje: `Administración ha convalidado tu récord semestral con promedio de ${promedio_final} pts (${guardada.puntaje}/20 pts).`,
        });
      } catch {
        // Envío no bloqueante
      }
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'academica_convalidada',
      modulo_id: 2,
      becario_id: evaluacion.becario_id,
      evaluacion_id: evaluacion.id,
      promedio_academico: promedio_final,
      materias_reprobadas: materias_reprobadas_final,
      puntaje: guardada.puntaje,
      estado: EstadoEvaluacion.COMPLETADO,
    });

    return guardada;
  }

  private seleccionarUrlAcademicaPrioritaria(
    candidatas: Array<string | null | undefined>,
  ): string | null {
    const validas = candidatas
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);
    if (validas.length === 0) return null;

    const url_remota = validas.find((u) => /^https?:\/\//i.test(u));
    return url_remota || validas[0];
  }

  private extraerNombreArchivoDesdeUrl(
    url?: string | null,
    respaldo = 'documento.pdf',
  ): string {
    if (!url || !url.trim()) return '';
    try {
      const sin_query = url.split('?')[0].split('#')[0];
      const segmento = sin_query.split('/').pop() || '';
      const decodificado = segmento ? decodeURIComponent(segmento).trim() : '';
      return decodificado || respaldo;
    } catch {
      return respaldo;
    }
  }

  private async enriquecerEvaluacionesAcademicasBandeja(
    lista: Evaluacion[],
  ): Promise<Evaluacion[]> {
    if (!Array.isArray(lista) || lista.length === 0) {
      return [];
    }

    const becario_ids = Array.from(
      new Set(
        lista
          .map((ev) => Number(ev.becario_id || ev.becario?.id || 0))
          .filter((id) => Number.isFinite(id) && id > 0),
      ),
    );

    const mapa_docs_por_becario_periodo = new Map<
      string,
      DocumentoSemestralBecario[]
    >();

    if (
      becario_ids.length > 0 &&
      this.documento_semestral_repo &&
      typeof this.documento_semestral_repo.find === 'function'
    ) {
      const docs = await this.documento_semestral_repo.find({
        where: { becario_id: In(becario_ids) },
        order: { created_at: 'DESC' },
      });
      for (const doc of docs || []) {
        const clave = `${doc.becario_id}|${doc.periodo_id}`;
        const existentes = mapa_docs_por_becario_periodo.get(clave) || [];
        existentes.push(doc);
        mapa_docs_por_becario_periodo.set(clave, existentes);
      }
    }

    const supervisor_ids_faltantes = Array.from(
      new Set(
        lista
          .filter(
            (ev) =>
              ev.becario?.supervisor_id &&
              (!ev.becario.supervisor || !ev.becario.supervisor.nombre),
          )
          .map((ev) => Number(ev.becario.supervisor_id))
          .filter((id) => Number.isFinite(id) && id > 0),
      ),
    );

    const mapa_supervisores = new Map<number, Usuario>();
    if (
      supervisor_ids_faltantes.length > 0 &&
      this.usuario_repo &&
      typeof this.usuario_repo.find === 'function'
    ) {
      const supervisores = await this.usuario_repo.find({
        where: { id: In(supervisor_ids_faltantes) },
      });
      for (const sup of supervisores || []) {
        mapa_supervisores.set(Number(sup.id), sup);
      }
    }

    return lista.map((ev) => {
      const datos_form = ((ev.datos_formulario || {}) as Record<string, any>);
      const becario_id = Number(ev.becario_id || ev.becario?.id || 0);
      const periodo_id = Number(ev.periodo_id || ev.periodo?.id || 0);
      const docs_periodo =
        mapa_docs_por_becario_periodo.get(`${becario_id}|${periodo_id}`) || [];

      if (
        ev.becario?.supervisor_id &&
        (!ev.becario.supervisor || !ev.becario.supervisor.nombre)
      ) {
        const sup_encontrado = mapa_supervisores.get(Number(ev.becario.supervisor_id));
        if (sup_encontrado) {
          ev.becario.supervisor = sup_encontrado;
        }
      }

      const doc_kardex = docs_periodo.find(
        (d) => d.tipo_documento === TipoDocumentoSemestral.KARDEX,
      );
      const doc_historial = docs_periodo.find(
        (d) => d.tipo_documento === TipoDocumentoSemestral.PROGRAMACION_NUEVA,
      );

      const url_record = this.seleccionarUrlAcademicaPrioritaria([
        ev.archivo_record_academico,
        datos_form.documentos?.record_academico?.url,
        datos_form.record_academico?.url,
        datos_form.archivo_record_academico,
        doc_kardex?.url_archivo,
      ]);

      const url_historial = this.seleccionarUrlAcademicaPrioritaria([
        ev.archivo_historial_academico,
        datos_form.documentos?.historial_academico?.url,
        datos_form.historial_academico?.url,
        datos_form.archivo_historial_academico,
        doc_historial?.url_archivo,
      ]);

      const nombre_record = url_record
        ? String(
            datos_form.record_academico_nombre ||
              datos_form.documentos?.record_academico?.nombre ||
              datos_form.record_academico?.nombre ||
              doc_kardex?.nombre_archivo ||
              this.extraerNombreArchivoDesdeUrl(url_record, 'Record_Academico.pdf'),
          ).trim()
        : '';

      const nombre_historial = url_historial
        ? String(
            datos_form.historial_academico_nombre ||
              datos_form.documentos?.historial_academico?.nombre ||
              datos_form.historial_academico?.nombre ||
              doc_historial?.nombre_archivo ||
              this.extraerNombreArchivoDesdeUrl(url_historial, 'Historial_Academico.pdf'),
          ).trim()
        : '';

      const nombre_becario = String(
        ev.becario?.usuario?.nombre ||
          ev.becario?.nombre ||
          datos_form.nombre_becario ||
          '',
      ).trim();

      const esNombreMentorValido = (valor?: unknown): boolean => {
        if (typeof valor !== 'string') return false;
        const limpio = valor.trim().toLowerCase();
        return (
          limpio.length > 0 &&
          limpio !== 'envío directo' &&
          limpio !== 'envio directo' &&
          limpio !== 'sin mentor asignado'
        );
      };

      const supervisor_nombre_real = String(
        (esNombreMentorValido(ev.becario?.supervisor?.nombre)
          ? ev.becario?.supervisor?.nombre
          : '') ||
          (esNombreMentorValido(datos_form.supervisor_nombre)
            ? datos_form.supervisor_nombre
            : '') ||
          (esNombreMentorValido(datos_form.pre_evaluacion?.supervisor_nombre)
            ? datos_form.pre_evaluacion.supervisor_nombre
            : ''),
      ).trim();

      const supervisor_nombre = supervisor_nombre_real || 'Sin mentor asignado';
      const supervisor_id_resuelto =
        ev.becario?.supervisor?.id ?? ev.becario?.supervisor_id ?? null;

      if (ev.becario) {
        const becario_mut = ev.becario as Becario & { nombre_completo?: string };
        if (nombre_becario && !becario_mut.nombre_completo) {
          becario_mut.nombre_completo = nombre_becario;
        }
        if (supervisor_nombre_real && (!ev.becario.supervisor || !ev.becario.supervisor.nombre)) {
          ev.becario.supervisor = {
            ...(ev.becario.supervisor || {}),
            id: supervisor_id_resuelto as any,
            nombre: supervisor_nombre_real,
          } as Usuario;
        }
      }

      const materias_reprobadas = Math.max(
        0,
        Math.floor(Number(datos_form.materias_reprobadas ?? 0)),
      );
      const promedio_actual =
        ev.promedio_academico !== null && ev.promedio_academico !== undefined
          ? Number(ev.promedio_academico)
          : Number(datos_form.promedio_academico ?? 0);
      const puntaje_oficial_20 =
        datos_form.puntaje_oficial_20 !== undefined &&
        datos_form.puntaje_oficial_20 !== null
          ? Number(datos_form.puntaje_oficial_20)
          : this.calcularPuntajeAcademicoOficial20(promedio_actual, materias_reprobadas);

      ev.archivo_record_academico = url_record;
      ev.archivo_historial_academico = url_historial;
      ev.datos_formulario = {
        ...datos_form,
        ...(nombre_becario ? { nombre_becario } : {}),
        supervisor_nombre,
        materias_reprobadas,
        puntaje_oficial_20,
        archivo_record_academico: url_record,
        archivo_historial_academico: url_historial,
        record_academico_nombre: nombre_record,
        historial_academico_nombre: nombre_historial,
        kardex_id: doc_kardex?.id ?? null,
        programacion_id: doc_historial?.id ?? null,
      };

      return Object.assign(ev, {
        supervisor_id: supervisor_id_resuelto,
        supervisor_nombre,
        materias_reprobadas,
        puntaje_oficial_20,
        kardex_id: doc_kardex?.id ?? null,
        programacion_id: doc_historial?.id ?? null,
        record_academico_documento_id: doc_kardex?.id ?? null,
        historial_academico_documento_id: doc_historial?.id ?? null,
        documentos: docs_periodo.map((d) => ({
          id: d.id,
          tipo_documento: d.tipo_documento,
          url_archivo: d.url_archivo,
          nombre_archivo: d.nombre_archivo,
          tamano_archivo: d.tamano_archivo ?? null,
          estado: d.estado,
          created_at: d.created_at,
        })),
        record_academico: url_record,
        historial_academico: url_historial,
        record_academico_nombre: nombre_record,
        historial_academico_nombre: nombre_historial,
        tiene_record_academico: Boolean(url_record),
        tiene_historial_academico: Boolean(url_historial),
        tiene_documentos_recibidos: Boolean(url_record || url_historial),
        documentos_completos: Boolean(url_record && url_historial),
      });
    });
  }

  async obtenerEvaluacionAcademicaBecario(becario_id: number, periodo_id: number) {
    const becario_id_real = await this.resolverBecarioIdParaConsulta(becario_id);
    const periodo_id_real = await this.resolverPeriodoIdReal(periodo_id);

    const evaluacion_encontrada = await this.evaluacion_repo.findOne({
      where: { becario_id: becario_id_real, periodo_id: periodo_id_real, modulo_id: 2 },
      relations: { becario: { supervisor: true, usuario: true }, periodo: true },
    });

    let documentos: DocumentoSemestralBecario[] = [];
    if (this.documento_semestral_repo) {
      documentos = await this.documento_semestral_repo.find({
        where: { becario_id: becario_id_real, periodo_id: periodo_id_real },
        order: { created_at: 'ASC' },
      });
    }

    const evaluacion = evaluacion_encontrada
      ? (await this.enriquecerEvaluacionesAcademicasBandeja([evaluacion_encontrada]))[0]
      : null;

    return {
      becario_id: becario_id_real,
      periodo_id: periodo_id_real,
      evaluacion,
      documentos,
    };
  }

  async obtenerPendientesSupervisor(
    supervisor_usuario_id: number,
    periodo_id?: number,
    usuario?: Usuario,
  ) {
    let becarios =
      (await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        supervisor_usuario_id,
        this.usuario_repo,
      )) || [];

    if (becarios.length === 0 && this.becario_repo?.find) {
      becarios =
        (await this.becario_repo.find({
          where: { supervisor_id: supervisor_usuario_id },
        })) || [];
    }

    if (becarios.length === 0) return [];

    const becario_ids = becarios.map((b) => b.id);
    const query = this.evaluacion_repo
      .createQueryBuilder('evaluacion')
      .leftJoinAndSelect('evaluacion.becario', 'becario')
      .leftJoinAndSelect('becario.usuario', 'usuario_becario')
      .leftJoinAndSelect('becario.supervisor', 'supervisor_becario')
      .leftJoinAndSelect('evaluacion.periodo', 'periodo')
      .where('evaluacion.becario_id IN (:...becario_ids)', { becario_ids })
      .andWhere('evaluacion.modulo_id = 2');

    let periodo_objetivo_id = periodo_id;
    if (!periodo_objetivo_id) {
      const periodo_abierto = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_abierto?.id) {
        periodo_objetivo_id = periodo_abierto.id;
      }
    }

    if (periodo_objetivo_id) {
      query.andWhere('evaluacion.periodo_id = :periodo_id', {
        periodo_id: periodo_objetivo_id,
      });
    }

    const lista = await query.orderBy('evaluacion.created_at', 'DESC').getMany();
    const lista_filtrada =
      periodo_id === 1
        ? lista
        : lista.filter(
            (ev) =>
              !esPeriodoSemestreIOculto(
                ev.periodo || (ev.periodo_id ? { id: ev.periodo_id } : null),
              ),
          );

    return this.enriquecerEvaluacionesAcademicasBandeja(lista_filtrada);
  }

  async obtenerPendientesAdministracion(periodo_id?: number, usuario?: Usuario) {
    if (esRolMentor(usuario?.rol) && usuario?.id) {
      return this.obtenerPendientesSupervisor(usuario.id, periodo_id, usuario);
    }
    const query = this.evaluacion_repo
      .createQueryBuilder('evaluacion')
      .leftJoinAndSelect('evaluacion.becario', 'becario')
      .leftJoinAndSelect('becario.usuario', 'usuario_becario')
      .leftJoinAndSelect('becario.supervisor', 'supervisor_becario')
      .leftJoinAndSelect('evaluacion.periodo', 'periodo')
      .where('evaluacion.modulo_id = 2')
      .andWhere('evaluacion.estado IN (:...estados)', {
        estados: [
          EstadoEvaluacion.PENDIENTE,
          EstadoEvaluacion.EN_REVISION_SUPERVISOR,
          EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
          EstadoEvaluacion.PRE_EVALUADO,
          EstadoEvaluacion.COMPLETADO,
          EstadoEvaluacion.OBSERVADO,
        ],
      });

    let periodo_objetivo_id = periodo_id;
    if (!periodo_objetivo_id) {
      const periodo_abierto = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_abierto?.id) {
        periodo_objetivo_id = periodo_abierto.id;
      }
    }

    if (periodo_objetivo_id) {
      query.andWhere('evaluacion.periodo_id = :periodo_id', {
        periodo_id: periodo_objetivo_id,
      });
    }

    const lista = await query.orderBy('evaluacion.created_at', 'DESC').getMany();
    const lista_filtrada =
      periodo_id === 1
        ? lista
        : lista.filter(
            (ev) =>
              !esPeriodoSemestreIOculto(
                ev.periodo || (ev.periodo_id ? { id: ev.periodo_id } : null),
              ),
          );

    return this.enriquecerEvaluacionesAcademicasBandeja(lista_filtrada);
  }

  async obtenerResumenDocumentosAcademicos(
    periodo_id?: number,
    usuario?: Usuario,
  ) {
    const registros = await this.obtenerPendientesAdministracion(
      periodo_id,
      usuario,
    );

    const becarios_con_documentos = new Set<number>();
    const becarios_completos = new Set<number>();
    const becarios_con_record = new Set<number>();
    const becarios_con_historial = new Set<number>();

    for (const ev of registros) {
      const b_id = Number(ev.becario_id || ev.becario?.id || ev.id);
      const tiene_rec = Boolean(ev.archivo_record_academico);
      const tiene_hist = Boolean(ev.archivo_historial_academico);
      if (tiene_rec) becarios_con_record.add(b_id);
      if (tiene_hist) becarios_con_historial.add(b_id);
      if (tiene_rec || tiene_hist) becarios_con_documentos.add(b_id);
      if (tiene_rec && tiene_hist) becarios_completos.add(b_id);
    }

    let total_becarios = 0;
    if (esRolMentor(usuario?.rol) && usuario?.id) {
      const designados =
        (await obtenerBecariosDesignadosMentor(
          this.becario_repo,
          usuario,
          usuario.id,
          this.usuario_repo,
        )) || [];
      total_becarios = designados.length;
    } else if (this.becario_repo && typeof this.becario_repo.count === 'function') {
      total_becarios = await this.becario_repo.count();
    } else if (this.becario_repo && typeof this.becario_repo.find === 'function') {
      const todos = await this.becario_repo.find();
      total_becarios = Array.isArray(todos) ? todos.length : 0;
    }

    const periodo_abierto = periodo_id
      ? await this.periodo_repo?.findOne?.({ where: { id: periodo_id } })
      : await this.obtenerPeriodoAbiertoVigente();

    return {
      periodo_id: periodo_abierto?.id ?? periodo_id ?? 2,
      periodo_nombre: periodo_abierto?.nombre ?? 'Semestre II - 2026',
      total_becarios,
      documentos_recibidos: becarios_con_documentos.size,
      expedientes_completos: becarios_completos.size,
      expedientes_con_record: becarios_con_record.size,
      expedientes_con_historial: becarios_con_historial.size,
      pendientes_convalidacion: registros.filter(
        (r) =>
          r.estado === EstadoEvaluacion.EN_REVISION_ADMINISTRACION ||
          r.estado === EstadoEvaluacion.EN_REVISION_SUPERVISOR ||
          r.estado === EstadoEvaluacion.PRE_EVALUADO,
      ).length,
      convalidados: registros.filter(
        (r) => r.estado === EstadoEvaluacion.COMPLETADO,
      ).length,
      registros,
    };
  }

  async obtenerCuestionarioBienestar(): Promise<PreguntaBienestar[]> {
    if (this.pregunta_bienestar_repo) {
      let preguntas = await this.pregunta_bienestar_repo.find({
        order: { numero_orden: 'ASC' },
      });
      if (preguntas.length === 0) {
        for (const p of PREGUNTAS_BIENESTAR_DEFECTO) {
          await this.pregunta_bienestar_repo.save(this.pregunta_bienestar_repo.create(p));
        }
        preguntas = await this.pregunta_bienestar_repo.find({
          order: { numero_orden: 'ASC' },
        });
        if (preguntas.length === 0) {
          return PREGUNTAS_BIENESTAR_DEFECTO as unknown as PreguntaBienestar[];
        }
      }
      return preguntas;
    }
    return PREGUNTAS_BIENESTAR_DEFECTO as unknown as PreguntaBienestar[];
  }

  private generarLetraInciso(indice_cero: number): string {
    if (!Number.isFinite(indice_cero) || indice_cero < 0) return 'A';
    let n = Math.floor(indice_cero);
    let resultado = '';
    while (n >= 0) {
      resultado = String.fromCharCode(65 + (n % 26)) + resultado;
      n = Math.floor(n / 26) - 1;
    }
    return resultado;
  }

  private normalizarIncisoAlfabetico(valor: unknown): string {
    if (typeof valor !== 'string') return '';
    const limpio = valor.trim().toUpperCase().replace(/[).:\s]+$/g, '');
    return /^[A-Z]+$/.test(limpio) ? limpio : '';
  }

  async actualizarCuestionarioBienestar(payload: any): Promise<PreguntaBienestar[]> {
    if (!this.pregunta_bienestar_repo) {
      throw new BadRequestException('Repositorio de preguntas de bienestar no disponible');
    }
    const es_catalogo_completo =
      Array.isArray(payload) || (payload && Array.isArray(payload.preguntas));
    const lista: any[] = Array.isArray(payload)
      ? payload
      : payload && Array.isArray(payload.preguntas)
        ? payload.preguntas
        : [payload];

    const ids_conservados = new Set<number>();

    for (let idx = 0; idx < lista.length; idx++) {
      const item = lista[idx];
      if (!item || typeof item !== 'object') continue;

      const numero_orden_raw = Number(item.numero_orden ?? item.numero ?? idx + 1);
      const numero_orden =
        Number.isFinite(numero_orden_raw) && numero_orden_raw > 0
          ? Math.floor(numero_orden_raw)
          : idx + 1;

      const opciones_crudas: any[] = Array.isArray(item.opciones) ? item.opciones : [];
      const opciones_normalizadas = opciones_crudas.map((op: any, op_idx: number) => {
        if (typeof op === 'string') {
          const puntaje_auto =
            opciones_crudas.length > 1
              ? Number((1 - op_idx / (opciones_crudas.length - 1)).toFixed(2))
              : 1.0;
          return {
            inciso: this.generarLetraInciso(op_idx),
            texto: op.trim(),
            puntaje: puntaje_auto,
            semaforo:
              puntaje_auto >= 0.75
                ? 'verde'
                : puntaje_auto >= 0.4
                  ? 'amarillo'
                  : 'rojo',
          };
        }
        const inciso_valido =
          this.normalizarIncisoAlfabetico(op?.inciso ?? op?.letra) ||
          this.generarLetraInciso(op_idx);
        const puntaje_num = Number(op?.puntaje ?? 0);
        const puntaje_seguro = Number.isFinite(puntaje_num)
          ? Math.max(puntaje_num, 0)
          : 0;
        const semaforo_val =
          op?.semaforo ||
          op?.color_semaforo ||
          (puntaje_seguro >= 0.75
            ? 'verde'
            : puntaje_seguro >= 0.4
              ? 'amarillo'
              : 'rojo');
        return {
          inciso: inciso_valido,
          texto: String(op?.texto ?? op?.descripcion ?? '').trim(),
          puntaje: puntaje_seguro,
          semaforo: semaforo_val,
        };
      });

      const datos_limpios = {
        numero_orden,
        titulo: String(item.titulo ?? `Indicador ${numero_orden}`).trim().slice(0, 150),
        enunciado: String(item.enunciado ?? item.pregunta ?? '').trim(),
        categoria: String(item.categoria ?? 'Bienestar General').trim().slice(0, 100),
        opciones: opciones_normalizadas,
        activa: item.activa !== undefined ? Boolean(item.activa) : true,
      };

      const id_candidato = Number(item.id);
      const id_valido_pg =
        Number.isInteger(id_candidato) &&
        id_candidato > 0 &&
        id_candidato <= 2147483647;

      let existente: PreguntaBienestar | null = null;
      if (id_valido_pg) {
        existente = await this.pregunta_bienestar_repo.findOne({
          where: { id: id_candidato },
        });
      }
      if (!existente) {
        existente = await this.pregunta_bienestar_repo.findOne({
          where: { numero_orden },
        });
      }

      if (existente) {
        Object.assign(existente, datos_limpios);
        const guardada = await this.pregunta_bienestar_repo.save(existente);
        if (guardada?.id) ids_conservados.add(Number(guardada.id));
      } else {
        const creada = this.pregunta_bienestar_repo.create(datos_limpios);
        const guardada = await this.pregunta_bienestar_repo.save(creada);
        if (guardada?.id) ids_conservados.add(Number(guardada.id));
      }
    }

    if (
      es_catalogo_completo &&
      ids_conservados.size > 0 &&
      typeof this.pregunta_bienestar_repo.delete === 'function'
    ) {
      const actuales = await this.pregunta_bienestar_repo.find({
        order: { numero_orden: 'ASC' },
      });
      for (const reg of actuales) {
        if (reg?.id && !ids_conservados.has(Number(reg.id))) {
          await this.pregunta_bienestar_repo.delete(reg.id);
        }
      }
    }

    const resultado = await this.pregunta_bienestar_repo.find({
      order: { numero_orden: 'ASC' },
    });

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'cuestionario_bienestar_actualizado',
      modulo_id: 5,
      total_preguntas: resultado.length,
    });

    return resultado;
  }

  async procesarReceptorMentorQr(dto: ReceptorMentorQrDto, usuario?: Usuario): Promise<Evaluacion> {
    if (usuario?.rol === Rol.BECARIO) {
      throw new ForbiddenException(
        'Los becarios no están autorizados a llenar ni enviar la Evaluación del Mentor.',
      );
    }

    let periodo_solicitado = dto.periodo_id;
    if (!periodo_solicitado && dto.periodo && this.periodo_repo?.findOne) {
      const p_por_nombre = await this.periodo_repo.findOne({ where: { nombre: dto.periodo } });
      if (p_por_nombre) periodo_solicitado = p_por_nombre.id;
    }

    const token_verificado = this.verificarTokenQrMentor(
      dto.token,
      dto.becario_id,
      periodo_solicitado,
    );

    let periodo_id = periodo_solicitado || token_verificado.periodo_id;
    if (!periodo_id && this.periodo_repo) {
      const p_activo = await this.obtenerPeriodoAbiertoVigente();
      if (p_activo) periodo_id = p_activo.id;
    }
    if (!periodo_id) periodo_id = 2;

    if (usuario && esRolMentor(usuario.rol) && this.becario_repo && typeof this.becario_repo.find === 'function') {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        usuario.id,
        this.usuario_repo,
      );
      if (!designados.some((b) => b.id === dto.becario_id)) {
        throw new ForbiddenException(
          'Solo puede evaluar a los becarios asignados bajo su tutoría institucional.',
        );
      }
    }

    let becario_asignado: Becario | null = null;
    if (this.becario_repo?.findOne) {
      becario_asignado =
        (await this.becario_repo.findOne({
          where: { id: dto.becario_id },
          relations: { supervisor: true },
        })) || null;
    }
    const supervisor_asignado = becario_asignado?.supervisor || null;

    let evaluador_id = 1;
    const es_evaluador_autorizado =
      usuario && (esRolMentor(usuario.rol) || usuario.rol === Rol.ADMINISTRADOR);
    const modalidad_llenado = es_evaluador_autorizado
      ? dto.modalidad_llenado || 'perfil_supervisor'
      : dto.modalidad_llenado || 'qr_publico';

    if (dto.codigo_verificacion && dto.codigo_verificacion.trim().length > 0) {
      const codigo_limpio = dto.codigo_verificacion.trim();
      for (const [clave, valor] of this.codigos_tutor.entries()) {
        if (valor.codigo === codigo_limpio) {
          this.codigos_tutor.delete(clave);
          break;
        }
      }
    }

    const nombre_evaluador =
      (es_evaluador_autorizado ? usuario.nombre : null) ||
      dto.nombre_mentor?.trim() ||
      dto.supervisor_nombre?.trim() ||
      supervisor_asignado?.nombre ||
      'Supervisor Diaconía';
    const correo_evaluador =
      (es_evaluador_autorizado ? usuario.correo : null) ||
      supervisor_asignado?.correo ||
      'supervisor@diaconia.bo';
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { nombre: nombre_evaluador } });
      if (!evaluador && correo_evaluador) {
        evaluador = await this.evaluador_repo.findOne({ where: { correo: correo_evaluador } });
      }
      if (!evaluador) {
        evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.SUPERVISOR } });
      }
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: nombre_evaluador,
          tipo: TipoEvaluador.SUPERVISOR,
          correo: correo_evaluador,
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    let puntaje = 20;

    if (dto.calificaciones_1_18) {
      const raw_nums = Array.isArray(dto.calificaciones_1_18)
        ? dto.calificaciones_1_18
        : Object.values(dto.calificaciones_1_18);
      const numeros = raw_nums.map(Number).filter((n) => !isNaN(n));
      const cant_preguntas = Math.max(numeros.length, 1);
      const suma_18 = numeros.reduce((acc, curr) => acc + curr, 0);
      const promedio_1_18 = suma_18 / cant_preguntas;
      const nota_bloque_1 = Math.min(Math.max(promedio_1_18, 0), 10);

      const p19 = dto.puntaje_19 !== undefined && dto.puntaje_19 !== null ? Math.min(Math.max(Number(dto.puntaje_19), 0), 3.33) : 0;
      const p20 = dto.puntaje_20 !== undefined && dto.puntaje_20 !== null ? Math.min(Math.max(Number(dto.puntaje_20), 0), 3.33) : 0;
      const p21 = dto.puntaje_21 !== undefined && dto.puntaje_21 !== null ? Math.min(Math.max(Number(dto.puntaje_21), 0), 3.34) : 0;
      const nota_bloque_2 = p19 + p20 + p21;

      if (nota_bloque_2 > 0) {
        puntaje = Number((nota_bloque_1 + nota_bloque_2).toFixed(1));
      } else {
        puntaje = Number((nota_bloque_1 * 2).toFixed(1));
      }
    } else if (dto.respuestas) {
      const valores: number[] = [];
      const extraerNumeros = (obj: unknown) => {
        if (typeof obj === 'number') {
          valores.push(obj);
        } else if (typeof obj === 'object' && obj !== null) {
          for (const v of Object.values(obj)) {
            extraerNumeros(v);
          }
        }
      };
      extraerNumeros(dto.respuestas);

      if (valores.length > 0) {
        const suma = valores.reduce((acc, curr) => acc + curr, 0);
        const todos_likert = valores.every((v) => v <= 5 && v >= 0);
        if (todos_likert) {
          puntaje = Math.round((suma / (valores.length * 5)) * 100);
        } else {
          puntaje = Math.round(suma / valores.length);
        }
      } else {
        puntaje = 100;
      }
      puntaje = Math.min(Math.max(puntaje, 0), 100);
    }

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: dto.becario_id, periodo_id, modulo_id: 3 },
    });

    if (evaluacion && this.esEvaluacionYaEnviada(evaluacion.estado)) {
      throw new ConflictException('El formulario ya fue enviado en este periodo');
    }

    const datos_previos = (evaluacion?.datos_formulario as Record<string, any>) || {};

    const payload_formulario = {
      ...datos_previos,
      nombre_mentor: nombre_evaluador,
      unidad_agencia: dto.unidad_agencia || datos_previos.unidad_agencia,
      semestre_gestion: dto.semestre_gestion || datos_previos.semestre_gestion,
      fecha: dto.fecha || new Date().toISOString().split('T')[0],
      calificaciones_1_18: dto.calificaciones_1_18 !== undefined ? dto.calificaciones_1_18 : datos_previos.calificaciones_1_18,
      pregunta_19_apoyo: dto.pregunta_19_apoyo !== undefined ? dto.pregunta_19_apoyo : datos_previos.pregunta_19_apoyo,
      puntaje_19: dto.puntaje_19 !== undefined ? dto.puntaje_19 : datos_previos.puntaje_19,
      pregunta_20_destacado: dto.pregunta_20_destacado !== undefined ? dto.pregunta_20_destacado : datos_previos.pregunta_20_destacado,
      puntaje_20: dto.puntaje_20 !== undefined ? dto.puntaje_20 : datos_previos.puntaje_20,
      pregunta_21_sugerencias: dto.pregunta_21_sugerencias !== undefined ? dto.pregunta_21_sugerencias : datos_previos.pregunta_21_sugerencias,
      puntaje_21: dto.puntaje_21 !== undefined ? dto.puntaje_21 : datos_previos.puntaje_21,
      modalidad_llenado,
      codigo_verificacion: dto.codigo_verificacion || datos_previos.codigo_verificacion || null,
      supervisor_usuario_id:
        usuario?.id ||
        becario_asignado?.supervisor_id ||
        supervisor_asignado?.id ||
        datos_previos.supervisor_usuario_id ||
        null,
      acceso_publico_qr: !usuario,
      fecha_actualizacion: new Date().toISOString(),
      ...(dto.respuestas || {}),
    };

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id: dto.becario_id,
        periodo_id,
        modulo_id: 3,
        evaluador_id,
        puntaje,
        estado: EstadoEvaluacion.COMPLETADO,
        observaciones: dto.observaciones || 'Evaluación del mentor/prácticas registrada satisfactoriamente.',
        datos_formulario: payload_formulario,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.puntaje = puntaje;
      evaluacion.estado = EstadoEvaluacion.COMPLETADO;
      evaluacion.evaluador_id = evaluador_id;
      evaluacion.datos_formulario = payload_formulario;
      if (dto.observaciones) evaluacion.observaciones = dto.observaciones;
      evaluacion.fecha_evaluacion = new Date();
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'mentor_qr_evaluado',
      modulo_id: 3,
      becario_id: dto.becario_id,
      evaluacion_id: guardada.id,
      puntaje: guardada.puntaje,
      estado: guardada.estado,
    });
    return guardada;
  }

  async registrarEvaluacionSocioeconomica(dto: ReceptorSocioeconomicaDto): Promise<Evaluacion> {
    return this.procesarReceptorSocioeconomica(dto);
  }

  async procesarReceptorSocioeconomica(dto: ReceptorSocioeconomicaDto): Promise<Evaluacion> {
    let becario_id_real = dto.becario_id || 1;
    if (this.becario_repo?.findOne && dto.becario_id) {
      let becario = await this.becario_repo.findOne({
        where: [
          { id: dto.becario_id },
          { usuario_id: dto.becario_id },
        ],
      });
      if (becario) {
        becario_id_real = becario.id;
      }
    }

    let periodo_id = dto.periodo_id;
    if ((!periodo_id || periodo_id <= 0) && this.periodo_repo?.findOne && dto.periodo) {
      const p_por_nombre = await this.periodo_repo.findOne({ where: { nombre: dto.periodo } });
      if (p_por_nombre && !esPeriodoSemestreIOculto(p_por_nombre)) {
        periodo_id = p_por_nombre.id;
      }
    }
    periodo_id = await this.resolverPeriodoIdReal(periodo_id, true);

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.TRABAJADOR_SOCIAL } });
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: 'Trabajador Social Diaconía',
          tipo: TipoEvaluador.TRABAJADOR_SOCIAL,
          correo: 'social@diaconia.bo',
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    const respuestas_fuente: Record<string, unknown> =
      dto.respuestas && typeof dto.respuestas === 'object'
        ? dto.respuestas
        : (dto as any).respuestas_26_preguntas && typeof (dto as any).respuestas_26_preguntas === 'object'
          ? (dto as any).respuestas_26_preguntas
          : {};

    let preguntas_catalogo: PreguntaBienestar[] = [];
    try {
      preguntas_catalogo = await this.obtenerCuestionarioBienestar();
    } catch {
      preguntas_catalogo = PREGUNTAS_BIENESTAR_DEFECTO as unknown as PreguntaBienestar[];
    }
    const mapa_preguntas = new Map<number, PreguntaBienestar>();
    for (const p of preguntas_catalogo) {
      if (p?.numero_orden) {
        mapa_preguntas.set(Number(p.numero_orden), p);
      }
    }

    let puntaje_20 = 20;
    let total_respondidas = 0;
    let suma_puntos = 0;
    let max_puntos = 0;

    for (const [key, val] of Object.entries(respuestas_fuente)) {
      const num = parseInt(String(key).replace(/\D+/g, ''), 10);
      if (!isNaN(num) && num >= 1 && typeof val === 'string') {
        const inciso = this.normalizarIncisoAlfabetico(val);
        if (!inciso) continue;

        const pregunta_cat = mapa_preguntas.get(num);
        if (pregunta_cat && Array.isArray(pregunta_cat.opciones) && pregunta_cat.opciones.length > 0) {
          const opcion_elegida = pregunta_cat.opciones.find(
            (o) => this.normalizarIncisoAlfabetico(o?.inciso) === inciso,
          );
          if (opcion_elegida) {
            const max_op = Math.max(
              ...pregunta_cat.opciones.map((o) => Number(o?.puntaje) || 0),
              1.0,
            );
            total_respondidas++;
            suma_puntos += Number(opcion_elegida.puntaje) || 0;
            max_puntos += max_op;
            continue;
          }
        }

        if (inciso === 'A' || inciso === 'B' || inciso === 'C' || inciso === 'D') {
          total_respondidas++;
          max_puntos += 1.0;
          if (num === 19) {
            if (inciso === 'A') suma_puntos += 1.0;
            else if (inciso === 'B') suma_puntos += 0.5;
            else if (inciso === 'C') suma_puntos += 0.0;
            else if (inciso === 'D') suma_puntos += 0.5;
          } else if (num >= 21 && num <= 26) {
            if (inciso === 'A') suma_puntos += 0.0;
            else if (inciso === 'B') suma_puntos += 0.33;
            else if (inciso === 'C') suma_puntos += 0.67;
            else if (inciso === 'D') suma_puntos += 1.0;
          } else {
            if (inciso === 'A') suma_puntos += 1.0;
            else if (inciso === 'B') suma_puntos += 0.5;
            else if (inciso === 'C') suma_puntos += 0.0;
          }
        }
      }
    }

    if (total_respondidas > 0 && max_puntos > 0) {
      const proporcion = suma_puntos / max_puntos;
      puntaje_20 = Number((proporcion * 20).toFixed(1));
    } else {
      const valores: number[] = [];
      const extraerNumeros = (obj: unknown) => {
        if (typeof obj === 'number') {
          valores.push(obj);
        } else if (typeof obj === 'object' && obj !== null) {
          for (const v of Object.values(obj)) {
            extraerNumeros(v);
          }
        }
      };
      extraerNumeros(respuestas_fuente);

      let indice = 85;
      if (valores.length > 0) {
        const suma = valores.reduce((acc, curr) => acc + curr, 0);
        const todos_escala_1 = valores.every((v) => v <= 1 && v >= 0);
        const todos_likert = valores.every((v) => v <= 5 && v >= 0);
        if (todos_escala_1) {
          indice = Math.round((suma / valores.length) * 100);
        } else if (todos_likert) {
          indice = Math.round((suma / (valores.length * 5)) * 100);
        } else {
          indice = Math.round(suma / valores.length);
        }
      }
      puntaje_20 = Number(((indice / 100) * 20).toFixed(1));
    }
    puntaje_20 = Math.min(Math.max(puntaje_20, 0), 20);

    let semaforo: 'verde' | 'amarillo' | 'rojo' = 'verde';
    const s_explicit = typeof (respuestas_fuente as any).semaforo === 'string'
      ? String((respuestas_fuente as any).semaforo).toLowerCase()
      : null;

    if (s_explicit === 'verde' || s_explicit === 'amarillo' || s_explicit === 'rojo') {
      semaforo = s_explicit as 'verde' | 'amarillo' | 'rojo';
    } else {
      if (puntaje_20 >= 14) {
        semaforo = 'verde';
      } else if (puntaje_20 >= 10) {
        semaforo = 'amarillo';
      } else {
        semaforo = 'rojo';
      }
    }

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: becario_id_real, periodo_id, modulo_id: 5 },
    });

    if (evaluacion && this.esEvaluacionYaEnviada(evaluacion.estado)) {
      throw new ConflictException('El formulario ya fue enviado en este periodo');
    }

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id: becario_id_real,
        periodo_id,
        modulo_id: 5,
        evaluador_id,
        puntaje: puntaje_20,
        estado: EstadoEvaluacion.COMPLETADO,
        observaciones: dto.observaciones || `Evaluación socioeconómica procesada (${puntaje_20}/20 pts) con semáforo ${semaforo}.`,
        datos_formulario: respuestas_fuente,
        semaforo_socioeconomico: semaforo,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.puntaje = puntaje_20;
      evaluacion.estado = EstadoEvaluacion.COMPLETADO;
      evaluacion.datos_formulario = {
        ...(evaluacion.datos_formulario || {}),
        ...respuestas_fuente,
      };
      evaluacion.semaforo_socioeconomico = semaforo;
      if (dto.observaciones) evaluacion.observaciones = dto.observaciones;
      evaluacion.fecha_evaluacion = new Date();
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'socioeconomica_registrada',
      modulo_id: 5,
      becario_id: becario_id_real,
      evaluacion_id: guardada.id,
      puntaje_sobre_20: puntaje_20,
      semaforo,
    });
    return guardada;
  }

  private construirMapaRespuestasSocioeconomica(
    raw: Record<string, unknown> | null | undefined,
    puntaje_20: number,
    total_preguntas = 26,
  ): Record<number, string> {
    const mapa_real: Record<number, string> = {};

    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        const num = parseInt(String(k).replace(/\D+/g, ''), 10);
        if (isNaN(num) || num < 1) continue;
        const valor_raw =
          typeof v === 'string'
            ? v
            : typeof v === 'object' && v !== null && 'respuesta' in v
              ? (v as { respuesta?: unknown }).respuesta
              : '';
        const inciso = this.normalizarIncisoAlfabetico(valor_raw);
        if (inciso) {
          mapa_real[num] = inciso;
        }
      }
    }

    if (Object.keys(mapa_real).length > 0) {
      return mapa_real;
    }

    const mapa_respaldo: Record<number, string> = {};
    const limite = Math.max(total_preguntas, 26);
    for (let n = 1; n <= limite; n++) {
      if (n <= 20) {
        if (puntaje_20 >= 16) mapa_respaldo[n] = 'A';
        else if (puntaje_20 >= 11) mapa_respaldo[n] = n % 3 === 0 ? 'B' : 'A';
        else mapa_respaldo[n] = n % 2 === 0 ? 'B' : 'C';
      } else {
        if (puntaje_20 >= 16) mapa_respaldo[n] = 'D';
        else if (puntaje_20 >= 11) mapa_respaldo[n] = 'C';
        else mapa_respaldo[n] = 'B';
      }
    }

    return mapa_respaldo;
  }

  async obtenerNominaSocioeconomica(
    periodo_id?: number,
    usuario?: Usuario,
    supervisor_id?: number,
  ) {
    let total_preguntas_activas = 26;
    try {
      const catalogo = await this.obtenerCuestionarioBienestar();
      if (Array.isArray(catalogo) && catalogo.length > 0) {
        total_preguntas_activas = catalogo.length;
      }
    } catch {
      total_preguntas_activas = 26;
    }

    let becarios_bd: Becario[] = [];
    if (this.becario_repo?.find) {
      try {
        becarios_bd = await this.becario_repo.find({
          relations: { usuario: true, supervisor: true },
          order: { id: 'ASC' },
        });
      } catch {
        becarios_bd = [];
      }
    }

    const filtrar_por_mentor = esRolMentor(usuario?.rol) || Boolean(supervisor_id);
    if (filtrar_por_mentor && becarios_bd.length > 0) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        supervisor_id ?? usuario?.id,
        this.usuario_repo,
      );
      if (designados.length > 0) {
        const ids_set = new Set(designados.map((d) => d.id));
        becarios_bd = becarios_bd.filter((b) => ids_set.has(b.id));
      } else {
        const sup_id = supervisor_id ?? usuario?.id;
        becarios_bd = becarios_bd.filter((b) => b.supervisor_id === sup_id);
      }
    }

    let evaluaciones_mod5: Evaluacion[] = [];
    if (this.evaluacion_repo?.find) {
      try {
        evaluaciones_mod5 = await this.evaluacion_repo.find({
          where: periodo_id ? { modulo_id: 5, periodo_id } : { modulo_id: 5 },
          relations: { becario: true },
          order: { id: 'DESC' },
        });
      } catch {
        evaluaciones_mod5 = [];
      }
    }

    if (becarios_bd.length > 0) {
      return becarios_bd.map((b, idx) => {
        const ev = evaluaciones_mod5.find((e) => e.becario_id === b.id);
        const tiene_evaluacion = Boolean(ev && ev.puntaje !== undefined && ev.puntaje !== null);
        const puntaje_sobre_20 = tiene_evaluacion ? Number(ev!.puntaje) : 0;
        const puntaje_sobre_100 = Number(((puntaje_sobre_20 / 20) * 100).toFixed(1));

        let semaforo: 'verde' | 'amarillo' | 'rojo' = !tiene_evaluacion
          ? 'amarillo'
          : puntaje_sobre_20 >= 12
            ? 'verde'
            : puntaje_sobre_20 >= 8
              ? 'amarillo'
              : 'rojo';
        if (
          ev?.semaforo_socioeconomico === 'verde' ||
          ev?.semaforo_socioeconomico === 'amarillo' ||
          ev?.semaforo_socioeconomico === 'rojo'
        ) {
          semaforo = ev.semaforo_socioeconomico;
        }

        const datos_form = (ev?.datos_formulario || {}) as Record<string, unknown>;
        const respuestas_mapa = tiene_evaluacion
          ? this.construirMapaRespuestasSocioeconomica(
              datos_form,
              puntaje_sobre_20,
              total_preguntas_activas,
            )
          : {};
        const cantidad_contestadas = tiene_evaluacion
          ? Object.keys(respuestas_mapa).length || total_preguntas_activas
          : 0;
        const convalidado = Boolean(datos_form.convalidado || ev?.estado === EstadoEvaluacion.COMPLETADO);
        const estado = ev?.estado || (convalidado ? EstadoEvaluacion.COMPLETADO : EstadoEvaluacion.PENDIENTE);

        return {
          id: ev?.id || b.id || idx + 1,
          becario_id: b.id,
          supervisor_id: b.supervisor_id ?? b.supervisor?.id ?? null,
          nombre_completo: b.nombre || b.usuario?.nombre || `Becario #${b.id}`,
          ci: b.ci || 'S/N',
          universidad: b.universidad || 'Sin especificar',
          carrera: b.carrera || 'General',
          semestre: b.modalidad_carrera || 'Semestral',
          respuestas_contestadas: cantidad_contestadas,
          respuestas_completadas: cantidad_contestadas,
          total_preguntas: total_preguntas_activas,
          puntaje_20: puntaje_sobre_20,
          puntaje_sobre_20,
          puntaje_sobre_100,
          semaforo,
          estado,
          convalidado,
          observaciones:
            ev?.observaciones || 'Evaluación socioeconómica pendiente de registro.',
          respuestas: respuestas_mapa,
          respuestas_detalle: datos_form,
        };
      });
    }

    return [];
  }

  async revisarEvaluacionSocioeconomica(
    becario_id: number,
    dto: RevisarSocioeconomicaDto,
    aprobar = false,
  ) {
    let becario_real_id = dto.becario_id || becario_id;
    if (this.becario_repo?.findOne) {
      const becario = await this.becario_repo.findOne({
        where: [{ id: becario_real_id }, { usuario_id: becario_real_id }],
      });
      if (becario) {
        becario_real_id = becario.id;
      }
    }

    let periodo_id = dto.periodo_id || 2;
    if (!dto.periodo_id && this.periodo_repo?.findOne) {
      const p_activo = await this.periodo_repo.findOne({ where: { estado: EstadoPeriodo.ABIERTO } });
      if (p_activo) periodo_id = p_activo.id;
    }

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      const evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.TRABAJADOR_SOCIAL } });
      if (evaluador) evaluador_id = evaluador.id;
    }

    let evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: becario_real_id, periodo_id, modulo_id: 5 },
    });

    const puntaje_entrante = dto.puntaje_sobre_20 ?? dto.puntaje;
    const puntaje_final =
      puntaje_entrante !== undefined
        ? Math.min(Math.max(Number(puntaje_entrante), 0), 20)
        : evaluacion?.puntaje !== undefined && evaluacion?.puntaje !== null
          ? Number(evaluacion.puntaje)
          : 16;

    let semaforo: 'verde' | 'amarillo' | 'rojo' =
      puntaje_final >= 12 ? 'verde' : puntaje_final >= 8 ? 'amarillo' : 'rojo';
    if (dto.semaforo) {
      const s = dto.semaforo.toLowerCase();
      if (s === 'verde' || s === 'amarillo' || s === 'rojo') {
        semaforo = s;
      }
    } else if (
      evaluacion?.semaforo_socioeconomico === 'verde' ||
      evaluacion?.semaforo_socioeconomico === 'amarillo' ||
      evaluacion?.semaforo_socioeconomico === 'rojo'
    ) {
      semaforo = evaluacion.semaforo_socioeconomico;
    }

    const convalidado = aprobar || Boolean(dto.convalidado);
    const estado_final = convalidado
      ? EstadoEvaluacion.COMPLETADO
      : (dto.estado as EstadoEvaluacion) || EstadoEvaluacion.PENDIENTE;

    const datos_formulario_final = {
      ...(evaluacion?.datos_formulario || {}),
      ...(dto.respuestas || {}),
      convalidado,
      fecha_revision: new Date().toISOString(),
    };

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id: becario_real_id,
        periodo_id,
        modulo_id: 5,
        evaluador_id,
        puntaje: puntaje_final,
        estado: estado_final,
        observaciones:
          dto.observaciones ||
          (aprobar
            ? `Evaluación socioeconómica aprobada y convalidada (${puntaje_final}/20 pts).`
            : `Evaluación socioeconómica revisada (${puntaje_final}/20 pts).`),
        datos_formulario: datos_formulario_final,
        semaforo_socioeconomico: semaforo,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.puntaje = puntaje_final;
      evaluacion.estado = estado_final;
      evaluacion.semaforo_socioeconomico = semaforo;
      evaluacion.datos_formulario = datos_formulario_final;
      if (dto.observaciones !== undefined) {
        evaluacion.observaciones = dto.observaciones;
      }
      evaluacion.fecha_evaluacion = new Date();
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);

    const payload_ws = {
      accion: aprobar ? 'socioeconomica_aprobada' : 'socioeconomica_revisada',
      modulo_id: 5,
      becario_id: becario_real_id,
      evaluacion_id: guardada.id,
      puntaje_sobre_20: puntaje_final,
      semaforo,
      estado: estado_final,
      convalidado,
    };
    this.tiempo_real_gateway?.notificarEvaluacion(payload_ws);

    return {
      exito: true,
      mensaje: aprobar
        ? 'Evaluación socioeconómica aprobada y convalidada exitosamente.'
        : 'Revisión de evaluación socioeconómica guardada exitosamente.',
      ...payload_ws,
      evaluacion: guardada,
    };
  }

  async aprobarEvaluacionSocioeconomica(becario_id: number, dto: RevisarSocioeconomicaDto) {
    return this.revisarEvaluacionSocioeconomica(becario_id, { ...dto, convalidado: true }, true);
  }

  async eliminarEvaluacionSocioeconomica(
    becario_id_entrada: number,
    periodo_id?: number,
  ): Promise<{
    exito: boolean;
    eliminado: boolean;
    becario_id: number;
    periodo_id: number;
    cantidad_eliminadas: number;
    mensaje: string;
  }> {
    let becario_real_id = becario_id_entrada;
    if (this.becario_repo?.findOne) {
      const becario = await this.becario_repo.findOne({
        where: [{ id: becario_id_entrada }, { usuario_id: becario_id_entrada }],
      });
      if (becario) {
        becario_real_id = becario.id;
      }
    }

    const periodo_id_real = await this.resolverPeriodoIdReal(
      periodo_id,
      !periodo_id,
    );

    let evaluaciones_a_eliminar: Evaluacion[] = [];
    if (this.evaluacion_repo?.find) {
      evaluaciones_a_eliminar = await this.evaluacion_repo.find({
        where: {
          becario_id: becario_real_id,
          periodo_id: periodo_id_real,
          modulo_id: 5,
        },
      });
      if (evaluaciones_a_eliminar.length === 0 && !periodo_id) {
        evaluaciones_a_eliminar = await this.evaluacion_repo.find({
          where: {
            becario_id: becario_real_id,
            modulo_id: 5,
          },
        });
      }
    } else if (this.evaluacion_repo?.findOne) {
      const encontrada = await this.evaluacion_repo.findOne({
        where: {
          becario_id: becario_real_id,
          periodo_id: periodo_id_real,
          modulo_id: 5,
        },
      });
      if (encontrada) evaluaciones_a_eliminar = [encontrada];
    }

    let cantidad_eliminadas = 0;
    for (const ev of evaluaciones_a_eliminar) {
      if (ev?.id && typeof this.evaluacion_repo.delete === 'function') {
        await this.evaluacion_repo.delete(ev.id);
        cantidad_eliminadas++;
      }
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'socioeconomica_eliminada',
      modulo_id: 5,
      becario_id: becario_real_id,
      periodo_id: periodo_id_real,
      estado: EstadoEvaluacion.PENDIENTE,
      cantidad_eliminadas,
    });

    return {
      exito: true,
      eliminado: cantidad_eliminadas > 0,
      becario_id: becario_real_id,
      periodo_id: periodo_id_real,
      cantidad_eliminadas,
      mensaje:
        cantidad_eliminadas > 0
          ? 'Evaluación socioeconómica eliminada correctamente. El becario ya puede volver a realizar el cuestionario.'
          : 'El becario no contaba con una evaluación socioeconómica registrada en este periodo.',
    };
  }

  async obtenerEstructuraCalificacion() {
    let guardado: Record<string, unknown> | null = this.estructura_calificacion_memoria;

    if (this.configuracion_repo?.findOne) {
      try {
        const reg = await this.configuracion_repo.findOne({
          where: { clave: 'ESTRUCTURA_CALIFICACION_SEMESTRAL' },
        });
        if (reg && reg.valor_json && typeof reg.valor_json === 'object' && !Array.isArray(reg.valor_json)) {
          guardado = reg.valor_json as Record<string, unknown>;
          this.estructura_calificacion_memoria = guardado;
        }
      } catch {}
    }

    let periodo_activo: PeriodoEvaluacion | null = null;
    if (this.periodo_repo?.findOne) {
      try {
        periodo_activo = await this.periodo_repo.findOne({ where: { estado: EstadoPeriodo.ABIERTO } });
      } catch {}
    }

    const criterios_base: CriteriosOficiales =
      guardado && guardado.criterios_oficiales
        ? (guardado.criterios_oficiales as CriteriosOficiales)
        : JSON.parse(JSON.stringify(CRITERIOS_OFICIALES_TABLA));

    const modulos_defecto = [
      {
        id: 1,
        clave: 'academico',
        modulo: 'Académico',
        titulo: criterios_base.academico.titulo,
        puntaje_maximo: Number(criterios_base.academico.peso_maximo || 20),
        peso_maximo: Number(criterios_base.academico.peso_maximo || 20),
        reglas: criterios_base.academico.criterios.map((c) => ({
          condicion: c.condicion,
          puntos: Number(c.puntaje),
          puntaje: Number(c.puntaje),
        })),
        criterios: criterios_base.academico.criterios,
        nota: 'Se requiere récord y certificado de notas oficial legalizado por la universidad.',
      },
      {
        id: 2,
        clave: 'liderazgo_iglesia',
        modulo: 'Liderazgo en la Iglesia',
        titulo: criterios_base.liderazgo_iglesia.titulo,
        puntaje_maximo: Number(criterios_base.liderazgo_iglesia.peso_maximo || 20),
        peso_maximo: Number(criterios_base.liderazgo_iglesia.peso_maximo || 20),
        reglas: criterios_base.liderazgo_iglesia.criterios.map((c) => ({
          condicion: c.condicion,
          puntos: Number(c.puntaje),
          puntaje: Number(c.puntaje),
        })),
        criterios: criterios_base.liderazgo_iglesia.criterios,
        nota: 'Certificado pastoral suscrito por el pastor de la congregación con sello eclesiástico.',
      },
      {
        id: 3,
        clave: 'practicas_preprofesionales',
        modulo: 'PP² (Prácticas Preprofesionales)',
        titulo: criterios_base.practicas_preprofesionales.titulo,
        puntaje_maximo: Number(criterios_base.practicas_preprofesionales.peso_maximo || 20),
        peso_maximo: Number(criterios_base.practicas_preprofesionales.peso_maximo || 20),
        reglas: criterios_base.practicas_preprofesionales.criterios.map((c) => ({
          condicion: c.condicion,
          puntos: Number(c.puntaje),
          puntaje: Number(c.puntaje),
        })),
        criterios: criterios_base.practicas_preprofesionales.criterios,
        nota: 'Evaluación del Mentor y Supervisor con las 18 preguntas en escala 1-10 y 3 abiertas.',
      },
      {
        id: 4,
        clave: 'escuela_lideres',
        modulo: 'Escuela de Líderes',
        titulo: criterios_base.escuela_lideres.titulo,
        puntaje_maximo: Number(criterios_base.escuela_lideres.peso_maximo || 20),
        peso_maximo: Number(criterios_base.escuela_lideres.peso_maximo || 20),
        reglas: criterios_base.escuela_lideres.criterios.map((c) => ({
          condicion: c.condicion,
          puntos: Number(c.puntaje),
          puntaje: Number(c.puntaje),
        })),
        criterios: criterios_base.escuela_lideres.criterios,
        nota: 'Cálculo Classroom/CETI de las tareas y encuentros, y control de asistencia de viernes.',
      },
      {
        id: 5,
        clave: 'socioeconomico',
        modulo: 'Evaluación Socioeconómica',
        titulo: criterios_base.socioeconomico.titulo,
        puntaje_maximo: Number(criterios_base.socioeconomico.peso_maximo || 20),
        peso_maximo: Number(criterios_base.socioeconomico.peso_maximo || 20),
        reglas: criterios_base.socioeconomico.criterios.map((c) => ({
          condicion: c.condicion,
          puntos: Number(c.puntaje),
          puntaje: Number(c.puntaje),
        })),
        criterios: criterios_base.socioeconomico.criterios,
        nota: 'Aplicación de las 26 preguntas de bienestar personal, social y universitario.',
      },
    ];

    const modulos = Array.isArray(guardado?.modulos) ? guardado!.modulos : modulos_defecto;

    return {
      clave: 'ESTRUCTURA_CALIFICACION_SEMESTRAL',
      total_puntos: 100,
      modulos,
      criterios_oficiales: criterios_base,
      rangos_aprobacion: RANGOS_APROBACION_OFICIALES,
      pesos_periodo: {
        periodo_id: periodo_activo?.id ?? 2,
        peso_academica: Number(periodo_activo?.peso_academica ?? modulos_defecto[0].puntaje_maximo),
        peso_liderazgo: Number(periodo_activo?.peso_liderazgo ?? modulos_defecto[1].puntaje_maximo),
        peso_mentor: Number(periodo_activo?.peso_mentor ?? modulos_defecto[2].puntaje_maximo),
        peso_practicas: Number(periodo_activo?.peso_practicas ?? modulos_defecto[3].puntaje_maximo),
        peso_socioeconomica: Number(periodo_activo?.peso_socioeconomica ?? modulos_defecto[4].puntaje_maximo),
      },
    };
  }

  async guardarEstructuraCalificacion(payload: Record<string, unknown>) {
    const actual = await this.obtenerEstructuraCalificacion();
    const criterios_actualizados: CriteriosOficiales = JSON.parse(
      JSON.stringify(payload.criterios_oficiales || actual.criterios_oficiales),
    );

    let modulos_entrantes = Array.isArray(payload.modulos) ? (payload.modulos as any[]) : null;
    if (modulos_entrantes && modulos_entrantes.length === 5) {
      const claves: (keyof CriteriosOficiales)[] = [
        'academico',
        'liderazgo_iglesia',
        'practicas_preprofesionales',
        'escuela_lideres',
        'socioeconomico',
      ];
      modulos_entrantes.forEach((m, idx) => {
        const clave = (m.clave as keyof CriteriosOficiales) || claves[idx];
        const pts_max = Number(m.puntaje_maximo ?? m.peso_maximo ?? 20);
        if (criterios_actualizados[clave]) {
          criterios_actualizados[clave].peso_maximo = pts_max;
          criterios_actualizados[clave].titulo = `${m.modulo || m.titulo || clave} (${pts_max} pts)`;
          if (Array.isArray(m.reglas)) {
            criterios_actualizados[clave].criterios = m.reglas.map((r: any) => ({
              condicion: String(r.condicion || ''),
              puntaje: Number(r.puntos ?? r.puntaje ?? 0),
            }));
          } else if (Array.isArray(m.criterios)) {
            criterios_actualizados[clave].criterios = m.criterios.map((r: any) => ({
              condicion: String(r.condicion || ''),
              puntaje: Number(r.puntaje ?? r.puntos ?? 0),
            }));
          }
        }
      });
    }

    const p_academica = Number(
      payload.peso_academica ??
        (payload.pesos_periodo as any)?.peso_academica ??
        criterios_actualizados.academico.peso_maximo ??
        20,
    );
    const p_liderazgo = Number(
      payload.peso_liderazgo ??
        (payload.pesos_periodo as any)?.peso_liderazgo ??
        criterios_actualizados.liderazgo_iglesia.peso_maximo ??
        20,
    );
    const p_mentor = Number(
      payload.peso_mentor ??
        (payload.pesos_periodo as any)?.peso_mentor ??
        criterios_actualizados.practicas_preprofesionales.peso_maximo ??
        20,
    );
    const p_practicas = Number(
      payload.peso_practicas ??
        (payload.pesos_periodo as any)?.peso_practicas ??
        criterios_actualizados.escuela_lideres.peso_maximo ??
        20,
    );
    const p_socio = Number(
      payload.peso_socioeconomica ??
        (payload.pesos_periodo as any)?.peso_socioeconomica ??
        criterios_actualizados.socioeconomico.peso_maximo ??
        20,
    );

    const suma_total = p_academica + p_liderazgo + p_mentor + p_practicas + p_socio;
    if (Math.abs(suma_total - 100) > 0.01) {
      throw new BadRequestException(
        `La suma de los puntos máximos de los 5 módulos debe ser exactamente 100 puntos (suma actual: ${suma_total}).`,
      );
    }

    criterios_actualizados.academico.peso_maximo = p_academica;
    criterios_actualizados.liderazgo_iglesia.peso_maximo = p_liderazgo;
    criterios_actualizados.practicas_preprofesionales.peso_maximo = p_mentor;
    criterios_actualizados.escuela_lideres.peso_maximo = p_practicas;
    criterios_actualizados.socioeconomico.peso_maximo = p_socio;

    const estructura_guardar = {
      modulos: modulos_entrantes || [
        {
          id: 1,
          clave: 'academico',
          modulo: 'Académico',
          titulo: criterios_actualizados.academico.titulo,
          puntaje_maximo: p_academica,
          peso_maximo: p_academica,
          reglas: criterios_actualizados.academico.criterios.map((c) => ({
            condicion: c.condicion,
            puntos: Number(c.puntaje),
            puntaje: Number(c.puntaje),
          })),
          criterios: criterios_actualizados.academico.criterios,
          nota: 'Se requiere récord y certificado de notas oficial legalizado por la universidad.',
        },
        {
          id: 2,
          clave: 'liderazgo_iglesia',
          modulo: 'Liderazgo en la Iglesia',
          titulo: criterios_actualizados.liderazgo_iglesia.titulo,
          puntaje_maximo: p_liderazgo,
          peso_maximo: p_liderazgo,
          reglas: criterios_actualizados.liderazgo_iglesia.criterios.map((c) => ({
            condicion: c.condicion,
            puntos: Number(c.puntaje),
            puntaje: Number(c.puntaje),
          })),
          criterios: criterios_actualizados.liderazgo_iglesia.criterios,
          nota: 'Certificado pastoral suscrito por el pastor de la congregación con sello eclesiástico.',
        },
        {
          id: 3,
          clave: 'practicas_preprofesionales',
          modulo: 'PP² (Prácticas Preprofesionales)',
          titulo: criterios_actualizados.practicas_preprofesionales.titulo,
          puntaje_maximo: p_mentor,
          peso_maximo: p_mentor,
          reglas: criterios_actualizados.practicas_preprofesionales.criterios.map((c) => ({
            condicion: c.condicion,
            puntos: Number(c.puntaje),
            puntaje: Number(c.puntaje),
          })),
          criterios: criterios_actualizados.practicas_preprofesionales.criterios,
          nota: 'Evaluación del Mentor y Supervisor con las 18 preguntas en escala 1-10 y 3 abiertas.',
        },
        {
          id: 4,
          clave: 'escuela_lideres',
          modulo: 'Escuela de Líderes',
          titulo: criterios_actualizados.escuela_lideres.titulo,
          puntaje_maximo: p_practicas,
          peso_maximo: p_practicas,
          reglas: criterios_actualizados.escuela_lideres.criterios.map((c) => ({
            condicion: c.condicion,
            puntos: Number(c.puntaje),
            puntaje: Number(c.puntaje),
          })),
          criterios: criterios_actualizados.escuela_lideres.criterios,
          nota: 'Cálculo Classroom/CETI de las tareas y encuentros, y control de asistencia de viernes.',
        },
        {
          id: 5,
          clave: 'socioeconomico',
          modulo: 'Evaluación Socioeconómica',
          titulo: criterios_actualizados.socioeconomico.titulo,
          puntaje_maximo: p_socio,
          peso_maximo: p_socio,
          reglas: criterios_actualizados.socioeconomico.criterios.map((c) => ({
            condicion: c.condicion,
            puntos: Number(c.puntaje),
            puntaje: Number(c.puntaje),
          })),
          criterios: criterios_actualizados.socioeconomico.criterios,
          nota: 'Aplicación de las 26 preguntas de bienestar personal, social y universitario.',
        },
      ],
      criterios_oficiales: criterios_actualizados,
    };

    this.estructura_calificacion_memoria = estructura_guardar;

    if (this.configuracion_repo?.findOne && this.configuracion_repo.save) {
      try {
        let reg = await this.configuracion_repo.findOne({
          where: { clave: 'ESTRUCTURA_CALIFICACION_SEMESTRAL' },
        });
        if (!reg) {
          reg = this.configuracion_repo.create({
            clave: 'ESTRUCTURA_CALIFICACION_SEMESTRAL',
            confirmacion_datos_activa: false,
            valor_json: estructura_guardar,
          });
        } else {
          reg.valor_json = estructura_guardar;
        }
        await this.configuracion_repo.save(reg);
      } catch {}
    }

    if (this.periodo_repo?.save) {
      try {
        const p_activo = await this.obtenerPeriodoAbiertoVigente();
        if (p_activo) {
          p_activo.peso_academica = p_academica;
          p_activo.peso_liderazgo = p_liderazgo;
          p_activo.peso_mentor = p_mentor;
          p_activo.peso_practicas = p_practicas;
          p_activo.peso_socioeconomica = p_socio;
          await this.periodo_repo.save(p_activo);
        }
      } catch {}
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'estructura_calificacion_actualizada',
      total_puntos: 100,
    });

    return {
      exito: true,
      mensaje: 'Estructura de calificación y ponderaciones semestrales actualizadas correctamente.',
      ...(await this.obtenerEstructuraCalificacion()),
    };
  }

  calcularPuntajeAcademicoPorCriterio(promedio: number, materias_reprobadas: number = 0): number {
    if (materias_reprobadas > 1) {
      return 0;
    }
    if (materias_reprobadas === 1) {
      return promedio > 51 ? 10 : 0;
    }
    if (promedio >= 70) {
      return 20;
    }
    return 15;
  }

  obtenerCalificacionLiteralOficial(total_100: number): string {
    if (total_100 >= 70) {
      return 'Aprobación óptima';
    }
    if (total_100 >= 51) {
      return 'Aprobación Condicionada';
    }
    return 'Reprobó y debe abandonar el programa';
  }

  async obtenerConsolidadoSemestral(
    periodo?: string,
    usuario?: Usuario,
    supervisor_id?: number,
  ): Promise<{
    periodo: string;
    total_becarios: number;
    criterios_oficiales: CriteriosOficiales;
    rangos_aprobacion: RangoAprobacion[];
    registros: RegistroConsolidadoSemestral[];
  }> {
    const bo = obtenerFechaHoraBolivia();
    const semestre_actual = `${bo.mes <= 6 ? 'I' : 'II'}-${bo.anio}`;
    const periodo_nombre = periodo || semestre_actual;
    let becarios_bd: Becario[] = [];
    if (this.becario_repo?.find) {
      try {
        if (esRolMentor(usuario?.rol) || supervisor_id) {
          becarios_bd = await obtenerBecariosDesignadosMentor(
            this.becario_repo,
            usuario,
            supervisor_id ?? usuario?.id,
            this.usuario_repo,
          );
        } else {
          becarios_bd = await this.becario_repo.find({
            relations: { usuario: true, supervisor: true },
            order: { id: 'ASC' },
          });
        }
      } catch {
        becarios_bd = [];
      }
    }

    let evaluaciones_bd: Evaluacion[] = [];
    if (this.evaluacion_repo?.find) {
      try {
        evaluaciones_bd = await this.evaluacion_repo.find({
          relations: { becario: true },
        });
      } catch {
        evaluaciones_bd = [];
      }
    }

    const registros_copia: Array<RegistroConsolidadoSemestral & { becario_id?: number; supervisor_id?: number | null }> = [];
    for (const b of becarios_bd) {
      const evs_becario = evaluaciones_bd.filter((e) => e.becario_id === b.id || e.becario?.id === b.id);
      if (evs_becario.length === 0) continue;

      let liderazgo_iglesia = 0;
      let academica = 0;
      let practicas_preprofesionales = 0;
      let escuela_lideres = 0;
      let socioeconomico = 0;

      for (const ev of evs_becario) {
        const pts = ev.puntaje !== null && ev.puntaje !== undefined ? Number(ev.puntaje) : null;
        if (pts === null) continue;
        if (ev.modulo_id === 1) liderazgo_iglesia = pts;
        else if (ev.modulo_id === 2) academica = pts;
        else if (ev.modulo_id === 3) practicas_preprofesionales = pts;
        else if (ev.modulo_id === 4) escuela_lideres = pts;
        else if (ev.modulo_id === 5) socioeconomico = pts;
      }

      const total = Number(
        (academica + liderazgo_iglesia + practicas_preprofesionales + escuela_lideres + socioeconomico).toFixed(1),
      );
      registros_copia.push({
        becario_id: b.id,
        supervisor_id: b.supervisor_id ?? b.supervisor?.id ?? null,
        nombre_completo: b.usuario?.nombre || b.nombre || `Becario #${b.id}`,
        ci: b.ci || 'S/N',
        universidad: b.universidad || 'Sin especificar',
        carrera: b.carrera || 'General',
        modalidad_carrera: b.modalidad_carrera || 'Semestral',
        tipo_beca: b.tipo_beca || '650',
        academica,
        liderazgo_iglesia,
        practicas_preprofesionales,
        escuela_lideres,
        socioeconomico,
        total,
        total_calificacion: this.obtenerCalificacionLiteralOficial(total),
        observaciones: '',
        debilidades: '',
        comentario_academico: '',
        comentario_iglesia: '',
      } as any);
    }

    return {
      periodo: periodo_nombre,
      total_becarios: becarios_bd.length,
      criterios_oficiales: CRITERIOS_OFICIALES_TABLA,
      rangos_aprobacion: RANGOS_APROBACION_OFICIALES,
      registros: registros_copia,
    };
  }

  async solicitarCodigoTutor(
    dto: SolicitarCodigoTutorDto,
    usuario_actual?: Usuario,
  ): Promise<{
    enviado: boolean;
    codigo?: string;
    expira_en_minutos?: number;
    becario_id: number;
    becario_nombre: string;
    supervisor_id?: number;
    supervisor_nombre: string;
    supervisor_correo: string;
    expira_en_segundos: number;
    mensaje: string;
  }> {
    let becario: Becario | null = null;
    const referencia_id = dto.becario_id || usuario_actual?.id || 1;

    if (this.becario_repo) {
      becario = await this.becario_repo.findOne({
        where: [{ id: referencia_id }, { usuario_id: referencia_id }],
        relations: { usuario: true, supervisor: true },
      });
      if (!becario) {
        becario = await this.becario_repo.findOne({
          where: {},
          relations: { usuario: true, supervisor: true },
          order: { id: 'ASC' },
        });
      }
    }

    const becario_id_clave = becario?.id || referencia_id;
    const becario_nombre = becario?.usuario?.nombre || usuario_actual?.nombre || 'María Catunta Laime';

    // Obtener el supervisor ESPECÍFICO del becario
    let supervisor_usuario: Usuario | null = becario?.supervisor || null;
    if (!supervisor_usuario && becario?.supervisor_id && this.usuario_repo) {
      supervisor_usuario = await this.usuario_repo.findOne({
        where: { id: becario.supervisor_id },
      });
    }
    if (!supervisor_usuario && this.usuario_repo) {
      supervisor_usuario = await this.usuario_repo.findOne({
        where: { rol: Rol.SUPERVISOR },
        order: { id: 'ASC' },
      });
    }

    const supervisor_id = supervisor_usuario?.id;
    const supervisor_nombre = supervisor_usuario?.nombre || 'Angel Javier Ali Paz';
    const supervisor_correo = supervisor_usuario?.correo || 'angel.ali@bumand.bo';

    const codigo = Math.floor(100000 + Math.random() * 900000).toString();
    const expira = Date.now() + 10 * 60 * 1000;

    const registro_codigo = {
      codigo,
      expira,
      supervisor_id,
      supervisor_nombre,
      supervisor_correo,
    };

    this.codigos_tutor.set(becario_id_clave, registro_codigo);
    this.codigos_tutor.set(0, registro_codigo);

    const texto_notificacion = `🔐 Código de autorización para evaluar a ${becario_nombre} (Módulo 03 - Pasantías): ${codigo}. Válido por 10 minutos.`;

    // AHORA: Enviar ÚNICAMENTE al supervisor específico del becario (ya no a los administradores ni a todos los supervisores)
    if (this.notificaciones_servicio && supervisor_id) {
      try {
        await this.notificaciones_servicio.crear({
          usuario_id: supervisor_id,
          tipo: 'evaluacion_codigo_tutor',
          mensaje: texto_notificacion,
        });
      } catch {
        // Continuar si falla la persistencia
      }
    }

    // Notificación en tiempo real dirigida exclusivamente al supervisor específico
    this.tiempo_real_gateway?.notificarCodigoTutor({
      destinatario_rol: Rol.SUPERVISOR,
      destinatario_usuario_id: supervisor_id,
      supervisor_id,
      becario_id: becario_id_clave,
      becario_nombre,
      supervisor_nombre,
      supervisor_correo,
      codigo,
      mensaje: texto_notificacion,
      fecha_envio: new Date().toISOString(),
    });

    const respuesta_base = {
      enviado: true,
      expira_en_minutos: 10,
      becario_id: becario_id_clave,
      becario_nombre,
      supervisor_id,
      supervisor_nombre,
      supervisor_correo,
      expira_en_segundos: 600,
      mensaje: `Se envió una notificación con el código de 6 dígitos a la pantalla de su mentor específico (${supervisor_nombre}).`,
    };

    if (usuario_actual?.rol === Rol.BECARIO) {
      return respuesta_base;
    }

    return {
      ...respuesta_base,
      codigo,
    };
  }

  async verificarCodigoTutor(dto: VerificarCodigoTutorDto): Promise<{
    verificado: boolean;
    valido: boolean;
    metodo: string;
    supervisor_nombre: string;
    supervisor_correo: string;
    mensaje: string;
  }> {
    if (dto.codigo && dto.codigo.trim().length > 0) {
      const codigo_limpio = dto.codigo.trim();
      const ahora = Date.now();

      for (const [clave, valor] of this.codigos_tutor.entries()) {
        if (valor.codigo === codigo_limpio && valor.expira >= ahora) {
          this.codigos_tutor.delete(clave);
          return {
            verificado: true,
            valido: true,
            metodo: 'codigo_notificacion',
            supervisor_nombre: valor.supervisor_nombre,
            supervisor_correo: valor.supervisor_correo,
            mensaje: 'Código verificado correctamente',
          };
        }
      }

      throw new BadRequestException(
        'El código ingresado es incorrecto o ha expirado. Revisa la notificación en la pantalla de su mentor específico o solicita un nuevo código.',
      );
    }

    if (dto.correo && dto.contrasena) {
      const correo_limpio = dto.correo.trim().toLowerCase();
      if (this.usuario_repo) {
        const usuario = await this.usuario_repo.findOne({
          where: [{ correo: correo_limpio }, { correo_alternativo: correo_limpio }],
        });
        if (
          usuario &&
          (usuario.rol === Rol.SUPERVISOR || usuario.rol === Rol.ADMINISTRADOR) &&
          (await compararContrasena(dto.contrasena, usuario.contrasena_hash))
        ) {
          return {
            verificado: true,
            valido: true,
            metodo: 'credenciales',
            supervisor_nombre: usuario.nombre,
            supervisor_correo: usuario.correo,
            mensaje: 'Código verificado correctamente',
          };
        }
      }

      throw new BadRequestException(
        'Credenciales inválidas o la cuenta ingresada no corresponde a un Mentor/Tutor autorizado.',
      );
    }

    throw new BadRequestException(
      'Debes ingresar el código de 6 dígitos enviado por notificación a su mentor o las credenciales del mentor.',
    );
  }

  // ==============================================================
  // MÓDULO DE GESTIÓN Y SEGUIMIENTO PASTORAL / MENTORÍA
  // ==============================================================

  async obtenerCasosPastorales(filtros?: {
    estado?: string;
    becario_id?: number;
    usuario?: Usuario;
  }): Promise<any[]> {
    let ids_mentor_permitidos: Set<number> | null = null;
    if (esRolMentor(filtros?.usuario?.rol)) {
      ids_mentor_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becario_repo,
        filtros?.usuario,
        filtros?.usuario?.id,
        this.usuario_repo,
      );
    }

    if (this.caso_pastoral_repo) {
      try {
        const qb = this.caso_pastoral_repo
          .createQueryBuilder('caso')
          .leftJoinAndSelect('caso.becario', 'becario')
          .leftJoinAndSelect('becario.usuario', 'usuario')
          .leftJoinAndSelect('becario.iglesia', 'iglesia');

        if (filtros?.estado && filtros.estado !== 'todos') {
          qb.andWhere('caso.estado = :estado', { estado: filtros.estado });
        }
        if (filtros?.becario_id) {
          qb.andWhere('caso.becario_id = :becarioId', { becarioId: filtros.becario_id });
        }

        qb.orderBy('caso.created_at', 'DESC');
        let casos = await qb.getMany();
        if (ids_mentor_permitidos && ids_mentor_permitidos.size > 0) {
          casos = casos.filter((c) => ids_mentor_permitidos!.has(c.becario_id));
        }

        if (casos.length > 0) {
          return casos;
        }
      } catch (err) {
        // En caso de que la tabla aún no esté sincronizada, recurre al catálogo institucional
      }
    }

    let por_defecto = this.obtenerCasosPastoralesPorDefecto();
    if (esRolMentor(filtros?.usuario?.rol)) {
      const { nombres } = obtenerSemillaDesignadaMentor(filtros?.usuario, filtros?.usuario?.id);
      const filtrados = por_defecto.filter(
        (c) =>
          (ids_mentor_permitidos && ids_mentor_permitidos.has(c.becario_id)) ||
          nombres.has(normalizarTextoMentor(c.becario?.nombre)),
      );
      por_defecto = filtrados;
    }
    if (filtros?.estado && filtros.estado !== 'todos') {
      return por_defecto.filter((c) => c.estado === filtros.estado);
    }
    return por_defecto;
  }

  obtenerCasosPastoralesPorDefecto(): any[] {
    return [];
  }

  async crearCasoPastoral(dto: {
    becario_id: number;
    observacion_pastoral: string;
    origen?: string;
    prioridad?: PrioridadCasoPastoral;
    plan_accion?: string;
    responsable_nombre?: string;
  }): Promise<CasoSeguimientoPastoral> {
    if (!this.caso_pastoral_repo) {
      throw new BadRequestException('Módulo de casos pastorales no disponible');
    }
    const nuevo = this.caso_pastoral_repo.create({
      becario_id: dto.becario_id,
      observacion_pastoral: dto.observacion_pastoral,
      origen: dto.origen || 'Formulario F-03 (Pastor)',
      prioridad: dto.prioridad || PrioridadCasoPastoral.ALTA,
      plan_accion: dto.plan_accion || null,
      responsable_nombre: dto.responsable_nombre || 'Tutoría Pastoral Diaconía',
      estado: EstadoCasoPastoral.PENDIENTE,
      notas_seguimiento: [],
    });
    return this.caso_pastoral_repo.save(nuevo);
  }

  async gestionarCasoPastoral(
    id: number,
    dto: {
      plan_accion?: string;
      estado?: EstadoCasoPastoral;
      prioridad?: PrioridadCasoPastoral;
      responsable_nombre?: string;
      nueva_nota?: { autor: string; rol_autor: string; contenido: string; acuerdos?: string };
    },
  ): Promise<CasoSeguimientoPastoral> {
    if (!this.caso_pastoral_repo) {
      throw new BadRequestException('Módulo de casos pastorales no disponible');
    }
    const caso = await this.caso_pastoral_repo.findOne({ where: { id }, relations: { becario: true } });
    if (!caso) {
      throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    }
    if (dto.plan_accion !== undefined) caso.plan_accion = dto.plan_accion;
    if (dto.estado !== undefined) caso.estado = dto.estado;
    if (dto.prioridad !== undefined) caso.prioridad = dto.prioridad;
    if (dto.responsable_nombre !== undefined) caso.responsable_nombre = dto.responsable_nombre;

    if (dto.nueva_nota) {
      const notas = Array.isArray(caso.notas_seguimiento) ? [...caso.notas_seguimiento] : [];
      notas.push({
        fecha: new Date().toISOString().split('T')[0],
        autor: dto.nueva_nota.autor || 'Supervisor',
        rol_autor: dto.nueva_nota.rol_autor || 'Tutor',
        contenido: dto.nueva_nota.contenido,
        acuerdos: dto.nueva_nota.acuerdos,
      });
      caso.notas_seguimiento = notas;
    }

    return this.caso_pastoral_repo.save(caso);
  }

  async resolverCasoPastoral(id: number, conclusion: string): Promise<CasoSeguimientoPastoral> {
    if (!this.caso_pastoral_repo) {
      throw new BadRequestException('Módulo de casos pastorales no disponible');
    }
    const caso = await this.caso_pastoral_repo.findOne({ where: { id }, relations: { becario: true } });
    if (!caso) {
      throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    }
    caso.estado = EstadoCasoPastoral.RESUELTO;
    caso.conclusion_resolucion = conclusion || 'Caso superado y convalidado satisfactoriamente.';
    caso.fecha_resolucion = new Date();

    const notas = Array.isArray(caso.notas_seguimiento) ? [...caso.notas_seguimiento] : [];
    notas.push({
      fecha: new Date().toISOString().split('T')[0],
      autor: 'Coordinación Diaconía',
      rol_autor: 'Auditoría Pastoral',
      contenido: `Caso marcado como Resuelto: ${caso.conclusion_resolucion}`,
    });
    caso.notas_seguimiento = notas;

    return this.caso_pastoral_repo.save(caso);
  }

  // ==============================================================
  // GESTIÓN DINÁMICA DE CUESTIONARIOS Y EVALUACIONES (ADMINISTRADOR)
  // ==============================================================

  async listarCuestionarios(): Promise<Cuestionario[]> {
    if (!this.cuestionario_repo) {
      throw new BadRequestException('Repositorio de cuestionarios no disponible');
    }
    const cuestionarios = await this.cuestionario_repo.find({
      relations: { preguntas: true, modulo: true },
      order: { id: 'ASC' },
    });

    if (cuestionarios.length === 0) {
      await this.sembrarCuestionariosBase();
      return this.cuestionario_repo.find({
        relations: { preguntas: true, modulo: true },
        order: { id: 'ASC' },
      });
    }

    return cuestionarios;
  }

  async obtenerCuestionarioPorId(id: number): Promise<Cuestionario> {
    if (!this.cuestionario_repo) {
      throw new BadRequestException('Repositorio de cuestionarios no disponible');
    }
    const cuestionario = await this.cuestionario_repo.findOne({
      where: { id },
      relations: { preguntas: true, modulo: true },
      order: {
        preguntas: {
          numero_orden: 'ASC',
        },
      },
    });
    if (!cuestionario) {
      throw new NotFoundException(`Cuestionario con ID ${id} no encontrado`);
    }
    return cuestionario;
  }

  async crearCuestionario(dto: CrearCuestionarioDto): Promise<Cuestionario> {
    if (!this.cuestionario_repo) {
      throw new BadRequestException('Repositorio de cuestionarios no disponible');
    }
    const existente = await this.cuestionario_repo.findOne({ where: { codigo: dto.codigo } });
    if (existente) {
      throw new BadRequestException(`Ya existe un cuestionario con el código "${dto.codigo}"`);
    }
    const nuevo = this.cuestionario_repo.create({
      codigo: dto.codigo,
      titulo: dto.titulo,
      descripcion: dto.descripcion,
      tipo_evaluador: dto.tipo_evaluador || 'general',
      modulo_id: dto.modulo_id ?? null,
      activo: dto.activo ?? true,
    });
    return this.cuestionario_repo.save(nuevo);
  }

  async actualizarCuestionario(id: number, dto: ActualizarCuestionarioDto): Promise<Cuestionario> {
    const cuestionario = await this.obtenerCuestionarioPorId(id);
    if (dto.codigo && dto.codigo !== cuestionario.codigo) {
      const duplicado = await this.cuestionario_repo?.findOne({ where: { codigo: dto.codigo } });
      if (duplicado) {
        throw new BadRequestException(`Ya existe otro cuestionario con el código "${dto.codigo}"`);
      }
    }
    Object.assign(cuestionario, dto);
    return this.cuestionario_repo!.save(cuestionario);
  }

  async eliminarCuestionario(id: number): Promise<{ mensaje: string }> {
    const cuestionario = await this.obtenerCuestionarioPorId(id);
    await this.cuestionario_repo!.remove(cuestionario);
    return { mensaje: `Cuestionario "${cuestionario.titulo}" eliminado con éxito` };
  }

  async agregarPreguntaCuestionario(
    cuestionario_id: number,
    dto: CrearPreguntaCuestionarioDto,
  ): Promise<PreguntaCuestionario> {
    if (!this.pregunta_cuestionario_repo) {
      throw new BadRequestException('Repositorio de preguntas no disponible');
    }
    await this.obtenerCuestionarioPorId(cuestionario_id);
    const nueva_pregunta = this.pregunta_cuestionario_repo.create({
      cuestionario_id,
      numero_orden: dto.numero_orden,
      seccion: dto.seccion || 'General',
      titulo: dto.titulo || `Pregunta ${dto.numero_orden}`,
      enunciado: dto.enunciado,
      tipo_pregunta: dto.tipo_pregunta || 'likert',
      opciones: dto.opciones || [],
      peso_puntos: dto.peso_puntos ?? 1.0,
      obligatoria: dto.obligatoria ?? true,
      activa: dto.activa ?? true,
    });
    return this.pregunta_cuestionario_repo.save(nueva_pregunta);
  }

  async actualizarPreguntaCuestionario(
    id: number,
    dto: ActualizarPreguntaCuestionarioDto,
  ): Promise<PreguntaCuestionario> {
    if (!this.pregunta_cuestionario_repo) {
      throw new BadRequestException('Repositorio de preguntas no disponible');
    }
    const pregunta = await this.pregunta_cuestionario_repo.findOne({ where: { id } });
    if (!pregunta) {
      throw new NotFoundException(`Pregunta con ID ${id} no encontrada`);
    }
    Object.assign(pregunta, dto);
    return this.pregunta_cuestionario_repo.save(pregunta);
  }

  async eliminarPreguntaCuestionario(id: number): Promise<{ mensaje: string }> {
    if (!this.pregunta_cuestionario_repo) {
      throw new BadRequestException('Repositorio de preguntas no disponible');
    }
    const pregunta = await this.pregunta_cuestionario_repo.findOne({ where: { id } });
    if (!pregunta) {
      throw new NotFoundException(`Pregunta con ID ${id} no encontrada`);
    }
    await this.pregunta_cuestionario_repo.remove(pregunta);
    return { mensaje: 'Pregunta eliminada exitosamente del cuestionario' };
  }

  async sembrarCuestionariosBase(): Promise<void> {
    if (!this.cuestionario_repo || !this.pregunta_cuestionario_repo) return;

    // 1. Cuestionario de Bienestar Universitario (Módulo 5)
    let c_bienestar = await this.cuestionario_repo.findOne({
      where: { codigo: 'BIENESTAR_ESTUDIANTIL' },
    });
    if (!c_bienestar) {
      c_bienestar = await this.cuestionario_repo.save(
        this.cuestionario_repo.create({
          codigo: 'BIENESTAR_ESTUDIANTIL',
          titulo: 'Cuestionario de Bienestar Universitario',
          descripcion:
            'Instrumento de seguimiento integral psicosocial, espiritual y académico para estudiantes becarios BUMAND.',
          tipo_evaluador: 'becario',
          modulo_id: 5,
          activo: true,
        }),
      );

      for (const p of PREGUNTAS_BIENESTAR_DEFECTO) {
        await this.pregunta_cuestionario_repo.save(
          this.pregunta_cuestionario_repo.create({
            cuestionario_id: c_bienestar.id,
            numero_orden: p.numero_orden,
            seccion: p.categoria || 'Bienestar Integral',
            titulo: p.titulo,
            enunciado: p.enunciado,
            tipo_pregunta: 'likert',
            opciones: p.opciones as any,
            peso_puntos: 1.0,
            obligatoria: true,
            activa: true,
          }),
        );
      }
    }

    // 2. Formulario F-03 Evaluación Pastoral (Módulo 1)
    let c_pastoral = await this.cuestionario_repo.findOne({
      where: { codigo: 'F03_PASTORAL' },
    });
    if (!c_pastoral) {
      c_pastoral = await this.cuestionario_repo.save(
        this.cuestionario_repo.create({
          codigo: 'F03_PASTORAL',
          titulo: 'Formulario F-03: Evaluación Pastoral y Vida Eclesial',
          descripcion:
            'Evaluación cualitativa y cuantitativa emitida por el pastor de la iglesia local sobre liderazgo y testimonio.',
          tipo_evaluador: 'pastor',
          modulo_id: 1,
          activo: true,
        }),
      );

      const preguntas_pastoral = [
        {
          numero_orden: 1,
          seccion: 'Vida Espiritual y Devocional',
          titulo: 'Consistencia en la oración y lectura bíblica',
          enunciado: '¿El becario demuestra madurez y constancia en su vida devocional diaria y comunitaria?',
          tipo_pregunta: 'likert',
          opciones: [
            { inciso: 'A', texto: 'Sobresaliente / Modelo para la congregación', puntaje: 100 },
            { inciso: 'B', texto: 'Constante y comprometido', puntaje: 85 },
            { inciso: 'C', texto: 'Regular / Requiere acompañamiento', puntaje: 65 },
            { inciso: 'D', texto: 'Intermitente o ausente', puntaje: 40 },
          ],
        },
        {
          numero_orden: 2,
          seccion: 'Asistencia y Participación en Cultos',
          titulo: 'Puntualidad y asistencia a cultos dominicales y reuniones',
          enunciado: '¿Asiste puntualmente y participa activamente en los cultos semanales y actividades convocadas?',
          tipo_pregunta: 'likert',
          opciones: [
            { inciso: 'A', texto: 'Asistencia 100% puntual y activa', puntaje: 100 },
            { inciso: 'B', texto: 'Asistencia regular con justificaciones válidas', puntaje: 85 },
            { inciso: 'C', texto: 'Inasistencias esporádicas sin aviso', puntaje: 60 },
            { inciso: 'D', texto: 'Falta constante a las reuniones eclesiales', puntaje: 30 },
          ],
        },
        {
          numero_orden: 3,
          seccion: 'Liderazgo y Servicio Diaconal',
          titulo: 'Responsabilidad en ministerios y servicio congregacional',
          enunciado: '¿Ejerce liderazgo con vocación de servicio diaconal, puntualidad y buen testimonio?',
          tipo_pregunta: 'likert',
          opciones: [
            { inciso: 'A', texto: 'Liderazgo activo y propositivo', puntaje: 100 },
            { inciso: 'B', texto: 'Cumple fielmente con sus asignaciones', puntaje: 85 },
            { inciso: 'C', texto: 'Participación pasiva en los ministerios', puntaje: 60 },
            { inciso: 'D', texto: 'Sin involucramiento en ministerios', puntaje: 25 },
          ],
        },
      ];

      for (const pp of preguntas_pastoral) {
        await this.pregunta_cuestionario_repo.save(
          this.pregunta_cuestionario_repo.create({
            cuestionario_id: c_pastoral.id,
            numero_orden: pp.numero_orden,
            seccion: pp.seccion,
            titulo: pp.titulo,
            enunciado: pp.enunciado,
            tipo_pregunta: pp.tipo_pregunta,
            opciones: pp.opciones as any,
            peso_puntos: 1.0,
            obligatoria: true,
            activa: true,
          }),
        );
      }
    }

    // 3. Rúbrica de Prácticas Preprofesionales / Mentor (Módulo 3)
    let c_mentor = await this.cuestionario_repo.findOne({
      where: { codigo: 'MENTOR_PRACTICAS' },
    });
    if (!c_mentor) {
      c_mentor = await this.cuestionario_repo.save(
        this.cuestionario_repo.create({
          codigo: 'MENTOR_PRACTICAS',
          titulo: 'Rúbrica de Evaluación de Prácticas y Tutoría Institucional',
          descripcion:
            'Evaluación de desempeño, puntualidad, ética y competencias profesionales por el tutor/mentor de Diaconía.',
          tipo_evaluador: 'supervisor',
          modulo_id: 3,
          activo: true,
        }),
      );

      const criterios_mentor = [
        {
          numero_orden: 1,
          seccion: 'Desempeño y Calidad Técnica',
          titulo: 'Calidad en las labores asignadas en sede',
          enunciado: '¿El becario demuestra solvencia técnica y calidad en las tareas de su unidad?',
          tipo_pregunta: 'likert',
          opciones: [
            { inciso: '5', texto: 'Excelente / Supera expectativas', puntaje: 100 },
            { inciso: '4', texto: 'Muy Bueno / Cumplimiento óptimo', puntaje: 85 },
            { inciso: '3', texto: 'Bueno / Cumple el estándar básico', puntaje: 70 },
            { inciso: '2', texto: 'Aceptable con observaciones', puntaje: 55 },
            { inciso: '1', texto: 'Deficiente / No cumple', puntaje: 30 },
          ],
        },
        {
          numero_orden: 2,
          seccion: 'Puntualidad y Compromiso',
          titulo: 'Cumplimiento de horario de apoyo institucional',
          enunciado: '¿Registra sus marcaciones a tiempo y cumple la carga horaria comprometida?',
          tipo_pregunta: 'likert',
          opciones: [
            { inciso: '5', texto: 'Puntualidad intachable (0 retrasos)', puntaje: 100 },
            { inciso: '4', texto: 'Puntual con retrasos justificados', puntaje: 85 },
            { inciso: '3', texto: 'Retrasos menores esporádicos', puntaje: 70 },
            { inciso: '2', texto: 'Inasistencias o retrasos frecuentes', puntaje: 50 },
            { inciso: '1', texto: 'Incumplimiento grave de horario', puntaje: 20 },
          ],
        },
      ];

      for (const cm of criterios_mentor) {
        await this.pregunta_cuestionario_repo.save(
          this.pregunta_cuestionario_repo.create({
            cuestionario_id: c_mentor.id,
            numero_orden: cm.numero_orden,
            seccion: cm.seccion,
            titulo: cm.titulo,
            enunciado: cm.enunciado,
            tipo_pregunta: cm.tipo_pregunta,
            opciones: cm.opciones as any,
            peso_puntos: 1.0,
            obligatoria: true,
            activa: true,
          }),
        );
      }
    }

    // 4. Escuela de Líderes CETI (Módulo 4)
    let c_lideres = await this.cuestionario_repo.findOne({
      where: { codigo: 'ESCUELA_LIDERES_CETI' },
    });
    if (!c_lideres) {
      c_lideres = await this.cuestionario_repo.save(
        this.cuestionario_repo.create({
          codigo: 'ESCUELA_LIDERES_CETI',
          titulo: 'Escuela de Líderes: Formación Teológica y Servicio CETI',
          descripcion:
            'Catálogo de las 12 tareas teológicas, ponderación individual y baremo de asistencia presencial de los viernes.',
          tipo_evaluador: 'facilitador',
          modulo_id: 4,
          activo: true,
        }),
      );

      const tareas_ceti = [
        { numero: 1, tema: 'Liderazgo Servidor y Mayordomía Cristiana', ponderacion: 8.33 },
        { numero: 2, tema: 'Misión Integral y Vocación Diaconal', ponderacion: 8.33 },
        { numero: 3, tema: 'Ética Profesional en el Ámbito Financiero y Social', ponderacion: 8.33 },
        { numero: 4, tema: 'Acompañamiento a Grupos Vulnerables', ponderacion: 8.33 },
        { numero: 5, tema: 'Resolución de Conflictos en la Comunidad Eclesial', ponderacion: 8.33 },
        { numero: 6, tema: 'Diseño y Planificación de Proyectos de Servicio', ponderacion: 8.33 },
        { numero: 7, tema: 'Oración, Intercesión y Vida Devocional Comunitaria', ponderacion: 8.33 },
        { numero: 8, tema: 'Comunicación Asertiva y Testimonio Universitario', ponderacion: 8.33 },
        { numero: 9, tema: 'Finanzas Personales Bíblicas y Responsabilidad', ponderacion: 8.33 },
        { numero: 10, tema: 'Salud Mental y Manejo del Estrés en Época Académica', ponderacion: 8.33 },
        { numero: 11, tema: 'Discipulado Generacional y Mentoría a Nuevos Becarios', ponderacion: 8.33 },
        { numero: 12, tema: 'Evaluación Integral de Impacto Comunitario', ponderacion: 8.37 },
      ];

      for (const t of tareas_ceti) {
        await this.pregunta_cuestionario_repo.save(
          this.pregunta_cuestionario_repo.create({
            cuestionario_id: c_lideres.id,
            numero_orden: t.numero,
            seccion: 'Tareas Teológicas Semestrales CETI',
            titulo: t.tema,
            enunciado: `Presentación y aprobación de informe práctico sobre "${t.tema}".`,
            tipo_pregunta: 'escala_numerica',
            opciones: [
              { inciso: 'Aprobado', texto: 'Tarea presentada con solvencia y aplicabilidad práctica', puntaje: 100 },
              { inciso: 'Regular', texto: 'Presentación parcial con observaciones teológicas', puntaje: 70 },
              { inciso: 'No Presentado', texto: 'Incumplimiento de entrega en la fecha convocada', puntaje: 0 },
            ],
            peso_puntos: t.ponderacion,
            obligatoria: true,
            activa: true,
          }),
        );
      }
    }
  }

  async obtenerBecariosAsignadosModulo3(usuario: Usuario, periodo_id?: number) {
    let becarios: Becario[] = [];
    if (this.becario_repo) {
      if (esRolMentor(usuario?.rol)) {
        becarios = await obtenerBecariosDesignadosMentor(
          this.becario_repo,
          usuario,
          usuario.id,
          this.usuario_repo,
        );
      } else {
        becarios = await this.becario_repo.find({
          relations: { usuario: true, supervisor: true },
          order: { nombre: 'ASC' },
        });
      }
    }

    let periodo_activo_id = periodo_id;
    if (!periodo_activo_id) {
      const periodo_activo = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_activo) periodo_activo_id = periodo_activo.id;
    }
    if (!periodo_activo_id) periodo_activo_id = 2;

    const resultados: any[] = [];
    for (const b of becarios) {
      const evaluacion = await this.evaluacion_repo.findOne({
        where: { becario_id: b.id, modulo_id: 3, periodo_id: periodo_activo_id },
      });
      const datos_form = (evaluacion?.datos_formulario as Record<string, any>) || null;
      resultados.push({
        becario_id: b.id,
        nombre: b.usuario?.nombre || b.nombre,
        carrera: b.carrera,
        universidad: b.universidad,
        ci: b.ci,
        supervisor_id: b.supervisor_id,
        evaluacion_id: evaluacion?.id || null,
        evaluado: !!evaluacion,
        puntaje: evaluacion && evaluacion.puntaje !== null ? Number(evaluacion.puntaje) : null,
        estado: evaluacion ? evaluacion.estado : EstadoEvaluacion.PENDIENTE,
        datos_formulario: datos_form,
        modalidad_llenado: datos_form?.modalidad_llenado || null,
        fecha_evaluacion: evaluacion?.fecha_evaluacion || null,
        token_qr: this.generarTokenQrMentor(b.id, periodo_activo_id),
      });
    }

    return resultados;
  }

  private obtenerSecretoQrMentor(): string {
    const secreto =
      this.config_servicio?.get<string>('JWT_SECRET')?.trim() ||
      process.env.JWT_SECRET?.trim();
    if (!secreto) {
      throw new InternalServerErrorException(
        'Configuración de seguridad JWT_SECRET ausente para tokens QR.',
      );
    }
    return secreto;
  }

  private generarTokenQrMentor(becario_id: number, periodo_id = 2): string {
    const secreto = this.obtenerSecretoQrMentor();
    const exp = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
    const payload = {
      becario_id,
      periodo_id,
      tipo: 'mentor_qr',
      exp,
    };
    const payload_b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const firma_b64 = createHmac('sha256', secreto)
      .update(payload_b64)
      .digest('base64url');
    return `${payload_b64}.${firma_b64}`;
  }

  private verificarTokenQrMentor(
    token: string | undefined,
    becario_id: number,
    periodo_id?: number,
  ): { becario_id: number; periodo_id: number; tipo: string; exp: number } {
    if (!token || token.trim().length === 0) {
      throw new ForbiddenException('El token de verificación QR es obligatorio.');
    }

    const partes = token.trim().split('.');
    if (partes.length !== 2 || !partes[0] || !partes[1]) {
      throw new ForbiddenException('El código QR escaneado es inválido o fue alterado.');
    }

    const [payload_b64, firma_recibida] = partes;
    const secreto = this.obtenerSecretoQrMentor();
    const firma_esperada = createHmac('sha256', secreto)
      .update(payload_b64)
      .digest('base64url');

    const buf_recibida = Buffer.from(firma_recibida, 'utf8');
    const buf_esperada = Buffer.from(firma_esperada, 'utf8');
    if (
      buf_recibida.length !== buf_esperada.length ||
      !timingSafeEqual(buf_recibida, buf_esperada)
    ) {
      throw new ForbiddenException('El código QR escaneado es inválido o fue alterado.');
    }

    let payload: { becario_id?: number; periodo_id?: number; tipo?: string; exp?: number };
    try {
      payload = JSON.parse(Buffer.from(payload_b64, 'base64url').toString('utf8'));
    } catch {
      throw new ForbiddenException('El código QR escaneado es inválido o fue alterado.');
    }

    if (payload?.tipo !== 'mentor_qr' || typeof payload?.exp !== 'number') {
      throw new ForbiddenException('El código QR escaneado es inválido o fue alterado.');
    }

    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      throw new ForbiddenException('El código QR ha expirado. Solicita un nuevo código QR.');
    }

    if (Number(payload.becario_id) !== Number(becario_id)) {
      throw new ForbiddenException('El código QR no corresponde al becario indicado.');
    }

    if (
      periodo_id !== undefined &&
      payload.periodo_id !== undefined &&
      Number(payload.periodo_id) !== Number(periodo_id)
    ) {
      throw new ForbiddenException('El código QR pertenece a otro periodo de evaluación.');
    }

    return {
      becario_id: Number(payload.becario_id),
      periodo_id: Number(payload.periodo_id ?? 2),
      tipo: payload.tipo,
      exp: payload.exp,
    };
  }

  async obtenerMiQrModulo3(usuario: Usuario) {
    if (!this.becario_repo) {
      throw new NotFoundException('Repositorio de becarios no disponible.');
    }

    let becario = await this.becario_repo.findOne({
      where: { usuario_id: usuario.id },
      relations: { usuario: true, supervisor: true },
    });
    if (!becario && usuario.rol !== Rol.BECARIO) {
      becario = await this.becario_repo.findOne({
        where: {},
        relations: { usuario: true, supervisor: true },
        order: { id: 'ASC' },
      });
    }
    if (!becario) {
      throw new NotFoundException('Expediente de becario no encontrado para este usuario.');
    }

    const periodo_activo_mi_qr = await this.obtenerPeriodoAbiertoVigente();
    const periodo_activo_id = periodo_activo_mi_qr ? periodo_activo_mi_qr.id : 2;

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id: becario.id, modulo_id: 3, periodo_id: periodo_activo_id },
    });

    const token_qr = this.generarTokenQrMentor(becario.id, periodo_activo_id);
    const url_frontend_raw =
      this.config_servicio?.get<string>('FRONTEND_URL')?.trim() ||
      process.env.FRONTEND_URL?.trim() ||
      'https://bummand-frontend.vercel.app';
    const url_frontend = url_frontend_raw.replace(/\/+$/, '');
    const qr_url = `${url_frontend}/evaluar-mentor?becario_id=${becario.id}&token=${token_qr}`;

    return {
      becario_id: becario.id,
      nombre: becario.usuario?.nombre || becario.nombre || usuario.nombre,
      supervisor_nombre: becario.supervisor?.nombre || 'Mentor asignado',
      evaluado: !!evaluacion,
      estado: evaluacion?.estado || EstadoEvaluacion.PENDIENTE,
      fecha_evaluacion: evaluacion?.fecha_evaluacion || null,
      token_qr,
      qr_url,
    };
  }

  async validarQrMentor(
    becario_id: number,
    token: string | undefined,
    usuario?: Usuario,
    periodo_id?: number,
  ) {
    if (usuario && !esRolMentor(usuario.rol) && usuario.rol !== Rol.ADMINISTRADOR) {
      throw new ForbiddenException(
        'Acceso exclusivo para Mentores/Supervisores o Administración.',
      );
    }

    if (!this.becario_repo) {
      throw new NotFoundException('Repositorio de becarios no disponible.');
    }

    const becario = await this.becario_repo.findOne({
      where: { id: becario_id },
      relations: { usuario: true, supervisor: true, lugar_practica: true },
    });
    if (!becario) {
      throw new NotFoundException('Becario no encontrado.');
    }

    const token_verificado = this.verificarTokenQrMentor(token, becario.id, periodo_id);
    const periodo_efectivo = periodo_id ?? token_verificado.periodo_id;

    if (usuario && esRolMentor(usuario.rol)) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        usuario.id,
        this.usuario_repo,
      );
      if (!designados.some((b) => b.id === becario.id)) {
        throw new ForbiddenException(
          'Este becario pertenece a otro Mentor/Supervisor. Solo puedes evaluar a tus becarios asignados.',
        );
      }
    }

    const [detalle, periodo_info] = await Promise.all([
      this.obtenerEvaluacionModulo3Becario(becario.id, periodo_efectivo, usuario),
      this.periodo_repo?.findOne
        ? this.periodo_repo.findOne({ where: { id: periodo_efectivo } })
        : Promise.resolve(null),
    ]);

    return {
      becario_id: becario.id,
      periodo_id: periodo_efectivo,
      periodo_nombre: periodo_info?.nombre || null,
      nombre: becario.usuario?.nombre || becario.nombre || 'Becario',
      carrera: becario.carrera,
      universidad: becario.universidad,
      unidad: becario.unidad || becario.lugar_practica?.nombre || 'Oficina Central',
      supervisor_id: becario.supervisor_id ?? becario.supervisor?.id ?? null,
      supervisor_nombre: becario.supervisor?.nombre || usuario?.nombre || 'Mentor asignado',
      evaluado: detalle.evaluado,
      estado: detalle.evaluacion?.estado || EstadoEvaluacion.PENDIENTE,
      evaluacion_id: detalle.evaluacion?.id || null,
      datos_formulario: detalle.datos_formulario,
      acceso_publico_qr: !usuario,
      preguntas_escala: PREGUNTAS_MENTOR_ESCALA,
      preguntas_abiertas: PREGUNTAS_ABIERTAS_MENTOR,
    };
  }

  async obtenerEvaluacionModulo3Becario(becario_id: number, periodo_id?: number, usuario?: Usuario) {
    let periodo_activo_id = periodo_id;
    if (!periodo_activo_id) {
      const periodo_activo = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_activo) periodo_activo_id = periodo_activo.id;
    }
    if (!periodo_activo_id) periodo_activo_id = 2;

    if (usuario && esRolMentor(usuario.rol) && this.becario_repo && typeof this.becario_repo.find === 'function') {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        usuario.id,
        this.usuario_repo,
      );
      if (!designados.some((b) => b.id === becario_id)) {
        throw new ForbiddenException('Este becario no está asignado a su supervisión.');
      }
    }

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, modulo_id: 3, periodo_id: periodo_activo_id },
      relations: { becario: true, evaluador: true, periodo: true },
    });

    if (usuario?.rol === Rol.BECARIO) {
      return {
        evaluacion: null,
        datos_formulario: null,
        evaluado: !!evaluacion,
        estado: evaluacion?.estado || EstadoEvaluacion.PENDIENTE,
        fecha_evaluacion: evaluacion?.fecha_evaluacion || null,
        modalidad_llenado: null,
        restringido_becario: true,
      };
    }

    return {
      evaluacion,
      datos_formulario: evaluacion?.datos_formulario || null,
      evaluado: !!evaluacion,
      modalidad_llenado: (evaluacion?.datos_formulario as any)?.modalidad_llenado || null,
    };
  }

  async validarSubidaDocumentoAcademico(
    dto: SubirDocumentoAcademicoDto,
    usuario: Usuario,
  ): Promise<{ becario_id: number; periodo_id: number; evaluacion: Evaluacion | null }> {
    let becario_id = dto.becario_id;
    if (usuario.rol === Rol.BECARIO) {
      if (this.becario_repo) {
        const becario = await this.becario_repo.findOne({ where: { usuario_id: usuario.id } });
        if (becario) {
          becario_id = becario.id;
        }
      }
      if (!becario_id) {
        becario_id = usuario.id;
      }
    } else if (!becario_id) {
      becario_id = 1;
    }

    const periodo_id = await this.resolverPeriodoIdReal(dto.periodo_id, true);

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, periodo_id, modulo_id: 2 },
    });

    if (evaluacion) {
      const ya_finalizada =
        evaluacion.estado === EstadoEvaluacion.COMPLETADO ||
        evaluacion.estado === EstadoEvaluacion.PRE_EVALUADO;

      if (ya_finalizada) {
        throw new ConflictException('El formulario ya fue enviado en este periodo');
      }

      if (this.esEvaluacionYaEnviada(evaluacion.estado)) {
        const datos_form = ((evaluacion.datos_formulario || {}) as Record<string, any>);
        const permite_resubida_en_observacion =
          datos_form.reapertura_por_observacion === true &&
          !datos_form.documentos_resubidos_en_observacion?.[dto.tipo_documento];

        if (!permite_resubida_en_observacion) {
          const url_record = evaluacion.archivo_record_academico;
          const url_historial = evaluacion.archivo_historial_academico;

          const existe_record = Boolean(url_record)
            ? this.almacenamiento_servicio
              ? await this.almacenamiento_servicio.existeArchivoPorUrl(url_record)
              : true
            : false;
          const existe_historial = Boolean(url_historial)
            ? this.almacenamiento_servicio
              ? await this.almacenamiento_servicio.existeArchivoPorUrl(url_historial)
              : true
            : false;

          const ambos_documentos_validos = existe_record && existe_historial;
          const mismo_documento_repetido =
            (dto.tipo_documento === 'record_academico' && existe_record) ||
            (dto.tipo_documento === 'historial_academico' && existe_historial);

          if (ambos_documentos_validos || mismo_documento_repetido) {
            throw new ConflictException('El formulario ya fue enviado en este periodo');
          }
        }
      }
    }

    return { becario_id, periodo_id, evaluacion };
  }

  async subirDocumentoAcademico(
    dto: SubirDocumentoAcademicoDto,
    archivo: {
      filename?: string;
      originalname?: string;
      size?: number;
      path?: string;
      url?: string;
    },
    usuario: Usuario,
  ): Promise<Evaluacion> {
    if (!archivo) {
      throw new BadRequestException('Se requiere adjuntar un archivo válido');
    }

    let { becario_id, periodo_id, evaluacion } = await this.validarSubidaDocumentoAcademico(
      dto,
      usuario,
    );

    const archivo_nombre = archivo.originalname || archivo.filename || 'documento.pdf';
    const archivo_url =
      archivo.url ||
      (archivo.filename
        ? `/uploads/academicos/${archivo.filename}`
        : archivo.path || `/uploads/academicos/${archivo_nombre}`);
    const tamano_formateado = archivo.size ? `${(archivo.size / 1024).toFixed(1)} KB` : '1.0 MB';

    let evaluador_id = 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.BECARIO } });
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: 'Autoevaluación Becario',
          tipo: TipoEvaluador.BECARIO,
          correo: 'becario@diaconia.bo',
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    const datos_previos = (evaluacion?.datos_formulario as Record<string, any>) || {};
    const metadata_documento = {
      url: archivo_url,
      nombre: archivo_nombre,
      tamano: tamano_formateado,
      fecha_subida: new Date().toISOString(),
      subido_por_usuario_id: usuario.id,
    };

    const es_record = dto.tipo_documento === 'record_academico';
    const url_record_final = es_record
      ? archivo_url
      : evaluacion?.archivo_record_academico ?? datos_previos.archivo_record_academico ?? null;
    const url_historial_final = !es_record
      ? archivo_url
      : evaluacion?.archivo_historial_academico ?? datos_previos.archivo_historial_academico ?? null;
    const nombre_record_final = es_record
      ? archivo_nombre
      : datos_previos.record_academico_nombre ||
        datos_previos.documentos?.record_academico?.nombre ||
        datos_previos.record_academico?.nombre ||
        '';
    const nombre_historial_final = !es_record
      ? archivo_nombre
      : datos_previos.historial_academico_nombre ||
        datos_previos.documentos?.historial_academico?.nombre ||
        datos_previos.historial_academico?.nombre ||
        '';

    const es_reapertura_observacion =
      evaluacion?.estado === EstadoEvaluacion.OBSERVADO ||
      datos_previos.reapertura_por_observacion === true;

    const nuevos_datos_formulario = {
      ...datos_previos,
      documentos: {
        ...(datos_previos.documentos || {}),
        [es_record ? 'record_academico' : 'historial_academico']: metadata_documento,
      },
      [dto.tipo_documento]: metadata_documento,
      archivo_record_academico: url_record_final,
      archivo_historial_academico: url_historial_final,
      record_academico_nombre: nombre_record_final,
      historial_academico_nombre: nombre_historial_final,
      ultimo_documento_subido: dto.tipo_documento,
      fecha_actualizacion_documentos: new Date().toISOString(),
      ...(es_reapertura_observacion
        ? {
            reapertura_por_observacion: true,
            documentos_resubidos_en_observacion: {
              ...(datos_previos.documentos_resubidos_en_observacion || {}),
              [dto.tipo_documento]: true,
            },
          }
        : {}),
    };

    if (!evaluacion) {
      evaluacion = this.evaluacion_repo.create({
        becario_id,
        periodo_id,
        modulo_id: 2,
        evaluador_id,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        observaciones: `Documento ${dto.tipo_documento === 'record_academico' ? 'Récord Académico' : 'Historial Académico'} subido para revisión directa por Administración Central.`,
        archivo_record_academico: dto.tipo_documento === 'record_academico' ? archivo_url : null,
        archivo_historial_academico: dto.tipo_documento === 'historial_academico' ? archivo_url : null,
        datos_formulario: nuevos_datos_formulario,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion.estado = EstadoEvaluacion.EN_REVISION_ADMINISTRACION;
      if (dto.tipo_documento === 'record_academico') {
        evaluacion.archivo_record_academico = archivo_url;
      } else {
        evaluacion.archivo_historial_academico = archivo_url;
      }
      evaluacion.datos_formulario = nuevos_datos_formulario;
      evaluacion.observaciones = `Documento ${dto.tipo_documento === 'record_academico' ? 'Récord Académico' : 'Historial Académico'} actualizado. En revisión directa por Administración Central.`;
      evaluacion.fecha_evaluacion = new Date();
    }

    if (this.documento_semestral_repo) {
      const tipo_semestral =
        dto.tipo_documento === 'record_academico'
          ? TipoDocumentoSemestral.KARDEX
          : TipoDocumentoSemestral.PROGRAMACION_NUEVA;

      await this.documento_semestral_repo.delete({
        becario_id,
        periodo_id,
        tipo_documento: tipo_semestral,
      });

      await this.documento_semestral_repo.save(
        this.documento_semestral_repo.create({
          becario_id,
          periodo_id,
          tipo_documento: tipo_semestral,
          url_archivo: archivo_url,
          nombre_archivo: archivo_nombre,
          tamano_archivo: tamano_formateado,
          estado: EstadoDocumentoSemestral.EN_REVISION,
        }),
      );
    }

    const guardada = await this.evaluacion_repo.save(evaluacion);
    Object.assign(guardada, {
      record_academico: guardada.archivo_record_academico,
      historial_academico: guardada.archivo_historial_academico,
    });
    return guardada;
  }

  async eliminarDocumentoAcademico(documento_id: number): Promise<{
    eliminado: boolean;
    documento_id: number;
    becario_id: number;
    periodo_id: number;
    tipo_documento: TipoDocumentoSemestral;
    archivo_eliminado: boolean;
    evaluacion_eliminada: boolean;
    estado_evaluacion: EstadoEvaluacion | null;
    mensaje: string;
  }> {
    if (!this.documento_semestral_repo) {
      throw new InternalServerErrorException(
        'Repositorio de documentos semestrales no disponible',
      );
    }

    const documento = await this.documento_semestral_repo.findOne({
      where: { id: documento_id },
    });

    if (!documento) {
      throw new NotFoundException(
        `No se encontró el documento académico con ID ${documento_id}`,
      );
    }

    const archivo_eliminado =
      (await this.almacenamiento_servicio?.eliminarArchivoPorUrl(
        documento.url_archivo,
      )) ?? false;

    await this.documento_semestral_repo.delete({ id: documento.id });

    const documentos_restantes = await this.documento_semestral_repo.find({
      where: {
        becario_id: documento.becario_id,
        periodo_id: documento.periodo_id,
      },
    });

    const evaluacion = await this.evaluacion_repo.findOne({
      where: {
        becario_id: documento.becario_id,
        periodo_id: documento.periodo_id,
        modulo_id: 2,
      },
    });

    let evaluacion_eliminada = false;
    let estado_evaluacion: EstadoEvaluacion | null = null;

    if (evaluacion) {
      const datos_form: Record<string, any> = {
        ...((evaluacion.datos_formulario as Record<string, any>) || {}),
      };
      const docs_obj: Record<string, any> =
        datos_form.documentos && typeof datos_form.documentos === 'object'
          ? { ...datos_form.documentos }
          : {};
      const resubidos_obj: Record<string, any> =
        datos_form.documentos_resubidos_en_observacion &&
        typeof datos_form.documentos_resubidos_en_observacion === 'object'
          ? { ...datos_form.documentos_resubidos_en_observacion }
          : {};

      if (documento.tipo_documento === TipoDocumentoSemestral.KARDEX) {
        evaluacion.archivo_record_academico = null;
        if (evaluacion.archivo_pdf === documento.url_archivo) {
          evaluacion.archivo_pdf = null as unknown as string;
        }
        datos_form.archivo_record_academico = null;
        datos_form.record_academico_nombre = '';
        delete datos_form.record_academico;
        delete datos_form.archivo_kardex_url;
        delete datos_form.nombre_kardex;
        delete datos_form.kardex_id;
        delete docs_obj.record_academico;
        delete docs_obj.kardex_url;
        delete docs_obj.kardex_nombre;
        delete docs_obj.tamano_kardex;
        delete resubidos_obj.record_academico;
      } else if (
        documento.tipo_documento === TipoDocumentoSemestral.PROGRAMACION_NUEVA
      ) {
        evaluacion.archivo_historial_academico = null;
        if (evaluacion.archivo_pdf === documento.url_archivo) {
          evaluacion.archivo_pdf = null as unknown as string;
        }
        datos_form.archivo_historial_academico = null;
        datos_form.historial_academico_nombre = '';
        delete datos_form.historial_academico;
        delete datos_form.archivo_programacion_url;
        delete datos_form.nombre_programacion;
        delete datos_form.programacion_id;
        delete docs_obj.historial_academico;
        delete docs_obj.programacion_url;
        delete docs_obj.programacion_nombre;
        delete docs_obj.tamano_programacion;
        delete resubidos_obj.historial_academico;
      } else if (
        documento.tipo_documento === TipoDocumentoSemestral.CARNET_IDENTIDAD
      ) {
        delete docs_obj.carnet_renovado_url;
        delete docs_obj.carnet_renovado_nombre;
        delete docs_obj.carnet_url;
        delete docs_obj.carnet_nombre;
        delete docs_obj.tamano_carnet;
      } else if (evaluacion.archivo_pdf === documento.url_archivo) {
        evaluacion.archivo_pdf = null as unknown as string;
      }

      const queda_otro_documento =
        (documentos_restantes || []).length > 0 ||
        Boolean(evaluacion.archivo_record_academico) ||
        Boolean(evaluacion.archivo_historial_academico);
      const promedio_num =
        evaluacion.promedio_academico !== null &&
        evaluacion.promedio_academico !== undefined
          ? Number(evaluacion.promedio_academico)
          : 0;
      const tiene_promedio_real =
        Number.isFinite(promedio_num) && promedio_num > 0;
      const esta_completado =
        evaluacion.estado === EstadoEvaluacion.COMPLETADO;

      if (!queda_otro_documento && !tiene_promedio_real && !esta_completado) {
        await this.evaluacion_repo.delete({ id: evaluacion.id });
        evaluacion_eliminada = true;
        estado_evaluacion = null;
      } else {
        datos_form.documentos = docs_obj;
        datos_form.reapertura_por_observacion = true;
        datos_form.promedio_actualizado_en_observacion = false;
        datos_form.documentos_resubidos_en_observacion = resubidos_obj;
        evaluacion.datos_formulario = datos_form;
        evaluacion.estado = EstadoEvaluacion.OBSERVADO;
        evaluacion.observaciones =
          'Documento académico eliminado por Administración. Puedes volver a subir el archivo correspondiente.';
        await this.evaluacion_repo.save(evaluacion);
        estado_evaluacion = evaluacion.estado;
      }
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'academica_documento_eliminado',
      modulo_id: 2,
      becario_id: documento.becario_id,
      periodo_id: documento.periodo_id,
      documento_id: documento.id,
      tipo_documento: documento.tipo_documento,
      evaluacion_eliminada,
    });

    return {
      eliminado: true,
      documento_id: documento.id,
      becario_id: documento.becario_id,
      periodo_id: documento.periodo_id,
      tipo_documento: documento.tipo_documento,
      archivo_eliminado,
      evaluacion_eliminada,
      estado_evaluacion,
      mensaje: evaluacion_eliminada
        ? 'Documento académico eliminado y expediente reiniciado correctamente.'
        : 'Documento académico eliminado correctamente. El becario quedó habilitado para volver a subirlo.',
    };
  }

  async reiniciarEvaluacionAcademicaBecario(
    becario_id_entrada: number,
    periodo_id?: number,
  ): Promise<{
    eliminado: boolean;
    becario_id: number;
    periodo_id: number;
    documentos_eliminados: number;
    evaluacion_eliminada: boolean;
    mensaje: string;
  }> {
    const becario_id = await this.resolverBecarioIdParaConsulta(
      becario_id_entrada,
    );
    const periodo_id_real = await this.resolverPeriodoIdReal(
      periodo_id,
      !periodo_id,
    );

    const documentos = this.documento_semestral_repo
      ? await this.documento_semestral_repo.find({
          where: { becario_id, periodo_id: periodo_id_real },
        })
      : [];

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, periodo_id: periodo_id_real, modulo_id: 2 },
    });

    const urls_a_eliminar = new Set<string>();
    for (const doc of documentos || []) {
      if (doc.url_archivo && doc.url_archivo.trim()) {
        urls_a_eliminar.add(doc.url_archivo.trim());
      }
    }

    if (evaluacion) {
      const datos_form = (evaluacion.datos_formulario || {}) as Record<
        string,
        any
      >;
      const candidatas = [
        evaluacion.archivo_record_academico,
        evaluacion.archivo_historial_academico,
        evaluacion.archivo_pdf,
        datos_form.archivo_record_academico,
        datos_form.archivo_historial_academico,
        datos_form.documentos?.record_academico?.url,
        datos_form.documentos?.historial_academico?.url,
        datos_form.documentos?.kardex_url,
        datos_form.documentos?.programacion_url,
        datos_form.documentos?.carnet_renovado_url,
      ];
      for (const candidata of candidatas) {
        if (typeof candidata === 'string' && candidata.trim()) {
          urls_a_eliminar.add(candidata.trim());
        }
      }
    }

    for (const url of urls_a_eliminar) {
      await this.almacenamiento_servicio?.eliminarArchivoPorUrl(url);
    }

    const documentos_eliminados = (documentos || []).length;
    if (this.documento_semestral_repo && documentos_eliminados > 0) {
      await this.documento_semestral_repo.delete({
        becario_id,
        periodo_id: periodo_id_real,
      });
    }

    let evaluacion_eliminada = false;
    if (evaluacion) {
      await this.evaluacion_repo.delete({ id: evaluacion.id });
      evaluacion_eliminada = true;
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'academica_reiniciada',
      modulo_id: 2,
      becario_id,
      periodo_id: periodo_id_real,
      documentos_eliminados,
      evaluacion_eliminada,
    });

    return {
      eliminado: true,
      becario_id,
      periodo_id: periodo_id_real,
      documentos_eliminados,
      evaluacion_eliminada,
      mensaje: `Evaluación académica del becario reiniciada correctamente (${documentos_eliminados} documento(s) eliminado(s)).`,
    };
  }

  async revertirAprobacionF03(
    becario_id_entrada: number,
    periodo_id?: number,
  ): Promise<{
    exito: boolean;
    revertido: boolean;
    becario_id: number;
    periodo_id: number;
    estado: EstadoEvaluacion;
    mensaje: string;
  }> {
    const becario_id = await this.resolverBecarioIdParaConsulta(
      becario_id_entrada,
    );
    const periodo_id_real = await this.resolverPeriodoIdReal(
      periodo_id,
      !periodo_id,
    );

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, periodo_id: periodo_id_real, modulo_id: 1 },
    });

    if (!evaluacion) {
      throw new NotFoundException(
        'No existe una evaluación F-03 registrada para revertir.',
      );
    }

    const detalle_pastor =
      this.evaluacion_pastor_repo
        ? await this.evaluacion_pastor_repo.findOne({
            where: { evaluacion_id: evaluacion.id },
          })
        : null;

    const tiene_pdf = Boolean(
      evaluacion.archivo_pdf ||
        (evaluacion.datos_formulario as Record<string, any>)
          ?.documento_firmado_f03?.url,
    );
    const nuevo_estado =
      tiene_pdf || Boolean(detalle_pastor)
        ? EstadoEvaluacion.EN_REVISION_ADMINISTRACION
        : EstadoEvaluacion.BORRADOR;

    evaluacion.estado = nuevo_estado;
    evaluacion.puntaje = null as unknown as number;
    evaluacion.datos_formulario = {
      ...((evaluacion.datos_formulario as Record<string, any>) || {}),
      convalidado: false,
      aprobacion_revertida_en: new Date().toISOString(),
    };
    await this.evaluacion_repo.save(evaluacion);

    if (detalle_pastor && this.evaluacion_pastor_repo) {
      detalle_pastor.campos_formulario = {
        ...((detalle_pastor.campos_formulario as Record<string, any>) || {}),
        convalidado: false,
      };
      await this.evaluacion_pastor_repo.save(detalle_pastor);
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'f03_aprobacion_revertida',
      modulo_id: 1,
      becario_id,
      periodo_id: periodo_id_real,
      estado: nuevo_estado,
      convalidado: false,
    });

    return {
      exito: true,
      revertido: true,
      becario_id,
      periodo_id: periodo_id_real,
      estado: nuevo_estado,
      mensaje:
        'Aprobación del Formulario F-03 revertida correctamente. Se conservaron las respuestas y el documento firmado.',
    };
  }

  async eliminarDocumentoFirmadoF03(
    becario_id_entrada: number,
    periodo_id?: number,
  ): Promise<{
    eliminado: boolean;
    becario_id: number;
    periodo_id: number;
    archivo_eliminado: boolean;
    mensaje: string;
  }> {
    const becario_id = await this.resolverBecarioIdParaConsulta(
      becario_id_entrada,
    );
    const periodo_id_real = await this.resolverPeriodoIdReal(
      periodo_id,
      !periodo_id,
    );

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, periodo_id: periodo_id_real, modulo_id: 1 },
    });

    const detalle_pastor =
      evaluacion && this.evaluacion_pastor_repo
        ? await this.evaluacion_pastor_repo.findOne({
            where: { evaluacion_id: evaluacion.id },
          })
        : null;

    const urls_a_eliminar = new Set<string>();
    const datos_form = (evaluacion?.datos_formulario || {}) as Record<
      string,
      any
    >;
    const candidatas = [
      evaluacion?.archivo_pdf,
      datos_form?.documento_firmado_f03?.url,
      detalle_pastor?.campos_formulario?.documento_firmado_url,
    ];
    for (const candidata of candidatas) {
      if (typeof candidata === 'string' && candidata.trim()) {
        urls_a_eliminar.add(candidata.trim());
      }
    }

    let archivo_eliminado = false;
    for (const url of urls_a_eliminar) {
      const borrado =
        (await this.almacenamiento_servicio?.eliminarArchivoPorUrl(url)) ??
        false;
      if (borrado) {
        archivo_eliminado = true;
      }
    }

    if (detalle_pastor && this.evaluacion_pastor_repo) {
      const campos_limpios: Record<string, any> = {
        ...((detalle_pastor.campos_formulario as Record<string, any>) || {}),
      };
      delete campos_limpios.documento_firmado_url;
      delete campos_limpios.documento_firmado_nombre;
      delete campos_limpios.documento_firmado_mime;
      delete campos_limpios.documento_firmado_tamano;
      delete campos_limpios.documento_firmado_fecha;
      campos_limpios.convalidado = false;
      detalle_pastor.campos_formulario = campos_limpios;
      await this.evaluacion_pastor_repo.save(detalle_pastor);
    }

    if (evaluacion) {
      evaluacion.archivo_pdf = null as unknown as string;
      const nuevos_datos: Record<string, any> = {
        ...((evaluacion.datos_formulario as Record<string, any>) || {}),
      };
      delete nuevos_datos.documento_firmado_f03;
      evaluacion.datos_formulario = nuevos_datos;
      if (evaluacion.estado === EstadoEvaluacion.COMPLETADO) {
        evaluacion.estado = EstadoEvaluacion.BORRADOR;
      }
      await this.evaluacion_repo.save(evaluacion);
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'f03_documento_firmado_eliminado',
      modulo_id: 1,
      becario_id,
      periodo_id: periodo_id_real,
      archivo_eliminado,
    });

    return {
      eliminado: true,
      becario_id,
      periodo_id: periodo_id_real,
      archivo_eliminado,
      mensaje:
        'Documento firmado F-03 eliminado correctamente. El becario quedó habilitado para volver a subirlo.',
    };
  }

  async reiniciarEvaluacionF03Becario(
    becario_id_entrada: number,
    periodo_id?: number,
  ): Promise<{
    eliminado: boolean;
    becario_id: number;
    periodo_id: number;
    evaluacion_eliminada: boolean;
    mensaje: string;
  }> {
    const becario_id = await this.resolverBecarioIdParaConsulta(
      becario_id_entrada,
    );
    const periodo_id_real = await this.resolverPeriodoIdReal(
      periodo_id,
      !periodo_id,
    );

    const evaluacion = await this.evaluacion_repo.findOne({
      where: { becario_id, periodo_id: periodo_id_real, modulo_id: 1 },
    });

    const detalle_pastor =
      evaluacion && this.evaluacion_pastor_repo
        ? await this.evaluacion_pastor_repo.findOne({
            where: { evaluacion_id: evaluacion.id },
          })
        : null;

    const urls_a_eliminar = new Set<string>();
    const datos_form = (evaluacion?.datos_formulario || {}) as Record<
      string,
      any
    >;
    const candidatas = [
      evaluacion?.archivo_pdf,
      datos_form?.documento_firmado_f03?.url,
      detalle_pastor?.campos_formulario?.documento_firmado_url,
    ];
    for (const candidata of candidatas) {
      if (typeof candidata === 'string' && candidata.trim()) {
        urls_a_eliminar.add(candidata.trim());
      }
    }

    for (const url of urls_a_eliminar) {
      await this.almacenamiento_servicio?.eliminarArchivoPorUrl(url);
    }

    let evaluacion_eliminada = false;
    if (evaluacion) {
      if (this.evaluacion_pastor_repo) {
        await this.evaluacion_pastor_repo.delete({
          evaluacion_id: evaluacion.id,
        });
      }
      await this.evaluacion_repo.delete({ id: evaluacion.id });
      evaluacion_eliminada = true;
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'f03_reiniciada',
      modulo_id: 1,
      becario_id,
      periodo_id: periodo_id_real,
      evaluacion_eliminada,
    });

    return {
      eliminado: true,
      becario_id,
      periodo_id: periodo_id_real,
      evaluacion_eliminada,
      mensaje:
        'Evaluación pastoral F-03 reiniciada correctamente. El becario puede volver a completar y subir el formulario desde cero.',
    };
  }

  async obtenerCatalogoTareasEscuelaLideres(): Promise<TareaCatalogoLideres[]> {
    if (this.configuracion_repo?.findOne) {
      try {
        let reg = await this.configuracion_repo.findOne({
          where: { clave: 'CATALOGO_TAREAS_ESCUELA_LIDERES' },
        });
        if (!reg && typeof this.configuracion_repo.create === 'function' && typeof this.configuracion_repo.save === 'function') {
          reg = this.configuracion_repo.create({
            clave: 'CATALOGO_TAREAS_ESCUELA_LIDERES',
            confirmacion_datos_activa: false,
            valor_json: this.catalogo_tareas_memoria,
          });
          reg = await this.configuracion_repo.save(reg);
        }
        if (reg && Array.isArray(reg.valor_json)) {
          this.catalogo_tareas_memoria = (reg.valor_json as TareaCatalogoLideres[])
            .map((t) => ({
              ...t,
              lecturas_pdf: Array.isArray(t.lecturas_pdf) ? t.lecturas_pdf : [],
              enlaces_lectura: Array.isArray(t.enlaces_lectura) ? t.enlaces_lectura : [],
              lectura_pdf_url: t.lectura_pdf_url ?? t.lecturas_pdf?.[0]?.url ?? null,
              lectura_pdf_nombre: t.lectura_pdf_nombre ?? t.lecturas_pdf?.[0]?.nombre ?? null,
              enlace_lectura: t.enlace_lectura ?? t.enlaces_lectura?.[0]?.url ?? null,
            }))
            .sort((a, b) => Number(a.numero) - Number(b.numero));
        }
      } catch {}
    }
    return this.catalogo_tareas_memoria.map((t) => ({
      ...t,
      lecturas_pdf: Array.isArray(t.lecturas_pdf) ? t.lecturas_pdf : [],
      enlaces_lectura: Array.isArray(t.enlaces_lectura) ? t.enlaces_lectura : [],
      lectura_pdf_url: t.lectura_pdf_url ?? t.lecturas_pdf?.[0]?.url ?? null,
      lectura_pdf_nombre: t.lectura_pdf_nombre ?? t.lecturas_pdf?.[0]?.nombre ?? null,
      enlace_lectura: t.enlace_lectura ?? t.enlaces_lectura?.[0]?.url ?? null,
    }));
  }

  async guardarTareaCatalogoEscuelaLideres(
    dto: GuardarTareaCatalogoLideresDto,
    numero_forzado?: number,
  ) {
    const catalogo_actual = await this.obtenerCatalogoTareasEscuelaLideres();
    const max_numero = catalogo_actual.reduce((max, t) => Math.max(max, Number(t.numero || 0)), 0);
    const numero_final = Number(numero_forzado ?? dto.numero ?? dto.tarea_numero ?? max_numero + 1);
    const indice_existente = catalogo_actual.findIndex((t) => Number(t.numero) === numero_final);
    const previo = indice_existente >= 0 ? catalogo_actual[indice_existente] : null;

    const lecturas_pdf: Array<{ nombre: string; url: string; tamano?: string }> = Array.isArray(
      dto.lecturas_pdf,
    )
      ? dto.lecturas_pdf
          .filter((p) => p && typeof p.url === 'string' && p.url.trim().length > 0)
          .map((p) => ({
            nombre: (p.nombre || 'Material de lectura PDF').trim(),
            url: p.url.trim(),
            ...(p.tamano ? { tamano: String(p.tamano).trim() } : {}),
          }))
      : Array.isArray(previo?.lecturas_pdf)
      ? [...previo.lecturas_pdf]
      : [];

    if (dto.lectura_pdf_url && !lecturas_pdf.some((p) => p.url === dto.lectura_pdf_url)) {
      lecturas_pdf.push({
        nombre: dto.lectura_pdf_nombre || 'Material de lectura PDF',
        url: dto.lectura_pdf_url,
      });
    }

    const enlaces_lectura: Array<{ titulo: string; url: string }> = Array.isArray(dto.enlaces_lectura)
      ? dto.enlaces_lectura
          .filter((e) => e && typeof e.url === 'string' && e.url.trim().length > 0)
          .map((e) => ({
            titulo: (e.titulo || 'Enlace de lectura complementaria').trim(),
            url: e.url.trim(),
          }))
      : Array.isArray(previo?.enlaces_lectura)
      ? [...previo.enlaces_lectura]
      : [];

    if (dto.enlace_lectura && !enlaces_lectura.some((e) => e.url === dto.enlace_lectura)) {
      enlaces_lectura.push({
        titulo: 'Enlace de lectura complementaria',
        url: dto.enlace_lectura,
      });
    }

    const nueva_tarea: TareaCatalogoLideres = {
      numero: numero_final,
      codigo: dto.codigo || previo?.codigo || `CETI-${String(numero_final).padStart(2, '0')}`,
      titulo: (dto.titulo || previo?.titulo || `Tarea Formativa #${numero_final}`).trim(),
      modulo: (
        dto.modulo ||
        dto.modulo_tematico ||
        previo?.modulo ||
        'Módulo Formativo Escuela de Líderes'
      ).trim(),
      descripcion: (dto.descripcion || dto.instrucciones || previo?.descripcion || '').trim(),
      fecha_limite: dto.fecha_limite || previo?.fecha_limite || new Date().toISOString().split('T')[0],
      ponderacion: Number(dto.ponderacion ?? dto.puntaje_maximo ?? previo?.ponderacion ?? 8.33),
      publicada_apk: dto.publicada_apk ?? dto.publicar_apk ?? dto.enviar_apk ?? true,
      lecturas_pdf,
      enlaces_lectura,
      lectura_pdf_url:
        dto.lectura_pdf_url ??
        lecturas_pdf[0]?.url ??
        (Array.isArray(dto.lecturas_pdf) ? null : previo?.lectura_pdf_url ?? null),
      lectura_pdf_nombre:
        dto.lectura_pdf_nombre ??
        lecturas_pdf[0]?.nombre ??
        (Array.isArray(dto.lecturas_pdf) ? null : previo?.lectura_pdf_nombre ?? null),
      enlace_lectura:
        dto.enlace_lectura ??
        enlaces_lectura[0]?.url ??
        (Array.isArray(dto.enlaces_lectura) ? null : previo?.enlace_lectura ?? null),
    };

    if (indice_existente >= 0) {
      catalogo_actual[indice_existente] = nueva_tarea;
    } else {
      catalogo_actual.push(nueva_tarea);
    }

    catalogo_actual.sort((a, b) => Number(a.numero) - Number(b.numero));
    this.catalogo_tareas_memoria = catalogo_actual;

    if (this.configuracion_repo?.findOne && this.configuracion_repo.save) {
      try {
        let reg = await this.configuracion_repo.findOne({
          where: { clave: 'CATALOGO_TAREAS_ESCUELA_LIDERES' },
        });
        if (!reg) {
          reg = this.configuracion_repo.create({
            clave: 'CATALOGO_TAREAS_ESCUELA_LIDERES',
            confirmacion_datos_activa: false,
            valor_json: catalogo_actual,
          });
        } else {
          reg.valor_json = catalogo_actual;
        }
        await this.configuracion_repo.save(reg);
      } catch {}
    }

    let total_sincronizados = 0;
    if (this.becario_repo?.find && this.entrega_tarea_repo?.findOne && this.entrega_tarea_repo.save) {
      try {
        const p_activo = await this.obtenerPeriodoAbiertoVigente();
        const periodo_id = p_activo ? p_activo.id : 2;
        const todos_becarios = await this.becario_repo.find();
        for (const b of todos_becarios) {
          let entrega = await this.entrega_tarea_repo.findOne({
            where: { becario_id: b.id, periodo_id, tarea_numero: numero_final },
          });
          if (!entrega) {
            entrega = this.entrega_tarea_repo.create({
              becario_id: b.id,
              periodo_id,
              tarea_numero: numero_final,
              tarea_codigo: nueva_tarea.codigo,
              titulo_tarea: nueva_tarea.titulo,
              ponderacion_maxima: nueva_tarea.ponderacion,
              estado: EstadoEntregaTarea.PENDIENTE,
            });
          } else {
            entrega.tarea_codigo = nueva_tarea.codigo;
            entrega.titulo_tarea = nueva_tarea.titulo;
            entrega.ponderacion_maxima = nueva_tarea.ponderacion;
          }
          await this.entrega_tarea_repo.save(entrega);
          total_sincronizados++;
        }
      } catch {}
    }

    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'tarea_lideres_publicada_apk',
      modulo_id: 4,
      tarea: nueva_tarea,
      total_becarios_sincronizados: total_sincronizados,
    });

    return {
      exito: true,
      mensaje: `Tarea #${numero_final} ("${nueva_tarea.titulo}") guardada y enviada a la APK para todos los becarios.`,
      tarea: nueva_tarea,
      total_becarios_sincronizados: total_sincronizados,
      catalogo: catalogo_actual,
    };
  }

  private async resolverBecarioIdReal(
    becario_id_param?: number,
    becario_ci?: string,
    becario_nombre?: string,
  ): Promise<number> {
    if (!this.becario_repo) {
      throw new NotFoundException('Repositorio de becarios no disponible.');
    }

    if (becario_id_param && typeof this.becario_repo.findOne === 'function') {
      const por_id = await this.becario_repo.findOne({
        where: [{ id: becario_id_param }, { usuario_id: becario_id_param }],
      });
      if (por_id) return por_id.id;
    }

    const normalizar = (txt?: string | null) =>
      txt ? txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() : '';
    const ci_buscado = becario_ci ? becario_ci.split(/[- ]/)[0].trim().toLowerCase() : '';
    const nombre_buscado = normalizar(becario_nombre);

    if ((ci_buscado || nombre_buscado) && typeof this.becario_repo.find === 'function') {
      const todos_becarios = (await this.becario_repo.find({ relations: { usuario: true } })) || [];

      if (ci_buscado) {
        const por_ci = todos_becarios.find((b) => {
          const b_ci = b.ci ? b.ci.split(/[- ]/)[0].trim().toLowerCase() : '';
          return Boolean(b_ci && b_ci === ci_buscado);
        });
        if (por_ci) return por_ci.id;
      }

      if (nombre_buscado) {
        const por_nombre = todos_becarios.find((b) => {
          const n_bd = normalizar(b.nombre);
          const n_usuario_bd = normalizar(b.usuario?.nombre);
          if (n_bd && (n_bd.includes(nombre_buscado) || nombre_buscado.includes(n_bd))) return true;
          if (n_usuario_bd && (n_usuario_bd.includes(nombre_buscado) || nombre_buscado.includes(n_usuario_bd))) {
            return true;
          }
          return false;
        });
        if (por_nombre) return por_nombre.id;
      }
    }

    if (typeof this.becario_repo.findOne === 'function') {
      const primero = await this.becario_repo.findOne({ where: {}, order: { id: 'ASC' } });
      if (primero) return primero.id;
    }

    throw new NotFoundException('No se encontró ningún becario registrado en la base de datos.');
  }

  private normalizarArchivosEvidenciaEntrega(
    entrega?: Partial<EntregaTareaLideres> | null,
  ): ArchivoEvidenciaTarea[] {
    if (!entrega) return [];
    const crudos = Array.isArray(entrega.archivos_evidencia)
      ? entrega.archivos_evidencia
      : [];
    const validos: ArchivoEvidenciaTarea[] = [];
    const urls_vistas = new Set<string>();

    for (let idx = 0; idx < crudos.length; idx++) {
      const item = crudos[idx];
      if (!item || typeof item !== 'object') continue;
      const url = typeof item.url === 'string' ? item.url.trim() : '';
      if (!url || urls_vistas.has(url)) continue;
      urls_vistas.add(url);
      validos.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `archivo-${entrega.id ?? 0}-${idx}`,
        url,
        nombre:
          typeof item.nombre === 'string' && item.nombre.trim()
            ? item.nombre.trim()
            : 'Evidencia.pdf',
        tamano: item.tamano ?? null,
        fecha_subida: item.fecha_subida ?? null,
      });
    }

    if (
      validos.length === 0 &&
      typeof entrega.archivo_evidencia_url === 'string' &&
      entrega.archivo_evidencia_url.trim()
    ) {
      validos.push({
        id: `legacy-${entrega.id ?? 0}`,
        url: entrega.archivo_evidencia_url.trim(),
        nombre: entrega.nombre_archivo?.trim() || 'Evidencia.pdf',
        tamano: entrega.tamano_archivo ?? null,
        fecha_subida: entrega.fecha_entrega
          ? new Date(entrega.fecha_entrega).toISOString()
          : entrega.created_at
            ? new Date(entrega.created_at).toISOString()
            : null,
      });
    }

    return validos;
  }

  async obtenerTareasEscuelaLideres(usuario: Usuario, becario_id?: number, periodo_id?: number) {
    let target_becario_id = becario_id;
    if (usuario?.rol === Rol.BECARIO) {
      target_becario_id = await this.resolverBecarioIdReal(becario_id || usuario.id);
    } else if (esRolMentor(usuario?.rol) && this.becario_repo) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        usuario.id,
        this.usuario_repo,
      );
      if (designados.length > 0) {
        const match = target_becario_id
          ? designados.find((d) => d.id === target_becario_id || d.usuario_id === target_becario_id)
          : null;
        target_becario_id = match ? match.id : designados[0].id;
      } else {
        target_becario_id = await this.resolverBecarioIdReal(target_becario_id);
      }
    } else {
      target_becario_id = await this.resolverBecarioIdReal(target_becario_id);
    }

    let periodo_activo_id = periodo_id;
    if (!periodo_activo_id) {
      const periodo_activo = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_activo) periodo_activo_id = periodo_activo.id;
    }
    if (!periodo_activo_id) periodo_activo_id = 2;

    const catalogo_dinamico = await this.obtenerCatalogoTareasEscuelaLideres();

    let entregas: EntregaTareaLideres[] = [];
    if (this.entrega_tarea_repo) {
      entregas = await this.entrega_tarea_repo.find({
        where: { becario_id: target_becario_id, periodo_id: periodo_activo_id },
        order: { tarea_numero: 'ASC' },
      });
    }

    const entregas_map = new Map<number, EntregaTareaLideres>();
    for (const e of entregas) {
      entregas_map.set(e.tarea_numero, e);
    }

    let total_entregadas = 0;
    let total_revisadas = 0;
    let puntaje_acumulado = 0;

    const tareas = catalogo_dinamico.map((cat) => {
      const entrega = entregas_map.get(cat.numero);
      const lecturas_pdf = Array.isArray(cat.lecturas_pdf) ? cat.lecturas_pdf : [];
      const enlaces_lectura = Array.isArray(cat.enlaces_lectura) ? cat.enlaces_lectura : [];
      const lectura_pdf_url = cat.lectura_pdf_url ?? lecturas_pdf[0]?.url ?? null;
      const lectura_pdf_nombre = cat.lectura_pdf_nombre ?? lecturas_pdf[0]?.nombre ?? null;
      const enlace_lectura = cat.enlace_lectura ?? enlaces_lectura[0]?.url ?? null;

      if (entrega) {
        if (entrega.estado === EstadoEntregaTarea.ENTREGADO || entrega.estado === EstadoEntregaTarea.REVISADO) {
          total_entregadas++;
        }
        if (entrega.estado === EstadoEntregaTarea.REVISADO) {
          total_revisadas++;
          puntaje_acumulado += Number(entrega.puntaje_obtenido || 0);
        }
        const pts_obt = entrega.puntaje_obtenido !== null && entrega.puntaje_obtenido !== undefined
          ? Number(entrega.puntaje_obtenido)
          : null;
        const calif_100 = pts_obt !== null && Number(cat.ponderacion) > 0
          ? Math.round((pts_obt / Number(cat.ponderacion)) * 100)
          : null;
        const archivos_evidencia = this.normalizarArchivosEvidenciaEntrega(entrega);
        const archivo_principal = archivos_evidencia[0] ?? null;

        return {
          id: cat.numero,
          numero: cat.numero,
          tarea_numero: cat.numero,
          codigo: cat.codigo,
          tarea_codigo: cat.codigo,
          titulo: cat.titulo,
          tema: cat.titulo,
          titulo_tarea: cat.titulo,
          modulo: cat.modulo,
          modulo_tematico: cat.modulo,
          descripcion: cat.descripcion,
          fecha_limite: cat.fecha_limite,
          ponderacion: cat.ponderacion,
          ponderacion_maxima: cat.ponderacion,
          publicada_apk: cat.publicada_apk ?? true,
          lecturas_pdf,
          enlaces_lectura,
          lectura_pdf_url,
          lectura_pdf_nombre,
          enlace_lectura,
          entrega_id: entrega.id,
          estado: entrega.estado,
          archivo_evidencia_url: archivo_principal?.url ?? entrega.archivo_evidencia_url,
          archivo_url: archivo_principal?.url ?? entrega.archivo_evidencia_url,
          nombre_archivo: archivo_principal?.nombre ?? entrega.nombre_archivo,
          archivo_nombre: archivo_principal?.nombre ?? entrega.nombre_archivo,
          evidencia_nombre: archivo_principal?.nombre ?? entrega.nombre_archivo,
          tamano_archivo: archivo_principal?.tamano ?? entrega.tamano_archivo,
          archivo_tamano: archivo_principal?.tamano ?? entrega.tamano_archivo,
          archivos_evidencia,
          cantidad_archivos: archivos_evidencia.length,
          comentario_becario: entrega.comentario_becario,
          comentario_estudiante: entrega.comentario_becario,
          puntaje_obtenido: pts_obt,
          calificacion_100: calif_100,
          comentario_revisor: entrega.comentario_revisor,
          retroalimentacion: entrega.comentario_revisor,
          retroalimentacion_docente: entrega.comentario_revisor,
          fecha_entrega: entrega.fecha_entrega,
          fecha_revision: entrega.fecha_revision,
        };
      }
      return {
        id: cat.numero,
        numero: cat.numero,
        tarea_numero: cat.numero,
        codigo: cat.codigo,
        tarea_codigo: cat.codigo,
        titulo: cat.titulo,
        tema: cat.titulo,
        titulo_tarea: cat.titulo,
        modulo: cat.modulo,
        modulo_tematico: cat.modulo,
        descripcion: cat.descripcion,
        fecha_limite: cat.fecha_limite,
        ponderacion: cat.ponderacion,
        ponderacion_maxima: cat.ponderacion,
        publicada_apk: cat.publicada_apk ?? true,
        lecturas_pdf,
        enlaces_lectura,
        lectura_pdf_url,
        lectura_pdf_nombre,
        enlace_lectura,
        entrega_id: null,
        estado: EstadoEntregaTarea.PENDIENTE,
        archivo_evidencia_url: null,
        archivo_url: null,
        nombre_archivo: null,
        archivo_nombre: null,
        evidencia_nombre: null,
        tamano_archivo: null,
        archivo_tamano: null,
        archivos_evidencia: [],
        cantidad_archivos: 0,
        comentario_becario: null,
        comentario_estudiante: null,
        puntaje_obtenido: null,
        calificacion_100: null,
        comentario_revisor: null,
        retroalimentacion: null,
        retroalimentacion_docente: null,
        fecha_entrega: null,
        fecha_revision: null,
      };
    });

    puntaje_acumulado = Number(puntaje_acumulado.toFixed(2));
    const total_catalogo = catalogo_dinamico.length;

    return {
      becario_id: target_becario_id,
      periodo_id: periodo_activo_id,
      resumen: {
        total_tareas: total_catalogo,
        entregadas: total_entregadas,
        revisadas: total_revisadas,
        pendientes: Math.max(0, total_catalogo - total_entregadas),
        puntaje_acumulado_100: puntaje_acumulado,
      },
      tareas,
    };
  }

  async obtenerEntregasPorTareaEscuelaLideres(
    tarea_numero: number,
    usuario: Usuario,
    periodo_id?: number,
  ) {
    let periodo_activo_id = periodo_id;
    if (!periodo_activo_id) {
      const periodo_activo = await this.obtenerPeriodoAbiertoVigente();
      if (periodo_activo) periodo_activo_id = periodo_activo.id;
    }
    if (!periodo_activo_id) periodo_activo_id = 2;

    const catalogo_dinamico = await this.obtenerCatalogoTareasEscuelaLideres();
    const tarea_catalogo = catalogo_dinamico.find((t) => Number(t.numero) === Number(tarea_numero)) || {
      numero: tarea_numero,
      codigo: `CETI-${String(tarea_numero).padStart(2, '0')}`,
      titulo: `Tarea #${tarea_numero}`,
      modulo: 'Módulo Formativo Escuela de Líderes',
      descripcion: '',
      fecha_limite: '2026-12-15',
      ponderacion: 8.33,
    };

    let becarios: Becario[] = this.becario_repo
      ? await this.becario_repo.find({
          relations: { usuario: true },
          order: { id: 'ASC' },
        })
      : [];

    becarios = becarios.filter(
      (b) => !b.usuario || b.usuario.estado !== EstadoUsuario.INACTIVO,
    );

    if (esRolMentor(usuario?.rol) && this.becario_repo) {
      const designados = await obtenerBecariosDesignadosMentor(
        this.becario_repo,
        usuario,
        usuario.id,
        this.usuario_repo,
      );
      if (designados.length > 0) {
        const ids_designados = new Set(designados.map((d) => d.id));
        becarios = becarios.filter((b) => ids_designados.has(b.id));
      } else {
        becarios = becarios.filter((b) => b.supervisor_id === usuario.id);
      }
    }

    const entregas_bd = this.entrega_tarea_repo
      ? await this.entrega_tarea_repo.find({
          where: { periodo_id: periodo_activo_id, tarea_numero },
        })
      : [];

    const mapa_entregas = new Map<number, EntregaTareaLideres>();
    for (const entrega of entregas_bd) {
      mapa_entregas.set(entrega.becario_id, entrega);
    }

    let pendientes = 0;
    let entregadas = 0;
    let revisadas = 0;
    let observadas = 0;
    let con_evidencia = 0;

    const entregas = becarios.map((b) => {
      const entrega = mapa_entregas.get(b.id);
      const nombre_completo = b.nombre || b.usuario?.nombre || `Becario #${b.id}`;
      const ci = b.ci || '';
      const carrera = b.carrera || 'BUMAND';

      if (!entrega) {
        pendientes++;
        return {
          becario_id: b.id,
          nombre_completo,
          ci,
          carrera,
          entrega_id: null,
          estado: EstadoEntregaTarea.PENDIENTE,
          archivo_evidencia_url: null,
          archivo_url: null,
          nombre_archivo: null,
          archivo_nombre: null,
          tamano_archivo: null,
          archivo_tamano: null,
          archivos_evidencia: [],
          cantidad_archivos: 0,
          comentario_becario: null,
          puntaje_obtenido: null,
          calificacion_100: null,
          comentario_revisor: null,
          fecha_entrega: null,
          fecha_revision: null,
        };
      }

      if (entrega.estado === EstadoEntregaTarea.REVISADO) revisadas++;
      else if (entrega.estado === EstadoEntregaTarea.ENTREGADO) entregadas++;
      else if (entrega.estado === EstadoEntregaTarea.OBSERVADO) observadas++;
      else pendientes++;

      const archivos_evidencia = this.normalizarArchivosEvidenciaEntrega(entrega);
      const archivo_principal = archivos_evidencia[0] ?? null;
      if (archivos_evidencia.length > 0) con_evidencia++;

      const ponderacion_base = Number(
        entrega.ponderacion_maxima || tarea_catalogo.ponderacion || 8.33,
      );
      const pts_obt =
        entrega.puntaje_obtenido !== null && entrega.puntaje_obtenido !== undefined
          ? Number(entrega.puntaje_obtenido)
          : null;
      const calif_100 =
        pts_obt !== null && ponderacion_base > 0
          ? pts_obt <= ponderacion_base + 0.5
            ? Math.min(100, Math.round((pts_obt / ponderacion_base) * 100))
            : Math.min(100, Math.round(pts_obt))
          : null;

      return {
        becario_id: b.id,
        nombre_completo,
        ci,
        carrera,
        entrega_id: entrega.id,
        estado: entrega.estado,
        archivo_evidencia_url: archivo_principal?.url ?? entrega.archivo_evidencia_url,
        archivo_url: archivo_principal?.url ?? entrega.archivo_evidencia_url,
        nombre_archivo: archivo_principal?.nombre ?? entrega.nombre_archivo,
        archivo_nombre: archivo_principal?.nombre ?? entrega.nombre_archivo,
        tamano_archivo: archivo_principal?.tamano ?? entrega.tamano_archivo,
        archivo_tamano: archivo_principal?.tamano ?? entrega.tamano_archivo,
        archivos_evidencia,
        cantidad_archivos: archivos_evidencia.length,
        comentario_becario: entrega.comentario_becario,
        puntaje_obtenido: pts_obt,
        calificacion_100: calif_100,
        comentario_revisor: entrega.comentario_revisor,
        fecha_entrega: entrega.fecha_entrega,
        fecha_revision: entrega.fecha_revision,
      };
    });

    return {
      tarea: {
        numero: Number(tarea_catalogo.numero),
        codigo: tarea_catalogo.codigo,
        titulo: tarea_catalogo.titulo,
        modulo: tarea_catalogo.modulo,
        fecha_limite: tarea_catalogo.fecha_limite,
        ponderacion: Number(tarea_catalogo.ponderacion || 8.33),
      },
      periodo_id: periodo_activo_id,
      resumen: {
        total_becarios: becarios.length,
        pendientes,
        entregadas,
        revisadas,
        observadas,
        con_evidencia,
      },
      entregas,
    };
  }

  async entregarTareaEscuelaLideres(dto: EntregarTareaLideresDto, usuario: Usuario): Promise<EntregaTareaLideres> {
    if (!this.entrega_tarea_repo) {
      throw new BadRequestException('Repositorio de entregas de Escuela de Líderes no disponible');
    }

    let becario_id: number | undefined = dto.becario_id;
    if (usuario?.rol === Rol.BECARIO) {
      if (this.becario_repo?.findOne) {
        let becario = await this.becario_repo.findOne({
          where: { usuario_id: usuario.id },
        });
        if (!becario) {
          becario = await this.becario_repo.findOne({
            where: { id: usuario.id },
          });
        }
        if (becario) becario_id = becario.id;
      }
      if (!becario_id) becario_id = usuario.id;
    } else {
      const becario_id_solicitado = Number(dto.becario_id);
      if (!Number.isFinite(becario_id_solicitado) || becario_id_solicitado <= 0) {
        throw new BadRequestException(
          'Se requiere especificar un becario_id válido para registrar la entrega.',
        );
      }

      if (this.becario_repo?.findOne) {
        let becario = await this.becario_repo.findOne({
          where: { id: becario_id_solicitado },
        });
        if (!becario) {
          becario = await this.becario_repo.findOne({
            where: { usuario_id: becario_id_solicitado },
          });
        }
        if (!becario) {
          throw new NotFoundException(
            `No se encontró el becario con ID ${becario_id_solicitado}.`,
          );
        }
        becario_id = becario.id;
      } else {
        becario_id = becario_id_solicitado;
      }
    }

    let periodo_id = dto.periodo_id;
    if (!periodo_id) {
      const p_activo = await this.obtenerPeriodoAbiertoVigente();
      if (p_activo) periodo_id = p_activo.id;
    }
    if (!periodo_id) periodo_id = 2;

    const tarea_numero = Number(dto.tarea_numero ?? dto.numero ?? 1);
    const catalogo_dinamico = await this.obtenerCatalogoTareasEscuelaLideres();
    const catalogo_item = catalogo_dinamico.find((t) => t.numero === tarea_numero) || {
      numero: tarea_numero,
      codigo: `CETI-${tarea_numero.toString().padStart(2, '0')}`,
      titulo: `Tarea ${tarea_numero}`,
      ponderacion: 8.33,
    };

    const ahora_iso = new Date().toISOString();
    const archivos_entrantes: ArchivoEvidenciaTarea[] = [];
    if (Array.isArray(dto.archivos_evidencia) && dto.archivos_evidencia.length > 0) {
      for (let idx = 0; idx < dto.archivos_evidencia.length; idx++) {
        const item = dto.archivos_evidencia[idx];
        const url_item = typeof item?.url === 'string' ? item.url.trim() : '';
        if (!url_item) continue;
        archivos_entrantes.push({
          id:
            typeof item.id === 'string' && item.id.trim()
              ? item.id.trim()
              : `ev-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          url: url_item,
          nombre:
            typeof item.nombre === 'string' && item.nombre.trim()
              ? item.nombre.trim()
              : `Entrega_Tarea_${tarea_numero}.pdf`,
          tamano: item.tamano ?? null,
          fecha_subida: item.fecha_subida || ahora_iso,
        });
      }
    }

    if (archivos_entrantes.length === 0) {
      const archivo_url_final =
        dto.archivo_evidencia_url || dto.enlace_externo || dto.archivo_adjunto || `/uploads/escuela-lideres/tarea-${tarea_numero}.pdf`;
      const nombre_archivo_final =
        dto.nombre_archivo || dto.archivo_adjunto || `Entrega_Tarea_${tarea_numero}.pdf`;
      archivos_entrantes.push({
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        url: archivo_url_final,
        nombre: nombre_archivo_final,
        tamano: dto.tamano_archivo || null,
        fecha_subida: ahora_iso,
      });
    }

    const comentario_final =
      dto.comentario_becario || dto.respuesta_texto || dto.enlace_externo || null;

    let entrega = await this.entrega_tarea_repo.findOne({
      where: {
        becario_id,
        periodo_id,
        tarea_numero,
      },
    });

    if (!entrega) {
      const primero = archivos_entrantes[0];
      entrega = this.entrega_tarea_repo.create({
        becario_id,
        periodo_id,
        tarea_numero,
        tarea_codigo: catalogo_item.codigo,
        titulo_tarea: catalogo_item.titulo,
        ponderacion_maxima: catalogo_item.ponderacion,
        estado: EstadoEntregaTarea.ENTREGADO,
        archivo_evidencia_url: primero?.url ?? null,
        nombre_archivo: primero?.nombre ?? null,
        tamano_archivo: primero?.tamano ?? null,
        archivos_evidencia: archivos_entrantes,
        comentario_becario: comentario_final,
        fecha_entrega: new Date(),
      });
    } else {
      const existentes = dto.reemplazar_archivos
        ? []
        : this.normalizarArchivosEvidenciaEntrega(entrega);
      const urls_existentes = new Set(existentes.map((a) => a.url));
      const combinados = [...existentes];
      for (const nuevo of archivos_entrantes) {
        if (!urls_existentes.has(nuevo.url)) {
          urls_existentes.add(nuevo.url);
          combinados.push(nuevo);
        }
      }
      const primero = combinados[0] ?? null;

      entrega.tarea_codigo = entrega.tarea_codigo || catalogo_item.codigo;
      entrega.titulo_tarea = entrega.titulo_tarea || catalogo_item.titulo;
      entrega.archivos_evidencia = combinados;
      entrega.archivo_evidencia_url = primero?.url ?? null;
      entrega.nombre_archivo = primero?.nombre ?? null;
      entrega.tamano_archivo = primero?.tamano ?? null;
      if (comentario_final) entrega.comentario_becario = comentario_final;
      if (usuario?.rol === Rol.BECARIO || entrega.estado !== EstadoEntregaTarea.REVISADO) {
        entrega.estado = EstadoEntregaTarea.ENTREGADO;
      }
      entrega.fecha_entrega = new Date();
    }

    const guardada = await this.entrega_tarea_repo.save(entrega);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'tarea_lideres_entregada',
      modulo_id: 4,
      becario_id,
      tarea_numero,
      entrega_id: guardada.id,
      cantidad_archivos: this.normalizarArchivosEvidenciaEntrega(guardada).length,
    });
    return guardada;
  }

  async eliminarArchivoEvidenciaTareaEscuelaLideres(parametros: {
    tarea_numero: number;
    becario_id: number;
    periodo_id?: number;
    archivo_id?: string;
    url?: string;
    usuario: Usuario;
  }) {
    if (!this.entrega_tarea_repo) {
      throw new BadRequestException('Repositorio de entregas de Escuela de Líderes no disponible');
    }

    const becario_id =
      parametros.usuario?.rol === Rol.BECARIO
        ? await this.resolverBecarioIdReal(parametros.usuario.id)
        : await this.resolverBecarioIdReal(parametros.becario_id);

    if (parametros.usuario?.rol === Rol.BECARIO) {
      const becario_solicitado = await this.resolverBecarioIdReal(parametros.becario_id);
      if (becario_solicitado !== becario_id) {
        throw new ForbiddenException(
          'Solo puede eliminar archivos de sus propias entregas.',
        );
      }
    } else if (esRolMentor(parametros.usuario?.rol) && this.becario_repo) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becario_repo,
        parametros.usuario,
        parametros.usuario.id,
      );
      if (ids_permitidos.size > 0 && !ids_permitidos.has(becario_id)) {
        throw new ForbiddenException(
          'Solo puede eliminar archivos de sus becarios asignados.',
        );
      }
    }

    let periodo_id = parametros.periodo_id;
    if (!periodo_id) {
      const p_activo = await this.obtenerPeriodoAbiertoVigente();
      if (p_activo) periodo_id = p_activo.id;
    }
    if (!periodo_id) periodo_id = 2;

    const entrega = await this.entrega_tarea_repo.findOne({
      where: {
        becario_id,
        periodo_id,
        tarea_numero: parametros.tarea_numero,
      },
    });
    if (!entrega) {
      throw new NotFoundException(
        `No existe entrega registrada para el becario #${becario_id} en la tarea #${parametros.tarea_numero}.`,
      );
    }

    if (
      parametros.usuario?.rol === Rol.BECARIO &&
      entrega.estado === EstadoEntregaTarea.REVISADO
    ) {
      throw new ForbiddenException(
        'No puede eliminar archivos de una tarea que ya fue calificada por el docente.',
      );
    }

    const archivos_actuales = this.normalizarArchivosEvidenciaEntrega(entrega);
    if (archivos_actuales.length === 0) {
      throw new NotFoundException('La entrega no tiene archivos PDF registrados para eliminar.');
    }

    const objetivo_id = (parametros.archivo_id || '').trim();
    const objetivo_url = (parametros.url || '').trim();
    const indice = archivos_actuales.findIndex(
      (a) =>
        (objetivo_id && a.id === objetivo_id) ||
        (objetivo_url && a.url === objetivo_url),
    );
    if (indice === -1) {
      throw new NotFoundException('No se encontró el archivo especificado dentro de la entrega.');
    }

    const [eliminado] = archivos_actuales.splice(indice, 1);
    const archivo_eliminado_storage =
      (await this.almacenamiento_servicio?.eliminarArchivoPorUrl(eliminado.url)) ?? false;

    const primero = archivos_actuales[0] ?? null;
    entrega.archivos_evidencia = archivos_actuales;
    entrega.archivo_evidencia_url = primero?.url ?? null;
    entrega.nombre_archivo = primero?.nombre ?? null;
    entrega.tamano_archivo = primero?.tamano ?? null;

    if (archivos_actuales.length === 0) {
      entrega.estado = EstadoEntregaTarea.PENDIENTE;
      entrega.fecha_entrega = null;
    }

    const guardada = await this.entrega_tarea_repo.save(entrega);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'tarea_lideres_archivo_eliminado',
      modulo_id: 4,
      becario_id,
      tarea_numero: parametros.tarea_numero,
      entrega_id: guardada.id,
      cantidad_archivos: archivos_actuales.length,
    });

    return {
      eliminado: true,
      archivo_eliminado: eliminado,
      archivo_eliminado_storage,
      archivos_restantes: archivos_actuales,
      cantidad_archivos: archivos_actuales.length,
      estado: guardada.estado,
      entrega: guardada,
      mensaje:
        archivos_actuales.length === 0
          ? `Se eliminó "${eliminado.nombre}" y la entrega volvió a estado pendiente.`
          : `Se eliminó "${eliminado.nombre}". Quedan ${archivos_actuales.length} archivo(s) adjunto(s).`,
    };
  }

  async eliminarTodosArchivosEvidenciaTareaEscuelaLideres(parametros: {
    tarea_numero: number;
    becario_id: number;
    periodo_id?: number;
    usuario: Usuario;
  }) {
    if (!this.entrega_tarea_repo) {
      throw new BadRequestException('Repositorio de entregas de Escuela de Líderes no disponible');
    }

    const becario_id =
      parametros.usuario?.rol === Rol.BECARIO
        ? await this.resolverBecarioIdReal(parametros.usuario.id)
        : await this.resolverBecarioIdReal(parametros.becario_id);

    if (parametros.usuario?.rol === Rol.BECARIO) {
      const becario_solicitado = await this.resolverBecarioIdReal(parametros.becario_id);
      if (becario_solicitado !== becario_id) {
        throw new ForbiddenException(
          'Solo puede eliminar archivos de sus propias entregas.',
        );
      }
    } else if (esRolMentor(parametros.usuario?.rol) && this.becario_repo) {
      const ids_permitidos = await obtenerIdsBecariosDesignadosMentor(
        this.becario_repo,
        parametros.usuario,
        parametros.usuario.id,
      );
      if (ids_permitidos.size > 0 && !ids_permitidos.has(becario_id)) {
        throw new ForbiddenException(
          'Solo puede eliminar archivos de sus becarios asignados.',
        );
      }
    }

    let periodo_id = parametros.periodo_id;
    if (!periodo_id) {
      const p_activo = await this.obtenerPeriodoAbiertoVigente();
      if (p_activo) periodo_id = p_activo.id;
    }
    if (!periodo_id) periodo_id = 2;

    const entrega = await this.entrega_tarea_repo.findOne({
      where: {
        becario_id,
        periodo_id,
        tarea_numero: parametros.tarea_numero,
      },
    });
    if (!entrega) {
      throw new NotFoundException(
        `No existe entrega registrada para el becario #${becario_id} en la tarea #${parametros.tarea_numero}.`,
      );
    }

    if (
      parametros.usuario?.rol === Rol.BECARIO &&
      entrega.estado === EstadoEntregaTarea.REVISADO
    ) {
      throw new ForbiddenException(
        'No puede eliminar archivos de una tarea que ya fue calificada por el docente.',
      );
    }

    const archivos_actuales = this.normalizarArchivosEvidenciaEntrega(entrega);
    const urls_a_borrar = Array.from(
      new Set([
        ...archivos_actuales.map((a) => a.url),
        ...(entrega.archivo_evidencia_url ? [entrega.archivo_evidencia_url] : []),
      ]),
    );

    let archivos_eliminados_storage = 0;
    for (const url of urls_a_borrar) {
      const ok =
        (await this.almacenamiento_servicio?.eliminarArchivoPorUrl(url)) ?? false;
      if (ok) archivos_eliminados_storage++;
    }

    entrega.archivos_evidencia = [];
    entrega.archivo_evidencia_url = null;
    entrega.nombre_archivo = null;
    entrega.tamano_archivo = null;
    entrega.estado = EstadoEntregaTarea.PENDIENTE;
    entrega.fecha_entrega = null;

    const guardada = await this.entrega_tarea_repo.save(entrega);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'tarea_lideres_archivos_reiniciados',
      modulo_id: 4,
      becario_id,
      tarea_numero: parametros.tarea_numero,
      entrega_id: guardada.id,
      cantidad_archivos: 0,
    });

    return {
      eliminado: true,
      cantidad_eliminados: urls_a_borrar.length,
      archivos_eliminados_storage,
      estado: guardada.estado,
      entrega: guardada,
      mensaje: `Se eliminaron ${urls_a_borrar.length} archivo(s) de la Tarea #${parametros.tarea_numero} y quedó pendiente para volver a subir.`,
    };
  }

  async revisarTareaPorNumeroEscuelaLideres(
    tarea_numero: number,
    dto: RevisarEntregaLideresDto,
    revisor: Usuario,
  ) {
    if (!this.entrega_tarea_repo) {
      throw new BadRequestException('Repositorio de entregas no disponible');
    }

    const becario_id = await this.resolverBecarioIdReal(
      dto.becario_id,
      dto.becario_ci,
      dto.becario_nombre,
    );

    let periodo_id = dto.periodo_id || 2;
    if (!dto.periodo_id) {
      const p = await this.obtenerPeriodoAbiertoVigente();
      if (p) periodo_id = p.id;
    }

    let entrega = await this.entrega_tarea_repo.findOne({
      where: { becario_id, periodo_id, tarea_numero },
    });

    if (!entrega) {
      const catalogo = await this.obtenerCatalogoTareasEscuelaLideres();
      const cat = catalogo.find((t) => t.numero === tarea_numero);
      entrega = this.entrega_tarea_repo.create({
        becario_id,
        periodo_id,
        tarea_numero,
        tarea_codigo: cat?.codigo || `CETI-${String(tarea_numero).padStart(2, '0')}`,
        titulo_tarea: cat?.titulo || `Tarea ${tarea_numero}`,
        ponderacion_maxima: cat?.ponderacion || 8.33,
        estado: EstadoEntregaTarea.ENTREGADO,
        fecha_entrega: new Date(),
      });
      entrega = await this.entrega_tarea_repo.save(entrega);
    }

    return this.revisarEntregaEscuelaLideres(entrega.id, dto, revisor);
  }

  async revisarEntregaEscuelaLideres(
    entrega_id: number,
    dto: RevisarEntregaLideresDto,
    revisor: Usuario,
  ): Promise<{ entrega: EntregaTareaLideres; evaluacion_modulo_4: Evaluacion }> {
    if (!this.entrega_tarea_repo) {
      throw new BadRequestException('Repositorio de entregas no disponible');
    }

    const becario_real_id =
      dto.becario_id || dto.becario_ci || dto.becario_nombre
        ? await this.resolverBecarioIdReal(dto.becario_id, dto.becario_ci, dto.becario_nombre)
        : undefined;

    let entrega = await this.entrega_tarea_repo.findOne({
      where: { id: entrega_id },
      relations: { becario: true, periodo: true },
    });

    if (
      (!entrega && (dto.tarea_numero || (entrega_id >= 1 && entrega_id <= 50))) ||
      (entrega && becario_real_id && entrega.becario_id !== becario_real_id)
    ) {
      return this.revisarTareaPorNumeroEscuelaLideres(dto.tarea_numero ?? entrega_id, dto, revisor);
    }

    if (!entrega) {
      throw new NotFoundException(`No se encontró la entrega con ID ${entrega_id}`);
    }

    const estado_raw = String(dto.estado || EstadoEntregaTarea.REVISADO).toLowerCase().trim();
    const es_rechazo =
      estado_raw === EstadoEntregaTarea.OBSERVADO ||
      estado_raw === 'rechazado' ||
      estado_raw === 'rechazada' ||
      estado_raw === 'observada';
    const estado_final = es_rechazo ? EstadoEntregaTarea.OBSERVADO : EstadoEntregaTarea.REVISADO;
    const comentario_final =
      dto.comentario_revisor || dto.retroalimentacion_supervisor || dto.observaciones || null;
    const puntaje_entrante = Number(dto.puntaje_obtenido ?? dto.calificacion ?? dto.puntaje ?? 0);

    entrega.estado = estado_final;
    entrega.comentario_revisor = comentario_final;
    entrega.revisor_id = revisor?.id || null;
    entrega.fecha_revision = new Date();

    if (estado_final === EstadoEntregaTarea.REVISADO) {
      let puntaje = puntaje_entrante;
      if (puntaje > Number(entrega.ponderacion_maxima) && Number(entrega.ponderacion_maxima) > 0) {
        puntaje = Number(((puntaje / 100) * Number(entrega.ponderacion_maxima)).toFixed(2));
      }
      entrega.puntaje_obtenido = puntaje;
    } else {
      entrega.puntaje_obtenido = 0;
    }

    const entrega_guardada = await this.entrega_tarea_repo.save(entrega);

    if (this.notificaciones_servicio) {
      try {
        let usuario_id = entrega.becario?.usuario_id || null;
        if (!usuario_id && this.becario_repo?.findOne) {
          const bec = await this.becario_repo.findOne({ where: { id: entrega.becario_id } });
          usuario_id = bec?.usuario_id || bec?.id || null;
        }
        if (!usuario_id) {
          usuario_id = entrega.becario_id;
        }
        const titulo_notif =
          estado_final === EstadoEntregaTarea.REVISADO
            ? `Tarea #${entrega.tarea_numero} Aprobada — Escuela de Líderes`
            : `Tarea #${entrega.tarea_numero} Rechazada / Observada — Escuela de Líderes`;
        const detalle_notif =
          estado_final === EstadoEntregaTarea.REVISADO
            ? `Tu entrega "${entrega.titulo_tarea || `Tarea #${entrega.tarea_numero}`}" fue aprobada con puntaje ${entrega_guardada.puntaje_obtenido}/${entrega.ponderacion_maxima}.${comentario_final ? ` Comentario del Mentor: ${comentario_final}` : ''}`
            : `Tu entrega "${entrega.titulo_tarea || `Tarea #${entrega.tarea_numero}`}" fue observada/rechazada por el Mentor.${comentario_final ? ` Motivo: ${comentario_final}` : ' Por favor corrige y vuelve a subir tu evidencia.'}`;
        await this.notificaciones_servicio.crear(
          usuario_id,
          titulo_notif,
          detalle_notif,
          'evaluacion_lideres',
        );
      } catch {}
    }

    const todas_las_entregas = await this.entrega_tarea_repo.find({
      where: { becario_id: entrega.becario_id, periodo_id: entrega.periodo_id },
    });

    const puntaje_acumulado = todas_las_entregas
      .filter((e) => e.estado === EstadoEntregaTarea.REVISADO)
      .reduce((acc, curr) => acc + Number(curr.puntaje_obtenido || 0), 0);

    const puntaje_final_lideres = Number(Math.min(puntaje_acumulado, 100).toFixed(2));

    let evaluador_id = revisor?.id || 1;
    if (this.evaluador_repo?.findOne) {
      let evaluador = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.FACILITADOR } });
      if (!evaluador && this.evaluador_repo.create && this.evaluador_repo.save) {
        evaluador = this.evaluador_repo.create({
          nombre: revisor?.nombre || 'Facilitador Pastoral CETI',
          tipo: TipoEvaluador.FACILITADOR,
          correo: revisor?.correo || 'facilitador@diaconia.bo',
        });
        evaluador = await this.evaluador_repo.save(evaluador);
      }
      if (evaluador) evaluador_id = evaluador.id;
    }

    let evaluacion_mod4 = await this.evaluacion_repo.findOne({
      where: { becario_id: entrega.becario_id, periodo_id: entrega.periodo_id, modulo_id: 4 },
    });

    const ceti_resumen = todas_las_entregas.map((e) => ({
      tarea_numero: e.tarea_numero,
      tarea_codigo: e.tarea_codigo,
      titulo: e.titulo_tarea,
      estado: e.estado,
      puntaje: e.puntaje_obtenido,
      ponderacion: e.ponderacion_maxima,
    }));

    const datos_formulario_mod4 = {
      ...(evaluacion_mod4?.datos_formulario || {}),
      tareas_ceti: ceti_resumen,
      total_tareas_revisadas: todas_las_entregas.filter((e) => e.estado === EstadoEntregaTarea.REVISADO).length,
      puntaje_acumulado: puntaje_final_lideres,
      ultima_revision: {
        tarea_numero: entrega.tarea_numero,
        revisor_nombre: revisor?.nombre || 'Mentor / Facilitador',
        fecha: new Date().toISOString(),
      },
    };

    if (!evaluacion_mod4) {
      evaluacion_mod4 = this.evaluacion_repo.create({
        becario_id: entrega.becario_id,
        periodo_id: entrega.periodo_id,
        modulo_id: 4,
        evaluador_id,
        puntaje: puntaje_final_lideres,
        estado: EstadoEvaluacion.COMPLETADO,
        observaciones: `Escuela de Líderes CETI: Puntaje acumulado de tareas: ${puntaje_final_lideres}/100.`,
        datos_formulario: datos_formulario_mod4,
        fecha_evaluacion: new Date(),
      });
    } else {
      evaluacion_mod4.puntaje = puntaje_final_lideres;
      evaluacion_mod4.estado = EstadoEvaluacion.COMPLETADO;
      evaluacion_mod4.observaciones = `Escuela de Líderes CETI: Puntaje acumulado de tareas: ${puntaje_final_lideres}/100.`;
      evaluacion_mod4.datos_formulario = datos_formulario_mod4;
      evaluacion_mod4.fecha_evaluacion = new Date();
    }

    const evaluacion_guardada = await this.evaluacion_repo.save(evaluacion_mod4);
    this.tiempo_real_gateway?.notificarEvaluacion({
      accion: 'tarea_lideres_revisada',
      modulo_id: 4,
      becario_id: entrega.becario_id,
      entrega_id: entrega_guardada.id,
      estado: entrega_guardada.estado,
      puntaje_acumulado: puntaje_final_lideres,
    });

    return {
      entrega: entrega_guardada,
      evaluacion_modulo_4: evaluacion_guardada,
    };
  }
}

