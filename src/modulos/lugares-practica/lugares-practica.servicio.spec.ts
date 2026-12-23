import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LugaresPracticaServicio } from './lugares-practica.servicio';
import { LugarPractica } from './entidades/lugar-practica.entidad';
import { normalizarBloquesLugarPractica } from './normalizar-bloques.utilidad';

describe('LugaresPracticaServicio y normalización de bloques', () => {
  let servicio: LugaresPracticaServicio;
  let repo: any;

  beforeEach(async () => {
    repo = {
      create: jest.fn().mockImplementation((d) => ({ ...d })),
      save: jest.fn().mockImplementation((d) => Promise.resolve({ id: 2, ...d })),
      find: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn().mockResolvedValue(undefined),
    };

    const modulo: TestingModule = await Test.createTestingModule({
      providers: [
        LugaresPracticaServicio,
        { provide: getRepositoryToken(LugarPractica), useValue: repo },
      ],
    }).compile();

    servicio = modulo.get<LugaresPracticaServicio>(LugaresPracticaServicio);
  });

  it('normaliza bloques desde JSON string, simple-array fragmentado y arreglo plano', () => {
    expect(normalizarBloquesLugarPractica('["Agencia Rotativa"]')).toEqual([
      'Agencia Rotativa',
    ]);
    expect(normalizarBloquesLugarPractica(['["Agencia Rotativa"]'])).toEqual([
      'Agencia Rotativa',
    ]);
    expect(
      normalizarBloquesLugarPractica(['["Bloque A"', '"Bloque B"]']),
    ).toEqual(['Bloque A', 'Bloque B']);
    expect(normalizarBloquesLugarPractica('Bloque A, Bloque B')).toEqual([
      'Bloque A',
      'Bloque B',
    ]);
    expect(normalizarBloquesLugarPractica(['Caja', 'Plataforma'])).toEqual([
      'Caja',
      'Plataforma',
    ]);
    expect(normalizarBloquesLugarPractica(null)).toBeNull();
  });

  it('normaliza bloques al listar y al guardar sedes', async () => {
    repo.find.mockResolvedValue([
      {
        id: 2,
        nombre: 'Agencias Rotativas',
        latitud: -16.5,
        longitud: -68.17,
        radio_tolerancia_m: 150,
        bloques: ['["Agencia Rotativa"]'],
      },
    ]);

    const lista = await servicio.listar();
    expect(lista[0].bloques).toEqual(['Agencia Rotativa']);

    const creado = await servicio.crear({
      nombre: 'Agencia Nueva',
      latitud: -16.5,
      longitud: -68.15,
      radio_tolerancia_m: 80,
      bloques: '["Planta Baja","Caja"]' as unknown as string[],
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        bloques: ['Planta Baja', 'Caja'],
      }),
    );
    expect(creado.bloques).toEqual(['Planta Baja', 'Caja']);
  });
});
