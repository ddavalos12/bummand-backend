import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Browser, HTTPRequest, LaunchOptions } from 'puppeteer-core';

export type ModoNavegadorPdf = 'cloud' | 'local';

export interface DiagnosticoPuppeteer {
  ultimo_error_puppeteer: string | null;
  ultimo_exito_puppeteer: string | null;
  chromium_bin_detectado: boolean;
  ruta_bin_chromium: string | null;
  modo_puppeteer: ModoNavegadorPdf;
  arquitectura: string;
}

export interface OpcionesGeneracionPdf {
  landscape?: boolean;
  format?: 'A4' | 'Letter';
  margin?: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
  timeout_ms?: number;
}

interface ModuloPuppeteerCore {
  launch: (opciones?: LaunchOptions) => Promise<Browser>;
}

interface ModuloSparticuzChromium {
  args?: string[];
  headless?: boolean | 'shell';
  setGraphicsMode?: boolean;
  executablePath: (input?: string) => Promise<string>;
}

const ARGUMENTOS_BASE_SEGURIDAD: readonly string[] = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
];

const RUTAS_NAVEGADOR_LOCAL: readonly string[] = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

const TIPOS_RECURSOS_BLOQUEABLES = new Set<string>([
  'image',
  'font',
  'media',
  'stylesheet',
]);

const VERSION_CHROMIUM_RESPALDO = '153.0.0';

let ultimo_error_puppeteer_memoria: string | null = null;
let ultimo_exito_puppeteer_memoria: string | null = null;

