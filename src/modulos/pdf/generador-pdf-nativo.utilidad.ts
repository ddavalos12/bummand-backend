import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import type { OpcionesGeneracionPdf } from './navegador-pdf.servicio';
import { ZONA_HORARIA_BOLIVIA } from '../../utilidades/fecha-bolivia.utilidad';

function esTipoPracticasNativo(tipo?: string | null): boolean {
  if (!tipo || !String(tipo).trim()) return true;
  const norm = String(tipo)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  return norm === 'practicas' || norm === 'practica';
}

function formatearActividadPasajeNativo(tipo?: string | null): string {
  const limpio = String(tipo ?? '').trim();
  if (!limpio) return 'PRÁCTICAS';
  const norm = limpio
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (norm === 'practicas' || norm === 'practica') return 'PRÁCTICAS';
  if (norm === 'acciones servicio' || norm === 'acciones de servicio') {
    return 'ACCIONES DE SERVICIO';
  }
  if (norm === 'escuela lideres' || norm === 'escuela de lideres') {
    return 'ESCUELA DE LÍDERES';
  }
  return limpio.replace(/_/g, ' ').toUpperCase();
}

function formatearFechaBoliviaNativo(fecha: Date = new Date()): string {
  return fecha.toLocaleDateString('es-BO', {
    timeZone: ZONA_HORARIA_BOLIVIA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

const COLOR_AZUL_OSCURO = rgb(3 / 255, 86 / 255, 131 / 255);
const COLOR_AZUL_PRIMARIO = rgb(0, 123 / 255, 190 / 255);
const COLOR_CIELO = rgb(0, 171 / 255, 189 / 255);
const COLOR_AMARILLO = rgb(255 / 255, 182 / 255, 0);
const COLOR_FONDO_SUAVE = rgb(248 / 255, 250 / 255, 252 / 255);
const COLOR_FILA_ALTERNA = rgb(241 / 255, 245 / 255, 249 / 255);
const COLOR_TEXTO = rgb(26 / 255, 26 / 255, 26 / 255);
const COLOR_GRIS = rgb(100 / 255, 116 / 255, 139 / 255);
const COLOR_BORDE = rgb(203 / 255, 213 / 255, 225 / 255);
const COLOR_BLANCO = rgb(1, 1, 1);

export interface PreguntaRespuestaF03Pdf {
  numero: string;
  pregunta: string;
  respuesta: string;
}

export interface DatosPdfFormularioF03 {
  evaluacion_id: number;
  periodo_nombre: string;
  estado: string;
  puntaje_texto: string;
  becario_nombre: string;
  becario_ci: string;
  becario_carrera: string;
  becario_universidad: string;
  pastor_nombre: string;
  pastor_correo: string;
  pastor_celular: string;
  iglesia_nombre: string;
  iglesia_direccion: string;
  lider_nombre: string;
  lider_cargo: string;
  preguntas: PreguntaRespuestaF03Pdf[];
  observaciones: string;
  declara_nombre: string;
  declara_ci: string;
  declara_conforme: boolean;
  fecha_emision: string;
}

export interface ItemAsistenciaMensualPdf {
  numero: number;
  fecha: string;
  tipo: string;
  hora_ingreso: string;
  hora_salida: string;
  horas_hms: string;
  estado?: string;
}

export interface DatosPdfAsistenciaMensual {
  nombre_estudiante: string;
  ci_estudiante: string;
  carrera_estudiante: string;
  universidad_estudiante: string;
  sede_estudiante: string;
  supervisor_nombre: string;
  horario_practica: string;
  mes_nombre: string;
  fecha_emision: string;
  items: ItemAsistenciaMensualPdf[];
  horas_totales_hms: string;
  horas_practicas: string;
  horas_lideres?: string;
  horas_servicio?: string;
  meta_horas_hms?: string;
  pct_avance?: number;
}

export interface ItemExpedientePasajesPdf {
  numero: number;
  fecha: string;
  dia_semana: string;
  tramo: string;
  origen: string;
  destino: string;
  calles_declaradas: string;
  medio_transporte: string;
  tipo_actividad: string;
  tarifa: number;
}

export interface DatosPdfExpedientePasajes {
  nombre_estudiante: string;
  ci_estudiante: string;
  carrera_estudiante: string;
  universidad_estudiante: string;
  sede_estudiante: string;
  supervisor_nombre: string;
  mes_nombre: string;
  fecha_emision: string;
  items: ItemExpedientePasajesPdf[];
  total_bruto: number;
  total_devolucion: number;
  total_tramos: number;
}

export interface FilaDonacionTransportePdf {
  numero: number;
  nombres: string;
  apellidos: string;
  total_bs_formateado: string;
}

export interface DatosPdfDonacionTransporte {
  mes_titulo: string;
  incluir_firma: boolean;
  filas: FilaDonacionTransportePdf[];
  total_general_formateado: string;
  leyenda_pie: string;
  firmante_1_nombre: string;
  firmante_1_cargo: string;
  firmante_2_nombre: string;
  firmante_2_cargo: string;
  fecha_emision: string;
}

export interface FilaCorteAsistenciaPdf {
  numero: number;
  nombre: string;
  ci: string;
  sede: string;
  fecha: string;
  previsto: string;
  real: string;
  horas_hms: string;
  retraso_texto: string;
  estado: string;
}

export interface DatosPdfCorteAsistencia {
  ventana_texto: string;
  segmentacion: string;
  fecha_emision: string;
  total_registros: number;
  pct_puntualidad: string;
  incidencias_retraso: number;
  promedio_demora: number;
  total_horas_hms: string;
  filas: FilaCorteAsistenciaPdf[];
}

const ENTIDADES_HTML: Readonly<Record<string, string>> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&aacute;': 'á',
  '&eacute;': 'é',
  '&iacute;': 'í',
  '&oacute;': 'ó',
  '&uacute;': 'ú',
  '&ntilde;': 'ñ',
  '&Aacute;': 'Á',
  '&Eacute;': 'É',
  '&Iacute;': 'Í',
  '&Oacute;': 'Ó',
  '&Uacute;': 'Ú',
  '&Ntilde;': 'Ñ',
  '&uuml;': 'ü',
  '&Uuml;': 'Ü',
  '&deg;': '°',
  '&middot;': '·',
  '&bull;': '-',
  '&mdash;': '-',
  '&ndash;': '-',
  '&rarr;': '->',
  '&larr;': '<-',
};

export function sanitizarWinAnsi(valor: unknown, defecto = ''): string {
  let texto = String(valor ?? defecto);
  for (const [entidad, reemplazo] of Object.entries(ENTIDADES_HTML)) {
    texto = texto.split(entidad).join(reemplazo);
  }
  texto = texto
    .replace(/&#(\d+);/g, (_, codigo: string) => {
      const num = Number(codigo);
      return Number.isFinite(num) ? String.fromCharCode(num) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/[→➔➜]/g, '->')
    .replace(/[←]/g, '<-')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[•·]/g, '-')
    .replace(/[✓✔]/g, '[x]')
    .replace(/[✗✘]/g, '[ ]')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let salida = '';
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      salida += texto[i];
    } else {
      salida += ' ';
    }
  }
  return salida.replace(/\s+/g, ' ').trim();
}

function envolverTextoPorAncho(
  texto: string,
  fuente: PDFFont,
  tamano: number,
  ancho_max: number,
): string[] {
  const limpio = sanitizarWinAnsi(texto);
  if (!limpio) return ['-'];

  const palabras = limpio.split(' ');
  const lineas: string[] = [];
  let linea_actual = '';

  for (const palabra of palabras) {
    const candidato = linea_actual ? `${linea_actual} ${palabra}` : palabra;
    if (fuente.widthOfTextAtSize(candidato, tamano) <= ancho_max) {
      linea_actual = candidato;
      continue;
    }

    if (linea_actual) {
      lineas.push(linea_actual);
      linea_actual = '';
    }

    if (fuente.widthOfTextAtSize(palabra, tamano) <= ancho_max) {
      linea_actual = palabra;
    } else {
      let trozo = '';
      for (const caracter of palabra) {
        if (fuente.widthOfTextAtSize(trozo + caracter, tamano) <= ancho_max) {
          trozo += caracter;
        } else {
          if (trozo) lineas.push(trozo);
          trozo = caracter;
        }
      }
      linea_actual = trozo;
    }
  }

  if (linea_actual) {
    lineas.push(linea_actual);
  }
  return lineas.length > 0 ? lineas : ['-'];
}

