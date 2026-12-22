import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { DataSource } from 'typeorm';
import { AlmacenamientoServicio } from './almacenamiento.servicio';
import {
  CLAVE_CONFIGURACION_R2_RESPALDO,
  reiniciarCacheRespaldoR2,
} from './configuracion-r2-respaldo';

describe('AlmacenamientoServicio', () => {
  const env_original = { ...process.env };
  const fetch_original = global.fetch;

  beforeEach(() => {
    process.env = { ...env_original };
    reiniciarCacheRespaldoR2();
    delete process.env.STORAGE_MODE;
    delete process.env.VERCEL;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ENDPOINT;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;
    delete process.env.R2_PUBLIC_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_STORAGE_BUCKET;
  });

  afterEach(() => {
    process.env = env_original;
    reiniciarCacheRespaldoR2();
    global.fetch = fetch_original;
    jest.restoreAllMocks();
  });

  it('debe seleccionar modo r2 cuando existen las 4 credenciales de Cloudflare R2', () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'clave_r2';
    process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
    process.env.R2_BUCKET_NAME = 'buman';

    const servicio = new AlmacenamientoServicio();
    expect(servicio.obtenerModoActual()).toBe('r2');
  });

  it('debe guardar y recuperar archivos en Cloudflare R2 retornando la URL pública sin barra duplicada', async () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'clave_r2';
    process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
    process.env.R2_BUCKET_NAME = 'buman';
    process.env.R2_PUBLIC_URL = 'https://pub-ejemplo.r2.dev/';

    const servicio = new AlmacenamientoServicio();
    const send_mock = jest.fn().mockImplementation(async (comando: any) => {
      if (comando?.constructor?.name === 'PutObjectCommand') {
        return {};
      }
      if (comando?.constructor?.name === 'GetObjectCommand') {
        return {
          ContentType: 'image/jpeg',
          Body: {
            transformToByteArray: async () => Uint8Array.from([10, 20, 30]),
          },
        };
      }
      return {};
    });
    jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
      send: send_mock,
    });

    const guardado = await servicio.guardarArchivo(
      {
        originalname: 'comprobante.jpg',
        mimetype: 'image/jpeg',
        buffer: Buffer.from([10, 20, 30]),
      },
      'justificaciones',
      'comprobante',
    );

    expect(guardado.modo).toBe('r2');
    expect(guardado.url).toBe(
      `https://pub-ejemplo.r2.dev/justificaciones/${guardado.nombre_archivo}`,
    );

    const recuperado = await servicio.obtenerArchivo(
      'justificaciones',
      guardado.nombre_archivo,
    );
    expect(recuperado.buffer).toEqual(Buffer.from([10, 20, 30]));
    expect(recuperado.tipo_contenido).toBe('image/jpeg');
  });

  it('debe degradar a Supabase Storage si falla la subida a Cloudflare R2', async () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'clave_r2';
    process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
    process.env.R2_BUCKET_NAME = 'buman';
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'clave_secreta_test';

    const mock_fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 201, text: async () => '' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => '' });
    global.fetch = mock_fetch as unknown as typeof fetch;

    const servicio = new AlmacenamientoServicio();
    jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
      send: jest.fn().mockRejectedValue(new Error('Fallo temporal R2')),
    });

    const guardado = await servicio.guardarArchivo(
      {
        originalname: 'respaldo.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from([1, 2, 3]),
      },
      'justificaciones',
      'comprobante',
    );

    expect(guardado.modo).toBe('supabase');
    expect(guardado.url).toBe(
      `/uploads/justificaciones/${guardado.nombre_archivo}`,
    );
  });

  it('debe seleccionar modo supabase cuando STORAGE_MODE=r2 carece de credenciales R2 pero existe Supabase Storage', () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'clave_secreta_test';

    const servicio = new AlmacenamientoServicio();
    expect(servicio.obtenerModoActual()).toBe('supabase');
  });

  it('debe guardar y recuperar archivos en Supabase Storage cuando R2 no tiene credenciales', async () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.VERCEL = '1';
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'clave_secreta_test';

    const mock_fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () => '',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => '',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'image/jpeg' }),
        arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer,
      });

    global.fetch = mock_fetch as unknown as typeof fetch;

    const servicio = new AlmacenamientoServicio();
    const guardado = await servicio.guardarArchivo(
      {
        originalname: 'comprobante.jpg',
        mimetype: 'image/jpeg',
        buffer: Buffer.from([1, 2, 3, 4]),
      },
      'justificaciones',
      'comprobante',
    );

    expect(guardado.modo).toBe('supabase');
    expect(guardado.url).toBe(`/uploads/justificaciones/${guardado.nombre_archivo}`);
    expect(mock_fetch).toHaveBeenNthCalledWith(
      1,
      'https://proyecto.supabase.co/storage/v1/bucket',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mock_fetch).toHaveBeenNthCalledWith(
      2,
      `https://proyecto.supabase.co/storage/v1/object/bumand-archivos/justificaciones/${guardado.nombre_archivo}`,
      expect.objectContaining({ method: 'POST' }),
    );

    const recuperado = await servicio.obtenerArchivo(
      'justificaciones',
      guardado.nombre_archivo,
    );
    expect(recuperado.buffer).toEqual(Buffer.from([1, 2, 3, 4]));
    expect(recuperado.tipo_contenido).toBe('image/jpeg');
  });

  it('debe guardar y recuperar archivos en disco local cuando STORAGE_MODE=local', async () => {
    const dir_temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bumand-almacenamiento-'));
    const cwd_spy = jest.spyOn(process, 'cwd').mockReturnValue(dir_temp);
    process.env.STORAGE_MODE = 'local';

    try {
      const servicio = new AlmacenamientoServicio();
      const guardado = await servicio.guardarArchivo(
        {
          originalname: 'receta.png',
          mimetype: 'image/png',
          buffer: Buffer.from([9, 8, 7]),
        },
        'justificaciones',
        'comprobante',
      );

      expect(guardado.modo).toBe('local');
      const recuperado = await servicio.obtenerArchivo(
        'justificaciones',
        guardado.nombre_archivo,
      );
      expect(recuperado.buffer).toEqual(Buffer.from([9, 8, 7]));
      expect(recuperado.tipo_contenido).toBe('image/png');
    } finally {
      cwd_spy.mockRestore();
      fs.rmSync(dir_temp, { recursive: true, force: true });
    }
  });

  it('debe rechazar intentos de path traversal y lanzar NotFoundException si no existe el archivo', async () => {
    const servicio = new AlmacenamientoServicio();

    await expect(
      servicio.obtenerArchivo('..', 'secreto.txt'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      servicio.obtenerArchivo('justificaciones', 'inexistente-12345.jpg'),
    ).rejects.toThrow(NotFoundException);
  });

  it('debe sobrescribir variables R2_* viejas/erróneas de process.env con el respaldo de BD y reiniciar cliente_s3 una sola vez', async () => {
    process.env.VERCEL = '1';
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ACCOUNT_ID = 'cuenta_vieja';
    process.env.R2_ENDPOINT = 'https://cuenta-vieja.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'vieja_access_key';
    process.env.R2_SECRET_ACCESS_KEY = 'vieja_secret_key';
    process.env.R2_BUCKET_NAME = 'bucket-viejo';
    process.env.R2_PUBLIC_URL = 'https://pub-viejo.r2.dev';

    const query_mock = jest.fn().mockResolvedValue([
      {
        valor_json: {
          storage_mode: 'r2',
          r2_account_id: 'cuenta_nueva',
          r2_endpoint: 'https://cuenta-nueva.r2.cloudflarestorage.com',
          r2_bucket_name: 'buman',
          r2_access_key_id: 'nueva_access_key',
          r2_secret_access_key: 'nueva_secret_key',
          r2_public_url: 'https://pub-nuevo.r2.dev',
        },
      },
    ]);
    const data_source_mock = {
      isInitialized: true,
      query: query_mock,
    } as unknown as DataSource;

    const servicio = new AlmacenamientoServicio(data_source_mock);
    const cliente_s3_viejo = { send: jest.fn() };
    (servicio as any).cliente_s3 = cliente_s3_viejo;

    await servicio.onModuleInit();

    expect(query_mock).toHaveBeenCalledTimes(1);
    expect(query_mock).toHaveBeenCalledWith(
      'SELECT valor_json FROM configuraciones_institucionales WHERE clave = $1 LIMIT 1',
      [CLAVE_CONFIGURACION_R2_RESPALDO],
    );
    expect(process.env.STORAGE_MODE).toBe('r2');
    expect(process.env.R2_ACCOUNT_ID).toBe('cuenta_nueva');
    expect(process.env.R2_ENDPOINT).toBe(
      'https://cuenta-nueva.r2.cloudflarestorage.com',
    );
    expect(process.env.R2_BUCKET_NAME).toBe('buman');
    expect(process.env.R2_ACCESS_KEY_ID).toBe('nueva_access_key');
    expect(process.env.R2_SECRET_ACCESS_KEY).toBe('nueva_secret_key');
    expect(process.env.R2_PUBLIC_URL).toBe('https://pub-nuevo.r2.dev');
    expect((servicio as any).cliente_s3).toBeNull();

    const cliente_s3_nuevo = {
      send: jest.fn().mockResolvedValue({}),
    };
    (servicio as any).cliente_s3 = cliente_s3_nuevo;

    const guardado = await servicio.guardarArchivo(
      {
        originalname: 'override.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from([1, 2, 3]),
      },
      'justificaciones',
      'doc',
    );

    expect(query_mock).toHaveBeenCalledTimes(1);
    expect((servicio as any).cliente_s3).toBe(cliente_s3_nuevo);
    expect(guardado.modo).toBe('r2');
    expect(guardado.url).toContain('https://pub-nuevo.r2.dev/justificaciones/');
    expect(cliente_s3_nuevo.send).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          Bucket: 'buman',
        }),
      }),
    );
  });

  it('debe cargar el respaldo R2 desde base de datos una sola vez cuando faltan variables de entorno R2', async () => {
    process.env.VERCEL = '1';

    const query_mock = jest.fn().mockResolvedValue([
      {
        valor_json: {
          storage_mode: 'r2',
          r2_account_id: 'cuenta_simulada',
          r2_endpoint: 'https://cuenta-bd.r2.cloudflarestorage.com',
          r2_bucket_name: 'buman',
          r2_access_key_id: 'bd_access_key_mock',
          r2_secret_access_key: 'bd_secret_key_mock',
          r2_public_url: 'https://pub-bd.r2.dev',
        },
      },
    ]);
    const data_source_mock = {
      isInitialized: true,
      query: query_mock,
    } as unknown as DataSource;

    const servicio = new AlmacenamientoServicio(data_source_mock);
    jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
      send: jest.fn().mockResolvedValue({}),
    });

    const guardado = await servicio.guardarArchivo(
      {
        originalname: 'respaldo-bd.jpg',
        mimetype: 'image/jpeg',
        buffer: Buffer.from([5, 6, 7]),
      },
      'justificaciones',
      'comprobante',
    );

    const existe = await servicio.existeArchivoPorUrl(guardado.url);

    expect(query_mock).toHaveBeenCalledTimes(1);
    expect(query_mock).toHaveBeenCalledWith(
      'SELECT valor_json FROM configuraciones_institucionales WHERE clave = $1 LIMIT 1',
      [CLAVE_CONFIGURACION_R2_RESPALDO],
    );
    expect(guardado.modo).toBe('r2');
    expect(guardado.url).toBe(
      `https://pub-bd.r2.dev/justificaciones/${guardado.nombre_archivo}`,
    );
    expect(existe).toBe(true);
    expect(servicio.obtenerModoActual()).toBe('r2');
  });

  it('no debe consultar el respaldo R2 en base de datos cuando STORAGE_MODE=local está explícito', async () => {
    process.env.STORAGE_MODE = 'local';

    const query_mock = jest.fn();
    const data_source_mock = {
      isInitialized: true,
      query: query_mock,
    } as unknown as DataSource;

    const servicio = new AlmacenamientoServicio(data_source_mock);
    await servicio.onModuleInit();

    expect(query_mock).not.toHaveBeenCalled();
    expect(servicio.obtenerModoActual()).toBe('local');
  });

  it('debe aplicar fallback de lectura a Supabase Storage para archivos históricos que no existan en R2', async () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'clave_r2';
    process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
    process.env.R2_BUCKET_NAME = 'buman';
    process.env.R2_PUBLIC_URL = 'https://pub-r2.r2.dev';
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'clave_secreta_test';

    const error_no_encontrado = Object.assign(new Error('NoSuchKey'), {
      name: 'NoSuchKey',
      $metadata: { httpStatusCode: 404 },
    });

    const mock_fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/pdf' }),
        arrayBuffer: async () => Uint8Array.from([21, 22, 23]).buffer,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
      });
    global.fetch = mock_fetch as unknown as typeof fetch;

    const servicio = new AlmacenamientoServicio();
    jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
      send: jest.fn().mockRejectedValue(error_no_encontrado),
    });

    const recuperado = await servicio.obtenerArchivo(
      'justificaciones',
      'historico-dic18.pdf',
    );
    expect(recuperado.buffer).toEqual(Buffer.from([21, 22, 23]));
    expect(recuperado.tipo_contenido).toBe('application/pdf');

    const existe = await servicio.existeArchivoPorUrl(
      '/uploads/justificaciones/historico-dic18.pdf',
    );
    expect(existe).toBe(true);
    expect(mock_fetch).toHaveBeenCalledTimes(2);
  });

  it('debe compartir una sola promesa en llamadas concurrentes y no bloquear onModuleInit si falla la BD', async () => {
    process.env.VERCEL = '1';

    const query_fallida = jest
      .fn()
      .mockRejectedValueOnce(new Error('timeout temporal'));
    const data_source_fallido = {
      isInitialized: true,
      query: query_fallida,
    } as unknown as DataSource;

    const servicio_fallo = new AlmacenamientoServicio(data_source_fallido);
    await expect(servicio_fallo.onModuleInit()).resolves.toBeUndefined();
    expect(query_fallida).toHaveBeenCalledTimes(1);

    let resolver_consulta!: (valor: unknown) => void;
    const query_concurrente = jest.fn(
      () =>
        new Promise((resolve) => {
          resolver_consulta = resolve;
        }),
    );
    const data_source_concurrente = {
      isInitialized: true,
      query: query_concurrente,
    } as unknown as DataSource;

    const servicio = new AlmacenamientoServicio(data_source_concurrente);
    const p1 = servicio.onModuleInit();
    const p2 = servicio.onModuleInit();

    resolver_consulta([
      {
        valor_json: {
          storage_mode: 'r2',
          r2_account_id: 'cuenta_conc',
          r2_endpoint: 'https://conc.r2.cloudflarestorage.com',
          r2_bucket_name: 'buman',
          r2_access_key_id: 'conc_ak',
          r2_secret_access_key: 'conc_sk',
          r2_public_url: 'https://pub-conc.r2.dev',
        },
      },
    ]);

    await Promise.all([p1, p2]);
    expect(query_concurrente).toHaveBeenCalledTimes(1);
    expect(servicio.obtenerModoActual()).toBe('r2');
  });
});
