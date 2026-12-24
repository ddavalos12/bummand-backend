import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { DataSource } from 'typeorm';
import type { Request, Response } from 'express';
import { AlmacenamientoControlador } from './almacenamiento.controlador';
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

  it('debe inferir application/pdf e imágenes por extensión al guardar y leer cuando mimetype sea application/octet-stream o vacío', async () => {
    process.env.STORAGE_MODE = 'r2';
    process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'clave_r2';
    process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
    process.env.R2_BUCKET_NAME = 'buman';
    process.env.R2_PUBLIC_URL = 'https://pub-ejemplo.r2.dev';

    const servicio = new AlmacenamientoServicio();
    const send_mock = jest.fn().mockImplementation(async (comando: any) => {
      if (comando?.constructor?.name === 'PutObjectCommand') {
        return {};
      }
      if (comando?.constructor?.name === 'GetObjectCommand') {
        return {
          ContentType: 'application/octet-stream',
          Body: {
            transformToByteArray: async () => Uint8Array.from([37, 80, 68, 70]),
          },
        };
      }
      return {};
    });
    jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
      send: send_mock,
    });

    const guardado_pdf = await servicio.guardarArchivo(
      {
        originalname: 'f03-firmado-daniel.pdf',
        mimetype: 'application/octet-stream',
        buffer: Buffer.from('%PDF-1.4'),
      },
      'f03',
      'f03-firmado',
    );

    expect(send_mock).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          Bucket: 'buman',
          ContentType: 'application/pdf',
        }),
      }),
    );

    const recuperado_pdf = await servicio.obtenerArchivo(
      'f03',
      guardado_pdf.nombre_archivo,
    );
    expect(recuperado_pdf.tipo_contenido).toBe('application/pdf');

    expect(
      servicio.resolverTipoContenido('application/octet-stream', 'foto.jpg'),
    ).toBe('image/jpeg');
    expect(servicio.resolverTipoContenido('', 'captura.PNG')).toBe('image/png');
    expect(
      servicio.resolverTipoContenido('binary/octet-stream', 'evidencia.webp'),
    ).toBe('image/webp');
    expect(
      servicio.resolverTipoContenido('application/pdf', 'sin-extension'),
    ).toBe('application/pdf');
  });

  it('AlmacenamientoControlador debe responder CORS limpio sin conflicto con credentials, soportar OPTIONS e inferir application/pdf', async () => {
    const servicio = new AlmacenamientoServicio();
    jest.spyOn(servicio, 'obtenerArchivo').mockResolvedValue({
      buffer: Buffer.from('%PDF-1.7'),
      tipo_contenido: 'application/octet-stream',
      nombre_archivo: 'f03-firmado-123.pdf',
    });

    const controlador = new AlmacenamientoControlador(servicio);

    const cabeceras_con_origen = new Map<string, string>();
    const respuesta_con_origen = {
      setHeader: jest.fn((clave: string, valor: string) => {
        cabeceras_con_origen.set(clave, valor);
      }),
      removeHeader: jest.fn((clave: string) => {
        cabeceras_con_origen.delete(clave);
      }),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
      end: jest.fn(),
    } as unknown as Response;

    await controlador.servirArchivo(
      'f03',
      'f03-firmado-123.pdf',
      {
        headers: { origin: 'https://bummand-frontend.vercel.app' },
      } as unknown as Request,
      respuesta_con_origen,
    );

    expect(cabeceras_con_origen.get('Access-Control-Allow-Origin')).toBe(
      'https://bummand-frontend.vercel.app',
    );
    expect(cabeceras_con_origen.get('Vary')).toBe('Origin');
    expect(cabeceras_con_origen.get('Content-Type')).toBe('application/pdf');

    const cabeceras_sin_origen = new Map<string, string>([
      ['Access-Control-Allow-Credentials', 'true'],
    ]);
    const respuesta_sin_origen = {
      setHeader: jest.fn((clave: string, valor: string) => {
        cabeceras_sin_origen.set(clave, valor);
      }),
      removeHeader: jest.fn((clave: string) => {
        cabeceras_sin_origen.delete(clave);
      }),
      status: jest.fn().mockReturnThis(),
      send: jest.fn(),
      end: jest.fn(),
    } as unknown as Response;

    await controlador.servirArchivo(
      'f03',
      'f03-firmado-123.pdf',
      { headers: {} } as unknown as Request,
      respuesta_sin_origen,
    );

    expect(cabeceras_sin_origen.get('Access-Control-Allow-Origin')).toBe('*');
    expect(
      cabeceras_sin_origen.has('Access-Control-Allow-Credentials'),
    ).toBe(false);

    const cabeceras_options = new Map<string, string>();
    const respuesta_options = {
      setHeader: jest.fn((clave: string, valor: string) => {
        cabeceras_options.set(clave, valor);
      }),
      removeHeader: jest.fn((clave: string) => {
        cabeceras_options.delete(clave);
      }),
      status: jest.fn().mockReturnThis(),
      end: jest.fn(),
    } as unknown as Response;

    controlador.manejarPreflight(
      {
        headers: { origin: 'https://bummand-frontend.vercel.app' },
      } as unknown as Request,
      respuesta_options,
    );

    expect(respuesta_options.status).toHaveBeenCalledWith(204);
    expect(cabeceras_options.get('Access-Control-Allow-Origin')).toBe(
      'https://bummand-frontend.vercel.app',
    );
    expect(cabeceras_options.get('Vary')).toBe('Origin');
    expect(cabeceras_options.get('Access-Control-Allow-Methods')).toContain(
      'GET',
    );
  });

  describe('eliminarArchivoPorUrl', () => {
    it('debe eliminar objetos en Cloudflare R2 desde URLs r2.dev, /api/uploads/, /uploads/ y rutas relativas', async () => {
      process.env.STORAGE_MODE = 'r2';
      process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
      process.env.R2_ACCESS_KEY_ID = 'clave_r2';
      process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
      process.env.R2_BUCKET_NAME = 'buman';
      process.env.R2_PUBLIC_URL = 'https://pub-buman.r2.dev';

      const servicio = new AlmacenamientoServicio();
      const send_mock = jest.fn().mockResolvedValue({});
      jest.spyOn(servicio as any, 'obtenerClienteR2').mockReturnValue({
        send: send_mock,
      });

      const urls = [
        'https://pub-buman.r2.dev/academicos/academico-1.pdf?v=123',
        'https://pub-otro.r2.dev/f03/f03-firmado-2.pdf',
        '/api/uploads/academicos/academico-3.pdf',
        '/uploads/f03/f03-firmado-4.jpg',
        'academicos/academico-5.pdf',
      ];

      for (const url of urls) {
        const res = await servicio.eliminarArchivoPorUrl(url);
        expect(res).toBe(true);
      }

      expect(send_mock).toHaveBeenCalledTimes(5);
      expect(send_mock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          input: { Bucket: 'buman', Key: 'academicos/academico-1.pdf' },
        }),
      );
      expect(send_mock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          input: { Bucket: 'buman', Key: 'f03/f03-firmado-2.pdf' },
        }),
      );
      expect(send_mock).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          input: { Bucket: 'buman', Key: 'academicos/academico-3.pdf' },
        }),
      );
      expect(send_mock).toHaveBeenNthCalledWith(
        4,
        expect.objectContaining({
          input: { Bucket: 'buman', Key: 'f03/f03-firmado-4.jpg' },
        }),
      );
      expect(send_mock).toHaveBeenNthCalledWith(
        5,
        expect.objectContaining({
          input: { Bucket: 'buman', Key: 'academicos/academico-5.pdf' },
        }),
      );
    });

    it('debe devolver false sin lanzar excepción si R2 falla o el archivo no existe en disco local', async () => {
      process.env.STORAGE_MODE = 'r2';
      process.env.R2_ENDPOINT = 'https://cuenta.r2.cloudflarestorage.com';
      process.env.R2_ACCESS_KEY_ID = 'clave_r2';
      process.env.R2_SECRET_ACCESS_KEY = 'secreto_r2';
      process.env.R2_BUCKET_NAME = 'buman';

      const servicio_r2 = new AlmacenamientoServicio();
      jest.spyOn(servicio_r2 as any, 'obtenerClienteR2').mockReturnValue({
        send: jest.fn().mockRejectedValue(new Error('NoSuchKey')),
      });

      await expect(
        servicio_r2.eliminarArchivoPorUrl('https://pub-buman.r2.dev/f03/inexistente.pdf'),
      ).resolves.toBe(false);
      await expect(servicio_r2.eliminarArchivoPorUrl(null)).resolves.toBe(false);
      await expect(servicio_r2.eliminarArchivoPorUrl('../secreto.pdf')).resolves.toBe(
        false,
      );

      const dir_temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bumand-del-local-'));
      const cwd_spy = jest.spyOn(process, 'cwd').mockReturnValue(dir_temp);
      process.env.STORAGE_MODE = 'local';

      try {
        const servicio_local = new AlmacenamientoServicio();
        const guardado = await servicio_local.guardarArchivo(
          {
            originalname: 'kardex.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from('%PDF-1.4'),
          },
          'academicos',
          'academico',
        );

        await expect(
          servicio_local.eliminarArchivoPorUrl(guardado.url),
        ).resolves.toBe(true);
        await expect(
          servicio_local.eliminarArchivoPorUrl(guardado.url),
        ).resolves.toBe(false);
      } finally {
        cwd_spy.mockRestore();
        fs.rmSync(dir_temp, { recursive: true, force: true });
      }
    });
  });
});
