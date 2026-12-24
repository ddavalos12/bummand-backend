import { Controller, Get, Options, Param, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AlmacenamientoServicio } from './almacenamiento.servicio';

@ApiTags('Sistema')
@Controller(['uploads', 'api/uploads'])
export class AlmacenamientoControlador {
  constructor(
    private readonly almacenamiento_servicio: AlmacenamientoServicio,
  ) {}

  private aplicarCabecerasCors(
    solicitud: Request,
    respuesta: Response,
  ): void {
    const origen = solicitud?.headers?.origin;
    if (typeof origen === 'string' && origen.trim()) {
      respuesta.setHeader('Access-Control-Allow-Origin', origen.trim());
      respuesta.setHeader('Vary', 'Origin');
    } else {
      respuesta.removeHeader('Access-Control-Allow-Credentials');
      respuesta.setHeader('Access-Control-Allow-Origin', '*');
    }
    respuesta.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    respuesta.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, Accept, Origin, Range',
    );
    respuesta.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Type, Content-Length, Content-Disposition, ETag',
    );
    respuesta.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }

  @Options(':carpeta/:nombre')
  @ApiOperation({
    summary: 'Responder preflight CORS para archivos almacenados',
  })
  manejarPreflight(
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): void {
    this.aplicarCabecerasCors(solicitud, respuesta);
    respuesta.setHeader('Access-Control-Max-Age', '86400');
    respuesta.status(204).end();
  }

  @Get(':carpeta/:nombre')
  @ApiOperation({
    summary: 'Descargar o visualizar archivo almacenado (Cloudflare R2 o Disco Local)',
  })
  @ApiParam({ name: 'carpeta', description: 'Carpeta lógica del archivo' })
  @ApiParam({ name: 'nombre', description: 'Nombre del archivo' })
  @ApiResponse({ status: 200, description: 'Contenido binario del archivo.' })
  @ApiResponse({ status: 404, description: 'Archivo no encontrado.' })
  async servirArchivo(
    @Param('carpeta') carpeta: string,
    @Param('nombre') nombre: string,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    const archivo = await this.almacenamiento_servicio.obtenerArchivo(
      carpeta,
      nombre,
    );
    const tipo_contenido = this.almacenamiento_servicio.resolverTipoContenido(
      archivo.tipo_contenido,
      archivo.nombre_archivo,
    );

    this.aplicarCabecerasCors(solicitud, respuesta);
    respuesta.setHeader('Content-Type', tipo_contenido);
    respuesta.setHeader(
      'Content-Disposition',
      `inline; filename="${archivo.nombre_archivo}"`,
    );
    respuesta.setHeader('Cache-Control', 'public, max-age=3600');
    respuesta.status(200).send(archivo.buffer);
  }
}