function dibujarMembretePagina(
  pagina: PDFPage,
  fuente_regular: PDFFont,
  fuente_negrita: PDFFont,
  titulo: string,
  subtitulo: string,
  etiqueta_derecha: string,
): number {
  const { width, height } = pagina.getSize();
  const margen_x = 36;

  pagina.drawRectangle({
    x: 0,
    y: height - 52,
    width,
    height: 52,
    color: COLOR_AZUL_OSCURO,
  });
  pagina.drawRectangle({
    x: 0,
    y: height - 56,
    width,
    height: 4,
    color: COLOR_AMARILLO,
  });

  pagina.drawText('DIACONIA FRIF-IFD', {
    x: margen_x,
    y: height - 24,
    size: 11,
    font: fuente_negrita,
    color: COLOR_BLANCO,
  });
  pagina.drawText('SISTEMA BUMAN-D - GESTION INTEGRAL DE BECAS', {
    x: margen_x,
    y: height - 38,
    size: 8,
    font: fuente_regular,
    color: rgb(224 / 255, 242 / 255, 254 / 255),
  });

  const texto_der = sanitizarWinAnsi(etiqueta_derecha);
  const ancho_der = fuente_regular.widthOfTextAtSize(texto_der, 8);
  pagina.drawText(texto_der, {
    x: Math.max(margen_x, width - margen_x - ancho_der),
    y: height - 31,
    size: 8,
    font: fuente_regular,
    color: COLOR_BLANCO,
  });

  const lineas_titulo = envolverTextoPorAncho(
    titulo,
    fuente_negrita,
    12,
    width - margen_x * 2,
  );
  let y_cursor = height - 74;
  for (const linea of lineas_titulo) {
    pagina.drawText(linea, {
      x: margen_x,
      y: y_cursor,
      size: 12,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    });
    y_cursor -= 15;
  }

  const lineas_sub = envolverTextoPorAncho(
    subtitulo,
    fuente_regular,
    8.5,
    width - margen_x * 2,
  );
  for (const linea of lineas_sub) {
    pagina.drawText(linea, {
      x: margen_x,
      y: y_cursor,
      size: 8.5,
      font: fuente_regular,
      color: COLOR_GRIS,
    });
    y_cursor -= 11;
  }

  return y_cursor - 6;
}

function agregarPieNumeracion(
  documento: PDFDocument,
  fuente_regular: PDFFont,
  texto_pie: string,
): void {
  const paginas = documento.getPages();
  const total = paginas.length;
  for (let i = 0; i < total; i++) {
    const pagina = paginas[i];
    const { width } = pagina.getSize();
    pagina.drawRectangle({
      x: 0,
      y: 0,
      width,
      height: 22,
      color: COLOR_FONDO_SUAVE,
    });
    const linea = sanitizarWinAnsi(`${texto_pie} - Pagina ${i + 1} de ${total}`);
    const ancho = fuente_regular.widthOfTextAtSize(linea, 7);
    pagina.drawText(linea, {
      x: (width - ancho) / 2,
      y: 8,
      size: 7,
      font: fuente_regular,
      color: COLOR_GRIS,
    });
  }
}

function formatearEstadoF03LegibleNativo(estado?: string | null): string {
  const crudo = String(estado ?? 'PENDIENTE').trim();
  if (!crudo) return 'Pendiente';
  const norm = crudo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');

  const mapa: Record<string, string> = {
    pendiente: 'Pendiente',
    borrador: 'Borrador',
    en_revision: 'En revision',
    revisado_supervisor: 'En revision',
    revisado: 'En revision',
    aprobado: 'Aprobado',
    aprobada: 'Aprobada',
    aprobado_administracion: 'Aprobado',
    aprobada_administracion: 'Aprobada',
    rechazado: 'Rechazado',
    rechazada: 'Rechazada',
    observado: 'Observado',
    observada: 'Observada',
    convalidado: 'Convalidado',
    completado: 'Completado',
    enviado: 'Enviado',
    firmado: 'Firmado',
  };

  if (mapa[norm]) return mapa[norm];
  const limpio = crudo.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : 'Pendiente';
}

