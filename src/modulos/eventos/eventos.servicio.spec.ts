import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, ConflictException, BadRequestException, ValidationPipe } from '@nestjs/common';
import { EventosServicio } from './eventos.servicio';
import { Evento, TipoEvento, EstadoEvento } from './entidades/evento.entidad';
import { AsistenciaEvento, EstadoAsistenciaEvento } from './entidades/asistencia-evento.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { CrearEventoDto } from './dtos/crear-evento.dto';

describe('EventosServicio', () => {
  let servicio: EventosServicio;
  let evento_repo: any;
  let asistencia_repo: any;
  let becario_repo: any;

  beforeEach(async () => {
    evento_repo = {
      create: jest.fn().mockImplementation((datos) => ({ ...datos, id: 1 })),
      save: jest.fn().mockImplementation((datos) => Promise.resolve({ ...datos, id: datos.id || 1 })),
      find: jest.fn(),
      findOne: jest.fn(),
    };

    asistencia_repo = {
      create: jest.fn().mockImplementation((datos) => ({ ...datos, id: 10 })),
      save: jest.fn().mockImplementation((datos) => Promise.resolve({ ...datos, id: datos.id || 10 })),
      find: jest.fn(),
      findOne: jest.fn(),
    };

    becario_repo = {
      findOne: jest.fn(),
    };

    const modulo: TestingModule = await Test.createTestingModule({
      providers: [
        EventosServicio,
        { provide: getRepositoryToken(Evento), useValue: evento_repo },
        { provide: getRepositoryToken(AsistenciaEvento), useValue: asistencia_repo },
        { provide: getRepositoryToken(Becario), useValue: becario_repo },
      ],
    }).compile();

    servicio = modulo.get<EventosServicio>(EventosServicio);
  });

  describe('Convocatoria y consulta de eventos', () => {
    it('debe crear un evento con radio perimetral y estado programado por defecto', async () => {
      const dto = {
        titulo: 'Taller de Liderazgo',
        descripcion: 'Formación diaconal',
        tipo_evento: TipoEvento.TALLER,
        fecha: '2026-10-25',
        hora_inicio: '08:30',
        hora_fin: '12:30',
        latitud: -16.500054,
        longitud: -68.173455,
        direccion_referencia: 'Oficina Central Diaconía IFD',
      };

      const resultado = await servicio.crear(dto, 2);

      expect(evento_repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          titulo: 'Taller de Liderazgo',
          creador_id: 2,
          radio_tolerancia_m: 100,
          estado: EstadoEvento.PROGRAMADO,
        }),
      );
      expect(resultado.id).toBe(1);
    });

    it('debe permitir crear y actualizar eventos con tipo_evento personalizado y normalizado a 50 caracteres', async () => {
      const dto_personalizado = {
        titulo: 'Campamento Anual',
        descripcion: 'Actividad especial fuera de oficina',
        tipo_evento: '   Campamento   Juvenil   ',
        fecha: '2026-11-15',
        hora_inicio: '09:00',
        hora_fin: '17:00',
        latitud: -16.500054,
        longitud: -68.173455,
        direccion_referencia: 'Casa de Retiro El Alto',
      };

      const creado = await servicio.crear(dto_personalizado, 3);
      expect(creado.tipo_evento).toBe('Campamento Juvenil');

      const pipe = new ValidationPipe({ whitelist: true, transform: true });
      const dto_validado = await pipe.transform(
        {
          ...dto_personalizado,
          tipo_evento: '   Campamento   Juvenil   ',
        },
        { type: 'body', metatype: CrearEventoDto },
      );
      expect(dto_validado.tipo_evento).toBe('Campamento Juvenil');

      evento_repo.findOne.mockResolvedValue({ ...creado, id: 1 });
      const actualizado = await servicio.actualizar(1, {
        tipo_evento: 'Evento institucional extraordinario de extensión comunitaria',
      });
      expect(actualizado.tipo_evento.length).toBe(50);
    });

    it('debe obtener un evento por ID o lanzar NotFoundException si no existe', async () => {
      evento_repo.findOne.mockResolvedValue(null);
      await expect(servicio.obtenerPorId(999)).rejects.toThrow(NotFoundException);

      evento_repo.findOne.mockResolvedValue({ id: 1, titulo: 'Encuentro General' });
      const encontrado = await servicio.obtenerPorId(1);
      expect(encontrado.titulo).toBe('Encuentro General');
    });

    it('debe cambiar dinámicamente el lugar de un evento y guardar las nuevas coordenadas', async () => {
      evento_repo.findOne.mockResolvedValue({
        id: 1,
        titulo: 'Acción de Servicio',
        latitud: -16.500054,
        longitud: -68.173455,
        direccion_referencia: 'Sede Antigua',
        radio_tolerancia_m: 100,
      });

      const nuevo_lugar = {
        latitud: -16.512345,
        longitud: -68.182345,
        direccion_referencia: 'Plaza del Minero, El Alto',
        radio_tolerancia_m: 150,
        motivo_cambio: 'Lluvia y traslado de sede',
      };

      const actualizado = await servicio.cambiarLugar(1, nuevo_lugar);
      expect(actualizado.latitud).toBe(-16.512345);
      expect(actualizado.longitud).toBe(-68.182345);
      expect(actualizado.direccion_referencia).toBe('Plaza del Minero, El Alto');
      expect(actualizado.radio_tolerancia_m).toBe(150);
      expect(evento_repo.save).toHaveBeenCalled();
    });
  });

  describe('Marcación geodésica de asistencia con radio de tolerancia', () => {
    const evento_base = {
      id: 1,
      titulo: 'Encuentro de Liderazgo',
      latitud: -16.500054,
      longitud: -68.173455,
      radio_tolerancia_m: 100,
      estado: EstadoEvento.PROGRAMADO,
    };

    const becario_base = {
      id: 5,
      usuario_id: 20,
    };

    it('debe registrar asistencia como "presente" y "dentro_de_radio: true" si está dentro del perímetro', async () => {
      evento_repo.findOne.mockResolvedValue(evento_base);
      becario_repo.findOne.mockResolvedValue(becario_base);
      asistencia_repo.findOne.mockResolvedValue(null); // Sin marcación previa

      // Coordenadas muy cercanas (a aprox 10 metros del epicentro)
      const resultado = await servicio.marcarAsistencia(
        1,
        {
          latitud: -16.500100,
          longitud: -68.173500,
          observaciones: 'Llegada a tiempo',
        },
        20,
      );

      expect(resultado.dentro_de_radio).toBe(true);
      expect(resultado.estado).toBe(EstadoAsistenciaEvento.PRESENTE);
      expect(asistencia_repo.save).toHaveBeenCalled();
    });

    it('debe registrar asistencia como "fuera_de_radio" y "dentro_de_radio: false" si supera la geocerca', async () => {
      evento_repo.findOne.mockResolvedValue(evento_base);
      becario_repo.findOne.mockResolvedValue(becario_base);
      asistencia_repo.findOne.mockResolvedValue(null);

      // Coordenadas a más de 2 kilómetros (ej. Plaza San Pedro, La Paz)
      const resultado = await servicio.marcarAsistencia(
        1,
        {
          latitud: -16.502000,
          longitud: -68.138000,
        },
        20,
      );

      expect(resultado.dentro_de_radio).toBe(false);
      expect(resultado.estado).toBe(EstadoAsistenciaEvento.FUERA_DE_RADIO);
      expect(resultado.distancia_m).toBeGreaterThan(100);
    });

    it('debe lanzar ConflictException si el becario ya registró asistencia previa en el evento', async () => {
      evento_repo.findOne.mockResolvedValue(evento_base);
      becario_repo.findOne.mockResolvedValue(becario_base);
      asistencia_repo.findOne.mockResolvedValue({ id: 99, evento_id: 1, becario_id: 5 });

      await expect(
        servicio.marcarAsistencia(
          1,
          { latitud: -16.500054, longitud: -68.173455 },
          20,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe lanzar BadRequestException si el evento está cancelado', async () => {
      evento_repo.findOne.mockResolvedValue({
        ...evento_base,
        estado: EstadoEvento.CANCELADO,
      });

      await expect(
        servicio.marcarAsistencia(
          1,
          { latitud: -16.500054, longitud: -68.173455 },
          20,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe incluir asistencias, total_convocados y minutos_retraso calculados en obtenerTodos', async () => {
      becario_repo.find = jest.fn().mockResolvedValue([
        { id: 1, usuario: { estado: 'activo' } },
        { id: 2, usuario: { estado: 'activo' } },
        { id: 3, usuario: { estado: 'inactivo' } },
      ]);
      evento_repo.find.mockResolvedValue([
        {
          id: 2,
          titulo: 'Entrega de Presentes',
          hora_inicio: '08:30',
          asistencias: [
            {
              id: 11,
              becario_id: 2,
              hora_marcacion: '08:42:10',
              dentro_de_radio: true,
              estado: EstadoAsistenciaEvento.PRESENTE,
            },
            {
              id: 1,
              becario_id: 1,
              hora_marcacion: '08:15:00',
              dentro_de_radio: true,
              estado: EstadoAsistenciaEvento.PRESENTE,
            },
          ],
        },
      ]);

      const eventos: any[] = await servicio.obtenerTodos();

      expect(evento_repo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          relations: { creador: true, asistencias: { becario: { usuario: true } } },
        }),
      );
      expect(eventos).toHaveLength(1);
      expect(eventos[0].total_convocados).toBe(2);
      expect(eventos[0].asistencias).toHaveLength(2);
      expect(eventos[0].asistencias[0].hora_marcacion).toBe('08:15:00');
      expect(eventos[0].asistencias[0].estado).toBe(EstadoAsistenciaEvento.PRESENTE);
      expect(eventos[0].asistencias[0].minutos_retraso).toBe(0);
      expect(eventos[0].asistencias[1].hora_marcacion).toBe('08:42:10');
      expect(eventos[0].asistencias[1].estado).toBe(EstadoAsistenciaEvento.RETRASO);
      expect(eventos[0].asistencias[1].minutos_retraso).toBe(12);
    });

    it('calcula correctamente minutos de retraso respecto a hora_inicio', () => {
      expect(servicio.calcularMinutosRetrasoEvento('08:30', '08:27:59')).toBe(0);
      expect(servicio.calcularMinutosRetrasoEvento('08:30', '08:30:41')).toBe(0);
      expect(servicio.calcularMinutosRetrasoEvento('08:30', '08:37:22')).toBe(7);
      expect(servicio.calcularMinutosRetrasoEvento('08:30', '09:30:31')).toBe(60);
    });
  });
});
