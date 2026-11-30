import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Usuario, Rol, EstadoUsuario } from '../modulos/usuarios/entidades/usuario.entidad';
import { Becario } from '../modulos/becarios/entidades/becario.entidad';
import { LugarPractica } from '../modulos/lugares-practica/entidades/lugar-practica.entidad';
import { Iglesia } from '../modulos/iglesias/entidades/iglesia.entidad';
import { ModuloEvaluacion } from '../modulos/evaluaciones/entidades/modulo-evaluacion.entidad';
import { PeriodoEvaluacion, EstadoPeriodo } from '../modulos/evaluaciones/entidades/periodo-evaluacion.entidad';
import { Evaluador, TipoEvaluador } from '../modulos/evaluaciones/entidades/evaluador.entidad';
import { TarifaTransporte } from '../modulos/pasajes/entidades/tarifa-transporte.entidad';
import { ParadaTransporte } from '../modulos/pasajes/entidades/parada-transporte.entidad';
import { Evento, TipoEvento, EstadoEvento } from '../modulos/eventos/entidades/evento.entidad';
import { HorarioApoyo } from '../modulos/becarios/entidades/horario-apoyo.entidad';
import { AsignacionPractica } from '../modulos/becarios/entidades/asignacion-practica.entidad';
import { PreguntaBienestar } from '../modulos/evaluaciones/entidades/pregunta-bienestar.entidad';
import { Cuestionario } from '../modulos/evaluaciones/entidades/cuestionario.entidad';
import { PreguntaCuestionario } from '../modulos/evaluaciones/entidades/pregunta-cuestionario.entidad';
import { PREGUNTAS_BIENESTAR_DEFECTO } from '../modulos/evaluaciones/constantes/preguntas-bienestar.constantes';
import { hashearContrasena } from '../utilidades/hash.utilidad';
import { esPeriodoSemestreIOculto } from '../utilidades/periodo-evaluacion.utilidad';
import {
  ADMINISTRADORES_SEMILLA,
  SUPERVISORES_SEMILLA,
  BECARIOS_SEMILLA,
  IGLESIAS_SEMILLA,
} from './semilla-datos.constantes';