export async function generarPdfFormularioF03Nativo(
  datos: DatosPdfFormularioF03,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 36;
  const ancho_contenido = ancho_pagina - margen_x * 2;
  const estado_legible = formatearEstadoF03LegibleNativo(datos.estado);

  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'FORMULARIO F-03: EVALUACION PASTORAL DEL BECARIO',
    `Programa de Becas - Escuela de Lideres BUMAN-D | Periodo: ${datos.periodo_nombre} | Estado: ${estado_legible}`,
    `Emision: ${datos.fecha_emision}`,
  );

  const asegurarEspacio = (necesario: number): void => {
    if (y - necesario < 42) {
      pagina = doc.addPage([ancho_pagina, alto_pagina]);
      y = dibujarMembretePagina(
        pagina,
        fuente_regular,
        fuente_negrita,
        'FORMULARIO F-03: EVALUACION PASTORAL DEL BECARIO (CONT.)',
        `Becario: ${datos.becario_nombre} | Iglesia: ${datos.iglesia_nombre}`,
        `Emision: ${datos.fecha_emision}`,
      );
    }
  };

  const dibujarTituloSeccion = (texto: string): void => {
    asegurarEspacio(26);
    pagina.drawRectangle({
      x: margen_x,
      y: y - 16,
      width: ancho_contenido,
      height: 18,
      color: COLOR_AZUL_OSCURO,
    });
    pagina.drawText(sanitizarWinAnsi(texto), {
      x: margen_x + 8,
      y: y - 11,
      size: 8.8,
      font: fuente_negrita,
      color: COLOR_BLANCO,
    });
    y -= 24;
  };

  const dibujarParesMetadatos = (
    pares: Array<[string, string]>,
  ): void => {
    const mitad = ancho_contenido / 2 - 4;
    for (let i = 0; i < pares.length; i += 2) {
      const izq = pares[i];
      const der = pares[i + 1];
      const lineas_izq = envolverTextoPorAncho(
        `${izq[0]}: ${izq[1] || 'Sin registrar'}`,
        fuente_regular,
        8.5,
        mitad - 12,
      );
      const lineas_der = der
        ? envolverTextoPorAncho(
            `${der[0]}: ${der[1] || 'Sin registrar'}`,
            fuente_regular,
            8.5,
            mitad - 12,
          )
        : [];
      const max_lineas = Math.max(lineas_izq.length, lineas_der.length, 1);
      const alto_fila = max_lineas * 11 + 8;

      asegurarEspacio(alto_fila + 4);
      pagina.drawRectangle({
        x: margen_x,
        y: y - alto_fila,
        width: ancho_contenido,
        height: alto_fila,
        color: COLOR_FONDO_SUAVE,
        borderColor: COLOR_BORDE,
        borderWidth: 0.6,
      });

      let y_linea = y - 11;
      for (const l of lineas_izq) {
        pagina.drawText(l, {
          x: margen_x + 6,
          y: y_linea,
          size: 8.5,
          font: fuente_regular,
          color: COLOR_TEXTO,
        });
        y_linea -= 11;
      }

      if (der) {
        let y_der = y - 11;
        for (const l of lineas_der) {
          pagina.drawText(l, {
            x: margen_x + mitad + 10,
            y: y_der,
            size: 8.5,
            font: fuente_regular,
            color: COLOR_TEXTO,
          });
          y_der -= 11;
        }
      }

      y -= alto_fila + 2;
    }
    y -= 6;
  };

  dibujarTituloSeccion('I. DATOS DEL PASTOR, CONGREGACION Y BECARIO');
  dibujarParesMetadatos([
    ['Becario', datos.becario_nombre],
    ['C.I. Becario', datos.becario_ci],
    ['Carrera', `${datos.becario_carrera} (${datos.becario_universidad})`],
    ['Calificacion Modulo 1', datos.puntaje_texto],
    ['Pastor Evaluador', datos.pastor_nombre],
    ['Correo Pastor', datos.pastor_correo],
    ['Celular Pastor', datos.pastor_celular],
    ['Iglesia Local', datos.iglesia_nombre],
    ['Direccion Iglesia', datos.iglesia_direccion],
    ['Lider / Cargo', `${datos.lider_nombre || '-'} (${datos.lider_cargo || '-'})`],
  ]);

  dibujarTituloSeccion('II. REFERENCIAS Y RESPUESTAS DEL FORMULARIO F-03');

  for (let idx = 0; idx < datos.preguntas.length; idx++) {
    const item = datos.preguntas[idx];
    const encabezado_preg = `${item.numero}. ${item.pregunta}`;
    const lineas_preg = envolverTextoPorAncho(
      encabezado_preg,
      fuente_negrita,
      8.2,
      ancho_contenido - 14,
    );
    const lineas_resp = envolverTextoPorAncho(
      item.respuesta || 'Sin respuesta registrada.',
      fuente_regular,
      8.5,
      ancho_contenido - 14,
    );

    const alto_bloque = lineas_preg.length * 10.5 + lineas_resp.length * 11 + 12;
    asegurarEspacio(alto_bloque + 4);

    pagina.drawRectangle({
      x: margen_x,
      y: y - alto_bloque,
      width: ancho_contenido,
      height: alto_bloque,
      color: idx % 2 === 0 ? COLOR_BLANCO : COLOR_FONDO_SUAVE,
      borderColor: COLOR_BORDE,
      borderWidth: 0.5,
    });

    let y_texto = y - 11;
    for (const lp of lineas_preg) {
      pagina.drawText(lp, {
        x: margen_x + 7,
        y: y_texto,
        size: 8.2,
        font: fuente_negrita,
        color: COLOR_AZUL_OSCURO,
      });
      y_texto -= 10.5;
    }
    for (const lr of lineas_resp) {
      pagina.drawText(lr, {
        x: margen_x + 7,
        y: y_texto,
        size: 8.5,
        font: fuente_regular,
        color: COLOR_TEXTO,
      });
      y_texto -= 11;
    }

    y -= alto_bloque + 3;
  }

  if (datos.observaciones && datos.observaciones.trim()) {
    const lineas_obs = envolverTextoPorAncho(
      datos.observaciones,
      fuente_regular,
      8.5,
      ancho_contenido - 14,
    );
    const alto_obs = lineas_obs.length * 11 + 22;
    asegurarEspacio(alto_obs + 6);
    pagina.drawRectangle({
      x: margen_x,
      y: y - alto_obs,
      width: ancho_contenido,
      height: alto_obs,
      color: COLOR_FONDO_SUAVE,
      borderColor: COLOR_CIELO,
      borderWidth: 0.7,
    });
    pagina.drawText('OBSERVACIONES ADICIONALES:', {
      x: margen_x + 7,
      y: y - 12,
      size: 8.2,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    });
    let y_o = y - 24;
    for (const lo of lineas_obs) {
      pagina.drawText(lo, {
        x: margen_x + 7,
        y: y_o,
        size: 8.5,
        font: fuente_regular,
        color: COLOR_TEXTO,
      });
      y_o -= 11;
    }
    y -= alto_obs + 8;
  }

  // Forzar explícitamente el inicio de III. Declaración Jurada, IV. Firmas/Sello y nota final en una segunda hoja limpia
  pagina = doc.addPage([ancho_pagina, alto_pagina]);
  y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'FORMULARIO F-03: DECLARACION JURADA Y FIRMAS',
    `Becario: ${datos.becario_nombre} | Iglesia: ${datos.iglesia_nombre} | Periodo: ${datos.periodo_nombre}`,
    `Emision: ${datos.fecha_emision}`,
  );
  y -= 6;

  dibujarTituloSeccion('III. DECLARACION JURADA');
  const texto_jurado =
    'Como pastor de la congregacion del/la becario, declaro bajo fe de verdad que todos los datos y valoraciones proporcionados en el presente Formulario F-03 son veridicos.';
  const lineas_jurado = envolverTextoPorAncho(
    texto_jurado,
    fuente_regular,
    8.5,
    ancho_contenido - 14,
  );
  const alto_jurado = lineas_jurado.length * 11 + 36;
  asegurarEspacio(alto_jurado + 8);

  pagina.drawRectangle({
    x: margen_x,
    y: y - alto_jurado,
    width: ancho_contenido,
    height: alto_jurado,
    color: COLOR_FONDO_SUAVE,
    borderColor: COLOR_BORDE,
    borderWidth: 0.7,
  });

  let y_j = y - 12;
  for (const lj of lineas_jurado) {
    pagina.drawText(lj, {
      x: margen_x + 7,
      y: y_j,
      size: 8.5,
      font: fuente_regular,
      color: COLOR_TEXTO,
    });
    y_j -= 11;
  }
  const conformidad = datos.declara_conforme
    ? '[X] Declaracion jurada aceptada'
    : '[ ] Declaracion jurada pendiente';
  pagina.drawText(
    sanitizarWinAnsi(
      `Nombre del Pastor: ${datos.declara_nombre || datos.pastor_nombre || '-'}   |   C.I.: ${datos.declara_ci || '-'}`,
    ),
    {
      x: margen_x + 7,
      y: y_j - 4,
      size: 8.5,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    },
  );
  pagina.drawText(sanitizarWinAnsi(conformidad), {
    x: margen_x + 7,
    y: y_j - 16,
    size: 8.2,
    font: fuente_regular,
    color: COLOR_TEXTO,
  });
  y -= alto_jurado + 10;

  dibujarTituloSeccion('IV. FIRMA DEL PASTOR Y SELLO OFICIAL DE LA IGLESIA');
  asegurarEspacio(135);

  const ancho_caja = (ancho_contenido - 14) / 2;
  const alto_caja = 104;

  pagina.drawRectangle({
    x: margen_x,
    y: y - alto_caja,
    width: ancho_caja,
    height: alto_caja,
    color: COLOR_BLANCO,
    borderColor: COLOR_AZUL_OSCURO,
    borderWidth: 0.9,
  });
  pagina.drawLine({
    start: { x: margen_x + 22, y: y - 64 },
    end: { x: margen_x + ancho_caja - 22, y: y - 64 },
    thickness: 0.8,
    color: COLOR_TEXTO,
  });
  const etiqueta_firma = 'FIRMA DEL PASTOR';
  const w_firma = fuente_negrita.widthOfTextAtSize(etiqueta_firma, 8.5);
  pagina.drawText(etiqueta_firma, {
    x: margen_x + (ancho_caja - w_firma) / 2,
    y: y - 76,
    size: 8.5,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });
  const nombre_firma = sanitizarWinAnsi(
    datos.declara_nombre || datos.pastor_nombre || 'Nombre y Apellido del Pastor',
  );
  const w_nf = fuente_regular.widthOfTextAtSize(nombre_firma, 7.8);
  pagina.drawText(nombre_firma, {
    x: margen_x + Math.max(8, (ancho_caja - w_nf) / 2),
    y: y - 88,
    size: 7.8,
    font: fuente_regular,
    color: COLOR_GRIS,
  });
  const ci_firma = sanitizarWinAnsi(`C.I.: ${datos.declara_ci || '_________________'}`);
  const w_ci = fuente_regular.widthOfTextAtSize(ci_firma, 7.5);
  pagina.drawText(ci_firma, {
    x: margen_x + Math.max(8, (ancho_caja - w_ci) / 2),
    y: y - 98,
    size: 7.5,
    font: fuente_regular,
    color: COLOR_GRIS,
  });

  const x_sello = margen_x + ancho_caja + 14;
  pagina.drawRectangle({
    x: x_sello,
    y: y - alto_caja,
    width: ancho_caja,
    height: alto_caja,
    color: COLOR_FONDO_SUAVE,
    borderColor: COLOR_AZUL_PRIMARIO,
    borderWidth: 0.9,
  });
  const etiqueta_sello = 'SELLO DE LA IGLESIA';
  const w_sello = fuente_negrita.widthOfTextAtSize(etiqueta_sello, 8.5);
  pagina.drawText(etiqueta_sello, {
    x: x_sello + (ancho_caja - w_sello) / 2,
    y: y - 16,
    size: 8.5,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });
  const texto_espacio = '(Espacio reservado para sello oficial)';
  const w_esp = fuente_regular.widthOfTextAtSize(texto_espacio, 7.2);
  pagina.drawText(texto_espacio, {
    x: x_sello + (ancho_caja - w_esp) / 2,
    y: y - 54,
    size: 7.2,
    font: fuente_regular,
    color: COLOR_GRIS,
  });
  const texto_fecha = 'Fecha de firma y sello: ____ / ____ / ________';
  const w_f = fuente_regular.widthOfTextAtSize(texto_fecha, 7.6);
  pagina.drawText(texto_fecha, {
    x: x_sello + (ancho_caja - w_f) / 2,
    y: y - 92,
    size: 7.6,
    font: fuente_regular,
    color: COLOR_TEXTO,
  });

  y -= alto_caja + 12;
  const nota_entrega =
    'Instruccion: Imprima este formulario, solicite la firma del pastor y el sello oficial de la iglesia, y vuelva a subir el documento firmado (PDF o foto) en el Modulo 01 (F-03) del Sistema BUMAN-D.';
  for (const linea of envolverTextoPorAncho(
    nota_entrega,
    fuente_regular,
    7.5,
    ancho_contenido,
  )) {
    pagina.drawText(linea, {
      x: margen_x,
      y,
      size: 7.5,
      font: fuente_regular,
      color: COLOR_GRIS,
    });
    y -= 10;
  }

  agregarPieNumeracion(
    doc,
    fuente_regular,
    `Formulario F-03 Oficial BUMAN-D | Expediente #${datos.evaluacion_id}`,
  );

  return Buffer.from(await doc.save());
}

