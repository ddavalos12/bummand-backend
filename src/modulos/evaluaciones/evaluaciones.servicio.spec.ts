import { createHmac } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EvaluacionesServicio, PESOS_PONDERADOS_MODULOS } from './evaluaciones.servicio';
import { Evaluacion, EstadoEvaluacion } from './entidades/evaluacion.entidad';
import { ModuloEvaluacion } from './entidades/modulo-evaluacion.entidad';
import { PeriodoEvaluacion, EstadoPeriodo } from './entidades/periodo-evaluacion.entidad';
import { Evaluador } from './entidades/evaluador.entidad';
import { EvaluacionPastor } from './entidades/evaluacion-pastor.entidad';
import { PreguntaBienestar } from './entidades/pregunta-bienestar.entidad';
import { EntregaTareaLideres, EstadoEntregaTarea } from './entidades/entrega-tarea-lideres.entidad';
import {
  DocumentoSemestralBecario,
  EstadoDocumentoSemestral,
  TipoDocumentoSemestral,
} from '../becarios/entidades/documento-semestral-becario.entidad';
import { AlmacenamientoServicio } from '../almacenamiento/almacenamiento.servicio';
import { ConfiguracionInstitucional } from '../becarios/entidades/configuracion-institucional.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';
import { GuardarTareaCatalogoLideresDto } from './dtos/escuela-lideres.dto';
import { GuardarFormularioF03Dto } from './dtos/guardar-formulario-f03.dto';
import {
  AccionConvalidacion,
  ConvalidarAdministracionDto,
} from './dtos/convalidar-administracion.dto';

