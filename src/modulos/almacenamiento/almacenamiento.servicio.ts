import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { cargarRespaldoR2DesdeBd } from './configuracion-r2-respaldo';

export type ModoAlmacenamiento = 'r2' | 'supabase' | 'local';

export interface ArchivoSubidoEntrada {
  originalname?: string;
  filename?: string;
  mimetype?: string;
  size?: number;
  buffer?: Buffer;
  path?: string;
}

export interface ResultadoGuardarArchivo {
  url: string;
  clave: string;
  nombre_archivo: string;
  modo: ModoAlmacenamiento;
}

export interface ResultadoObtenerArchivo {
  buffer: Buffer;
  tipo_contenido: string;
  nombre_archivo: string;
}

const MAPA_TIPOS_MIME: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.doc': 'application/msword',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx':
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
};

@Injectable()
export class AlmacenamientoServicio implements OnModuleInit {
  private readonly registrador = new Logger(AlmacenamientoServicio.name);
  private cliente_s3: S3Client | null = null;
  private readonly buckets_supabase_asegurados = new Set<string>();

  constructor(
    @Optional()
    private readonly data_source?: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.asegurarRespaldoR2Cargado();
  }

  private async asegurarRespaldoR2Cargado(): Promise<void> {
    try {
      const aplicado = await cargarRespaldoR2DesdeBd(this.data_source);
      if (aplicado) {
        this.cliente_s3 = null;
      }
    } catch {
      // No bloquear inicialización ni operaciones si el respaldo temporal no está disponible
    }
  }

  obtenerModoActual(): ModoAlmacenamiento {
    const modo_configurado = (process.env.STORAGE_MODE || '')
      .trim()
      .toLowerCase();

    if (modo_configurado === 'supabase') {
      return 'supabase';
    }

    if (
      modo_configurado === 'r2' ||
      modo_configurado === 'cloud' ||
      modo_configurado === 'nube'
    ) {
      if (this.tieneCredencialesR2()) {
        return 'r2';
      }
      if (this.tieneCredencialesSupabase()) {
        return 'supabase';
      }
      return 'r2';
    }

    if (modo_configurado === 'local' || modo_configurado === 'desktop') {
      return 'local';
    }

    if (this.tieneCredencialesR2()) {
      return 'r2';
    }

    if (this.tieneCredencialesSupabase() && process.env.VERCEL === '1') {
      return 'supabase';
    }

    return 'local';
  }

  obtenerDirectorioBaseLocal(): string {
    if (process.env.VERCEL === '1') {
      return '/tmp/bumand-uploads';
    }
    return path.join(process.cwd(), 'uploads');
  }

  async guardarArchivo(
    archivo: ArchivoSubidoEntrada,
    carpeta: string,
    prefijo: string,
  ): Promise<ResultadoGuardarArchivo> {
    if (!archivo) {
      throw new BadRequestException('No se proporcionó un archivo válido');
    }

    await this.asegurarRespaldoR2Cargado();

    const carpeta_limpia = this.sanitizarSegmento(carpeta);
    const prefijo_limpio =
      (prefijo || 'archivo').replace(/[^a-zA-Z0-9_-]/g, '') || 'archivo';

    const extension_original = path
      .extname(archivo.originalname || archivo.filename || '')
      .toLowerCase();
    const extension_segura = /^[.][a-z0-9]{1,10}$/.test(extension_original)
      ? extension_original
      : '';

    const sufijo_unico = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const nombre_archivo = archivo.filename
      ? this.sanitizarSegmento(archivo.filename)
      : `${prefijo_limpio}-${sufijo_unico}${extension_segura}`;

    const clave = `${carpeta_limpia}/${nombre_archivo}`;
    const contenido_buffer = this.extraerBufferArchivo(archivo);
    const tipo_contenido = this.resolverTipoContenido(
      archivo.mimetype,
      nombre_archivo,
    );
    const modo = this.obtenerModoActual();
    let r2_fallo = false;

    if (modo === 'r2' && this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();

        await cliente.send(
          new PutObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
            Body: contenido_buffer,
            ContentType: tipo_contenido,
          }),
        );