export async function generarPdfAsistenciaMensualNativo(
  datos: DatosPdfAsistenciaMensual,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 36;
  const ancho_contenido = ancho_pagina - margen_x * 2;

  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'INFORME MENSUAL DEL BECARIO UNIVERSITARIO BUMAN-D',
    `Apoyo al trabajo de Diaconia IFD segun convenio de apoyo economico | Periodo: ${datos.mes_nombre}`,
    `La Paz, ${datos.fecha_emision}`,
  );

  const caja_alto = 78;
  pagina.drawRectangle({
    x: margen_x,
    y: y - caja_alto,
    width: ancho_contenido,
    height: caja_alto,
    color: COLOR_FONDO_SUAVE,
    borderColor: COLOR_BORDE,
    borderWidth: 0.7,
  });
  pagina.drawText('DATOS PERSONALES', {
    x: margen_x + 10,
    y: y - 14,
    size: 9,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });

  const lineas_datos = [
    `Nombre: ${datos.nombre_estudiante}   (C.I.: ${datos.ci_estudiante})`,
    `Lugar de apoyo: ${datos.sede_estudiante}`,
    `Area / Carrera: ${datos.carrera_estudiante} (${datos.universidad_estudiante})`,
    `Nombre de Encargado(a): ${datos.supervisor_nombre}`,
    `Horario de Practica: ${datos.horario_practica}`,
  ];
  let y_d = y - 27;
  for (const l of lineas_datos) {
    pagina.drawText(sanitizarWinAnsi(l).slice(0, 100), {
      x: margen_x + 10,
      y: y_d,
      size: 8.2,
      font: fuente_regular,
      color: COLOR_TEXTO,
    });
    y_d -= 11.5;
  }
  y -= caja_alto + 14;

  const columnas: Array<{ titulo: string; ancho: number }> = [
    { titulo: 'NRO.', ancho: 46 },
    { titulo: 'FECHA', ancho: 120 },
    { titulo: 'HORA INGRESO', ancho: 119 },
    { titulo: 'HORA SALIDA', ancho: 119 },
    { titulo: 'TOTAL HORAS', ancho: 119 },
  ];

  const dibujarEncabezadoTabla = (): void => {
    pagina.drawRectangle({
      x: margen_x,
      y: y - 20,
      width: ancho_contenido,
      height: 20,
      color: COLOR_AZUL_OSCURO,
    });
    let x_col = margen_x;
    for (const col of columnas) {
      const w_txt = fuente_negrita.widthOfTextAtSize(col.titulo, 7.8);
      pagina.drawText(col.titulo, {
        x: x_col + Math.max(4, (col.ancho - w_txt) / 2),
        y: y - 13,
        size: 7.8,
        font: fuente_negrita,
        color: COLOR_BLANCO,
      });
      x_col += col.ancho;
    }
    y -= 20;
  };

  dibujarEncabezadoTabla();

  const items_practicas = (datos.items || [])
    .filter((it) => esTipoPracticasNativo(it.tipo))
    .map((it, idx) => ({ ...it, numero: idx + 1 }));

  const filas =
    items_practicas.length > 0
      ? items_practicas
      : [
          {
            numero: 0,
            fecha: '-',
            tipo: 'Practicas',
            hora_ingreso: '-',
            hora_salida: '-',
            horas_hms: '00:00:00',
          },
        ];

  for (let i = 0; i < filas.length; i++) {
    const fila = filas[i];
    if (y - 20 < 110) {
      pagina = doc.addPage([ancho_pagina, alto_pagina]);
      y = dibujarMembretePagina(
        pagina,
        fuente_regular,
        fuente_negrita,
        'INFORME MENSUAL DE ASISTENCIA (CONTINUACION)',
        `Nombre: ${datos.nombre_estudiante} | Encargado(a): ${datos.supervisor_nombre}`,
        `Periodo: ${datos.mes_nombre}`,
      );
      dibujarEncabezadoTabla();
    }

    const alto_fila = 18;
    pagina.drawRectangle({
      x: margen_x,
      y: y - alto_fila,
      width: ancho_contenido,
      height: alto_fila,
      color: i % 2 === 0 ? COLOR_BLANCO : COLOR_FILA_ALTERNA,
      borderColor: COLOR_BORDE,
      borderWidth: 0.4,
    });

    const salida_mostrada =
      !fila.hora_salida || fila.hora_salida === '—' || fila.hora_salida === '-'
        ? fila.numero > 0
          ? 'Sin salida'
          : '-'
        : fila.hora_salida;

    const valores = [
      fila.numero > 0 ? String(fila.numero) : '-',
      fila.fecha,
      fila.hora_ingreso || '-',
      salida_mostrada,
      fila.horas_hms || '00:00:00',
    ];

    let x_col = margen_x;
    for (let c = 0; c < columnas.length; c++) {
      const col = columnas[c];
      const txt = sanitizarWinAnsi(valores[c]).slice(0, 26);
      const fuente_celda = c === 4 ? fuente_negrita : fuente_regular;
      const w_txt = fuente_celda.widthOfTextAtSize(txt, 8);
      pagina.drawText(txt, {
        x: x_col + Math.max(4, (col.ancho - w_txt) / 2),
        y: y - 12,
        size: 8,
        font: fuente_celda,
        color: c === 4 ? COLOR_AZUL_OSCURO : COLOR_TEXTO,
      });
      x_col += col.ancho;
    }

    y -= alto_fila;
  }

  if (y - 125 < 40) {
    pagina = doc.addPage([ancho_pagina, alto_pagina]);
    y = alto_pagina - 60;
  }

  pagina.drawRectangle({
    x: margen_x,
    y: y - 24,
    width: ancho_contenido,
    height: 24,
    color: rgb(239 / 255, 246 / 255, 255 / 255),
    borderColor: COLOR_AZUL_OSCURO,
    borderWidth: 0.8,
  });
  pagina.drawText('TOTAL HORAS DE PRACTICAS:', {
    x: margen_x + 250,
    y: y - 15,
    size: 8.8,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });
  const txt_total = sanitizarWinAnsi(datos.horas_practicas || datos.horas_totales_hms);
  const w_tot = fuente_negrita.widthOfTextAtSize(txt_total, 10);
  pagina.drawText(txt_total, {
    x: margen_x + ancho_contenido - 59 - w_tot / 2,
    y: y - 15.5,
    size: 10,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });
  y -= 36;

  const meta_hms = datos.meta_horas_hms || '36:00:00';
  const pct_avance = datos.pct_avance ?? 0;
  pagina.drawText(
    sanitizarWinAnsi(
      `Total Horas de Practicas: ${txt_total}   |   Meta Mensual: ${meta_hms} (${pct_avance}%)`,
    ),
    {
      x: margen_x,
      y,
      size: 8,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    },
  );

  const y_firma = Math.max(66, y - 68);
  const ancho_linea = 190;
  const x_izq = margen_x + 30;
  const x_der = ancho_pagina - margen_x - 30 - ancho_linea;

  pagina.drawLine({
    start: { x: x_izq, y: y_firma },
    end: { x: x_izq + ancho_linea, y: y_firma },
    thickness: 0.9,
    color: COLOR_TEXTO,
  });
  const lbl_est = 'Firma del Estudiante';
  const w_le = fuente_negrita.widthOfTextAtSize(lbl_est, 8.2);
  pagina.drawText(lbl_est, {
    x: x_izq + (ancho_linea - w_le) / 2,
    y: y_firma - 13,
    size: 8.2,
    font: fuente_negrita,
    color: COLOR_TEXTO,
  });

  pagina.drawLine({
    start: { x: x_der, y: y_firma },
    end: { x: x_der + ancho_linea, y: y_firma },
    thickness: 0.9,
    color: COLOR_TEXTO,
  });
  const lbl_sup = 'Firma y sello del Mentor';
  const w_ls = fuente_negrita.widthOfTextAtSize(lbl_sup, 8.2);
  pagina.drawText(lbl_sup, {
    x: x_der + (ancho_linea - w_ls) / 2,
    y: y_firma - 13,
    size: 8.2,
    font: fuente_negrita,
    color: COLOR_TEXTO,
  });

  agregarPieNumeracion(
    doc,
    fuente_regular,
    'Informe Mensual de Asistencia BUMAN-D - Diaconia FRIF-IFD',
  );

  return Buffer.from(await doc.save());
}

