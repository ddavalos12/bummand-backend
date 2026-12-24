import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EvaluacionesControlador } from './evaluaciones.controlador';
import { EvaluacionesServicio } from './evaluaciones.servicio';
import { AlmacenamientoServicio } from '../almacenamiento/almacenamiento.servicio';
import { ES_PUBLICO_KEY } from '../autenticacion/publico.decorador';
import { ROLES_KEY } from '../autenticacion/roles.decorador';
import { RolesGuardia } from '../autenticacion/roles.guardia';
import { Rol } from '../usuarios/entidades/usuario.entidad';

describe('EvaluacionesControlador', () => {
  let controller: EvaluacionesControlador;
  let servicio_mock: {
    obtenerCuestionarioBienestar: jest.Mock;
    actualizarCuestionarioBienestar: jest.Mock;
    obtenerConsolidadoSemestral: jest.Mock;
    procesarReceptorMentorQr: jest.Mock;
    procesarReceptorSocioeconomica: jest.Mock;
  };

  beforeEach(async () => {
    servicio_mock = {
      obtenerCuestionarioBienestar: jest.fn().mockResolvedValue([{ id: 1, numero_orden: 1 }]),
      actualizarCuestionarioBienestar: jest.fn().mockResolvedValue([{ id: 1, numero_orden: 1, titulo: 'Editada' }]),
      obtenerConsolidadoSemestral: jest.fn().mockResolvedValue({
        periodo: 'II-2025',
        total_becarios: 21,
        registros: [],
      }),
      procesarReceptorMentorQr: jest.fn().mockResolvedValue({ exito: true, puntaje_vigesimal_20: 19 }),
      procesarReceptorSocioeconomica: jest.fn().mockResolvedValue({ exito: true, puntaje_20: 18 }),
      obtenerBecariosAsignadosModulo3: jest.fn().mockResolvedValue([{ becario_id: 1, evaluado: true }]),
      obtenerEvaluacionModulo3Becario: jest.fn().mockResolvedValue({ evaluado: true, evaluacion: { id: 1 } }),
      subirDocumentoAcademico: jest.fn().mockResolvedValue({ id: 1, estado: 'en_revision_administracion' }),
      obtenerTareasEscuelaLideres: jest.fn().mockResolvedValue({ tareas: [], resumen: { total: 12 } }),
      entregarTareaEscuelaLideres: jest.fn().mockResolvedValue({ id: 1, estado: 'entregado' }),
      revisarEntregaEscuelaLideres: jest.fn().mockResolvedValue({ entrega: { id: 1, estado: 'revisado' } }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EvaluacionesControlador],
      providers: [
        {
          provide: EvaluacionesServicio,
          useValue: servicio_mock,
        },
      ],
    }).compile();

    controller = module.get<EvaluacionesControlador>(EvaluacionesControlador);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('debe obtener el cuestionario oficial de bienestar universitario', async () => {
    const resultado = await controller.obtenerCuestionarioBienestar();
    expect(resultado).toBeDefined();
    expect(servicio_mock.obtenerCuestionarioBienestar).toHaveBeenCalled();
  });

  it('debe actualizar el cuestionario de bienestar universitario', async () => {
    const payload = [{ numero_orden: 1, titulo: 'Editada', enunciado: '...', opciones: [] }];
    const resultado = await controller.actualizarCuestionarioBienestar(payload as any);
    expect(resultado).toBeDefined();
    expect(servicio_mock.actualizarCuestionarioBienestar).toHaveBeenCalledWith(payload);
  });

  it('debe obtener el consolidado semestral de evaluaciones', async () => {
    const resultado = await controller.obtenerConsolidadoSemestral('II-2025');
    expect(resultado.periodo).toBe('II-2025');
    expect(resultado.total_becarios).toBe(21);
    expect(servicio_mock.obtenerConsolidadoSemestral).toHaveBeenCalledWith('II-2025', undefined, undefined);
  });

  it('debe procesar el formulario receptor mentor QR', async () => {
    const payload = {
      becario_id: 1,
      token_qr: 'token',
      nombre_mentor: 'Mentor',
      unidad_agencia: 'Iglesia',
      semestre_gestion: 'II-2025',
      calificaciones_1_18: [10],
    };
    const resultado = await controller.procesarReceptorMentorQr(payload as any);
    expect(resultado.exito).toBe(true);
    expect(servicio_mock.procesarReceptorMentorQr).toHaveBeenCalledWith(payload);
  });

  it('debe procesar el formulario receptor socioeconómica', async () => {
    const payload = {
      becario_id: 1,
      respuestas_26_preguntas: { 1: 1 },
    };
    const resultado = await controller.procesarReceptorSocioeconomica(payload as any);
    expect(resultado.exito).toBe(true);
    expect(servicio_mock.procesarReceptorSocioeconomica).toHaveBeenCalledWith(payload);
  });

  it('debe listar becarios asignados al supervisor para Módulo 3', async () => {
    const usuario = { id: 10, nombre: 'Angel Ali' } as any;
    const resultado = await controller.obtenerBecariosAsignadosModulo3(usuario, 2);
    expect(resultado).toBeDefined();
    expect(servicio_mock.obtenerBecariosAsignadosModulo3).toHaveBeenCalledWith(usuario, 2);
  });

  it('debe obtener la evaluación previa del Módulo 3 de un becario', async () => {
    const resultado = await controller.obtenerEvaluacionModulo3Becario(1, 2);
    expect(resultado).toBeDefined();
    expect(servicio_mock.obtenerEvaluacionModulo3Becario).toHaveBeenCalledWith(1, 2);
  });

  it('debe subir documento académico para revisión directa de administración', async () => {
    const usuario = { id: 5, nombre: 'Estudiante' } as any;
    const dto = { periodo_id: 2, tipo_documento: 'record_academico' } as any;
    const archivo = { filename: 'doc.pdf', originalname: 'doc.pdf' };
    const resultado = await controller.subirDocumentoAcademico(dto, archivo, usuario);
    expect(resultado).toBeDefined();
    expect(servicio_mock.subirDocumentoAcademico).toHaveBeenCalledWith(dto, archivo, usuario);
  });

  it('debe listar las tareas de escuela de líderes CETI', async () => {
    const usuario = { id: 5, nombre: 'Estudiante' } as any;
    const resultado = await controller.obtenerTareasEscuelaLideres(usuario, 1, 2);
    expect(resultado).toBeDefined();
    expect(servicio_mock.obtenerTareasEscuelaLideres).toHaveBeenCalledWith(usuario, 1, 2);
  });

  it('debe entregar una tarea de escuela de líderes CETI', async () => {
    const usuario = { id: 5, nombre: 'Estudiante' } as any;
    const dto = { periodo_id: 2, tarea_numero: 1, archivo_evidencia_url: '/evidencia.pdf', nombre_archivo: 'ev.pdf' };
    const resultado = await controller.entregarTareaLideres(dto, usuario);
    expect(resultado).toBeDefined();
    expect(servicio_mock.entregarTareaEscuelaLideres).toHaveBeenCalledWith(dto, usuario);
  });

  it('debe revisar y calificar una entrega de escuela de líderes CETI', async () => {
    const usuario = { id: 10, nombre: 'Facilitador' } as any;
    const dto = { estado: 'revisado' as any, puntaje_obtenido: 8.33 };
    const resultado = await controller.revisarEntregaLideres(1, dto, usuario);
    expect(resultado).toBeDefined();
    expect(servicio_mock.revisarEntregaEscuelaLideres).toHaveBeenCalledWith(1, dto, usuario);
  });

  it('marca validarQrMentor y procesarReceptorMentorQr como @Public() para permitir acceso directo sin JWT', () => {
    const reflector = new Reflector();
    const roles_guardia = new RolesGuardia(reflector);

    const es_validar_publico = reflector.getAllAndOverride<boolean>(ES_PUBLICO_KEY, [
      EvaluacionesControlador.prototype.validarQrMentor,
      EvaluacionesControlador,
    ]);
    const es_receptor_publico = reflector.getAllAndOverride<boolean>(ES_PUBLICO_KEY, [
      EvaluacionesControlador.prototype.procesarReceptorMentorQr,
      EvaluacionesControlador,
    ]);

    expect(es_validar_publico).toBe(true);
    expect(es_receptor_publico).toBe(true);

    const ctx_simulado = {
      getHandler: () => EvaluacionesControlador.prototype.validarQrMentor,
      getClass: () => EvaluacionesControlador,
      switchToHttp: () => ({ getRequest: () => ({}) }),
    } as any;
    expect(roles_guardia.canActivate(ctx_simulado)).toBe(true);
  });

  it('valida 409 ANTES de guardar en Storage en subirDocumentoAcademico (0 archivos huérfanos)', async () => {
    const guardar_archivo_mock = jest.fn().mockResolvedValue({
      url: 'https://pub-r2.dev/academicos/no-debe-crearse.pdf',
      clave: 'academicos/no-debe-crearse.pdf',
      nombre_archivo: 'no-debe-crearse.pdf',
      modo: 'r2',
    });
    const servicio_con_validacion = {
      ...servicio_mock,
      validarSubidaDocumentoAcademico: jest
        .fn()
        .mockRejectedValue(new ConflictException('El formulario ya fue enviado en este periodo')),
    };

    const controlador_local = new EvaluacionesControlador(
      servicio_con_validacion as any,
      { guardarArchivo: guardar_archivo_mock } as unknown as AlmacenamientoServicio,
    );

    const usuario = { id: 2, rol: 'becario' } as any;
    const dto = { periodo_id: 2, tipo_documento: 'record_academico' } as any;
    const archivo = {
      originalname: 'record.pdf',
      buffer: Buffer.from('%PDF-1.4'),
      size: 100,
    };

    await expect(
      controlador_local.subirDocumentoAcademico(dto, archivo, usuario),
    ).rejects.toThrow(ConflictException);

    expect(servicio_con_validacion.validarSubidaDocumentoAcademico).toHaveBeenCalledWith(
      dto,
      usuario,
    );
    expect(guardar_archivo_mock).not.toHaveBeenCalled();
  });

  it('valida 409 ANTES de guardar en Storage en subirDocumentoFirmadoF03 (0 archivos huérfanos)', async () => {
    const guardar_archivo_mock = jest.fn().mockResolvedValue({
      url: 'https://pub-r2.dev/f03/no-debe-crearse.pdf',
      clave: 'f03/no-debe-crearse.pdf',
      nombre_archivo: 'no-debe-crearse.pdf',
      modo: 'r2',
    });
    const servicio_con_validacion = {
      ...servicio_mock,
      validarSubidaDocumentoFirmadoF03: jest
        .fn()
        .mockRejectedValue(
          new ConflictException(
            'La evaluación F-03 ya fue convalidada por Administración y no puede modificarse.',
          ),
        ),
      subirDocumentoFirmadoF03: jest.fn(),
    };

    const controlador_local = new EvaluacionesControlador(
      servicio_con_validacion as any,
      { guardarArchivo: guardar_archivo_mock } as unknown as AlmacenamientoServicio,
    );

    const usuario = { id: 2, rol: 'becario' } as any;
    const dto = { periodo_id: 2 } as any;
    const archivo = {
      originalname: 'f03_firmado.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
      size: 120,
    };

    await expect(
      controlador_local.subirDocumentoFirmadoF03(dto, archivo, usuario),
    ).rejects.toThrow(ConflictException);

    expect(servicio_con_validacion.validarSubidaDocumentoFirmadoF03).toHaveBeenCalledWith(
      dto,
      usuario,
    );
    expect(guardar_archivo_mock).not.toHaveBeenCalled();
  });

  it('protege los 4 endpoints DELETE de reinicio/borrado exclusivamente con @Roles(Rol.ADMINISTRADOR) y delega al servicio', async () => {
    const reflector = new Reflector();
    const metodos = [
      EvaluacionesControlador.prototype.eliminarDocumentoAcademico,
      EvaluacionesControlador.prototype.reiniciarEvaluacionAcademicaBecario,
      EvaluacionesControlador.prototype.eliminarDocumentoFirmadoF03,
      EvaluacionesControlador.prototype.reiniciarEvaluacionF03Becario,
    ];

    for (const metodo of metodos) {
      const roles = reflector.getAllAndOverride<Rol[]>(ROLES_KEY, [
        metodo,
        EvaluacionesControlador,
      ]);
      expect(roles).toEqual([Rol.ADMINISTRADOR]);
    }

    const servicio_delete_mock = {
      eliminarDocumentoAcademico: jest.fn().mockResolvedValue({ eliminado: true }),
      reiniciarEvaluacionAcademicaBecario: jest
        .fn()
        .mockResolvedValue({ eliminado: true, documentos_eliminados: 2 }),
      eliminarDocumentoFirmadoF03: jest.fn().mockResolvedValue({ eliminado: true }),
      reiniciarEvaluacionF03Becario: jest.fn().mockResolvedValue({ eliminado: true }),
    };

    const controlador_local = new EvaluacionesControlador(
      servicio_delete_mock as any,
    );

    await controlador_local.eliminarDocumentoAcademico(55);
    expect(servicio_delete_mock.eliminarDocumentoAcademico).toHaveBeenCalledWith(55);

    await controlador_local.reiniciarEvaluacionAcademicaBecario(10, '2');
    expect(
      servicio_delete_mock.reiniciarEvaluacionAcademicaBecario,
    ).toHaveBeenCalledWith(10, 2);

    await controlador_local.eliminarDocumentoFirmadoF03(10, undefined);
    expect(servicio_delete_mock.eliminarDocumentoFirmadoF03).toHaveBeenCalledWith(
      10,
      undefined,
    );

    await controlador_local.reiniciarEvaluacionF03Becario(10, '3');
    expect(
      servicio_delete_mock.reiniciarEvaluacionF03Becario,
    ).toHaveBeenCalledWith(10, 3);
  });
});