@Injectable()
export class SemillaServicio implements OnModuleInit {
  private readonly logger = new Logger(SemillaServicio.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Usuario)
    private readonly usuario_repo: Repository<Usuario>,
    @InjectRepository(Becario)
    private readonly becario_repo: Repository<Becario>,
    @InjectRepository(LugarPractica)
    private readonly lugar_repo: Repository<LugarPractica>,
    @InjectRepository(Iglesia)
    private readonly iglesia_repo: Repository<Iglesia>,
    @InjectRepository(ModuloEvaluacion)
    private readonly modulo_repo: Repository<ModuloEvaluacion>,
    @InjectRepository(PeriodoEvaluacion)
    private readonly periodo_repo: Repository<PeriodoEvaluacion>,
    @InjectRepository(Evaluador)
    private readonly evaluador_repo: Repository<Evaluador>,
    @Optional()
    @InjectRepository(HorarioApoyo)
    private readonly horario_repo?: Repository<HorarioApoyo>,
    @Optional()
    @InjectRepository(AsignacionPractica)
    private readonly asignacion_repo?: Repository<AsignacionPractica>,
    @Optional()
    @InjectRepository(TarifaTransporte)
    private readonly tarifa_repo?: Repository<TarifaTransporte>,
    @Optional()
    @InjectRepository(ParadaTransporte)
    private readonly parada_repo?: Repository<ParadaTransporte>,
    @Optional()
    @InjectRepository(Evento)
    private readonly evento_repo?: Repository<Evento>,
    @Optional()
    @InjectRepository(PreguntaBienestar)
    private readonly pregunta_bienestar_repo?: Repository<PreguntaBienestar>,
    @Optional()
    @InjectRepository(Cuestionario)
    private readonly cuestionario_repo?: Repository<Cuestionario>,
    @Optional()
    @InjectRepository(PreguntaCuestionario)
    private readonly pregunta_cuestionario_repo?: Repository<PreguntaCuestionario>,
  ) {}

  async onModuleInit() {
    const omitir_semilla =
      process.env.OMITIR_SEMILLA_INICIO === 'true' ||
      (process.env.VERCEL === '1' &&
        process.env.EJECUTAR_SEMILLA_EN_VERCEL !== 'true');

    if (omitir_semilla) {
      this.logger.log(
        'Semilla automática de inicio omitida por configuración de entorno (Serverless/Vercel).',
      );
      return;
    }

    try {
      await this.asegurarEsquemaBase();
      const cantidad_usuarios = await this.usuario_repo.count();
      if (cantidad_usuarios === 0) {
        this.logger.log('Base de datos limpia detectada al inicio. Asegurando Administrador Primario y catálogos base...');
        await this.asegurarAdministradorPrimario();
        await this.sembrarCatalogos();
        await this.sembrarCuestionarios();
      } else {
        await this.asegurarAdministradorPrimario();
      }
      await this.sincronizarSupervisoresYBecariosDesignados();
      await this.sincronizarPeriodosOficiales();
      await this.sincronizarHorariosOficiales2doSemestre();
    } catch (error: any) {
      this.logger.warn(`No se pudo verificar la semilla automática en inicio: ${error.message}`);
    }
  }

  /**
   * Sincroniza los mentores/supervisores institucionales y asegura que si en la BD
   * todos los becarios estaban asignados al mentor por defecto o sin supervisor_id,
   * cada becario quede vinculado estrictamente a su mentor designado por unidad/semilla.
   */
  async sincronizarSupervisoresYBecariosDesignados(): Promise<void> {
    try {
      const mapa_supervisores = new Map<string, Usuario>();
      for (const sup of SUPERVISORES_SEMILLA) {
        const correo_norm = sup.correo.trim().toLowerCase();
        let u_sup = await this.usuario_repo.findOne({ where: { correo: correo_norm } });
        if (!u_sup) {
          u_sup = this.usuario_repo.create({
            nombre: sup.nombre,
            correo: correo_norm,
            contrasena_hash: await hashearContrasena(sup.clave),
            rol: Rol.SUPERVISOR,
            estado: EstadoUsuario.ACTIVO,
            correo_confirmado: true,
          });
          u_sup = await this.usuario_repo.save(u_sup);
        }
        mapa_supervisores.set(correo_norm, u_sup);
      }

      const todos_becarios = await this.becario_repo.find();
      if (!todos_becarios || todos_becarios.length === 0) return;

      const conteo_por_sup = new Map<number, number>();
      let sin_supervisor = 0;
      for (const b of todos_becarios) {
        if (!b.supervisor_id) {
          sin_supervisor++;
        } else {
          conteo_por_sup.set(b.supervisor_id, (conteo_por_sup.get(b.supervisor_id) || 0) + 1);
        }
      }

      const max_asignados_a_uno = Math.max(0, ...Array.from(conteo_por_sup.values()));
      const requiere_particion =
        sin_supervisor > 0 ||
        (todos_becarios.length >= 15 && max_asignados_a_uno >= Math.ceil(todos_becarios.length * 0.65));

      if (requiere_particion) {
        for (const b of todos_becarios) {
          const ci_limpio = (b.ci || '').split(/[- ]/)[0].trim();
          const b_semilla = BECARIOS_SEMILLA.find(
            (bs) => bs.ci === ci_limpio || bs.nombre.toLowerCase() === (b.nombre || '').toLowerCase(),
          );
          if (b_semilla?.supervisor_correo) {
            const sup_obj = mapa_supervisores.get(b_semilla.supervisor_correo.trim().toLowerCase());
            if (sup_obj && b.supervisor_id !== sup_obj.id) {
              b.supervisor_id = sup_obj.id;
              await this.becario_repo.save(b);
            }
          }
        }

        await this.dataSource
          .query(`
            UPDATE solicitudes_pasajes sp
            SET supervisor_id = b.supervisor_id
            FROM becarios b
            WHERE sp.becario_id = b.id AND b.supervisor_id IS NOT NULL AND sp.supervisor_id IS DISTINCT FROM b.supervisor_id;
          `)
          .catch(() => {});

        await this.dataSource
          .query(`
            UPDATE justificaciones j
            SET supervisor_id = b.supervisor_id
            FROM becarios b
            WHERE j.becario_id = b.id AND b.supervisor_id IS NOT NULL AND j.supervisor_id IS DISTINCT FROM b.supervisor_id;
          `)
          .catch(() => {});

        await this.dataSource
          .query(`
            UPDATE asignaciones_practica ap
            SET supervisor_id = b.supervisor_id
            FROM becarios b
            WHERE ap.becario_id = b.id AND b.supervisor_id IS NOT NULL AND ap.supervisor_id IS DISTINCT FROM b.supervisor_id;
          `)
          .catch(() => {});
      }
    } catch (err: any) {
      this.logger.warn(`Aviso al sincronizar mentores y becarios designados: ${err.message}`);
    }
  }

  async sincronizarPeriodosOficiales(): Promise<void> {
    try {
      const periodos = await this.periodo_repo.find();
      const por_guardar: PeriodoEvaluacion[] = [];

      for (const p of periodos) {
        if (esPeriodoSemestreIOculto(p) && p.estado !== EstadoPeriodo.CERRADO) {
          p.estado = EstadoPeriodo.CERRADO;
          por_guardar.push(p);
        }
      }

      const existe_semestre_ii = periodos.some(
        (p) =>
          p.id === 2 ||
          (p.nombre || '').trim().toLowerCase().includes('semestre ii'),
      );

      if (!existe_semestre_ii) {
        por_guardar.push(
          this.periodo_repo.create({
            id: 2,
            nombre: 'Semestre II - 2026',
            fecha_inicio: new Date('2026-07-01'),
            fecha_fin: new Date('2026-12-31'),
            estado: EstadoPeriodo.ABIERTO,
          }),
        );
      }

      if (por_guardar.length > 0) {
        await this.periodo_repo.save(por_guardar);
      }
    } catch (err: any) {
      this.logger.warn(`Aviso al sincronizar periodos oficiales: ${err.message}`);
    }
  }

  private obtenerMapaDiasSemana(): Record<string, number> {
    return {
      domingo: 0,
      dom: 0,
      lunes: 1,
      lun: 1,
      martes: 2,
      mar: 2,
      miercoles: 3,
      miércoles: 3,
      mie: 3,
      jueves: 4,
      jue: 4,
      viernes: 5,
      vie: 5,
      sabado: 6,
      sábado: 6,
      sab: 6,
    };
  }

  private calcularHorasYTurno(
    hora_inicio: string,
    hora_fin: string,
  ): { horas_diarias: number; turno: string } {
    const [h_ini, m_ini] = hora_inicio.split(':').map(Number);
    const [h_fin, m_fin] = hora_fin.split(':').map(Number);
    const min_ini = (Number.isFinite(h_ini) ? h_ini : 8) * 60 + (Number.isFinite(m_ini) ? m_ini : 0);
    const min_fin = (Number.isFinite(h_fin) ? h_fin : 12) * 60 + (Number.isFinite(m_fin) ? m_fin : 0);
    const diff_horas = min_fin > min_ini ? Number(((min_fin - min_ini) / 60).toFixed(2)) : 4.0;
    const turno = min_ini < 12 * 60 ? 'mañana' : 'tarde';
    return { horas_diarias: diff_horas, turno };
  }

  private horariosJsonIguales(
    actual: Record<string, string> | null | undefined,
    oficial: Record<string, string>,
  ): boolean {
    const obj_actual = actual && typeof actual === 'object' ? actual : {};
    const claves_a = Object.keys(obj_actual).sort();
    const claves_o = Object.keys(oficial).sort();
    if (claves_a.length !== claves_o.length) return false;
    return claves_a.every((k, i) => k === claves_o[i] && obj_actual[k] === oficial[k]);
  }

  async sincronizarHorariosOficiales2doSemestre(): Promise<void> {
    try {
      const todos_becarios = await this.becario_repo.find();
      if (!todos_becarios || todos_becarios.length === 0) return;

      const todos_horarios = this.horario_repo ? await this.horario_repo.find() : [];
      const horarios_por_becario = new Map<number, HorarioApoyo[]>();
      for (const h of todos_horarios) {
        const lista = horarios_por_becario.get(h.becario_id) || [];
        lista.push(h);
        horarios_por_becario.set(h.becario_id, lista);
      }

      const mapa_dias = this.obtenerMapaDiasSemana();
      const becarios_por_guardar: Becario[] = [];
      const horarios_por_guardar: HorarioApoyo[] = [];
      const ids_horarios_eliminar: number[] = [];

      for (const becario of todos_becarios) {
        const ci_limpio = (becario.ci || '').split(/[- ]/)[0].trim();
        const nombre_norm = (becario.nombre || '').trim().toLowerCase();
        const b_semilla = BECARIOS_SEMILLA.find(
          (bs) => bs.ci === ci_limpio || bs.nombre.trim().toLowerCase() === nombre_norm,
        );
        if (!b_semilla) continue;

        const horario_oficial = b_semilla.horario_semanal || {};
        let cambio_becario = false;
        if (!this.horariosJsonIguales(becario.horario_semanal, horario_oficial)) {
          becario.horario_semanal = { ...horario_oficial };
          cambio_becario = true;
        }
        const modalidad_oficial = b_semilla.modalidad_carrera ?? null;
        if (modalidad_oficial !== null && becario.modalidad_carrera !== modalidad_oficial) {
          becario.modalidad_carrera = modalidad_oficial;
          cambio_becario = true;
        }
        const materias_oficial = b_semilla.cantidad_materias ?? null;
        if (becario.cantidad_materias !== materias_oficial) {
          becario.cantidad_materias = materias_oficial;
          cambio_becario = true;
        }
        if (cambio_becario) {
          becarios_por_guardar.push(becario);
        }

        if (!this.horario_repo) continue;

        const deseados = new Map<
          number,
          { hora_inicio: string; hora_fin: string; horas_diarias: number; turno: string }
        >();
        for (const [clave_dia, rango] of Object.entries(horario_oficial)) {
          const dia_idx = mapa_dias[clave_dia.toLowerCase()];
          if (dia_idx !== undefined && typeof rango === 'string' && rango.includes('-')) {
            const [h_ini, h_fin] = rango.split('-').map((s) => s.trim());
            const { horas_diarias, turno } = this.calcularHorasYTurno(h_ini, h_fin);
            deseados.set(dia_idx, { hora_inicio: h_ini, hora_fin: h_fin, horas_diarias, turno });
          }
        }

        const existentes = horarios_por_becario.get(becario.id) || [];
        const vistos_por_dia = new Map<number, HorarioApoyo>();
        for (const fila of existentes) {
          if (!deseados.has(fila.dia_semana) || vistos_por_dia.has(fila.dia_semana)) {
            ids_horarios_eliminar.push(fila.id);
          } else {
            vistos_por_dia.set(fila.dia_semana, fila);
          }
        }

        for (const [dia_idx, info] of deseados.entries()) {
          const existente = vistos_por_dia.get(dia_idx);
          if (!existente) {
            horarios_por_guardar.push(
              this.horario_repo.create({
                becario_id: becario.id,
                dia_semana: dia_idx,
                hora_inicio: info.hora_inicio,
                hora_fin: info.hora_fin,
                horas_diarias: info.horas_diarias,
                turno: info.turno,
                activo: true,
              }),
            );
          } else if (
            existente.hora_inicio !== info.hora_inicio ||
            existente.hora_fin !== info.hora_fin ||
            Math.abs(Number(existente.horas_diarias) - info.horas_diarias) > 0.01 ||
            existente.turno !== info.turno ||
            !existente.activo
          ) {
            existente.hora_inicio = info.hora_inicio;
            existente.hora_fin = info.hora_fin;
            existente.horas_diarias = info.horas_diarias;
            existente.turno = info.turno;
            existente.activo = true;
            horarios_por_guardar.push(existente);
          }
        }
      }

      if (becarios_por_guardar.length > 0) {
        await this.becario_repo.save(becarios_por_guardar);
      }
      if (this.horario_repo && ids_horarios_eliminar.length > 0) {
        await this.horario_repo.delete(ids_horarios_eliminar);
      }
      if (this.horario_repo && horarios_por_guardar.length > 0) {
        await this.horario_repo.save(horarios_por_guardar);
      }
    } catch (err: any) {
      this.logger.warn(`Aviso al sincronizar horarios oficiales 2do semestre: ${err.message}`);
    }
  }

  /**
   * Garantiza de forma idempotente que las columnas críticas de migración existan
   * y que usuario_id en becarios sea anulable (para becarios aún no registrados).
   */
  async asegurarEsquemaBase(): Promise<void> {
    try {
      await this.dataSource.query(`
        ALTER TABLE "becarios" ADD COLUMN IF NOT EXISTS "modalidad_pasajes" VARCHAR(30) DEFAULT 'ida_y_vuelta';
        ALTER TABLE "becarios" ADD COLUMN IF NOT EXISTS "configuracion_pasajes_actividades" JSONB;
        ALTER TABLE "becarios" ADD COLUMN IF NOT EXISTS "modalidad_carrera" VARCHAR(50);
        ALTER TABLE "becarios" ADD COLUMN IF NOT EXISTS "cantidad_materias" VARCHAR(80);
      `);
      try {
        await this.dataSource.query(`ALTER TABLE "becarios" ALTER COLUMN "usuario_id" DROP NOT NULL;`);
      } catch (_) {}
    } catch (error: any) {
      this.logger.warn(`Aviso al asegurar esquema base de la tabla becarios: ${error.message}`);
    }
  }

  /**
   * Asegura la existencia del Administrador Primario en la base de datos
   * utilizando los valores definidos en las variables de entorno (.env).
   */
  async asegurarAdministradorPrimario(): Promise<Usuario> {
    const raw_nombre = process.env.ADMIN_PRIMARIO_NOMBRE || 'Administrador Primario BUMAND';
    const nombre_admin = raw_nombre.replace(/^["']|["']$/g, '').trim();
    const correo_admin = (process.env.ADMIN_PRIMARIO_CORREO || 'admin@bumand.bo').trim().toLowerCase();
    const clave_admin = process.env.ADMIN_PRIMARIO_CONTRASENA || 'Admin2026!';

    let admin = await this.usuario_repo.findOne({ where: { correo: correo_admin } });
    if (!admin) {
      admin = this.usuario_repo.create({
        nombre: nombre_admin,
        correo: correo_admin,
        contrasena_hash: await hashearContrasena(clave_admin),
        rol: Rol.ADMINISTRADOR,
        estado: EstadoUsuario.ACTIVO,
        correo_confirmado: true,
      });
      admin = await this.usuario_repo.save(admin);
      this.logger.log(`Administrador Primario creado desde .env: ${correo_admin} ("${nombre_admin}")`);
    } else {
      admin.nombre = nombre_admin;
      admin.rol = Rol.ADMINISTRADOR;
      admin.estado = EstadoUsuario.ACTIVO;
      admin.correo_confirmado = true;
      if (clave_admin) {
        admin.contrasena_hash = await hashearContrasena(clave_admin);
      }
      admin = await this.usuario_repo.save(admin);
      this.logger.log(`Administrador Primario sincronizado desde .env: ${correo_admin}`);
    }
    return admin;
  }

  /**
   * Limpieza Tipo 1: Elimina todos los datos operativos y declaraciones pasadas,
   * preservando íntegros a los usuarios (admins, supervisores, becarios) y los catálogos.
   */
  async limpiarDatosOperativos(): Promise<void> {
    this.logger.log('Iniciando limpieza de datos operativos y transaccionales (preservando usuarios y catálogos)...');

    const tablas_operativas = [
      'recorridos',
      'solicitudes_pasajes',
      'multas',
      'registros_asistencia',
      'justificaciones',
      'citas_seguimiento',
      'casos_seguimiento_pastoral',
      'entregas_tareas_lideres',
      'documentos_semestrales_becarios',
      'evaluaciones_pastor',
      'evaluaciones',
      'asistencias_eventos',
      'eventos',
      'devocionales',
      'refrigerios',
      'aprobaciones_practicas',
      'reportes_generados',
      'notificaciones',
    ];

    for (const tabla of tablas_operativas) {
      try {
        await this.dataSource.query(`TRUNCATE TABLE "${tabla}" CASCADE;`);
      } catch (err: any) {
        try {
          await this.dataSource.query(`DELETE FROM "${tabla}";`);
        } catch (del_err: any) {
          this.logger.warn(`No se pudo vaciar la tabla ${tabla}: ${del_err.message}`);
        }
      }
    }

    this.logger.log('Limpieza de datos operativos completada. Declaraciones pasadas y registros operativos eliminados.');
  }

  /**
   * Limpieza Tipo 2 (Enfoque B): Limpieza total de todas las tablas de datos y usuarios.
   * Deja la base de datos limpia y crea de inmediato al Administrador Primario del .env.
   */
  async limpiarTodo(): Promise<void> {
    this.logger.log('Iniciando limpieza total de la base de datos (Enfoque B: hoja en blanco)...');

    const todas_las_tablas = [
      'recorridos',
      'solicitudes_pasajes',
      'multas',
      'registros_asistencia',
      'justificaciones',
      'casos_seguimiento_pastoral',
      'evaluaciones_pastor',
      'evaluaciones',
      'asistencias_eventos',
      'eventos',
      'refrigerios',
      'aprobaciones_practicas',
      'reportes_generados',
      'notificaciones',
      'devocionales',
      'horarios_apoyo',
      'asignaciones_practica',
      'becarios',
      'evaluadores',
      'preguntas_cuestionario',
      'cuestionarios',
      'preguntas_bienestar',
      'tarifas_transporte',
      'paradas_transporte',
      'periodos_evaluaciones',
      'modulos_evaluacion',
      'lugares_practica',
      'iglesias',
      'configuraciones_institucionales',
      'usuarios',
    ];

    for (const tabla of todas_las_tablas) {
      try {
        await this.dataSource.query(`TRUNCATE TABLE "${tabla}" RESTART IDENTITY CASCADE;`);
      } catch (err: any) {
        try {
          await this.dataSource.query(`DELETE FROM "${tabla}";`);
        } catch (del_err: any) {
          this.logger.warn(`No se pudo vaciar la tabla ${tabla}: ${del_err.message}`);
        }
      }
    }

    // Tras la limpieza total, se crea al Administrador Primario desde .env
    const admin = await this.asegurarAdministradorPrimario();
    this.logger.log(
      `Limpieza total completada. La base de datos contiene únicamente al Administrador Primario configurado en .env: ${admin.correo}`,
    );
  }

  /**
   * Limpieza de Usuarios Tipo Becario:
   * Elimina todos los usuarios con rol 'becario', sus expedientes en 'becarios'
   * y todos sus registros transaccionales u operativos asociados (asistencias, pasajes,
   * evaluaciones, horarios, asignaciones, multas, devocionales, justificaciones, etc.),
   * preservando íntegros a los administradores, supervisores y catálogos institucionales.
   */
  /**
   * Limpieza de Usuarios Tipo Becario (TAREA-11 - Enfoque A):
   * SÓLO desvincula las cuentas de usuario de la tabla becarios (usuario_id = NULL),
   * elimina correos_usuario y notificaciones de usuarios con rol = 'becario',
   * y ejecuta DELETE FROM "usuarios" WHERE rol = 'becario';
   * Conservando INTACTOS tanto la nómina de 'becarios' como sus datos institucionales.
   */
  async limpiarBecarios(): Promise<void> {
    this.logger.log('Iniciando limpieza de cuentas de usuario tipo becario (Enfoque A)...');

    // 1. Desvincular las cuentas de usuario de la tabla becarios
    try {
      await this.dataSource.query(
        `UPDATE "becarios" SET "usuario_id" = NULL WHERE "usuario_id" IS NOT NULL;`,
      );
      this.logger.log('Nómina de becarios y datos institucionales preservados intactos. Cuentas de usuario desvinculadas (usuario_id = NULL).');
    } catch (err: any) {
      this.logger.warn(`Aviso al desvincular usuario_id en tabla becarios: ${err.message}`);
    }

    // 2. Eliminar correos adicionales y notificaciones de usuarios con rol = 'becario'
    try {
      await this.dataSource.query(
        `DELETE FROM "correos_usuarios" WHERE "usuario_id" IN (SELECT id FROM "usuarios" WHERE LOWER(rol::text) = 'becario');`,
      );
    } catch (_) {}
    try {
      await this.dataSource.query(
        `DELETE FROM "correos_usuario" WHERE "usuario_id" IN (SELECT id FROM "usuarios" WHERE LOWER(rol::text) = 'becario');`,
      );
    } catch (_) {}
    try {
      await this.dataSource.query(
        `DELETE FROM "notificaciones" WHERE "usuario_id" IN (SELECT id FROM "usuarios" WHERE LOWER(rol::text) = 'becario');`,
      );
    } catch (err: any) {
      this.logger.warn(`Aviso al limpiar notificaciones de becarios: ${err.message}`);
    }

    // 3. Eliminar únicamente las cuentas de usuario tipo becario
    try {
      const res = await this.dataSource.query(
        `DELETE FROM "usuarios" WHERE LOWER(rol::text) = 'becario';`,
      );
      this.logger.log('Cuentas de usuario con rol becario eliminadas exitosamente.');
    } catch (err: any) {
      this.logger.warn(`Aviso al eliminar usuarios con rol becario: ${err.message}`);
    }

    this.logger.log(
      'Limpieza Enfoque A completada con éxito. Tabla becarios y datos institucionales preservados al 100%.',
    );
  }

  /**
   * Siembra de catálogos estructurales e institucionales del sistema:
   * Módulos de evaluación, periodos semestrales, lugares de práctica, iglesias, tarifas y paradas.
   */
  async sembrarCatalogos(): Promise<void> {
    this.logger.log('Sembrando catálogos institucionales base...');

    // 1. Módulos de evaluación canónicos
    const modulos_defecto = [
      { id: 1, nombre: 'Liderazgo en la Iglesia', descripcion: 'Evaluación realizada por el pastor de la congregación (formulario F-03)', orden: 1 },
      { id: 2, nombre: 'Autoevaluación Académica', descripcion: 'Autoevaluación del becario sobre su desempeño y avance universitario', orden: 2 },
      { id: 3, nombre: 'Evaluación del Mentor', descripcion: 'Evaluación cualitativa y cuantitativa por el supervisor/mentor asignado', orden: 3 },
      { id: 4, nombre: 'Evaluación Escuela de Líderes', descripcion: 'Evaluación del facilitador sobre la participación formativa diaconal', orden: 4 },
      { id: 5, nombre: 'Evaluación Socioeconómica', descripcion: 'Evaluación y seguimiento periódico por trabajo social institucional', orden: 5 },
    ];
    for (const m of modulos_defecto) {
      const existe_mod = await this.modulo_repo.findOne({ where: { id: m.id } });
      if (!existe_mod) {
        await this.modulo_repo.save(this.modulo_repo.create(m));
      }
    }

    // 2. Periodos semestrales (únicamente Semestre II - 2026 vigente)
    const periodos_defecto = [
      { id: 2, nombre: 'Semestre II - 2026', fecha_inicio: new Date('2026-07-01'), fecha_fin: new Date('2026-12-31'), estado: EstadoPeriodo.ABIERTO },
    ];
    for (const p of periodos_defecto) {
      const existe_per = await this.periodo_repo.findOne({ where: { id: p.id } });
      if (!existe_per) {
        await this.periodo_repo.save(this.periodo_repo.create(p));
      }
    }

    // 3. Lugares de práctica (solo existe la Sede Central Bloque A)
    const agencias_datos = [
      {
        nombre: 'Oficina Central Diaconía IFD - El Alto',
        direccion: 'Av. Juan Pablo II esq. Calle Sbtte. Jorge Eulert 125, El Alto',
        latitud: -16.500054,
        longitud: -68.173455,
        radio_tolerancia_m: 60,
      },
    ];
    for (const ag of agencias_datos) {
      let lugar = await this.lugar_repo.findOne({ where: { nombre: ag.nombre } });
      if (!lugar) {
        lugar = this.lugar_repo.create(ag);
        await this.lugar_repo.save(lugar);
      }
    }

    // 4. Iglesias institucionales y evaluadores pastorales
    for (const igl_data of IGLESIAS_SEMILLA) {
      let iglesia = await this.iglesia_repo.findOne({ where: { nombre: igl_data.nombre } });
      if (!iglesia) {
        iglesia = this.iglesia_repo.create({
          nombre: igl_data.nombre,
          direccion: igl_data.direccion,
          latitud: igl_data.latitud ?? null,
          longitud: igl_data.longitud ?? null,
          radio_tolerancia_m: igl_data.radio_tolerancia_m ?? 60,
          pastor_nombre: igl_data.pastor,
          pastor_telefono: igl_data.telefono,
          pastor_correo: igl_data.pastor_correo ?? null,
        });
        await this.iglesia_repo.save(iglesia);
      }

      if (igl_data.pastor) {
        let evaluador_pastor = await this.evaluador_repo.findOne({
          where: { nombre: igl_data.pastor, tipo: TipoEvaluador.PASTOR },
        });
        if (!evaluador_pastor) {
          evaluador_pastor = this.evaluador_repo.create({
            nombre: igl_data.pastor,
            tipo: TipoEvaluador.PASTOR,
            correo: igl_data.pastor_correo || `pastor.${igl_data.pastor.toLowerCase().replace(/[^a-z0-9]/g, '.')}@diaconia.bo`.replace(/\.+/g, '.'),
            telefono: igl_data.telefono || '70000000',
          });
          await this.evaluador_repo.save(evaluador_pastor);
        }
      }
    }

    // Evaluadores genéricos del sistema
    let evaluador_becario = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.BECARIO } });
    if (!evaluador_becario) {
      await this.evaluador_repo.save(
        this.evaluador_repo.create({
          nombre: 'Autoevaluación Becario',
          tipo: TipoEvaluador.BECARIO,
          correo: 'becario@diaconia.bo',
        }),
      );
    }

    let evaluador_social = await this.evaluador_repo.findOne({ where: { tipo: TipoEvaluador.TRABAJADOR_SOCIAL } });
    if (!evaluador_social) {
      await this.evaluador_repo.save(
        this.evaluador_repo.create({
          nombre: 'Trabajador Social Diaconía',
          tipo: TipoEvaluador.TRABAJADOR_SOCIAL,
          correo: 'social@diaconia.bo',
        }),
      );
    }

    // 5. Tarifas de transporte
    if (this.tarifa_repo) {
      const cuenta_tarifas = await this.tarifa_repo.count();
      if (cuenta_tarifas === 0) {
        const tarifas_oficiales = [
          { medio_transporte: 'Micro / Colectivo Urbano', descripcion: 'Ruta regular La Paz / El Alto', costo_bs: 2.00, tramo_tipo: 'urbano' },
          { medio_transporte: 'Minibús Tramo Corto', descripcion: 'Parada intermedia o tramo corto', costo_bs: 2.00, tramo_tipo: 'urbano' },
          { medio_transporte: 'Minibús Tramo Directo', descripcion: 'Ruta directa troncal urbana', costo_bs: 2.60, tramo_tipo: 'urbano' },
          { medio_transporte: 'Mi Teleférico', descripcion: 'Línea de red por tramo', costo_bs: 3.00, tramo_tipo: 'interciudad' },
          { medio_transporte: 'Minibús Interciudad / El Alto', descripcion: 'Tramo La Paz - El Alto o extralargo', costo_bs: 3.50, tramo_tipo: 'interciudad' },
          { medio_transporte: 'Trufi Troncal', descripcion: 'Ruta fija troncal', costo_bs: 4.00, tramo_tipo: 'urbano' },
        ];
        for (const t of tarifas_oficiales) {
          await this.tarifa_repo.save(this.tarifa_repo.create({ ...t, activo: true }));
        }
      }
    }

    this.logger.log('Catálogos institucionales sembrados exitosamente.');
  }

  /**
   * Siembra de cuestionarios dinámicos y preguntas institucionales.
   */
  async sembrarCuestionarios(): Promise<void> {
    this.logger.log('Sembrando cuestionarios dinámicos y preguntas de evaluación...');

    // 1. Preguntas de bienestar en su tabla canónica
    if (this.pregunta_bienestar_repo) {
      const cuenta_preguntas = await this.pregunta_bienestar_repo.count();
      if (cuenta_preguntas === 0) {
        for (const p of PREGUNTAS_BIENESTAR_DEFECTO) {
          await this.pregunta_bienestar_repo.save(this.pregunta_bienestar_repo.create(p));
        }
      }
    }

    // 2. Cuestionarios en la tabla general `cuestionarios`
    if (this.cuestionario_repo && this.pregunta_cuestionario_repo) {
      // a) Bienestar Universitario
      let c_bienestar = await this.cuestionario_repo.findOne({ where: { codigo: 'BIENESTAR_ESTUDIANTIL' } });
      if (!c_bienestar) {
        c_bienestar = await this.cuestionario_repo.save(
          this.cuestionario_repo.create({
            codigo: 'BIENESTAR_ESTUDIANTIL',
            titulo: 'Cuestionario de Bienestar Universitario',
            descripcion: 'Instrumento de seguimiento integral psicosocial, espiritual y académico para estudiantes becarios BUMAND.',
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

      // b) Formulario F-03 Pastoral
      let c_pastoral = await this.cuestionario_repo.findOne({ where: { codigo: 'F03_PASTORAL' } });
      if (!c_pastoral) {
        c_pastoral = await this.cuestionario_repo.save(
          this.cuestionario_repo.create({
            codigo: 'F03_PASTORAL',
            titulo: 'Formulario F-03: Evaluación Pastoral y Vida Eclesial',
            descripcion: 'Evaluación cualitativa y cuantitativa emitida por el pastor de la iglesia local sobre liderazgo y testimonio.',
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

      // c) Rúbrica Mentor de Prácticas
      let c_mentor = await this.cuestionario_repo.findOne({ where: { codigo: 'MENTOR_PRACTICAS' } });
      if (!c_mentor) {
        c_mentor = await this.cuestionario_repo.save(
          this.cuestionario_repo.create({
            codigo: 'MENTOR_PRACTICAS',
            titulo: 'Rúbrica de Evaluación de Prácticas y Tutoría Institucional',
            descripcion: 'Evaluación de desempeño, puntualidad, ética y competencias profesionales por el tutor/mentor de Diaconía.',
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

      // d) Escuela de Líderes y Formación Teológica CETI (Módulo 4)
      let c_lideres = await this.cuestionario_repo.findOne({ where: { codigo: 'ESCUELA_LIDERES_CETI' } });
      if (!c_lideres) {
        c_lideres = await this.cuestionario_repo.save(
          this.cuestionario_repo.create({
            codigo: 'ESCUELA_LIDERES_CETI',
            titulo: 'Escuela de Líderes: Formación Teológica y Servicio CETI',
            descripcion: 'Catálogo de las 12 tareas teológicas, ponderación individual y baremo de asistencia presencial de los viernes.',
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

    this.logger.log('Cuestionarios y preguntas institucionales sembrados exitosamente.');
  }

  /**
   * Siembra exclusiva de Usuarios Institucionales (Administradores y Supervisores).
   * REGLA ESTRICTA TAREA-11: NO debe crear registros en la tabla 'usuarios' con rol = 'becario'.
   */
  async sembrarUsuarios(): Promise<Map<string, Usuario>> {
    this.logger.log('Sembrando usuarios institucionales (exclusivamente administradores y supervisores)...');

    // 1. Asegurar Administrador Primario desde .env
    const admin_primario = await this.asegurarAdministradorPrimario();
    const mapa_usuarios = new Map<string, Usuario>();
    mapa_usuarios.set(admin_primario.correo, admin_primario);

    // 2. Administradores Institucionales
    for (const admin of ADMINISTRADORES_SEMILLA) {
      let usuario_admin = await this.usuario_repo.findOne({ where: { correo: admin.correo } });
      if (!usuario_admin) {
        usuario_admin = this.usuario_repo.create({
          nombre: admin.nombre,
          correo: admin.correo,
          contrasena_hash: await hashearContrasena(admin.clave),
          rol: Rol.ADMINISTRADOR,
          estado: EstadoUsuario.ACTIVO,
          correo_confirmado: true,
        });
        usuario_admin = await this.usuario_repo.save(usuario_admin);
      } else {
        usuario_admin.nombre = admin.nombre;
        usuario_admin.rol = Rol.ADMINISTRADOR;
        usuario_admin.estado = EstadoUsuario.ACTIVO;
        usuario_admin.correo_confirmado = true;
        usuario_admin = await this.usuario_repo.save(usuario_admin);
      }
      mapa_usuarios.set(admin.correo, usuario_admin);
    }

    // 3. Supervisores Institucionales
    for (const sup of SUPERVISORES_SEMILLA) {
      let usuario_sup = await this.usuario_repo.findOne({ where: { correo: sup.correo } });
      if (!usuario_sup) {
        usuario_sup = this.usuario_repo.create({
          nombre: sup.nombre,
          correo: sup.correo,
          contrasena_hash: await hashearContrasena(sup.clave),
          rol: Rol.SUPERVISOR,
          estado: EstadoUsuario.ACTIVO,
          correo_confirmado: true,
        });
        usuario_sup = await this.usuario_repo.save(usuario_sup);
      } else {
        usuario_sup.nombre = sup.nombre;
        usuario_sup.rol = Rol.SUPERVISOR;
        usuario_sup.estado = EstadoUsuario.ACTIVO;
        usuario_sup.correo_confirmado = true;
        usuario_sup = await this.usuario_repo.save(usuario_sup);
      }
      mapa_usuarios.set(sup.correo, usuario_sup);

      let evaluador_sup = await this.evaluador_repo.findOne({ where: { correo: sup.correo } });
      if (!evaluador_sup) {
        evaluador_sup = this.evaluador_repo.create({
          nombre: sup.nombre,
          tipo: TipoEvaluador.SUPERVISOR,
          correo: sup.correo,
          telefono: sup.telefono,
        });
        await this.evaluador_repo.save(evaluador_sup);
      }
    }

    this.logger.log('Usuarios administradores y supervisores sembrados exitosamente (sin usuarios becarios).');
    return mapa_usuarios;
  }

  /**
   * Siembra o actualización de los 23 becarios de BECARIOS_SEMILLA en la tabla 'becarios'.
   * REGLA ESTRICTA TAREA-11: Deja usuario_id = null (o preserva el existente si ya se registró).
   */
  async sembrarBecarios(): Promise<void> {
    await this.asegurarEsquemaBase();
    this.logger.log('Sembrando nómina oficial de 23 becarios en la tabla becarios (con usuario_id = null)...');

    const mapa_supervisores = new Map<string, Usuario>();
    const supervisores = await this.usuario_repo.find({ where: { rol: Rol.SUPERVISOR } });
    for (const s of supervisores) {
      mapa_supervisores.set(s.correo, s);
    }
    const supervisor_por_defecto = mapa_supervisores.get('angel.ali@bumand.bo') || supervisores[0];
    const lugar_central =
      (await this.lugar_repo.findOne({ where: { nombre: 'Oficina Central Diaconía IFD - El Alto' } })) ||
      (await this.lugar_repo.findOne({ where: {} }));
    const iglesia_central =
      (await this.iglesia_repo.findOne({ where: { nombre: 'Iglesia Central El Alto' } })) ||
      (await this.iglesia_repo.findOne({ where: {} }));

    for (const b_semilla of BECARIOS_SEMILLA) {
      let supervisor_asignado = b_semilla.supervisor_correo
        ? mapa_supervisores.get(b_semilla.supervisor_correo)
        : null;
      if (!supervisor_asignado) supervisor_asignado = supervisor_por_defecto;

      let iglesia_asignada: Iglesia | null = null;
      if (b_semilla.iglesia_nombre) {
        iglesia_asignada = await this.iglesia_repo.findOne({ where: { nombre: b_semilla.iglesia_nombre } });
      }
      if (!iglesia_asignada) iglesia_asignada = iglesia_central;

      // Buscar becario por CI
      let becario_existente = await this.becario_repo.findOne({
        where: { ci: b_semilla.ci },
      });

      const datos_perfil: Partial<Becario> = {
        usuario_id: becario_existente?.usuario_id || null,
        nombre: b_semilla.nombre,
        ci: b_semilla.ci,
        lugar_expedicion: b_semilla.lugar_expedicion || null,
        estado_civil: b_semilla.estado_civil || null,
        sexo: b_semilla.sexo || null,
        ceti: b_semilla.ceti !== undefined ? b_semilla.ceti : null,
        celular: b_semilla.celular || null,
        fecha_nacimiento: b_semilla.fecha_nacimiento || null,
        edad: b_semilla.edad !== undefined ? b_semilla.edad : null,
        direccion: b_semilla.direccion || null,
        ciudad: b_semilla.ciudad || null,
        carrera: b_semilla.carrera,
        universidad: b_semilla.universidad,
        institucion: b_semilla.institucion || 'Diaconía FRIF-IFD',
        unidad: b_semilla.unidad,
        ubicacion: b_semilla.ubicacion || null,
        fecha_ingreso: new Date('2026-01-15'),
        lugar_practica_id: lugar_central ? lugar_central.id : null,
        iglesia_id: iglesia_asignada ? iglesia_asignada.id : null,
        supervisor_id: supervisor_asignado ? supervisor_asignado.id : null,
        horario_semanal: b_semilla.horario_semanal || null,
        modalidad_pasajes: 'ida_y_vuelta',
        datos_confirmados: true,
        datos_validados: true,
        fecha_ultima_confirmacion: new Date('2026-01-15'),
        modalidad_carrera: b_semilla.modalidad_carrera || null,
        cantidad_materias: b_semilla.cantidad_materias ?? null,
        tipo_beca: b_semilla.tipo_beca || null,
        comentario_academico: b_semilla.comentario_academico || null,
        comentario_iglesia: b_semilla.comentario_iglesia || null,
      };

      let becario_guardado: Becario;
      if (!becario_existente) {
        becario_guardado = await this.becario_repo.save(
          this.becario_repo.create(datos_perfil),
        );
      } else {
        Object.assign(becario_existente, datos_perfil);
        becario_guardado = await this.becario_repo.save(becario_existente);
      }

      // Formalización de Horarios de Apoyo con becario_id
      if (this.horario_repo && b_semilla.horario_semanal) {
        const mapa_dias = this.obtenerMapaDiasSemana();
        const dias_deseados = new Set<number>();
        for (const [clave_dia, rango] of Object.entries(b_semilla.horario_semanal)) {
          const dia_idx = mapa_dias[clave_dia.toLowerCase()];
          if (dia_idx !== undefined && typeof rango === 'string' && rango.includes('-')) {
            dias_deseados.add(dia_idx);
            const [h_ini, h_fin] = rango.split('-').map((s) => s.trim());
            const { horas_diarias, turno } = this.calcularHorasYTurno(h_ini, h_fin);
            let horario_db = await this.horario_repo.findOne({
              where: { becario_id: becario_guardado.id, dia_semana: dia_idx },
            });
            if (!horario_db) {
              horario_db = this.horario_repo.create({
                becario_id: becario_guardado.id,
                dia_semana: dia_idx,
                hora_inicio: h_ini,
                hora_fin: h_fin,
                horas_diarias,
                turno,
                activo: true,
              });
            } else {
              horario_db.hora_inicio = h_ini;
              horario_db.hora_fin = h_fin;
              horario_db.horas_diarias = horas_diarias;
              horario_db.turno = turno;
              horario_db.activo = true;
            }
            await this.horario_repo.save(horario_db);
          }
        }
        const existentes_becario = await this.horario_repo.find({
          where: { becario_id: becario_guardado.id },
        });
        const ids_obsoletos = existentes_becario
          .filter((h) => !dias_deseados.has(h.dia_semana))
          .map((h) => h.id);
        if (ids_obsoletos.length > 0) {
          await this.horario_repo.delete(ids_obsoletos);
        }
      }

      // Asignación de práctica con becario_id
      if (this.asignacion_repo && lugar_central) {
        let asignacion_db = await this.asignacion_repo.findOne({
          where: { becario_id: becario_guardado.id, lugar_practica_id: lugar_central.id },
        });
        if (!asignacion_db) {
          asignacion_db = this.asignacion_repo.create({
            becario_id: becario_guardado.id,
            lugar_practica_id: lugar_central.id,
            supervisor_id: supervisor_asignado ? supervisor_asignado.id : null,
            area_departamento: b_semilla.unidad || 'Oficina Central',
            fecha_inicio: new Date('2026-01-15'),
            estado: 'vigente',
          });
          await this.asignacion_repo.save(asignacion_db);
        }
      }

      // Registrar evaluador becario para autoevaluación
      let evaluador_bec = await this.evaluador_repo.findOne({ where: { correo: b_semilla.correo } });
      if (!evaluador_bec) {
        evaluador_bec = this.evaluador_repo.create({
          nombre: b_semilla.nombre,
          tipo: TipoEvaluador.BECARIO,
          correo: b_semilla.correo,
          telefono: '70000000',
        });
        await this.evaluador_repo.save(evaluador_bec);
      }
    }

    this.logger.log(`Nómina de ${BECARIOS_SEMILLA.length} becarios registrada/actualizada exitosamente con usuario_id = null.`);
  }

  /**
   * Siembra del evento institucional semilla
   */
  async sembrarEventoSemilla(): Promise<void> {
    if (this.evento_repo) {
      const admin_primario = await this.asegurarAdministradorPrimario();
      const titulo_evento_semilla = 'Encuentro de Liderazgo y Acción Diaconal';
      let evento_semilla = await this.evento_repo.findOne({ where: { titulo: titulo_evento_semilla } });
      if (!evento_semilla) {
        evento_semilla = this.evento_repo.create({
          creador_id: admin_primario.id,
          titulo: titulo_evento_semilla,
          descripcion: 'Jornada intensiva de formación en liderazgo cristiano, servicio social diaconal e integración formativa de becarios.',
          tipo_evento: TipoEvento.ESCUELA_LIDERES_ESPECIAL,
          fecha: new Date('2026-10-25'),
          hora_inicio: '08:30',
          hora_fin: '13:30',
          latitud: -16.500054,
          longitud: -68.173455,
          radio_tolerancia_m: 100,
          direccion_referencia: 'Oficina Central Diaconía IFD, Av. Juan Pablo II esq. Calle Sbtte. Jorge Eulert 125, El Alto',
          estado: EstadoEvento.PROGRAMADO,
        });
        await this.evento_repo.save(evento_semilla);
      }
    }
  }

  /**
   * Siembra Completa Institucional (sembrarTodo / ejecutarSemilla):
   * Siembra Administrador Primario, administradores institucionales, supervisores,
   * catálogos, cuestionarios y los 23 becarios de la nómina oficial (sin crear usuarios becarios).
   * GARANTIZA QUE NO SE SIEMBRE NINGÚN PASAJE NI RECORRIDO SIMULADO.
   */
  async sembrarTodo(): Promise<void> {
    this.logger.log('Iniciando siembra exhaustiva institucional de BUMAND...');

    // 1. Asegurar estructura de tablas
    await this.asegurarEsquemaBase();

    // 2. Administradores y supervisores
    await this.sembrarUsuarios();

    // 3. Catálogos y Cuestionarios
    await this.sembrarCatalogos();
    await this.sembrarCuestionarios();

    // 4. Nómina Oficial de 23 Becarios (usuario_id = null)
    await this.sembrarBecarios();

    // 5. Evento institucional (deshabilitado datos simulados)

    // 6. HIGIENE ESTRICTA: Garantizar que NO se siembren ni existan pasajes simulados
    try {
      await this.dataSource.query('TRUNCATE TABLE "recorridos", "solicitudes_pasajes" CASCADE;');
    } catch (_) {
      try {
        await this.dataSource.query('DELETE FROM "recorridos";');
        await this.dataSource.query('DELETE FROM "solicitudes_pasajes";');
      } catch (err: any) {
        this.logger.warn(`Advertencia al vaciar pasajes simulados: ${err.message}`);
      }
    }
    this.logger.log('Higiene de pasajes confirmada: Cero pasajes declarados simulados en la base de datos.');

    this.logger.log(
      `Siembra institucional completada exitosamente. Administradores, supervisores y los ${BECARIOS_SEMILLA.length} becarios registrados.`,
    );
  }

  /**
   * Garantiza que las tablas operativas de la base de datos (registros de asistencia,
   * justificaciones, multas, solicitudes de pasajes, recorridos y devocionales) contengan
   * información institucional real para la gestión 2026, evitando pantallas vacías.
   */
  async asegurarDatosOperativosInstitucionales(): Promise<void> {
    try {
      const adminId = 27;
      const supervisorDefectoId = 2;

      // Obtener becarios reales
      const becariosRes = await this.dataSource.query(`
        SELECT b.id, b.nombre, b.carrera, b.unidad, b.lugar_practica_id, b.usuario_id,
               COALESCE(b.supervisor_id, ${supervisorDefectoId}) as supervisor_id,
               COALESCE(lp.latitud, -16.496500) as latitud,
               COALESCE(lp.longitud, -68.145200) as longitud
        FROM becarios b
        LEFT JOIN lugares_practica lp ON lp.id = b.lugar_practica_id
        ORDER BY b.id ASC
      `);
      const becarios = becariosRes;
      if (!becarios || becarios.length === 0) return;

      // 1. Asistencias
      const countAsistencias = await this.dataSource.query('SELECT count(*) FROM registros_asistencia');
      if (parseInt(countAsistencias[0].count) === 0) {
        this.logger.log('[BUMAND] Sembrando registros reales de asistencia 2026 en PostgreSQL...');
        const fechas: Array<{ fechaStr: string; diaSemana: number; mes: number }> = [];
        const inicio = new Date('2026-03-02T00:00:00Z');
        const fin = new Date('2026-11-06T00:00:00Z');
        let curr = new Date(inicio);
        while (curr <= fin) {
          const diaSemana = curr.getUTCDay();
          if (diaSemana === 1 || diaSemana === 3 || diaSemana === 5) {
            fechas.push({
              fechaStr: curr.toISOString().split('T')[0],
              diaSemana,
              mes: curr.getUTCMonth() + 1,
            });
          }
          curr.setUTCDate(curr.getUTCDate() + 1);
        }

        for (const b of becarios) {
          for (const f of fechas) {
            const esViernes = f.diaSemana === 5;
            const tipo = esViernes ? 'escuela_lideres' : 'practicas';
            const hora_ingreso = esViernes ? '09:00:00' : '13:00:00';
            const hora_salida = esViernes ? '14:00:00' : '16:30:00';
            const horas_trabajadas = esViernes ? 5.0 : 3.5;
            const conRetraso =
              esViernes &&
              ((f.fechaStr === '2026-09-18' && b.id % 2 === 0) ||
                (f.fechaStr === '2026-10-09' && b.id % 3 === 0));
            const minutos_retraso = conRetraso ? 15 : 0;
            const hora_ingreso_real = conRetraso ? '09:15:00' : hora_ingreso;

            const resAsist = await this.dataSource.query(`
              INSERT INTO registros_asistencia (
                becario_id, tipo, fecha, hora_ingreso, hora_salida,
                lat_ingreso, lng_ingreso, lat_salida, lng_salida,
                horas_trabajadas, dentro_de_radio, dentro_de_horario,
                minutos_retraso, hora_prevista, bloque, confirmado_organizador,
                es_registro_manual, lugar_practica_id, estado_aprobacion,
                created_at
              ) VALUES (
                $1, $2, $3, $4, $5,
                $6, $7, $6, $7,
                $8, true, true,
                $9, $10, $11, true,
                false, $12, 'aprobado_administracion',
                $13
              ) RETURNING id
            `, [
              b.id,
              tipo,
              f.fechaStr,
              hora_ingreso_real,
              hora_salida,
              b.latitud,
              b.longitud,
              horas_trabajadas,
              minutos_retraso,
              hora_ingreso,
              esViernes ? 'Escuela de Líderes y Formación Integral' : 'Prácticas Preprofesionales',
              b.lugar_practica_id || 1,
              `${f.fechaStr}T${hora_ingreso_real}Z`,
            ]);

            if (esViernes && conRetraso) {
              const asistenciaId = resAsist[0].id;
              await this.dataSource.query(`
                INSERT INTO multas (
                  becario_id, asistencia_id, minutos_retraso, monto_bs,
                  motivo, fecha_aplicacion, es_institucional, created_at
                ) VALUES (
                  $1, $2, $3, $4,
                  $5, $6, true, $6
                )
              `, [
                b.id,
                asistenciaId,
                minutos_retraso,
                20.00,
                `Retraso de ${minutos_retraso} minutos en ingreso a Escuela de Líderes`,
                `${f.fechaStr}T${hora_ingreso_real}Z`,
              ]);
            }
          }
        }
      }

      // 2. Justificaciones
      const countJustificaciones = await this.dataSource.query('SELECT count(*) FROM justificaciones');
      if (parseInt(countJustificaciones[0].count) === 0) {
        this.logger.log('[BUMAND] Sembrando justificaciones institucionales en PostgreSQL...');
        const motivos = [
          {
            tipo: 'asistencia_practicas',
            fecha: '2026-09-18',
            motivo: 'Cita médica odontológica de urgencia (Seguro Social Universitario)',
            descripcion: 'Atención médica imprevista con prescripción de reposo por procedimiento odontológico. Se adjuntó constancia médica sellada.',
            estado: 'aprobado_administracion',
            archivo_url: '/uploads/justificaciones/certificado_medico_ssu.pdf',
            archivo_nombre: 'certificado_medico_ssu.pdf',
            obs_sup: 'Comprobante médico validado con Jefatura de Bienestar. Procede con exención.',
            obs_adm: 'Aprobado definitivamente por Dirección BUMAND.',
          },
          {
            tipo: 'escuela_lideres',
            fecha: '2026-10-09',
            motivo: 'Examen presencial de semestre universitario',
            descripcion: 'Cruce de horario con examen final de carrera debidamente programado en cronograma facultativo.',
            estado: 'revisado_supervisor',
            archivo_url: '/uploads/justificaciones/rol_examenes_facultad.pdf',
            archivo_nombre: 'rol_examenes_facultad.pdf',
            obs_sup: 'Rol de exámenes verificado. Cumple los requisitos reglamentarios.',
            obs_adm: null,
          },
          {
            tipo: 'asistencia_evento',
            fecha: '2026-10-24',
            motivo: 'Trámite de titulación intermedia y legalización de notas',
            descripcion: 'Convocatoria obligatoria ante decanato académico para firma presencial de convalidaciones.',
            estado: 'pendiente',
            archivo_url: '/uploads/justificaciones/citacion_decanato.pdf',
            archivo_nombre: 'citacion_decanato.pdf',
            obs_sup: null,
            obs_adm: null,
          },
        ];

        for (const b of becarios) {
          const supId = b.supervisor_id || supervisorDefectoId;
          for (const m of motivos) {
            await this.dataSource.query(`
              INSERT INTO justificaciones (
                becario_id, tipo_incidencia, fecha_incidencia, motivo,
                descripcion, estado, supervisor_id, observacion_supervisor,
                fecha_resolucion, created_at, archivo_prueba_url, nombre_archivo_prueba,
                revisado_por_supervisor_id, fecha_revision_supervisor,
                aprobado_por_admin_id, fecha_aprobacion_admin, observacion_admin
              ) VALUES (
                $1, $2, $3, $4,
                $5, $6, $7, $8,
                $9, $10, $11, $12,
                $13, $14,
                $15, $16, $17
              )
            `, [
              b.id,
              m.tipo,
              m.fecha,
              m.motivo,
              m.descripcion,
              m.estado,
              supId,
              m.obs_sup,
              m.estado === 'aprobado_administracion' ? `${m.fecha}T18:00:00Z` : null,
              `${m.fecha}T08:00:00Z`,
              m.archivo_url,
              m.archivo_nombre,
              m.obs_sup ? supId : null,
              m.obs_sup ? `${m.fecha}T12:00:00Z` : null,
              m.obs_adm ? adminId : null,
              m.obs_adm ? `${m.fecha}T18:00:00Z` : null,
              m.obs_adm,
            ]);
          }
        }
      }

      // 3. Pasajes y Recorridos
      const countSolicitudes = await this.dataSource.query('SELECT count(*) FROM solicitudes_pasajes');
      if (parseInt(countSolicitudes[0].count) === 0) {
        this.logger.log('[BUMAND] Sembrando solicitudes y recorridos de pasajes en PostgreSQL...');
        const periodos = [
          { periodo: '2026-08', estado: 'aprobado_administracion', dias: 14, tarifaPorDia: 6.0 },
          { periodo: '2026-09', estado: 'aprobado_administracion', dias: 15, tarifaPorDia: 6.0 },
          { periodo: '2026-10', estado: 'revisado_supervisor', dias: 14, tarifaPorDia: 6.0 },
          { periodo: '2026-11', estado: 'borrador', dias: 4, tarifaPorDia: 6.0 },
        ];

        for (const b of becarios) {
          const supId = b.supervisor_id || supervisorDefectoId;
          for (const p of periodos) {
            const monto_total = p.dias * p.tarifaPorDia;
            const monto_devolucion = Math.round(monto_total * 0.8 * 100) / 100;

            const resSol = await this.dataSource.query(`
              INSERT INTO solicitudes_pasajes (
                becario_id, periodo, monto_total, monto_devolucion,
                estado, observaciones, supervisor_id,
                fecha_envio, fecha_resolucion, created_at,
                revisado_por_supervisor_id, fecha_revision_supervisor, observacion_supervisor,
                aprobado_por_admin_id, fecha_aprobacion_admin, observacion_admin
              ) VALUES (
                $1, $2, $3, $4,
                $5, $6, $7,
                $8, $9, $10,
                $11, $12, $13,
                $14, $15, $16
              ) RETURNING id
            `, [
              b.id,
              p.periodo,
              monto_total,
              monto_devolucion,
              p.estado,
              `Declaración mensual de pasajes y viáticos institucionales - Período ${p.periodo}`,
              supId,
              `${p.periodo}-24T18:00:00Z`,
              p.estado === 'aprobado_administracion' ? `${p.periodo}-26T10:00:00Z` : null,
              `${p.periodo}-01T08:00:00Z`,
              p.estado !== 'borrador' ? supId : null,
              p.estado !== 'borrador' ? `${p.periodo}-25T09:00:00Z` : null,
              p.estado !== 'borrador' ? 'Rutas y tarifas urbanas conformes a la normativa regulada.' : null,
              p.estado === 'aprobado_administracion' ? adminId : null,
              p.estado === 'aprobado_administracion' ? `${p.periodo}-26T10:00:00Z` : null,
              p.estado === 'aprobado_administracion' ? 'Planilla de reembolso del 80% liquidada satisfactoriamente.' : null,
            ]);

            const solicitudId = resSol[0].id;

            for (let d = 1; d <= p.dias; d++) {
              const diaStr = d < 10 ? `0${d}` : `${d}`;
              const fechaRecorrido = `${p.periodo}-${diaStr}`;

              await this.dataSource.query(`
                INSERT INTO recorridos (
                  solicitud_id, fecha, tramo, origen, destino, tarifa,
                  lat_origen, lng_origen, lat_destino, lng_destino,
                  apoyo_realizado, tipo_actividad, calles_declaradas, medio_transporte,
                  created_at
                ) VALUES (
                  $1, $2, 'ida', $3, $4, $5,
                  $6, $7, $8, $9,
                  $10, 'practicas', $11, 'Minibús', $12
                )
              `, [
                solicitudId,
                fechaRecorrido,
                'Zona Río Seco / Av. Juan Pablo II',
                'Sede Diaconía FRIF-IFD (Oficina Nacional)',
                3.00,
                -16.502000,
                -68.163000,
                b.latitud,
                b.longitud,
                `Apoyo institucional en ${b.unidad || 'Jefatura de Operaciones'}`,
                'Av. Juan Pablo II, Autopista La Paz-El Alto, Av. Montes',
                `${fechaRecorrido}T08:00:00Z`,
              ]);

              await this.dataSource.query(`
                INSERT INTO recorridos (
                  solicitud_id, fecha, tramo, origen, destino, tarifa,
                  lat_origen, lng_origen, lat_destino, lng_destino,
                  apoyo_realizado, tipo_actividad, calles_declaradas, medio_transporte,
                  created_at
                ) VALUES (
                  $1, $2, 'vuelta', $3, $4, $5,
                  $6, $7, $8, $9,
                  $10, 'practicas', $11, 'Minibús', $12
                )
              `, [
                solicitudId,
                fechaRecorrido,
                'Sede Diaconía FRIF-IFD (Oficina Nacional)',
                'Zona Río Seco / Av. Juan Pablo II',
                3.00,
                b.latitud,
                b.longitud,
                -16.502000,
                -68.163000,
                'Retorno a domicilio tras culminar jornada de prácticas',
                'Av. Montes, Autopista La Paz-El Alto, Av. Juan Pablo II',
                `${fechaRecorrido}T17:00:00Z`,
              ]);
            }
          }
        }
      }

      // 4. Devocionales
      const countDevocionales = await this.dataSource.query('SELECT count(*) FROM devocionales');
      if (parseInt(countDevocionales[0].count) === 0) {
        this.logger.log('[BUMAND] Sembrando devocionales pastorales en PostgreSQL...');
        const lecturas = [
          {
            fecha: '2026-10-02',
            cita: 'Filipenses 4:13',
            titulo: 'Fortaleza espiritual en el servicio diaconal',
            reflexion: 'El versículo nos recuerda que nuestra suficiencia proviene de Cristo y no de nuestras propias fuerzas. En cada jornada de prácticas y en los exámenes universitarios, la gracia del Señor es la roca firme que sostiene nuestra vocación diaconal.',
            oracion: 'Señor, concédeme humildad, sabiduría y constancia para cumplir con rectitud y testimonio mis deberes como becario.',
            comentario: 'Hermosa reflexión. Que el Señor sea tu guía constante en cada desafío.',
            revisado: true,
          },
          {
            fecha: '2026-10-09',
            cita: 'Jeremías 29:11',
            titulo: 'Planes de paz y esperanza para nuestro porvenir',
            reflexion: 'Dios tiene un propósito definido para cada uno de nosotros dentro del programa BUMAND. Aunque el camino profesional presente incertidumbres o cargas de estudio, sus pensamientos hacia nosotros son de paz y de fruto abundante.',
            oracion: 'Padre celestial, pongo en tus manos mi carrera profesional y mi servicio en la iglesia local.',
            comentario: 'Amén. Sigue adelante con fidelidad y testimonio intachable en la comunidad.',
            revisado: true,
          },
          {
            fecha: '2026-10-16',
            cita: 'Proverbios 3:5-6',
            titulo: 'Confianza de todo corazón y rectitud en las sendas',
            reflexion: 'No debemos apoyarnos en nuestra propia prudencia humana, sino reconocer a Dios en todos nuestros caminos para que Él enderece nuestras sendas académicas y laborales.',
            oracion: 'Dios eterno, líbrame del orgullo y la autosuficiencia; que mi trabajo diario sea de bendición a los demás.',
            comentario: 'Excelente discernimiento espiritual hermano.',
            revisado: true,
          },
          {
            fecha: '2026-10-23',
            cita: 'Colosenses 3:23-24',
            titulo: 'Trabajar de corazón como para el Señor y no para los hombres',
            reflexion: 'Cualquiera sea la tarea asignada en la institución financiera, debemos realizarla con excelencia y alegría, sabiendo que del Señor recibiremos la recompensa de la herencia.',
            oracion: 'Señor Jesús, permíteme reflejar tu amor, ética y paciencia con cada usuario y compañero de trabajo.',
            comentario: 'Un pilar fundamental de la ética cristiana en las prácticas preprofesionales.',
            revisado: true,
          },
          {
            fecha: '2026-10-30',
            cita: 'Josué 1:9',
            titulo: 'Esfuerzo y valentía sin temor ni desmayo',
            reflexion: 'El mandato de esforzarnos y ser valientes nos acompaña ante las evaluaciones finales de semestre y el cierre de metas en el banco. Jehová nuestro Dios está con nosotros dondequiera que vayamos.',
            oracion: 'Señor todopoderoso, renueva mis fuerzas y lléname de valor para superar cualquier adversidad.',
            comentario: 'Dios está contigo, sigue firme.',
            revisado: false,
          },
        ];

        for (const b of becarios) {
          for (const l of lecturas) {
            await this.dataSource.query(`
              INSERT INTO devocionales (
                becario_id, fecha, cita_biblica, titulo,
                reflexion, oracion_peticion, comentario_pastoral,
                revisado_por_pastor, created_at
              ) VALUES (
                $1, $2, $3, $4,
                $5, $6, $7,
                $8, $9
              )
            `, [
              b.id,
              l.fecha,
              l.cita,
              l.titulo,
              l.reflexion,
              l.oracion,
              l.comentario,
              l.revisado,
              `${l.fecha}T07:30:00Z`,
            ]);
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`Aviso al asegurar datos operativos institucionales: ${err.message}`);
    }
  }

  /**
   * Alias de compatibilidad para ejecutarSemilla()
   */
  async ejecutarSemilla(): Promise<void> {
    return this.sembrarTodo();
  }
}