export async function generarPdfExpedientePasajesNativo(
  datos: DatosPdfExpedientePasajes,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 28;
  const ancho_contenido = ancho_pagina - margen_x * 2;

  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'FORMULARIO PARA CONTABILIDAD Y RSD - PROGRAMA BUMAND',
    `Diaconia FRIF-IFD - Expediente Mensual de Recorridos y Liquidacion de Pasajes (80%) | Periodo: ${datos.mes_nombre}`,
    `Emision: ${datos.fecha_emision}`,
  );

  pagina.drawRectangle({
    x: margen_x,
    y: y - 42,
    width: ancho_contenido,
    height: 42,
    color: COLOR_FONDO_SUAVE,
    borderColor: COLOR_BORDE,
    borderWidth: 0.7,
  });
  pagina.drawText(
    sanitizarWinAnsi(`ESTUDIANTE: ${datos.nombre_estudiante.toUpperCase()}   |   C.I.: ${datos.ci_estudiante}`).slice(0, 92),
    {
      x: margen_x + 8,
      y: y - 13,
      size: 8.2,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    },
  );
  pagina.drawText(
    sanitizarWinAnsi(
      `Carrera: ${datos.carrera_estudiante} (${datos.universidad_estudiante})   |   Sede: ${datos.sede_estudiante}`,
    ).slice(0, 98),
    {
      x: margen_x + 8,
      y: y - 25,
      size: 7.5,
      font: fuente_regular,
      color: COLOR_TEXTO,
    },
  );
  pagina.drawText(
    sanitizarWinAnsi(`Mentor Asignado: ${datos.supervisor_nombre}   |   Tramos: ${datos.total_tramos}`).slice(0, 98),
    {
      x: margen_x + 8,
      y: y - 36,
      size: 7.5,
      font: fuente_regular,
      color: COLOR_TEXTO,
    },
  );
  y -= 50;

  const columnas = [
    { titulo: '#', ancho: 20 },
    { titulo: 'FECHA', ancho: 54 },
    { titulo: 'TRAMO', ancho: 38 },
    { titulo: 'TRANSP.', ancho: 54 },
    { titulo: 'RECORRIDO DECLARADO', ancho: 213 },
    { titulo: 'ACTIVIDAD', ancho: 64 },
    { titulo: 'TARIFA', ancho: 48 },
    { titulo: '80%', ancho: 48 },
  ];

  const dibujarCabecera = (): void => {
    pagina.drawRectangle({
      x: margen_x,
      y: y - 17,
      width: ancho_contenido,
      height: 17,
      color: COLOR_AZUL_OSCURO,
    });
    let x_col = margen_x;
    for (const col of columnas) {
      pagina.drawText(col.titulo, {
        x: x_col + 3,
        y: y - 11.5,
        size: 6.8,
        font: fuente_negrita,
        color: COLOR_BLANCO,
      });
      x_col += col.ancho;
    }
    y -= 17;
  };

  dibujarCabecera();

  const filas = datos.items.length > 0 ? datos.items : [];
  if (filas.length === 0) {
    pagina.drawRectangle({
      x: margen_x,
      y: y - 20,
      width: ancho_contenido,
      height: 20,
      color: COLOR_BLANCO,
      borderColor: COLOR_BORDE,
      borderWidth: 0.5,
    });
    pagina.drawText('Sin recorridos reembolsables registrados en el periodo seleccionado.', {
      x: margen_x + 10,
      y: y - 13,
      size: 8,
      font: fuente_regular,
      color: COLOR_GRIS,
    });
    y -= 22;
  } else {
    for (let i = 0; i < filas.length; i++) {
      const it = filas[i];
      if (y - 16 < 120) {
        pagina = doc.addPage([ancho_pagina, alto_pagina]);
        y = dibujarMembretePagina(
          pagina,
          fuente_regular,
          fuente_negrita,
          'EXPEDIENTE DE PASAJES (CONTINUACION)',
          `Estudiante: ${datos.nombre_estudiante} | Periodo: ${datos.mes_nombre}`,
          `Emision: ${datos.fecha_emision}`,
        );
        dibujarCabecera();
      }

      const alto_fila = 15.5;
      pagina.drawRectangle({
        x: margen_x,
        y: y - alto_fila,
        width: ancho_contenido,
        height: alto_fila,
        color: i % 2 === 0 ? COLOR_BLANCO : COLOR_FILA_ALTERNA,
        borderColor: COLOR_BORDE,
        borderWidth: 0.4,
      });

      const subsidio_fila = Math.round((Math.round(it.tarifa * 100) * 80) / 100) / 100;
      const tramo_mayus =
        String(it.tramo || '').trim().toUpperCase() === 'VUELTA' ? 'VUELTA' : 'IDA';
      const origen_mayus = String(it.origen || '').trim().toUpperCase();
      const destino_mayus = String(it.destino || '').trim().toUpperCase();
      const calles_mayus = String(it.calles_declaradas || '').trim().toUpperCase();
      const ruta_texto = calles_mayus
        ? `${origen_mayus} -> ${destino_mayus} (${calles_mayus})`
        : `${origen_mayus} -> ${destino_mayus}`;
      const celdas = [
        String(it.numero),
        it.fecha,
        tramo_mayus,
        String(it.medio_transporte || '').trim().toUpperCase(),
        ruta_texto,
        formatearActividadPasajeNativo(it.tipo_actividad),
        `Bs ${it.tarifa.toFixed(2)}`,
        `Bs ${subsidio_fila.toFixed(2)}`,
      ];

      let x_col = margen_x;
      for (let c = 0; c < columnas.length; c++) {
        const col = columnas[c];
        const max_chars = c === 4 ? 42 : c === 5 ? 13 : 12;
        const txt = sanitizarWinAnsi(celdas[c]).slice(0, max_chars);
        pagina.drawText(txt, {
          x: x_col + 3,
          y: y - 10.5,
          size: 6.8,
          font: c >= 6 ? fuente_negrita : fuente_regular,
          color: c === 7 ? COLOR_AZUL_OSCURO : COLOR_TEXTO,
        });
        x_col += col.ancho;
      }
      y -= alto_fila;
    }
  }

  if (y - 118 < 32) {
    pagina = doc.addPage([ancho_pagina, alto_pagina]);
    y = alto_pagina - 50;
  }

  y -= 6;
  pagina.drawRectangle({
    x: margen_x,
    y: y - 24,
    width: ancho_contenido,
    height: 24,
    color: COLOR_AZUL_OSCURO,
  });
  pagina.drawText(
    sanitizarWinAnsi(
      `TOTAL DECLARADO: Bs ${datos.total_bruto.toFixed(2)} (${datos.total_tramos} TRAMOS)  |  REEMBOLSO OFICIAL BUMAND (80%): Bs ${datos.total_devolucion.toFixed(2)}`,
    ),
    {
      x: margen_x + 8,
      y: y - 15,
      size: 8,
      font: fuente_negrita,
      color: COLOR_BLANCO,
    },
  );
  y -= 30;

  const texto_declaracion =
    'Declaracion Jurada: El suscrito estudiante becario declara bajo fe de juramento que la informacion de tramos, medios de locomocion, tarifas y calles consignada en el presente expediente corresponde fehacientemente a los desplazamientos efectuados para el cumplimiento de sus actividades institucionales.';
  const lineas_decl = envolverTextoPorAncho(
    texto_declaracion,
    fuente_regular,
    6.8,
    ancho_contenido - 12,
  );
  const alto_decl = lineas_decl.length * 8.5 + 8;
  pagina.drawRectangle({
    x: margen_x,
    y: y - alto_decl,
    width: ancho_contenido,
    height: alto_decl,
    color: rgb(255 / 255, 251 / 255, 235 / 255),
    borderColor: rgb(253 / 255, 230 / 255, 138 / 255),
    borderWidth: 0.6,
  });
  let y_decl = y - 10;
  for (const l of lineas_decl) {
    pagina.drawText(l, {
      x: margen_x + 6,
      y: y_decl,
      size: 6.8,
      font: fuente_regular,
      color: rgb(146 / 255, 64 / 255, 14 / 255),
    });
    y_decl -= 8.5;
  }
  y -= alto_decl;

  const y_firma = Math.max(46, y - 58);
  const ancho_linea = 190;
  const x_izq = margen_x + 30;
  const x_der = ancho_pagina - margen_x - 30 - ancho_linea;

  pagina.drawLine({
    start: { x: x_izq, y: y_firma },
    end: { x: x_izq + ancho_linea, y: y_firma },
    thickness: 0.9,
    color: COLOR_TEXTO,
  });
  const lbl_est_pasaje = 'Firma del Estudiante';
  const w_le_pasaje = fuente_negrita.widthOfTextAtSize(lbl_est_pasaje, 8.2);
  pagina.drawText(lbl_est_pasaje, {
    x: x_izq + (ancho_linea - w_le_pasaje) / 2,
    y: y_firma - 13,
    size: 8.2,
    font: fuente_negrita,
    color: COLOR_TEXTO,
  });

  pagina.drawLine({
    start: { x: x_der, y: y_firma },
    end: { x: x_der + ancho_linea, y: y_firma },
    thickness: 0.9,
    color: COLOR_TEXTO,
  });
  const lbl_mentor_pasaje = 'Firma y sello del Mentor';
  const w_lm_pasaje = fuente_negrita.widthOfTextAtSize(lbl_mentor_pasaje, 8.2);
  pagina.drawText(lbl_mentor_pasaje, {
    x: x_der + (ancho_linea - w_lm_pasaje) / 2,
    y: y_firma - 13,
    size: 8.2,
    font: fuente_negrita,
    color: COLOR_TEXTO,
  });

  agregarPieNumeracion(
    doc,
    fuente_regular,
    `Expediente oficial generado por el Sistema BUMAND - Fecha: ${datos.fecha_emision}`,
  );

  return Buffer.from(await doc.save());
}

