import { ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import {
  PdfServicio,
  separarNombresYApellidos,
  CATALOGO_FIRMANTES_INSTITUCIONALES,
} from './pdf.servicio';
import {
  NavegadorPdfServicio,
  obtenerDiagnosticoPuppeteer,
  reiniciarDiagnosticoPuppeteer,
  resolverDirectorioBinChromium,
} from './navegador-pdf.servicio';
import { AppControlador } from '../../app.controlador';
import { AppServicio } from '../../app.servicio';
import { ExportarF03PdfDto } from './dtos/exportar-f03-pdf.dto';
import { GuardarFormularioF03Dto } from '../evaluaciones/dtos/guardar-formulario-f03.dto';
import { SubirDocumentoFirmadoF03Dto } from '../evaluaciones/dtos/subir-documento-firmado-f03.dto';
import { EstadoSolicitud } from '../pasajes/entidades/solicitud-pasaje.entidad';

describe('PdfServicio - Planillas Oficiales de Donación (Refrigerio y Transporte)', () => {
  let servicio: PdfServicio;

  const crearConstructorConsultaMock = <T>(datos: T[]) => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(datos),
  });

  beforeEach(() => {
    servicio = new PdfServicio();
  });

  describe('separarNombresYApellidos y ordenamiento alfabético por apellido', () => {
    it('separa correctamente nombres de 4 y 3 palabras y aplica fallback seguro para menos de 3 palabras', () => {
      expect(separarNombresYApellidos('Nilda Amalia Churata Paye')).toEqual({
        nombres: 'Nilda Amalia',
        apellidos: 'Churata Paye',
      });

      expect(servicio.separarNombresYApellidos('Joel Mamani Quispe')).toEqual({
        nombres: 'Joel',
        apellidos: 'Mamani Quispe',
      });

      expect(servicio.separarNombresYApellidos('Ana Condori')).toEqual({
        nombres: 'Ana',
        apellidos: 'Condori',
      });

      expect(servicio.separarNombresYApellidos('Samuel')).toEqual({
        nombres: 'Samuel',
        apellidos: '',
      });

      expect(servicio.separarNombresYApellidos('   ')).toEqual({
        nombres: '',
        apellidos: '',
      });
    });

    it('ordena alfabéticamente por APELLIDOS y usa NOMBRES como criterio de desempate', () => {
      const desordenados = [
        servicio.separarNombresYApellidos('Joel Alex Quisbert Alanoca'),
        servicio.separarNombresYApellidos('Maria Belen Condori Quispe'),
        servicio.separarNombresYApellidos('Juan Carlos Aruquipa Mamani'),
        servicio.separarNombresYApellidos('Ana Lucia Condori Quispe'),
      ];

      const ordenados = servicio.ordenarBecariosPorApellido(desordenados);

      expect(ordenados.map((b) => `${b.apellidos}, ${b.nombres}`)).toEqual([
        'Aruquipa Mamani, Juan Carlos',
        'Condori Quispe, Ana Lucia',
        'Condori Quispe, Maria Belen',
        'Quisbert Alanoca, Joel Alex',
      ]);
    });
  });

  describe('Donación para refrigerio BUMAN-D', () => {
    it('consolida por responsable único receptor del reembolso, formatea montos en bolivianos y usa firmantes por defecto (Pamela + Samuel) sin columna FIRMA', () => {
      const html = servicio.generarDonacionRefrigerioHtml({
        mes: '2026-12',
        con_firma: 'false',
        refrigerios: [
          {
            becario_receptor_devolucion_nombre: 'Nilda Amalia Churata Paye',
            becario_encargado_1_nombre: 'Nilda Amalia Churata Paye',
            becario_encargado_2_nombre: 'Joel Mamani Quispe',
            monto_devolucion_bs: 94,
            costo_total_bs: 94,
            estado_reposicion: 'aprobado_administracion',
          },
          {
            becario_receptor_devolucion_nombre: 'Nilda Amalia Churata Paye',
            monto_devolucion_bs: 50,
            costo_total_bs: 50,
            estado_reposicion: 'aprobado_administracion',
          },
          {
            becario_receptor_devolucion_nombre: null,
            becario_encargado_1_nombre: 'Maria Belen Condori Quispe',
            monto_devolucion_bs: 0,
            costo_total_bs: 94,
            estado_reposicion: 'revisado_supervisor',
          },
          {
            becario_receptor_devolucion_nombre: 'Becario Rechazado Prueba',
            monto_devolucion_bs: 115,
            costo_total_bs: 115,
            estado_reposicion: 'rechazado',
          },
        ],
      });

      expect(html).toContain('Donación para refrigerio BUMAN-D');
      expect(html).toContain('Reuniones Escuela de Líderes');
      expect(html).toContain('Diciembre');
      expect(html).toContain('Nilda Amalia Churata Paye');
      expect(html).toContain('Maria Belen Condori Quispe');
      expect(html).not.toContain('Becario Rechazado Prueba');
      expect(html).toContain('144,00');
      expect(html).toContain('94,00');
      expect(html).toContain('TOTAL GASTO POR REFRIGERIO');
      expect(html).toContain('238,00');
      expect(html).not.toContain('<th class="col-firma">FIRMA</th>');
      expect(html).toContain(
        'El presente detalle consolida los gastos de refrigerio de las reuniones BUMAN-D.',
      );
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.pamela.nombre);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.pamela.cargo);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.samuel.nombre);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.samuel.cargo);
    });

    it('incluye la columna FIRMA cuando con_firma=true, permite elegir Ruth/Pamela/Samuel y genera tabla válida con total 0,00 si no hay registros', () => {
      const html = servicio.generarDonacionRefrigerioHtml({
        fecha_inicio: '2026-11-01',
        fecha_fin: '2026-11-30',
        con_firma: 'true',
        firmante_1: 'ruth',
        firmante_2: 'pamela',
        refrigerios: [],
      });

      expect(html).toContain('Noviembre');
      expect(html).toContain('<th class="col-firma">FIRMA</th>');
      expect(html).toContain('TOTAL GASTO POR REFRIGERIO');
      expect(html).toContain('0,00');
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.ruth.nombre);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.ruth.cargo);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.pamela.nombre);
      expect(html).toContain(CATALOGO_FIRMANTES_INSTITUCIONALES.pamela.cargo);
    });

    it('genera el PDF y asigna el nombre de archivo oficial ConFirma o SinFirma', async () => {
      const qb_mock = crearConstructorConsultaMock([
        {
          id: 1,
          becario_receptor_devolucion_nombre: 'Nilda Amalia Churata Paye',
          monto_devolucion_bs: 94,
          costo_total_bs: 94,
          estado_reposicion: 'aprobado_administracion',
        },
      ]);
      const servicio_con_repos = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb_mock) } as never,
      );

      jest
        .spyOn(servicio_con_repos, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_REFRIGERIO'));

      const resultado = await servicio_con_repos.generarDonacionRefrigerioPdf({
        mes: '2026-12',
        con_firma: 'true',
        firmante_1: 'ruth',
        firmante_2: 'samuel',
      });

      expect(resultado.nombre_archivo).toBe(
        'Donacion_Refrigerio_BUMAND_Diciembre_ConFirma.pdf',
      );
      expect(resultado.bufer.toString()).toBe('PDF_REFRIGERIO');
    });
  });

  describe('Donación para transporte BUMAN-D', () => {
    it('incluye a TODOS los becarios (incluso con 0,00), suma solicitudes en borrador, excluye rechazadas, ordena por apellido, calcula el 80% exacto SIN descontar multas y alterna la columna FIRMA', () => {
      const becarios_mock = [
        { id: 1, nombre: 'Joel Alex Quisbert Alanoca' },
        { id: 2, nombre: 'Juan Carlos Aruquipa Mamani' },
        { id: 3, nombre: 'Maria Belen Condori Quispe' },
        { id: 4, nombre: 'Pedro Luis Torrez Mamani' },
      ];

      const recorridos_mock = [
        {
          id: 10,
          tarifa: 1000,
          solicitud: {
            becario_id: 2,
            estado: EstadoSolicitud.APROBADO,
          },
        },
        {
          id: 11,
          tarifa: 556.25,
          solicitud: {
            becario_id: 3,
            estado: EstadoSolicitud.APROBADO_ADMINISTRACION,
          },
        },
        {
          id: 12,
          tarifa: 500,
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.BORRADOR,
          },
        },
        {
          id: 13,
          tarifa: 300,
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.RECHAZADO,
          },
        },
      ];

      const html_sin_firma = servicio.generarDonacionTransporteHtml({
        mes: '2026-11',
        con_firma: 'false',
        firmante_1: 'ruth',
        firmante_2: 'samuel',
        becarios: becarios_mock as never,
        recorridos: recorridos_mock as never,
      });

      expect(html_sin_firma).toContain('Donación para transporte BUMAN-D');
      expect(html_sin_firma).toContain('Noviembre');
      expect(html_sin_firma).not.toContain('<th class="col-firma">FIRMA</th>');

      const pos_aruquipa = html_sin_firma.indexOf('Aruquipa Mamani');
      const pos_condori = html_sin_firma.indexOf('Condori Quispe');
      const pos_quisbert = html_sin_firma.indexOf('Quisbert Alanoca');
      const pos_torrez = html_sin_firma.indexOf('Torrez Mamani');
      expect(pos_aruquipa).toBeGreaterThan(-1);
      expect(pos_condori).toBeGreaterThan(pos_aruquipa);
      expect(pos_quisbert).toBeGreaterThan(pos_condori);
      expect(pos_torrez).toBeGreaterThan(pos_quisbert);

      expect(html_sin_firma).toContain('800,00');
      expect(html_sin_firma).toContain('445,00');
      expect(html_sin_firma).toContain('400,00');
      expect(html_sin_firma).toContain('0,00');
      expect(html_sin_firma).toContain('Total General Bs.');
      expect(html_sin_firma).toContain('1.645,00');
      expect(html_sin_firma).toContain(
        'El presente detalle consolida los gastos de transporte de los BUMAN-D para el cumplimiento de sus Prácticas Pre Profesionales.',
      );
      expect(html_sin_firma).toContain(
        CATALOGO_FIRMANTES_INSTITUCIONALES.ruth.nombre,
      );
      expect(html_sin_firma).toContain(
        CATALOGO_FIRMANTES_INSTITUCIONALES.samuel.nombre,
      );

      const html_con_firma = servicio.generarDonacionTransporteHtml({
        mes: '2026-11',
        con_firma: 'true',
        firmante_1: 'pamela',
        firmante_2: 'samuel',
        becarios: becarios_mock as never,
        recorridos: recorridos_mock as never,
      });

      expect(html_con_firma).toContain('<th class="col-firma">FIRMA</th>');
      expect(html_con_firma).toContain(
        CATALOGO_FIRMANTES_INSTITUCIONALES.pamela.nombre,
      );
      expect(html_con_firma).toContain(
        CATALOGO_FIRMANTES_INSTITUCIONALES.samuel.nombre,
      );
    });

    it('Planilla_Donacion_Transporte suma solicitudes reales en borrador (> 0), excluye escuela_lideres y cuadra al centavo en Total General Bs.', async () => {
      const becarios_mock = [
        { id: 1, usuario: { nombre: 'Adai Belen Huayta Cardozo' } },
        { id: 2, usuario: { nombre: 'Isaías Daniel Herrera Mamani' } },
        { id: 3, usuario: { nombre: 'Edgar Elias Alarcon Huanca' } },
      ];

      const recorridos_borrador = [
        {
          id: 201,
          fecha: '2026-11-25',
          tarifa: 11.0,
          tipo_actividad: 'practicas',
          solicitud: {
            id: 26,
            becario_id: 1,
            periodo: 'Diciembre 2026',
            estado: EstadoSolicitud.BORRADOR,
          },
        },
        {
          id: 202,
          fecha: '2026-12-09',
          tarifa: 11.0,
          tipo_actividad: 'practicas',
          solicitud: {
            id: 26,
            becario_id: 1,
            periodo: 'Diciembre 2026',
            estado: EstadoSolicitud.BORRADOR,
          },
        },
        {
          id: 203,
          fecha: '2026-12-02',
          tarifa: 111.0,
          tipo_actividad: 'practicas',
          solicitud: {
            id: 2,
            becario_id: 2,
            periodo: 'noviembre de 2026',
            estado: EstadoSolicitud.BORRADOR,
          },
        },
        {
          id: 204,
          fecha: '2026-12-04',
          tarifa: 50.0,
          tipo_actividad: 'escuela_lideres',
          solicitud: {
            id: 2,
            becario_id: 2,
            periodo: 'noviembre de 2026',
            estado: EstadoSolicitud.BORRADOR,
          },
        },
        {
          id: 205,
          fecha: '2026-12-05',
          tarifa: 80.0,
          tipo_actividad: 'practicas',
          solicitud: {
            id: 99,
            becario_id: 3,
            periodo: 'Diciembre 2026',
            estado: EstadoSolicitud.RECHAZADO,
          },
        },
      ];

      const qb_recorridos = crearConstructorConsultaMock(recorridos_borrador);
      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb_recorridos) } as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_PLANILLA_OK'));

      const resultado = await servicio_pdf.generarDonacionTransportePdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
        con_firma: 'false',
      });

      expect(resultado.bufer.toString()).toBe('PDF_PLANILLA_OK');
      const html = espia_pdf.mock.calls[0][0];
      expect(html).toContain('17,60');
      expect(html).toContain('88,80');
      expect(html).toContain('106,40');
      expect(html).not.toContain('64,00');
      expect(qb_recorridos.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('estadoRechazado'),
        expect.objectContaining({ estadoRechazado: EstadoSolicitud.RECHAZADO }),
      );

      // Respaldo nativo tabular (sin pipes) cuando Chromium falla
      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium caído')),
      };
      const servicio_respaldo = new PdfServicio(
        undefined,
        undefined,
        undefined,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb_recorridos) } as never,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );

      const res_nativo = await servicio_respaldo.generarDonacionTransportePdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      expect(res_nativo.bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(res_nativo.bufer.length).toBeGreaterThan(1000);
    });

    it('consulta todos los becarios en generarDonacionTransportePdf sin restar multas de asistencia', async () => {
      const becario_repo_mock = {
        find: jest.fn().mockResolvedValue([
          { id: 1, nombre: 'Nilda Amalia Churata Paye', usuario: null },
          {
            id: 2,
            nombre: null,
            usuario: { nombre: 'Joel Mamani Quispe' },
          },
        ]),
      };
      const qb_recorridos = crearConstructorConsultaMock([
        {
          id: 1,
          tarifa: 100,
          solicitud: { becario_id: 1, estado: EstadoSolicitud.APROBADO },
        },
      ]);
      const multa_repo_mock = {
        find: jest.fn().mockResolvedValue([{ id: 1, monto_bs: 50 }]),
      };

      const servicio_transporte = new PdfServicio(
        undefined,
        undefined,
        undefined,
        becario_repo_mock as never,
        undefined,
        {
          createQueryBuilder: jest.fn().mockReturnValue(qb_recorridos),
        } as never,
        undefined,
        undefined,
        multa_repo_mock as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_transporte, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_TRANSPORTE'));

      const resultado = await servicio_transporte.generarDonacionTransportePdf({
        fecha_inicio: '2026-12-01',
        fecha_fin: '2026-12-31',
        con_firma: 'false',
      });

      expect(becario_repo_mock.find).toHaveBeenCalledWith({
        relations: { usuario: true },
      });
      expect(multa_repo_mock.find).not.toHaveBeenCalled();
      expect(espia_pdf).toHaveBeenCalledTimes(1);
      const html_generado = espia_pdf.mock.calls[0][0];
      expect(html_generado).toContain('80,00');
      expect(html_generado).toContain('0,00');
      expect(resultado.nombre_archivo).toBe(
        'Donacion_Transporte_BUMAND_Diciembre_SinFirma.pdf',
      );
      expect(resultado.bufer.toString()).toBe('PDF_TRANSPORTE');
    });

    it('excluye recorridos de Escuela de Líderes en generarDonacionTransporteHtml y generarDonacionTransportePdf', async () => {
      const becarios_mock = [
        { id: 1, nombre: 'Juan Carlos Aruquipa Mamani' },
        { id: 2, nombre: 'Maria Belen Condori Quispe' },
      ];
      const recorridos_mixtos = [
        {
          id: 1,
          tarifa: 100,
          tipo_actividad: 'practicas',
          solicitud: { becario_id: 1, estado: EstadoSolicitud.APROBADO },
        },
        {
          id: 2,
          tarifa: 200,
          tipo_actividad: 'escuela_lideres',
          solicitud: { becario_id: 1, estado: EstadoSolicitud.APROBADO },
        },
        {
          id: 3,
          tarifa: 150,
          tipo_actividad: 'Escuela de Líderes',
          solicitud: { becario_id: 2, estado: EstadoSolicitud.APROBADO },
        },
        {
          id: 4,
          tarifa: 50,
          tipo_actividad: 'acciones_servicio',
          solicitud: { becario_id: 2, estado: EstadoSolicitud.APROBADO },
        },
      ];

      const html = servicio.generarDonacionTransporteHtml({
        mes: '2026-11',
        con_firma: 'false',
        becarios: becarios_mock as never,
        recorridos: recorridos_mixtos as never,
      });

      expect(html).toContain('80,00');
      expect(html).toContain('40,00');
      expect(html).toContain('120,00');
      expect(html).not.toContain('240,00');

      const qb_recorridos = crearConstructorConsultaMock(recorridos_mixtos);
      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb_recorridos) } as never,
      );
      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_OK'));

      await servicio_pdf.generarDonacionTransportePdf({
        fecha_inicio: '2026-11-01',
        fecha_fin: '2026-11-30',
      });

      const html_pdf = espia_pdf.mock.calls[0][0];
      expect(html_pdf).toContain('120,00');
      expect(html_pdf).not.toContain('240,00');
    });
  });

  describe('Informe general de pasajes (generarPasajesGeneralPdf)', () => {
    it('excluye Escuela de Líderes y usa tabla liviana sin badges en rangos cortos (<= 400 tramos)', async () => {
      const recorridos_cortos = [
        {
          id: 1,
          fecha: new Date('2026-10-05T10:00:00Z'),
          tramo: 'ida',
          origen: 'Ceja El Alto',
          destino: 'San Francisco',
          calles_declaradas: 'Autopista LP-EA',
          medio_transporte: 'Minibús',
          tarifa: 10,
          tipo_actividad: 'practicas',
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.APROBADO,
            becario: { id: 1, ci: '9123841 LP', usuario: { nombre: 'Juan Carlos Aruquipa Mamani' } },
          },
        },
        {
          id: 2,
          fecha: new Date('2026-10-09T14:00:00Z'),
          tramo: 'ida',
          origen: 'Obelisco',
          destino: 'Auditorio Central',
          calles_declaradas: 'Av. Arce',
          medio_transporte: 'Mi Teleférico',
          tarifa: 50,
          tipo_actividad: 'Escuela de Líderes',
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.APROBADO,
            becario: { id: 1, ci: '9123841 LP', usuario: { nombre: 'Juan Carlos Aruquipa Mamani' } },
          },
        },
      ];

      const qb = crearConstructorConsultaMock(recorridos_cortos);
      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb) } as never,
      );
      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_CORTO'));

      const res = await servicio_pdf.generarPasajesGeneralPdf({
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
      });

      expect(res.bufer.toString()).toBe('PDF_CORTO');
      const html = espia_pdf.mock.calls[0][0];
      expect(html).toContain('Bs 10.00');
      expect(html).toContain('Bs 8.00');
      expect(html).not.toContain('Auditorio Central');
      expect(html).not.toContain('class="badge');
      expect(html).not.toContain('Resumen consolidado por volumen del periodo');
    });

    it('consolida por becario y mes cuando existen más de 400 tramos excluyendo Escuela de Líderes', async () => {
      const recorridos_masivos = [];
      for (let i = 0; i < 260; i++) {
        recorridos_masivos.push({
          id: i + 1,
          fecha: new Date(i < 130 ? '2026-06-10T10:00:00Z' : '2026-07-10T10:00:00Z'),
          tramo: i % 2 === 0 ? 'ida' : 'vuelta',
          origen: 'Ceja El Alto',
          destino: 'Centro',
          tarifa: 2.5,
          tipo_actividad: 'practicas',
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.APROBADO,
            becario: { id: 1, ci: '111111 LP', usuario: { nombre: 'Ana Lucia Condori Quispe' } },
          },
        });
        recorridos_masivos.push({
          id: 1000 + i,
          fecha: new Date(i < 130 ? '2026-06-15T10:00:00Z' : '2026-07-15T10:00:00Z'),
          tramo: i % 2 === 0 ? 'ida' : 'vuelta',
          origen: 'Villa Adela',
          destino: 'Agencia Central',
          tarifa: 3.0,
          tipo_actividad: 'acciones_servicio',
          solicitud: {
            becario_id: 2,
            estado: EstadoSolicitud.APROBADO,
            becario: { id: 2, ci: '222222 LP', usuario: { nombre: 'Joel Alex Quisbert Alanoca' } },
          },
        });
      }
      recorridos_masivos.push({
        id: 9999,
        fecha: new Date('2026-06-20T14:00:00Z'),
        tramo: 'ida',
        origen: 'Obelisco',
        destino: 'Auditorio',
        tarifa: 100,
        tipo_actividad: 'escuela_lideres',
        solicitud: {
          becario_id: 1,
          estado: EstadoSolicitud.APROBADO,
          becario: { id: 1, ci: '111111 LP', usuario: { nombre: 'Ana Lucia Condori Quispe' } },
        },
      });

      const qb = crearConstructorConsultaMock(recorridos_masivos);
      const multa_repo_mock = {
        find: jest.fn().mockResolvedValue([
          { id: 1, becario_id: 1, monto_bs: 20, fecha_aplicacion: new Date('2026-06-12T10:00:00Z') },
        ]),
      };

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb) } as never,
        undefined,
        undefined,
        multa_repo_mock as never,
      );
      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_CONSOLIDADO'));

      const res = await servicio_pdf.generarPasajesGeneralPdf({
        fecha_inicio: '2026-06-01',
        fecha_fin: '2026-11-24',
      });

      expect(res.bufer.toString()).toBe('PDF_CONSOLIDADO');
      const html = espia_pdf.mock.calls[0][0];
      expect(html).toContain('Resumen consolidado por volumen del periodo — 520 tramos totales');
      expect(html).toContain('Junio 2026');
      expect(html).toContain('Julio 2026');
      expect(html).toContain('Bs 1430.00');
      expect(html).toContain('Bs 1144.00');
      expect(html).not.toContain('Bs 1124.00');
      expect(multa_repo_mock.find).not.toHaveBeenCalled();
      const tbody_match = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
      expect(tbody_match).not.toBeNull();
      const filas_tbody = (tbody_match![1].match(/<tr>/g) || []).length;
      expect(filas_tbody).toBe(4);
    });
  });

  describe('Asistencia de Escuela de Líderes (enlazado con Multas y Permisos)', () => {
    it('muestra únicamente la tabla DETALLE CRONOLÓGICO sin lista duplicada, fija entrada 14:30 y enlaza permisos y multas de Escuela de Líderes', async () => {
      const becarios_mock = [
        { id: 1, ci: '13696496 LP', usuario: { nombre: 'Adai Belen Huayta Cardozo' } },
        { id: 2, ci: '9160054 LP', usuario: { nombre: 'Edgar Elias Alarcon Huanca' } },
        { id: 3, ci: '9107373 LP', usuario: { nombre: 'Daniel Davalos Quiñoñez' } },
      ];
      const registros_mock = [
        {
          id: 10,
          becario_id: 1,
          tipo: 'escuela_lideres',
          fecha: new Date('2026-10-09T00:00:00Z'),
          hora_prevista: '14:30',
          hora_ingreso: '14:48',
          minutos_retraso: 18,
          becario: becarios_mock[0],
        },
        {
          id: 11,
          becario_id: 2,
          tipo: 'escuela_lideres',
          fecha: new Date('2026-10-09T00:00:00Z'),
          hora_prevista: '14:30',
          hora_ingreso: '14:25',
          minutos_retraso: 0,
          becario: becarios_mock[1],
        },
      ];
      const justificaciones_mock = [
        {
          id: 20,
          becario_id: 3,
          tipo_incidencia: 'escuela_lideres',
          referencia_id: null,
          fecha_incidencia: new Date('2026-10-09T00:00:00Z'),
          motivo: 'Examen parcial universitario',
          estado: 'aprobado_administracion',
          becario: becarios_mock[2],
        },
      ];
      const multas_mock = [
        {
          id: 30,
          becario_id: 1,
          asistencia_id: 10,
          minutos_retraso: 18,
          monto_bs: 20,
          motivo: 'Retraso de 18 min en Escuela de Líderes (11 a 30 min)',
          fecha_aplicacion: new Date('2026-10-09T14:48:00Z'),
          becario: becarios_mock[0],
        },
      ];

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(registros_mock)) } as never,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(justificaciones_mock)) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(multas_mock)) } as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_LIDERES_OK'));

      const res = await servicio_pdf.generarAsistenciaEscuelaLideresPdf({
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
      });

      expect(res.bufer.toString()).toBe('PDF_LIDERES_OK');
      expect(res.nombre_archivo).toContain('Asistencia_Escuela_Lideres_Multas_Permisos');
      const html = espia_pdf.mock.calls[0][0];
      expect(html).toContain('14:30');
      expect(html).toContain('DETALLE CRONOLÓGICO DE ASISTENCIAS, PERMISOS Y MULTAS EN ESCUELA DE LÍDERES');
      expect(html).not.toContain('1. NÓMINA COMPLETA DE TODOS LOS BECARIOS');
      expect(html).not.toContain('1. Nómina Completa de Todos los Becarios');
      expect(html).toContain('Edgar Elias Alarcon Huanca');
      expect(html).toContain('Daniel Davalos Quiñoñez');
      expect(html).toContain('Adai Belen Huayta Cardozo');
      expect(html).toContain('Examen parcial universitario');
      expect(html).toContain('>APROBADO<');
      expect(html).not.toContain('APROBADO_ADMINISTRACION');
      expect(html).toContain('Bs 20,00');
      expect(html).toContain('Tesorero Bumand');
      expect(html).toContain('>Firma<');
      expect(html.match(/class="celda-firma"/g) || []).toHaveLength(3);
      expect(html).not.toContain('Pamela Sanchez Cachi');
      expect(html).not.toContain('Encargado de Responsabilidad Social Diaconal');
      expect(html).not.toContain('Samuel Martín Durán Baspineiro');
      expect(html).not.toContain('Subgerente Nacional de Sostenibilidad y Responsabilidad Diaconal');
      expect(html.match(/class="firma-linea"/g) || []).toHaveLength(1);
    });
  });

  describe('Integración NavegadorPdfServicio y opción descontar_multas en PDFs de pasajes', () => {
    it('delega generarPdf y métodos de reportes en orientación vertical (landscape: false) a NavegadorPdfServicio.generarPdfDesdeHtml', async () => {
      const navegador_mock = {
        generarPdfDesdeHtml: jest.fn().mockResolvedValue(Buffer.from('PDF_NAVEGADOR')),
      } as unknown as NavegadorPdfServicio;

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        navegador_mock,
      );

      const res_normal = await servicio_pdf.generarPdf('<html><body>Prueba</body></html>');
      expect(res_normal.toString()).toBe('PDF_NAVEGADOR');
      expect(navegador_mock.generarPdfDesdeHtml).toHaveBeenCalledWith(
        '<html><body>Prueba</body></html>',
        undefined,
      );

      const res_semestral = await servicio_pdf.generarReporteEvaluacionSemestralPdf();
      expect(res_semestral.toString()).toBe('PDF_NAVEGADOR');
      expect(navegador_mock.generarPdfDesdeHtml).toHaveBeenLastCalledWith(
        expect.any(String),
        {
          format: 'A4',
          landscape: false,
          margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
        },
      );
    });

    it('generarDonacionTransporteHtml y generarDonacionTransportePdf no descuentan multas en pasajes de Prácticas incluso si descontar_multas=true', async () => {
      const becarios_mock = [
        { id: 1, nombre: 'Juan Carlos Aruquipa Mamani' },
        { id: 2, nombre: 'Maria Belen Condori Quispe' },
      ];
      const recorridos_mock = [
        {
          id: 1,
          tarifa: 100,
          tipo_actividad: 'practicas',
          solicitud: { becario_id: 1, estado: EstadoSolicitud.APROBADO },
        },
        {
          id: 2,
          tarifa: 20,
          tipo_actividad: 'practicas',
          solicitud: { becario_id: 2, estado: EstadoSolicitud.APROBADO },
        },
      ];
      const multas_mock = [
        {
          id: 10,
          becario_id: 1,
          monto_bs: 20,
          fecha_aplicacion: new Date('2026-11-12T14:50:00Z'),
        },
        {
          id: 11,
          becario_id: 2,
          monto_bs: 30,
          fecha_aplicacion: new Date('2026-11-19T15:10:00Z'),
        },
      ];

      const html_sin_descuento = servicio.generarDonacionTransporteHtml({
        mes: '2026-11',
        con_firma: 'false',
        descontar_multas: true,
        becarios: becarios_mock as never,
        recorridos: recorridos_mock as never,
        multas: multas_mock as never,
      });

      expect(html_sin_descuento).toContain('Total Gral por c/u Bs.');
      expect(html_sin_descuento).not.toContain('(-) Multas Bs.');
      expect(html_sin_descuento).toContain('80,00');
      expect(html_sin_descuento).toContain('16,00');
      expect(html_sin_descuento).toContain('96,00');
      expect(html_sin_descuento).not.toContain('descuento reglamentario por multas de asistencia');

      const qb_recorridos = crearConstructorConsultaMock(recorridos_mock);
      const qb_multas = crearConstructorConsultaMock(multas_mock);
      const multa_repo_mock = {
        createQueryBuilder: jest.fn().mockReturnValue(qb_multas),
      };

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(qb_recorridos) } as never,
        undefined,
        undefined,
        multa_repo_mock as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_TRANSPORTE_MULTAS'));

      const resultado_con = await servicio_pdf.generarDonacionTransportePdf({
        mes: '2026-11',
        con_firma: 'false',
        descontar_multas: 'true',
      });

      expect(multa_repo_mock.createQueryBuilder).not.toHaveBeenCalled();
      expect(resultado_con.nombre_archivo).toBe(
        'Donacion_Transporte_BUMAND_Noviembre_SinFirma.pdf',
      );
      expect(espia_pdf.mock.calls[0][0]).toContain('Total Gral por c/u Bs.');
      expect(espia_pdf.mock.calls[0][0]).not.toContain('(-) Multas Bs.');

      const resultado_sin = await servicio_pdf.generarDonacionTransportePdf({
        mes: '2026-11',
        con_firma: 'false',
        descontar_multas: 'false',
      });
      expect(multa_repo_mock.createQueryBuilder).not.toHaveBeenCalled();
      expect(resultado_sin.nombre_archivo).toBe(
        'Donacion_Transporte_BUMAND_Noviembre_SinFirma.pdf',
      );
      expect(espia_pdf.mock.calls[1][0]).toContain('Total Gral por c/u Bs.');
      expect(espia_pdf.mock.calls[1][0]).not.toContain('(-) Multas Bs.');
    });

    it('generarPasajesGeneralPdf y generarConsolidadoAuditoriaPdf excluyen descuento de multas por defecto y con descontar_multas=false', async () => {
      const recorridos_mock = [
        {
          id: 1,
          fecha: new Date('2026-10-05T10:00:00Z'),
          tramo: 'ida',
          origen: 'Ceja',
          destino: 'Centro',
          tarifa: 100,
          tipo_actividad: 'practicas',
          solicitud: {
            becario_id: 1,
            estado: EstadoSolicitud.APROBADO,
            becario: { id: 1, ci: '111 LP', usuario: { nombre: 'Becario Uno' } },
          },
        },
      ];
      const solicitudes_mock = [
        { id: 1, becario_id: 1, monto_total: 100, monto_devolucion: 80 },
      ];
      const multas_mock = [
        { id: 1, becario_id: 1, monto_bs: 20, fecha_aplicacion: new Date('2026-10-10T10:00:00Z') },
      ];

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(solicitudes_mock)) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(recorridos_mock)) } as never,
        undefined,
        undefined,
        { find: jest.fn().mockResolvedValue(multas_mock) } as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_OK'));

      await servicio_pdf.generarPasajesGeneralPdf({
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
        descontar_multas: 'false',
      });
      const html_pasajes_sin = espia_pdf.mock.calls[0][0];
      expect(html_pasajes_sin).toContain('Excluye descuento de multas');
      expect(html_pasajes_sin).toContain('- Bs 0.00');
      expect(html_pasajes_sin).toContain('Bs 80.00');

      await servicio_pdf.generarConsolidadoAuditoriaPdf({
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
        descontar_multas: 'false',
      });
      const html_consolidado_sin = espia_pdf.mock.calls[1][0];
      expect(html_consolidado_sin).toContain('Excluye descuento de multas de asistencia');
      expect(html_consolidado_sin).toContain('- Bs 0.00');
      expect(html_consolidado_sin).toContain('Bs 80.00');
    });

    it('NavegadorPdfServicio lanza ServiceUnavailableException (HTTP 503) cuando Chromium falla para no devolver PDF plano degradado', async () => {
      const navegador_pdf = new NavegadorPdfServicio();
      jest
        .spyOn(navegador_pdf, 'ejecutarConNavegador')
        .mockRejectedValue(new Error('Chromium no disponible en Vercel'));

      await expect(
        navegador_pdf.generarPdfDesdeHtml(
          '<html><body><h1>Planilla Donación Transporte BUMAN-D</h1></body></html>',
        ),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('NavegadorPdfServicio en modo cloud acepta PUPPETEER_CHROMIUM_PACK_URL con URL remota http(s)', async () => {
      const prev_mode = process.env.PUPPETEER_MODE;
      const prev_pack = process.env.PUPPETEER_CHROMIUM_PACK_URL;
      const prev_exec = process.env.PUPPETEER_EXECUTABLE_PATH;

      process.env.PUPPETEER_MODE = 'cloud';
      process.env.PUPPETEER_CHROMIUM_PACK_URL =
        'https://cdn.ejemplo.bo/chromium-pack.tar';
      delete process.env.PUPPETEER_EXECUTABLE_PATH;

      try {
        const navegador_pdf = new NavegadorPdfServicio();
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const chromium_mock = require('@sparticuz/chromium') as {
          executablePath: jest.Mock;
        };
        chromium_mock.executablePath.mockClear();

        await navegador_pdf.generarPdfDesdeHtml('<html><body>OK</body></html>');

        expect(chromium_mock.executablePath).toHaveBeenCalledWith(
          'https://cdn.ejemplo.bo/chromium-pack.tar',
        );
      } finally {
        if (prev_mode === undefined) delete process.env.PUPPETEER_MODE;
        else process.env.PUPPETEER_MODE = prev_mode;
        if (prev_pack === undefined) delete process.env.PUPPETEER_CHROMIUM_PACK_URL;
        else process.env.PUPPETEER_CHROMIUM_PACK_URL = prev_pack;
        if (prev_exec === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
        else process.env.PUPPETEER_EXECUTABLE_PATH = prev_exec;
      }
    });

    it('parsearMes y resolverNombreMesPlanilla usan el mes dinámico en America/La_Paz con corte día 25 (ciclo 25..24)', () => {
      jest.useFakeTimers();
      try {
        jest.setSystemTime(new Date('2026-12-15T14:00:00.000Z'));
        const parseado = servicio.parsearMes();
        expect(parseado).toEqual({
          anio: 2026,
          mes_num: 12,
          fecha_inicio: '2026-11-25',
          fecha_fin: '2026-12-24',
          mes_nombre: 'Diciembre 2026',
        });
        expect(servicio.resolverNombreMesPlanilla({})).toBe('Diciembre');

        jest.setSystemTime(new Date('2026-11-25T02:00:00.000Z')); // 24 nov 22:00 en Bolivia -> Noviembre 2026
        expect(servicio.parsearMes().mes_nombre).toBe('Noviembre 2026');
        expect(servicio.resolverNombreMesPlanilla({})).toBe('Noviembre');

        jest.setSystemTime(new Date('2026-11-25T12:00:00.000Z')); // 25 nov 08:00 en Bolivia -> Diciembre 2026
        expect(servicio.parsearMes().mes_nombre).toBe('Diciembre 2026');
        expect(servicio.resolverNombreMesPlanilla({})).toBe('Diciembre');

        // Cruce de año: 2026-12-24 sigue en Diciembre 2026; 2026-12-25 inicia Enero 2027
        jest.setSystemTime(new Date('2026-12-24T14:00:00.000Z'));
        expect(servicio.parsearMes().mes_nombre).toBe('Diciembre 2026');
        expect(servicio.resolverNombreMesPlanilla({})).toBe('Diciembre');

        jest.setSystemTime(new Date('2026-12-25T14:00:00.000Z'));
        expect(servicio.parsearMes()).toEqual({
          anio: 2027,
          mes_num: 1,
          fecha_inicio: '2026-12-25',
          fecha_fin: '2027-01-24',
          mes_nombre: 'Enero 2027',
        });
        expect(servicio.resolverNombreMesPlanilla({})).toBe('Enero');

        // Solo fecha_inicio sin fecha_fin ni mes: respeta corte día 25
        expect(servicio.resolverNombreMesPlanilla({ fecha_inicio: '2026-12-24' })).toBe('Diciembre');
        expect(servicio.resolverNombreMesPlanilla({ fecha_inicio: '2026-12-25' })).toBe('Enero');
        expect(
          servicio.resolverNombreMesPlanilla({
            fecha_inicio: '2026-12-25',
            fecha_fin: '2026-12-31',
          }),
        ).toBe('Enero');
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('Expediente de Pasajes Individual y Kárdex de Asistencia (corrección reportes cliente)', () => {
    it('incluye recorridos de solicitudes en borrador con periodo legible "Diciembre 2026" al consultar con mes "2026-12", calcula 80% exacto y muestra el mentor real', async () => {
      const becario_daniel = {
        id: 2,
        usuario_id: 22,
        ci: '9107373 LP',
        carrera: 'Ingeniería de Sistemas',
        universidad: 'UMSA',
        lugar_practica: { nombre: 'Oficina Central Diaconía IFD - El Alto' },
        usuario: { nombre: 'Daniel Davalos Quiñonez' },
        supervisor: { nombre: 'Franz Raul Salazar Vasquez' },
      };

      const recorridos_daniel = [
        { id: 101, fecha: '2026-11-24', tramo: 'ida', origen: 'ceja', destino: 'oficina central', calles_declaradas: 'oficina central ceja montes', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 102, fecha: '2026-11-24', tramo: 'vuelta', origen: 'oficina central', destino: 'ceja', calles_declaradas: 'av. montes ceja', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 103, fecha: '2026-11-26', tramo: 'ida', origen: 'Ceja', destino: 'Oficina Central', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 104, fecha: '2026-11-26', tramo: 'vuelta', origen: 'Oficina Central', destino: 'Ceja', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 105, fecha: '2026-12-01', tramo: 'ida', origen: 'Ceja', destino: 'Oficina Central', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 106, fecha: '2026-12-01', tramo: 'vuelta', origen: 'Oficina Central', destino: 'Ceja', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 107, fecha: '2026-12-08', tramo: 'ida', origen: 'Ceja', destino: 'Oficina Central', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 108, fecha: '2026-12-08', tramo: 'vuelta', origen: 'Oficina Central', destino: 'Ceja', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 109, fecha: '2026-12-14', tramo: 'ida', origen: 'Ceja', destino: 'Oficina Central', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 110, fecha: '2026-12-14', tramo: 'vuelta', origen: 'Oficina Central', destino: 'Ceja', tarifa: 5.5, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 15, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR } },
        { id: 111, fecha: '2026-12-15', tramo: 'ida', origen: 'Rechazado', destino: 'No Contar', tarifa: 50, tipo_actividad: 'practicas', medio_transporte: 'Minibús', solicitud: { id: 16, becario_id: 2, periodo: 'Diciembre 2026', estado: EstadoSolicitud.RECHAZADO } },
      ];

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-23T02:25:00.000Z')); // 22/12/2026 22:25 en America/La_Paz
      let res: Awaited<ReturnType<PdfServicio['generarExpedienteRecorridosEstudiantePdf']>>;
      let html = '';
      let opciones_pdf: unknown;
      try {
        const servicio_pdf = new PdfServicio(
          undefined,
          undefined,
          undefined,
          { findOne: jest.fn().mockResolvedValue(becario_daniel) } as never,
          undefined,
          { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(recorridos_daniel)) } as never,
        );

        const espia_pdf = jest
          .spyOn(servicio_pdf, 'generarPdf')
          .mockResolvedValue(Buffer.from('PDF_EXPEDIENTE_OK'));

        res = await servicio_pdf.generarExpedienteRecorridosEstudiantePdf({
          becario_id: 2,
          mes: '2026-12',
        });
        html = espia_pdf.mock.calls[0][0];
        opciones_pdf = espia_pdf.mock.calls[0][1];
      } finally {
        jest.useRealTimers();
      }

      expect(res.bufer.toString()).toBe('PDF_EXPEDIENTE_OK');
      expect(opciones_pdf).toEqual(
        expect.objectContaining({
          landscape: false,
        }),
      );
      expect(html).toContain('size: A4 portrait;');
      expect(html).not.toContain('Registrado en sistema por:');

      // Cabecera institucional corregida (Imágenes 3–5)
      expect(html).toContain('FORMULARIO PARA CONTABILIDAD — PROGRAMA BUMAND');
      expect(html).not.toContain('Y RSD');
      expect(html).not.toContain('y RSD');
      expect(html).toContain('Diaconía FRIF-IFD · Expediente Mensual de Recorridos y Liquidación de Pasajes (80%)');
      expect(html).not.toContain('Fundación Diaconía');

      // Normalización a MAYÚSCULAS en tabla
      expect(html).toContain('OFICINA CENTRAL CEJA MONTES');
      expect(html).toContain('<strong>CEJA</strong>');
      expect(html).toContain('<strong>OFICINA CENTRAL</strong>');
      expect(html).toContain('>PRÁCTICAS<');
      expect(html).not.toContain('>practicas<');
      expect(html).toContain('>IDA<');
      expect(html).toContain('>VUELTA<');

      // Totales sin "EN CENTAVOS"
      expect(html).toContain('Daniel Davalos Quiñonez');
      expect(html).toContain('Bs 55.00');
      expect(html).toContain('Bs 44.00');
      expect(html).toContain('MONTO REEMBOLSO OFICIAL BUMAND (80%):');
      expect(html).not.toContain('EN CENTAVOS');
      expect(html).toContain('2026-11-24');
      expect(html).toContain('2026-12-14');
      expect(html).not.toContain('No Contar');
      expect(html).not.toContain('NO CONTAR');

      // Declaración jurada sin la segunda oración tachada y sin Directiva Diaconía FRIF-IFD
      expect(html).not.toContain('corte reglamentario a partir del día 24');
      expect(html).not.toContain('Convalidación Institucional');
      expect(html).not.toContain('Directiva Diaconía FRIF-IFD');

      // Fecha de emisión solo fecha en America/La_Paz (22/12/2026, sin hora UTC ni "Puppeteer")
      expect(html).toContain('<strong>Fecha de emisión:</strong> 22/12/2026');
      expect(html).toContain('Expediente oficial generado por el Sistema BUMAND · Fecha: 22/12/2026');
      expect(html).not.toContain('Puppeteer');
      expect(html).not.toContain('02:25');

      // Firmas corregidas: Estudiante (izquierda) + Mentor (derecha) sin nombre impreso del mentor
      expect(html).toContain('Franz Raul Salazar Vasquez');
      expect(html).toContain('Firma del Estudiante');
      expect(html).toContain('Firma y sello del Mentor');
      expect(html.indexOf('Firma del Estudiante')).toBeLessThan(
        html.indexOf('Firma y sello del Mentor'),
      );
      const bloque_firmas_pasajes = html.match(/<div class="firmas-row">([\s\S]*?)<\/div>\s*<div class="footer-nota">/);
      expect(bloque_firmas_pasajes).not.toBeNull();
      expect(bloque_firmas_pasajes![1]).toContain('Firma del Estudiante');
      expect(bloque_firmas_pasajes![1]).toContain('Firma y sello del Mentor');
      expect(bloque_firmas_pasajes![1]).not.toContain('Franz Raul Salazar Vasquez');
      expect(bloque_firmas_pasajes![1]).not.toContain('Daniel Davalos Quiñonez');
      expect(html).not.toContain('Lic. Angel Javier Ali Paz');
    });

    it('calcula horas exactas solo de prácticas (excluyendo escuela_lideres y acciones_servicio), usa tabla limpia de 5 columnas, deduplica y formatea emisión en America/La_Paz', async () => {
      const becario_aydee = {
        id: 7,
        usuario_id: 37,
        ci: '8345120 LP',
        carrera: 'Contaduría Pública',
        universidad: 'UMSA',
        lugar_practica: { nombre: 'Agencia El Alto' },
        usuario: { nombre: 'Aydee Ruth Ali Condori' },
        supervisor: { nombre: 'Elsa Quinteros Aquino' },
        horario_semanal: { lun: '10:00-14:00', mie: '10:00-14:00' },
        horarios_apoyo: [],
      };

      const asistencias_aydee = [
        {
          id: 501,
          becario_id: 7,
          fecha: '2026-12-03',
          tipo: 'practicas',
          hora_ingreso: '10:00:00',
          hora_salida: '13:21:00',
          horas_trabajadas: 3.35, // Decimal redondeado que antes causaba imprecisiones
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
        // Fila duplicada idéntica en la misma fecha y horario (como el caso reportado en Carlos)
        {
          id: 502,
          becario_id: 7,
          fecha: '2026-12-03',
          tipo: 'practicas',
          hora_ingreso: '10:00:00',
          hora_salida: '13:21:00',
          horas_trabajadas: 3.35,
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
        // Registro con ingreso pero sin hora_salida -> debe mostrar Sin salida y 00:00:00
        {
          id: 503,
          becario_id: 7,
          fecha: '2026-12-05',
          tipo: 'practicas',
          hora_ingreso: '09:15:00',
          hora_salida: null,
          horas_trabajadas: 4.0,
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
        // Segunda jornada completa exacta: 08:30:00 -> 12:45:30 = 04:15:30
        {
          id: 504,
          becario_id: 7,
          fecha: '2026-12-08',
          tipo: 'practicas',
          hora_ingreso: '08:30:00',
          hora_salida: '12:45:30',
          horas_trabajadas: 4.26, // 4.26*3600 = 04:15:36 (artefacto de 6s/12s si se usara decimal)
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
        // Escuela de Líderes -> DEBE EXCLUIRSE por completo (no mostrarse ni sumarse)
        {
          id: 505,
          becario_id: 7,
          fecha: '2026-12-11',
          tipo: 'escuela_lideres',
          hora_ingreso: '14:30:00',
          hora_salida: '17:30:00',
          horas_trabajadas: 3.0,
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
        // Acciones de Servicio -> DEBE EXCLUIRSE por completo (no cuenta horas ni aparece)
        {
          id: 506,
          becario_id: 7,
          fecha: '2026-12-12',
          tipo: 'acciones_servicio',
          hora_ingreso: '09:00:00',
          hora_salida: '12:00:00',
          horas_trabajadas: 3.0,
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
      ];

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-23T02:25:00.000Z')); // 22/12/2026 22:25 en America/La_Paz
      let res: Awaited<ReturnType<PdfServicio['generarAsistenciaMensualEstudiantePdf']>>;
      let html = '';
      try {
        const servicio_pdf = new PdfServicio(
          undefined,
          undefined,
          { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(asistencias_aydee)) } as never,
          { findOne: jest.fn().mockResolvedValue(becario_aydee) } as never,
        );

        const espia_pdf = jest
          .spyOn(servicio_pdf, 'generarPdf')
          .mockResolvedValue(Buffer.from('PDF_KARDEX_OK'));

        res = await servicio_pdf.generarAsistenciaMensualEstudiantePdf({
          becario_id: 7,
          mes: '2026-12',
        });
        html = espia_pdf.mock.calls[0][0];
      } finally {
        jest.useRealTimers();
      }

      expect(res.bufer.toString()).toBe('PDF_KARDEX_OK');

      // Cabecera institucional sin "Fundación"
      expect(html).toContain('Diaconía FRIF-IFD');
      expect(html).not.toContain('Fundación Diaconía');

      // 5 columnas exactas del formato físico institucional (sin TIPO / ACTIVIDAD)
      expect(html).toContain('NRO.');
      expect(html).toContain('FECHA');
      expect(html).not.toContain('TIPO / ACTIVIDAD');
      expect(html).toContain('HORA INGRESO');
      expect(html).toContain('HORA SALIDA');
      expect(html).toContain('TOTAL HORAS');
      expect(html).toContain('TOTAL HORAS ACUMULADAS');
      expect(html).toContain('Datos personales');
      expect(html).toContain('Lugar de apoyo:');
      expect(html).toContain('Nombre de Encargado(a):');
      expect(html).not.toContain('Hora Prog.');
      expect(html).not.toContain('Hora GPS');

      // Exclusión absoluta de Escuela de Líderes y Acciones de Servicio (ni en tabla ni en resumen)
      expect(html).not.toContain('2026-12-11');
      expect(html).not.toContain('2026-12-12');
      expect(html).not.toContain('Escuela de Líderes');
      expect(html).not.toContain('Acciones de Servicio');
      expect(html).toContain('Total Horas de Prácticas:');
      expect(html).toContain('Meta Mensual:');

      // Cálculo exacto solo de prácticas: 03:21:00 + 00:00:00 + 04:15:30 = 07:36:30 (NO incluye 3h de servicio ni 3h de líderes)
      expect(html).toContain('10:00:00');
      expect(html).toContain('13:21:00');
      expect(html).toContain('03:21:00');
      expect(html).toContain('04:15:30');
      expect(html).not.toContain('04:15:36');
      expect(html).toContain('07:36:30');
      expect(html).toContain('Sin salida');

      // Deduplicación: 2026-12-03 debe aparecer exactamente 1 vez en tbody
      const tbody_match = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
      expect(tbody_match).not.toBeNull();
      const apariciones_dic03 = (tbody_match![1].match(/2026-12-03/g) || []).length;
      expect(apariciones_dic03).toBe(1);

      // Fecha/hora de emisión en America/La_Paz (22/12/2026 22:25, nunca 23/12/2026 02:25 UTC)
      expect(html).toContain('La Paz, 22-12-2026');
      expect(html).toContain('Emisión: 22/12/2026 22:25');
      expect(html).not.toContain('02:25');

      // Horario real del becario, firmas institucionales sin nombre impreso del mentor y mentor real en cabecera
      expect(html).toContain('Lun 10:00-14:00 · Mié 10:00-14:00');
      expect(html).toContain('Elsa Quinteros Aquino');
      expect(html).toContain('Firma del Estudiante');
      expect(html).toContain('Firma y sello del Mentor');
      expect(html.indexOf('Firma del Estudiante')).toBeLessThan(
        html.indexOf('Firma y sello del Mentor'),
      );
      const bloque_firmas_horas = html.match(/<div class="firmas-row">([\s\S]*?)<\/div>\s*<div class="footer-nota">/);
      expect(bloque_firmas_horas).not.toBeNull();
      expect(bloque_firmas_horas![1]).toContain('Firma del Estudiante');
      expect(bloque_firmas_horas![1]).toContain('Firma y sello del Mentor');
      expect(bloque_firmas_horas![1]).not.toContain('Elsa Quinteros Aquino');
      expect(bloque_firmas_horas![1]).not.toContain('Aydee Ruth Ali Condori');
      expect(html).not.toContain('Lic. Angel Javier Ali Paz');
    });

    it('usa fallback limpio "Mentor / Supervisor Asignado" cuando el becario no tiene supervisor vinculado y no hardcodea Angel Javier Ali Paz en reportes generales', async () => {
      const becario_sin_mentor = {
        id: 99,
        usuario: { nombre: 'Becario Sin Mentor' },
        supervisor: null,
      };
      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        { findOne: jest.fn().mockResolvedValue(becario_sin_mentor) } as never,
      );
      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_FALLBACK_OK'));

      await servicio_pdf.generarAsistenciaMensualEstudiantePdf({
        becario_id: 99,
        mes: '2026-12',
      });

      const html = espia_pdf.mock.calls[0][0];
      expect(html).toContain('Mentor / Supervisor Asignado');
      expect(html).not.toContain('Lic. Angel Javier Ali Paz');
    });
  });

  describe('Generación nativa pdf-lib sin HTTP 503 (Formulario F-03, Asistencia y Pasajes)', () => {
    it('genera PDF F-03 válido (%PDF-) sin lanzar 503 cuando Chromium no está disponible en cloud, incluyendo respuestas y bloque de Firma y Sello', async () => {
      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium no instalado en Vercel')),
      };

      const servicio_sin_chrome = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );

      const resultado = await servicio_sin_chrome.generarPdfEvaluacionF03DesdeDatos({
        becario_id: 2,
        becario_nombre: 'Daniel Davalos Quiñonez',
        becario_ci: '9107373 LP',
        pastor_nombre: 'Pr. Juan Carlos Quispe',
        pastor_correo: 'pastor@iglesia.bo',
        pastor_celular: '71234567',
        iglesia_nombre: 'Iglesia Cristiana Central',
        iglesia_direccion: 'Av. Las Américas 450',
        campos_formulario: {
          frecuencia_asistencia: 'Es miembro en plena comunión',
          demuestra_compromiso: 'Sí',
          ocupa_cargo: 'Sí',
          cargo_2025: 'Líder de Jóvenes',
          cumplimiento_cargos: 'Muy bien',
          conviccion_llamado: 'Firme compromiso ministerial',
          opinion_general: 'Excelente liderazgo en la iglesia local',
          declara_nombre: 'Pr. Juan Carlos Quispe',
          declara_ci: '4567891 LP',
          declara_conforme: true,
        },
      });

      expect(resultado.nombre_archivo).toContain('Formulario_F03_Daniel_Davalos');
      expect(resultado.bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(resultado.bufer.length).toBeGreaterThan(1500);

      const doc_f03_nativo = await PDFDocument.load(resultado.bufer);
      expect(doc_f03_nativo.getPageCount()).toBeGreaterThanOrEqual(2);

      const datos_f03 = servicio_sin_chrome.construirDatosPdfFormularioF03({
        becario_nombre: 'Daniel Davalos Quiñonez',
        pastor_nombre: 'Pr. Juan Carlos Quispe',
        iglesia_nombre: 'Iglesia Cristiana Central',
        estado: 'EN_REVISION',
        campos_formulario: {
          frecuencia_asistencia: 'Es miembro en plena comunión',
          opinion_general: 'Excelente liderazgo en la iglesia local',
          declara_ci: '4567891 LP',
        },
      });
      const html_f03 = servicio_sin_chrome.generarPdfEvaluacionF03Html(datos_f03);
      expect(html_f03).toContain('FIRMA DEL PASTOR');
      expect(html_f03).toContain('SELLO DE LA IGLESIA');
      expect(html_f03).toContain('Es miembro en plena comunión');
      expect(html_f03).toContain('Excelente liderazgo en la iglesia local');
      expect(html_f03).toContain('page-break-before: always');
      expect(html_f03).toContain('break-before: page');
      expect(html_f03).toContain('break-inside: avoid');
      expect(html_f03).toContain('En revisión');
      expect(html_f03).not.toContain('EN_REVISION');
      expect(html_f03).toContain('BUMAN&#8209;D');
      const idx_contenedor = html_f03.indexOf('<div class="bloque-segunda-hoja">');
      const idx_sec3 = html_f03.indexOf('III. Declaración Jurada');
      const idx_sec4 = html_f03.indexOf('IV. Firma del Pastor y Sello Oficial de la Iglesia');
      expect(idx_contenedor).toBeGreaterThan(-1);
      expect(idx_sec3).toBeGreaterThan(idx_contenedor);
      expect(idx_sec4).toBeGreaterThan(idx_sec3);
    });

    it('genera PDFs nativos válidos sin 503 para Asistencia Mensual y Expediente de Pasajes cuando Chromium falla', async () => {
      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium no disponible')),
      };

      const becario_mock = {
        id: 7,
        usuario_id: 37,
        ci: '8345120 LP',
        carrera: 'Contaduría Pública',
        universidad: 'UMSA',
        lugar_practica: { nombre: 'O.C. Bloque A' },
        usuario: { nombre: 'Aydee Ruth Ali Condori' },
        supervisor: { nombre: 'Elsa Quinteros Aquino' },
        horario_semanal: { lun: '08:00-12:00' },
        horarios_apoyo: [],
      };

      const asistencias_mock = [
        {
          id: 1,
          becario_id: 7,
          fecha: '2026-12-03',
          tipo: 'practicas',
          hora_ingreso: '08:44:25',
          hora_salida: '12:26:28',
          minutos_retraso: 0,
          dentro_de_radio: true,
        },
      ];

      const recorridos_mock = [
        {
          id: 10,
          fecha: '2026-12-03',
          tramo: 'ida',
          origen: 'Ceja',
          destino: 'Oficina Central',
          tarifa: 5.5,
          tipo_actividad: 'practicas',
          medio_transporte: 'Minibús',
          solicitud: { id: 15, becario_id: 7, periodo: 'Diciembre 2026', estado: EstadoSolicitud.BORRADOR },
        },
      ];

      const servicio_sin_chrome = new PdfServicio(
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(asistencias_mock)) } as never,
        { findOne: jest.fn().mockResolvedValue(becario_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(recorridos_mock)) } as never,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );

      const res_asist = await servicio_sin_chrome.generarAsistenciaMensualEstudiantePdf({
        becario_id: 7,
        mes: '2026-12',
      });
      expect(res_asist.bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(res_asist.bufer.length).toBeGreaterThan(1000);

      const res_pasajes = await servicio_sin_chrome.generarExpedienteRecorridosEstudiantePdf({
        becario_id: 7,
        mes: '2026-12',
      });
      expect(res_pasajes.bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(res_pasajes.bufer.length).toBeGreaterThan(1000);
    });
  });

  describe('Validación estricta de DTOs F-03 (móvil + web) y configuración cloud Puppeteer', () => {
    const payload_movil_exacto = {
      becario_id: 2,
      becario_nombre: 'Daniel Davalos Quiñonez',
      becario_ci: '9107373 LP',
      pastor_nombre: 'Pr. Juan Carlos Quispe',
      pastor_correo: '',
      pastor_celular: '',
      iglesia_nombre: 'Iglesia Cristiana Central',
      iglesia_direccion: '',
      lider_nombre: '',
      lider_cargo: '',
      declara_nombre: 'Pr. Juan Carlos Quispe',
      declara_ci: '',
      declara_conforme: false,
      estado: 'en_revision',
      convalidado: false,
      campos_formulario: {
        periodo: 'Periodo Activo',
        frecuencia: 'Es miembro en plena comunión',
        compromiso: 'Sí',
        cargo_iglesia: 'Sí',
        cumplimiento: 'Muy bien',
        opinion_general: '',
        declaracion_ci: '',
        fecha_recepcion: '2026-12-22T03:00:00.000Z',
        lider_nombre: '',
        lider_cargo: '',
        frecuencia_asistencia: 'Es miembro en plena comunión',
        demuestra_compromiso: 'Sí',
        ocupa_cargo: 'Sí',
        cargo_2025: '',
        cumplimiento_cargos: 'Muy bien',
        conviccion_llamado: '',
        ejemplo_congregacion: '',
        compromiso_capacitaciones: '',
        testimonio_cristiano: '',
        relacion_miembros: '',
        desarrollo_nuevos_lideres: '',
        fortalezas: '',
        debilidades: '',
        declara_nombre: 'Pr. Juan Carlos Quispe',
        declara_ci: '',
        declara_conforme: false,
      },
      observaciones: '',
    };

    const payload_web_exacto = {
      becario_id: 2,
      becario_nombre: 'Daniel Davalos Quiñonez',
      becario_ci: '9107373 LP',
      pastor_nombre: 'Pr. Juan Carlos Quispe',
      pastor_correo: '',
      pastor_celular: '',
      iglesia_nombre: 'Iglesia Local',
      iglesia_direccion: '',
      lider_nombre: '',
      lider_cargo: '',
      puntaje: 18,
      estado: 'pendiente',
      observaciones: '',
      declara_nombre: 'Pr. Juan Carlos Quispe',
      declara_ci: '',
      declara_conforme: false,
      campos_formulario: {
        lider_nombre: '',
        lider_cargo: '',
        frecuencia_asistencia: 'Es miembro en plena comunión',
        demuestra_compromiso: 'Sí',
        ocupa_cargo: 'Sí',
        cargo_actual: 'Líder',
        cargo_2025: 'Líder',
        cumplimiento_cargos: 'Muy bien',
        conviccion_llamado: '',
        ejemplo_congregacion: '',
        compromiso_capacitaciones: '',
        testimonio_cristiano: '',
        relacion_miembros: '',
        desarrollo_nuevos_lideres: '',
        fortalezas: '',
        debilidades: '',
        opinion_general: '',
        declara_nombre: 'Pr. Juan Carlos Quispe',
        declara_ci: '',
        declara_conforme: false,
        declara_aceptada: false,
      },
    };

    it('aprueba con 0 errores en ValidationPipe estricto (forbidNonWhitelisted: true) el payload EXACTO de móvil y web en ExportarF03PdfDto y genera PDF (%PDF-)', async () => {
      const pipe_global = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const dto_movil = (await pipe_global.transform(payload_movil_exacto, {
        type: 'body',
        metatype: ExportarF03PdfDto,
      })) as ExportarF03PdfDto;

      expect(dto_movil).toBeInstanceOf(ExportarF03PdfDto);
      expect(dto_movil.convalidado).toBe(false);
      expect(dto_movil.becario_id).toBe(2);

      const dto_web = (await pipe_global.transform(payload_web_exacto, {
        type: 'body',
        metatype: ExportarF03PdfDto,
      })) as ExportarF03PdfDto;

      expect(dto_web).toBeInstanceOf(ExportarF03PdfDto);
      expect(dto_web.puntaje).toBe(18);

      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Fallback test')),
      };
      const servicio_f03 = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );

      const resultado = await servicio_f03.generarPdfEvaluacionF03DesdeDatos(dto_movil);
      expect(resultado.bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(resultado.bufer.length).toBeGreaterThan(1500);
    });

    it('aprueba con 0 errores en ValidationPipe estricto los payloads de GuardarFormularioF03Dto y SubirDocumentoFirmadoF03Dto', async () => {
      const pipe_global = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const guardado_movil = await pipe_global.transform(payload_movil_exacto, {
        type: 'body',
        metatype: GuardarFormularioF03Dto,
      });
      expect(guardado_movil).toBeInstanceOf(GuardarFormularioF03Dto);

      const guardado_web = await pipe_global.transform(
        { ...payload_web_exacto, convalidado: true },
        {
          type: 'body',
          metatype: GuardarFormularioF03Dto,
        },
      );
      expect(guardado_web).toBeInstanceOf(GuardarFormularioF03Dto);

      const subida_multipart = await pipe_global.transform(
        { becario_id: '2', periodo_id: '2' },
        {
          type: 'body',
          metatype: SubirDocumentoFirmadoF03Dto,
        },
      );
      expect(subida_multipart).toBeInstanceOf(SubirDocumentoFirmadoF03Dto);
      expect((subida_multipart as SubirDocumentoFirmadoF03Dto).becario_id).toBe(2);
    });

    it('NavegadorPdfServicio en modo cloud invoca el setter setGraphicsMode=false de @sparticuz/chromium y lanza puppeteer-core con headless shell sin --disable-gpu', async () => {
      const prev_mode = process.env.PUPPETEER_MODE;
      const prev_pack = process.env.PUPPETEER_CHROMIUM_PACK_URL;
      const prev_exec = process.env.PUPPETEER_EXECUTABLE_PATH;

      process.env.PUPPETEER_MODE = 'cloud';
      delete process.env.PUPPETEER_CHROMIUM_PACK_URL;
      delete process.env.PUPPETEER_EXECUTABLE_PATH;

      const valor_graficos = { llamado: false, valor: true };
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const chromium_mock = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const puppeteer_mock = require('puppeteer-core').default || require('puppeteer-core');
      const descriptor_previo = Object.getOwnPropertyDescriptor(chromium_mock, 'setGraphicsMode');

      Object.defineProperty(chromium_mock, 'setGraphicsMode', {
        configurable: true,
        set(v: boolean) {
          valor_graficos.llamado = true;
          valor_graficos.valor = v;
        },
      });
      puppeteer_mock.launch.mockClear();

      try {
        const navegador_pdf = new NavegadorPdfServicio();
        await navegador_pdf.generarPdfDesdeHtml('<html><body>Vercel Puppeteer OK</body></html>');

        expect(valor_graficos.llamado).toBe(true);
        expect(valor_graficos.valor).toBe(false);
        expect(puppeteer_mock.launch).toHaveBeenCalledWith(
          expect.objectContaining({
            executablePath: '/usr/bin/chromium',
            headless: 'shell',
            defaultViewport: expect.objectContaining({ width: 1280, height: 1024 }),
            timeout: 30000,
          }),
        );
        const opciones_llamada = puppeteer_mock.launch.mock.calls[0][0] as { args: string[] };
        expect(opciones_llamada.args).toContain('--no-sandbox');
        expect(opciones_llamada.args).toContain('--disable-dev-shm-usage');
        expect(opciones_llamada.args).not.toContain('--disable-gpu');
      } finally {
        if (descriptor_previo) {
          Object.defineProperty(chromium_mock, 'setGraphicsMode', descriptor_previo);
        } else {
          delete chromium_mock.setGraphicsMode;
        }
        if (prev_mode === undefined) delete process.env.PUPPETEER_MODE;
        else process.env.PUPPETEER_MODE = prev_mode;
        if (prev_pack === undefined) delete process.env.PUPPETEER_CHROMIUM_PACK_URL;
        else process.env.PUPPETEER_CHROMIUM_PACK_URL = prev_pack;
        if (prev_exec === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
        else process.env.PUPPETEER_EXECUTABLE_PATH = prev_exec;
      }
    });

    it('NavegadorPdfServicio resuelve ruta explícita de @sparticuz/chromium/bin si executablePath() sin argumentos falla y expone diagnóstico en /health', async () => {
      const prev_mode = process.env.PUPPETEER_MODE;
      const prev_pack = process.env.PUPPETEER_CHROMIUM_PACK_URL;
      const prev_exec = process.env.PUPPETEER_EXECUTABLE_PATH;

      process.env.PUPPETEER_MODE = 'cloud';
      delete process.env.PUPPETEER_CHROMIUM_PACK_URL;
      delete process.env.PUPPETEER_EXECUTABLE_PATH;
      reiniciarDiagnosticoPuppeteer();

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const chromium_mock = require('@sparticuz/chromium').default || require('@sparticuz/chromium');
      const ruta_bin_esperada = resolverDirectorioBinChromium();

      try {
        chromium_mock.executablePath.mockReset();
        chromium_mock.executablePath
          .mockRejectedValueOnce(new Error('The input directory "/var/task/bin" does not exist.'))
          .mockResolvedValueOnce('/tmp/chromium');

        const navegador_pdf = new NavegadorPdfServicio();
        const bufer = await navegador_pdf.generarPdfDesdeHtml('<html><body>OK Bin</body></html>');

        expect(bufer.toString()).toBe('PDF_TEST');
        if (ruta_bin_esperada) {
          expect(chromium_mock.executablePath).toHaveBeenCalledWith(ruta_bin_esperada);
        }

        const app_controlador = new AppControlador(new AppServicio());
        const salud_ok = app_controlador.obtenerEstadoSalud();
        expect(salud_ok.chromium_bin_detectado).toBe(Boolean(ruta_bin_esperada));
        expect(salud_ok.ultimo_error_puppeteer).toBeNull();

        // Simular fallo de Puppeteer con texto que contiene secreto y verificar sanitización en /health
        jest
          .spyOn(navegador_pdf, 'ejecutarConNavegador')
          .mockRejectedValueOnce(new Error('Fallo Chromium con token=supersecreto123'));

        await expect(
          navegador_pdf.generarPdfDesdeHtml('<html><body>Error</body></html>'),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);

        const diagnostico = obtenerDiagnosticoPuppeteer();
        expect(diagnostico.ultimo_error_puppeteer).toContain('Fallo Chromium');
        expect(diagnostico.ultimo_error_puppeteer).not.toContain('supersecreto123');

        const salud_error = app_controlador.obtenerEstadoSalud();
        expect(salud_error.ultimo_error_puppeteer).toContain('token=[REDACTADO]');
      } finally {
        chromium_mock.executablePath.mockReset();
        chromium_mock.executablePath.mockResolvedValue('/usr/bin/chromium');
        reiniciarDiagnosticoPuppeteer();
        if (prev_mode === undefined) delete process.env.PUPPETEER_MODE;
        else process.env.PUPPETEER_MODE = prev_mode;
        if (prev_pack === undefined) delete process.env.PUPPETEER_CHROMIUM_PACK_URL;
        else process.env.PUPPETEER_CHROMIUM_PACK_URL = prev_pack;
        if (prev_exec === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
        else process.env.PUPPETEER_EXECUTABLE_PATH = prev_exec;
      }
    });
  });

  describe('Ajustes de Gerencia BUMAND en PDFs (Refrigerios, Escuela de Líderes, Pasajes vertical y Firmas)', () => {
    it('Formulario de Refrigerios (consolidado e individual) omite "Y RSD", usa subtítulo BUMAND y formatea estados sin "_ADMINISTRACION"', () => {
      const html_consolidado = servicio.generarReporteRefrigeriosConsolidadoHtml({
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
        refrigerios: [
          {
            id: 1,
            fecha: new Date('2026-10-09T12:00:00Z'),
            becario_encargado_1_nombre: 'Nilda Amalia Churata Paye',
            becario_encargado_2_nombre: 'Joel Mamani Quispe',
            descripcion: 'Empanadas con jugo natural',
            cantidad_raciones: 23,
            costo_total_bs: 115,
            monto_devolucion_bs: 115,
            becario_receptor_devolucion_nombre: 'Nilda Amalia Churata Paye',
            estado_reposicion: 'aprobado_administracion',
          } as never,
          {
            id: 2,
            fecha: new Date('2026-10-16T12:00:00Z'),
            becario_encargado_1_nombre: 'Ana Lucia Condori Quispe',
            becario_encargado_2_nombre: 'Daniel Davalos Quiñonez',
            descripcion: 'Sándwich de pollo',
            cantidad_raciones: 23,
            costo_total_bs: 110,
            monto_devolucion_bs: 110,
            becario_receptor_devolucion_nombre: 'Ana Lucia Condori Quispe',
            estado_reposicion: 'en_revision',
          } as never,
          {
            id: 3,
            fecha: new Date('2026-10-23T12:00:00Z'),
            becario_encargado_1_nombre: 'Edgar Elias Alarcon Huanca',
            becario_encargado_2_nombre: 'Adai Belen Huayta Cardozo',
            descripcion: 'Tucumanas',
            cantidad_raciones: 23,
            costo_total_bs: 105,
            monto_devolucion_bs: 105,
            becario_receptor_devolucion_nombre: 'Edgar Elias Alarcon Huanca',
            estado_reposicion: 'pendiente',
          } as never,
          {
            id: 4,
            fecha: new Date('2026-10-30T12:00:00Z'),
            becario_encargado_1_nombre: 'Becario A',
            becario_encargado_2_nombre: 'Becario B',
            descripcion: 'Api con pastel',
            cantidad_raciones: 20,
            costo_total_bs: 100,
            monto_devolucion_bs: 100,
            becario_receptor_devolucion_nombre: 'Becario A',
            estado_reposicion: 'rechazado',
          } as never,
          {
            id: 5,
            fecha: new Date('2026-11-06T12:00:00Z'),
            becario_encargado_1_nombre: 'Becario C',
            becario_encargado_2_nombre: 'Becario D',
            descripcion: 'Cuñapé con café',
            cantidad_raciones: 20,
            costo_total_bs: 95,
            monto_devolucion_bs: 95,
            becario_receptor_devolucion_nombre: 'Becario C',
            estado_reposicion: 'observado',
          } as never,
        ],
      });

      expect(html_consolidado).toContain('FORMULARIO PARA CONTABILIDAD — REFRIGERIOS BUMAND');
      expect(html_consolidado).toContain('BUMAND · Consolidado de Refrigerios y Devoluciones al 100%');
      expect(html_consolidado).toContain('CONTABILIDAD: DESDE: 2026-10-01 · HASTA: 2026-10-31');
      expect(html_consolidado).toContain('TOTALES PARA CONTABILIDAD:');
      expect(html_consolidado).not.toContain('Y RSD');
      expect(html_consolidado).not.toContain('y RSD');
      expect(html_consolidado).not.toContain('Diaconía FRIF-IFD');
      expect(html_consolidado).toContain('>APROBADO<');
      expect(html_consolidado).toContain('>EN REVISIÓN<');
      expect(html_consolidado).toContain('>PENDIENTE<');
      expect(html_consolidado).toContain('>RECHAZADO<');
      expect(html_consolidado).toContain('>OBSERVADO<');
      expect(html_consolidado).not.toContain('APROBADO_ADMINISTRACION');
      expect(html_consolidado).not.toContain('_ADMINISTRACION');

      const html_individual = servicio.generarReporteRefrigerioHtml({
        id: 7,
        fecha: new Date('2026-10-09T12:00:00Z'),
        descripcion: 'Empanadas',
        cantidad_raciones: 23,
        costo_total_bs: 115,
        monto_devolucion_bs: 115,
        estado_reposicion: 'APROBADO_ADMINISTRACION',
      } as never);

      expect(html_individual).toContain('FORMULARIO PARA CONTABILIDAD — REFRIGERIOS BUMAND');
      expect(html_individual).not.toContain('Y RSD');
      expect(html_individual).toContain('<strong>ESTADO:</strong> APROBADO');
      expect(html_individual).not.toContain('APROBADO_ADMINISTRACION');
    });

    it('Expediente de Pasajes nativo pdf-lib genera página vertical A4 (portrait) en 1 hoja para 16 tramos', async () => {
      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium no disponible')),
      };
      const becario_mock = {
        id: 2,
        usuario_id: 22,
        ci: '9107373 LP',
        carrera: 'Ingeniería de Sistemas',
        universidad: 'UMSA',
        lugar_practica: { nombre: 'Oficina Central' },
        usuario: { nombre: 'Daniel Davalos Quiñonez' },
        supervisor: { nombre: 'Franz Raul Salazar Vasquez' },
      };
      const recorridos_16 = Array.from({ length: 16 }, (_, idx) => ({
        id: idx + 1,
        fecha: `2026-12-${String(Math.floor(idx / 2) + 1).padStart(2, '0')}`,
        tramo: idx % 2 === 0 ? 'ida' : 'vuelta',
        origen: idx % 2 === 0 ? 'Ceja' : 'Oficina Central',
        destino: idx % 2 === 0 ? 'Oficina Central' : 'Ceja',
        calles_declaradas: 'Autopista LP-EA',
        medio_transporte: 'Minibús',
        tipo_actividad: 'practicas',
        tarifa: 5.5,
        solicitud: {
          id: 15,
          becario_id: 2,
          periodo: 'Diciembre 2026',
          estado: EstadoSolicitud.BORRADOR,
        },
      }));

      const servicio_nativo = new PdfServicio(
        undefined,
        undefined,
        undefined,
        { findOne: jest.fn().mockResolvedValue(becario_mock) } as never,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(recorridos_16)) } as never,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );

      const res = await servicio_nativo.generarExpedienteRecorridosEstudiantePdf({
        becario_id: 2,
        mes: '2026-12',
      });

      const doc = await PDFDocument.load(res.bufer);
      expect(doc.getPageCount()).toBe(1);
      const { width, height } = doc.getPage(0).getSize();
      expect(height).toBeGreaterThan(width);
    });
  });

  describe('Orientación vertical A4 obligatoria en el 100% de los PDFs y consolidación sin duplicados en Escuela de Líderes', () => {
    it('todos los reportes de PdfServicio invocan generarPdf con landscape: false (0 llamadas con landscape: true) y HTML en A4 portrait', async () => {
      const navegador_mock = {
        generarPdfDesdeHtml: jest.fn().mockResolvedValue(Buffer.from('PDF_VERTICAL_OK')),
      };

      const becario_base = {
        id: 1,
        usuario_id: 11,
        ci: '9107373 LP',
        carrera: 'Ingeniería de Sistemas',
        universidad: 'UMSA',
        lugar_practica: { nombre: 'Oficina Central' },
        usuario: { nombre: 'Daniel Davalos Quiñonez' },
        supervisor: { nombre: 'Franz Raul Salazar Vasquez' },
      };

      const servicio_todos = new PdfServicio(
        { findOne: jest.fn().mockResolvedValue(null) } as never,
        { find: jest.fn().mockResolvedValue([]) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        {
          find: jest.fn().mockResolvedValue([becario_base]),
          findOne: jest.fn().mockResolvedValue(becario_base),
        } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        {
          findOne: jest.fn().mockResolvedValue(null),
          createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])),
        } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        navegador_mock as unknown as NavegadorPdfServicio,
      );

      await servicio_todos.generarPdfEvaluacionF03({ id: 1, becario: becario_base });
      await servicio_todos.generarActaEventoPdf(1);
      await servicio_todos.generarReporteEvaluacionSemestralPdf([]);
      await servicio_todos.generarCorteAsistenciaPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarExpedienteRecorridosEstudiantePdf({
        becario_id: 1,
        mes: '2026-12',
      });
      await servicio_todos.generarAsistenciaMensualEstudiantePdf({
        becario_id: 1,
        mes: '2026-12',
      });
      await servicio_todos.generarReporteRefrigerioPdf(1);
      await servicio_todos.generarReporteRefrigeriosConsolidadoPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarConsolidadoAuditoriaPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarPasajesGeneralPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarJustificacionesGeneralPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarAsistenciaGeneralPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarDonacionRefrigerioPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarDonacionTransportePdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      await servicio_todos.generarAsistenciaEscuelaLideresPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });

      expect(navegador_mock.generarPdfDesdeHtml).toHaveBeenCalledTimes(15);

      const llamadas_landscape = navegador_mock.generarPdfDesdeHtml.mock.calls.filter(
        ([, opciones]) => opciones?.landscape === true,
      );
      expect(llamadas_landscape).toHaveLength(0);

      for (const [html, opciones] of navegador_mock.generarPdfDesdeHtml.mock.calls) {
        expect(opciones?.landscape).toBe(false);
        expect(html).not.toMatch(/size:\s*A4\s+landscape/i);
        expect(html).toMatch(/size:\s*A4\s+portrait/i);
      }

      // Verificar que el motor nativo pdf-lib de Corte de Asistencia también emite páginas verticales A4 ([595.28, 841.89])
      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium no disponible')),
      };
      const servicio_nativo = new PdfServicio(
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock([])) } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );
      const bufer_corte = await servicio_nativo.generarCorteAsistenciaPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });
      const doc_corte = await PDFDocument.load(bufer_corte);
      const { width, height } = doc_corte.getPage(0).getSize();
      expect(height).toBeGreaterThan(width);
      expect(Math.round(width)).toBe(595);
      expect(Math.round(height)).toBe(842);
    });

    it('generarAsistenciaEscuelaLideresPdf consolida a Lizbeth Pacasi Machaca (marcación 2026-11-27 + permiso 2026-12-11) en exactamente 1 fila única con ambos permisos, suma multas y usa landscape: false', async () => {
      const becarios_mock = [
        { id: 10, ci: '9911223 LP', usuario: { nombre: 'Lizbeth Pacasi Machaca' } },
        { id: 11, ci: '8822334 LP', usuario: { nombre: 'Adai Belen Huayta Cardozo' } },
        { id: 12, ci: '7733445 LP', usuario: { nombre: 'Zulema Quispe Mamani' } },
      ];

      const registros_mock = [
        {
          id: 101,
          becario_id: 10,
          tipo: 'escuela_lideres',
          fecha: new Date('2026-11-27T00:00:00Z'),
          hora_prevista: '14:30',
          hora_ingreso: '14:57:41',
          minutos_retraso: 27,
          becario: becarios_mock[0],
        },
        {
          id: 102,
          becario_id: 11,
          tipo: 'escuela_lideres',
          fecha: new Date('2026-11-27T00:00:00Z'),
          hora_prevista: '14:30',
          hora_ingreso: '14:22:10',
          minutos_retraso: 0,
          becario: becarios_mock[1],
        },
        {
          id: 103,
          becario_id: 12,
          tipo: 'escuela_lideres',
          fecha: new Date('2026-11-27T00:00:00Z'),
          hora_prevista: '14:30',
          hora_ingreso: '14:50:00',
          minutos_retraso: 20,
          becario: becarios_mock[2],
        },
      ];

      const justificaciones_mock = [
        {
          id: 201,
          becario_id: 10,
          tipo_incidencia: 'escuela_lideres',
          referencia_id: 101,
          fecha_incidencia: new Date('2026-11-27T00:00:00Z'),
          motivo: 'Motivos de la Universidad',
          estado: 'aprobado_administracion',
          becario: becarios_mock[0],
        },
        {
          id: 202,
          becario_id: 10,
          tipo_incidencia: 'escuela_lideres',
          referencia_id: null,
          fecha_incidencia: new Date('2026-12-11T00:00:00Z'),
          motivo: 'CITA DENTAL',
          estado: 'aprobado_administracion',
          becario: becarios_mock[0],
        },
      ];

      const multas_mock = [
        {
          id: 301,
          becario_id: 12,
          asistencia_id: 103,
          minutos_retraso: 20,
          monto_bs: 20,
          motivo: 'Retraso en Escuela de Líderes',
          fecha_aplicacion: new Date('2026-11-27T14:50:00Z'),
          becario: becarios_mock[2],
        },
        {
          id: 302,
          becario_id: 12,
          asistencia_id: null,
          minutos_retraso: 0,
          monto_bs: 30,
          motivo: 'Inasistencia en Escuela de Líderes',
          fecha_aplicacion: new Date('2026-12-11T15:00:00Z'),
          becario: becarios_mock[2],
        },
      ];

      const servicio_pdf = new PdfServicio(
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(registros_mock)) } as never,
        { find: jest.fn().mockResolvedValue(becarios_mock) } as never,
        undefined,
        undefined,
        undefined,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(justificaciones_mock)) } as never,
        { createQueryBuilder: jest.fn().mockReturnValue(crearConstructorConsultaMock(multas_mock)) } as never,
      );

      const espia_pdf = jest
        .spyOn(servicio_pdf, 'generarPdf')
        .mockResolvedValue(Buffer.from('PDF_LIDERES_VERTICAL_UNICO'));

      const res = await servicio_pdf.generarAsistenciaEscuelaLideresPdf({
        fecha_inicio: '2026-11-24',
        fecha_fin: '2026-12-23',
      });

      expect(res.bufer.toString()).toBe('PDF_LIDERES_VERTICAL_UNICO');
      const [html, opciones] = espia_pdf.mock.calls[0];
      expect(opciones).toEqual(
        expect.objectContaining({
          format: 'A4',
          landscape: false,
        }),
      );
      expect(html).toContain('size: A4 portrait; margin: 10mm;');
      expect(html).not.toContain('A4 landscape');

      const tbody_match = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
      expect(tbody_match).not.toBeNull();
      const tbody = tbody_match![1];

      // Exactamente 3 filas (1 por becario único, NUNCA 4 ni 5)
      const filas_tr = tbody.match(/<tr\b/g) || [];
      expect(filas_tr).toHaveLength(3);

      // Lizbeth aparece EXACTAMENTE 1 vez en tbody
      const apariciones_lizbeth = tbody.match(/Lizbeth Pacasi Machaca/g) || [];
      expect(apariciones_lizbeth).toHaveLength(1);

      // Zulema aparece EXACTAMENTE 1 vez con multas sumadas (20 + 30 = Bs 50,00)
      const apariciones_zulema = tbody.match(/Zulema Quispe Mamani/g) || [];
      expect(apariciones_zulema).toHaveLength(1);
      expect(tbody).toContain('Bs 50,00');

      // Ambos permisos y fechas de Lizbeth consolidados en su única fila
      expect(tbody).toContain('2026-11-27');
      expect(tbody).toContain('2026-12-11');
      expect(tbody).toContain('14:57:41');
      expect(tbody).toContain('Motivos de la Universidad');
      expect(tbody).toContain('CITA DENTAL');

      // Orden alfabético por nombre de becario: Adai -> Lizbeth -> Zulema
      const pos_adai = tbody.indexOf('Adai Belen Huayta Cardozo');
      const pos_lizbeth = tbody.indexOf('Lizbeth Pacasi Machaca');
      const pos_zulema = tbody.indexOf('Zulema Quispe Mamani');
      expect(pos_adai).toBeGreaterThan(-1);
      expect(pos_lizbeth).toBeGreaterThan(pos_adai);
      expect(pos_zulema).toBeGreaterThan(pos_lizbeth);
    });

    it('genera Formulario F-03 en blanco sin datos precargados de becarios ni pastores', async () => {
      const html_vacio = servicio.generarPdfEvaluacionF03VacioHtml();
      expect(html_vacio).toContain('FORMULARIO F-03: EVALUACIÓN PASTORAL DEL BECARIO');
      expect(html_vacio).toContain('Plantilla oficial en blanco');
      expect(html_vacio).toContain('FIRMA DEL PASTOR');
      expect(html_vacio).toContain('SELLO DE LA IGLESIA');
      expect(html_vacio).toContain('page-break-before: always');
      expect(html_vacio).not.toContain('Sin registrar');
      expect(html_vacio).not.toContain('Sin responder');
      expect(html_vacio).not.toContain('Estudiante BUMAN-D');

      const navegador_caido = {
        generarPdfDesdeHtml: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('Chromium no disponible')),
      };
      const servicio_nativo = new PdfServicio(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        navegador_caido as unknown as NavegadorPdfServicio,
      );
      const bufer = await servicio_nativo.generarPdfEvaluacionF03Vacio();
      expect(bufer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      const doc = await PDFDocument.load(bufer);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    });
  });
});