describe('EvaluacionesServicio', () => {
  let servicio: EvaluacionesServicio;
  let evaluacion_repo: any;
  let modulo_repo: any;
  let periodo_repo: any;
  let evaluador_repo: any;
  let evaluacion_pastor_repo: any;
  let pregunta_bienestar_repo: any;
  let becario_repo: any;
  let entrega_tarea_repo: any;
  let documento_semestral_repo: any;
  let configuracion_repo: any;
  let almacenamiento_servicio: any;

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test_jwt_secret_bumand';
    evaluacion_repo = {
      create: jest.fn().mockImplementation((datos) => ({ ...datos, id: 1 })),
      save: jest.fn().mockImplementation((datos) => Promise.resolve({ ...datos })),
      findOne: jest.fn(),
      find: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    modulo_repo = {
      find: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
    };

    periodo_repo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
    };

    evaluador_repo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d, id: d.id || 1 })),
    };

    evaluacion_pastor_repo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d, id: d.id || 1 })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    pregunta_bienestar_repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: d.id || 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve(d)),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    becario_repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
    };

    entrega_tarea_repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d, id: d.id || 1 })),
    };

    documento_semestral_repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d, id: d.id || 1 })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    let registro_config_memoria: any = null;
    configuracion_repo = {
      findOne: jest.fn().mockImplementation(async () => registro_config_memoria),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation(async (d) => {
        registro_config_memoria = { ...d };
        return registro_config_memoria;
      }),
    };

    almacenamiento_servicio = {
      existeArchivoPorUrl: jest.fn().mockResolvedValue(true),
      eliminarArchivoPorUrl: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvaluacionesServicio,
        { provide: getRepositoryToken(Evaluacion), useValue: evaluacion_repo },
        { provide: getRepositoryToken(ModuloEvaluacion), useValue: modulo_repo },
        { provide: getRepositoryToken(PeriodoEvaluacion), useValue: periodo_repo },
        { provide: getRepositoryToken(Evaluador), useValue: evaluador_repo },
        { provide: getRepositoryToken(EvaluacionPastor), useValue: evaluacion_pastor_repo },
        { provide: getRepositoryToken(PreguntaBienestar), useValue: pregunta_bienestar_repo },
        { provide: getRepositoryToken(Becario), useValue: becario_repo },
        { provide: getRepositoryToken(EntregaTareaLideres), useValue: entrega_tarea_repo },
        { provide: getRepositoryToken(DocumentoSemestralBecario), useValue: documento_semestral_repo },
        { provide: getRepositoryToken(ConfiguracionInstitucional), useValue: configuracion_repo },
        { provide: AlmacenamientoServicio, useValue: almacenamiento_servicio },
      ],
    }).compile();

    servicio = module.get<EvaluacionesServicio>(EvaluacionesServicio);
  });

  describe('Cálculo matemático de Calificación Total (Pesos Ponderados de los 5 Módulos)', () => {
    it('debe sumar el 100% de los pesos ponderados entre los 5 módulos', () => {
      const suma_pesos = Object.values(PESOS_PONDERADOS_MODULOS).reduce(
        (acc, m) => acc + m.peso_porcentaje,
        0,
      );
      expect(suma_pesos).toBe(100);
      expect(Object.keys(PESOS_PONDERADOS_MODULOS).length).toBe(5);
    });

    it('debe calcular correctamente la calificación total y escala vigesimal con puntajes ponderados', () => {
      // Mod 1 (25%): 92 -> 23.00
      // Mod 2 (20%): 88 -> 17.60
      // Mod 3 (25%): 95 -> 23.75
      // Mod 4 (15%): 85 -> 12.75
      // Mod 5 (15%): 90 -> 13.50
      // Total: 23.00 + 17.60 + 23.75 + 12.75 + 13.50 = 90.60
      // Vigesimal: 90.60 * 0.2 = 18.12
      const resultado = servicio.calcularCalificacionPonderadaDirecta({
        1: 92,
        2: 88,
        3: 95,
        4: 85,
        5: 90,
      });

      expect(resultado.calificacion_total_100).toBe(90.6);
      expect(resultado.calificacion_vigesimal).toBe(18.12);
      expect(resultado.rendimiento).toBe('Sobresaliente');
    });

    it('debe calcular la calificación total consultando los registros de BD para un becario y periodo', async () => {
      evaluacion_repo.find.mockResolvedValue([
        { modulo_id: 1, puntaje: 90, estado: EstadoEvaluacion.COMPLETADO, modulo: { nombre: 'Liderazgo en la Iglesia' } },
        { modulo_id: 2, puntaje: 80, estado: EstadoEvaluacion.COMPLETADO, modulo: { nombre: 'Autoevaluación Académica' } },
        { modulo_id: 3, puntaje: 70, estado: EstadoEvaluacion.COMPLETADO, modulo: { nombre: 'Evaluación del Mentor' } },
        { modulo_id: 4, puntaje: 80, estado: EstadoEvaluacion.COMPLETADO, modulo: { nombre: 'Escuela de Líderes' } },
        { modulo_id: 5, puntaje: 60, estado: EstadoEvaluacion.COMPLETADO, modulo: { nombre: 'Evaluación Socioeconómica' } },
      ]);

      // Mod 1: 90 * 0.25 = 22.50
      // Mod 2: 80 * 0.20 = 16.00
      // Mod 3: 70 * 0.25 = 17.50
      // Mod 4: 80 * 0.15 = 12.00
      // Mod 5: 60 * 0.15 = 9.00
      // Total = 22.5 + 16 + 17.5 + 12 + 9 = 77.00
      // Vigesimal = 77 * 0.2 = 15.40
      const resultado = await servicio.calcularCalificacionTotal(1, 2);

      expect(resultado.calificacion_total_100).toBe(77.0);
      expect(resultado.calificacion_vigesimal).toBe(15.4);
      expect(resultado.rendimiento).toBe('Bueno');
      expect(resultado.es_completa).toBe(true);
      expect(resultado.modulos_evaluados).toBe(5);
      expect(resultado.detalles.length).toBe(5);
    });

    it('debe manejar módulos pendientes asignando puntaje 0 y calculando la ponderación parcial', async () => {
      evaluacion_repo.find.mockResolvedValue([
        { modulo_id: 1, puntaje: 100, estado: EstadoEvaluacion.COMPLETADO },
      ]);

      // Solo Mod 1: 100 * 0.25 = 25.00
      const resultado = await servicio.calcularCalificacionTotal(1, 2);

      expect(resultado.calificacion_total_100).toBe(25.0);
      expect(resultado.es_completa).toBe(false);
      expect(resultado.modulos_evaluados).toBe(1);
      expect(resultado.rendimiento).toBe('Insuficiente');
    });
  });

  describe('Formulario F-03 Pastoral y Estado de Periodos', () => {
    it('debe registrar el Formulario F-03 pastoral y actualizar puntaje de la evaluación', async () => {
      evaluacion_repo.findOne.mockResolvedValue({
        id: 1,
        modulo_id: 1,
        puntaje: null,
        estado: EstadoEvaluacion.PENDIENTE,
      });
      evaluacion_pastor_repo.findOne.mockResolvedValue(null);

      const f03_dto = {
        pastor_nombre: 'Pr. Juan Carlos',
        pastor_correo: 'pastor@iglesia.bo',
        iglesia_nombre: 'Iglesia Central',
        puntaje: 95.0,
        observaciones: 'Excelente vocación pastoral',
        campos_formulario: { compromiso: 'Sí', testimonio: 'Intachable' },
      };

      const resultado = await servicio.registrarFormularioF03(1, f03_dto);

      expect(resultado).toBeDefined();
      expect(resultado.pastor_nombre).toBe('Pr. Juan Carlos');
      expect(evaluacion_repo.save).toHaveBeenCalled();
    });

    it('debe cambiar el estado de un periodo académico entre abierto y cerrado', async () => {
      periodo_repo.findOne.mockResolvedValue({
        id: 2,
        nombre: 'Semestre II · 2026',
        estado: EstadoPeriodo.ABIERTO,
      });

      const periodo_actualizado = await servicio.cambiarEstadoPeriodo(2, EstadoPeriodo.CERRADO);

      expect(periodo_actualizado.estado).toBe(EstadoPeriodo.CERRADO);
      expect(periodo_repo.save).toHaveBeenCalled();
    });

    it('debe asegurar que se listen los 5 módulos semestrales canónicos', async () => {
      modulo_repo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([
        { id: 1, orden: 1, nombre: 'Liderazgo en la Iglesia (Formulario F-03)' },
        { id: 2, orden: 2, nombre: 'Autoevaluación Académica' },
        { id: 3, orden: 3, nombre: 'Evaluación del Mentor / Prácticas' },
        { id: 4, orden: 4, nombre: 'Evaluación Escuela de Líderes' },
        { id: 5, orden: 5, nombre: 'Evaluación Socioeconómica' },
      ]);

      const modulos = await servicio.listarModulos();

      expect(modulos.length).toBe(5);
      expect(modulo_repo.save).toHaveBeenCalledTimes(5);
    });

    it('debe rechazar la creación de un periodo si los pesos no suman 100%', async () => {
      await expect(
        servicio.crearPeriodo({
          nombre: 'Periodo Inválido',
          fecha_inicio: '2026-01-01',
          fecha_fin: '2026-06-30',
          peso_academica: 30,
          peso_liderazgo: 30,
          peso_practicas: 30,
          peso_mentor: 10,
          peso_socioeconomica: 10, // Suma = 110
        }),
      ).rejects.toThrow('La suma de los pesos porcentuales debe ser exactamente 100');
    });

    it('debe crear un periodo exitosamente cuando los pesos suman 100%', async () => {
      periodo_repo.save.mockImplementation((p) => Promise.resolve({ ...p, id: 10 }));

      const periodo = await servicio.crearPeriodo({
        nombre: 'Periodo Válido',
        fecha_inicio: '2026-01-01',
        fecha_fin: '2026-06-30',
        peso_academica: 20,
        peso_liderazgo: 20,
        peso_practicas: 20,
        peso_mentor: 20,
        peso_socioeconomica: 20,
      });

      expect(periodo.id).toBe(10);
      expect(periodo.peso_academica).toBe(20);
      expect(periodo_repo.save).toHaveBeenCalled();
    });

    it('debe calcular calificación total respetando pesos dinámicos configurados en el periodo', async () => {
      // Periodo con 20% en cada uno de los 5 módulos
      periodo_repo.findOne.mockResolvedValue({
        id: 3,
        peso_liderazgo: 20,
        peso_academica: 20,
        peso_practicas: 20,
        peso_mentor: 20,
        peso_socioeconomica: 20,
      });

      evaluacion_repo.find.mockResolvedValue([
        { modulo_id: 1, puntaje: 100, estado: EstadoEvaluacion.COMPLETADO },
        { modulo_id: 2, puntaje: 100, estado: EstadoEvaluacion.COMPLETADO },
        { modulo_id: 3, puntaje: 100, estado: EstadoEvaluacion.COMPLETADO },
        { modulo_id: 4, puntaje: 100, estado: EstadoEvaluacion.COMPLETADO },
        { modulo_id: 5, puntaje: 50, estado: EstadoEvaluacion.COMPLETADO },
      ]);

      // 4 módulos con 100 * 0.2 = 80 + 1 módulo con 50 * 0.2 = 10 -> Total = 90
      const res = await servicio.calcularCalificacionTotal(1, 3);
      expect(res.calificacion_total_100).toBe(90.0);
      expect(res.rendimiento).toBe('Sobresaliente');
    });
  });

  describe('Cuestionario Oficial de Bienestar Universitario (26 preguntas)', () => {
    it('debe retornar las 26 preguntas canónicas por defecto si la base de datos está vacía', async () => {
      pregunta_bienestar_repo.find.mockResolvedValue([]);
      const preguntas = await servicio.obtenerCuestionarioBienestar();
      expect(preguntas.length).toBe(26);
      expect(preguntas[0].numero_orden).toBe(1);
      expect(preguntas[25].numero_orden).toBe(26);
    });

    it('debe actualizar y guardar preguntas modificadas del cuestionario de bienestar', async () => {
      const payload = [
        {
          numero_orden: 1,
          titulo: 'Horas de sueño modificada',
          enunciado: '¿Cuántas horas duerme?',
          categoria: 'salud_bienestar',
          opciones: ['Menos de 6', 'Entre 6 y 8', 'Más de 8'],
          activa: true,
        },
      ];
      pregunta_bienestar_repo.findOne.mockResolvedValue(null);
      pregunta_bienestar_repo.save.mockImplementation((ent: any) => Promise.resolve(ent));
      pregunta_bienestar_repo.find.mockResolvedValue(payload);

      const res = await servicio.actualizarCuestionarioBienestar(payload);
      expect(res.length).toBe(1);
      expect(res[0].titulo).toBe('Horas de sueño modificada');
    });
  });

  describe('Criterios Oficiales de Evaluación y Consolidado Semestral', () => {
    it('debe calcular puntaje académico por criterio según promedio y reprobadas', () => {
      // >= 70 sin reprobadas: 20 pts
      expect(servicio.calcularPuntajeAcademicoPorCriterio(75, 0)).toBe(20);
      // < 70 sin reprobadas: 15 pts
      expect(servicio.calcularPuntajeAcademicoPorCriterio(65, 0)).toBe(15);
      // 1 materia reprobada y promedio > 51: 10 pts
      expect(servicio.calcularPuntajeAcademicoPorCriterio(80, 1)).toBe(10);
      // 1 materia reprobada y promedio <= 51: 0 pts
      expect(servicio.calcularPuntajeAcademicoPorCriterio(50, 1)).toBe(0);
      // Más de una materia reprobada: 0 pts
      expect(servicio.calcularPuntajeAcademicoPorCriterio(70, 2)).toBe(0);
      expect(servicio.calcularPuntajeAcademicoPorCriterio(70, 3)).toBe(0);
    });

    it('debe retornar la calificación literal oficial exacta según el total sobre 100', () => {
      expect(servicio.obtenerCalificacionLiteralOficial(70)).toBe('Aprobación óptima');
      expect(servicio.obtenerCalificacionLiteralOficial(100)).toBe('Aprobación óptima');
      expect(servicio.obtenerCalificacionLiteralOficial(69)).toBe('Aprobación Condicionada');
      expect(servicio.obtenerCalificacionLiteralOficial(51)).toBe('Aprobación Condicionada');
      expect(servicio.obtenerCalificacionLiteralOficial(50)).toBe('Reprobó y debe abandonar el programa');
      expect(servicio.obtenerCalificacionLiteralOficial(0)).toBe('Reprobó y debe abandonar el programa');
    });

    it('debe obtener el consolidado semestral desde la base de datos sin registros simulados cuando está vacía', async () => {
      const consolidado = await servicio.obtenerConsolidadoSemestral('II-2026');
      expect(consolidado.periodo).toBe('II-2026');
      expect(consolidado.total_becarios).toBe(0);
      expect(consolidado.registros.length).toBe(0);
      expect(consolidado.criterios_oficiales).toBeDefined();
      expect(consolidado.rangos_aprobacion.length).toBe(3);
    });
  });

  describe('Procesamiento de Evaluaciones Mentor QR y Socioeconómica', () => {
    it('debe procesar receptor mentor QR calculando puntaje vigesimal sobre 20', async () => {
      periodo_repo.findOne.mockResolvedValue({ id: 1, estado: EstadoPeriodo.ACTIVO });
      modulo_repo.find.mockResolvedValue([{ id: 3, clave_sistema: 'evaluacion_mentor' }]);
      evaluador_repo.find.mockResolvedValue([{ id: 1, nombre: 'Mentor Test' }]);
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 99 }));

      const token = (servicio as any).generarTokenQrMentor(1, 2);

      const resultado = await servicio.procesarReceptorMentorQr({
        becario_id: 1,
        periodo_id: 2,
        token,
        nombre_mentor: 'David Limachi',
        unidad_agencia: 'Iglesia Central',
        semestre_gestion: 'II-2025',
        calificaciones_1_18: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
        preguntas_19_21: {
          p19_puntos_fuertes: 'Gran compromiso y liderazgo',
          p20_areas_mejora: 'Gestión del tiempo',
          p21_comentario_general: 'Recomendado',
        },
      } as any);

      expect(resultado).toBeDefined();
      expect(resultado.id).toBe(99);
      expect(resultado.puntaje).toBe(20);
    });

    it('debe procesar receptor socioeconómica calculando puntaje sobre 20 y semáforo', async () => {
      periodo_repo.findOne.mockResolvedValue({ id: 1, estado: EstadoPeriodo.ACTIVO });
      modulo_repo.find.mockResolvedValue([{ id: 5, clave_sistema: 'evaluacion_socioeconomica' }]);
      evaluador_repo.find.mockResolvedValue([{ id: 2, nombre: 'Trabajador Social' }]);
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 101 }));

      const respuestas: Record<number, any> = {};
      for (let i = 1; i <= 26; i++) {
        respuestas[i] = 1;
      }

      const resultado = await servicio.procesarReceptorSocioeconomica({
        becario_id: 1,
        periodo: 'II-2025',
        respuestas_26_preguntas: respuestas,
      });

      expect(resultado).toBeDefined();
      expect(resultado.id).toBe(101);
      expect(resultado.puntaje).toBeDefined();
      expect(resultado.semaforo_socioeconomico).toBe('verde');
    });
  });

  describe('TAREA-02: Evaluación Módulo 3 (Perfil Supervisor o Celular Estudiante con Validación de Identidad)', () => {
    it('debe listar becarios asignados al supervisor con su estado de evaluación del Módulo 3', async () => {
      const supervisor: Usuario = {
        id: 10,
        nombre: 'Angel Ali',
        correo: 'angel.ali@bumand.bo',
        rol: Rol.SUPERVISOR,
      } as any;

      becario_repo.find.mockResolvedValue([
        { id: 1, nombre: 'Juan Perez', carrera: 'Sistemas', universidad: 'UMSA', ci: '1234567', supervisor_id: 10 },
      ]);
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      evaluacion_repo.findOne.mockResolvedValue({
        id: 50,
        becario_id: 1,
        modulo_id: 3,
        periodo_id: 2,
        puntaje: 18.5,
        estado: EstadoEvaluacion.COMPLETADO,
        datos_formulario: { modalidad_llenado: 'perfil_supervisor', codigo_verificacion: '654321' },
      });

      const resultado = await servicio.obtenerBecariosAsignadosModulo3(supervisor, 2);

      expect(resultado).toBeDefined();
      expect(resultado.length).toBe(1);
      expect(resultado[0].becario_id).toBe(1);
      expect(resultado[0].evaluado).toBe(true);
      expect(resultado[0].puntaje).toBe(18.5);
      expect(resultado[0].modalidad_llenado).toBe('perfil_supervisor');
    });

    it('debe obtener la evaluación previa del Módulo 3 de un becario para precargar respuestas', async () => {
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      evaluacion_repo.findOne.mockResolvedValue({
        id: 50,
        becario_id: 1,
        modulo_id: 3,
        periodo_id: 2,
        puntaje: 19.0,
        datos_formulario: { calificaciones_1_18: [10, 9], modalidad_llenado: 'celular_estudiante' },
      });

      const res = await servicio.obtenerEvaluacionModulo3Becario(1, 2);

      expect(res.evaluado).toBe(true);
      expect(res.datos_formulario).toBeDefined();
      expect(res.modalidad_llenado).toBe('celular_estudiante');
    });

    it('debe procesar receptor mentor registrando modalidad_llenado y codigo_verificacion', async () => {
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      evaluador_repo.findOne.mockResolvedValue({ id: 5, nombre: 'Angel Ali', tipo: 'supervisor' });
      evaluacion_repo.findOne.mockResolvedValue(null);
      becario_repo.find.mockResolvedValue([{ id: 1, supervisor_id: 10 }]);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 75 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 75 }));

      const supervisor: Usuario = {
        id: 10,
        nombre: 'Angel Ali',
        correo: 'angel.ali@bumand.bo',
        rol: Rol.SUPERVISOR,
      } as any;

      const token = (servicio as any).generarTokenQrMentor(1, 2);

      const res = await servicio.procesarReceptorMentorQr(
        {
          becario_id: 1,
          periodo_id: 2,
          token,
          modalidad_llenado: 'perfil_supervisor',
          codigo_verificacion: '123456',
          calificaciones_1_18: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
          puntaje_19: 3.33,
          puntaje_20: 3.33,
          puntaje_21: 3.34,
        },
        supervisor,
      );

      expect(res).toBeDefined();
      expect(res.puntaje).toBe(20);
      expect((res.datos_formulario as any).modalidad_llenado).toBe('perfil_supervisor');
      expect((res.datos_formulario as any).codigo_verificacion).toBe('123456');
    });

    it('debe rechazar con ForbiddenException si un BECARIO intenta enviar evaluación del Mentor', async () => {
      const becario_user: Usuario = { id: 33, nombre: 'Becario', rol: Rol.BECARIO } as any;
      await expect(
        servicio.procesarReceptorMentorQr(
          {
            becario_id: 2,
            periodo_id: 2,
            calificaciones_1_18: [10],
          } as any,
          becario_user,
        ),
      ).rejects.toThrow('Los becarios no están autorizados');
    });

    it('debe ocultar datos_formulario al BECARIO en obtenerEvaluacionModulo3Becario', async () => {
      const becario_user: Usuario = { id: 33, nombre: 'Becario', rol: Rol.BECARIO } as any;
      evaluacion_repo.findOne.mockResolvedValue({
        id: 10,
        becario_id: 2,
        modulo_id: 3,
        estado: EstadoEvaluacion.COMPLETADO,
        datos_formulario: { calificaciones_1_18: { 1: 10 } },
      });

      const res: any = await servicio.obtenerEvaluacionModulo3Becario(2, 2, becario_user);
      expect(res.evaluado).toBe(true);
      expect(res.datos_formulario).toBeNull();
      expect(res.evaluacion).toBeNull();
      expect(res.restringido_becario).toBe(true);
    });

    it('debe generar QR identificador firmado sin exponer código OTP para el BECARIO', async () => {
      const becario_user: Usuario = { id: 33, nombre: 'Daniel Davalos', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({
        id: 2,
        usuario_id: 33,
        nombre: 'Daniel Davalos',
        supervisor: { nombre: 'Angel Ali' },
      });
      evaluacion_repo.findOne.mockResolvedValue(null);

      const res: any = await servicio.obtenerMiQrModulo3(becario_user);
      expect(res.becario_id).toBe(2);
      expect(res.qr_url).toContain('/evaluar-mentor?becario_id=2&token=');
      expect(res.codigo).toBeUndefined();
    });
  });

  describe('TAREA-13: Subida y Revisión Directa de Documentos Académicos', () => {
    it('debe subir récord académico colocando la evaluación en EN_REVISION_ADMINISTRACION', async () => {
      const becario_user: Usuario = { id: 7, nombre: 'Estudiante', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 1, usuario_id: 7 });
      evaluador_repo.findOne.mockResolvedValue({ id: 1 });
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 80 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 80 }));

      const resultado = await servicio.subirDocumentoAcademico(
        {
          periodo_id: 2,
          tipo_documento: 'record_academico',
        },
        { filename: 'record-123.pdf', originalname: 'Record_2026.pdf', size: 2048 },
        becario_user,
      );

      expect(resultado).toBeDefined();
      expect(resultado.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(resultado.archivo_record_academico).toBe('/uploads/academicos/record-123.pdf');
      expect((resultado as any).record_academico).toBe('/uploads/academicos/record-123.pdf');
    });

    it('debe incluir EN_REVISION_ADMINISTRACION en pendientes de administración', async () => {
      const mockQueryBuilder: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: 80,
            modulo_id: 2,
            estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            archivo_record_academico: '/uploads/academicos/rec.pdf',
            archivo_historial_academico: null,
          },
        ]),
      };
      evaluacion_repo.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);

      const lista = await servicio.obtenerPendientesAdministracion(2);

      expect(lista.length).toBe(1);
      expect(lista[0].estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect((lista[0] as any).record_academico).toBe('/uploads/academicos/rec.pdf');
    });
  });

  describe('TAREA-12: Escuela de Líderes CETI (Módulo 4) - Patrón Classroom', () => {
    it('debe listar las tareas CETI registradas en configuración y resumen para un becario', async () => {
      const becario_user: Usuario = { id: 7, nombre: 'Estudiante', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 1, usuario_id: 7 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      entrega_tarea_repo.find.mockResolvedValue([
        {
          id: 10,
          tarea_numero: 1,
          estado: EstadoEntregaTarea.REVISADO,
          puntaje_obtenido: 8.33,
        },
      ]);

      const resultado = await servicio.obtenerTareasEscuelaLideres(becario_user, 1, 2);

      expect(resultado.tareas.length).toBe(0);
      expect(resultado.resumen.total_tareas).toBe(0);
      expect(resultado.resumen.revisadas).toBe(0);
      expect(resultado.resumen.puntaje_acumulado_100).toBe(0);
    });

    it('debe entregar una tarea CETI registrando archivo de evidencia', async () => {
      const becario_user: Usuario = { id: 7, nombre: 'Estudiante', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 1, usuario_id: 7 });
      entrega_tarea_repo.findOne.mockResolvedValue(null);
      entrega_tarea_repo.create.mockImplementation((d: any) => ({ ...d, id: 15 }));
      entrega_tarea_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 15 }));

      const entrega = await servicio.entregarTareaEscuelaLideres(
        {
          periodo_id: 2,
          tarea_numero: 2,
          archivo_evidencia_url: '/uploads/escuela-lideres/tarea2.pdf',
          nombre_archivo: 'Tarea2.pdf',
          comentario_becario: 'Entrega puntual',
        },
        becario_user,
      );

      expect(entrega).toBeDefined();
      expect(entrega.estado).toBe(EstadoEntregaTarea.ENTREGADO);
      expect(entrega.archivo_evidencia_url).toBe('/uploads/escuela-lideres/tarea2.pdf');
    });

    it('debe revisar una entrega y recalcular automáticamente la nota del Módulo 4', async () => {
      const facilitador: Usuario = { id: 20, nombre: 'Facilitador CETI', rol: Rol.SUPERVISOR } as any;
      const mock_entrega = {
        id: 15,
        becario_id: 1,
        periodo_id: 2,
        tarea_numero: 1,
        ponderacion_maxima: 8.33,
        estado: EstadoEntregaTarea.ENTREGADO,
        puntaje_obtenido: null,
      };

      entrega_tarea_repo.findOne.mockResolvedValue(mock_entrega);
      entrega_tarea_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d }));
      entrega_tarea_repo.find.mockResolvedValue([
        { ...mock_entrega, estado: EstadoEntregaTarea.REVISADO, puntaje_obtenido: 8.33 },
      ]);
      evaluador_repo.findOne.mockResolvedValue({ id: 4, tipo: 'facilitador' });
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 95 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 95 }));

      const resultado = await servicio.revisarEntregaEscuelaLideres(
        15,
        {
          estado: EstadoEntregaTarea.REVISADO,
          puntaje_obtenido: 8.33,
          comentario_revisor: 'Excelente análisis bíblico',
        },
        facilitador,
      );

      expect(resultado.entrega.estado).toBe(EstadoEntregaTarea.REVISADO);
      expect(resultado.entrega.puntaje_obtenido).toBe(8.33);
      expect(resultado.evaluacion_modulo_4).toBeDefined();
      expect(resultado.evaluacion_modulo_4.modulo_id).toBe(4);
      expect(resultado.evaluacion_modulo_4.puntaje).toBe(8.33);
      expect(resultado.evaluacion_modulo_4.estado).toBe(EstadoEvaluacion.COMPLETADO);
    });

    it('debe resolver becario_id real por CI o nombre normalizado cuando dto.becario_id no existe en BD', async () => {
      const facilitador: Usuario = { id: 20, nombre: 'Facilitador CETI', rol: Rol.SUPERVISOR } as any;
      becario_repo.findOne.mockResolvedValue(null);
      becario_repo.find.mockResolvedValue([
        { id: 42, ci: '9876543-LP', nombre: 'José María Pérez', usuario: { nombre: 'José María Pérez' } },
      ]);
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      entrega_tarea_repo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 88,
          becario_id: 42,
          periodo_id: 2,
          tarea_numero: 3,
          ponderacion_maxima: 8.33,
          estado: EstadoEntregaTarea.ENTREGADO,
          puntaje_obtenido: null,
        });
      entrega_tarea_repo.create.mockImplementation((d: any) => ({ ...d, id: 88 }));
      entrega_tarea_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 88 }));
      entrega_tarea_repo.find.mockResolvedValue([
        { id: 88, becario_id: 42, periodo_id: 2, tarea_numero: 3, estado: EstadoEntregaTarea.REVISADO, puntaje_obtenido: 8.33 },
      ]);
      evaluador_repo.findOne.mockResolvedValue({ id: 4, tipo: 'facilitador' });
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 99 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 99 }));

      const resultado = await servicio.revisarTareaPorNumeroEscuelaLideres(
        3,
        {
          becario_id: 9999,
          becario_nombre: 'jose maria perez',
          estado: EstadoEntregaTarea.REVISADO,
          puntaje_obtenido: 8.33,
        },
        facilitador,
      );

      expect(entrega_tarea_repo.create).toHaveBeenCalledWith(expect.objectContaining({ becario_id: 42 }));
      expect(resultado.entrega.becario_id).toBe(42);
    });

    it('debe lanzar NotFoundException si no existe ningún becario en BD al revisar por número', async () => {
      const facilitador: Usuario = { id: 20, nombre: 'Facilitador CETI', rol: Rol.SUPERVISOR } as any;
      becario_repo.findOne.mockResolvedValue(null);
      becario_repo.find.mockResolvedValue([]);

      await expect(
        servicio.revisarTareaPorNumeroEscuelaLideres(
          1,
          { becario_id: 9999, estado: EstadoEntregaTarea.REVISADO, puntaje_obtenido: 8 },
          facilitador,
        ),
      ).rejects.toThrow('No se encontró ningún becario registrado en la base de datos.');
    });

    it('debe validar GuardarTareaCatalogoLideresDto con ValidationPipe estricto aceptando alias y conservando lecturas_pdf y enlaces_lectura', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const entrada = {
        tarea_numero: 5,
        titulo: 'Misión y Liderazgo Comunitario',
        modulo_tematico: 'Módulo III: Servicio Social',
        descripcion: 'Leer el documento adjunto y responder el cuestionario.',
        fecha_limite: '2026-11-30',
        ponderacion: 8.33,
        publicar_apk: true,
        lecturas_pdf: [
          {
            nombre: 'Guia_Liderazgo.pdf',
            url: '/uploads/escuela-lideres/guia-liderazgo.pdf',
            tamano: '1.4 MB',
          },
        ],
        enlaces_lectura: [
          {
            titulo: 'Artículo CETI',
            url: 'https://ceti.example.org/lectura-5',
          },
        ],
        lectura_pdf_url: '/uploads/escuela-lideres/guia-liderazgo.pdf',
        lectura_pdf_nombre: 'Guia_Liderazgo.pdf',
        enlace_lectura: 'https://ceti.example.org/lectura-5',
      };

      const validado = (await pipe.transform(entrada, {
        type: 'body',
        metatype: GuardarTareaCatalogoLideresDto,
      })) as GuardarTareaCatalogoLideresDto;

      expect(validado.tarea_numero).toBe(5);
      expect(validado.modulo_tematico).toBe('Módulo III: Servicio Social');
      expect(validado.publicar_apk).toBe(true);
      expect(validado.lecturas_pdf).toEqual(entrada.lecturas_pdf);
      expect(validado.enlaces_lectura).toEqual(entrada.enlaces_lectura);
    });

    it('debe persistir lecturas_pdf y enlaces_lectura en configuraciones_institucionales usando alias y devolverlos en obtenerTareasEscuelaLideres', async () => {
      const becario_user: Usuario = { id: 10, nombre: 'Becario Prueba', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 10 });
      becario_repo.find.mockResolvedValue([{ id: 7, usuario_id: 10 }]);
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      entrega_tarea_repo.findOne.mockResolvedValue(null);
      entrega_tarea_repo.find.mockResolvedValue([]);

      const guardado = await servicio.guardarTareaCatalogoEscuelaLideres({
        tarea_numero: 4,
        titulo: 'Taller de Liderazgo Cristiano',
        modulo_tematico: 'Módulo II: Mayordomía',
        descripcion: 'Analizar las lecturas obligatorias.',
        publicar_apk: true,
        lecturas_pdf: [
          {
            nombre: 'Lectura_04.pdf',
            url: '/uploads/escuela-lideres/lectura-04.pdf',
            tamano: '820 KB',
          },
        ],
        enlaces_lectura: [
          {
            titulo: 'Video de apoyo',
            url: 'https://ejemplo.org/video-04',
          },
        ],
      });

      expect(guardado.exito).toBe(true);
      expect(guardado.tarea.numero).toBe(4);
      expect(guardado.tarea.modulo).toBe('Módulo II: Mayordomía');
      expect(guardado.tarea.publicada_apk).toBe(true);
      expect(guardado.tarea.lecturas_pdf).toHaveLength(1);
      expect(guardado.tarea.enlaces_lectura).toHaveLength(1);
      expect(configuracion_repo.save).toHaveBeenCalled();

      const listado = await servicio.obtenerTareasEscuelaLideres(becario_user, 7, 2);
      const tarea_4 = listado.tareas.find((t: any) => t.numero === 4);
      expect(tarea_4).toBeDefined();
      expect(tarea_4!.modulo).toBe('Módulo II: Mayordomía');
      expect(tarea_4!.lecturas_pdf).toEqual([
        {
          nombre: 'Lectura_04.pdf',
          url: '/uploads/escuela-lideres/lectura-04.pdf',
          tamano: '820 KB',
        },
      ]);
      expect(tarea_4!.enlaces_lectura).toEqual([
        {
          titulo: 'Video de apoyo',
          url: 'https://ejemplo.org/video-04',
        },
      ]);
      expect(tarea_4!.lectura_pdf_url).toBe('/uploads/escuela-lideres/lectura-04.pdf');
      expect(tarea_4!.enlace_lectura).toBe('https://ejemplo.org/video-04');
    });

    it('debe permitir que un ADMINISTRADOR suba evidencia para un becario_id específico sin usar usuario.id', async () => {
      const admin_user: Usuario = {
        id: 1,
        nombre: 'Coordinador Admin',
        rol: Rol.ADMINISTRADOR,
      } as any;

      becario_repo.findOne.mockImplementation(async (opts: any) => {
        if (opts?.where?.id === 14) {
          return { id: 14, usuario_id: 50, nombre: 'María Fernández' };
        }
        return null;
      });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      entrega_tarea_repo.findOne.mockResolvedValue(null);
      entrega_tarea_repo.create.mockImplementation((d: any) => ({ ...d, id: 201 }));
      entrega_tarea_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 201 }));

      const entrega = await servicio.entregarTareaEscuelaLideres(
        {
          becario_id: 14,
          tarea_numero: 3,
          archivo_evidencia_url: 'https://r2.bumand.bo/escuela-lideres/maria-t3.pdf',
          nombre_archivo: 'Maria_Fernandez_T3.pdf',
          tamano_archivo: '1.1 MB',
          comentario_becario: 'Subido por coordinación',
        },
        admin_user,
      );

      expect(entrega.becario_id).toBe(14);
      expect(entrega.becario_id).not.toBe(admin_user.id);
      expect(entrega.estado).toBe(EstadoEntregaTarea.ENTREGADO);
      expect(entrega.archivo_evidencia_url).toBe('https://r2.bumand.bo/escuela-lideres/maria-t3.pdf');
      expect(entrega_tarea_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          becario_id: 14,
          tarea_numero: 3,
          periodo_id: 2,
          nombre_archivo: 'Maria_Fernandez_T3.pdf',
        }),
      );
    });

    it('debe rechazar subida por ADMINISTRADOR si omite becario_id o si el becario no existe', async () => {
      const admin_user: Usuario = { id: 1, nombre: 'Admin', rol: Rol.ADMINISTRADOR } as any;

      await expect(
        servicio.entregarTareaEscuelaLideres(
          {
            tarea_numero: 3,
            archivo_evidencia_url: 'https://r2.bumand.bo/escuela-lideres/test.pdf',
          },
          admin_user,
        ),
      ).rejects.toThrow('Se requiere especificar un becario_id válido');

      becario_repo.findOne.mockResolvedValue(null);
      await expect(
        servicio.entregarTareaEscuelaLideres(
          {
            becario_id: 999,
            tarea_numero: 3,
            archivo_evidencia_url: 'https://r2.bumand.bo/escuela-lideres/test.pdf',
          },
          admin_user,
        ),
      ).rejects.toThrow('No se encontró el becario con ID 999.');
    });

    it('debe listar masivamente las entregas de todos los becarios activos para una tarea específica', async () => {
      const admin_user: Usuario = { id: 1, nombre: 'Admin', rol: Rol.ADMINISTRADOR } as any;
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      becario_repo.find.mockResolvedValue([
        { id: 1, nombre: 'Ana Quispe', ci: '1234567', carrera: 'Derecho', usuario: { estado: 'activo' } },
        { id: 2, nombre: 'Luis Mamani', ci: '7654321', carrera: 'Sistemas', usuario: { estado: 'activo' } },
        { id: 3, nombre: 'Becario Inactivo', ci: '9999999', carrera: 'Medicina', usuario: { estado: 'inactivo' } },
      ]);
      entrega_tarea_repo.find.mockResolvedValue([
        {
          id: 55,
          becario_id: 1,
          periodo_id: 2,
          tarea_numero: 2,
          estado: EstadoEntregaTarea.REVISADO,
          archivo_evidencia_url: 'https://r2.bumand.bo/escuela-lideres/ana-t2.pdf',
          nombre_archivo: 'Ana_Quispe_T2.pdf',
          tamano_archivo: '850 KB',
          puntaje_obtenido: 8.33,
          ponderacion_maxima: 8.33,
          comentario_revisor: 'Muy bien',
          fecha_entrega: new Date('2026-10-10T12:00:00Z'),
          fecha_revision: new Date('2026-10-11T12:00:00Z'),
        },
      ]);

      const resultado = await servicio.obtenerEntregasPorTareaEscuelaLideres(2, admin_user);

      expect(resultado.periodo_id).toBe(2);
      expect(resultado.tarea.numero).toBe(2);
      expect(resultado.resumen.total_becarios).toBe(2);
      expect(resultado.resumen.revisadas).toBe(1);
      expect(resultado.resumen.pendientes).toBe(1);
      expect(resultado.resumen.con_evidencia).toBe(1);
      expect(resultado.entregas).toHaveLength(2);
      expect(resultado.entregas[0]).toEqual(
        expect.objectContaining({
          becario_id: 1,
          nombre_completo: 'Ana Quispe',
          estado: EstadoEntregaTarea.REVISADO,
          calificacion_100: 100,
          archivo_url: 'https://r2.bumand.bo/escuela-lideres/ana-t2.pdf',
        }),
      );
      expect(resultado.entregas[1]).toEqual(
        expect.objectContaining({
          becario_id: 2,
          nombre_completo: 'Luis Mamani',
          estado: EstadoEntregaTarea.PENDIENTE,
          entrega_id: null,
          archivo_url: null,
        }),
      );
    });
  });

  describe('Seguridad QR Mentor, Estado F-03, Resolución ID/Periodo y Prevención de Duplicados', () => {
    it('rechaza validarQrMentor y procesarReceptorMentorQr cuando falta token, está alterado, expirado o es de otro becario', async () => {
      const supervisor: Usuario = {
        id: 10,
        nombre: 'Angel Ali',
        correo: 'angel.ali@bumand.bo',
        rol: Rol.SUPERVISOR,
      } as any;
      becario_repo.findOne.mockResolvedValue({ id: 1, nombre: 'Becario 1', supervisor_id: 10 });
      becario_repo.find.mockResolvedValue([{ id: 1, supervisor_id: 10 }]);
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      await expect(servicio.validarQrMentor(1, undefined, supervisor, 2)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(servicio.validarQrMentor(1, 'token_invalido', supervisor, 2)).rejects.toThrow(
        ForbiddenException,
      );

      const token_otro_becario = (servicio as any).generarTokenQrMentor(99, 2);
      await expect(
        servicio.validarQrMentor(1, token_otro_becario, supervisor, 2),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        servicio.procesarReceptorMentorQr(
          { becario_id: 1, periodo_id: 2, calificaciones_1_18: [10] },
          supervisor,
        ),
      ).rejects.toThrow(ForbiddenException);

      const payload_exp = Buffer.from(
        JSON.stringify({
          becario_id: 1,
          periodo_id: 2,
          tipo: 'mentor_qr',
          exp: Math.floor(Date.now() / 1000) - 60,
        }),
      ).toString('base64url');
      const firma_exp = createHmac('sha256', process.env.JWT_SECRET as string)
        .update(payload_exp)
        .digest('base64url');
      await expect(
        servicio.procesarReceptorMentorQr(
          {
            becario_id: 1,
            periodo_id: 2,
            token: `${payload_exp}.${firma_exp}`,
            calificaciones_1_18: [10],
          },
          supervisor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('impide bypass cuando un SUPERVISOR tiene 0 becarios designados en procesarReceptorMentorQr y obtenerEvaluacionModulo3Becario', async () => {
      const supervisor_sin_asignados: Usuario = {
        id: 77,
        nombre: 'Otro Supervisor',
        correo: 'otro@bumand.bo',
        rol: Rol.SUPERVISOR,
      } as any;
      becario_repo.find.mockResolvedValue([]);
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      const token = (servicio as any).generarTokenQrMentor(1, 2);

      await expect(
        servicio.procesarReceptorMentorQr(
          { becario_id: 1, periodo_id: 2, token, calificaciones_1_18: [10] },
          supervisor_sin_asignados,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        servicio.obtenerEvaluacionModulo3Becario(1, 2, supervisor_sin_asignados),
      ).rejects.toThrow(ForbiddenException);
    });

    it('falla de forma segura con InternalServerErrorException si JWT_SECRET está ausente al generar QR', () => {
      const previo = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
      try {
        expect(() => (servicio as any).generarTokenQrMentor(1, 2)).toThrow(
          InternalServerErrorException,
        );
      } finally {
        process.env.JWT_SECRET = previo;
      }
    });

    it('resuelve usuario_id -> becario.id y periodo activo ABIERTO cuando periodo_id <= 0 en calcularCalificacionTotal', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, nombre: 'II-2026', estado: EstadoPeriodo.ABIERTO });
      evaluacion_repo.find.mockResolvedValue([
        { modulo_id: 1, puntaje: 18, estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION },
      ]);

      const resultado = await servicio.calcularCalificacionTotal(25, 0);
      expect(evaluacion_repo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { becario_id: 8, periodo_id: 2 } }),
      );
      expect(resultado.detalles[0].estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
    });

    it('guarda EN_REVISION_ADMINISTRACION en registrarFormularioF03 sin convalidación, permite actualizar antes de convalidar y bloquea con ConflictException (409) cuando ya está COMPLETADO o convalidado', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      modulo_repo.find.mockResolvedValue([{ id: 1, orden: 1 }]);
      evaluador_repo.findOne.mockResolvedValue({ id: 3, tipo: 'pastor' });
      evaluacion_repo.findOne.mockResolvedValueOnce(null);
      evaluacion_pastor_repo.findOne.mockResolvedValue(null);

      const primera = await servicio.registrarFormularioF03(0, {
        becario_id: 8,
        pastor_nombre: 'Pastor Local',
        iglesia_nombre: 'Iglesia Central',
        convalidado: false,
        estado: 'en_revision',
      } as any);
      expect((primera as any).estado).toBe('en_revision');
      expect(evaluacion_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION }),
      );

      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 10,
        becario_id: 8,
        modulo_id: 1,
        periodo_id: 2,
        estado: EstadoEvaluacion.COMPLETADO,
      });
      await expect(
        servicio.registrarFormularioF03(
          0,
          {
            becario_id: 8,
            pastor_nombre: 'Pastor Local',
            iglesia_nombre: 'Iglesia Central',
            convalidado: false,
          } as any,
          true,
          { id: 25, rol: Rol.BECARIO } as any,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('bloquea envíos duplicados con ConflictException en socioeconómica, académica, mentor QR y permite subir el 2do documento académico antes de completar', async () => {
      evaluacion_repo.findOne.mockResolvedValue({
        id: 55,
        becario_id: 1,
        periodo_id: 2,
        estado: EstadoEvaluacion.COMPLETADO,
      });

      await expect(
        servicio.procesarReceptorSocioeconomica({
          becario_id: 1,
          periodo_id: 2,
          respuestas: { 1: 'A' },
        }),
      ).rejects.toThrow(ConflictException);

      await expect(
        servicio.procesarReceptorAcademica({
          becario_id: 1,
          periodo_id: 2,
          promedio_academico: 85,
        } as any),
      ).rejects.toThrow(ConflictException);

      const token = (servicio as any).generarTokenQrMentor(1, 2);
      await expect(
        servicio.procesarReceptorMentorQr({
          becario_id: 1,
          periodo_id: 2,
          token,
          calificaciones_1_18: [10],
        }),
      ).rejects.toThrow(ConflictException);

      const becario_user: Usuario = { id: 25, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 1, usuario_id: 25 });
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 66,
        becario_id: 1,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        archivo_record_academico: '/uploads/academicos/record.pdf',
        archivo_historial_academico: null,
        datos_formulario: {},
      });

      const segunda_subida = await servicio.subirDocumentoAcademico(
        { becario_id: 1, periodo_id: 2, tipo_documento: 'historial_academico' } as any,
        { originalname: 'historial.pdf', filename: 'historial.pdf', size: 1024 },
        becario_user,
      );
      expect(segunda_subida.archivo_historial_academico).toBe('/uploads/academicos/historial.pdf');

      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 66,
        becario_id: 1,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        archivo_record_academico: '/uploads/academicos/record.pdf',
        archivo_historial_academico: '/uploads/academicos/historial.pdf',
      });
      await expect(
        servicio.subirDocumentoAcademico(
          { becario_id: 1, periodo_id: 2, tipo_documento: 'historial_academico' } as any,
          { originalname: 'historial2.pdf', filename: 'historial2.pdf', size: 1024 },
          becario_user,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe excluir Semestre I - 2026 en listarPeriodos y mantener únicamente Semestre II - 2026 vigente', async () => {
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
        { id: 1, nombre: 'Semestre I - 2026', estado: EstadoPeriodo.CERRADO },
      ]);

      const periodos = await servicio.listarPeriodos();
      expect(periodos).toHaveLength(1);
      expect(periodos[0].id).toBe(2);
      expect(periodos[0].nombre).toBe('Semestre II - 2026');
    });

    it('debe sembrar únicamente Semestre II - 2026 cuando la tabla de periodos está vacía', async () => {
      periodo_repo.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
        ]);

      const periodos = await servicio.listarPeriodos();
      expect(periodo_repo.save).toHaveBeenCalledTimes(1);
      expect(periodo_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO }),
      );
      expect(periodos).toHaveLength(1);
    });

    it('permite validarQrMentor y procesarReceptorMentorQr sin sesión JWT cuando el token QR HMAC es válido', async () => {
      becario_repo.findOne.mockResolvedValue({
        id: 1,
        nombre: 'Becario QR',
        carrera: 'Ingeniería de Sistemas',
        universidad: 'UMSA',
        unidad: 'Agencia Central',
        supervisor_id: 10,
        supervisor: { id: 10, nombre: 'Mentor Asignado', correo: 'mentor@diaconia.bo' },
        usuario: { nombre: 'Becario QR' },
      });
      periodo_repo.findOne.mockResolvedValue({
        id: 2,
        nombre: 'Semestre II - 2026',
        estado: EstadoPeriodo.ABIERTO,
      });
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluador_repo.findOne.mockResolvedValue({
        id: 7,
        nombre: 'Mentor Asignado',
        correo: 'mentor@diaconia.bo',
        tipo: 'supervisor',
      });
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 120 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: 120 }));

      const token = (servicio as any).generarTokenQrMentor(1, 2);

      // 1. Validación pública del QR (sin usuario)
      const validado = await servicio.validarQrMentor(1, token, undefined, 2);
      expect(validado.becario_id).toBe(1);
      expect(validado.periodo_id).toBe(2);
      expect(validado.periodo_nombre).toBe('Semestre II - 2026');
      expect(validado.supervisor_id).toBe(10);
      expect(validado.supervisor_nombre).toBe('Mentor Asignado');
      expect(validado.acceso_publico_qr).toBe(true);
      expect(validado.evaluado).toBe(false);
      expect(validado.preguntas_escala).toHaveLength(18);
      expect(validado.preguntas_abiertas).toHaveLength(3);

      // 2. Envío público del formulario (sin usuario, resolviendo evaluador desde supervisor asignado)
      const guardada = await servicio.procesarReceptorMentorQr({
        becario_id: 1,
        token,
        calificaciones_1_18: Array(18).fill(9),
        puntaje_19: 3.33,
        puntaje_20: 3.33,
        puntaje_21: 3.34,
      });

      expect(guardada.id).toBe(120);
      expect(guardada.evaluador_id).toBe(7);
      expect(guardada.puntaje).toBe(19);
      expect((guardada.datos_formulario as any).acceso_publico_qr).toBe(true);
      expect((guardada.datos_formulario as any).supervisor_usuario_id).toBe(10);
      expect((guardada.datos_formulario as any).nombre_mentor).toBe('Mentor Asignado');

      // 3. Rechaza sin sesión cuando el token falta o está alterado
      await expect(servicio.validarQrMentor(1, undefined, undefined, 2)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(servicio.validarQrMentor(1, 'token.alterado', undefined, 2)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('permite subir y consultar el documento F-03 firmado y sellado por la iglesia, y bloquea reemplazo del becario cuando ya fue convalidado', async () => {
      const becario_usuario: Usuario = { id: 25, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      evaluador_repo.findOne.mockResolvedValue({ id: 3, tipo: 'pastor' });
      evaluacion_repo.findOne.mockResolvedValueOnce(null);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 210 }));
      evaluacion_repo.save.mockImplementation((d: any) => Promise.resolve({ ...d, id: d.id || 210 }));
      evaluacion_pastor_repo.findOne.mockResolvedValue(null);

      const subida = await servicio.subirDocumentoFirmadoF03(
        {},
        {
          originalname: 'F03_Firmado_Iglesia.pdf',
          filename: 'f03-firmado-123.pdf',
          mimetype: 'application/pdf',
          size: 48200,
          url: '/uploads/f03/f03-firmado-123.pdf',
        },
        becario_usuario,
      );

      expect(subida.exito).toBe(true);
      expect(subida.becario_id).toBe(8);
      expect(subida.archivo_pdf).toBe('/uploads/f03/f03-firmado-123.pdf');
      expect(subida.documento_firmado.nombre).toBe('F03_Firmado_Iglesia.pdf');
      expect(evaluacion_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          estado: EstadoEvaluacion.BORRADOR,
          archivo_pdf: '/uploads/f03/f03-firmado-123.pdf',
        }),
      );

      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 210,
        becario_id: 8,
        modulo_id: 1,
        periodo_id: 2,
        archivo_pdf: '/uploads/f03/f03-firmado-123.pdf',
        datos_formulario: {
          documento_firmado_f03: {
            url: '/uploads/f03/f03-firmado-123.pdf',
            nombre: 'F03_Firmado_Iglesia.pdf',
            mime_type: 'application/pdf',
            tamano: '47.1 KB',
            fecha_subida: '2026-12-21T18:00:00.000Z',
          },
        },
      });

      const consulta = await servicio.obtenerDocumentoFirmadoF03(25);
      expect(consulta.tiene_documento).toBe(true);
      expect(consulta.archivo_pdf).toBe('/uploads/f03/f03-firmado-123.pdf');
      expect(consulta.documento_firmado?.nombre).toBe('F03_Firmado_Iglesia.pdf');

      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 210,
        becario_id: 8,
        modulo_id: 1,
        periodo_id: 2,
        estado: EstadoEvaluacion.COMPLETADO,
      });

      await expect(
        servicio.subirDocumentoFirmadoF03(
          {},
          { originalname: 'nuevo.pdf', url: '/uploads/f03/nuevo.pdf' },
          becario_usuario,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Correcciones de contrato consolidado, periodo vigente y archivos faltantes', () => {
    it('calcularCalificacionTotal devuelve periodo_id resuelto, detalles y desglose_modulos coherentes', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 2, usuario_id: 2 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      periodo_repo.findOne.mockImplementation(async ({ where }: any) => {
        if (where?.id === 2) {
          return { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO };
        }
        return null;
      });
      evaluacion_repo.find.mockResolvedValue([
        {
          id: 50,
          becario_id: 2,
          periodo_id: 2,
          modulo_id: 2,
          puntaje: 85,
          estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
          archivo_record_academico: 'https://pub-r2.dev/academicos/record.pdf',
          archivo_historial_academico: null,
          datos_formulario: {
            documentos: {
              record_academico: {
                url: 'https://pub-r2.dev/academicos/record.pdf',
                nombre: 'Record_Sem2.pdf',
                tamano: '120.5 KB',
              },
            },
          },
          modulo: { id: 2, orden: 2, nombre: 'Autoevaluación Académica' },
        },
      ]);

      const resultado = await servicio.calcularCalificacionTotal(2, 0);

      expect(resultado.periodo_id).toBe(2);
      expect(resultado.periodo_nombre).toBe('Semestre II - 2026');
      expect(resultado.desglose_modulos).toEqual(resultado.detalles);
      expect(resultado.total_porcentual).toBe(resultado.calificacion_total_100);
      expect(resultado.total_vigesimal).toBe(resultado.calificacion_vigesimal);

      const mod2 = resultado.desglose_modulos?.find((m) => m.modulo_id === 2);
      expect(mod2?.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(mod2?.archivo_record_academico).toBe('https://pub-r2.dev/academicos/record.pdf');
    });

    it('subirDocumentoAcademico normaliza periodo_id=1 cerrado o <=0 hacia el periodo ABIERTO vigente', async () => {
      const becario_usuario = { id: 2, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 2, usuario_id: 2 });
      periodo_repo.findOne.mockImplementation(async ({ where }: any) => {
        if (where?.id === 1) {
          return { id: 1, nombre: 'Semestre I - 2026', estado: EstadoPeriodo.CERRADO };
        }
        return null;
      });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.save.mockImplementation((e: any) => Promise.resolve({ ...e, id: 99 }));

      const guardada = await servicio.subirDocumentoAcademico(
        { periodo_id: 1, tipo_documento: 'record_academico' },
        {
          originalname: 'Record_2026.pdf',
          filename: 'academico-1.pdf',
          url: 'https://pub-r2.dev/academicos/academico-1.pdf',
          size: 4096,
        },
        becario_usuario,
      );

      expect(guardada.periodo_id).toBe(2);
      expect(guardada.archivo_record_academico).toBe('https://pub-r2.dev/academicos/academico-1.pdf');
    });

    it('permite reemplazar un documento académico si el archivo previo en BD ya no existe en Storage', async () => {
      const almacenamiento_mock = {
        existeArchivoPorUrl: jest.fn().mockImplementation(async (url: string) => {
          return !url.includes('perdido.jpg');
        }),
      };

      const servicio_con_storage = new EvaluacionesServicio(
        evaluacion_repo,
        modulo_repo,
        periodo_repo,
        evaluador_repo,
        evaluacion_pastor_repo,
        pregunta_bienestar_repo,
        undefined,
        undefined,
        undefined,
        undefined,
        becario_repo,
        documento_semestral_repo,
        undefined,
        entrega_tarea_repo,
        configuracion_repo,
        undefined,
        undefined,
        undefined,
        almacenamiento_mock as any,
      );

      const becario_usuario = { id: 2, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 2, usuario_id: 2 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluacion_repo.findOne.mockResolvedValue({
        id: 5,
        becario_id: 2,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        archivo_record_academico: '/uploads/academicos/perdido.jpg',
        archivo_historial_academico: '/uploads/academicos/existente.pdf',
        datos_formulario: {},
      });
      evaluacion_repo.save.mockImplementation((e: any) => Promise.resolve(e));

      const reemplazada = await servicio_con_storage.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'record_academico' },
        {
          originalname: 'Record_Nuevo.pdf',
          filename: 'record-nuevo.pdf',
          url: 'https://pub-r2.dev/academicos/record-nuevo.pdf',
          size: 2048,
        },
        becario_usuario,
      );

      expect(reemplazada.archivo_record_academico).toBe('https://pub-r2.dev/academicos/record-nuevo.pdf');
      expect(almacenamiento_mock.existeArchivoPorUrl).toHaveBeenCalledWith(
        '/uploads/academicos/perdido.jpg',
      );
    });

    it('obtenerPendientesAdministracion excluye Semestre I cerrado, prioriza URLs R2 del propio periodo y completa record_academico_nombre e historial_academico_nombre', async () => {
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      const mockQueryBuilder: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: 5,
            becario_id: 2,
            periodo_id: 1,
            modulo_id: 2,
            estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            archivo_record_academico: '/uploads/academicos/academico-1797273058993-789307885.jpg',
            archivo_historial_academico: '/uploads/academicos/viejo.pdf',
            periodo: { id: 1, nombre: 'Semestre I - 2026', estado: EstadoPeriodo.CERRADO },
            becario: { id: 2, nombre: 'Daniel Davalos Quiñonez' },
            datos_formulario: {},
          },
          {
            id: 7,
            becario_id: 2,
            periodo_id: 2,
            modulo_id: 2,
            estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            archivo_record_academico: 'https://pub-r2.dev/academicos/record-sem2.pdf',
            archivo_historial_academico: 'https://pub-r2.dev/academicos/historial-sem2.pdf',
            periodo: { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
            becario: {
              id: 2,
              ci: '9107373 LP',
              usuario: { nombre: 'Daniel Davalos Quiñonez' },
              supervisor: { nombre: 'Franz Raul Salazar Vasquez' },
            },
            datos_formulario: {
              documentos: {
                record_academico: {
                  url: 'https://pub-r2.dev/academicos/record-sem2.pdf',
                  nombre: 'Record_Semestre_II.pdf',
                },
                historial_academico: {
                  url: 'https://pub-r2.dev/academicos/historial-sem2.pdf',
                  nombre: 'Historial_Semestre_II.pdf',
                },
              },
            },
          },
        ]),
      };
      evaluacion_repo.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);
      documento_semestral_repo.find.mockResolvedValue([
        {
          id: 1,
          becario_id: 2,
          periodo_id: 1,
          tipo_documento: 'kardex',
          url_archivo: '/uploads/academicos/academico-1797273058993-789307885.jpg',
          nombre_archivo: 'IMG-20261214.jpg',
        },
        {
          id: 3,
          becario_id: 2,
          periodo_id: 2,
          tipo_documento: 'kardex',
          url_archivo: 'https://pub-r2.dev/academicos/record-sem2.pdf',
          nombre_archivo: 'Record_Semestre_II.pdf',
        },
        {
          id: 4,
          becario_id: 2,
          periodo_id: 2,
          tipo_documento: 'programacion_nueva',
          url_archivo: 'https://pub-r2.dev/academicos/historial-sem2.pdf',
          nombre_archivo: 'Historial_Semestre_II.pdf',
        },
      ]);
      becario_repo.count = jest.fn().mockResolvedValue(23);

      const lista = await servicio.obtenerPendientesAdministracion();

      expect(lista).toHaveLength(1);
      expect(lista[0].id).toBe(7);
      expect(lista[0].periodo_id).toBe(2);
      expect(lista[0].archivo_record_academico).toBe('https://pub-r2.dev/academicos/record-sem2.pdf');
      expect(lista[0].archivo_historial_academico).toBe('https://pub-r2.dev/academicos/historial-sem2.pdf');
      expect((lista[0].datos_formulario as any).record_academico_nombre).toBe('Record_Semestre_II.pdf');
      expect((lista[0].datos_formulario as any).historial_academico_nombre).toBe('Historial_Semestre_II.pdf');
      expect((lista[0].becario as any).nombre_completo).toBe('Daniel Davalos Quiñonez');
      expect((lista[0] as any).documentos_completos).toBe(true);

      const resumen = await servicio.obtenerResumenDocumentosAcademicos();
      expect(resumen.periodo_id).toBe(2);
      expect(resumen.total_becarios).toBe(23);
      expect(resumen.documentos_recibidos).toBe(1);
      expect(resumen.expedientes_completos).toBe(1);
      expect(resumen.pendientes_convalidacion).toBe(1);
      expect(resumen.registros).toHaveLength(1);
    });

    it('subirDocumentoAcademico guarda record_academico_nombre e historial_academico_nombre en datos_formulario sin sobrescribir el documento hermano', async () => {
      const becario_usuario = { id: 2, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 2, usuario_id: 2 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluacion_repo.findOne.mockResolvedValue({
        id: 7,
        becario_id: 2,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        archivo_record_academico: 'https://pub-r2.dev/academicos/rec.pdf',
        archivo_historial_academico: null,
        datos_formulario: {
          record_academico_nombre: 'Record_Oficial.pdf',
          archivo_record_academico: 'https://pub-r2.dev/academicos/rec.pdf',
        },
      });
      evaluacion_repo.save.mockImplementation((e: any) => Promise.resolve(e));

      const guardada = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'historial_academico' },
        {
          originalname: 'Historial_Oficial.pdf',
          filename: 'hist-1.pdf',
          url: 'https://pub-r2.dev/academicos/hist-1.pdf',
          size: 3100,
        },
        becario_usuario,
      );

      expect(guardada.archivo_record_academico).toBe('https://pub-r2.dev/academicos/rec.pdf');
      expect(guardada.archivo_historial_academico).toBe('https://pub-r2.dev/academicos/hist-1.pdf');
      expect((guardada.datos_formulario as any).record_academico_nombre).toBe('Record_Oficial.pdf');
      expect((guardada.datos_formulario as any).historial_academico_nombre).toBe('Historial_Oficial.pdf');
    });
  });

  describe('Bandeja Académica, Convalidación/Observación, Promedio post-subida y F-03 Observado', () => {
    it('permite subir Récord + Historial y luego registrar promedio_academico = 85 sin lanzar 409, bloqueando duplicados posteriores', async () => {
      const becario_usuario: Usuario = { id: 25, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluador_repo.findOne.mockResolvedValue({ id: 2, tipo: 'becario' });

      let evaluacion_en_bd: any = null;
      evaluacion_repo.findOne.mockImplementation(async () => evaluacion_en_bd);
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 301 }));
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        evaluacion_en_bd = { ...e, id: e.id || 301 };
        return evaluacion_en_bd;
      });

      const tras_record = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'record_academico' },
        {
          originalname: 'Record_Sem2.pdf',
          filename: 'record-sem2.pdf',
          url: 'https://pub-r2.dev/academicos/record-sem2.pdf',
          size: 4096,
        },
        becario_usuario,
      );
      expect(tras_record.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(tras_record.promedio_academico ?? 0).toBe(0);

      const tras_historial = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'historial_academico' },
        {
          originalname: 'Historial_Sem2.pdf',
          filename: 'historial-sem2.pdf',
          url: 'https://pub-r2.dev/academicos/historial-sem2.pdf',
          size: 5120,
        },
        becario_usuario,
      );
      expect(tras_historial.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(tras_historial.archivo_record_academico).toBe(
        'https://pub-r2.dev/academicos/record-sem2.pdf',
      );
      expect(tras_historial.archivo_historial_academico).toBe(
        'https://pub-r2.dev/academicos/historial-sem2.pdf',
      );

      const tras_promedio = await servicio.procesarReceptorAcademica(
        {
          becario_id: 8,
          periodo_id: 2,
          promedio_academico: 85,
          materias_reprobadas: 0,
        },
        becario_usuario,
      );

      expect(tras_promedio.promedio_academico).toBe(85);
      expect(tras_promedio.puntaje).toBe(20);
      expect(tras_promedio.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(tras_promedio.archivo_record_academico).toBe(
        'https://pub-r2.dev/academicos/record-sem2.pdf',
      );
      expect(tras_promedio.archivo_historial_academico).toBe(
        'https://pub-r2.dev/academicos/historial-sem2.pdf',
      );
      expect((tras_promedio.datos_formulario as any).promedio_academico).toBe(85);
      expect((tras_promedio.datos_formulario as any).materias_reprobadas).toBe(0);

      await expect(
        servicio.procesarReceptorAcademica(
          { becario_id: 8, periodo_id: 2, promedio_academico: 90 },
          becario_usuario,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('convalida desde administración actualizando promedio_academico, materias_reprobadas y aplicando reglas contractuales sobre 20 pts', async () => {
      const admin_usuario: Usuario = {
        id: 1,
        nombre: 'Admin Central',
        rol: Rol.ADMINISTRADOR,
      } as any;

      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });
      const dto_validado = (await pipe.transform(
        {
          accion: 'convalidar',
          promedio_academico: 82.5,
          materias_reprobadas: 1,
          observaciones_administracion: 'Verificado con kárdex oficial',
        },
        { type: 'body', metatype: ConvalidarAdministracionDto },
      )) as ConvalidarAdministracionDto;
      expect(dto_validado.promedio_academico).toBe(82.5);
      expect(dto_validado.materias_reprobadas).toBe(1);

      // Caso 1: promedio >= 75 sin reprobadas -> 20 pts
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 401,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 0,
        puntaje: null,
        datos_formulario: {},
      });
      evaluacion_repo.save.mockImplementation(async (e: any) => e);

      const res_optimo = await servicio.convalidarEvaluacionAcademica(
        401,
        {
          accion: AccionConvalidacion.CONVALIDAR,
          promedio_academico: 85,
          materias_reprobadas: 0,
          observaciones_administracion: 'Promedio verificado desde récord',
        },
        admin_usuario,
      );
      expect(res_optimo.estado).toBe(EstadoEvaluacion.COMPLETADO);
      expect(res_optimo.promedio_academico).toBe(85);
      expect(res_optimo.puntaje).toBe(20);
      expect((res_optimo.datos_formulario as any).hubo_edicion_administracion).toBe(true);
      expect((res_optimo.datos_formulario as any).promedio_academico).toBe(85);
      expect((res_optimo.datos_formulario as any).materias_reprobadas).toBe(0);

      // Caso 2: promedio < 75 sin reprobadas -> proporcional sobre 20 pts (60/75 * 20 = 16)
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 402,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 0,
        datos_formulario: {},
      });
      const res_proporcional = await servicio.convalidarEvaluacionAcademica(
        402,
        { promedio_academico: 60, materias_reprobadas: 0 },
        admin_usuario,
      );
      expect(res_proporcional.puntaje).toBe(16);

      // Caso 3: 1 materia reprobada con promedio > 51 -> máx 10 pts
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 403,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 78,
        datos_formulario: {},
      });
      const res_una_reprobada = await servicio.convalidarEvaluacionAcademica(
        403,
        { promedio_academico: 78, materias_reprobadas: 1 },
        admin_usuario,
      );
      expect(res_una_reprobada.puntaje).toBe(10);
      expect((res_una_reprobada.datos_formulario as any).materias_reprobadas).toBe(1);

      // Caso 4: 1 materia reprobada con promedio <= 51 -> 0 pts
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 404,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 50,
        datos_formulario: {},
      });
      const res_una_reprobada_baja = await servicio.convalidarEvaluacionAcademica(
        404,
        { promedio_academico: 50, materias_reprobadas: 1 },
        admin_usuario,
      );
      expect(res_una_reprobada_baja.puntaje).toBe(0);

      // Caso 5: >= 2 materias reprobadas -> 0 pts
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 405,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 88,
        datos_formulario: {},
      });
      const res_dos_reprobadas = await servicio.convalidarEvaluacionAcademica(
        405,
        { promedio_academico: 88, materias_reprobadas: 2 },
        admin_usuario,
      );
      expect(res_dos_reprobadas.puntaje).toBe(0);
      expect((res_dos_reprobadas.datos_formulario as any).materias_reprobadas).toBe(2);
    });

    it('permite observar desde administración en convalidarEvaluacionAcademica y desbloquea resubida de documentos y corrección de promedio', async () => {
      const admin_usuario: Usuario = {
        id: 1,
        nombre: 'Admin Central',
        rol: Rol.ADMINISTRADOR,
      } as any;
      const becario_usuario: Usuario = { id: 25, rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluador_repo.findOne.mockResolvedValue({ id: 2, tipo: 'becario' });

      let evaluacion_bd: any = {
        id: 410,
        becario_id: 8,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 62,
        archivo_record_academico: 'https://pub-r2.dev/academicos/rec-viejo.pdf',
        archivo_historial_academico: 'https://pub-r2.dev/academicos/hist-viejo.pdf',
        datos_formulario: { promedio_academico: 62 },
      };

      evaluacion_repo.findOne.mockImplementation(async () => evaluacion_bd);
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        evaluacion_bd = { ...e };
        return evaluacion_bd;
      });

      const observada = await servicio.convalidarEvaluacionAcademica(
        410,
        {
          accion: AccionConvalidacion.OBSERVAR,
          observaciones_administracion: 'El récord está borroso, sube el PDF oficial y corrige tu promedio.',
        },
        admin_usuario,
      );
      expect(observada.estado).toBe(EstadoEvaluacion.OBSERVADO);
      expect(observada.observaciones).toContain('El récord está borroso');

      const nuevo_record = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'record_academico' },
        {
          originalname: 'Record_Corregido.pdf',
          filename: 'record-corregido.pdf',
          url: 'https://pub-r2.dev/academicos/record-corregido.pdf',
          size: 2048,
        },
        becario_usuario,
      );
      expect(nuevo_record.archivo_record_academico).toBe(
        'https://pub-r2.dev/academicos/record-corregido.pdf',
      );

      const nuevo_historial = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'historial_academico' },
        {
          originalname: 'Historial_Corregido.pdf',
          filename: 'historial-corregido.pdf',
          url: 'https://pub-r2.dev/academicos/historial-corregido.pdf',
          size: 2048,
        },
        becario_usuario,
      );
      expect(nuevo_historial.archivo_historial_academico).toBe(
        'https://pub-r2.dev/academicos/historial-corregido.pdf',
      );

      const promedio_corregido = await servicio.procesarReceptorAcademica(
        { becario_id: 8, periodo_id: 2, promedio_academico: 81.5, materias_reprobadas: 0 },
        becario_usuario,
      );
      expect(promedio_corregido.promedio_academico).toBe(81.5);
      expect(promedio_corregido.puntaje).toBe(20);
      expect(promedio_corregido.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
    });

    it('obtenerPendientesAdministracion devuelve supervisor_nombre real en raíz y becario.supervisor.nombre sin ser ocultado por "Envío directo"', async () => {
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      const mockQueryBuilder: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: 501,
            becario_id: 2,
            periodo_id: 2,
            modulo_id: 2,
            estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            promedio_academico: 82,
            archivo_record_academico: 'https://pub-r2.dev/academicos/rec.pdf',
            archivo_historial_academico: 'https://pub-r2.dev/academicos/hist.pdf',
            periodo: { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
            becario: {
              id: 2,
              supervisor_id: 14,
              usuario: { nombre: 'Daniel Davalos Quiñonez' },
              supervisor: { id: 14, nombre: 'Franz Raul Salazar Vasquez' },
            },
            datos_formulario: {
              supervisor_nombre: 'Envío directo',
            },
          },
        ]),
      };
      evaluacion_repo.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);

      const lista = await servicio.obtenerPendientesAdministracion(2);

      expect(lista).toHaveLength(1);
      expect((lista[0] as any).supervisor_nombre).toBe('Franz Raul Salazar Vasquez');
      expect(lista[0].becario.supervisor.nombre).toBe('Franz Raul Salazar Vasquez');
      expect((lista[0].datos_formulario as any).supervisor_nombre).toBe(
        'Franz Raul Salazar Vasquez',
      );
    });

    it('permite observar un F-03 desde administración y desbloquear nueva subida del documento firmado en subirDocumentoFirmadoF03', async () => {
      const admin_usuario: Usuario = {
        id: 1,
        nombre: 'Admin Central',
        rol: Rol.ADMINISTRADOR,
      } as any;
      const becario_usuario: Usuario = { id: 25, rol: Rol.BECARIO } as any;

      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 25 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      modulo_repo.find.mockResolvedValue([{ id: 1, orden: 1 }]);
      evaluador_repo.findOne.mockResolvedValue({ id: 3, tipo: 'pastor' });

      let evaluacion_f03: any = {
        id: 601,
        becario_id: 8,
        modulo_id: 1,
        periodo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        archivo_pdf: 'https://pub-r2.dev/f03/ilegible.pdf',
        datos_formulario: {},
      };
      let pastor_f03: any = {
        id: 701,
        evaluacion_id: 601,
        pastor_nombre: 'Pr. Juan Quispe',
        iglesia_nombre: 'Iglesia Central',
        campos_formulario: { convalidado: false },
      };

      evaluacion_repo.findOne.mockImplementation(async () => evaluacion_f03);
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        evaluacion_f03 = { ...e };
        return evaluacion_f03;
      });
      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_f03);
      evaluacion_pastor_repo.save.mockImplementation(async (p: any) => {
        pastor_f03 = { ...p };
        return pastor_f03;
      });

      const observada = await servicio.registrarFormularioF03(
        8,
        {
          becario_id: 8,
          accion: 'observar',
          estado: 'observado',
          observaciones: 'Falta sello de la iglesia en el PDF escaneado.',
        },
        true,
        admin_usuario,
      );

      expect((observada as any).estado).toBe(EstadoEvaluacion.OBSERVADO);
      expect((observada as any).convalidado).toBe(false);
      expect(evaluacion_f03.estado).toBe(EstadoEvaluacion.OBSERVADO);
      expect(evaluacion_f03.observaciones).toContain('Falta sello de la iglesia');

      const resubida = await servicio.subirDocumentoFirmadoF03(
        {},
        {
          originalname: 'F03_Firmado_Con_Sello.pdf',
          filename: 'f03-con-sello.pdf',
          mimetype: 'application/pdf',
          size: 32000,
          url: 'https://pub-r2.dev/f03/f03-con-sello.pdf',
        },
        becario_usuario,
      );

      expect(resubida.exito).toBe(true);
      expect(resubida.archivo_pdf).toBe('https://pub-r2.dev/f03/f03-con-sello.pdf');
      expect(evaluacion_f03.estado).toBe(EstadoEvaluacion.BORRADOR);
    });

    it('valida el payload exacto F-03 de móvil con ValidationPipe estricto, guarda en evaluaciones + evaluaciones_pastor y lo devuelve normalizado para la web', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const payload_movil = {
        becario_id: 2,
        becario_nombre: 'Daniel Davalos Quiñonez',
        becario_ci: '9107373',
        pastor_nombre: 'Pr. Juan Carlos Quispe',
        pastor_correo: 'pastor.quispe@iglesia.bo',
        pastor_celular: '71234567',
        iglesia_nombre: 'Iglesia Cristiana Central',
        iglesia_direccion: 'Av. Las Américas N° 450, El Alto',
        lider_nombre: 'Hno. Pedro Choque',
        lider_cargo: 'Diácono Principal',
        declara_nombre: 'Pr. Juan Carlos Quispe',
        declara_ci: '4567891 LP',
        declara_conforme: true,
        estado: 'en_revision',
        convalidado: false,
        campos_formulario: {
          periodo: 'Periodo Activo',
          frecuencia: 'Es miembro en plena comunión',
          compromiso: 'Sí',
          cargo_iglesia: 'Sí',
          cumplimiento: 'Muy bien',
          opinion_general: 'Altamente recomendado para continuar en el programa.',
          declaracion_ci: '4567891 LP',
          fecha_recepcion: '2026-12-23T01:00:00.000Z',
          lider_nombre: 'Hno. Pedro Choque',
          lider_cargo: 'Diácono Principal',
          frecuencia_asistencia: 'Es miembro en plena comunión',
          demuestra_compromiso: 'Sí',
          ocupa_cargo: 'Sí',
          cargo_2025: 'Líder de Jóvenes',
          cumplimiento_cargos: 'Muy bien',
          conviccion_llamado: 'Firme vocación pastoral.',
          ejemplo_congregacion: 'Puntualidad e integridad.',
          compromiso_capacitaciones: 'Asistencia 100% en talleres.',
          testimonio_cristiano: 'Intachable en su comunidad.',
          relacion_miembros: 'Empático y colaborativo.',
          desarrollo_nuevos_lideres: 'Discipula a 3 jóvenes.',
          fortalezas: 'Organización y empatía.',
          debilidades: 'Sobrecarga sus horarios.',
          declara_nombre: 'Pr. Juan Carlos Quispe',
          declara_ci: '4567891 LP',
          declara_conforme: true,
        },
        observaciones: 'Altamente recomendado para continuar en el programa.',
      };

      const dto_validado = (await pipe.transform(payload_movil, {
        type: 'body',
        metatype: GuardarFormularioF03Dto,
      })) as GuardarFormularioF03Dto;

      expect(dto_validado.pastor_nombre).toBe('Pr. Juan Carlos Quispe');
      expect(dto_validado.campos_formulario?.conviccion_llamado).toBe('Firme vocación pastoral.');

      const becario_daniel = {
        id: 2,
        usuario_id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        ci: '9107373',
        usuario: { id: 33, nombre: 'Daniel Davalos Quiñonez' },
        iglesia: null,
        supervisor: null,
      };
      const becario_usuario: Usuario = {
        id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        rol: Rol.BECARIO,
      } as any;
      const admin_usuario: Usuario = {
        id: 1,
        nombre: 'Admin Central',
        rol: Rol.ADMINISTRADOR,
      } as any;

      let evaluacion_guardada_bd: any = null;
      let pastor_guardado_bd: any = null;

      becario_repo.find.mockResolvedValue([becario_daniel]);
      becario_repo.findOne.mockResolvedValue(becario_daniel);
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      modulo_repo.find.mockResolvedValue([{ id: 1, orden: 1 }]);
      evaluador_repo.findOne.mockResolvedValue({ id: 3, tipo: 'pastor' });

      evaluacion_repo.findOne.mockImplementation(async () => evaluacion_guardada_bd);
      evaluacion_repo.find.mockImplementation(async () =>
        evaluacion_guardada_bd ? [evaluacion_guardada_bd] : [],
      );
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 88 }));
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        evaluacion_guardada_bd = { ...e, id: e.id || 88 };
        return evaluacion_guardada_bd;
      });

      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_guardado_bd);
      evaluacion_pastor_repo.find = jest.fn().mockImplementation(async () =>
        pastor_guardado_bd ? [pastor_guardado_bd] : [],
      );
      evaluacion_pastor_repo.create.mockImplementation((d: any) => ({ ...d, id: 99 }));
      evaluacion_pastor_repo.save.mockImplementation(async (p: any) => {
        pastor_guardado_bd = { ...p, id: p.id || 99 };
        return pastor_guardado_bd;
      });

      const guardado = await servicio.registrarFormularioF03(
        2,
        dto_validado,
        true,
        becario_usuario,
      );

      expect(evaluacion_guardada_bd).not.toBeNull();
      expect(evaluacion_guardada_bd.modulo_id).toBe(1);
      expect(evaluacion_guardada_bd.periodo_id).toBe(2);
      expect(evaluacion_guardada_bd.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(guardado.campos_formulario?.declara_conforme).toBe(true);
      expect(guardado.campos_formulario?.declara_aceptada).toBe(true);
      expect(guardado.campos_formulario?.cargo_2025).toBe('Líder de Jóvenes');
      expect(guardado.campos_formulario?.cargo_actual).toBe('Líder de Jóvenes');

      const detalle_web = await servicio.obtenerFormularioF03PorBecario(2);
      expect(detalle_web.pastor_nombre).toBe('Pr. Juan Carlos Quispe');
      expect(detalle_web.pastor_correo).toBe('pastor.quispe@iglesia.bo');
      expect(detalle_web.iglesia_direccion).toBe('Av. Las Américas N° 450, El Alto');
      expect(detalle_web.campos_formulario).toMatchObject({
        frecuencia_asistencia: 'Es miembro en plena comunión',
        demuestra_compromiso: 'Sí',
        ocupa_cargo: 'Sí',
        cargo_2025: 'Líder de Jóvenes',
        cargo_actual: 'Líder de Jóvenes',
        cumplimiento_cargos: 'Muy bien',
        conviccion_llamado: 'Firme vocación pastoral.',
        ejemplo_congregacion: 'Puntualidad e integridad.',
        compromiso_capacitaciones: 'Asistencia 100% en talleres.',
        testimonio_cristiano: 'Intachable en su comunidad.',
        relacion_miembros: 'Empático y colaborativo.',
        desarrollo_nuevos_lideres: 'Discipula a 3 jóvenes.',
        fortalezas: 'Organización y empatía.',
        debilidades: 'Sobrecarga sus horarios.',
        opinion_general: 'Altamente recomendado para continuar en el programa.',
        lider_nombre: 'Hno. Pedro Choque',
        lider_cargo: 'Diácono Principal',
        declara_nombre: 'Pr. Juan Carlos Quispe',
        declara_ci: '4567891 LP',
        declara_conforme: true,
        declara_aceptada: true,
      });

      const nomina_web = await servicio.obtenerNominaF03(admin_usuario);
      expect(nomina_web).toHaveLength(1);
      expect(nomina_web[0].estado).toBe('en_revision');
      expect(nomina_web[0].pastor_correo).toBe('pastor.quispe@iglesia.bo');
      expect(nomina_web[0].iglesia_direccion).toBe('Av. Las Américas N° 450, El Alto');
      expect(nomina_web[0].campos_formulario?.declara_aceptada).toBe(true);
      expect(nomina_web[0].campos_formulario?.declara_conforme).toBe(true);
      expect(nomina_web[0].campos_formulario?.conviccion_llamado).toBe('Firme vocación pastoral.');
    });

    it('mantiene BORRADOR al guardar con estado borrador, permite actualizar datos del pastor y respuestas 5..13 antes de enviar a en_revision y prevalece sobre becario.iglesia', async () => {
      const becario_daniel = {
        id: 2,
        usuario_id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        ci: '9107373',
        usuario: { id: 33, nombre: 'Daniel Davalos Quiñonez' },
        iglesia: {
          nombre: 'IGLESIA METODISTA MONTE DE HOREB',
          direccion: 'Dirección catálogo',
          pastor_nombre: 'Julio Llanquichoque',
          pastor_correo: 'pastor.julio.llanquichoque@diaconia.bo',
          pastor_telefono: '71209902',
        },
        supervisor: null,
      };
      const becario_usuario: Usuario = {
        id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        rol: Rol.BECARIO,
      } as any;
      const admin_usuario: Usuario = {
        id: 1,
        nombre: 'Admin Central',
        rol: Rol.ADMINISTRADOR,
      } as any;

      let ev_bd: any = null;
      let pastor_bd: any = null;

      becario_repo.find.mockResolvedValue([becario_daniel]);
      becario_repo.findOne.mockResolvedValue(becario_daniel);
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      modulo_repo.find.mockResolvedValue([{ id: 1, orden: 1 }]);
      evaluador_repo.findOne.mockResolvedValue({ id: 3, tipo: 'pastor' });
      evaluacion_repo.findOne.mockImplementation(async () => ev_bd);
      evaluacion_repo.find.mockImplementation(async () => (ev_bd ? [ev_bd] : []));
      evaluacion_repo.create.mockImplementation((d: any) => ({ ...d, id: 13 }));
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        ev_bd = { ...e, id: e.id || 13 };
        return ev_bd;
      });
      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_bd);
      evaluacion_pastor_repo.find = jest
        .fn()
        .mockImplementation(async () => (pastor_bd ? [pastor_bd] : []));
      evaluacion_pastor_repo.create.mockImplementation((d: any) => ({ ...d, id: 4 }));
      evaluacion_pastor_repo.save.mockImplementation(async (p: any) => {
        pastor_bd = { ...p, id: p.id || 4 };
        return pastor_bd;
      });

      const borrador_1 = await servicio.registrarFormularioF03(
        2,
        {
          becario_id: 2,
          pastor_nombre: 'Julio Llanquichoque',
          iglesia_nombre: 'IGLESIA METODISTA MONTE DE HOREB',
          estado: 'borrador',
          convalidado: false,
          campos_formulario: { conviccion_llamado: '' },
        },
        true,
        becario_usuario,
      );

      expect(ev_bd.estado).toBe(EstadoEvaluacion.BORRADOR);
      expect((borrador_1 as any).estado).toBe(EstadoEvaluacion.BORRADOR);

      const nomina_borrador = await servicio.obtenerNominaF03(admin_usuario);
      expect(nomina_borrador[0].estado).toBe(EstadoEvaluacion.BORRADOR);
      expect(nomina_borrador[0].convalidado).toBe(false);

      // Actualización con datos reales del pastor y respuestas 5..13 aún en borrador
      const borrador_2 = await servicio.registrarFormularioF03(
        2,
        {
          becario_id: 2,
          pastor_nombre: 'Juan Condori Calle',
          pastor_correo: 'juanitocondoricalle@gmail.com',
          pastor_celular: '73289059',
          iglesia_nombre: 'IGLESIA METODISTA MONTE DE HOREB',
          iglesia_direccion: 'Zona 16 de Julio, El Alto',
          estado: 'borrador',
          convalidado: false,
          campos_formulario: {
            conviccion_llamado: 'si con el compromiso de asesor de jóvenes',
            fortalezas: 'buen Cristiano y humildad',
            debilidades: 'no encuentro',
          },
        },
        true,
        becario_usuario,
      );

      expect(ev_bd.estado).toBe(EstadoEvaluacion.BORRADOR);
      expect(borrador_2.pastor_nombre).toBe('Juan Condori Calle');
      expect(borrador_2.campos_formulario?.conviccion_llamado).toBe(
        'si con el compromiso de asesor de jóvenes',
      );

      // Envío final a en_revision
      const enviado = await servicio.registrarFormularioF03(
        2,
        {
          becario_id: 2,
          pastor_nombre: 'Juan Condori Calle',
          pastor_correo: 'juanitocondoricalle@gmail.com',
          pastor_celular: '73289059',
          iglesia_nombre: 'IGLESIA METODISTA MONTE DE HOREB',
          iglesia_direccion: 'Zona 16 de Julio, El Alto',
          estado: 'en_revision',
          convalidado: false,
          campos_formulario: {
            declara_nombre: 'Juan Condori Calle',
            declara_ci: '312309',
            declara_conforme: true,
          },
        },
        true,
        becario_usuario,
      );

      expect(ev_bd.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect((enviado as any).estado).toBe('en_revision');

      // Verifica que evaluaciones_pastor prevalece sobre becario.iglesia en detalle y nómina
      const detalle = await servicio.obtenerFormularioF03PorBecario(2);
      expect(detalle.pastor_nombre).toBe('Juan Condori Calle');
      expect(detalle.pastor_correo).toBe('juanitocondoricalle@gmail.com');
      expect(detalle.pastor_celular).toBe('73289059');
      expect(detalle.iglesia_direccion).toBe('Zona 16 de Julio, El Alto');

      const nomina = await servicio.obtenerNominaF03(admin_usuario);
      expect(nomina[0].pastor_nombre).toBe('Juan Condori Calle');
      expect(nomina[0].pastor_correo).toBe('juanitocondoricalle@gmail.com');
      expect(nomina[0].pastor_celular).toBe('73289059');
      expect(nomina[0].iglesia_direccion).toBe('Zona 16 de Julio, El Alto');
    });

    it('permite al becario actualizar un F-03 en EN_REVISION_ADMINISTRACION sin convalidar (sin 409) preservando documento_firmado y bloquea con 409 cuando está COMPLETADO o convalidado', async () => {
      const becario_usuario: Usuario = {
        id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        rol: Rol.BECARIO,
      } as any;
      const becario_daniel = {
        id: 2,
        usuario_id: 33,
        nombre: 'Daniel Davalos Quiñonez',
        ci: '9107373',
      };

      let ev_bd: any = {
        id: 13,
        becario_id: 2,
        modulo_id: 1,
        periodo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        observaciones: '',
        archivo_pdf: 'https://pub-r2.dev/f03/daniel.pdf',
      };
      let pastor_bd: any = {
        id: 4,
        evaluacion_id: 13,
        pastor_nombre: 'Julio Llanquichoque',
        iglesia_nombre: 'IGLESIA METODISTA MONTE DE HOREB',
        campos_formulario: {
          convalidado: false,
          conviccion_llamado: '',
          documento_firmado_url: 'https://pub-r2.dev/f03/daniel.pdf',
          documento_firmado_nombre: 'Formulario_F03_Daniel.pdf',
        },
      };

      becario_repo.findOne.mockResolvedValue(becario_daniel);
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      modulo_repo.find.mockResolvedValue([{ id: 1, orden: 1 }]);
      evaluacion_repo.findOne.mockImplementation(async () => ev_bd);
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        ev_bd = { ...e };
        return ev_bd;
      });
      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_bd);
      evaluacion_pastor_repo.save.mockImplementation(async (p: any) => {
        pastor_bd = { ...p };
        return pastor_bd;
      });

      const actualizado = await servicio.registrarFormularioF03(
        2,
        {
          becario_id: 2,
          pastor_nombre: 'Juan Condori Calle',
          pastor_correo: 'juanitocondoricalle@gmail.com',
          pastor_celular: '73289059',
          iglesia_nombre: 'IGLESIA METODISTA MONTE DE HOREB',
          iglesia_direccion: 'Zona 16 de Julio, El Alto',
          estado: 'en_revision',
          convalidado: false,
          campos_formulario: {
            conviccion_llamado: 'si con el compromiso de asesor de jóvenes',
            opinion_general: 'buen servicio a la iglesia',
          },
        },
        true,
        becario_usuario,
      );

      expect(actualizado.pastor_nombre).toBe('Juan Condori Calle');
      expect(actualizado.campos_formulario?.conviccion_llamado).toBe(
        'si con el compromiso de asesor de jóvenes',
      );
      expect(actualizado.campos_formulario?.documento_firmado_url).toBe(
        'https://pub-r2.dev/f03/daniel.pdf',
      );
      expect(ev_bd.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);

      // Si llega un borrador sobre una evaluación ya EN_REVISION_ADMINISTRACION, no la degrada a BORRADOR
      await servicio.registrarFormularioF03(
        2,
        {
          becario_id: 2,
          estado: 'borrador',
          convalidado: false,
          campos_formulario: { fortalezas: 'humildad' },
        },
        true,
        becario_usuario,
      );
      expect(ev_bd.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(pastor_bd.campos_formulario?.fortalezas).toBe('humildad');

      // Cuando ya está convalidada/COMPLETADO, sí bloquea con 409 Conflict
      ev_bd.estado = EstadoEvaluacion.COMPLETADO;
      await expect(
        servicio.registrarFormularioF03(
          2,
          {
            becario_id: 2,
            pastor_nombre: 'Otro Pastor',
            estado: 'en_revision',
            convalidado: false,
          },
          true,
          becario_usuario,
        ),
      ).rejects.toThrow(ConflictException);

      // Incluso si el estado aún fuera EN_REVISION_ADMINISTRACION pero convalidado === true
      ev_bd.estado = EstadoEvaluacion.EN_REVISION_ADMINISTRACION;
      pastor_bd.campos_formulario = { ...pastor_bd.campos_formulario, convalidado: true };
      await expect(
        servicio.registrarFormularioF03(
          2,
          {
            becario_id: 2,
            pastor_nombre: 'Otro Pastor',
            estado: 'borrador',
            convalidado: false,
          },
          true,
          becario_usuario,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Eliminación de documentos y reinicio seguro de evaluaciones (Admin)', () => {
    it('incluye kardex_id, programacion_id y documentos[].id en obtenerPendientesAdministracion', async () => {
      const mock_qb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: 501,
            becario_id: 12,
            periodo_id: 2,
            modulo_id: 2,
            estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
            archivo_record_academico: 'https://pub-buman.r2.dev/academicos/kardex-12.pdf',
            archivo_historial_academico: 'https://pub-buman.r2.dev/academicos/prog-12.pdf',
            datos_formulario: {},
          },
        ]),
      };
      evaluacion_repo.createQueryBuilder = jest.fn().mockReturnValue(mock_qb);
      documento_semestral_repo.find.mockResolvedValue([
        {
          id: 77,
          becario_id: 12,
          periodo_id: 2,
          tipo_documento: TipoDocumentoSemestral.KARDEX,
          url_archivo: 'https://pub-buman.r2.dev/academicos/kardex-12.pdf',
          nombre_archivo: 'Kardex.pdf',
          estado: EstadoDocumentoSemestral.EN_REVISION,
        },
        {
          id: 78,
          becario_id: 12,
          periodo_id: 2,
          tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
          url_archivo: 'https://pub-buman.r2.dev/academicos/prog-12.pdf',
          nombre_archivo: 'Programacion.pdf',
          estado: EstadoDocumentoSemestral.EN_REVISION,
        },
      ]);

      const lista: any[] = await servicio.obtenerPendientesAdministracion(2);
      expect(lista).toHaveLength(1);
      expect(lista[0].kardex_id).toBe(77);
      expect(lista[0].programacion_id).toBe(78);
      expect(lista[0].record_academico_documento_id).toBe(77);
      expect(lista[0].historial_academico_documento_id).toBe(78);
      expect(lista[0].documentos).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 77, tipo_documento: TipoDocumentoSemestral.KARDEX }),
          expect.objectContaining({
            id: 78,
            tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
          }),
        ]),
      );
    });

    it('1) eliminarDocumentoAcademico: borra archivo en R2, elimina evaluacion si era el único doc sin promedio y lanza NotFoundException si no existe', async () => {
      documento_semestral_repo.findOne.mockResolvedValueOnce(null);
      await expect(servicio.eliminarDocumentoAcademico(999)).rejects.toThrow(
        NotFoundException,
      );

      documento_semestral_repo.findOne.mockResolvedValueOnce({
        id: 41,
        becario_id: 5,
        periodo_id: 2,
        tipo_documento: TipoDocumentoSemestral.KARDEX,
        url_archivo: 'https://pub-buman.r2.dev/academicos/kardex-unico.pdf',
      });
      documento_semestral_repo.find.mockResolvedValueOnce([]);
      evaluacion_repo.findOne.mockResolvedValueOnce({
        id: 201,
        becario_id: 5,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: null,
        archivo_record_academico: 'https://pub-buman.r2.dev/academicos/kardex-unico.pdf',
        archivo_historial_academico: null,
        datos_formulario: {
          archivo_record_academico: 'https://pub-buman.r2.dev/academicos/kardex-unico.pdf',
        },
      });

      const res = await servicio.eliminarDocumentoAcademico(41);

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/academicos/kardex-unico.pdf',
      );
      expect(documento_semestral_repo.delete).toHaveBeenCalledWith({ id: 41 });
      expect(evaluacion_repo.delete).toHaveBeenCalledWith({ id: 201 });
      expect(res.eliminado).toBe(true);
      expect(res.evaluacion_eliminada).toBe(true);
    });

    it('1b) eliminarDocumentoAcademico: cuando queda el otro documento revierte a OBSERVADO, limpia campos y permite volver a subir sin 409', async () => {
      const becario_usuario: Usuario = { id: 50, nombre: 'Becario', rol: Rol.BECARIO } as any;
      let ev_bd: any = {
        id: 202,
        becario_id: 6,
        periodo_id: 2,
        modulo_id: 2,
        estado: EstadoEvaluacion.EN_REVISION_ADMINISTRACION,
        promedio_academico: 82,
        archivo_record_academico: 'https://pub-buman.r2.dev/academicos/kardex-6.pdf',
        archivo_historial_academico: 'https://pub-buman.r2.dev/academicos/prog-6.pdf',
        datos_formulario: {
          archivo_record_academico: 'https://pub-buman.r2.dev/academicos/kardex-6.pdf',
          archivo_historial_academico: 'https://pub-buman.r2.dev/academicos/prog-6.pdf',
          record_academico_nombre: 'kardex-6.pdf',
          documentos: {
            record_academico: { url: 'https://pub-buman.r2.dev/academicos/kardex-6.pdf' },
            historial_academico: { url: 'https://pub-buman.r2.dev/academicos/prog-6.pdf' },
          },
        },
      };

      documento_semestral_repo.findOne.mockResolvedValueOnce({
        id: 42,
        becario_id: 6,
        periodo_id: 2,
        tipo_documento: TipoDocumentoSemestral.KARDEX,
        url_archivo: 'https://pub-buman.r2.dev/academicos/kardex-6.pdf',
      });
      documento_semestral_repo.find.mockResolvedValueOnce([
        {
          id: 43,
          becario_id: 6,
          periodo_id: 2,
          tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
          url_archivo: 'https://pub-buman.r2.dev/academicos/prog-6.pdf',
        },
      ]);
      evaluacion_repo.findOne.mockImplementation(async () => ev_bd);
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        ev_bd = { ...e };
        return ev_bd;
      });

      const res = await servicio.eliminarDocumentoAcademico(42);

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/academicos/kardex-6.pdf',
      );
      expect(res.evaluacion_eliminada).toBe(false);
      expect(ev_bd.estado).toBe(EstadoEvaluacion.OBSERVADO);
      expect(ev_bd.archivo_record_academico).toBeNull();
      expect(ev_bd.archivo_historial_academico).toBe(
        'https://pub-buman.r2.dev/academicos/prog-6.pdf',
      );
      expect(ev_bd.datos_formulario.documentos.record_academico).toBeUndefined();

      // El becario puede volver a subir el mismo tipo de documento sin 409 Conflict
      becario_repo.findOne.mockResolvedValue({ id: 6, usuario_id: 50 });
      evaluador_repo.findOne.mockResolvedValue({ id: 1 });
      const resubida = await servicio.subirDocumentoAcademico(
        { periodo_id: 2, tipo_documento: 'record_academico' },
        {
          filename: 'kardex-nuevo.pdf',
          originalname: 'Kardex_Nuevo.pdf',
          url: 'https://pub-buman.r2.dev/academicos/kardex-nuevo.pdf',
          size: 4096,
        },
        becario_usuario,
      );
      expect(resubida.archivo_record_academico).toBe(
        'https://pub-buman.r2.dev/academicos/kardex-nuevo.pdf',
      );
      expect(resubida.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
    });

    it('2) reiniciarEvaluacionAcademicaBecario: elimina todos los archivos en R2, filas de documentos y evaluacion Módulo 2', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 9, usuario_id: 99 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      documento_semestral_repo.find.mockResolvedValue([
        {
          id: 81,
          becario_id: 9,
          periodo_id: 2,
          tipo_documento: TipoDocumentoSemestral.KARDEX,
          url_archivo: 'https://pub-buman.r2.dev/academicos/rec-9.pdf',
        },
        {
          id: 82,
          becario_id: 9,
          periodo_id: 2,
          tipo_documento: TipoDocumentoSemestral.PROGRAMACION_NUEVA,
          url_archivo: 'https://pub-buman.r2.dev/academicos/hist-9.pdf',
        },
      ]);
      evaluacion_repo.findOne.mockResolvedValue({
        id: 309,
        becario_id: 9,
        periodo_id: 2,
        modulo_id: 2,
        archivo_pdf: 'https://pub-buman.r2.dev/academicos/extra-9.pdf',
        archivo_record_academico: 'https://pub-buman.r2.dev/academicos/rec-9.pdf',
        archivo_historial_academico: 'https://pub-buman.r2.dev/academicos/hist-9.pdf',
      });

      const res = await servicio.reiniciarEvaluacionAcademicaBecario(9);

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledTimes(3);
      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/academicos/rec-9.pdf',
      );
      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/academicos/hist-9.pdf',
      );
      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/academicos/extra-9.pdf',
      );
      expect(documento_semestral_repo.delete).toHaveBeenCalledWith({
        becario_id: 9,
        periodo_id: 2,
      });
      expect(evaluacion_repo.delete).toHaveBeenCalledWith({ id: 309 });
      expect(res.eliminado).toBe(true);
      expect(res.documentos_eliminados).toBe(2);
    });

    it('3) eliminarDocumentoFirmadoF03: elimina el PDF en R2, limpia campos en evaluaciones y evaluaciones_pastor, revierte COMPLETADO a BORRADOR y permite resubir sin 409', async () => {
      const becario_usuario: Usuario = { id: 70, nombre: 'Becario F03', rol: Rol.BECARIO } as any;
      becario_repo.findOne.mockResolvedValue({ id: 14, usuario_id: 70 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);

      let ev_bd: any = {
        id: 414,
        becario_id: 14,
        periodo_id: 2,
        modulo_id: 1,
        estado: EstadoEvaluacion.COMPLETADO,
        archivo_pdf: 'https://pub-buman.r2.dev/f03/f03-14.pdf',
        datos_formulario: {
          documento_firmado_f03: {
            url: 'https://pub-buman.r2.dev/f03/f03-14.pdf',
            nombre: 'F03_Firmado.pdf',
          },
          otro_dato: 'preservado',
        },
      };
      let pastor_bd: any = {
        id: 514,
        evaluacion_id: 414,
        pastor_nombre: 'Pr. Mateo',
        iglesia_nombre: 'Iglesia Vida',
        campos_formulario: {
          convalidado: true,
          fortalezas: 'Fiel en servicio',
          documento_firmado_url: 'https://pub-buman.r2.dev/f03/f03-14.pdf',
          documento_firmado_nombre: 'F03_Firmado.pdf',
          documento_firmado_mime: 'application/pdf',
          documento_firmado_tamano: '120 KB',
          documento_firmado_fecha: '2026-10-01T10:00:00Z',
        },
      };

      evaluacion_repo.findOne.mockImplementation(async () => ev_bd);
      evaluacion_repo.save.mockImplementation(async (e: any) => {
        ev_bd = { ...e };
        return ev_bd;
      });
      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_bd);
      evaluacion_pastor_repo.save.mockImplementation(async (p: any) => {
        pastor_bd = { ...p };
        return pastor_bd;
      });

      const res = await servicio.eliminarDocumentoFirmadoF03(14);

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/f03/f03-14.pdf',
      );
      expect(res.eliminado).toBe(true);
      expect(ev_bd.archivo_pdf).toBeNull();
      expect(ev_bd.estado).toBe(EstadoEvaluacion.BORRADOR);
      expect(ev_bd.datos_formulario.documento_firmado_f03).toBeUndefined();
      expect(ev_bd.datos_formulario.otro_dato).toBe('preservado');
      expect(pastor_bd.campos_formulario.convalidado).toBe(false);
      expect(pastor_bd.campos_formulario.documento_firmado_url).toBeUndefined();
      expect(pastor_bd.campos_formulario.documento_firmado_nombre).toBeUndefined();
      expect(pastor_bd.campos_formulario.documento_firmado_mime).toBeUndefined();
      expect(pastor_bd.campos_formulario.documento_firmado_tamano).toBeUndefined();
      expect(pastor_bd.campos_formulario.documento_firmado_fecha).toBeUndefined();
      expect(pastor_bd.campos_formulario.fortalezas).toBe('Fiel en servicio');

      // El becario puede volver a subir el PDF firmado sin 409
      evaluador_repo.findOne.mockResolvedValue({ id: 1 });
      const nueva_subida = await servicio.subirDocumentoFirmadoF03(
        { periodo_id: 2 },
        {
          filename: 'f03-nuevo.pdf',
          originalname: 'F03_Nuevo.pdf',
          mimetype: 'application/pdf',
          url: 'https://pub-buman.r2.dev/f03/f03-nuevo.pdf',
          size: 2048,
        },
        becario_usuario,
      );
      expect(nueva_subida.exito).toBe(true);
      expect(nueva_subida.archivo_pdf).toBe('https://pub-buman.r2.dev/f03/f03-nuevo.pdf');
    });

    it('4) reiniciarEvaluacionF03Becario: elimina archivo en R2, evaluaciones_pastor y evaluaciones Módulo 1', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 15, usuario_id: 75 });
      periodo_repo.find.mockResolvedValue([
        { id: 2, nombre: 'Semestre II - 2026', estado: EstadoPeriodo.ABIERTO },
      ]);
      evaluacion_repo.findOne.mockResolvedValue({
        id: 415,
        becario_id: 15,
        periodo_id: 2,
        modulo_id: 1,
        archivo_pdf: 'https://pub-buman.r2.dev/f03/f03-15.pdf',
        datos_formulario: {
          documento_firmado_f03: { url: 'https://pub-buman.r2.dev/f03/f03-15.pdf' },
        },
      });
      evaluacion_pastor_repo.findOne.mockResolvedValue({
        id: 515,
        evaluacion_id: 415,
        campos_formulario: {
          documento_firmado_url: 'https://pub-buman.r2.dev/f03/f03-15.pdf',
        },
      });

      const res = await servicio.reiniciarEvaluacionF03Becario(15);

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledTimes(1);
      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/f03/f03-15.pdf',
      );
      expect(evaluacion_pastor_repo.delete).toHaveBeenCalledWith({
        evaluacion_id: 415,
      });
      expect(evaluacion_repo.delete).toHaveBeenCalledWith({ id: 415 });
      expect(res.eliminado).toBe(true);
      expect(res.evaluacion_eliminada).toBe(true);
    });
  });

  describe('Escuela de Líderes — Múltiples PDFs por becario y borrado en R2', () => {
    const admin_usuario: Usuario = {
      id: 1,
      rol: Rol.ADMINISTRADOR,
      nombre: 'Admin Central',
      correo: 'admin@bumand.bo',
    } as any;

    it('acumula múltiples PDFs para un mismo becario sin sobrescribir y sincroniza archivo principal', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 47 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      let entrega_bd: any = null;
      entrega_tarea_repo.findOne.mockImplementation(async () => entrega_bd);
      entrega_tarea_repo.create.mockImplementation((d: any) => ({ ...d, id: 88 }));
      entrega_tarea_repo.save.mockImplementation(async (d: any) => {
        entrega_bd = { ...d, id: d.id || 88 };
        return entrega_bd;
      });

      const primera = await servicio.entregarTareaEscuelaLideres(
        {
          tarea_numero: 1,
          becario_id: 7,
          periodo_id: 2,
          archivos_evidencia: [
            {
              id: 'ev-1',
              url: 'https://pub-buman.r2.dev/escuela-lideres/p1.pdf',
              nombre: 'Parte_1.pdf',
              tamano: '400 KB',
            },
          ],
        },
        admin_usuario,
      );
      expect(primera.archivos_evidencia).toHaveLength(1);
      expect(primera.archivo_evidencia_url).toBe('https://pub-buman.r2.dev/escuela-lideres/p1.pdf');

      const segunda = await servicio.entregarTareaEscuelaLideres(
        {
          tarea_numero: 1,
          becario_id: 7,
          periodo_id: 2,
          archivos_evidencia: [
            {
              id: 'ev-2',
              url: 'https://pub-buman.r2.dev/escuela-lideres/p2.pdf',
              nombre: 'Parte_2.pdf',
              tamano: '550 KB',
            },
            {
              id: 'ev-3',
              url: 'https://pub-buman.r2.dev/escuela-lideres/p3.pdf',
              nombre: 'Anexo.pdf',
              tamano: '210 KB',
            },
          ],
        },
        admin_usuario,
      );

      expect(segunda.archivos_evidencia).toHaveLength(3);
      expect(segunda.archivo_evidencia_url).toBe('https://pub-buman.r2.dev/escuela-lideres/p1.pdf');
      expect(segunda.nombre_archivo).toBe('Parte_1.pdf');
    });

    it('elimina un PDF individual en R2 manteniendo los demás y pasa a pendiente al borrar el último', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 47 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      let entrega_bd: any = {
        id: 88,
        becario_id: 7,
        periodo_id: 2,
        tarea_numero: 1,
        estado: EstadoEntregaTarea.ENTREGADO,
        archivo_evidencia_url: 'https://pub-buman.r2.dev/escuela-lideres/p1.pdf',
        nombre_archivo: 'Parte_1.pdf',
        tamano_archivo: '400 KB',
        archivos_evidencia: [
          {
            id: 'ev-1',
            url: 'https://pub-buman.r2.dev/escuela-lideres/p1.pdf',
            nombre: 'Parte_1.pdf',
            tamano: '400 KB',
          },
          {
            id: 'ev-2',
            url: 'https://pub-buman.r2.dev/escuela-lideres/p2.pdf',
            nombre: 'Parte_2.pdf',
            tamano: '550 KB',
          },
        ],
      };

      entrega_tarea_repo.findOne.mockImplementation(async () => entrega_bd);
      entrega_tarea_repo.save.mockImplementation(async (d: any) => {
        entrega_bd = { ...d };
        return entrega_bd;
      });

      const res1 = await servicio.eliminarArchivoEvidenciaTareaEscuelaLideres({
        tarea_numero: 1,
        becario_id: 7,
        periodo_id: 2,
        archivo_id: 'ev-1',
        usuario: admin_usuario,
      });

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/escuela-lideres/p1.pdf',
      );
      expect(res1.cantidad_archivos).toBe(1);
      expect(entrega_bd.archivo_evidencia_url).toBe('https://pub-buman.r2.dev/escuela-lideres/p2.pdf');
      expect(entrega_bd.nombre_archivo).toBe('Parte_2.pdf');
      expect(entrega_bd.estado).toBe(EstadoEntregaTarea.ENTREGADO);

      const res2 = await servicio.eliminarArchivoEvidenciaTareaEscuelaLideres({
        tarea_numero: 1,
        becario_id: 7,
        periodo_id: 2,
        archivo_id: 'ev-2',
        usuario: admin_usuario,
      });

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/escuela-lideres/p2.pdf',
      );
      expect(res2.cantidad_archivos).toBe(0);
      expect(entrega_bd.archivo_evidencia_url).toBeNull();
      expect(entrega_bd.estado).toBe(EstadoEntregaTarea.PENDIENTE);
    });

    it('elimina todos los PDFs de una entrega en R2 y reinicia a pendiente', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 9, usuario_id: 49 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      let entrega_bd: any = {
        id: 89,
        becario_id: 9,
        periodo_id: 2,
        tarea_numero: 2,
        estado: EstadoEntregaTarea.ENTREGADO,
        archivo_evidencia_url: 'https://pub-buman.r2.dev/escuela-lideres/a.pdf',
        nombre_archivo: 'A.pdf',
        archivos_evidencia: [
          { id: 'ev-a', url: 'https://pub-buman.r2.dev/escuela-lideres/a.pdf', nombre: 'A.pdf' },
          { id: 'ev-b', url: 'https://pub-buman.r2.dev/escuela-lideres/b.pdf', nombre: 'B.pdf' },
        ],
      };

      entrega_tarea_repo.findOne.mockImplementation(async () => entrega_bd);
      entrega_tarea_repo.save.mockImplementation(async (d: any) => {
        entrega_bd = { ...d };
        return entrega_bd;
      });

      const res = await servicio.eliminarTodosArchivosEvidenciaTareaEscuelaLideres({
        tarea_numero: 2,
        becario_id: 9,
        periodo_id: 2,
        usuario: admin_usuario,
      });

      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/escuela-lideres/a.pdf',
      );
      expect(almacenamiento_servicio.eliminarArchivoPorUrl).toHaveBeenCalledWith(
        'https://pub-buman.r2.dev/escuela-lideres/b.pdf',
      );
      expect(res.cantidad_eliminados).toBe(2);
      expect(entrega_bd.archivos_evidencia).toEqual([]);
      expect(entrega_bd.archivo_evidencia_url).toBeNull();
      expect(entrega_bd.estado).toBe(EstadoEntregaTarea.PENDIENTE);
    });
  });

  describe('Evaluación Socioeconómica: eliminación para reintento y opciones infinitas (A..Z, AA, AB...)', () => {
    it('elimina la evaluación socioeconómica de un becario y permite volver a realizarla', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 77 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      const registros_bd: any[] = [
        {
          id: 501,
          becario_id: 7,
          periodo_id: 2,
          modulo_id: 5,
          puntaje: 14.8,
          estado: EstadoEvaluacion.COMPLETADO,
        },
      ];

      evaluacion_repo.find.mockImplementation(async () => [...registros_bd]);
      evaluacion_repo.delete.mockImplementation(async (id: number) => {
        const idx = registros_bd.findIndex((r) => r.id === id);
        if (idx >= 0) registros_bd.splice(idx, 1);
        return { affected: idx >= 0 ? 1 : 0 };
      });
      evaluacion_repo.findOne.mockImplementation(async () => registros_bd[0] || null);
      evaluacion_repo.save.mockImplementation(async (d: any) => ({ ...d, id: 502 }));

      const res_eliminar = await servicio.eliminarEvaluacionSocioeconomica(7, 2);
      expect(res_eliminar.exito).toBe(true);
      expect(res_eliminar.eliminado).toBe(true);
      expect(res_eliminar.cantidad_eliminadas).toBe(1);
      expect(registros_bd.length).toBe(0);

      // Ahora el becario puede volver a enviar su evaluación socioeconómica sin ConflictException
      const nueva_ev = await servicio.procesarReceptorSocioeconomica({
        becario_id: 7,
        periodo_id: 2,
        respuestas: { pregunta_1: 'A', pregunta_2: 'B' },
      });
      expect(nueva_ev.id).toBe(502);
      expect(nueva_ev.estado).toBe(EstadoEvaluacion.COMPLETADO);
    });

    it('guarda preguntas adicionales con opciones más allá de Z (AA, AB, AC) y las puntúa sin truncar', async () => {
      const opciones_29 = Array.from({ length: 29 }, (_, idx) => ({
        inciso: idx < 26 ? String.fromCharCode(65 + idx) : `A${String.fromCharCode(65 + (idx - 26))}`,
        texto: `Opción ${idx + 1}`,
        puntaje: idx === 27 ? 1.0 : 0.25, // Inciso AB = 1.0 pt
        color_semaforo: idx === 27 ? 'verde' : 'amarillo',
      }));

      const tabla_preguntas: any[] = [];
      let siguiente_id = 1;

      pregunta_bienestar_repo.findOne.mockImplementation(async ({ where }: any) => {
        if (where?.id) return tabla_preguntas.find((p) => p.id === where.id) || null;
        if (where?.numero_orden) {
          return tabla_preguntas.find((p) => p.numero_orden === where.numero_orden) || null;
        }
        return null;
      });
      pregunta_bienestar_repo.create.mockImplementation((datos: any) => ({ ...datos }));
      pregunta_bienestar_repo.save.mockImplementation(async (ent: any) => {
        if (!ent.id) {
          const nuevo = { ...ent, id: siguiente_id++ };
          tabla_preguntas.push(nuevo);
          return nuevo;
        }
        const idx = tabla_preguntas.findIndex((p) => p.id === ent.id);
        if (idx >= 0) tabla_preguntas[idx] = { ...ent };
        return ent;
      });
      pregunta_bienestar_repo.find.mockImplementation(async () =>
        [...tabla_preguntas].sort((a, b) => a.numero_orden - b.numero_orden),
      );

      const guardadas = await servicio.actualizarCuestionarioBienestar({
        preguntas: [
          {
            id: 1798581660650, // timestamp JS que no debe romper PostgreSQL int4
            numero: 27,
            titulo: 'Pregunta extendida con 29 opciones',
            enunciado: '¿Seleccione una opción entre A y AC?',
            categoria: 'Estudios y Proyecto de Vida',
            opciones: opciones_29,
          },
        ],
      });

      expect(guardadas.length).toBe(1);
      expect(guardadas[0].id).toBe(1);
      expect(guardadas[0].numero_orden).toBe(27);
      expect(guardadas[0].opciones.length).toBe(29);
      expect(guardadas[0].opciones[25].inciso).toBe('Z');
      expect(guardadas[0].opciones[26].inciso).toBe('AA');
      expect(guardadas[0].opciones[27].inciso).toBe('AB');
      expect(guardadas[0].opciones[28].inciso).toBe('AC');

      // Verificar que procesarReceptorSocioeconomica puntúa pregunta #27 con inciso "AB" (1.0/1.0 -> 20 pts)
      becario_repo.findOne.mockResolvedValue({ id: 9, usuario_id: 99 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });
      evaluacion_repo.findOne.mockResolvedValue(null);
      evaluacion_repo.save.mockImplementation(async (d: any) => ({ ...d, id: 777 }));

      const ev = await servicio.procesarReceptorSocioeconomica({
        becario_id: 9,
        periodo_id: 2,
        respuestas: { pregunta_27: 'AB' },
      });

      expect(ev.puntaje).toBe(20);
      expect(ev.semaforo_socioeconomico).toBe('verde');
    });

    it('revierte una aprobación accidental del Formulario F-03 preservando respuestas y PDF firmado', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 5, usuario_id: 54 });
      periodo_repo.findOne.mockResolvedValue({ id: 2, estado: EstadoPeriodo.ABIERTO });

      let eval_bd: any = {
        id: 86,
        becario_id: 5,
        periodo_id: 2,
        modulo_id: 1,
        puntaje: 0,
        estado: EstadoEvaluacion.COMPLETADO,
        archivo_pdf: 'https://pub-buman.r2.dev/f03/firmado.pdf',
        datos_formulario: {
          convalidado: true,
          documento_firmado_f03: { url: 'https://pub-buman.r2.dev/f03/firmado.pdf' },
        },
      };
      let pastor_bd: any = {
        id: 33,
        evaluacion_id: 86,
        pastor_nombre: 'David Felix Quispe Quispe',
        campos_formulario: {
          convalidado: true,
          frecuencia_asistencia: 'Es miembro en plena comunión',
          opinion_general: 'Gran líder',
        },
      };

      evaluacion_repo.findOne.mockImplementation(async () => eval_bd);
      evaluacion_repo.save.mockImplementation(async (d: any) => {
        eval_bd = { ...d };
        return eval_bd;
      });
      evaluacion_pastor_repo.findOne.mockImplementation(async () => pastor_bd);
      evaluacion_pastor_repo.save.mockImplementation(async (d: any) => {
        pastor_bd = { ...d };
        return pastor_bd;
      });

      const res = await servicio.revertirAprobacionF03(5, 2);

      expect(res.exito).toBe(true);
      expect(res.revertido).toBe(true);
      expect(res.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(eval_bd.estado).toBe(EstadoEvaluacion.EN_REVISION_ADMINISTRACION);
      expect(eval_bd.puntaje).toBeNull();
      expect(eval_bd.archivo_pdf).toBe('https://pub-buman.r2.dev/f03/firmado.pdf');
      expect(eval_bd.datos_formulario.convalidado).toBe(false);
      expect(pastor_bd.campos_formulario.convalidado).toBe(false);
      expect(pastor_bd.campos_formulario.opinion_general).toBe('Gran líder');
    });
  });
});