export function sanitizarMensajeErrorPuppeteer(mensaje: unknown): string {
  const texto = String(mensaje ?? 'Error desconocido en Chromium')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTADO]')
    .replace(/https?:\/\/[^:\s'"]+:[^@\s'"]+@/gi, 'https://[REDACTADO]@')
    .replace(/(bearer\s+)[a-z0-9._-]+/gi, '$1[REDACTADO]')
    .replace(/(password|contrasena|secret|token|key)=[^\s&;]+/gi, '$1=[REDACTADO]')
    .replace(/\s+/g, ' ')
    .trim();
  return texto.length > 400 ? `${texto.slice(0, 397)}...` : texto;
}

export function resolverDirectorioBinChromium(): string | null {
  const candidatos = new Set<string>([
    path.join(process.cwd(), 'node_modules', '@sparticuz', 'chromium', 'bin'),
    '/var/task/node_modules/@sparticuz/chromium/bin',
    path.join(__dirname, '..', 'node_modules', '@sparticuz', 'chromium', 'bin'),
    path.join(__dirname, '..', '..', 'node_modules', '@sparticuz', 'chromium', 'bin'),
    path.join(__dirname, '..', '..', '..', 'node_modules', '@sparticuz', 'chromium', 'bin'),
  ]);

  try {
    const ruta_pkg = require.resolve('@sparticuz/chromium/package.json');
    if (ruta_pkg) {
      candidatos.add(path.join(path.dirname(ruta_pkg), 'bin'));
    }
  } catch {
    // Puede fallar si @sparticuz/chromium está en un mock de pruebas o sin package.json exportado
  }

  for (const ruta of candidatos) {
    try {
      if (fs.existsSync(ruta) && fs.existsSync(path.join(ruta, 'chromium.br'))) {
        return ruta;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function detectarBinChromiumDisponible(): boolean {
  if (resolverDirectorioBinChromium()) {
    return true;
  }
  try {
    return fs.existsSync(path.join(os.tmpdir(), 'chromium'));
  } catch {
    return false;
  }
}

export function obtenerModoPuppeteerActual(): ModoNavegadorPdf {
  const modo_configurado = (process.env.PUPPETEER_MODE || '')
    .trim()
    .toLowerCase();

  if (modo_configurado === 'cloud' || modo_configurado === 'nube') {
    return 'cloud';
  }
  if (modo_configurado === 'local' || modo_configurado === 'desktop') {
    return 'local';
  }
  return process.env.VERCEL === '1' ? 'cloud' : 'local';
}

export function obtenerDiagnosticoPuppeteer(): DiagnosticoPuppeteer {
  const ruta_bin_chromium = resolverDirectorioBinChromium();
  let chromium_bin_detectado = Boolean(ruta_bin_chromium);
  if (!chromium_bin_detectado) {
    try {
      chromium_bin_detectado = fs.existsSync(path.join(os.tmpdir(), 'chromium'));
    } catch {
      chromium_bin_detectado = false;
    }
  }

  return {
    ultimo_error_puppeteer: ultimo_error_puppeteer_memoria,
    ultimo_exito_puppeteer: ultimo_exito_puppeteer_memoria,
    chromium_bin_detectado,
    ruta_bin_chromium,
    modo_puppeteer: obtenerModoPuppeteerActual(),
    arquitectura: process.arch,
  };
}

export function reiniciarDiagnosticoPuppeteer(): void {
  ultimo_error_puppeteer_memoria = null;
  ultimo_exito_puppeteer_memoria = null;
}

function obtenerUrlPackChromiumOficial(): string {
  let version = VERSION_CHROMIUM_RESPALDO;
  try {
    const ruta_pkg = require.resolve('@sparticuz/chromium/package.json');
    const contenido = JSON.parse(fs.readFileSync(ruta_pkg, 'utf8')) as {
      version?: string;
    };
    if (contenido?.version && /^\d+\.\d+\.\d+/.test(contenido.version)) {
      version = contenido.version.trim();
    }
  } catch {
    // Usar versión declarada en package.json
  }
  const arquitectura = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `https://github.com/Sparticuz/chromium/releases/download/v${version}/chromium-v${version}-pack.${arquitectura}.tar`;
}

async function importarModuloDinamicoNativo<T>(especificador: string): Promise<T> {
  // Evita que Webpack transforme import() en __webpack_require__ cuando se requiere ESM nativo
  const importador = new Function('mod', 'return import(mod)') as (
    mod: string,
  ) => Promise<T>;
  return importador(especificador);
}

@Injectable()
export class NavegadorPdfServicio {
  private readonly registrador = new Logger(NavegadorPdfServicio.name);
  private cola_ejecucion: Promise<unknown> = Promise.resolve();
  private cliente_puppeteer_cache: ModuloPuppeteerCore | null = null;
  private cliente_chromium_cache: ModuloSparticuzChromium | null = null;

  obtenerModoActual(): ModoNavegadorPdf {
    return obtenerModoPuppeteerActual();
  }

  obtenerDiagnostico(): DiagnosticoPuppeteer {
    return obtenerDiagnosticoPuppeteer();
  }

  async ejecutarConNavegador<T>(
    trabajo: (navegador: Browser) => Promise<T>,
  ): Promise<T> {
    const tarea_actual = this.cola_ejecucion
      .catch(() => undefined)
      .then(async () => {
        const navegador = await this.lanzarNavegador();
        try {
          return await trabajo(navegador);
        } finally {
          let temporizador: ReturnType<typeof setTimeout> | undefined;
          try {
            const cierre_seguro = (async () => {
              if (typeof navegador.pages === 'function') {
                const paginas = await navegador.pages().catch(() => []);
                await Promise.all(
                  paginas.map((p) =>
                    typeof p.close === 'function' ? p.close().catch(() => {}) : Promise.resolve(),
                  ),
                );
              }
              await navegador.close().catch(() => {});
            })();

            await Promise.race([
              cierre_seguro,
              new Promise<void>((resolver) => {
                temporizador = setTimeout(resolver, 3000);
                temporizador.unref?.();
              }),
            ]);
          } finally {
            if (temporizador) {
              clearTimeout(temporizador);
            }
          }
        }
      });

    this.cola_ejecucion = tarea_actual.then(
      () => undefined,
      () => undefined,
    );

    return tarea_actual;
  }

  async generarPdfDesdeHtml(
    html: string,
    opciones?: OpcionesGeneracionPdf,
  ): Promise<Buffer> {
    const modo_actual = this.obtenerModoActual();
    const tiempo_limite =
      opciones?.timeout_ms ?? (modo_actual === 'cloud' ? 45000 : 120000);
    const bloquear_externos = this.debeBloquearRecursosExternos(modo_actual);

    try {
      const resultado = await this.ejecutarConNavegador(async (navegador) => {
        const pagina = await navegador.newPage();
        try {
          if (typeof pagina.setDefaultTimeout === 'function') {
            pagina.setDefaultTimeout(tiempo_limite);
          }

          if (
            bloquear_externos &&
            typeof pagina.setRequestInterception === 'function' &&
            typeof pagina.on === 'function'
          ) {
            await pagina.setRequestInterception(true);
            pagina.on('request', (solicitud: HTTPRequest) => {
              const url_solicitud = solicitud.url() || '';
              const tipo_recurso = solicitud.resourceType();

              if (
                url_solicitud.startsWith('data:') ||
                url_solicitud.startsWith('about:') ||
                tipo_recurso === 'document'
              ) {
                void solicitud.continue().catch(() => {});
                return;
              }

              const es_http_externo =
                url_solicitud.startsWith('http://') ||
                url_solicitud.startsWith('https://');

              if (
                es_http_externo &&
                TIPOS_RECURSOS_BLOQUEABLES.has(tipo_recurso)
              ) {
                void solicitud.abort().catch(() => {});
                return;
              }

              void solicitud.continue().catch(() => {});
            });
          }

          await pagina.setContent(html, {
            waitUntil: 'domcontentloaded',
            timeout: tiempo_limite,
          });

          const bufer = await pagina.pdf({
            format: opciones?.format ?? 'A4',
            landscape: opciones?.landscape ?? false,
            printBackground: true,
            margin: opciones?.margin ?? {
              top: '15mm',
              right: '15mm',
              bottom: '15mm',
              left: '15mm',
            },
            timeout: tiempo_limite,
          });

          return Buffer.from(bufer);
        } finally {
          if (typeof pagina.close === 'function') {
            await pagina.close().catch(() => {});
          }
        }
      });

      ultimo_error_puppeteer_memoria = null;
      ultimo_exito_puppeteer_memoria = new Date().toISOString();
      return resultado;
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : String(error);
      ultimo_error_puppeteer_memoria = sanitizarMensajeErrorPuppeteer(mensaje);
      this.registrador.error(
        `Fallo en Chromium (${modo_actual}): ${ultimo_error_puppeteer_memoria}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException(
        `El motor de generación PDF (Chromium) no está disponible en este entorno: ${mensaje}`,
      );
    }
  }

  private debeBloquearRecursosExternos(modo: ModoNavegadorPdf): boolean {
    const configuracion_bloqueo = (
      process.env.PUPPETEER_BLOQUEAR_RECURSOS_EXTERNOS || ''
    )
      .trim()
      .toLowerCase();

    if (configuracion_bloqueo === 'false') {
      return false;
    }
    if (configuracion_bloqueo === 'true') {
      return true;
    }
    return modo === 'cloud';
  }

  private async lanzarNavegador(): Promise<Browser> {
    const modo = this.obtenerModoActual();
    if (modo === 'cloud') {
      return this.lanzarNavegadorCloud();
    }
    return this.lanzarNavegadorLocal();
  }

  private async obtenerClientePuppeteerCore(): Promise<ModuloPuppeteerCore> {
    if (!this.cliente_puppeteer_cache) {
      let modulo: {
        default?: ModuloPuppeteerCore;
      } & ModuloPuppeteerCore;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        modulo = require('puppeteer-core') as {
          default?: ModuloPuppeteerCore;
        } & ModuloPuppeteerCore;
      } catch (error: unknown) {
        const codigo = (error as { code?: string })?.code;
        if (codigo !== 'ERR_REQUIRE_ESM') {
          throw error;
        }
        modulo = await importarModuloDinamicoNativo<
          { default?: ModuloPuppeteerCore } & ModuloPuppeteerCore
        >('puppeteer-core');
      }
      this.cliente_puppeteer_cache = modulo.default || modulo;
    }
    return this.cliente_puppeteer_cache;
  }

  private async obtenerClienteChromium(): Promise<ModuloSparticuzChromium> {
    if (!this.cliente_chromium_cache) {
      let modulo: {
        default?: ModuloSparticuzChromium;
      } & ModuloSparticuzChromium;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        modulo = require('@sparticuz/chromium') as {
          default?: ModuloSparticuzChromium;
        } & ModuloSparticuzChromium;
      } catch (error: unknown) {
        const codigo = (error as { code?: string })?.code;
        if (codigo !== 'ERR_REQUIRE_ESM') {
          throw error;
        }
        modulo = await importarModuloDinamicoNativo<
          { default?: ModuloSparticuzChromium } & ModuloSparticuzChromium
        >('@sparticuz/chromium');
      }
      this.cliente_chromium_cache = modulo.default || modulo;
    }
    return this.cliente_chromium_cache;
  }

  private async resolverEjecutableCloud(
    cliente_chromium: ModuloSparticuzChromium,
  ): Promise<string> {
    const ruta_override = (process.env.PUPPETEER_EXECUTABLE_PATH || '').trim();
    if (ruta_override && fs.existsSync(ruta_override)) {
      return ruta_override;
    }

    const ruta_bin_personalizada = (
      process.env.PUPPETEER_CHROMIUM_PACK_URL || ''
    ).trim();
    if (ruta_bin_personalizada) {
      return cliente_chromium.executablePath(ruta_bin_personalizada);
    }

    const ruta_bin_detectada = resolverDirectorioBinChromium();
    try {
      return await cliente_chromium.executablePath();
    } catch (error_defecto) {
      if (ruta_bin_detectada) {
        try {
          return await cliente_chromium.executablePath(ruta_bin_detectada);
        } catch (error_bin) {
          this.registrador.warn(
            `Fallo al extraer Chromium desde ${ruta_bin_detectada}: ${sanitizarMensajeErrorPuppeteer(error_bin)}`,
          );
        }
      }

      if (process.env.VERCEL === '1') {
        const url_pack = obtenerUrlPackChromiumOficial();
        this.registrador.warn(
          `Binario local de @sparticuz/chromium no disponible; intentando descarga de respaldo desde release oficial.`,
        );
        return cliente_chromium.executablePath(url_pack);
      }

      throw error_defecto;
    }
  }

  private async lanzarNavegadorCloud(): Promise<Browser> {
    const cliente_puppeteer = await this.obtenerClientePuppeteerCore();
    const cliente_chromium = await this.obtenerClienteChromium();

    const descriptor_graficos = Object.getOwnPropertyDescriptor(
      cliente_chromium,
      'setGraphicsMode',
    );
    if (
      descriptor_graficos?.set ||
      typeof cliente_chromium.setGraphicsMode === 'boolean'
    ) {
      try {
        cliente_chromium.setGraphicsMode = false;
      } catch {
        // Ignorar si un entorno de prueba congela el mock
      }
    }

    const ruta_ejecutable = await this.resolverEjecutableCloud(cliente_chromium);

    const argumentos_cloud_seguridad = [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
    ];
    const argumentos_deduplicados = Array.from(
      new Set([
        ...(cliente_chromium.args || []),
        ...argumentos_cloud_seguridad,
      ]),
    );

    const timeout_lanzamiento =
      Number(process.env.PUPPETEER_LAUNCH_TIMEOUT_MS) || 30000;

    return cliente_puppeteer.launch({
      args: argumentos_deduplicados,
      defaultViewport: {
        width: 1280,
        height: 1024,
        deviceScaleFactor: 1,
      },
      executablePath: ruta_ejecutable,
      headless: cliente_chromium.headless ?? 'shell',
      timeout: timeout_lanzamiento,
    });
  }

  private async lanzarNavegadorLocal(): Promise<Browser> {
    const cliente_puppeteer = await this.obtenerClientePuppeteerCore();
    const rutas_candidatas: (string | undefined)[] = [
      (process.env.PUPPETEER_EXECUTABLE_PATH || '').trim() || undefined,
      (process.env.CHROME_BIN || '').trim() || undefined,
      ...RUTAS_NAVEGADOR_LOCAL,
    ];

    let ruta_ejecutable: string | undefined;

    for (const ruta of rutas_candidatas) {
      if (ruta && fs.existsSync(ruta)) {
        ruta_ejecutable = ruta;
        break;
      }
    }

    const modulo_puppeteer_local = this.cargarPuppeteerLocalOpcional();

    if (!ruta_ejecutable && modulo_puppeteer_local?.executablePath) {
      try {
        const ruta_cache_local = modulo_puppeteer_local.executablePath();
        if (ruta_cache_local && fs.existsSync(ruta_cache_local)) {
          ruta_ejecutable = ruta_cache_local;
        }
      } catch {
        this.registrador.debug(
          'No se pudo resolver executablePath desde puppeteer local opcional',
        );
      }
    }

    const opciones_lanzamiento: LaunchOptions = {
      headless: true,
      args: [...ARGUMENTOS_BASE_SEGURIDAD],
    };

    if (ruta_ejecutable) {
      opciones_lanzamiento.executablePath = ruta_ejecutable;
    }

    try {
      return await cliente_puppeteer.launch(opciones_lanzamiento);
    } catch (error_core) {
      if (modulo_puppeteer_local?.launch) {
        const opciones_fallback = { ...opciones_lanzamiento };
        delete opciones_fallback.executablePath;
        return await modulo_puppeteer_local.launch(opciones_fallback);
      }
      throw error_core;
    }
  }

  private cargarPuppeteerLocalOpcional(): {
    executablePath?: () => string;
    launch?: (opciones?: LaunchOptions) => Promise<Browser>;
  } | null {
    try {
      const requerir_dinamico = eval('require') as NodeRequire;
      const modulo = requerir_dinamico('puppeteer') as {
        default?: {
          executablePath?: () => string;
          launch?: (opciones?: LaunchOptions) => Promise<Browser>;
        };
        executablePath?: () => string;
        launch?: (opciones?: LaunchOptions) => Promise<Browser>;
      };
      return modulo.default || modulo;
    } catch {
      return null;
    }
  }
}
