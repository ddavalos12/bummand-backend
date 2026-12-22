import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

export const CLAVE_CONFIGURACION_R2_RESPALDO = 'almacenamiento_r2_respaldo';

export interface ConfiguracionR2RespaldoJson {
  storage_mode?: string;
  r2_account_id?: string;
  r2_endpoint?: string;
  r2_bucket_name?: string;
  r2_access_key_id?: string;
  r2_secret_access_key?: string;
  r2_public_url?: string;
}

const registrador = new Logger('ConfiguracionR2Respaldo');

let estado_respaldo_r2: 'pendiente' | 'aplicado' | 'no_disponible' = 'pendiente';
let promesa_carga_respaldo_r2: Promise<boolean> | null = null;

function leerTexto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : '';
}

function tieneVariablesEntornoR2Completas(): boolean {
  return Boolean(
    (process.env.R2_ACCESS_KEY_ID || '').trim() &&
      (process.env.R2_SECRET_ACCESS_KEY || '').trim() &&
      (process.env.R2_BUCKET_NAME || '').trim(),
  );
}

function esModoLocalExplicito(): boolean {
  const modo = (process.env.STORAGE_MODE || '').trim().toLowerCase();
  return modo === 'local' || modo === 'desktop';
}

function normalizarValorJson(
  valor_bruto: unknown,
): ConfiguracionR2RespaldoJson | null {
  if (!valor_bruto) {
    return null;
  }

  if (typeof valor_bruto === 'string') {
    try {
      const parseado: unknown = JSON.parse(valor_bruto);
      if (parseado && typeof parseado === 'object' && !Array.isArray(parseado)) {
        return parseado as ConfiguracionR2RespaldoJson;
      }
      return null;
    } catch {
      return null;
    }
  }

  if (typeof valor_bruto === 'object' && !Array.isArray(valor_bruto)) {
    return valor_bruto as ConfiguracionR2RespaldoJson;
  }

  return null;
}

function aplicarConfiguracionR2EnEntorno(
  configuracion: ConfiguracionR2RespaldoJson,
): boolean {
  const r2_account_id = leerTexto(configuracion.r2_account_id);
  const r2_endpoint =
    leerTexto(configuracion.r2_endpoint) ||
    (r2_account_id ? `https://${r2_account_id}.r2.cloudflarestorage.com` : '');
  const r2_bucket_name = leerTexto(configuracion.r2_bucket_name);
  const r2_access_key_id = leerTexto(configuracion.r2_access_key_id);
  const r2_secret_access_key = leerTexto(configuracion.r2_secret_access_key);
  const r2_public_url = leerTexto(configuracion.r2_public_url);
  const storage_mode = leerTexto(configuracion.storage_mode) || 'r2';

  if (
    !r2_endpoint ||
    !r2_bucket_name ||
    !r2_access_key_id ||
    !r2_secret_access_key
  ) {
    return false;
  }

  process.env.STORAGE_MODE = storage_mode;

  if (r2_account_id && !(process.env.R2_ACCOUNT_ID || '').trim()) {
    process.env.R2_ACCOUNT_ID = r2_account_id;
  }
  if (!(process.env.R2_ENDPOINT || '').trim()) {
    process.env.R2_ENDPOINT = r2_endpoint;
  }
  if (!(process.env.R2_BUCKET_NAME || '').trim()) {
    process.env.R2_BUCKET_NAME = r2_bucket_name;
  }
  if (!(process.env.R2_ACCESS_KEY_ID || '').trim()) {
    process.env.R2_ACCESS_KEY_ID = r2_access_key_id;
  }
  if (!(process.env.R2_SECRET_ACCESS_KEY || '').trim()) {
    process.env.R2_SECRET_ACCESS_KEY = r2_secret_access_key;
  }
  if (r2_public_url && !(process.env.R2_PUBLIC_URL || '').trim()) {
    process.env.R2_PUBLIC_URL = r2_public_url;
  }

  return true;
}

/**
 * Respaldo temporal de configuración R2 desde PostgreSQL mientras no se definan
 * las variables R2_* en Vercel. Retirable eliminando este archivo y su llamada en AlmacenamientoServicio.
 */
export async function cargarRespaldoR2DesdeBd(
  data_source?: DataSource | null,
): Promise<boolean> {
  if (tieneVariablesEntornoR2Completas() || esModoLocalExplicito()) {
    return false;
  }

  if (estado_respaldo_r2 === 'no_disponible') {
    return false;
  }

  if (promesa_carga_respaldo_r2) {
    return promesa_carga_respaldo_r2;
  }

  if (
    !data_source ||
    data_source.isInitialized === false ||
    typeof data_source.query !== 'function'
  ) {
    return false;
  }

  promesa_carga_respaldo_r2 = (async (): Promise<boolean> => {
    try {
      const filas: unknown = await data_source.query(
        'SELECT valor_json FROM configuraciones_institucionales WHERE clave = $1 LIMIT 1',
        [CLAVE_CONFIGURACION_R2_RESPALDO],
      );

      const primera_fila = Array.isArray(filas)
        ? (filas[0] as { valor_json?: unknown } | undefined)
        : undefined;
      const configuracion = normalizarValorJson(primera_fila?.valor_json);

      if (!configuracion || !aplicarConfiguracionR2EnEntorno(configuracion)) {
        estado_respaldo_r2 = 'no_disponible';
        return false;
      }

      estado_respaldo_r2 = 'aplicado';
      registrador.log(
        'Configuración de respaldo Cloudflare R2 cargada desde base de datos.',
      );
      return true;
    } catch (error: unknown) {
      const mensaje =
        error instanceof Error ? error.message : 'error desconocido';
      registrador.warn(
        `No se pudo consultar el respaldo de configuración R2 en base de datos (${mensaje}).`,
      );
      return false;
    } finally {
      promesa_carga_respaldo_r2 = null;
    }
  })();

  return promesa_carga_respaldo_r2;
}

export function reiniciarCacheRespaldoR2(): void {
  estado_respaldo_r2 = 'pendiente';
  promesa_carga_respaldo_r2 = null;
}
