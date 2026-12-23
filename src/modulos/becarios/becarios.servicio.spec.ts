import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BecariosServicio } from './becarios.servicio';
import { Becario } from './entidades/becario.entidad';
import { AsignacionPractica } from './entidades/asignacion-practica.entidad';
import { LugarPractica } from '../lugares-practica/entidades/lugar-practica.entidad';
import { Usuario, Rol, EstadoUsuario } from '../usuarios/entidades/usuario.entidad';
import { ExcepcionBumand } from '../../nucleo/errores/excepcion-bumand';
import { CODIGOS_ERROR } from '../../nucleo/errores/codigos-error.constante';

describe('BecariosServicio', () => {
  let servicio: BecariosServicio;
  let becario_repo: any;
  let usuario_repo: any;
  let lugar_practica_repo: any;
  let asignacion_practica_repo: any;

  beforeEach(async () => {
    becario_repo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
      update: jest.fn().mockResolvedValue({}),
    };

    usuario_repo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 1 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
    };

    lugar_practica_repo = {
      findOne: jest.fn(),
      find: jest.fn(),
    };

    asignacion_practica_repo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation((d) => ({ ...d, id: 100 })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ ...d })),
    };

    const modulo: TestingModule = await Test.createTestingModule({
      providers: [
        BecariosServicio,
        { provide: getRepositoryToken(Becario), useValue: becario_repo },
        { provide: getRepositoryToken(Usuario), useValue: usuario_repo },
        { provide: getRepositoryToken(LugarPractica), useValue: lugar_practica_repo },
        { provide: getRepositoryToken(AsignacionPractica), useValue: asignacion_practica_repo },
      ],
    }).compile();

    servicio = modulo.get<BecariosServicio>(BecariosServicio);
  });

  describe('Asignación de Supervisor', () => {
    it('debe rechazar la asignación si el supervisor no existe o no tiene rol adecuado', async () => {
      usuario_repo.findOne.mockResolvedValue(null);

      await expect(servicio.asignarSupervisor(1, 99)).rejects.toThrow(BadRequestException);
    });

    it('debe asignar supervisor correctamente si es SUPERVISOR y está ACTIVO', async () => {
      const supervisor_mock: Partial<Usuario> = {
        id: 2,
        rol: Rol.SUPERVISOR,
        estado: EstadoUsuario.ACTIVO,
      };
      const becario_mock: Partial<Becario> = {
        id: 1,
        usuario_id: 10,
        supervisor_id: null,
      };

      usuario_repo.findOne.mockResolvedValue(supervisor_mock);
      becario_repo.findOne.mockResolvedValue(becario_mock);

      const resultado = await servicio.asignarSupervisor(1, 2);

      expect(resultado.supervisor_id).toBe(2);
      expect(becario_repo.save).toHaveBeenCalled();
    });
  });

  describe('Protección de campos y RBAC en actualización', () => {
    it('debe rechazar con ERR-AUTORIZACION-0001 si un BECARIO intenta modificar universidad', async () => {
      const becario_mock: Partial<Becario> = {
        id: 5,
        usuario_id: 10,
        universidad: 'UMSA',
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      try {
        await servicio.actualizar(
          5,
          { universidad: 'UCB' },
          Rol.BECARIO,
          10,
        );
        fail('Debería haber lanzado ExcepcionBumand');
      } catch (error) {
        expect(error).toBeInstanceOf(ExcepcionBumand);
        expect((error as ExcepcionBumand).codigo_error).toBe(CODIGOS_ERROR.ERR_AUTORIZACION_0001);
      }
    });

    it('debe rechazar con ERR-AUTORIZACION-0001 si un BECARIO intenta modificar supervisor_id o lugar_practica_id', async () => {
      const becario_mock: Partial<Becario> = {
        id: 5,
        usuario_id: 10,
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      await expect(
        servicio.actualizar(5, { supervisor_id: 2 }, Rol.BECARIO, 10),
      ).rejects.toThrow(ExcepcionBumand);
    });

    it('debe permitir que un ADMINISTRADOR modifique campos protegidos', async () => {
      const becario_mock: Partial<Becario> = {
        id: 5,
        usuario_id: 10,
        universidad: 'UMSA',
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      const actualizado = await servicio.actualizar(
        5,
        { universidad: 'UPB' },
        Rol.ADMINISTRADOR,
        1,
      );

      expect(actualizado.universidad).toBe('UPB');
      expect(becario_repo.save).toHaveBeenCalled();
    });

    it('debe rechazar si un becario intenta modificar el registro de otro becario', async () => {
      const becario_mock: Partial<Becario> = {
        id: 5,
        usuario_id: 10,
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      await expect(
        servicio.actualizar(5, { telefono: '77788899' }, Rol.BECARIO, 99),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Confirmación y validación de datos', () => {
    it('debe registrar orden de confirmación de datos mensual', async () => {
      const res = await servicio.ordenConfirmacionDatos(true);

      expect(res.confirmacion_datos_requerida).toBe(true);
      expect(res.mensaje).toContain('activada');
      expect(becario_repo.update).toHaveBeenCalled();
    });

    it('debe validar datos de un becario por parte del administrador', async () => {
      const becario_mock: Partial<Becario> = {
        id: 1,
        datos_validados: false,
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      const res = await servicio.validarDatos(1);
      expect(res.datos_validados).toBe(true);
      expect(becario_repo.save).toHaveBeenCalled();
    });

    it('debe confirmar datos propios del becario', async () => {
      const becario_mock: Partial<Becario> = {
        id: 1,
        usuario_id: 15,
        datos_confirmados: false,
      };
      becario_repo.findOne.mockResolvedValue(becario_mock);

      const res = await servicio.confirmarDatosPropios(15);
      expect(res.becario.datos_confirmados).toBe(true);
      expect(res.becario.fecha_ultima_confirmacion).toBeDefined();
      expect(becario_repo.save).toHaveBeenCalled();
    });
  });

  describe('Creación de becario (Pre-nómina y auto-registro)', () => {
    it('debe registrar un becario en pre-nómina sin credenciales (usuario_id null)', async () => {
      becario_repo.findOne.mockResolvedValue(null);

      const resultado = await servicio.crear({
        ci: '9107373',
        nombre: 'Adai Belen Huayta',
        carrera: 'Ingeniería de Sistemas',
        universidad: 'UMSA',
      });

      expect(resultado.ci).toBe('9107373');
      expect(resultado.usuario_id).toBeNull();
      expect(usuario_repo.create).not.toHaveBeenCalled();
      expect(becario_repo.save).toHaveBeenCalled();
    });

    it('debe rechazar la creación si el C.I. ya está registrado', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 1, ci: '9107373' });

      await expect(
        servicio.crear({
          ci: '9107373',
          nombre: 'Adai Belen Huayta',
          carrera: 'Ingeniería de Sistemas',
          universidad: 'UMSA',
        }),
      ).rejects.toThrow('Ya existe un becario registrado con el C.I. 9107373');
    });
  });

  describe('Sincronización de sede (lugar_practica_id) y asignaciones_practica', () => {
    it('debe validar existencia de lugar_practica_id en actualizar(), sincronizar asignaciones_practica y devolver la nueva sede recargada', async () => {
      const nueva_sede: Partial<LugarPractica> = {
        id: 10,
        nombre: 'AGENCIA DIACONIA VILLA BOLIVAR',
        direccion: 'Zona Villa Bolívar',
        latitud: -16.512345,
        longitud: -68.165432,
        radio_tolerancia_m: 60,
        bloques: ['["Caja y Atención"]'] as unknown as string[],
      };

      const becario_actual: Partial<Becario> = {
        id: 5,
        usuario_id: 20,
        nombre: 'José Marcos Suñagua',
        lugar_practica_id: 1,
        lugar_practica: { id: 1, nombre: 'Oficina Central' } as LugarPractica,
      };

      const becario_recargado: Partial<Becario> = {
        ...becario_actual,
        lugar_practica_id: 10,
        lugar_practica: nueva_sede as LugarPractica,
      };

      const asignacion_vigente: Partial<AsignacionPractica> = {
        id: 50,
        becario_id: 5,
        lugar_practica_id: 1,
        area_departamento: 'Oficina Central',
        estado: 'vigente',
      };

      becario_repo.findOne
        .mockResolvedValueOnce(becario_actual)
        .mockResolvedValueOnce(becario_recargado);
      lugar_practica_repo.findOne.mockResolvedValue(nueva_sede);
      asignacion_practica_repo.find.mockResolvedValue([asignacion_vigente]);

      const resultado = await servicio.actualizar(
        5,
        { lugar_practica_id: 10 },
        Rol.ADMINISTRADOR,
        1,
      );

      expect(lugar_practica_repo.findOne).toHaveBeenCalledWith({ where: { id: 10 } });
      expect(becario_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 5,
          lugar_practica_id: 10,
        }),
      );
      expect(asignacion_practica_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 50,
          becario_id: 5,
          lugar_practica_id: 10,
          area_departamento: 'Caja y Atención',
        }),
      );
      expect(resultado.lugar_practica_id).toBe(10);
      expect(resultado.lugar_practica?.id).toBe(10);
      expect(resultado.lugar_practica?.nombre).toBe('AGENCIA DIACONIA VILLA BOLIVAR');
      expect(resultado.lugar_practica?.bloques).toEqual(['Caja y Atención']);
    });

    it('debe lanzar BadRequestException si lugar_practica_id no existe al actualizar o crear', async () => {
      becario_repo.findOne.mockResolvedValue({ id: 5, usuario_id: 20 });
      lugar_practica_repo.findOne.mockResolvedValue(null);

      await expect(
        servicio.actualizar(5, { lugar_practica_id: 999 }, Rol.ADMINISTRADOR, 1),
      ).rejects.toThrow(BadRequestException);

      becario_repo.findOne.mockResolvedValue(null);
      await expect(
        servicio.crear({
          ci: '1234567',
          nombre: 'Becario Prueba',
          carrera: 'Sistemas',
          universidad: 'UMSA',
          lugar_practica_id: 999,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe permitir actualizar sede aunque el becario no tenga registros previos en asignaciones_practica', async () => {
      const nueva_sede: Partial<LugarPractica> = {
        id: 13,
        nombre: 'AGENCIA OBRAJES',
        latitud: -16.528,
        longitud: -68.105,
        radio_tolerancia_m: 60,
        bloques: ['Planta Baja'],
      };

      const becario_actual: Partial<Becario> = {
        id: 8,
        usuario_id: 28,
        lugar_practica_id: 1,
      };

      becario_repo.findOne
        .mockResolvedValueOnce(becario_actual)
        .mockResolvedValueOnce({ ...becario_actual, lugar_practica_id: 13, lugar_practica: nueva_sede });
      lugar_practica_repo.findOne.mockResolvedValue(nueva_sede);
      asignacion_practica_repo.find.mockResolvedValue([]);

      const resultado = await servicio.actualizar(
        8,
        { lugar_practica_id: 13 },
        Rol.ADMINISTRADOR,
        1,
      );

      expect(asignacion_practica_repo.save).not.toHaveBeenCalled();
      expect(resultado.lugar_practica?.id).toBe(13);
    });

    it('debe validar y sincronizar sede en guardarHorarios() cuando se envía lugar_practica_id', async () => {
      const nueva_sede: Partial<LugarPractica> = {
        id: 4,
        nombre: 'AGENCIA TUMUSLA',
        latitud: -16.496233,
        longitud: -68.141061,
        radio_tolerancia_m: 80,
        bloques: ['Plataforma'],
      };
      const asignacion_vigente: Partial<AsignacionPractica> = {
        id: 61,
        becario_id: 9,
        lugar_practica_id: 1,
        estado: 'vigente',
      };

      becario_repo.findOne.mockResolvedValue({ id: 9, lugar_practica_id: 1 });
      lugar_practica_repo.findOne.mockResolvedValue(nueva_sede);
      asignacion_practica_repo.find.mockResolvedValue([asignacion_vigente]);

      await servicio.guardarHorarios(9, {
        lugar_practica_id: 4,
        dias: [{ dia_semana: 1, hora_inicio: '08:00', hora_fin: '12:00' }],
      });

      expect(lugar_practica_repo.findOne).toHaveBeenCalledWith({ where: { id: 4 } });
      expect(asignacion_practica_repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 61,
          lugar_practica_id: 4,
          area_departamento: 'Plataforma',
        }),
      );
    });
  });
});
