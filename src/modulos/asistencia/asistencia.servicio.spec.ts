import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AsistenciaServicio,
  MARGEN_GPS_MAXIMO_M,
  NOMBRES_MESES_GESTION,
  PERIODOS_GESTION_2026,
  RADIO_MINIMO_OPERATIVO_M,
  calcularRadioEfectivoGeocerca,
  generarPeriodosGestion,
} from './asistencia.servicio';
import { RegistroAsistencia, TipoAsistencia, EstadoAprobacionAsistencia } from './entidades/registro-asistencia.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { LugarPractica } from '../lugares-practica/entidades/lugar-practica.entidad';
import { Multa } from './entidades/multa.entidad';
import { Justificacion, EstadoJustificacion } from '../justificaciones/entidades/justificacion.entidad';
import { Evento, TipoEvento, EstadoEvento } from '../eventos/entidades/evento.entidad';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';

describe('AsistenciaServicio', () => {
  let servicio: AsistenciaServicio;
  let asistencia_repo: any;
  let becario_repo: any;
  let lugar_repo: any;
  let multa_repo: any;
  let notificaciones_servicio: any;

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 9, 14, 10, 30, 0)); // Miércoles 10:30 AM

    asistencia_repo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
      find: jest.fn(),
      remove: jest.fn().mockResolvedValue(undefined),
    };

    becario_repo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };

    lugar_repo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };

    multa_repo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 99 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
      find: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    notificaciones_servicio = {
      crear: jest.fn().mockResolvedValue({ id: 1 }),
    };

    const justificacion_repo = {
      find: jest.fn().mockResolvedValue([]),
    };

    const evento_repo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };

    const modulo: TestingModule = await Test.createTestingModule({
      providers: [
        AsistenciaServicio,
        { provide: getRepositoryToken(RegistroAsistencia), useValue: asistencia_repo },
        { provide: getRepositoryToken(Becario), useValue: becario_repo },
        { provide: getRepositoryToken(LugarPractica), useValue: lugar_repo },
        { provide: getRepositoryToken(Multa), useValue: multa_repo },
        { provide: getRepositoryToken(Justificacion), useValue: justificacion_repo },
        { provide: getRepositoryToken(Evento), useValue: evento_repo },
        { provide: 'NotificacionesServicio', useValue: notificaciones_servicio },
      ],
    }).compile();

    servicio = modulo.get<AsistenciaServicio>(AsistenciaServicio);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Verificación de puntualidad según horario semanal y Escuela de Líderes', () => {
    it('debe registrar como puntual en Prácticas cuando marca dentro de su horario asignado', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 10, 30, 9, 45, 0));

      const becario_mock: Partial<Becario> = {
        id: 10,
        usuario_id: 10,
        horario_semanal: { lun: '10:00-14:00' },
        lugar_practica: {
          id: 1,
          nombre: 'Agencia Central',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.registrarIngreso({
        becario_id: 10,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.dentro_de_horario).toBe(true);
      expect(resultado.registro.minutos_retraso).toBe(0);
      expect(resultado.registro.hora_prevista).toBe('10:00');
      expect(resultado.advertencia).toContain('✓ Ingreso puntual — dentro del horario');
    });

    it('debe registrar con retraso en Prácticas sin emitir multa cuando marca posterior a la hora asignada', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 10, 30, 10, 20, 0));

      const becario_mock: Partial<Becario> = {
        id: 11,
        usuario_id: 11,
        horario_semanal: { lun: '10:00-14:00' },
        lugar_practica: {
          id: 1,
          nombre: 'Agencia Central',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.registrarIngreso({
        becario_id: 11,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.dentro_de_horario).toBe(false);
      expect(resultado.registro.minutos_retraso).toBe(20);
      expect(resultado.registro.hora_prevista).toBe('10:00');
      expect(resultado.advertencia).toContain('⚠ Ingreso registrado con retraso de 20 min');
      expect(multa_repo.create).not.toHaveBeenCalled();
    });

    it('debe indicar horario semanal flexible (9h/sem · 36h/mes) si el día actual no tiene apoyo fijo en Prácticas', async () => {
      const becario_mock: Partial<Becario> = {
        id: 12,
        usuario_id: 12,
        horario_semanal: {}, // Vacío sin días asignados
        lugar_practica: {
          id: 1,
          nombre: 'Agencia Central',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.registrarIngreso({
        becario_id: 12,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.dentro_de_horario).toBe(true);
      expect(resultado.registro.minutos_retraso).toBe(0);
      expect(resultado.advertencia).toContain('Horario semanal flexible de prácticas (meta: 9h/sem · 36h/mes)');
    });

    it('debe validar la hora límite 14:30 para Escuela de Líderes', async () => {
      const becario_mock: Partial<Becario> = {
        id: 13,
        usuario_id: 13,
        lugar_practica: {
          id: 1,
          nombre: 'Sede Pastoral',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.registrarIngreso({
        becario_id: 13,
        tipo: TipoAsistencia.ESCUELA_LIDERES,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.hora_prevista).toBe('14:30');
      // La respuesta siempre contendrá el formato institucional según la hora actual
      if (resultado.registro.dentro_de_horario) {
        expect(resultado.advertencia).toBe('✓ Ingreso puntual — dentro del horario (14:30)');
      } else {
        expect(resultado.advertencia).toContain('⚠ Ingreso registrado con retraso');
        expect(resultado.advertencia).toContain('hora prevista 14:30');
      }
    });

    it('debe emitir multa institucional por tramos (Bs 10 de 1 a 10 min) cuando se marca en Escuela de Líderes pasada la tolerancia de 14:35', async () => {
      // Viernes 16 de Octubre de 2026 a las 14:40 (10 minutos pasadas las 14:30)
      jest.setSystemTime(new Date(2026, 9, 16, 14, 40, 0));

      const becario_mock: Partial<Becario> = {
        id: 14,
        usuario_id: 14,
        lugar_practica: {
          id: 1,
          nombre: 'Sede Pastoral',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.registrarIngreso({
        becario_id: 14,
        tipo: TipoAsistencia.ESCUELA_LIDERES,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.dentro_de_horario).toBe(false);
      expect(resultado.registro.minutos_retraso).toBe(10);
      expect(multa_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          becario_id: 14,
          minutos_retraso: 10,
          monto_bs: 10, // Tramo 1 a 10 min = Bs 10
          es_institucional: true,
        }),
      );
      expect(multa_repo.save).toHaveBeenCalled();
    });

    it('NUNCA debe emitir multas para Prácticas incluso en día viernes por la tarde', async () => {
      // Viernes 16 de Octubre de 2026 a las 15:00
      jest.setSystemTime(new Date(2026, 9, 16, 15, 0, 0));

      const becario_mock: Partial<Becario> = {
        id: 15,
        usuario_id: 15,
        horario_semanal: { vie: '14:00-18:00' },
        lugar_practica: {
          id: 1,
          nombre: 'Hospital de Clínicas',
          latitud: -16.500000,
          longitud: -68.150000,
          radio_tolerancia_m: 500,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);
      multa_repo.create.mockClear();
      multa_repo.save.mockClear();

      const resultado = await servicio.registrarIngreso({
        becario_id: 15,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500000,
        longitud: -68.150000,
      });

      expect(resultado.registro.tipo).toBe(TipoAsistencia.PRACTICAS);
      expect(multa_repo.create).not.toHaveBeenCalled();
      expect(multa_repo.save).not.toHaveBeenCalled();
    });

    it('debe eximir de multa los viernes en Escuela de Líderes si el becario cuenta con permiso/justificación aprobada', async () => {
      // Viernes 16 de Octubre de 2026 a las 14:40 (10 min de retraso)
      jest.setSystemTime(new Date(2026, 9, 16, 14, 40, 0));

      const becario_mock: Partial<Becario> = {
        id: 14,
        usuario_id: 14,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);
      multa_repo.create.mockClear();
      multa_repo.save.mockClear();

      // Mock de justificación aprobada para la fecha actual
      const justificacion_aprobada = {
        id: 1,
        becario_id: 14,
        fecha_incidencia: new Date(2026, 9, 16),
        estado: EstadoJustificacion.APROBADA,
      };

      (servicio as any).justificacionRepositorio.find = jest
        .fn()
        .mockResolvedValue([justificacion_aprobada]);

      const resultado = await servicio.registrarIngreso({
        becario_id: 14,
        tipo: TipoAsistencia.ESCUELA_LIDERES,
        latitud: -16.505000,
        longitud: -68.163000,
      });

      expect(resultado.registro.tipo).toBe(TipoAsistencia.ESCUELA_LIDERES);
      expect(multa_repo.create).not.toHaveBeenCalled();
      expect(multa_repo.save).not.toHaveBeenCalled();
    });

    it('debe vincular dinámicamente evento_id al registrar ingreso en Acciones de Servicio', async () => {
      const becario_mock: Partial<Becario> = {
        id: 20,
        usuario_id: 20,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const evento_mock = {
        id: 77,
        titulo: 'Servicio Diaconal en Plaza',
        latitud: -16.510000,
        longitud: -68.160000,
        radio_tolerancia_m: 100,
      };

      (servicio as any).eventoRepositorio.findOne = jest.fn().mockResolvedValue(evento_mock);

      const resultado = await servicio.registrarIngreso({
        becario_id: 20,
        tipo: TipoAsistencia.ACCIONES_SERVICIO,
        latitud: -16.510010,
        longitud: -68.160010,
        evento_id: 77,
      });

      expect(resultado.registro.tipo).toBe(TipoAsistencia.ACCIONES_SERVICIO);
      expect(asistencia_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          evento_id: 77,
        }),
      );
    });
  });

  describe('Flujo de 2 Pasos en Asistencia (Supervisor y Administración)', () => {
    it('debe permitir la revisión del supervisor', async () => {
      const registro = {
        id: 10,
        becario_id: 14,
        estado_aprobacion: EstadoAprobacionAsistencia.PENDIENTE,
      };
      asistencia_repo.findOne.mockResolvedValue(registro);

      const resultado = await servicio.revisarSupervisor(
        10,
        {
          observacion_supervisor: 'Marcación verificada en campo',
          estado: EstadoAprobacionAsistencia.REVISADO_SUPERVISOR,
        },
        3,
      );

      expect(resultado.estado_aprobacion).toBe(EstadoAprobacionAsistencia.REVISADO_SUPERVISOR);
      expect(resultado.revisado_por_supervisor_id).toBe(3);
      expect(resultado.fecha_revision_supervisor).toBeInstanceOf(Date);
      expect(resultado.observacion_supervisor).toBe('Marcación verificada en campo');
    });

    it('debe permitir la aprobación final de administración', async () => {
      const registro = {
        id: 10,
        becario_id: 14,
        estado_aprobacion: EstadoAprobacionAsistencia.REVISADO_SUPERVISOR,
      };
      asistencia_repo.findOne.mockResolvedValue(registro);

      const resultado = await servicio.aprobarAdministracion(
        10,
        {
          observacion_admin: 'Validado oficialmente por Administración Central',
          estado: EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION,
        },
        1,
      );

      expect(resultado.estado_aprobacion).toBe(EstadoAprobacionAsistencia.APROBADO_ADMINISTRACION);
      expect(resultado.aprobado_por_admin_id).toBe(1);
      expect(resultado.fecha_aprobacion_admin).toBeInstanceOf(Date);
      expect(resultado.observacion_admin).toBe('Validado oficialmente por Administración Central');
    });
  });

  describe('Confirmación de Asistencia por Organizador', () => {
    it('debe marcar confirmado_organizador en true al confirmar', async () => {
      const registro_mock: Partial<RegistroAsistencia> = {
        id: 5,
        becario_id: 10,
        confirmado_organizador: false,
      };

      asistencia_repo.findOne.mockResolvedValue(registro_mock);

      const resultado = await servicio.confirmarOrganizador({
        asistencia_id: 5,
        observaciones: 'Asistencia presencial verificada',
      });

      expect(resultado.confirmados).toBe(1);
      expect(registro_mock.confirmado_organizador).toBe(true);
      expect(asistencia_repo.save).toHaveBeenCalled();
    });
  });

  describe('Registro Manual de Asistencia (Contingencia Administrativa)', () => {
    it('debe registrar asistencia manual calculando horas trabajadas y marcando confirmado y dentro de geocerca', async () => {
      const becario_mock = { id: 7, usuario_id: 20 };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      const dto = {
        becario_id: 7,
        tipo: TipoAsistencia.PRACTICAS,
        fecha: '2026-10-18',
        hora_ingreso: '08:30',
        hora_salida: '12:30',
        motivo_contingencia: 'Sin megas en el celular / olvido de marcación',
      };

      const resultado = await servicio.registrarAsistenciaManual(dto);

      expect(becario_repo.findOne).toHaveBeenCalledWith({
        where: [{ id: 7 }, { usuario_id: 7 }],
      });
      expect(asistencia_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          becario_id: 7,
          tipo: TipoAsistencia.PRACTICAS,
          hora_ingreso: '08:30:00',
          hora_salida: '12:30:00',
          horas_trabajadas: 4.0,
          dentro_de_radio: true,
          confirmado_organizador: true,
          es_registro_manual: true,
          motivo_contingencia: 'Sin megas en el celular / olvido de marcación',
        }),
      );
      expect(asistencia_repo.save).toHaveBeenCalled();
      expect(resultado.es_registro_manual).toBe(true);
      expect(resultado.horas_trabajadas).toBe(4.0);
    });

    it('debe asignar motivo de contingencia por defecto si no es provisto', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 8, usuario_id: 21 });

      await servicio.registrarAsistenciaManual({
        becario_id: 8,
        fecha: '2026-10-18',
        hora_ingreso: '09:00',
      });

      expect(asistencia_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          becario_id: 8,
          es_registro_manual: true,
          motivo_contingencia: 'Registro manual administrativo (contingencia sin megas/olvido)',
        }),
      );
    });

    it('debe lanzar NotFoundException si el becario no existe', async () => {
      becario_repo.findOne.mockResolvedValue(null);

      await expect(
        servicio.registrarAsistenciaManual({
          becario_id: 999,
          fecha: '2026-10-18',
          hora_ingreso: '08:00',
        }),
      ).rejects.toThrow('Becario no encontrado');
    });
  });

  describe('Consulta de Asistencias por Usuario/Becario (Evitar 403 Forbidden)', () => {
    it('debe retornar asistencias del becario autenticado filtrando por su ID', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 20 });
      asistencia_repo.find.mockResolvedValue([
        { id: 1, becario_id: 7, tipo: TipoAsistencia.PRACTICAS },
        { id: 2, becario_id: 7, tipo: TipoAsistencia.ESCUELA_LIDERES },
      ]);

      const resultado = await servicio.obtenerPorUsuario(20);
      expect(resultado).toHaveLength(2);
      expect(asistencia_repo.find).toHaveBeenCalledWith({
        where: { becario_id: 7 },
        relations: {
          becario: { usuario: true, supervisor: true, lugar_practica: true, iglesia: true },
        },
        order: { fecha: 'DESC', created_at: 'DESC' },
      });
    });
  });

  describe('Escuela de Líderes 14:30 y Geocerca Rotativa', () => {
    it('debe aplicar multa desde las 14:31 en Escuela de Líderes viernes', async () => {
      jest.setSystemTime(new Date(2026, 9, 16, 14, 31, 0));

      const becario_mock: Partial<Becario> = {
        id: 21,
        usuario_id: 21,
        lugar_practica: {
          id: 1,
          nombre: 'Oficina Central Diaconía IFD - El Alto',
          latitud: -16.500054,
          longitud: -68.173455,
          radio_tolerancia_m: 150,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);

      const res = await servicio.registrarIngreso({
        becario_id: 21,
        tipo: TipoAsistencia.ESCUELA_LIDERES,
        latitud: -16.500054,
        longitud: -68.173455,
      });

      expect(res.registro.minutos_retraso).toBe(1);
      expect(multa_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          becario_id: 21,
          minutos_retraso: 1,
          monto_bs: 10,
        }),
      );
    });

    it('debe validar dentro_de_radio = true con GPS real para becarios en agencias rotativas', async () => {
      const becario_rotativo: Partial<Becario> = {
        id: 17,
        usuario_id: 17,
        lugar_practica: {
          id: 2,
          nombre: 'Agencias / Sucursales Rotativas Diaconía IFD',
          latitud: -16.500054,
          longitud: -68.173455,
          radio_tolerancia_m: 150,
        } as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_rotativo);
      asistencia_repo.findOne.mockResolvedValue(null);

      const res = await servicio.registrarIngreso({
        becario_id: 17,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.5291,
        longitud: -68.0959,
      });

      expect(res.registro.dentro_de_radio).toBe(true);
    });
  });

  describe('Eliminación de registros de asistencia (DELETE /asistencia/:id)', () => {
    it('debe permitir al administrador eliminar un registro y sus multas asociadas', async () => {
      const registro_mock = {
        id: 12,
        becario_id: 2,
        becario: { id: 2, supervisor_id: 4 },
      };
      asistencia_repo.findOne.mockResolvedValue(registro_mock);

      const res = await servicio.eliminar(12, { id: 1, rol: Rol.ADMINISTRADOR } as Usuario);

      expect(asistencia_repo.findOne).toHaveBeenCalledWith({
        where: { id: 12 },
        relations: { becario: true },
      });
      expect(multa_repo.delete).toHaveBeenCalledWith({ asistencia_id: 12 });
      expect(asistencia_repo.remove).toHaveBeenCalledWith(registro_mock);
      expect(res).toEqual({
        mensaje: 'Registro de asistencia eliminado correctamente',
        id: 12,
      });
    });

    it('debe lanzar NotFoundException si el registro de asistencia no existe', async () => {
      asistencia_repo.findOne.mockResolvedValue(null);

      await expect(
        servicio.eliminar(999, { id: 1, rol: Rol.ADMINISTRADOR } as Usuario),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe lanzar BadRequestException para un id fuera de rango int32 sin consultar PostgreSQL', async () => {
      await expect(
        servicio.eliminar(1795543800000, { id: 1, rol: Rol.ADMINISTRADOR } as Usuario),
      ).rejects.toThrow(BadRequestException);

      expect(asistencia_repo.findOne).not.toHaveBeenCalled();
      expect(asistencia_repo.remove).not.toHaveBeenCalled();
    });

    it('debe lanzar ForbiddenException si un supervisor intenta eliminar un registro de un becario no asignado', async () => {
      asistencia_repo.findOne.mockResolvedValue({
        id: 15,
        becario_id: 99,
        becario: { id: 99, supervisor_id: 13 },
      });
      becario_repo.find.mockResolvedValue([
        { id: 2, supervisor_id: 4 },
        { id: 99, supervisor_id: 13 },
      ]);

      await expect(
        servicio.eliminar(15, { id: 4, rol: Rol.SUPERVISOR } as Usuario),
      ).rejects.toThrow(ForbiddenException);
      expect(asistencia_repo.remove).not.toHaveBeenCalled();
    });

    it('debe permitir al supervisor eliminar un registro de su becario asignado', async () => {
      const registro_mock = {
        id: 16,
        becario_id: 2,
        becario: { id: 2, supervisor_id: 4 },
      };
      asistencia_repo.findOne.mockResolvedValue(registro_mock);
      becario_repo.find.mockResolvedValue([
        { id: 2, supervisor_id: 4 },
        { id: 99, supervisor_id: 13 },
      ]);

      const res = await servicio.eliminar(16, { id: 4, rol: Rol.SUPERVISOR } as Usuario);

      expect(asistencia_repo.remove).toHaveBeenCalledWith(registro_mock);
      expect(res.id).toBe(16);
    });
  });

  describe('Filtrado exclusivo de multas para Escuela de Líderes', () => {
    it('obtenerMultas y obtenerMisMultas solo retornan multas de Escuela de Líderes y excluyen Prácticas', async () => {
      const multas_mixtas = [
        {
          id: 1,
          becario_id: 7,
          monto_bs: 20,
          motivo: 'Retraso de 15 min en Escuela de Líderes',
          asistencia: { id: 100, tipo: TipoAsistencia.ESCUELA_LIDERES },
        },
        {
          id: 2,
          becario_id: 7,
          monto_bs: 20,
          motivo: 'Retraso de 15 min en Prácticas',
          asistencia: { id: 101, tipo: TipoAsistencia.PRACTICAS },
        },
        {
          id: 3,
          becario_id: 7,
          monto_bs: 15,
          motivo: 'Retraso en Prácticas sin relación',
          asistencia: null,
        },
      ];

      multa_repo.find.mockResolvedValue(multas_mixtas);
      const todas = await servicio.obtenerMultas();
      expect(todas).toHaveLength(1);
      expect(todas[0].id).toBe(1);

      becario_repo.findOne.mockResolvedValue({ id: 7, usuario_id: 20 });
      const mis_multas = await servicio.obtenerMisMultas(20);
      expect(mis_multas).toHaveLength(1);
      expect(mis_multas[0].id).toBe(1);
    });
  });

  describe('Gestión 2026 completa (Diciembre 2026 y zona horaria Bolivia)', () => {
    it('incluye 2026-12 y Diciembre 2026 en PERIODOS_GESTION_2026 y NOMBRES_MESES_GESTION', () => {
      expect(PERIODOS_GESTION_2026).toContain('2026-12');
      expect(NOMBRES_MESES_GESTION['2026-12']).toBe('Diciembre 2026');
    });

    it('calcula mes_actual en America/La_Paz incluso en borde de corte día 25 y UTC', async () => {
      jest.setSystemTime(new Date('2026-11-25T02:00:00.000Z')); // 2026-11-24 22:00 en La Paz -> Noviembre 2026
      becario_repo.find.mockResolvedValue([
        {
          id: 7,
          usuario_id: 20,
          carrera: 'Sistemas',
          usuario: { nombre: 'Becario Prueba' },
          registros_asistencia: [
            { id: 1, fecha: '2026-11-24', tipo: TipoAsistencia.PRACTICAS, horas_trabajadas: 4 },
            { id: 2, fecha: '2026-11-25', tipo: TipoAsistencia.PRACTICAS, horas_trabajadas: 6 },
          ],
        },
      ]);

      const nov_bo = await servicio.obtenerHorasMensuales();
      expect(nov_bo[0].mes_actual).toBe('2026-11');
      expect(nov_bo[0].horas_mes_actual).toBe(4);
      expect(nov_bo[0].horas_mes_actual_hms).toBe('04:00:00');

      jest.setSystemTime(new Date('2026-11-25T12:00:00.000Z')); // 2026-11-25 08:00 en La Paz -> Diciembre 2026
      const dic_bo = await servicio.obtenerHorasMensuales();
      expect(dic_bo[0].mes_actual).toBe('2026-12');
      expect(dic_bo[0].horas_mes_actual).toBe(6);
      expect(dic_bo[0].horas_mes_actual_hms).toBe('06:00:00');
      expect(dic_bo[0].dias_asistidos).toBe(1);
      expect(dic_bo[0].jornadas).toHaveLength(1);
      expect(dic_bo[0].jornadas[0].fecha).toBe('2026-11-25');
    });

    it('retorna ci, sede, jornadas reales y multas de Escuela de Líderes filtradas por mes en obtenerHorasMensuales', async () => {
      becario_repo.find.mockResolvedValue([
        {
          id: 20,
          usuario_id: 40,
          ci: '12604724',
          carrera: 'Contaduría Pública',
          usuario: { nombre: 'Joselin Wara Huanca Paucara' },
          lugar_practica: { nombre: 'Oficina Central Bloque A' },
          registros_asistencia: [
            {
              id: 65,
              fecha: '2026-11-27',
              hora_ingreso: '14:35:00',
              hora_salida: '17:30:00',
              tipo: TipoAsistencia.ESCUELA_LIDERES,
              horas_trabajadas: 2.92,
              minutos_retraso: 5,
            },
          ],
        },
      ]);
      multa_repo.find = jest.fn().mockResolvedValue([
        {
          id: 1,
          becario_id: 20,
          minutos_retraso: 5,
          monto_bs: 10,
          motivo: 'Retraso de 5 min en Escuela de Líderes',
          fecha_aplicacion: new Date('2026-11-27T22:35:19.000Z'),
          asistencia: { fecha: '2026-11-27', tipo: TipoAsistencia.ESCUELA_LIDERES },
        },
      ]);

      const dic = await servicio.obtenerHorasMensuales(undefined, undefined, '2026-12');
      expect(dic[0].ci).toBe('12604724');
      expect(dic[0].sede).toBe('Oficina Central Bloque A');
      expect(dic[0].dias_asistidos).toBe(1);
      expect(dic[0].multas_acumuladas_bs).toBe(10);
      expect(dic[0].tardanzas_viernes).toBe(1);
      expect(dic[0].jornadas).toHaveLength(1);
      expect(dic[0].jornadas[0].hora_ingreso).toBe('14:35:00');

      const ene = await servicio.obtenerHorasMensuales(undefined, undefined, '2027-01');
      expect(ene[0].horas_mes_actual).toBe(0);
      expect(ene[0].dias_asistidos).toBe(0);
      expect(ene[0].multas_acumuladas_bs).toBe(0);
      expect(ene[0].jornadas).toHaveLength(0);
    });

    it('genera dinámicamente periodos desde 2026-11 (sin meses vacíos anteriores) hasta 2027-01+ con corte oficial día 25 (ciclo 25..24)', async () => {
      // Día 24/12/2026: ciclo activo sigue siendo 2026-12 pero pre-incluye 2027-01 sin meses vacíos anteriores a noviembre
      const periodos_24_dic = generarPeriodosGestion(new Date('2026-12-24T14:00:00.000Z'));
      expect(periodos_24_dic[0]).toBe('2026-11');
      expect(periodos_24_dic).not.toContain('2026-10');
      expect(periodos_24_dic).toContain('2026-12');
      expect(periodos_24_dic).toContain('2027-01');

      // Día 25/12/2026: arranca Enero 2027 (2027-01) conservando 2026-11..2026-12
      const periodos_25_dic = generarPeriodosGestion(new Date('2026-12-25T14:00:00.000Z'));
      expect(periodos_25_dic).toContain('2026-11');
      expect(periodos_25_dic).not.toContain('2026-10');
      expect(periodos_25_dic).toContain('2026-12');
      expect(periodos_25_dic[periodos_25_dic.length - 1]).toBe('2027-01');

      // Futuro 2027: 25/02/2027 -> genera hasta 2027-03 dinámicamente
      const periodos_2027 = generarPeriodosGestion(new Date('2027-02-25T14:00:00.000Z'));
      expect(periodos_2027).toContain('2027-01');
      expect(periodos_2027).toContain('2027-02');
      expect(periodos_2027[periodos_2027.length - 1]).toBe('2027-03');

      // Extracto mensual separa 2026-12-24 (Diciembre 2026, 25..24) de 2026-12-25 (Enero 2027, 25..24)
      jest.setSystemTime(new Date('2026-12-25T14:00:00.000Z'));
      becario_repo.findOne.mockResolvedValue({
        id: 7,
        usuario_id: 20,
        lugar_practica: { nombre: 'Oficina Central' },
      });
      asistencia_repo.find.mockResolvedValue([
        {
          id: 11,
          becario_id: 7,
          fecha: '2026-12-24',
          tipo: TipoAsistencia.PRACTICAS,
          hora_ingreso: '08:00:00',
          hora_salida: '12:00:00',
          horas_trabajadas: 4,
        },
        {
          id: 12,
          becario_id: 7,
          fecha: '2026-12-25',
          tipo: TipoAsistencia.PRACTICAS,
          hora_ingreso: '08:00:00',
          hora_salida: '13:00:00',
          horas_trabajadas: 5,
        },
      ]);

      const resp = await servicio.obtenerExtractoMensual(7);
      const ext_dic = resp.extractos.find((e) => e.periodo === '2026-12');
      const ext_ene27 = resp.extractos.find((e) => e.periodo === '2027-01');

      expect(ext_dic?.fecha_inicio_corte).toBe('2026-11-25');
      expect(ext_dic?.fecha_fin_corte).toBe('2026-12-24');
      expect(ext_dic?.horas_acumuladas).toBe(4);

      expect(ext_ene27?.mes_nombre).toBe('Enero 2027');
      expect(ext_ene27?.fecha_inicio_corte).toBe('2026-12-25');
      expect(ext_ene27?.fecha_fin_corte).toBe('2027-01-24');
      expect(ext_ene27?.horas_acumuladas).toBe(5);
      expect(ext_ene27?.estado_meta).toBe('en_progreso');
    });

    it('genera extracto de Diciembre 2026 y marca estado_meta dinámico según ciclo actual', async () => {
      jest.setSystemTime(new Date('2026-12-10T14:00:00.000Z'));
      becario_repo.findOne.mockResolvedValue({
        id: 7,
        usuario_id: 20,
        lugar_practica: { nombre: 'Oficina Central' },
      });
      asistencia_repo.find.mockResolvedValue([
        {
          id: 1,
          becario_id: 7,
          fecha: '2026-11-10',
          tipo: TipoAsistencia.PRACTICAS,
          hora_ingreso: '08:00:00',
          hora_salida: '12:00:00',
          horas_trabajadas: 4,
        },
        {
          id: 2,
          becario_id: 7,
          fecha: '2026-12-04',
          tipo: TipoAsistencia.PRACTICAS,
          hora_ingreso: '08:00:00',
          hora_salida: '12:00:00',
          horas_trabajadas: 4,
        },
      ]);

      const resp = await servicio.obtenerExtractoMensual(7);
      const ext_dic = resp.extractos.find((e) => e.periodo === '2026-12');
      const ext_nov = resp.extractos.find((e) => e.periodo === '2026-11');

      expect(ext_dic).toBeDefined();
      expect(ext_dic?.mes_nombre).toBe('Diciembre 2026');
      expect(ext_dic?.estado_meta).toBe('en_progreso');
      expect(ext_nov?.estado_meta).toBe('en_riesgo');
    });
  });

  describe('Enriquecimiento de tipo_actividad, sede y multa en listado de asistencias', () => {
    it('enriquece registros de Escuela de Líderes con tipo_actividad, sede_nombre, es_viernes y monto_multa_bs', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 10, usuario_id: 10 });
      asistencia_repo.find.mockResolvedValue([
        {
          id: 68,
          becario_id: 10,
          tipo: TipoAsistencia.ESCUELA_LIDERES,
          fecha: '2026-11-27',
          hora_ingreso: '14:45:02',
          hora_salida: null,
          minutos_retraso: 15,
          bloque: null,
          estado_aprobacion: EstadoAprobacionAsistencia.PENDIENTE,
          becario: {
            id: 10,
            lugar_practica: { nombre: 'Oficina Central Diaconía IFD - El Alto' },
          },
        },
      ]);
      multa_repo.find.mockResolvedValue([
        { id: 4, asistencia_id: 68, monto_bs: 20, minutos_retraso: 15 },
      ]);

      const resultado = await servicio.obtenerPorUsuario(10);
      const reg = resultado[0] as unknown as Record<string, unknown>;

      expect(reg.tipo_actividad).toBe('escuela_lideres');
      expect(reg.sede_nombre).toBe('Escuela de Líderes Diaconales');
      expect(reg.es_viernes).toBe(true);
      expect(reg.monto_multa_bs).toBe(20);
      expect(reg.horas_trabajadas_hms).toBe('00:00:00');
    });

    it('debe soportar horario de apoyo en Sábado (dia_semana === 6) y horario vacío sin falsos retrasos', async () => {
      // Sábado 28 de noviembre de 2026 a las 08:25 hora Bolivia (UTC-4 -> 12:25Z) — puntual
      jest.useFakeTimers().setSystemTime(new Date('2026-11-28T12:25:00.000Z'));

      becario_repo.findOne.mockResolvedValue({
        id: 20,
        usuario_id: 20,
        horario_semanal: { sabado: '08:30 - 10:00' },
        lugar_practica: {
          id: 1,
          nombre: 'Oficina Central Diaconía IFD - El Alto',
          latitud: -16.500054,
          longitud: -68.173455,
          radio_tolerancia_m: 100,
        },
      });
      asistencia_repo.findOne.mockResolvedValue(null);

      const res_sabado = await servicio.registrarIngreso({
        becario_id: 20,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500054,
        longitud: -68.173455,
      });

      expect(res_sabado.registro.dentro_de_horario).toBe(true);
      expect(res_sabado.registro.minutos_retraso).toBe(0);
      expect(res_sabado.registro.hora_prevista).toBe('08:30');

      // Sábado 28 de noviembre de 2026 a las 08:35 hora Bolivia (UTC-4 -> 12:35Z) — 5 min de retraso sin multa
      jest.setSystemTime(new Date('2026-11-28T12:35:00.000Z'));
      const res_sabado_tarde = await servicio.registrarIngreso({
        becario_id: 20,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500054,
        longitud: -68.173455,
      });
      expect(res_sabado_tarde.registro.dentro_de_horario).toBe(false);
      expect(res_sabado_tarde.registro.minutos_retraso).toBe(5);
      expect(res_sabado_tarde.registro.hora_prevista).toBe('08:30');
      expect(multa_repo.create).not.toHaveBeenCalled();

      // Becario sin horario asignado ({})
      becario_repo.findOne.mockResolvedValue({
        id: 17,
        usuario_id: 17,
        horario_semanal: {},
        lugar_practica: {
          id: 1,
          nombre: 'Oficina Central Diaconía IFD - El Alto',
          latitud: -16.500054,
          longitud: -68.173455,
          radio_tolerancia_m: 100,
        },
      });

      const res_sin_horario = await servicio.registrarIngreso({
        becario_id: 17,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.500054,
        longitud: -68.173455,
      });

      expect(res_sin_horario.registro.dentro_de_horario).toBe(true);
      expect(res_sin_horario.registro.minutos_retraso).toBe(0);
      expect(res_sin_horario.registro.hora_prevista).toBeNull();
    });
  });

  describe('Paginación histórica y filtros de fecha en asistencias', () => {
    function crearQueryBuilderMock(registros_pagina: any[], resumen_crudo: Record<string, number>) {
      const qb_resumen = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        setParameter: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue(resumen_crudo),
      };
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        clone: jest.fn().mockReturnValue(qb_resumen),
        getMany: jest.fn().mockResolvedValue(registros_pagina),
      };
      return { qb, qb_resumen };
    }

    it('debe paginar registros históricos sin tope artificial de 100 y devolver resumen real', async () => {
      const registros_pagina_3 = [
        {
          id: 41,
          becario_id: 2,
          tipo: TipoAsistencia.PRACTICAS,
          fecha: '2026-10-15',
          hora_ingreso: '08:00:00',
          hora_salida: '12:00:00',
          dentro_de_radio: true,
          dentro_de_horario: true,
        },
      ];
      const { qb } = crearQueryBuilderMock(registros_pagina_3, {
        total_registros: 245,
        dentro_geocerca: 230,
        alertas_geocerca: 12,
        jornadas_activas: 3,
      });
      asistencia_repo.createQueryBuilder = jest.fn().mockReturnValue(qb);

      const resultado = await servicio.obtenerPaginado({
        pagina: 3,
        limite: 50,
        fecha_inicio: '2026-03-01',
        fecha_fin: '2026-11-30',
        busqueda: '2026-10',
      });

      expect(qb.skip).toHaveBeenCalledWith(100);
      expect(qb.take).toHaveBeenCalledWith(50);
      expect(qb.andWhere).toHaveBeenCalledWith('asistencia.fecha >= :inicio', {
        inicio: '2026-03-01',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('asistencia.fecha <= :fin', {
        fin: '2026-11-30',
      });
      expect(resultado.total).toBe(245);
      expect(resultado.pagina).toBe(3);
      expect(resultado.limite).toBe(50);
      expect(resultado.total_paginas).toBe(5);
      expect(resultado.tiene_mas).toBe(true);
      expect(resultado.resumen).toEqual({
        total_registros: 245,
        dentro_geocerca: 230,
        alertas_geocerca: 12,
        jornadas_activas: 3,
      });
      expect(resultado.registros).toHaveLength(1);
    });

    it('debe soportar pagina y desplazamiento en obtenerTodos manteniendo compatibilidad de arreglo', async () => {
      const { qb } = crearQueryBuilderMock([{ id: 10, becario_id: 1, fecha: '2026-09-20' }], {
        total_registros: 1,
      });
      asistencia_repo.createQueryBuilder = jest.fn().mockReturnValue(qb);

      const lista = await servicio.obtenerTodos({
        pagina: 2,
        limite: 50,
        fecha_inicio: '2026-09-01',
        fecha_fin: '2026-09-30',
      });

      expect(qb.skip).toHaveBeenCalledWith(50);
      expect(qb.take).toHaveBeenCalledWith(50);
      expect(Array.isArray(lista)).toBe(true);
      expect(lista).toHaveLength(1);
    });
  });

  describe('Fórmula unificada de geocerca (RADIO_MINIMO_OPERATIVO_M=80, MARGEN_GPS_MAXIMO_M=50)', () => {
    it('expone constantes y calcula radio_efectivo = max(radio, 80) + min(precision, 50)', () => {
      expect(RADIO_MINIMO_OPERATIVO_M).toBe(80);
      expect(MARGEN_GPS_MAXIMO_M).toBe(50);

      expect(calcularRadioEfectivoGeocerca(60, 45)).toEqual({
        radio_base_m: 80,
        margen_gps_m: 45,
        radio_efectivo_m: 125,
      });

      expect(calcularRadioEfectivoGeocerca(50, 90)).toEqual({
        radio_base_m: 80,
        margen_gps_m: 50,
        radio_efectivo_m: 130,
      });

      expect(calcularRadioEfectivoGeocerca(150, 30)).toEqual({
        radio_base_m: 150,
        margen_gps_m: 30,
        radio_efectivo_m: 180,
      });
    });

    it('acepta ingreso a ~125 m con precisión GPS de 45 m en agencia de 60 m y rechaza a ~460 m', async () => {
      const agencia_villa_bolivar: Partial<LugarPractica> = {
        id: 10,
        nombre: 'AGENCIA VILLA BOLIVAR',
        latitud: -16.500000,
        longitud: -68.150000,
        radio_tolerancia_m: 60,
      };
      const becario_mock: Partial<Becario> = {
        id: 30,
        usuario_id: 30,
        lugar_practica_id: 10,
        lugar_practica: agencia_villa_bolivar as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);
      lugar_repo.findOne.mockResolvedValue(agencia_villa_bolivar);
      lugar_repo.find.mockResolvedValue([agencia_villa_bolivar]);

      // ~124.5 m al norte (redondea a 125 m) con precision=45 => radio_efectivo=125 m => aceptado
      const res_aceptado = await servicio.registrarIngreso({
        becario_id: 30,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.498880,
        longitud: -68.150000,
        precision: 45,
        lugar_practica_id: 10,
      });

      expect(res_aceptado.registro.dentro_de_radio).toBe(true);
      expect(res_aceptado.registro.lugar_practica_id).toBe(10);
      expect(res_aceptado.radio_efectivo_m).toBe(125);
      expect(res_aceptado.distancia_metros).toBe(125);
      expect(res_aceptado.sede_validada?.id).toBe(10);

      // ~460 m al norte con precision=45 => radio_efectivo=125 m => rechazado (dentro_de_radio=false)
      const res_rechazado = await servicio.registrarIngreso({
        becario_id: 30,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.495863,
        longitud: -68.150000,
        precision: 45,
        lugar_practica_id: 10,
      });

      expect(res_rechazado.registro.dentro_de_radio).toBe(false);
      expect(res_rechazado.radio_efectivo_m).toBe(125);
      expect(res_rechazado.distancia_metros).toBeGreaterThanOrEqual(458);
      expect(res_rechazado.distancia_metros).toBeLessThanOrEqual(462);
    });

    it('usa autodetección como respaldo si la sede enviada queda fuera pero está físicamente dentro de otra agencia activa', async () => {
      const agencia_central: Partial<LugarPractica> = {
        id: 1,
        nombre: 'Oficina Central',
        latitud: -16.500054,
        longitud: -68.173455,
        radio_tolerancia_m: 50,
      };
      const agencia_obrajes: Partial<LugarPractica> = {
        id: 13,
        nombre: 'AGENCIA OBRAJES',
        latitud: -16.528000,
        longitud: -68.105000,
        radio_tolerancia_m: 60,
      };
      const becario_mock: Partial<Becario> = {
        id: 31,
        usuario_id: 31,
        lugar_practica_id: 1,
        lugar_practica: agencia_central as LugarPractica,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(null);
      lugar_repo.findOne.mockResolvedValue(agencia_central);
      lugar_repo.find.mockResolvedValue([agencia_central, agencia_obrajes]);

      // Ubicación a ~91 m de Obrajes con precisión 25 m (radio_efectivo = 80 + 25 = 105 m)
      const res = await servicio.registrarIngreso({
        becario_id: 31,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.527180,
        longitud: -68.105000,
        precision: 25,
        lugar_practica_id: 1,
      });

      expect(res.registro.dentro_de_radio).toBe(true);
      expect(res.registro.lugar_practica_id).toBe(13);
      expect(res.sede_validada?.id).toBe(13);
      expect(res.sede_validada?.nombre).toBe('AGENCIA OBRAJES');
      expect(res.radio_efectivo_m).toBe(105);
    });

    it('evalúa geocerca con la fórmula unificada en registrarSalida() y devuelve distancia_metros, radio_efectivo_m y sede_validada', async () => {
      const agencia_obrajes: Partial<LugarPractica> = {
        id: 13,
        nombre: 'AGENCIA OBRAJES',
        latitud: -16.528000,
        longitud: -68.105000,
        radio_tolerancia_m: 60,
      };
      const becario_mock: Partial<Becario> = {
        id: 32,
        usuario_id: 32,
        lugar_practica_id: 13,
        lugar_practica: agencia_obrajes as LugarPractica,
      };
      const registro_abierto: Partial<RegistroAsistencia> = {
        id: 500,
        becario_id: 32,
        tipo: TipoAsistencia.PRACTICAS,
        hora_ingreso: '08:00:00',
        hora_salida: null as any,
        lugar_practica_id: 13,
      };

      becario_repo.findOne.mockResolvedValue(becario_mock);
      asistencia_repo.findOne.mockResolvedValue(registro_abierto);
      lugar_repo.findOne.mockResolvedValue(agencia_obrajes);
      lugar_repo.find.mockResolvedValue([agencia_obrajes]);

      const res_salida = await servicio.registrarSalida({
        becario_id: 32,
        tipo: TipoAsistencia.PRACTICAS,
        latitud: -16.527180,
        longitud: -68.105000,
        precision: 30,
        lugar_practica_id: 13,
      });

      expect(res_salida.dentro_de_radio_salida).toBe(true);
      expect(res_salida.radio_efectivo_m).toBe(110);
      expect(res_salida.distancia_metros).toBeLessThanOrEqual(110);
      expect(res_salida.sede_validada?.id).toBe(13);
      expect(res_salida.mensaje).toBe('Salida registrada correctamente');
    });
  });
});
