import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlmacenamientoServicio } from './almacenamiento.servicio';

describe('AlmacenamientoServicio', () => {
  const env_original = { ...process.env };
  const fetch_original = global.fetch;

  beforeEach(() => {
    process.env = { ...env_original };
    delete process.env.STORAGE_MODE;
    delete process.env.VERCEL;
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
    global.fetch = fetch_original;
    jest.restoreAllMocks();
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
});