export async function generarPdfDonacionTransporteNativo(
  datos: DatosPdfDonacionTransporte,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 36;
  const ancho_contenido = ancho_pagina - margen_x * 2;

  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'DONACION PARA TRANSPORTE BUMAN-D',
    `Planilla consolidada de apoyo economico de transporte | Periodo: ${datos.mes_titulo}`,
    datos.fecha_emision,
  );

  const columnas = datos.incluir_firma
    ? [
        { titulo: 'N°', ancho: 30, alineacion: 'center' as const },
        { titulo: 'NOMBRES', ancho: 138, alineacion: 'left' as const },
        { titulo: 'APELLIDOS', ancho: 145, alineacion: 'left' as const },
        { titulo: 'TOTAL BS.', ancho: 95, alineacion: 'right' as const },
        { titulo: 'FIRMA', ancho: ancho_contenido - 408, alineacion: 'center' as const },
      ]
    : [
        { titulo: 'N°', ancho: 34, alineacion: 'center' as const },
        { titulo: 'NOMBRES', ancho: 185, alineacion: 'left' as const },
        { titulo: 'APELLIDOS', ancho: 194, alineacion: 'left' as const },
        { titulo: 'TOTAL GRAL C/U BS.', ancho: ancho_contenido - 413, alineacion: 'right' as const },
      ];

  const dibujarCabecera = (): void => {
    pagina.drawRectangle({
      x: margen_x,
      y: y - 20,
      width: ancho_contenido,
      height: 20,
      color: COLOR_AZUL_OSCURO,
    });
    let x_col = margen_x;
    for (const col of columnas) {
      const titulo = sanitizarWinAnsi(col.titulo);
      const w_txt = fuente_negrita.widthOfTextAtSize(titulo, 8);
      const x_txt =
        col.alineacion === 'center'
          ? x_col + Math.max(4, (col.ancho - w_txt) / 2)
          : col.alineacion === 'right'
            ? x_col + Math.max(4, col.ancho - w_txt - 6)
            : x_col + 6;
      pagina.drawText(titulo, {
        x: x_txt,
        y: y - 13,
        size: 8,
        font: fuente_negrita,
        color: COLOR_BLANCO,
      });
      x_col += col.ancho;
    }
    y -= 20;
  };

  dibujarCabecera();

  const alto_fila = datos.incluir_firma ? 19 : 16.5;
  for (let i = 0; i < datos.filas.length; i++) {
    const fila = datos.filas[i];
    if (y - alto_fila < 90) {
      pagina = doc.addPage([ancho_pagina, alto_pagina]);
      y = dibujarMembretePagina(
        pagina,
        fuente_regular,
        fuente_negrita,
        'DONACION PARA TRANSPORTE BUMAN-D (CONT.)',
        `Periodo: ${datos.mes_titulo}`,
        datos.fecha_emision,
      );
      dibujarCabecera();
    }

    pagina.drawRectangle({
      x: margen_x,
      y: y - alto_fila,
      width: ancho_contenido,
      height: alto_fila,
      color: i % 2 === 0 ? COLOR_BLANCO : COLOR_FILA_ALTERNA,
      borderColor: COLOR_BORDE,
      borderWidth: 0.4,
    });

    const celdas = datos.incluir_firma
      ? [String(fila.numero), fila.nombres, fila.apellidos, fila.total_bs_formateado, '']
      : [String(fila.numero), fila.nombres, fila.apellidos, fila.total_bs_formateado];

    let x_col = margen_x;
    for (let c = 0; c < columnas.length; c++) {
      const col = columnas[c];
      const txt = sanitizarWinAnsi(celdas[c]).slice(0, 34);
      const fuente_celda = c === 3 ? fuente_negrita : fuente_regular;
      const w_txt = fuente_celda.widthOfTextAtSize(txt, 8);
      const x_txt =
        col.alineacion === 'center'
          ? x_col + Math.max(4, (col.ancho - w_txt) / 2)
          : col.alineacion === 'right'
            ? x_col + Math.max(4, col.ancho - w_txt - 6)
            : x_col + 6;
      if (txt) {
        pagina.drawText(txt, {
          x: x_txt,
          y: y - (alto_fila / 2 + 3),
          size: 8,
          font: fuente_celda,
          color: c === 3 ? COLOR_AZUL_OSCURO : COLOR_TEXTO,
        });
      }
      if (c > 0) {
        pagina.drawLine({
          start: { x: x_col, y },
          end: { x: x_col, y: y - alto_fila },
          thickness: 0.35,
          color: COLOR_BORDE,
        });
      }
      x_col += col.ancho;
    }
    y -= alto_fila;
  }

  if (y - 115 < 34) {
    pagina = doc.addPage([ancho_pagina, alto_pagina]);
    y = alto_pagina - 60;
  }

  const alto_total = 21;
  pagina.drawRectangle({
    x: margen_x,
    y: y - alto_total,
    width: ancho_contenido,
    height: alto_total,
    color: rgb(214 / 255, 228 / 255, 234 / 255),
    borderColor: COLOR_AZUL_OSCURO,
    borderWidth: 0.8,
  });

  const ancho_previo = columnas[0].ancho + columnas[1].ancho + columnas[2].ancho;
  const lbl_total = 'Total General Bs.';
  const w_lbl = fuente_negrita.widthOfTextAtSize(lbl_total, 8.8);
  pagina.drawText(lbl_total, {
    x: margen_x + (ancho_previo - w_lbl) / 2,
    y: y - 14,
    size: 8.8,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });

  const txt_total = sanitizarWinAnsi(datos.total_general_formateado);
  const w_tot = fuente_negrita.widthOfTextAtSize(txt_total, 9.2);
  pagina.drawText(txt_total, {
    x: margen_x + ancho_previo + columnas[3].ancho - w_tot - 6,
    y: y - 14,
    size: 9.2,
    font: fuente_negrita,
    color: COLOR_AZUL_OSCURO,
  });
  y -= alto_total + 12;

  for (const linea of envolverTextoPorAncho(datos.leyenda_pie, fuente_regular, 8, ancho_contenido)) {
    pagina.drawText(linea, {
      x: margen_x,
      y,
      size: 8,
      font: fuente_regular,
      color: COLOR_GRIS,
    });
    y -= 11;
  }

  const y_firma = Math.max(58, y - 54);
  const ancho_linea = 200;
  const x_izq = margen_x + 24;
  const x_der = ancho_pagina - margen_x - 24 - ancho_linea;

  const dibujarFirmante = (x_base: number, nombre: string, cargo: string) => {
    pagina.drawLine({
      start: { x: x_base, y: y_firma },
      end: { x: x_base + ancho_linea, y: y_firma },
      thickness: 0.8,
      color: COLOR_TEXTO,
    });
    const nom_limpio = sanitizarWinAnsi(nombre);
    const w_nom = fuente_negrita.widthOfTextAtSize(nom_limpio, 8);
    pagina.drawText(nom_limpio, {
      x: x_base + Math.max(0, (ancho_linea - w_nom) / 2),
      y: y_firma - 12,
      size: 8,
      font: fuente_negrita,
      color: COLOR_TEXTO,
    });
    const lineas_cargo = envolverTextoPorAncho(cargo, fuente_regular, 6.8, ancho_linea);
    let y_c = y_firma - 22;
    for (const lc of lineas_cargo) {
      const w_c = fuente_regular.widthOfTextAtSize(lc, 6.8);
      pagina.drawText(lc, {
        x: x_base + Math.max(0, (ancho_linea - w_c) / 2),
        y: y_c,
        size: 6.8,
        font: fuente_regular,
        color: COLOR_GRIS,
      });
      y_c -= 9;
    }
  };

  dibujarFirmante(x_izq, datos.firmante_1_nombre, datos.firmante_1_cargo);
  dibujarFirmante(x_der, datos.firmante_2_nombre, datos.firmante_2_cargo);

  agregarPieNumeracion(
    doc,
    fuente_regular,
    'Planilla Oficial Donacion Transporte BUMAN-D - Diaconia FRIF-IFD',
  );

  return Buffer.from(await doc.save());
}