        const url_publica = (process.env.R2_PUBLIC_URL || '')
          .trim()
          .replace(/\/+$/, '');
        const url = url_publica
          ? `${url_publica}/${clave}`
          : `/uploads/${carpeta_limpia}/${nombre_archivo}`;

        return {
          url,
          clave,
          nombre_archivo,
          modo: 'r2',
        };
      } catch (error) {
        r2_fallo = true;
        this.registrador.warn(
          `Error subiendo archivo ${clave} a Cloudflare R2 (${error instanceof Error ? error.message : 'error desconocido'}); intentando respaldo persistente.`,
        );
      }
    }

    if (
      (modo === 'supabase' ||
        (modo === 'r2' && (!this.tieneCredencialesR2() || r2_fallo))) &&
      this.tieneCredencialesSupabase()
    ) {
      try {
        await this.guardarEnSupabase(clave, contenido_buffer, tipo_contenido);
        return {
          url: `/uploads/${carpeta_limpia}/${nombre_archivo}`,
          clave,
          nombre_archivo,
          modo: 'supabase',
        };
      } catch (error) {
        this.registrador.warn(
          `Error subiendo archivo ${clave} a Supabase Storage (${error instanceof Error ? error.message : 'error desconocido'}); usando respaldo local.`,
        );
      }
    }

    if (
      modo === 'r2' &&
      !this.tieneCredencialesR2() &&
      !this.tieneCredencialesSupabase()
    ) {
      this.registrador.warn(
        'STORAGE_MODE=r2 activo sin credenciales completas de R2 ni Supabase Storage; almacenando en directorio temporal local.',
      );
    }

    const directorio_base = this.obtenerDirectorioBaseLocal();
    const directorio_destino = path.join(directorio_base, carpeta_limpia);
    if (!fs.existsSync(directorio_destino)) {
      fs.mkdirSync(directorio_destino, { recursive: true });
    }

    const ruta_destino = path.join(directorio_destino, nombre_archivo);
    if (!archivo.path || path.resolve(archivo.path) !== path.resolve(ruta_destino)) {
      fs.writeFileSync(ruta_destino, contenido_buffer);
    }

    return {
      url: `/uploads/${carpeta_limpia}/${nombre_archivo}`,
      clave,
      nombre_archivo,
      modo: 'local',
    };
  }

  async guardarFragmentoTemporal(
    upload_id: string,
    indice: number,
    buffer: Buffer,
  ): Promise<{ clave: string; bytes: number; modo: ModoAlmacenamiento }> {
    const id_limpio = (upload_id || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id_limpio)) {
      throw new BadRequestException('Identificador de subida fragmentada inválido.');
    }
    if (!Number.isInteger(indice) || indice < 0 || indice >= 100) {
      throw new BadRequestException('Índice de fragmento inválido (debe estar entre 0 y 99).');
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new BadRequestException('El fragmento recibido está vacío.');
    }

    await this.asegurarRespaldoR2Cargado();
    const nombre_parte = `${String(indice).padStart(5, '0')}.part`;
    const clave = `_chunks/${id_limpio}/${nombre_parte}`;
    const modo = this.obtenerModoActual();

    if (modo === 'r2' && this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
        await cliente.send(
          new PutObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
            Body: buffer,
            ContentType: 'application/octet-stream',
          }),
        );
        return { clave, bytes: buffer.length, modo: 'r2' };
      } catch (error) {
        this.registrador.warn(
          `Error guardando fragmento ${clave} en R2 (${error instanceof Error ? error.message : 'desconocido'}); intentando respaldo.`,
        );
      }
    }

    if (this.tieneCredencialesSupabase()) {
      try {
        await this.guardarEnSupabase(clave, buffer, 'application/octet-stream');
        return { clave, bytes: buffer.length, modo: 'supabase' };
      } catch (error) {
        this.registrador.warn(
          `Error guardando fragmento ${clave} en Supabase (${error instanceof Error ? error.message : 'desconocido'}); usando respaldo local.`,
        );
      }
    }

    const directorio_destino = path.join(
      this.obtenerDirectorioBaseLocal(),
      '_chunks',
      id_limpio,
    );
    if (!fs.existsSync(directorio_destino)) {
      fs.mkdirSync(directorio_destino, { recursive: true });
    }
    fs.writeFileSync(path.join(directorio_destino, nombre_parte), buffer);
    return { clave, bytes: buffer.length, modo: 'local' };
  }

  private async leerFragmentoTemporal(
    upload_id: string,
    indice: number,
  ): Promise<Buffer> {
    const nombre_parte = `${String(indice).padStart(5, '0')}.part`;
    const clave = `_chunks/${upload_id}/${nombre_parte}`;

    if (this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
        const respuesta = await cliente.send(
          new GetObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
          }),
        );
        if (respuesta.Body) {
          const bytes = await respuesta.Body.transformToByteArray();
          return Buffer.from(bytes);
        }
      } catch {
        // Intentar siguientes respaldos
      }
    }

    if (this.tieneCredencialesSupabase()) {
      const desde_supabase = await this.obtenerDeSupabase(
        clave,
        'application/octet-stream',
        nombre_parte,
      );
      if (desde_supabase) {
        return desde_supabase.buffer;
      }
    }

    const ruta_local = path.join(
      this.obtenerDirectorioBaseLocal(),
      '_chunks',
      upload_id,
      nombre_parte,
    );
    if (fs.existsSync(ruta_local) && fs.statSync(ruta_local).isFile()) {
      return fs.readFileSync(ruta_local);
    }

    throw new NotFoundException(
      `No se encontró el fragmento #${indice + 1} de la subida ${upload_id}. Reintente cargar el archivo.`,
    );
  }

  private async eliminarFragmentoTemporal(
    upload_id: string,
    indice: number,
  ): Promise<void> {
    const nombre_parte = `${String(indice).padStart(5, '0')}.part`;
    const clave = `_chunks/${upload_id}/${nombre_parte}`;

    if (this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
        await cliente.send(
          new DeleteObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
          }),
        );
      } catch {
        // Limpieza best-effort
      }
    }

    if (this.tieneCredencialesSupabase()) {
      try {
        const { url, clave_api, bucket } = this.obtenerConfiguracionSupabase();
        await fetch(
          `${url}/storage/v1/object/${encodeURIComponent(bucket)}/${clave}`,
          {
            method: 'DELETE',
            headers: {
              apikey: clave_api,
              Authorization: `Bearer ${clave_api}`,
            },
          },
        );
      } catch {
        // Limpieza best-effort
      }
    }

    try {
      const ruta_local = path.join(
        this.obtenerDirectorioBaseLocal(),
        '_chunks',
        upload_id,
        nombre_parte,
      );
      if (fs.existsSync(ruta_local)) {
        fs.unlinkSync(ruta_local);
      }
    } catch {
      // Limpieza best-effort
    }
  }

  async ensamblarFragmentosYGuardar(parametros: {
    upload_id: string;
    total_fragmentos: number;
    nombre_original: string;
    tipo_mime?: string;
    carpeta: string;
    prefijo: string;
    max_bytes?: number;
  }): Promise<ResultadoGuardarArchivo & { tamano_bytes: number }> {
    const id_limpio = (parametros.upload_id || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id_limpio)) {
      throw new BadRequestException('Identificador de subida fragmentada inválido.');
    }
    const total = Number(parametros.total_fragmentos);
    if (!Number.isInteger(total) || total < 1 || total > 100) {
      throw new BadRequestException('Cantidad total de fragmentos inválida (1 a 100).');
    }

    await this.asegurarRespaldoR2Cargado();
    const limite_bytes = parametros.max_bytes ?? 25 * 1024 * 1024;
    const partes: Buffer[] = new Array(total);
    const tamano_lote = 8;
    for (let inicio = 0; inicio < total; inicio += tamano_lote) {
      const fin = Math.min(total, inicio + tamano_lote);
      const resultados_lote = await Promise.all(
        Array.from({ length: fin - inicio }, (_, k) =>
          this.leerFragmentoTemporal(id_limpio, inicio + k),
        ),
      );
      for (let k = 0; k < resultados_lote.length; k++) {
        partes[inicio + k] = resultados_lote[k];
      }
    }

    const tamano_bytes = partes.reduce((acc, buf) => acc + buf.length, 0);
    if (tamano_bytes <= 0) {
      throw new BadRequestException('El archivo ensamblado está vacío.');
    }
    if (tamano_bytes > limite_bytes) {
      throw new BadRequestException(
        `El archivo supera el límite máximo permitido de ${Math.round(limite_bytes / (1024 * 1024))} MB.`,
      );
    }

    const buffer_completo = Buffer.concat(partes, tamano_bytes);
    const resultado = await this.guardarArchivo(
      {
        originalname: parametros.nombre_original,
        mimetype: parametros.tipo_mime,
        size: tamano_bytes,
        buffer: buffer_completo,
      },
      parametros.carpeta,
      parametros.prefijo,
    );

    // Limpieza en paralelo de los fragmentos temporales
    await Promise.allSettled(
      Array.from({ length: total }, (_, idx) =>
        this.eliminarFragmentoTemporal(id_limpio, idx),
      ),
    );

    return {
      ...resultado,
      tamano_bytes,
    };
  }

  async obtenerArchivo(
    carpeta: string,
    nombre: string,
  ): Promise<ResultadoObtenerArchivo> {
    await this.asegurarRespaldoR2Cargado();

    const carpeta_limpia = this.sanitizarSegmento(carpeta);
    const nombre_limpio = this.sanitizarSegmento(nombre);
    const clave = `${carpeta_limpia}/${nombre_limpio}`;
    const tipo_por_defecto = this.inferirTipoContenido(nombre_limpio);

    if (this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
        const respuesta = await cliente.send(
          new GetObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
          }),
        );

        if (respuesta.Body) {
          const bytes = await respuesta.Body.transformToByteArray();
          return {
            buffer: Buffer.from(bytes),
            tipo_contenido: this.resolverTipoContenido(
              respuesta.ContentType,
              nombre_limpio,
            ),
            nombre_archivo: nombre_limpio,
          };
        }
      } catch {
        this.registrador.debug(
          `Archivo ${clave} no encontrado en R2, verificando siguientes respaldos.`,
        );
      }
    }

    if (this.tieneCredencialesSupabase()) {
      const desde_supabase = await this.obtenerDeSupabase(
        clave,
        tipo_por_defecto,
        nombre_limpio,
      );
      if (desde_supabase) {
        return desde_supabase;
      }
    }

    const directorios_candidatos = [
      this.obtenerDirectorioBaseLocal(),
      path.join(process.cwd(), 'uploads'),
    ];

    for (const directorio_base of directorios_candidatos) {
      const raiz_resuelta = path.resolve(directorio_base);
      const ruta_archivo = path.resolve(
        directorio_base,
        carpeta_limpia,
        nombre_limpio,
      );

      if (
        !ruta_archivo.startsWith(`${raiz_resuelta}${path.sep}`) &&
        ruta_archivo !== raiz_resuelta
      ) {
        throw new BadRequestException('Ruta de archivo inválida');
      }

      if (fs.existsSync(ruta_archivo) && fs.statSync(ruta_archivo).isFile()) {
        return {
          buffer: fs.readFileSync(ruta_archivo),
          tipo_contenido: tipo_por_defecto,
          nombre_archivo: nombre_limpio,
        };
      }
    }

    throw new NotFoundException(
      `El archivo solicitado (${carpeta_limpia}/${nombre_limpio}) no existe`,
    );
  }

  async existeArchivoPorUrl(url?: string | null): Promise<boolean> {
    const url_limpia = (url || '').trim();
    if (!url_limpia) {
      return false;
    }

    await this.asegurarRespaldoR2Cargado();

    let carpeta = '';
    let nombre = '';

    if (url_limpia.startsWith('http://') || url_limpia.startsWith('https://')) {
      const url_publica_r2 = (process.env.R2_PUBLIC_URL || '')
        .trim()
        .replace(/\/+$/, '');

      if (url_publica_r2 && url_limpia.startsWith(`${url_publica_r2}/`)) {
        const ruta_relativa = url_limpia.slice(url_publica_r2.length + 1).split(/[?#]/)[0];
        const segmentos = ruta_relativa.split('/').filter(Boolean);
        if (segmentos.length >= 2) {
          carpeta = segmentos[0];
          nombre = segmentos.slice(1).join('/');
        } else {
          return true;
        }
      } else {
        const indice_uploads = url_limpia.indexOf('/uploads/');
        if (indice_uploads === -1) {
          return true;
        }
        const ruta_relativa = url_limpia.slice(indice_uploads + '/uploads/'.length).split(/[?#]/)[0];
        const segmentos = ruta_relativa.split('/').filter(Boolean);
        if (segmentos.length < 2) {
          return true;
        }
        carpeta = segmentos[0];
        nombre = segmentos[1];
      }
    } else if (url_limpia.startsWith('/uploads/')) {
      const ruta_relativa = url_limpia.slice('/uploads/'.length).split(/[?#]/)[0];
      const segmentos = ruta_relativa.split('/').filter(Boolean);
      if (segmentos.length < 2) {
        return false;
      }
      carpeta = segmentos[0];
      nombre = segmentos[1];
    } else {
      return true;
    }

    let carpeta_limpia: string;
    let nombre_limpio: string;
    try {
      carpeta_limpia = this.sanitizarSegmento(carpeta);
      nombre_limpio = this.sanitizarSegmento(nombre);
    } catch {
      return false;
    }

    const clave = `${carpeta_limpia}/${nombre_limpio}`;

    if (this.tieneCredencialesR2()) {
      try {
        const cliente = this.obtenerClienteR2();
        const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
        await cliente.send(
          new HeadObjectCommand({
            Bucket: nombre_bucket,
            Key: clave,
          }),
        );
        return true;
      } catch (error: any) {
        const status_http = error?.$metadata?.httpStatusCode;
        const nombre_error = String(error?.name || '');
        if (
          status_http !== 404 &&
          nombre_error !== 'NotFound' &&
          nombre_error !== 'NoSuchKey'
        ) {
          this.registrador.debug(
            `No se pudo verificar existencia en R2 para ${clave}: ${error instanceof Error ? error.message : 'error'}`,
          );
        }
      }
    }

    if (this.tieneCredencialesSupabase()) {
      const { url: url_supa, clave_api, bucket } = this.obtenerConfiguracionSupabase();
      try {
        const respuesta = await fetch(
          `${url_supa}/storage/v1/object/${encodeURIComponent(bucket)}/${clave}`,
          {
            method: 'HEAD',
            headers: {
              apikey: clave_api,
              Authorization: `Bearer ${clave_api}`,
            },
          },
        );
        if (respuesta.ok) {
          return true;
        }
      } catch {
        // continuar verificación local
      }
    }

    const directorios_candidatos = [
      this.obtenerDirectorioBaseLocal(),
      path.join(process.cwd(), 'uploads'),
    ];
    for (const directorio_base of directorios_candidatos) {
      const ruta_archivo = path.resolve(
        directorio_base,
        carpeta_limpia,
        nombre_limpio,
      );
      if (fs.existsSync(ruta_archivo) && fs.statSync(ruta_archivo).isFile()) {
        return true;
      }
    }

    return false;
  }

  private extraerClaveDesdeUrl(
    url?: string | null,
  ): { carpeta: string; nombre: string; clave: string } | null {
    const url_limpia = (url || '').trim();
    if (!url_limpia) {
      return null;
    }

    const sin_query = url_limpia.split(/[?#]/)[0].trim();
    if (!sin_query) {
      return null;
    }

    let ruta_relativa = '';

    if (sin_query.startsWith('http://') || sin_query.startsWith('https://')) {
      const url_publica_r2 = (process.env.R2_PUBLIC_URL || '')
        .trim()
        .replace(/\/+$/, '');

      if (url_publica_r2 && sin_query.startsWith(`${url_publica_r2}/`)) {
        ruta_relativa = sin_query.slice(url_publica_r2.length + 1);
      } else {
        const indice_api_uploads = sin_query.indexOf('/api/uploads/');
        const indice_uploads = sin_query.indexOf('/uploads/');
        if (indice_api_uploads !== -1) {
          ruta_relativa = sin_query.slice(
            indice_api_uploads + '/api/uploads/'.length,
          );
        } else if (indice_uploads !== -1) {
          ruta_relativa = sin_query.slice(indice_uploads + '/uploads/'.length);
        } else {
          try {
            const url_parseada = new URL(sin_query);
            const host = url_parseada.hostname.toLowerCase();
            if (
              host.endsWith('.r2.dev') ||
              host.endsWith('.r2.cloudflarestorage.com')
            ) {
              ruta_relativa = url_parseada.pathname.replace(/^\/+/, '');
            } else {
              return null;
            }
          } catch {
            return null;
          }
        }
      }
    } else if (sin_query.startsWith('/api/uploads/')) {
      ruta_relativa = sin_query.slice('/api/uploads/'.length);
    } else if (sin_query.startsWith('/uploads/')) {
      ruta_relativa = sin_query.slice('/uploads/'.length);
    } else {
      ruta_relativa = sin_query.replace(/^\/+/, '');
    }

    const segmentos_crudos = ruta_relativa
      .split('/')
      .filter(Boolean)
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      });

    if (segmentos_crudos.length < 2) {
      return null;
    }

    let carpeta_cruda = segmentos_crudos[0];
    let nombre_crudo = segmentos_crudos[1];

    const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
    if (
      segmentos_crudos.length === 3 &&
      nombre_bucket &&
      segmentos_crudos[0] === nombre_bucket
    ) {
      carpeta_cruda = segmentos_crudos[1];
      nombre_crudo = segmentos_crudos[2];
    } else if (segmentos_crudos.length > 2) {
      return null;
    }

    try {
      const carpeta = this.sanitizarSegmento(carpeta_cruda);
      const nombre = this.sanitizarSegmento(nombre_crudo);
      return {
        carpeta,
        nombre,
        clave: `${carpeta}/${nombre}`,
      };
    } catch {
      return null;
    }
  }

  async eliminarArchivoPorUrl(url?: string | null): Promise<boolean> {
    const url_limpia = (url || '').trim();
    if (!url_limpia) {
      return false;
    }

    await this.asegurarRespaldoR2Cargado();

    const extraido = this.extraerClaveDesdeUrl(url_limpia);
    if (!extraido) {
      this.registrador.warn(
        `No se pudo extraer una clave de archivo válida para eliminar desde la URL: "${url_limpia}"`,
      );
      return false;
    }

    const modo = this.obtenerModoActual();

    if (modo === 'r2') {
      if (this.tieneCredencialesR2()) {
        try {
          const cliente = this.obtenerClienteR2();
          const nombre_bucket = (process.env.R2_BUCKET_NAME || '').trim();
          await cliente.send(
            new DeleteObjectCommand({
              Bucket: nombre_bucket,
              Key: extraido.clave,
            }),
          );
          return true;
        } catch (error) {
          this.registrador.warn(
            `No se pudo eliminar el archivo ${extraido.clave} en Cloudflare R2 (${error instanceof Error ? error.message : 'error desconocido'}).`,
          );
          return false;
        }
      }
      this.registrador.warn(
        `STORAGE_MODE=r2 sin credenciales completas al intentar eliminar ${extraido.clave}; verificando almacenamiento local.`,
      );
    }

    if (modo === 'supabase' && this.tieneCredencialesSupabase()) {
      const {
        url: url_supa,
        clave_api,
        bucket,
      } = this.obtenerConfiguracionSupabase();
      try {
        const respuesta = await fetch(
          `${url_supa}/storage/v1/object/${encodeURIComponent(bucket)}/${extraido.clave}`,
          {
            method: 'DELETE',
            headers: {
              apikey: clave_api,
              Authorization: `Bearer ${clave_api}`,
            },
          },
        );
        if (respuesta.ok) {
          return true;
        }
        this.registrador.warn(
          `No se pudo eliminar el archivo ${extraido.clave} en Supabase Storage (HTTP ${respuesta.status}).`,
        );
        return false;
      } catch (error) {
        this.registrador.warn(
          `Error al eliminar el archivo ${extraido.clave} en Supabase Storage (${error instanceof Error ? error.message : 'error desconocido'}).`,
        );
        return false;
      }
    }

    const directorios_candidatos = Array.from(
      new Set([
        this.obtenerDirectorioBaseLocal(),
        path.join(process.cwd(), 'uploads'),
      ]),
    );

    let eliminado_local = false;
    for (const directorio_base of directorios_candidatos) {
      try {
        const raiz_resuelta = path.resolve(directorio_base);
        const ruta_archivo = path.resolve(
          directorio_base,
          extraido.carpeta,
          extraido.nombre,
        );

        if (
          !ruta_archivo.startsWith(`${raiz_resuelta}${path.sep}`) &&
          ruta_archivo !== raiz_resuelta
        ) {
          continue;
        }

        if (fs.existsSync(ruta_archivo) && fs.statSync(ruta_archivo).isFile()) {
          fs.unlinkSync(ruta_archivo);
          eliminado_local = true;
        }
      } catch (error) {
        this.registrador.warn(
          `No se pudo eliminar el archivo local ${extraido.clave} (${error instanceof Error ? error.message : 'error desconocido'}).`,
        );
      }
    }

    if (!eliminado_local) {
      this.registrador.warn(
        `El archivo local ${extraido.clave} no existía en disco al intentar eliminarlo.`,
      );
    }

    return eliminado_local;
  }

  private tieneCredencialesSupabase(): boolean {
    const { url, clave_api } = this.obtenerConfiguracionSupabase();
    return Boolean(url && clave_api);
  }

  private obtenerConfiguracionSupabase(): {
    url: string;
    clave_api: string;
    bucket: string;
  } {
    const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const clave_api = (
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      ''
    ).trim();
    const bucket = (
      process.env.SUPABASE_STORAGE_BUCKET || 'bumand-archivos'
    ).trim();
    return { url, clave_api, bucket };
  }

  private async asegurarBucketSupabase(
    url: string,
    clave_api: string,
    bucket: string,
  ): Promise<void> {
    if (this.buckets_supabase_asegurados.has(bucket)) {
      return;
    }

    const respuesta = await fetch(`${url}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        apikey: clave_api,
        Authorization: `Bearer ${clave_api}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: false,
      }),
    });

    if (respuesta.ok || respuesta.status === 409) {
      this.buckets_supabase_asegurados.add(bucket);
      return;
    }

    const cuerpo = await respuesta.text();
    if (
      cuerpo.toLowerCase().includes('already exists') ||
      cuerpo.toLowerCase().includes('duplicate')
    ) {
      this.buckets_supabase_asegurados.add(bucket);
      return;
    }

    throw new Error(
      `No se pudo asegurar el bucket Supabase "${bucket}" (HTTP ${respuesta.status}): ${cuerpo}`,
    );
  }

  private async guardarEnSupabase(
    clave: string,
    contenido: Buffer,
    tipo_contenido: string,
  ): Promise<void> {
    const { url, clave_api, bucket } = this.obtenerConfiguracionSupabase();
    await this.asegurarBucketSupabase(url, clave_api, bucket);

    const respuesta = await fetch(
      `${url}/storage/v1/object/${encodeURIComponent(bucket)}/${clave}`,
      {
        method: 'POST',
        headers: {
          apikey: clave_api,
          Authorization: `Bearer ${clave_api}`,
          'Content-Type': tipo_contenido,
          'x-upsert': 'true',
        },
        body: new Uint8Array(contenido),
      },
    );

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      throw new Error(
        `HTTP ${respuesta.status} al guardar en Supabase Storage: ${detalle}`,
      );
    }
  }

  private async obtenerDeSupabase(
    clave: string,
    tipo_por_defecto: string,
    nombre_limpio: string,
  ): Promise<ResultadoObtenerArchivo | null> {
    const { url, clave_api, bucket } = this.obtenerConfiguracionSupabase();
    try {
      const respuesta = await fetch(
        `${url}/storage/v1/object/${encodeURIComponent(bucket)}/${clave}`,
        {
          method: 'GET',
          headers: {
            apikey: clave_api,
            Authorization: `Bearer ${clave_api}`,
          },
        },
      );

      if (!respuesta.ok) {
        return null;
      }

      const array_buffer = await respuesta.arrayBuffer();
      return {
        buffer: Buffer.from(array_buffer),
        tipo_contenido: this.resolverTipoContenido(
          respuesta.headers.get('content-type'),
          nombre_limpio,
        ),
        nombre_archivo: nombre_limpio,
      };
    } catch {
      this.registrador.debug(
        `Archivo ${clave} no disponible en Supabase Storage, verificando respaldo local.`,
      );
      return null;
    }
  }

  private tieneCredencialesR2(): boolean {
    const endpoint = (process.env.R2_ENDPOINT || '').trim();
    const access_key_id = (process.env.R2_ACCESS_KEY_ID || '').trim();
    const secret_access_key = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
    const bucket_name = (process.env.R2_BUCKET_NAME || '').trim();

    return Boolean(
      endpoint && access_key_id && secret_access_key && bucket_name,
    );
  }

  private obtenerClienteR2(): S3Client {
    if (!this.cliente_s3) {
      this.cliente_s3 = new S3Client({
        region: 'auto',
        endpoint: (process.env.R2_ENDPOINT || '').trim(),
        credentials: {
          accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
          secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
        },
      });
    }
    return this.cliente_s3;
  }

  private sanitizarSegmento(segmento: string): string {
    const valor = (segmento || '').trim();
    if (
      !valor ||
      valor.includes('..') ||
      valor.includes('/') ||
      valor.includes('\\') ||
      valor.includes('\0')
    ) {
      throw new BadRequestException('Segmento de ruta no permitido');
    }
    const limpio = path.basename(valor).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!limpio || limpio === '.' || limpio === '..') {
      throw new BadRequestException('Nombre de archivo o carpeta inválido');
    }
    return limpio;
  }

  private extraerBufferArchivo(archivo: ArchivoSubidoEntrada): Buffer {
    if (Buffer.isBuffer(archivo.buffer)) {
      return archivo.buffer;
    }
    if (archivo.path && fs.existsSync(archivo.path)) {
      return fs.readFileSync(archivo.path);
    }
    return Buffer.alloc(0);
  }

  resolverTipoContenido(
    tipo_reportado: string | null | undefined,
    nombre_archivo: string,
  ): string {
    const mime_normalizado = (tipo_reportado || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const es_mime_generico =
      !mime_normalizado ||
      mime_normalizado === 'application/octet-stream' ||
      mime_normalizado === 'binary/octet-stream' ||
      mime_normalizado === 'application/unknown' ||
      mime_normalizado === 'unknown/unknown' ||
      mime_normalizado === '*/*';

    if (es_mime_generico) {
      return this.inferirTipoContenido(nombre_archivo);
    }

    return (tipo_reportado || '').trim();
  }

  inferirTipoContenido(nombre_archivo: string): string {
    const extension = path.extname(nombre_archivo || '').toLowerCase();
    return MAPA_TIPOS_MIME[extension] || 'application/octet-stream';
  }
}