export async function generarPdfCorteAsistenciaNativo(
  datos: DatosPdfCorteAsistencia,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 28;
  const ancho_contenido = ancho_pagina - margen_x * 2;

  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    'ACTA OFICIAL DE AUDITORIA Y CORTE DE ASISTENCIA',
    `Ventana: ${datos.ventana_texto} | Segmentacion: ${datos.segmentacion}`,
    `Emision: ${datos.fecha_emision}`,
  );

  const kpis = [
    { titulo: 'REGISTROS', valor: String(datos.total_registros) },
    { titulo: 'PUNTUALIDAD', valor: `${datos.pct_puntualidad}%` },
    { titulo: 'RETRASOS', valor: String(datos.incidencias_retraso) },
    { titulo: 'DEMORA PROM.', valor: `${datos.promedio_demora} min` },
    { titulo: 'HORAS ACREDITADAS', valor: datos.total_horas_hms },
  ];
  const ancho_kpi = (ancho_contenido - 20) / kpis.length;
  for (let i = 0; i < kpis.length; i++) {
    const x_k = margen_x + i * (ancho_kpi + 5);
    pagina.drawRectangle({
      x: x_k,
      y: y - 32,
      width: ancho_kpi,
      height: 32,
      color: COLOR_FONDO_SUAVE,
      borderColor: COLOR_BORDE,
      borderWidth: 0.6,
    });
    const t_txt = sanitizarWinAnsi(kpis[i].titulo);
    const v_txt = sanitizarWinAnsi(kpis[i].valor);
    pagina.drawText(t_txt, {
      x: x_k + 6,
      y: y - 11,
      size: 6.1,
      font: fuente_negrita,
      color: COLOR_GRIS,
    });
    pagina.drawText(v_txt, {
      x: x_k + 6,
      y: y - 24,
      size: 9.2,
      font: fuente_negrita,
      color: COLOR_AZUL_OSCURO,
    });
  }
  y -= 42;

  const columnas = [
    { titulo: '#', ancho: 20 },
    { titulo: 'BECARIO / CI / SEDE', ancho: 172 },
    { titulo: 'FECHA', ancho: 54 },
    { titulo: 'PROG.', ancho: 40 },
    { titulo: 'GPS', ancho: 48 },
    { titulo: 'HORAS', ancho: 48 },
    { titulo: 'RETRASO', ancho: 48 },
    { titulo: 'ESTADO', ancho: ancho_contenido - 430 },
  ];

  const dibujarCabecera = (): void => {
    pagina.drawRectangle({
      x: margen_x,
      y: y - 18,
      width: ancho_contenido,
      height: 18,
      color: COLOR_AZUL_OSCURO,
    });
    let x_col = margen_x;
    for (const col of columnas) {
      pagina.drawText(col.titulo, {
        x: x_col + 3,
        y: y - 12,
        size: 6.7,
        font: fuente_negrita,
        color: COLOR_BLANCO,
      });
      x_col += col.ancho;
    }
    y -= 18;
  };

  dibujarCabecera();

  const alto_fila = 16;
  for (let i = 0; i < datos.filas.length; i++) {
    const fila = datos.filas[i];
    if (y - alto_fila < 38) {
      pagina = doc.addPage([ancho_pagina, alto_pagina]);
      y = dibujarMembretePagina(
        pagina,
        fuente_regular,
        fuente_negrita,
        'ACTA OFICIAL DE AUDITORIA Y CORTE DE ASISTENCIA (CONT.)',
        `Ventana: ${datos.ventana_texto} | Segmentacion: ${datos.segmentacion}`,
        `Emision: ${datos.fecha_emision}`,
      );
      dibujarCabecera();
    }

    pagina.drawRectangle({
      x: margen_x,
      y: y - alto_fila,
      width: ancho_contenido,
      height: alto_fila,
      color: i % 2 === 0 ? COLOR_BLANCO : COLOR_FILA_ALTERNA,
      borderColor: COLOR_BORDE,
      borderWidth: 0.35,
    });

    const detalle_becario = `${fila.nombre} (CI: ${fila.ci}) - ${fila.sede}`;
    const celdas = [
      String(fila.numero),
      detalle_becario,
      fila.fecha,
      fila.previsto,
      fila.real,
      fila.horas_hms,
      fila.retraso_texto,
      fila.estado,
    ];

    let x_col = margen_x;
    for (let c = 0; c < columnas.length; c++) {
      const col = columnas[c];
      const max_chars = c === 1 ? 38 : c === 7 ? 20 : 12;
      const txt = sanitizarWinAnsi(celdas[c]).slice(0, max_chars);
      pagina.drawText(txt, {
        x: x_col + 3,
        y: y - 11,
        size: 6.7,
        font: c === 0 || c === 4 ? fuente_negrita : fuente_regular,
        color: COLOR_TEXTO,
      });
      if (c > 0) {
        pagina.drawLine({
          start: { x: x_col, y },
          end: { x: x_col, y: y - alto_fila },
          thickness: 0.3,
          color: COLOR_BORDE,
        });
      }
      x_col += col.ancho;
    }
    y -= alto_fila;
  }

  agregarPieNumeracion(
    doc,
    fuente_regular,
    'Acta Oficial de Auditoria y Corte de Asistencia BUMAN-D - Diaconia FRIF-IFD',
  );

  return Buffer.from(await doc.save());
}

interface BloqueHtmlExtraido {
  tipo: 'titulo' | 'subtitulo' | 'fila_cabecera' | 'fila' | 'texto';
  texto: string;
  celdas?: string[];
}

function extraerBloquesHtmlParaNativo(html: string): BloqueHtmlExtraido[] {
  const limpio = html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');

  const bloques: BloqueHtmlExtraido[] = [];
  const patron = /<(h1|h2|h3|tr|p|li|div)[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = patron.exec(limpio)) !== null) {
    const etiqueta = match[1].toLowerCase();
    const contenido = match[2];

    if (etiqueta === 'div' && /<(h1|h2|h3|tr|p|li|table|div)/i.test(contenido)) {
      continue;
    }

    if (etiqueta === 'tr') {
      const celdas: string[] = [];
      let tiene_th = false;
      const patron_celda = /<(th|td)[^>]*>([\s\S]*?)<\/\1>/gi;
      let celda: RegExpExecArray | null;
      while ((celda = patron_celda.exec(contenido)) !== null) {
        if (celda[1].toLowerCase() === 'th') {
          tiene_th = true;
        }
        const txt = sanitizarWinAnsi(celda[2]);
        celdas.push(txt || '-');
      }
      if (celdas.some((c) => c !== '-')) {
        bloques.push({
          tipo: tiene_th ? 'fila_cabecera' : 'fila',
          texto: celdas.join('   '),
          celdas,
        });
      }
    } else {
      const txt = sanitizarWinAnsi(contenido);
      if (txt) {
        const tipo =
          etiqueta === 'h1'
            ? 'titulo'
            : etiqueta === 'h2' || etiqueta === 'h3'
              ? 'subtitulo'
              : 'texto';
        bloques.push({ tipo, texto: txt });
      }
    }
  }

  if (bloques.length === 0) {
    const plano = sanitizarWinAnsi(limpio);
    if (plano) {
      bloques.push({ tipo: 'texto', texto: plano });
    }
  }

  return bloques;
}

export async function generarPdfGenericoDesdeHtmlNativo(
  html: string,
  _opciones?: OpcionesGeneracionPdf,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fuente_regular = await doc.embedFont(StandardFonts.Helvetica);
  const fuente_negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const ancho_pagina = 595.28;
  const alto_pagina = 841.89;
  const margen_x = 36;
  const ancho_contenido = ancho_pagina - margen_x * 2;

  const bloques = extraerBloquesHtmlParaNativo(html);
  const titulo_match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const primer_titulo =
    bloques.find((b) => b.tipo === 'titulo')?.texto ||
    (titulo_match ? sanitizarWinAnsi(titulo_match[1]) : '') ||
    'REPORTE OFICIAL BUMAN-D';

  const fecha_emision_bo = formatearFechaBoliviaNativo();
  let pagina = doc.addPage([ancho_pagina, alto_pagina]);
  let y = dibujarMembretePagina(
    pagina,
    fuente_regular,
    fuente_negrita,
    primer_titulo,
    'Documento institucional emitido por el Sistema BUMAN-D',
    fecha_emision_bo,
  );

  let indice_fila = 0;

  for (const bloque of bloques) {
    if ((bloque.tipo === 'fila_cabecera' || bloque.tipo === 'fila') && bloque.celdas?.length) {
      const es_cabecera = bloque.tipo === 'fila_cabecera';
      const alto_fila = es_cabecera ? 19 : 16;
      if (y - alto_fila < 34) {
        pagina = doc.addPage([ancho_pagina, alto_pagina]);
        y = dibujarMembretePagina(
          pagina,
          fuente_regular,
          fuente_negrita,
          primer_titulo,
          'Continuacion del documento institucional BUMAN-D',
          fecha_emision_bo,
        );
      }

      const num_cols = bloque.celdas.length;
      const ancho_col = ancho_contenido / num_cols;
      pagina.drawRectangle({
        x: margen_x,
        y: y - alto_fila,
        width: ancho_contenido,
        height: alto_fila,
        color: es_cabecera
          ? COLOR_AZUL_OSCURO
          : indice_fila % 2 === 0
            ? COLOR_BLANCO
            : COLOR_FILA_ALTERNA,
        borderColor: COLOR_BORDE,
        borderWidth: 0.35,
      });

      const fuente_celda = es_cabecera ? fuente_negrita : fuente_regular;
      const color_celda = es_cabecera ? COLOR_BLANCO : COLOR_TEXTO;
      const tam_celda = num_cols >= 7 ? 6.8 : 7.6;

      for (let c = 0; c < num_cols; c++) {
        const x_col = margen_x + c * ancho_col;
        const max_chars = Math.max(6, Math.floor((ancho_col - 6) / (tam_celda * 0.52)));
        const txt = sanitizarWinAnsi(bloque.celdas[c]).slice(0, max_chars);
        pagina.drawText(txt, {
          x: x_col + 4,
          y: y - (alto_fila / 2 + 2.5),
          size: tam_celda,
          font: fuente_celda,
          color: color_celda,
        });
        if (c > 0 && !es_cabecera) {
          pagina.drawLine({
            start: { x: x_col, y },
            end: { x: x_col, y: y - alto_fila },
            thickness: 0.3,
            color: COLOR_BORDE,
          });
        }
      }

      indice_fila += es_cabecera ? 0 : 1;
      y -= alto_fila;
      continue;
    }

    const tamano =
      bloque.tipo === 'titulo' ? 10.5 : bloque.tipo === 'subtitulo' ? 9.5 : 8.2;
    const fuente =
      bloque.tipo === 'titulo' || bloque.tipo === 'subtitulo'
        ? fuente_negrita
        : fuente_regular;
    const color =
      bloque.tipo === 'titulo' || bloque.tipo === 'subtitulo'
        ? COLOR_AZUL_OSCURO
        : COLOR_TEXTO;

    const lineas = envolverTextoPorAncho(
      bloque.texto,
      fuente,
      tamano,
      ancho_contenido - 8,
    );

    for (const linea of lineas) {
      if (y - (tamano + 6) < 34) {
        pagina = doc.addPage([ancho_pagina, alto_pagina]);
        y = dibujarMembretePagina(
          pagina,
          fuente_regular,
          fuente_negrita,
          primer_titulo,
          'Continuacion del documento institucional BUMAN-D',
          fecha_emision_bo,
        );
      }

      pagina.drawText(linea, {
        x: margen_x + 4,
        y: y - tamano,
        size: tamano,
        font: fuente,
        color,
      });
      y -= tamano + 5;
    }

    if (bloque.tipo === 'titulo' || bloque.tipo === 'subtitulo') {
      y -= 3;
    }
  }

  agregarPieNumeracion(
    doc,
    fuente_regular,
    'Sistema Informatico BUMAN-D - Diaconia FRIF-IFD',
  );

  return Buffer.from(await doc.save());
}
