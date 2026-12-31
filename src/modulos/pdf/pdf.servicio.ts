import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { NavegadorPdfServicio, OpcionesGeneracionPdf } from './navegador-pdf.servicio';
import {
  DatosPdfAsistenciaMensual,
  DatosPdfCorteAsistencia,
  DatosPdfDonacionTransporte,
  DatosPdfExpedientePasajes,
  DatosPdfFormularioF03,
  generarPdfAsistenciaMensualNativo,
  generarPdfCorteAsistenciaNativo,
  generarPdfDonacionTransporteNativo,
  generarPdfExpedientePasajesNativo,
  generarPdfFormularioF03Nativo,
  generarPdfGenericoDesdeHtmlNativo,
  PreguntaRespuestaF03Pdf,
} from './generador-pdf-nativo.utilidad';
import { ExportarF03PdfDto } from './dtos/exportar-f03-pdf.dto';
import { Evento } from '../eventos/entidades/evento.entidad';
import { AsistenciaEvento } from '../eventos/entidades/asistencia-evento.entidad';
import { RegistroAsistencia, TipoAsistencia } from '../asistencia/entidades/registro-asistencia.entidad';
import { Multa } from '../asistencia/entidades/multa.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { HorarioApoyo } from '../becarios/entidades/horario-apoyo.entidad';
import { EstadoSolicitud, SolicitudPasajes } from '../pasajes/entidades/solicitud-pasaje.entidad';
import { Recorrido, Tramo } from '../pasajes/entidades/recorrido.entidad';
import { esActividadReembolsablePasaje } from '../pasajes/pasajes.servicio';
import { Refrigerio } from '../refrigerios/entidades/refrigerio.entidad';
import { Justificacion } from '../justificaciones/entidades/justificacion.entidad';
import {
  REGISTROS_CONSOLIDADO_SEM_II,
  RegistroConsolidadoSemestral,
  RANGOS_APROBACION_OFICIALES,
} from '../evaluaciones/constantes/consolidado-semestral-datos.constantes';
import {
  calcularSegundosEntreHoras,
  extraerFechaIsoSinDesfase,
  formatearHorasDecimalAHhmmss,
  formatearSegundosAHhmmss,
  NOMBRES_MESES_ESPANOL,
  obtenerFechaHoraBolivia,
  obtenerPeriodoActualBolivia,
  obtenerPeriodoCorteDesdeFechaIso,
  obtenerRangoMesBolivia,
  ZONA_HORARIA_BOLIVIA,
} from '../../utilidades/fecha-bolivia.utilidad';

export type ClaveFirmanteInstitucional = 'ruth' | 'pamela' | 'samuel';

export interface FirmanteInstitucional {
  clave: ClaveFirmanteInstitucional;
  nombre: string;
  cargo: string;
}

export const CATALOGO_FIRMANTES_INSTITUCIONALES: Record<
  ClaveFirmanteInstitucional,
  FirmanteInstitucional
> = {
  ruth: {
    clave: 'ruth',
    nombre: 'Ruth Alesandra Choque Huanca',
    cargo: 'ASISTENTE DE SOSTENIBILIDAD Y RESPONSABILIDAD DIACONAL',
  },
  pamela: {
    clave: 'pamela',
    nombre: 'Pamela Sanchez Cachi',
    cargo: 'ENCARGADO DE RESPONSABILIDAD SOCIAL DIACONAL',
  },
  samuel: {
    clave: 'samuel',
    nombre: 'Samuel Martín Durán Baspineiro',
    cargo: 'SUBGERENTE NACIONAL DE SOSTENIBILIDAD Y RESPONSABILIDAD DIACONAL',
  },
};

export const MESES_ESPANOL: readonly string[] = NOMBRES_MESES_ESPANOL;

const NOMBRES_DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

export function normalizarTextoPeriodo(valor?: string | null): string {
  return String(valor || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function construirVariantesPeriodo(anio: number, mes_num: number): Set<string> {
  const mes_pad = String(mes_num).padStart(2, '0');
  const mes_largo = MESES_ESPANOL[mes_num - 1] || '';
  const mes_corto = mes_largo.slice(0, 3);
  return new Set(
    [
      `${anio}-${mes_pad}`,
      `${anio} ${mes_pad}`,
      `${anio}-${mes_num}`,
      `${mes_largo} ${anio}`,
      `${mes_largo} de ${anio}`,
      `${mes_corto} ${anio}`,
    ]
      .map((v) => normalizarTextoPeriodo(v))
      .filter(Boolean),
  );
}

export function formatearHorarioPracticaBecario(
  horario_semanal?: Record<string, string> | null,
  horarios_apoyo?: HorarioApoyo[] | null,
): string {
  const activos = (horarios_apoyo || [])
    .filter((h) => h && h.activo !== false && h.hora_inicio && h.hora_fin)
    .sort((a, b) => Number(a.dia_semana) - Number(b.dia_semana));

  if (activos.length > 0) {
    return activos
      .map((h) => {
        const dia = NOMBRES_DIAS_CORTOS[Number(h.dia_semana)] || `Día ${h.dia_semana}`;
        const ini = String(h.hora_inicio).slice(0, 5);
        const fin = String(h.hora_fin).slice(0, 5);
        return `${dia} ${ini}-${fin}`;
      })
      .join(' · ');
  }

  if (horario_semanal && typeof horario_semanal === 'object') {
    const orden_dias: Array<{ claves: string[]; etiqueta: string }> = [
      { claves: ['lun', 'lunes'], etiqueta: 'Lun' },
      { claves: ['mar', 'martes'], etiqueta: 'Mar' },
      { claves: ['mie', 'miercoles', 'miércoles'], etiqueta: 'Mié' },
      { claves: ['jue', 'jueves'], etiqueta: 'Jue' },
      { claves: ['vie', 'viernes'], etiqueta: 'Vie' },
      { claves: ['sab', 'sabado', 'sábado'], etiqueta: 'Sáb' },
      { claves: ['dom', 'domingo'], etiqueta: 'Dom' },
    ];
    const partes: string[] = [];
    for (const dia of orden_dias) {
      let valor: string | undefined;
      for (const clave of dia.claves) {
        const candidato = horario_semanal[clave] || horario_semanal[clave.toUpperCase()];
        if (typeof candidato === 'string' && candidato.trim() && candidato.trim() !== '-' && candidato.trim() !== '—') {
          valor = candidato.trim();
          break;
        }
      }
      if (valor) {
        partes.push(`${dia.etiqueta} ${valor}`);
      }
    }
    if (partes.length > 0) {
      return partes.join(' · ');
    }
  }

  return 'Horario flexible de prácticas (Meta: 9h/sem · 36h/mes)';
}

export function formatearFechaBolivia(fecha: Date = new Date()): string {
  return fecha.toLocaleDateString('es-BO', {
    timeZone: ZONA_HORARIA_BOLIVIA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatearHoraBolivia(fecha: Date = new Date()): string {
  return fecha.toLocaleTimeString('es-BO', {
    timeZone: ZONA_HORARIA_BOLIVIA,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatearFechaHoraBolivia(fecha: Date = new Date()): string {
  return `${formatearFechaBolivia(fecha)} ${formatearHoraBolivia(fecha)}`;
}

export function esRegistroAsistenciaPracticas(tipo?: string | null): boolean {
  const normalizado = String(tipo ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  return normalizado === TipoAsistencia.PRACTICAS || normalizado === 'practica';
}

export function formatearActividadPasajeMayusculas(tipo?: string | null): string {
  const limpio = String(tipo ?? '').trim();
  if (!limpio) return 'PRÁCTICAS';
  const normalizado = limpio
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (normalizado === 'practicas' || normalizado === 'practica') {
    return 'PRÁCTICAS';
  }
  if (normalizado === 'acciones servicio' || normalizado === 'acciones de servicio') {
    return 'ACCIONES DE SERVICIO';
  }
  if (normalizado === 'escuela lideres' || normalizado === 'escuela de lideres') {
    return 'ESCUELA DE LÍDERES';
  }
  return limpio.replace(/_/g, ' ').toUpperCase();
}

export function formatearEstadoLimpioPdf(
  estado?: string | null,
  defecto = 'PROGRAMADO',
): string {
  const crudo = String(estado ?? '').trim();
  if (!crudo) return defecto;
  const normalizado = crudo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');

  if (
    normalizado === 'aprobado_administracion' ||
    normalizado === 'aprobada_administracion' ||
    normalizado === 'aprobado' ||
    normalizado === 'aprobada'
  ) {
    return 'APROBADO';
  }
  if (
    normalizado === 'en_revision' ||
    normalizado === 'revisado_supervisor' ||
    normalizado === 'revisado'
  ) {
    return 'EN REVISIÓN';
  }
  if (normalizado === 'pendiente' || normalizado === 'rendido_pendiente') {
    return 'PENDIENTE';
  }
  if (normalizado === 'rechazado' || normalizado === 'rechazada') {
    return 'RECHAZADO';
  }
  if (normalizado === 'observado' || normalizado === 'observada') {
    return 'OBSERVADO';
  }
  if (
    normalizado === 'sorteado_programado' ||
    normalizado === 'programado' ||
    normalizado === 'programada'
  ) {
    return 'PROGRAMADO';
  }
  return (
    crudo
      .replace(/_administracion/gi, '')
      .replace(/_/g, ' ')
      .trim()
      .toUpperCase() || defecto
  );
}

export function calcularSegundosAsistenciaExactos(registro: {
  tipo?: string | null;
  hora_ingreso?: string | null;
  hora_salida?: string | null;
  horas_trabajadas?: number | string | null;
}): number {
  if (
    registro.tipo !== undefined &&
    registro.tipo !== null &&
    !esRegistroAsistenciaPracticas(registro.tipo)
  ) {
    return 0;
  }
  const ingreso = String(registro.hora_ingreso || '').trim();
  const salida = String(registro.hora_salida || '').trim();
  if (ingreso && salida) {
    return calcularSegundosEntreHoras(ingreso, salida);
  }
  if (ingreso && !salida) {
    return 0;
  }
  const horas_num = Number(registro.horas_trabajadas || 0);
  if (!Number.isNaN(horas_num) && horas_num > 0) {
    return Math.round(horas_num * 3600);
  }
  return 0;
}

export function deduplicarRegistrosAsistencia<
  T extends {
    id?: number | null;
    fecha?: Date | string | null;
    tipo?: string | null;
    hora_ingreso?: string | null;
    hora_salida?: string | null;
  },
>(registros: T[]): T[] {
  const ids_vistos = new Set<number>();
  const claves_vistas = new Set<string>();
  const resultado: T[] = [];

  for (const reg of registros) {
    const id_num = Number(reg.id);
    if (Number.isFinite(id_num) && id_num > 0) {
      if (ids_vistos.has(id_num)) continue;
      ids_vistos.add(id_num);
    }

    const fecha_iso = extraerFechaIsoSinDesfase(reg.fecha) || String(reg.fecha || '').slice(0, 10);
    const tipo_norm = String(reg.tipo || TipoAsistencia.PRACTICAS).trim().toLowerCase();
    const ingreso_norm = String(reg.hora_ingreso || '').trim();
    const salida_norm = String(reg.hora_salida || '').trim();

    if (fecha_iso && ingreso_norm) {
      const clave = `${fecha_iso}|${tipo_norm}|${ingreso_norm}|${salida_norm}`;
      if (claves_vistas.has(clave)) continue;
      claves_vistas.add(clave);
    }

    resultado.push(reg);
  }

  return resultado;
}

export function separarNombresYApellidos(nombre_completo: string): {
  nombres: string;
  apellidos: string;
} {
  const limpio = (nombre_completo || '').trim();
  if (!limpio) {
    return { nombres: '', apellidos: '' };
  }
  const partes = limpio.split(/\s+/).filter(Boolean);
  if (partes.length === 1) {
    return { nombres: partes[0], apellidos: '' };
  }
  if (partes.length === 2) {
    return { nombres: partes[0], apellidos: partes[1] };
  }
  return {
    nombres: partes.slice(0, -2).join(' '),
    apellidos: partes.slice(-2).join(' '),
  };
}

@Injectable()
export class PdfServicio {
  private readonly registrador = new Logger(PdfServicio.name);
  private navegador_pdf_respaldo?: NavegadorPdfServicio;

  constructor(
    @Optional()
    @InjectRepository(Evento)
    private readonly evento_repo?: Repository<Evento>,
    @Optional()
    @InjectRepository(AsistenciaEvento)
    private readonly asistencia_repo?: Repository<AsistenciaEvento>,
    @Optional()
    @InjectRepository(RegistroAsistencia)
    private readonly registro_asistencia_repo?: Repository<RegistroAsistencia>,
    @Optional()
    @InjectRepository(Becario)
    private readonly becario_repo?: Repository<Becario>,
    @Optional()
    @InjectRepository(SolicitudPasajes)
    private readonly solicitud_pasajes_repo?: Repository<SolicitudPasajes>,
    @Optional()
    @InjectRepository(Recorrido)
    private readonly recorrido_repo?: Repository<Recorrido>,
    @Optional()
    @InjectRepository(Refrigerio)
    private readonly refrigerio_repo?: Repository<Refrigerio>,
    @Optional()
    @InjectRepository(Justificacion)
    private readonly justificacion_repo?: Repository<Justificacion>,
    @Optional()
    @InjectRepository(Multa)
    private readonly multa_repo?: Repository<Multa>,
    @Optional()
    private readonly navegador_pdf_servicio?: NavegadorPdfServicio,
  ) {}

  private obtenerNavegadorPdfServicio(): NavegadorPdfServicio {
    if (this.navegador_pdf_servicio) {
      return this.navegador_pdf_servicio;
    }
    if (!this.navegador_pdf_respaldo) {
      this.navegador_pdf_respaldo = new NavegadorPdfServicio();
    }
    return this.navegador_pdf_respaldo;
  }

  async generarPdf(
    html: string,
    opciones?: OpcionesGeneracionPdf,
    respaldo_nativo?: () => Promise<Buffer>,
  ): Promise<Buffer> {
    const opciones_verticales: OpcionesGeneracionPdf | undefined = opciones
      ? { ...opciones, landscape: false }
      : undefined;
    try {
      return await this.obtenerNavegadorPdfServicio().generarPdfDesdeHtml(
        html,
        opciones_verticales,
      );
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : String(error);
      this.registrador.warn(
        `Chromium no disponible (${mensaje}); generando PDF con motor nativo pdf-lib sin devolver 503.`,
      );
      if (respaldo_nativo) {
        return respaldo_nativo();
      }
      return generarPdfGenericoDesdeHtmlNativo(html, opciones_verticales);
    }
  }

  private escaparHtmlSeguro(valor: unknown, defecto = ''): string {
    return String(valor ?? defecto)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  construirDatosPdfFormularioF03(evaluacion: any): DatosPdfFormularioF03 {
    const detalle = evaluacion?.detalle_pastor || {};
    const campos = (detalle?.campos_formulario || evaluacion?.campos_formulario || {}) as Record<string, unknown>;
    const textoCampo = (...claves: string[]): string => {
      for (const clave of claves) {
        const valor = campos[clave] ?? evaluacion?.[clave] ?? detalle?.[clave];
        if (valor !== undefined && valor !== null && String(valor).trim() !== '') {
          return String(valor).trim();
        }
      }
      return '';
    };

    const becario_nombre =
      evaluacion?.becario?.usuario?.nombre ||
      evaluacion?.becario?.nombre ||
      evaluacion?.becario_nombre ||
      textoCampo('becario_nombre') ||
      'Estudiante BUMAN-D';
    const becario_ci =
      evaluacion?.becario?.ci ||
      evaluacion?.becario_ci ||
      textoCampo('becario_ci') ||
      'S/N';
    const becario_carrera =
      evaluacion?.becario?.carrera || 'Sin especificar';
    const becario_universidad =
      evaluacion?.becario?.universidad || 'Sin especificar';

    const pastor_nombre =
      detalle?.pastor_nombre ||
      evaluacion?.pastor_nombre ||
      textoCampo('pastor_nombre') ||
      evaluacion?.evaluador?.nombre ||
      'Sin registrar';
    const pastor_correo =
      detalle?.pastor_correo ||
      evaluacion?.pastor_correo ||
      textoCampo('pastor_correo') ||
      'Sin registrar';
    const pastor_celular =
      detalle?.pastor_celular ||
      evaluacion?.pastor_celular ||
      textoCampo('pastor_celular') ||
      'Sin registrar';
    const iglesia_nombre =
      detalle?.iglesia_nombre ||
      evaluacion?.iglesia_nombre ||
      evaluacion?.becario?.iglesia?.nombre ||
      textoCampo('iglesia_nombre') ||
      'Sin congregación registrada';
    const iglesia_direccion =
      detalle?.iglesia_direccion ||
      evaluacion?.iglesia_direccion ||
      evaluacion?.becario?.iglesia?.direccion ||
      textoCampo('iglesia_direccion') ||
      'Sin dirección registrada';
    const lider_nombre = textoCampo('lider_nombre');
    const lider_cargo = textoCampo('lider_cargo');

    const cargo_ocupado = textoCampo('ocupa_cargo', 'cargo_iglesia');
    const cargo_detalle = textoCampo('cargo_actual', 'cargo_2025', 'p4_actividades');
    const texto_cargo =
      cargo_ocupado && cargo_detalle
        ? `${cargo_ocupado} (${cargo_detalle})`
        : cargo_ocupado || cargo_detalle || 'Sin especificar';

    const preguntas: PreguntaRespuestaF03Pdf[] = [
      {
        numero: '1',
        pregunta: 'Nombre del becario universitario',
        respuesta: becario_nombre,
      },
      {
        numero: '2',
        pregunta: '¿Con qué frecuencia el becario asiste a la iglesia?',
        respuesta: textoCampo('frecuencia_asistencia', 'frecuencia', 'p5_puntualidad') || 'Sin responder',
      },
      {
        numero: '3',
        pregunta: '¿Demuestra compromiso con el Señor y la Iglesia?',
        respuesta: textoCampo('demuestra_compromiso', 'compromiso', 'p7_actitud') || 'Sin responder',
      },
      {
        numero: '4',
        pregunta: '¿Ocupa actualmente algún cargo en la iglesia?',
        respuesta: texto_cargo,
      },
      {
        numero: '5',
        pregunta: '¿Hasta el momento cómo ha cumplido con sus cargos?',
        respuesta: textoCampo('cumplimiento_cargos', 'cumplimiento') || 'Sin responder',
      },
      {
        numero: '6',
        pregunta: '¿Demuestra convicción al llamado de Dios? Explicación',
        respuesta: textoCampo('conviccion_llamado', 'p1_conviccion') || 'Sin responder',
      },
      {
        numero: '7',
        pregunta: '¿En qué áreas demuestra ejemplo en la congregación?',
        respuesta: textoCampo('ejemplo_congregacion', 'p2_ejemplo') || 'Sin responder',
      },
      {
        numero: '8',
        pregunta: '¿Demuestra compromiso con las capacitaciones y estudios bíblicos?',
        respuesta: textoCampo('compromiso_capacitaciones', 'p3_capacitaciones') || 'Sin responder',
      },
      {
        numero: '9',
        pregunta: '¿Cómo es su testimonio como cristiano dentro y fuera de la iglesia?',
        respuesta: textoCampo('testimonio_cristiano', 'p8_testimonio') || 'Sin responder',
      },
      {
        numero: '10',
        pregunta: '¿Cómo se relaciona con los demás miembros y líderes?',
        respuesta: textoCampo('relacion_miembros', 'p9_relacion_miembros') || 'Sin responder',
      },
      {
        numero: '11',
        pregunta: '¿Se encuentra desarrollando o mentoreando a nuevos líderes?',
        respuesta: textoCampo('desarrollo_nuevos_lideres', 'p6_liderazgo') || 'Sin responder',
      },
      {
        numero: '12',
        pregunta: 'Fortalezas y áreas por mejorar (debilidades) del becario',
        respuesta: `Fortalezas: ${textoCampo('fortalezas', 'p10_fortalezas') || 'Sin registrar'} | Debilidades: ${textoCampo('debilidades', 'p11_debilidades', 'p12_aspectos_mejorar') || 'Sin registrar'}`,
      },
      {
        numero: '13',
        pregunta: '¿Cuál es su opinión general acerca del becario?',
        respuesta:
          textoCampo('opinion_general', 'p13_recomendacion') ||
          evaluacion?.observaciones ||
          'Sin responder',
      },
    ];

    const declara_nombre = textoCampo('declara_nombre') || pastor_nombre;
    const declara_ci = textoCampo('declara_ci', 'declaracion_ci') || '';
    const declara_conforme = Boolean(
      campos.declara_conforme ??
        campos.declara_aceptada ??
        evaluacion?.declara_conforme ??
        evaluacion?.declara_aceptada ??
        Boolean(declara_ci),
    );

    const puntaje_val = evaluacion?.puntaje;
    const puntaje_texto =
      puntaje_val !== null && puntaje_val !== undefined && !Number.isNaN(Number(puntaje_val))
        ? `${Number(puntaje_val).toFixed(1)} / 20 pts`
        : 'Pendiente de calificación';

    const fecha_bo = obtenerFechaHoraBolivia();
    const fecha_emision = `${String(fecha_bo.dia).padStart(2, '0')}/${String(fecha_bo.mes).padStart(2, '0')}/${fecha_bo.anio}`;

    return {
      evaluacion_id: Number(evaluacion?.id || evaluacion?.evaluacion_id || 0),
      periodo_nombre: evaluacion?.periodo?.nombre || evaluacion?.periodo || 'Periodo Activo',
      estado: String(evaluacion?.estado || 'PENDIENTE'),
      puntaje_texto,
      becario_nombre,
      becario_ci,
      becario_carrera,
      becario_universidad,
      pastor_nombre,
      pastor_correo,
      pastor_celular,
      iglesia_nombre,
      iglesia_direccion,
      lider_nombre,
      lider_cargo,
      preguntas,
      observaciones: String(evaluacion?.observaciones || '').trim(),
      declara_nombre,
      declara_ci,
      declara_conforme,
      fecha_emision,
    };
  }

  private formatearEstadoF03Legible(estado?: string | null): string {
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
      en_revision: 'En revisión',
      revisado_supervisor: 'En revisión',
      revisado: 'En revisión',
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

  generarPdfEvaluacionF03Html(datos: DatosPdfFormularioF03): string {
    const e = (v: unknown) => this.escaparHtmlSeguro(v);
    const estado_legible = this.formatearEstadoF03Legible(datos.estado);
    const filas_preguntas = datos.preguntas
      .map(
        (item, idx) => `
          <tr style="background:${idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'};">
            <td style="width:28px;text-align:center;font-weight:700;color:#035683;">${e(item.numero)}</td>
            <td style="width:42%;font-weight:600;color:#1A1A1A;">${e(item.pregunta)}</td>
            <td style="color:#1A1A1A;">${e(item.respuesta)}</td>
          </tr>
        `,
      )
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Formulario F-03 - ${e(datos.becario_nombre)}</title>
          <style>
            @page { size: A4 portrait; margin: 12mm 14mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: 'Segoe UI', Helvetica, Arial, sans-serif; color: #1A1A1A; margin: 0; font-size: 10px; line-height: 1.38; }
            .membrete { background: #035683; color: #FFFFFF; padding: 12px 16px; border-bottom: 4px solid #FFB600; border-radius: 10px 10px 0 0; display: flex; justify-content: space-between; align-items: center; }
            .membrete h1 { margin: 0; font-size: 14px; letter-spacing: 0.4px; }
            .membrete p { margin: 2px 0 0; font-size: 9px; opacity: 0.9; }
            .titulo-doc { margin: 10px 0 8px; padding: 8px 12px; background: #F8FAFC; border: 1px solid #E5E7EB; border-left: 4px solid #00ABBD; border-radius: 8px; }
            .titulo-doc h2 { margin: 0; font-size: 13px; color: #035683; }
            .titulo-doc span { font-size: 9px; color: #64748B; }
            .seccion-titulo { background: #035683; color: #FFFFFF; font-size: 9.5px; font-weight: 700; padding: 5px 10px; border-radius: 6px; margin: 10px 0 6px; text-transform: uppercase; letter-spacing: 0.3px; }
            .grid-meta { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
            .grid-meta td { border: 1px solid #E5E7EB; padding: 5px 8px; background: #F8FAFC; width: 50%; vertical-align: top; }
            .lbl { font-weight: 700; color: #035683; }
            table.preguntas { width: 100%; border-collapse: collapse; margin-top: 4px; }
            table.preguntas th, table.preguntas td { border: 1px solid #CBD5E1; padding: 6px 8px; vertical-align: top; }
            table.preguntas th { background: #007BBE; color: #FFFFFF; font-size: 9px; text-transform: uppercase; }
            .declaracion { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 10px 12px; margin-top: 6px; }
            .bloque-segunda-hoja { page-break-before: always; break-before: page; page-break-inside: avoid; break-inside: avoid; padding-top: 12px; }
            .bloque-segunda-hoja .seccion-titulo:first-child { margin-top: 0; }
            .bloque-segunda-hoja .seccion-titulo { margin-top: 18px; }
            .bloque-firmas { display: table; width: 100%; table-layout: fixed; margin-top: 12px; border-spacing: 12px 0; page-break-inside: avoid; break-inside: avoid; }
            .caja-firma { display: table-cell; border: 1.2px solid #035683; border-radius: 10px; padding: 14px 12px; height: 126px; vertical-align: bottom; text-align: center; background: #FFFFFF; }
            .caja-sello { display: table-cell; border: 1.2px dashed #007BBE; border-radius: 10px; padding: 14px 12px; height: 126px; vertical-align: space-between; text-align: center; background: #F8FAFC; }
            .linea-firma { border-top: 1px solid #1A1A1A; margin: 56px 16px 6px; }
            .nota-instruccion { margin-top: 14px; font-size: 8.5px; color: #475569; text-align: center; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 6px; padding: 8px 12px; }
            .sin-corte { white-space: nowrap; }
          </style>
        </head>
        <body>
          <div class="membrete">
            <div>
              <h1>DIACONÍA FRIF-IFD · PROGRAMA <span class="sin-corte">BUMAN&#8209;D</span></h1>
              <p>Sistema Integral de Becas Universitarias — Módulo 01 (Liderazgo en la Iglesia)</p>
            </div>
            <div style="text-align:right;font-size:9px;">
              <strong>Emisión:</strong> ${e(datos.fecha_emision)}<br/>
              <strong>Periodo:</strong> ${e(datos.periodo_nombre)}
            </div>
          </div>

          <div class="titulo-doc">
            <h2>FORMULARIO F-03: EVALUACIÓN PASTORAL DEL BECARIO</h2>
            <span>Estado: <strong>${e(estado_legible)}</strong> · Calificación Módulo 1: <strong>${e(datos.puntaje_texto)}</strong></span>
          </div>

          <div class="seccion-titulo">I. Datos del Pastor, Congregación y Becario</div>
          <table class="grid-meta">
            <tr>
              <td><span class="lbl">Becario:</span> ${e(datos.becario_nombre)}</td>
              <td><span class="lbl">C.I. Becario:</span> ${e(datos.becario_ci)}</td>
            </tr>
            <tr>
              <td><span class="lbl">Carrera / Univ.:</span> ${e(datos.becario_carrera)} (${e(datos.becario_universidad)})</td>
              <td><span class="lbl">Iglesia Local:</span> ${e(datos.iglesia_nombre)}</td>
            </tr>
            <tr>
              <td><span class="lbl">Pastor Evaluador:</span> ${e(datos.pastor_nombre)}</td>
              <td><span class="lbl">Correo del Pastor:</span> ${e(datos.pastor_correo)}</td>
            </tr>
            <tr>
              <td><span class="lbl">Celular del Pastor:</span> ${e(datos.pastor_celular)}</td>
              <td><span class="lbl">Dirección Iglesia:</span> ${e(datos.iglesia_direccion)}</td>
            </tr>
            <tr>
              <td><span class="lbl">Líder de Congregación:</span> ${e(datos.lider_nombre || 'Sin registrar')}</td>
              <td><span class="lbl">Cargo del Líder:</span> ${e(datos.lider_cargo || 'Sin registrar')}</td>
            </tr>
          </table>

          <div class="seccion-titulo">II. Referencias y Respuestas del Formulario F-03</div>
          <table class="preguntas">
            <thead>
              <tr>
                <th>#</th>
                <th>Pregunta / Criterio Ministerial</th>
                <th>Respuesta del Pastor</th>
              </tr>
            </thead>
            <tbody>
              ${filas_preguntas}
            </tbody>
          </table>

          ${
            datos.observaciones
              ? `<div class="declaracion"><span class="lbl">Observaciones adicionales:</span> ${e(datos.observaciones)}</div>`
              : ''
          }

          <div class="bloque-segunda-hoja">
            <div class="seccion-titulo">III. Declaración Jurada</div>
            <div class="declaracion">
              <p style="margin:0 0 8px;">Como pastor de la congregación del/la becario, declaro que todos los datos proporcionados en el presente Formulario F-03 son verídicos.</p>
              <p style="margin:0;">
                <span class="lbl">Nombre del Pastor:</span> ${e(datos.declara_nombre)} &nbsp;|&nbsp;
                <span class="lbl">C.I. del Pastor:</span> ${e(datos.declara_ci || 'Sin registrar')} &nbsp;|&nbsp;
                <strong>${datos.declara_conforme ? '[X] Declaración aceptada' : '[ ] Pendiente'}</strong>
              </p>
            </div>

            <div class="seccion-titulo">IV. Firma del Pastor y Sello Oficial de la Iglesia</div>
            <div class="bloque-firmas">
              <div class="caja-firma">
                <div class="linea-firma"></div>
                <div style="font-weight:700;color:#035683;font-size:9.5px;">FIRMA DEL PASTOR</div>
                <div style="font-size:8.5px;color:#475569;">${e(datos.declara_nombre || datos.pastor_nombre)}</div>
                <div style="font-size:8px;color:#64748B;">C.I.: ${e(datos.declara_ci || '_________________')}</div>
              </div>
              <div class="caja-sello">
                <div style="font-weight:700;color:#035683;font-size:9.5px;margin-bottom:32px;">SELLO DE LA IGLESIA</div>
                <div style="font-size:8px;color:#94A3B8;margin-bottom:32px;">(Espacio reservado para sello oficial)</div>
                <div style="font-size:8.5px;color:#1A1A1A;font-weight:600;">Fecha: ____ / ____ / ________</div>
              </div>
            </div>

            <div class="nota-instruccion">
              Una vez impreso, firmado por el pastor y sellado por la iglesia local, escanee o fotografíe este documento y súbalo en el apartado <strong>Módulo 01 · F-03</strong> del Sistema <span class="sin-corte">BUMAN&#8209;D</span> (app móvil o página web).
            </div>
          </div>
        </body>
      </html>
    `;
  }

  generarPdfEvaluacionF03VacioHtml(): string {
    const preguntas_vacias: Array<{ numero: string; pregunta: string; opciones?: string; altura?: number }> = [
      { numero: '1', pregunta: 'Nombre completo del becario universitario', altura: 22 },
      {
        numero: '2',
        pregunta: '¿Con qué frecuencia el becario asiste a la iglesia?',
        opciones: '[  ] Es miembro en plena comunión   [  ] Asiste regularmente   [  ] Asiste ocasionalmente   [  ] Casi no asiste',
        altura: 24,
      },
      {
        numero: '3',
        pregunta: '¿Demuestra compromiso con el Señor y la Iglesia?',
        opciones: '[  ] Sí   [  ] En proceso   [  ] No',
        altura: 22,
      },
      {
        numero: '4',
        pregunta: '¿Ocupa actualmente algún cargo en la iglesia? Indique cuál:',
        opciones: '[  ] Sí   [  ] No   —   Cargo: ___________________________________________',
        altura: 24,
      },
      {
        numero: '5',
        pregunta: '¿Hasta el momento cómo ha cumplido con sus cargos?',
        opciones: '[  ] Muy bien   [  ] Bien   [  ] Regular   [  ] Deficiente   [  ] No aplica',
        altura: 24,
      },
      { numero: '6', pregunta: '¿Demuestra convicción al llamado de Dios? Explique:', altura: 34 },
      { numero: '7', pregunta: '¿En qué áreas demuestra ejemplo en la congregación?', altura: 34 },
      { numero: '8', pregunta: '¿Demuestra compromiso con las capacitaciones y estudios bíblicos?', altura: 30 },
      { numero: '9', pregunta: '¿Cómo es su testimonio como cristiano dentro y fuera de la iglesia?', altura: 34 },
      { numero: '10', pregunta: '¿Cómo se relaciona con los demás miembros y líderes?', altura: 30 },
      { numero: '11', pregunta: '¿Se encuentra desarrollando o mentoreando a nuevos líderes?', altura: 30 },
      {
        numero: '12',
        pregunta: 'Fortalezas y áreas por mejorar (debilidades) del becario',
        opciones: 'Fortalezas:\n\nDebilidades / Áreas por mejorar:',
        altura: 48,
      },
      { numero: '13', pregunta: '¿Cuál es su opinión general acerca del becario?', altura: 36 },
    ];

    const filas_preguntas = preguntas_vacias
      .map(
        (item, idx) => `
          <tr style="background:${idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'};">
            <td style="width:26px;text-align:center;font-weight:700;color:#035683;">${item.numero}</td>
            <td style="width:38%;font-weight:600;color:#1A1A1A;">${this.escaparHtmlSeguro(item.pregunta)}</td>
            <td style="height:${item.altura || 28}px;color:#475569;font-size:9px;vertical-align:top;white-space:pre-line;">${
              item.opciones ? this.escaparHtmlSeguro(item.opciones) : '&nbsp;'
            }</td>
          </tr>
        `,
      )
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Formulario F-03 - Plantilla Oficial en Blanco</title>
          <style>
            @page { size: A4 portrait; margin: 12mm 14mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: 'Segoe UI', Helvetica, Arial, sans-serif; color: #1A1A1A; margin: 0; font-size: 10px; line-height: 1.38; }
            .membrete { background: #035683; color: #FFFFFF; padding: 12px 16px; border-bottom: 4px solid #FFB600; border-radius: 10px 10px 0 0; display: flex; justify-content: space-between; align-items: center; }
            .membrete h1 { margin: 0; font-size: 14px; letter-spacing: 0.4px; }
            .membrete p { margin: 2px 0 0; font-size: 9px; opacity: 0.9; }
            .titulo-doc { margin: 10px 0 8px; padding: 8px 12px; background: #F8FAFC; border: 1px solid #E5E7EB; border-left: 4px solid #00ABBD; border-radius: 8px; }
            .titulo-doc h2 { margin: 0; font-size: 13px; color: #035683; }
            .titulo-doc span { font-size: 9px; color: #64748B; }
            .seccion-titulo { background: #035683; color: #FFFFFF; font-size: 9.5px; font-weight: 700; padding: 5px 10px; border-radius: 6px; margin: 10px 0 6px; text-transform: uppercase; letter-spacing: 0.3px; }
            .grid-meta { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
            .grid-meta td { border: 1px solid #CBD5E1; padding: 7px 8px; background: #FFFFFF; width: 50%; vertical-align: top; }
            .lbl { font-weight: 700; color: #035683; }
            table.preguntas { width: 100%; border-collapse: collapse; margin-top: 4px; }
            table.preguntas th, table.preguntas td { border: 1px solid #CBD5E1; padding: 6px 8px; vertical-align: top; }
            table.preguntas th { background: #007BBE; color: #FFFFFF; font-size: 9px; text-transform: uppercase; }
            .declaracion { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 12px 14px; margin-top: 6px; }
            .bloque-segunda-hoja { page-break-before: always; break-before: page; page-break-inside: avoid; break-inside: avoid; padding-top: 12px; }
            .bloque-segunda-hoja .seccion-titulo:first-child { margin-top: 0; }
            .bloque-segunda-hoja .seccion-titulo { margin-top: 18px; }
            .bloque-firmas { display: table; width: 100%; table-layout: fixed; margin-top: 14px; border-spacing: 12px 0; page-break-inside: avoid; break-inside: avoid; }
            .caja-firma { display: table-cell; border: 1.2px solid #035683; border-radius: 10px; padding: 14px 12px; height: 132px; vertical-align: bottom; text-align: center; background: #FFFFFF; }
            .caja-sello { display: table-cell; border: 1.2px dashed #007BBE; border-radius: 10px; padding: 14px 12px; height: 132px; vertical-align: space-between; text-align: center; background: #F8FAFC; }
            .linea-firma { border-top: 1px solid #1A1A1A; margin: 58px 16px 6px; }
            .nota-instruccion { margin-top: 16px; font-size: 8.5px; color: #475569; text-align: center; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 6px; padding: 8px 12px; }
            .sin-corte { white-space: nowrap; }
          </style>
        </head>
        <body>
          <div class="membrete">
            <div>
              <h1>DIACONÍA FRIF-IFD · PROGRAMA <span class="sin-corte">BUMAN&#8209;D</span></h1>
              <p>Sistema Integral de Becas Universitarias — Módulo 01 (Liderazgo en la Iglesia)</p>
            </div>
            <div style="text-align:right;font-size:9px;">
              <strong>Fecha:</strong> ____ / ____ / ________<br/>
              <strong>Periodo / Gestión:</strong> __________________
            </div>
          </div>

          <div class="titulo-doc">
            <h2>FORMULARIO F-03: EVALUACIÓN PASTORAL DEL BECARIO</h2>
            <span>Plantilla oficial en blanco para llenado manual, firma del pastor y sello de la congregación</span>
          </div>

          <div class="seccion-titulo">I. Datos del Pastor, Congregación y Becario</div>
          <table class="grid-meta">
            <tr>
              <td><span class="lbl">Becario:</span></td>
              <td><span class="lbl">C.I. Becario:</span></td>
            </tr>
            <tr>
              <td><span class="lbl">Carrera / Universidad:</span></td>
              <td><span class="lbl">Iglesia Local:</span></td>
            </tr>
            <tr>
              <td><span class="lbl">Pastor Evaluador:</span></td>
              <td><span class="lbl">Correo del Pastor:</span></td>
            </tr>
            <tr>
              <td><span class="lbl">Celular del Pastor:</span></td>
              <td><span class="lbl">Dirección de la Iglesia:</span></td>
            </tr>
            <tr>
              <td><span class="lbl">Líder de Congregación:</span></td>
              <td><span class="lbl">Cargo del Líder:</span></td>
            </tr>
          </table>

          <div class="seccion-titulo">II. Referencias y Respuestas del Formulario F-03</div>
          <table class="preguntas">
            <thead>
              <tr>
                <th>#</th>
                <th>Pregunta / Criterio Ministerial</th>
                <th>Respuesta del Pastor</th>
              </tr>
            </thead>
            <tbody>
              ${filas_preguntas}
            </tbody>
          </table>

          <div class="bloque-segunda-hoja">
            <div class="seccion-titulo">III. Observaciones Adicionales del Pastor</div>
            <div class="declaracion" style="min-height:80px;">&nbsp;</div>

            <div class="seccion-titulo">IV. Declaración Jurada</div>
            <div class="declaracion">
              <p style="margin:0 0 12px;">Como pastor de la congregación del/la becario, declaro que todos los datos proporcionados en el presente Formulario F-03 son verídicos.</p>
              <p style="margin:0;">
                <span class="lbl">Nombre del Pastor:</span> ________________________________________ &nbsp;&nbsp;
                <span class="lbl">C.I.:</span> ____________________
              </p>
            </div>

            <div class="seccion-titulo">V. Firma del Pastor y Sello Oficial de la Iglesia</div>
            <div class="bloque-firmas">
              <div class="caja-firma">
                <div class="linea-firma"></div>
                <div style="font-weight:700;color:#035683;font-size:9.5px;">FIRMA DEL PASTOR</div>
                <div style="font-size:8.5px;color:#475569;margin-top:4px;">Nombre: ___________________________</div>
                <div style="font-size:8px;color:#64748B;margin-top:2px;">C.I.: ___________________</div>
              </div>
              <div class="caja-sello">
                <div style="font-weight:700;color:#035683;font-size:9.5px;margin-bottom:36px;">SELLO DE LA IGLESIA</div>
                <div style="font-size:8px;color:#94A3B8;margin-bottom:34px;">(Espacio reservado para sello oficial)</div>
                <div style="font-size:8.5px;color:#1A1A1A;font-weight:600;">Fecha: ____ / ____ / ________</div>
              </div>
            </div>

            <div class="nota-instruccion">
              Una vez impreso, llenado, firmado por el pastor y sellado por la iglesia local, escanee o fotografíe este documento y súbalo en el apartado <strong>Módulo 01 · F-03</strong> del Sistema <span class="sin-corte">BUMAN&#8209;D</span> (app móvil o página web).
            </div>
          </div>
        </body>
      </html>
    `;
  }

  async generarPdfEvaluacionF03Vacio(): Promise<Buffer> {
    const html = this.generarPdfEvaluacionF03VacioHtml();
    const datos_vacios: DatosPdfFormularioF03 = {
      evaluacion_id: 0,
      periodo_nombre: '__________________',
      estado: 'EN BLANCO',
      puntaje_texto: '____ / 20 pts',
      becario_nombre: ' ',
      becario_ci: ' ',
      becario_carrera: ' ',
      becario_universidad: ' ',
      pastor_nombre: ' ',
      pastor_correo: ' ',
      pastor_celular: ' ',
      iglesia_nombre: ' ',
      iglesia_direccion: ' ',
      lider_nombre: ' ',
      lider_cargo: ' ',
      preguntas: [
        { numero: '1', pregunta: 'Nombre completo del becario universitario', respuesta: ' ' },
        { numero: '2', pregunta: '¿Con qué frecuencia el becario asiste a la iglesia?', respuesta: '[ ] Plena comunion  [ ] Regular  [ ] Ocasional  [ ] Casi no asiste' },
        { numero: '3', pregunta: '¿Demuestra compromiso con el Señor y la Iglesia?', respuesta: '[ ] Si  [ ] En proceso  [ ] No' },
        { numero: '4', pregunta: '¿Ocupa actualmente algún cargo en la iglesia?', respuesta: '[ ] Si  [ ] No  - Cargo: _________________________' },
        { numero: '5', pregunta: '¿Hasta el momento cómo ha cumplido con sus cargos?', respuesta: '[ ] Muy bien  [ ] Bien  [ ] Regular  [ ] Deficiente' },
        { numero: '6', pregunta: '¿Demuestra convicción al llamado de Dios? Explicación', respuesta: ' ' },
        { numero: '7', pregunta: '¿En qué áreas demuestra ejemplo en la congregación?', respuesta: ' ' },
        { numero: '8', pregunta: '¿Demuestra compromiso con las capacitaciones y estudios bíblicos?', respuesta: ' ' },
        { numero: '9', pregunta: '¿Cómo es su testimonio como cristiano dentro y fuera de la iglesia?', respuesta: ' ' },
        { numero: '10', pregunta: '¿Cómo se relaciona con los demás miembros y líderes?', respuesta: ' ' },
        { numero: '11', pregunta: '¿Se encuentra desarrollando o mentoreando a nuevos líderes?', respuesta: ' ' },
        { numero: '12', pregunta: 'Fortalezas y áreas por mejorar (debilidades) del becario', respuesta: 'Fortalezas: _________________ | Debilidades: _________________' },
        { numero: '13', pregunta: '¿Cuál es su opinión general acerca del becario?', respuesta: ' ' },
      ],
      observaciones: '',
      declara_nombre: '______________________________',
      declara_ci: '__________________',
      declara_conforme: false,
      fecha_emision: '____ / ____ / ________',
    };
    return this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '12mm', right: '14mm', bottom: '12mm', left: '14mm' },
      },
      () => generarPdfFormularioF03Nativo(datos_vacios),
    );
  }

  async generarPdfEvaluacionF03(evaluacion: any): Promise<Buffer> {
    const datos_f03 = this.construirDatosPdfFormularioF03(evaluacion);
    const html = this.generarPdfEvaluacionF03Html(datos_f03);
    return this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '12mm', right: '14mm', bottom: '12mm', left: '14mm' },
      },
      () => generarPdfFormularioF03Nativo(datos_f03),
    );
  }

  async generarPdfEvaluacionF03DesdeDatos(
    dto: ExportarF03PdfDto,
  ): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    let becario: Becario | null = null;
    if (dto.becario_id && this.becario_repo) {
      becario = await this.becario_repo.findOne({
        where: [{ id: dto.becario_id }, { usuario_id: dto.becario_id }],
        relations: { usuario: true, iglesia: true, supervisor: true },
      });
    }

    const evaluacion_sintetica = {
      id: dto.evaluacion_id || dto.becario_id || 0,
      becario_id: becario?.id || dto.becario_id || 0,
      becario: becario || {
        nombre: dto.becario_nombre || 'Estudiante BUMAN-D',
        ci: dto.becario_ci || 'S/N',
        carrera: 'Sin especificar',
        universidad: 'Sin especificar',
      },
      becario_nombre: dto.becario_nombre,
      becario_ci: dto.becario_ci,
      periodo: { nombre: dto.periodo || 'Periodo Activo' },
      estado: dto.estado || 'borrador',
      puntaje: dto.puntaje ?? null,
      observaciones: dto.observaciones || '',
      declara_nombre: dto.declara_nombre,
      declara_ci: dto.declara_ci || dto.declaracion_ci,
      declara_conforme: dto.declara_conforme ?? dto.declara_aceptada,
      detalle_pastor: {
        pastor_nombre: dto.pastor_nombre,
        pastor_correo: dto.pastor_correo,
        pastor_celular: dto.pastor_celular,
        iglesia_nombre: dto.iglesia_nombre,
        iglesia_direccion: dto.iglesia_direccion,
        campos_formulario: {
          ...(dto.respuestas || {}),
          ...(dto.campos_formulario || {}),
          ...(dto.lider_nombre ? { lider_nombre: dto.lider_nombre } : {}),
          ...(dto.lider_cargo ? { lider_cargo: dto.lider_cargo } : {}),
          ...(dto.declara_nombre ? { declara_nombre: dto.declara_nombre } : {}),
          ...(dto.declara_ci || dto.declaracion_ci
            ? { declara_ci: dto.declara_ci || dto.declaracion_ci }
            : {}),
          ...(dto.declara_conforme !== undefined
            ? { declara_conforme: dto.declara_conforme }
            : {}),
          ...(dto.declara_aceptada !== undefined
            ? { declara_aceptada: dto.declara_aceptada }
            : {}),
        },
      },
    };

    const bufer = await this.generarPdfEvaluacionF03(evaluacion_sintetica);
    const nombre_base = (
      becario?.usuario?.nombre ||
      becario?.nombre ||
      dto.becario_nombre ||
      `Becario_${dto.becario_id || 'F03'}`
    ).replace(/[^a-zA-Z0-9_-]/g, '_');

    return {
      bufer,
      nombre_archivo: `Formulario_F03_${nombre_base}.pdf`,
    };
  }

  async generarActaEventoPdf(evento_id: number): Promise<Buffer> {
    let evento: Evento | null = null;
    let asistencias: AsistenciaEvento[] = [];

    if (this.evento_repo) {
      evento = await this.evento_repo.findOne({
        where: { id: evento_id },
        relations: { creador: true },
      });
      if (!evento) {
        evento = await this.evento_repo.findOne({
          where: {},
          order: { id: 'ASC' },
          relations: { creador: true },
        });
      }
    }

    if (!evento) {
      evento = {
        id: evento_id || 0,
        titulo: 'Sin evento registrado en base de datos',
        descripcion: 'No existen eventos registrados para generar el acta.',
        fecha_inicio: new Date().toISOString(),
        fecha_fin: new Date().toISOString(),
        tipo: 'General',
        estado: 'Sin registros',
        creador: { nombre: 'Sin asignar' } as any,
      } as any;
    }

    const evento_activo: Evento = evento!;
    const id_evento_activo = evento_activo.id || evento_id;
    if (this.asistencia_repo) {
      asistencias = await this.asistencia_repo.find({
        where: { evento_id: id_evento_activo },
        relations: { becario: { usuario: true } },
        order: { hora_marcacion: 'ASC' },
      });
    }

    const total_registrados = asistencias.length;
    const dentro_radio = asistencias.filter((a) => a.dentro_de_radio).length;
    const fuera_radio = total_registrados - dentro_radio;

    const filas_html =
      asistencias.length > 0
        ? asistencias
            .map((a, index) => {
              const nombre_becario =
                a.becario?.usuario?.nombre || `Becario #${a.becario_id}`;
              const carrera = a.becario?.carrera || 'No registrada';
              const universidad = a.becario?.universidad || 'Universidad';
              const dist =
                a.distancia_m !== undefined && a.distancia_m !== null
                  ? `${Math.round(a.distancia_m)}m`
                  : 'N/A';
              const estado_badge = a.dentro_de_radio
                ? `<span style="color: #0d8050; font-weight: bold;">PRESENTE (${dist})</span>`
                : `<span style="color: #c0392b; font-weight: bold;">FUERA DE RADIO (${dist})</span>`;

              return `
            <tr>
              <td style="text-align: center;">${index + 1}</td>
              <td><strong>${nombre_becario}</strong></td>
              <td>${carrera}<br/><small style="color: #666;">${universidad}</small></td>
              <td style="text-align: center;">${a.hora_marcacion || '--:--'}</td>
              <td style="text-align: center;">${estado_badge}</td>
              <td><small>${a.observaciones || 'Sin observaciones'}</small></td>
            </tr>
          `;
            })
            .join('')
        : `
          <tr>
            <td colspan="6" style="text-align: center; padding: 25px; color: #888;">
              No se han registrado marcaciones de asistencia para este evento aún.
            </td>
          </tr>
        `;

    const html = `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8">
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            body {
              font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
              color: #1a2a3a;
              margin: 0;
              padding: 0;
              font-size: 9.5px;
            }
            .header {
              border-bottom: 3px solid #063A6B;
              padding-bottom: 12px;
              margin-bottom: 20px;
            }
            .logo-title {
              display: flex;
              justify-content: space-between;
              align-items: center;
            }
            h1 {
              color: #063A6B;
              font-size: 20px;
              margin: 0 0 5px 0;
              text-transform: uppercase;
              letter-spacing: 0.5px;
            }
            .subtitle {
              color: #17B4C4;
              font-size: 13px;
              font-weight: 600;
              margin: 0;
            }
            .meta-box {
              background-color: #f4f8fb;
              border: 1px solid #d9e6f2;
              border-radius: 6px;
              padding: 12px 16px;
              margin-bottom: 20px;
            }
            .meta-grid {
              display: grid;
              grid-template-columns: 1fr 1fr;
              row-gap: 8px;
              column-gap: 16px;
            }
            .meta-item strong {
              color: #063A6B;
            }
            .stats-container {
              display: flex;
              gap: 12px;
              margin-bottom: 20px;
            }
            .stat-card {
              flex: 1;
              background: #fff;
              border: 1px solid #e1e8ed;
              border-radius: 6px;
              padding: 10px;
              text-align: center;
            }
            .stat-value {
              font-size: 18px;
              font-weight: bold;
              color: #063A6B;
            }
            .stat-label {
              font-size: 11px;
              color: #657786;
              text-transform: uppercase;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              margin-top: 10px;
              margin-bottom: 24px;
            }
            th, td {
              border: 1px solid #d1dbe3;
              padding: 5px 6px;
              text-align: left;
              word-break: break-word;
              overflow-wrap: break-word;
              font-size: 8.5px;
            }
            th {
              background-color: #063A6B;
              color: #ffffff;
              font-size: 8px;
              text-transform: uppercase;
              letter-spacing: 0.4px;
            }
            tr:nth-child(even) {
              background-color: #fcfdfe;
            }
            .signatures {
              margin-top: 50px;
              display: flex;
              justify-content: space-around;
            }
            .sign-col {
              width: 220px;
              text-align: center;
              border-top: 1px solid #063A6B;
              padding-top: 8px;
              font-size: 11px;
            }
            .footer-note {
              margin-top: 40px;
              font-size: 10px;
              color: #8899a6;
              text-align: center;
              border-top: 1px dashed #d1dbe3;
              padding-top: 10px;
            }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>Programa de Becas BUMAND</h1>
            <p class="subtitle">Acta Oficial de Asistencia y Control Geodésico a Eventos</p>
          </div>

          <div class="meta-box">
            <div class="meta-grid">
              <div class="meta-item"><strong>Evento:</strong> ${evento_activo.titulo}</div>
              <div class="meta-item"><strong>Tipo:</strong> ${evento_activo.tipo_evento?.toUpperCase()}</div>
              <div class="meta-item"><strong>Fecha:</strong> ${extraerFechaIsoSinDesfase(evento_activo.fecha) || formatearFechaBolivia(new Date(evento_activo.fecha))}</div>
              <div class="meta-item"><strong>Horario:</strong> ${evento_activo.hora_inicio} - ${evento_activo.hora_fin}</div>
              <div class="meta-item"><strong>Lugar:</strong> ${evento_activo.direccion_referencia}</div>
              <div class="meta-item"><strong>Geocerca:</strong> Tolerancia de ${evento_activo.radio_tolerancia_m || 100}m</div>
            </div>
          </div>

          <div class="stats-container">
            <div class="stat-card">
              <div class="stat-value">${total_registrados}</div>
              <div class="stat-label">Total Marcaciones</div>
            </div>
            <div class="stat-card">
              <div class="stat-value" style="color: #0d8050;">${dentro_radio}</div>
              <div class="stat-label">En Geocerca</div>
            </div>
            <div class="stat-card">
              <div class="stat-value" style="color: #c0392b;">${fuera_radio}</div>
              <div class="stat-label">Fuera de Radio</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 5%; text-align: center;">N°</th>
                <th style="width: 24%;">Becario / Postulante</th>
                <th style="width: 22%;">Carrera / Universidad</th>
                <th style="width: 12%; text-align: center;">Hora Marcación</th>
                <th style="width: 18%; text-align: center;">Estado y Distancia</th>
                <th style="width: 19%;">Observación Técnica</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
          </table>

          <div class="meta-box" style="margin-top: 24px;">
            <strong>Revisado / Aprobado en sistema por:</strong> Mentor Institucional (${evento_activo.creador?.nombre || 'Control y Aprobación'}) · Dirección BUMAND (Conformidad y Archivo) · Fecha y Hora de emisión: ${formatearFechaHoraBolivia()}
          </div>

          <div class="footer-note">
            Documento generado digitalmente por el Sistema BUMAND el ${formatearFechaHoraBolivia()} con certificación geodésica WGS84.
          </div>
        </body>
      </html>
    `;

    return this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
  }

  generarReporteEvaluacionSemestralHtml(
    registros?: RegistroConsolidadoSemestral[],
  ): string {
    const lista =
      registros && registros.length > 0
        ? registros
        : [];

    const filas_principales = lista
      .map((r, i) => {
        let clase_estado = 'badge-optima';
        const cal = (r.total_calificacion || '').toLowerCase();
        if (cal.includes('condicionada')) {
          clase_estado = 'badge-condicionada';
        } else if (cal.includes('reprob') || cal.includes('abandonar')) {
          clase_estado = 'badge-reprobo';
        }

        const promedio_str =
          r.promedio !== null && r.promedio !== undefined ? r.promedio : '-';

        return `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td class="font-bold text-left">${r.nombre_completo}</td>
            <td class="text-center">${r.ci}</td>
            <td class="text-left">${r.universidad}</td>
            <td class="text-left">${r.carrera}</td>
            <td class="text-center">${r.modalidad_carrera || '-'}</td>
            <td class="text-center">${promedio_str}</td>
            <td class="text-center">${r.academica}</td>
            <td class="text-center">${r.liderazgo_iglesia}</td>
            <td class="text-center">${r.practicas_preprofesionales}</td>
            <td class="text-center">${r.escuela_lideres}</td>
            <td class="text-center">${r.socioeconomico}</td>
            <td class="text-center font-bold">${r.total}</td>
            <td class="text-center ${clase_estado}">${r.total_calificacion}</td>
          </tr>
        `;
      })
      .join('');

    const filas_comentarios = lista
      .map((r, i) => {
        return `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td class="font-bold text-left">${r.nombre_completo}</td>
            <td class="text-left">${r.comentario_academico || '-'}</td>
            <td class="text-left">${r.comentario_iglesia || '-'}</td>
          </tr>
        `;
      })
      .join('');

    const filas_rangos = RANGOS_APROBACION_OFICIALES
      .map((rg) => {
        return `
          <tr>
            <td class="font-bold text-left">${rg.calificacion}</td>
            <td class="text-center font-bold">${rg.rango}</td>
          </tr>
        `;
      })
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8">
          <title>Consolidado Evaluación Semestral BUMAND</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            body {
              font-family: 'Segoe UI', Arial, sans-serif;
              margin: 0;
              padding: 0;
              color: #1e293b;
              font-size: 7.5px;
              line-height: 1.2;
            }
            .header {
              text-align: center;
              margin-bottom: 6px;
            }
            .header h1 {
              margin: 0;
              font-size: 13px;
              color: #24546a;
              text-transform: uppercase;
              letter-spacing: 0.4px;
            }
            .header p {
              margin: 2px 0 0 0;
              font-size: 8.5px;
              color: #64748b;
              font-weight: 600;
            }
            table.data-table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              margin-bottom: 8px;
            }
            table.data-table th, table.data-table td {
              border: 1px solid #cbd5dc;
              padding: 2.5px 2px;
              word-wrap: break-word;
              word-break: break-word;
              overflow-wrap: break-word;
              font-size: 7.5px;
            }
            table.data-table th {
              background-color: #24546a;
              color: #ffffff;
              font-weight: 700;
              font-size: 6.6px;
              text-align: center;
              text-transform: uppercase;
            }
            table.data-table tr:nth-child(even) {
              background-color: #eff4f6;
            }
            table.data-table tr:nth-child(odd) {
              background-color: #ffffff;
            }
            .text-center { text-align: center; }
            .text-left { text-align: left; }
            .text-right { text-align: right; }
            .font-bold { font-weight: bold; }
            
            .badge-optima {
              color: #0d8050;
              font-weight: bold;
            }
            .badge-condicionada {
              color: #b45309;
              font-weight: bold;
            }
            .badge-reprobo {
              color: #c0392b;
              font-weight: bold;
            }

            .page-break {
              page-break-before: always;
              padding-top: 8px;
            }

            .section-title {
              font-size: 9.5px;
              font-weight: bold;
              color: #24546a;
              border-bottom: 2px solid #24546a;
              padding-bottom: 2px;
              margin-top: 8px;
              margin-bottom: 5px;
              text-transform: uppercase;
            }

            .flex-row {
              display: flex;
              gap: 12px;
              margin-top: 8px;
            }
            .flex-col {
              flex: 1;
            }

            .signatures {
              margin-top: 30px;
              display: flex;
              justify-content: space-around;
            }
            .sign-col {
              width: 220px;
              text-align: center;
              border-top: 1px solid #24546a;
              padding-top: 5px;
              font-size: 8.5px;
            }
            .footer-note {
              margin-top: 12px;
              font-size: 7.5px;
              color: #94a3b8;
              text-align: center;
            }
          </style>
        </head>
        <body>
          <!-- PÁGINA 1: CONSOLIDADO DE 14 COLUMNAS -->
          <div class="header">
            <h1>Programa de Becas BUMAND</h1>
            <p>Consolidado General de Evaluación Semestral — Gestión II-2025</p>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 3%;">N°</th>
                <th style="width: 16%;">Nombre Completo</th>
                <th style="width: 7%;">C.I.</th>
                <th style="width: 10%;">Universidad</th>
                <th style="width: 11%;">Carrera</th>
                <th style="width: 6%;">Modalidad</th>
                <th style="width: 5%;">Prom.</th>
                <th style="width: 5.5%;">Acad. (20p)</th>
                <th style="width: 5.5%;">Iglesia (20p)</th>
                <th style="width: 5.5%;">Prácticas (20p)</th>
                <th style="width: 5.5%;">Líderes (20p)</th>
                <th style="width: 5.5%;">Socioec. (20p)</th>
                <th style="width: 5.5%;">Total (100p)</th>
                <th style="width: 9%;">Calificación</th>
              </tr>
            </thead>
            <tbody>
              ${filas_principales}
            </tbody>
          </table>

          <!-- PÁGINA 2: COMENTARIOS CUALITATIVOS, RANGOS Y FIRMAS -->
          <div class="page-break">
            <div class="header">
              <h1>Programa de Becas BUMAND</h1>
              <p>Observaciones Cualitativas y Criterios Oficiales de Evaluación — Gestión II-2025</p>
            </div>

            <div class="section-title">Detalle de Comentarios Cualitativos por Becario</div>
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 4%;">N°</th>
                  <th style="width: 22%;">Becario</th>
                  <th style="width: 37%;">Comentario Académico</th>
                  <th style="width: 37%;">Comentario Iglesia / Mentoría</th>
                </tr>
              </thead>
              <tbody>
                ${filas_comentarios}
              </tbody>
            </table>

            <div class="flex-row">
              <div class="flex-col">
                <div class="section-title">Rangos Oficiales de Calificación</div>
                <table class="data-table">
                  <thead>
                    <tr>
                      <th style="width: 70%;">Calificación Oficial</th>
                      <th style="width: 30%;">Rango</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filas_rangos}
                  </tbody>
                </table>
              </div>

              <div class="flex-col">
                <div class="section-title">Ponderación de Módulos (20 pts c/u — Total 100 pts)</div>
                <table class="data-table">
                  <thead>
                    <tr>
                      <th style="width: 75%;">Módulo de Evaluación</th>
                      <th style="width: 25%;">Puntaje Máx.</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td>1. Rendimiento Académico Universitario</td><td class="text-center font-bold">20 pts</td></tr>
                    <tr><td>2. Liderazgo e Involucramiento en la Iglesia Local</td><td class="text-center font-bold">20 pts</td></tr>
                    <tr><td>3. Prácticas Preprofesionales e Impacto Comunitario</td><td class="text-center font-bold">20 pts</td></tr>
                    <tr><td>4. Escuela de Líderes / Formación CETI</td><td class="text-center font-bold">20 pts</td></tr>
                    <tr><td>5. Condición Socioeconómica y Bienestar Estudiantil</td><td class="text-center font-bold">20 pts</td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div style="margin-top: 14px; padding: 6px 10px; background-color: #eff4f6; border: 1px solid #cbd5dc; border-radius: 4px; font-size: 8px;">
              <strong>Revisado / Aprobado en sistema por:</strong> Mentor(a) de Evaluaciones (Coordinación Académica BUMAND) · Dirección Ejecutiva (Programa de Becas BUMAND) · Fecha y Hora de emisión: ${formatearFechaHoraBolivia()}
            </div>

            <div class="footer-note">
              Documento oficial generado por el Sistema BUMAND el ${formatearFechaBolivia()} a las ${formatearHoraBolivia()}.
            </div>
          </div>
        </body>
      </html>
    `;
  }

  async generarReporteEvaluacionSemestralPdf(
    registros?: RegistroConsolidadoSemestral[],
  ): Promise<Buffer> {
    const html = this.generarReporteEvaluacionSemestralHtml(registros);
    return this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
  }

  async generarCorteAsistenciaPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
    tipo?: string;
    supervisor_id?: number;
  }): Promise<Buffer> {
    const fecha_actual = new Date();
    let inicio_str = opciones.fecha_inicio;
    let fin_str = opciones.fecha_fin;

    if (!inicio_str || !fin_str) {
      const bo = obtenerFechaHoraBolivia(fecha_actual);
      const dif_lunes = bo.dia_semana === 0 ? -6 : 1 - bo.dia_semana;
      const lunes = new Date(Date.UTC(bo.anio, bo.mes - 1, bo.dia + dif_lunes, 12, 0, 0));
      const domingo = new Date(Date.UTC(bo.anio, bo.mes - 1, bo.dia + dif_lunes + 6, 12, 0, 0));
      inicio_str = inicio_str || lunes.toISOString().split('T')[0];
      fin_str = fin_str || domingo.toISOString().split('T')[0];
    }

    let registros: RegistroAsistencia[] = [];
    if (this.registro_asistencia_repo) {
      const qb = this.registro_asistencia_repo
        .createQueryBuilder('asistencia')
        .leftJoinAndSelect('asistencia.becario', 'becario')
        .leftJoinAndSelect('becario.usuario', 'usuario')
        .where('asistencia.fecha >= :inicio', { inicio: inicio_str })
        .andWhere('asistencia.fecha <= :fin', { fin: fin_str });

      if (opciones.tipo && opciones.tipo !== 'todas') {
        qb.andWhere('asistencia.tipo = :tipo', { tipo: opciones.tipo });
      }

      if (opciones.supervisor_id) {
        qb.andWhere('becario.supervisor_id = :supId', { supId: opciones.supervisor_id });
      }

      qb.orderBy('asistencia.fecha', 'DESC').addOrderBy('asistencia.hora_ingreso', 'ASC');
      registros = await qb.getMany();
    }

    // Si la base de datos aún no tiene registros en esa ventana, obtenemos la nómina oficial institucional
    let items_render = registros.map((r, idx) => {
      const nombre = r.becario?.usuario?.nombre || `Becario #${r.becario_id}`;
      const ci = r.becario?.ci || '—';
      const carrera = r.becario?.carrera || 'Carrera Universitaria';
      const sede = r.bloque || (r.lugar_practica_id ? `Sede #${r.lugar_practica_id}` : 'Oficina Central');
      const tipo_str =
        r.tipo === TipoAsistencia.PRACTICAS
          ? 'Prácticas'
          : r.tipo === TipoAsistencia.ESCUELA_LIDERES
          ? 'Escuela de Líderes'
          : 'Acciones de Servicio';
      const previsto =
        r.tipo === TipoAsistencia.ESCUELA_LIDERES
          ? '14:30'
          : r.hora_prevista || '08:00';
      const real = r.hora_ingreso || '08:00:00';
      const retraso_m = r.minutos_retraso || 0;
      const segs =
        r.tipo === TipoAsistencia.ESCUELA_LIDERES
          ? 0
          : r.hora_ingreso && r.hora_salida
          ? calcularSegundosEntreHoras(r.hora_ingreso, r.hora_salida) ||
            Math.round(Number(r.horas_trabajadas || 0) * 3600)
          : r.horas_trabajadas !== null && r.horas_trabajadas !== undefined
          ? Math.round(Number(r.horas_trabajadas) * 3600)
          : 0;
      const horas = Number((segs / 3600).toFixed(2));
      const horas_hms =
        r.tipo !== TipoAsistencia.ESCUELA_LIDERES && !r.hora_salida && segs === 0
          ? 'En curso'
          : formatearSegundosAHhmmss(segs);
      const estado =
        retraso_m > 0
          ? `Tardanza (+${retraso_m}m)`
          : r.dentro_de_radio
          ? 'Conforme (GPS)'
          : 'Conforme';

      return {
        numero: idx + 1,
        nombre,
        ci,
        carrera,
        sede,
        tipo: tipo_str,
        fecha: extraerFechaIsoSinDesfase(r.fecha) || inicio_str,
        previsto,
        real,
        retraso_m,
        horas,
        segs,
        horas_hms,
        estado,
      };
    });

    const total_registros = items_render.length;
    const con_retraso = items_render.filter((i) => i.retraso_m > 0);
    const puntuales = total_registros - con_retraso.length;
    const pct_puntualidad = total_registros > 0 ? ((puntuales / total_registros) * 100).toFixed(1) : '0.0';
    const promedio_demora =
      con_retraso.length > 0
        ? Math.round(con_retraso.reduce((acc, i) => acc + i.retraso_m, 0) / con_retraso.length)
        : 0;
    const total_horas_hms = formatearSegundosAHhmmss(
      items_render.reduce((acc, i) => acc + i.segs, 0),
    );

    const tipo_filtro_nombre =
      opciones.tipo === 'practicas'
        ? 'Prácticas Preprofesionales'
        : opciones.tipo === 'escuela_lideres'
        ? 'Escuela de Líderes (Viernes)'
        : opciones.tipo === 'acciones_servicio'
        ? 'Acciones de Servicio Solidario'
        : 'Todas las Actividades';

    const filas_html = items_render
      .map(
        (item) => `
        <tr style="background-color: ${item.retraso_m > 0 ? '#FEF3C7' : '#FFFFFF'};">
          <td style="text-align: center; font-weight: bold; font-family: monospace;">${item.numero}</td>
          <td>
            <strong>${item.nombre}</strong><br/>
            <small style="color: #64748B; font-family: monospace;">CI: ${item.ci} · ${item.sede}</small>
          </td>
          <td style="text-align: center; font-family: monospace;">${item.fecha}</td>
          <td style="text-align: center; font-family: monospace; color: #64748B;">${item.previsto}</td>
          <td style="text-align: center; font-family: monospace;"><strong>${item.real}</strong></td>
          <td style="text-align: center; font-family: monospace;">${item.horas_hms}</td>
          <td style="text-align: center; font-family: monospace; font-weight: bold; color: ${item.retraso_m > 0 ? '#B45309' : '#059669'};">
            ${item.retraso_m > 0 ? `+${item.retraso_m} min` : '0 min'}
          </td>
          <td style="text-align: center;">
            <span class="badge ${item.retraso_m > 0 ? 'badge-alerta' : 'badge-exito'}">${item.estado}</span>
          </td>
        </tr>
      `,
      )
      .join('');

    const html = `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Corte Oficial de Asistencia - BUMAND</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #1E293B;
              margin: 0;
              padding: 0;
              font-size: 8.5px;
            }
            .header-table {
              width: 100%;
              border-collapse: collapse;
              border-bottom: 2px solid #063A6B;
              padding-bottom: 5px;
              margin-bottom: 8px;
            }
            .header-title {
              font-size: 13px;
              font-weight: 800;
              color: #063A6B;
              letter-spacing: 0.4px;
              text-transform: uppercase;
            }
            .header-subtitle {
              font-size: 8.5px;
              color: #5B6D77;
              font-weight: 600;
            }
            .meta-box {
              background: #F8FAFC;
              border: 1px solid #E2E8F0;
              border-radius: 6px;
              padding: 5px 10px;
              margin-bottom: 8px;
              display: flex;
              justify-content: space-between;
              flex-wrap: wrap;
              gap: 4px;
              font-size: 8px;
            }
            .meta-item {
              display: inline-block;
              margin-right: 12px;
            }
            .meta-label {
              color: #64748B;
              font-weight: bold;
              text-transform: uppercase;
              font-size: 7.5px;
            }
            .meta-val {
              color: #063A6B;
              font-weight: 800;
            }
            .kpi-row {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-bottom: 8px;
            }
            .kpi-col {
              display: table-cell;
              padding: 0 2.5px;
            }
            .kpi-card {
              border: 1px solid #CBD5E1;
              border-radius: 5px;
              padding: 4px 5px;
              background: #FFFFFF;
              text-align: center;
            }
            .kpi-title {
              font-size: 6.8px;
              font-weight: bold;
              text-transform: uppercase;
              color: #64748B;
              margin-bottom: 1px;
            }
            .kpi-value {
              font-size: 11px;
              font-weight: 900;
              color: #063A6B;
            }
            .tabla-datos {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              font-size: 7.8px;
            }
            .tabla-datos th {
              background-color: #063A6B;
              color: #FFFFFF;
              padding: 4px 3px;
              text-transform: uppercase;
              font-size: 7px;
              letter-spacing: 0.2px;
              border: 1px solid #063A6B;
              word-break: break-word;
            }
            .tabla-datos td {
              padding: 3px 3.5px;
              border: 1px solid #E2E8F0;
              word-break: break-word;
              overflow-wrap: break-word;
              vertical-align: middle;
            }
            .badge {
              display: inline-block;
              padding: 1.5px 4px;
              border-radius: 4px;
              font-size: 7px;
              font-weight: 700;
            }
            .badge-tipo {
              background: #E0F2FE;
              color: #0369A1;
              border: 1px solid #BAE6FD;
            }
            .badge-alerta {
              background: #FEF3C7;
              color: #92400E;
              border: 1px solid #FDE68A;
            }
            .badge-exito {
              background: #D1FAE5;
              color: #065F46;
              border: 1px solid #A7F3D0;
            }
            .firmas-row {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-top: 48px;
              page-break-inside: avoid;
            }
            .firma-col {
              display: table-cell;
              text-align: center;
              padding: 0 15px;
            }
            .firma-linea {
              border-top: 1px solid #475569;
              padding-top: 4px;
              font-weight: bold;
              font-size: 8.5px;
              color: #1E293B;
            }
            .firma-cargo {
              font-size: 7.5px;
              color: #64748B;
            }
            .footer-nota {
              font-size: 7.5px;
              color: #94A3B8;
              text-align: right;
              margin-top: 10px;
              border-top: 1px solid #E2E8F0;
              padding-top: 4px;
            }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">Diaconía FRIF-IFD · Programa BUMAND</div>
                <div class="header-subtitle">Acta Oficial de Auditoría y Corte Semanal de Asistencia y Puntualidad</div>
              </td>
              <td style="text-align: right;">
                <span style="background: #063A6B; color: #F8C766; font-size: 9px; font-weight: bold; padding: 4px 8px; border-radius: 4px; font-family: monospace;">
                  CORTE OFICIAL
                </span>
              </td>
            </tr>
          </table>

          <div class="meta-box">
            <div>
              <span class="meta-item"><span class="meta-label">Ventana de Auditoría:</span> <span class="meta-val">${inicio_str} al ${fin_str}</span></span>
              <span class="meta-item"><span class="meta-label">Segmentación:</span> <span class="meta-val">${tipo_filtro_nombre}</span></span>
            </div>
            <div>
              <span class="meta-label">Fecha de Emisión:</span> <span class="meta-val">${formatearFechaHoraBolivia(fecha_actual)}</span>
            </div>
          </div>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Registros Evaluados</div>
                <div class="kpi-value">${total_registros}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #A7F3D0; background: #ECFDF5;">
                <div class="kpi-title" style="color: #065F46;">Puntualidad Global</div>
                <div class="kpi-value" style="color: #065F46;">${pct_puntualidad}%</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FDE68A; background: #FFFBEB;">
                <div class="kpi-title" style="color: #92400E;">Incidencias de Retraso</div>
                <div class="kpi-value" style="color: #B45309;">${con_retraso.length}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Demora Promedio</div>
                <div class="kpi-value">${promedio_demora} min</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Horas Acreditadas</div>
                <div class="kpi-value">${total_horas_hms}</div>
              </div>
            </div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 4%;">#</th>
                <th style="width: 28%;">Becario / Carnet</th>
                <th style="width: 11%;">Fecha</th>
                <th style="width: 9%;">Hora Prog.</th>
                <th style="width: 10%;">Hora GPS</th>
                <th style="width: 10%;">Horas</th>
                <th style="width: 10%;">Retraso</th>
                <th style="width: 18%;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
          </table>

          <div class="meta-box" style="margin-top: 14px;">
            <div>
              <strong>Revisado / Aprobado en sistema por:</strong> Lic. Coordinación Nacional BUMAND · Mentor de Práctica Institucional · Auditoría y Control de Asistencia (Diaconía FRIF-IFD)
            </div>
            <div>
              <strong>Fecha y Hora de emisión:</strong> ${formatearFechaHoraBolivia(fecha_actual)}
            </div>
          </div>

          <div class="footer-nota">
            Acta oficial generada por el Sistema BUMAND (v2.0) · Verificación de geocercas WGS84 y tolerancia horaria institucional.
          </div>
        </body>
      </html>
    `;

    const datos_nativo_corte: DatosPdfCorteAsistencia = {
      ventana_texto: `${inicio_str} al ${fin_str}`,
      segmentacion: tipo_filtro_nombre,
      fecha_emision: formatearFechaHoraBolivia(fecha_actual),
      total_registros,
      pct_puntualidad,
      incidencias_retraso: con_retraso.length,
      promedio_demora,
      total_horas_hms,
      filas: items_render.map((item) => ({
        numero: item.numero,
        nombre: item.nombre,
        ci: item.ci,
        sede: item.sede,
        fecha: item.fecha || '',
        previsto: item.previsto,
        real: item.real,
        horas_hms: item.horas_hms,
        retraso_texto: item.retraso_m > 0 ? `+${item.retraso_m} min` : '0 min',
        estado: item.estado,
      })),
    };

    return this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
      },
      () => generarPdfCorteAsistenciaNativo(datos_nativo_corte),
    );
  }

  /**
   * Parsea un mes en texto o formato YYYY-MM a fechas de inicio, fin y nombre legible
   */
  parsearMes(mes?: string): {
    anio: number;
    mes_num: number;
    fecha_inicio: string;
    fecha_fin: string;
    mes_nombre: string;
  } {
    const periodo_actual = obtenerPeriodoActualBolivia();
    const [anio_actual_str, mes_actual_str] = periodo_actual.split('-');
    let anio = parseInt(anio_actual_str, 10) || obtenerFechaHoraBolivia().anio;
    let mes_num = parseInt(mes_actual_str, 10) || obtenerFechaHoraBolivia().mes;

    if (mes) {
      const match_iso = mes.trim().match(/^(\d{4})-(\d{1,2})$/);
      if (match_iso) {
        anio = parseInt(match_iso[1], 10);
        mes_num = parseInt(match_iso[2], 10);
      } else {
        const meses_nombres = [
          'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
          'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
        ];
        const mes_lower = mes.toLowerCase();
        for (let i = 0; i < meses_nombres.length; i++) {
          if (mes_lower.includes(meses_nombres[i])) {
            mes_num = i + 1;
            break;
          }
        }
        const match_anio = mes.match(/\b(20\d{2})\b/);
        if (match_anio) {
          anio = parseInt(match_anio[1], 10);
        }
      }
    }

    const { fecha_inicio, fecha_fin } = obtenerRangoMesBolivia(anio, mes_num);
    const mes_nombre = `${MESES_ESPANOL[mes_num - 1]} ${anio}`;

    return { anio, mes_num, fecha_inicio, fecha_fin, mes_nombre };
  }

  /**
   * Genera el expediente oficial de recorridos y liquidación de pasajes mensual de un solo estudiante en PDF con Puppeteer
   */
  async generarExpedienteRecorridosEstudiantePdf(opciones: {
    becario_id: number;
    mes?: string;
    solicitud_id?: number;
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string; nombre_estudiante: string; mes_nombre: string }> {
    const parseado = this.parsearMes(opciones.mes);
    const { anio, mes_num } = parseado;
    const fecha_inicio = opciones.fecha_inicio || parseado.fecha_inicio;
    const fecha_fin = opciones.fecha_fin || parseado.fecha_fin;
    const mes_nombre = opciones.fecha_inicio && opciones.fecha_fin
      ? `${opciones.fecha_inicio} al ${opciones.fecha_fin}`
      : parseado.mes_nombre;

    let becario: Becario | null = null;
    if (this.becario_repo) {
      becario = await this.becario_repo.findOne({
        where: [{ id: opciones.becario_id }, { usuario_id: opciones.becario_id }],
        relations: { usuario: true, supervisor: true, lugar_practica: true, iglesia: true },
      });
      if (!becario) {
        becario = null;
      }
    }

    // Extracción de datos del estudiante
    const nombre_estudiante =
      becario?.usuario?.nombre || becario?.nombre || `Estudiante BUMAND #${opciones.becario_id}`;
    const ci_estudiante = becario?.ci || 'S/N';
    const carrera_estudiante = becario?.carrera || 'Sin especificar';
    const universidad_estudiante = becario?.universidad || 'Sin especificar';
    const sede_estudiante =
      becario?.lugar_practica?.nombre || becario?.ubicacion || 'Oficina Central Bloque A';
    const supervisor_nombre =
      becario?.supervisor?.nombre?.trim() || 'Mentor Asignado';
    const variantes_periodo = construirVariantesPeriodo(anio, mes_num);
    const becario_id_objetivo = becario ? becario.id : opciones.becario_id;

    let recorridos_db: Recorrido[] = [];
    let solicitud_db: SolicitudPasajes | null = null;

    if (this.solicitud_pasajes_repo && opciones.solicitud_id) {
      solicitud_db = await this.solicitud_pasajes_repo.findOne({
        where: { id: opciones.solicitud_id },
        relations: { recorridos: true },
      });
      if (solicitud_db && solicitud_db.recorridos) {
        recorridos_db = solicitud_db.recorridos;
      }
    }

    if (recorridos_db.length === 0 && this.recorrido_repo) {
      const qb = this.recorrido_repo
        .createQueryBuilder('recorrido')
        .leftJoinAndSelect('recorrido.solicitud', 'solicitud')
        .where(
          becario
            ? 'solicitud.becario_id = :bId'
            : '(solicitud.becario_id = :bId OR solicitud.becario_id = :uId)',
          {
            bId: becario_id_objetivo,
            uId: becario?.usuario_id || opciones.becario_id,
          },
        )
        .andWhere(
          "COALESCE(LOWER(CAST(solicitud.estado AS TEXT)), '') <> :estadoRechazado",
          { estadoRechazado: EstadoSolicitud.RECHAZADO },
        )
        .orderBy('recorrido.fecha', 'ASC')
        .addOrderBy('recorrido.id', 'ASC');

      qb.andWhere(
        "((recorrido.fecha >= :inicio AND recorrido.fecha <= :fin) OR LOWER(TRIM(COALESCE(solicitud.periodo, ''))) IN (:...periodos))",
        {
          inicio: fecha_inicio,
          fin: fecha_fin,
          periodos: Array.from(variantes_periodo),
        },
      );

      recorridos_db = await qb.getMany();
    }

    if (
      recorridos_db.length === 0 &&
      this.solicitud_pasajes_repo &&
      typeof this.solicitud_pasajes_repo.find === 'function'
    ) {
      const solicitudes_becario = await this.solicitud_pasajes_repo.find({
        where: { becario_id: becario_id_objetivo },
        relations: { recorridos: true },
        order: { created_at: 'DESC' },
      });

      const filtrados_por_solicitud: Recorrido[] = [];
      for (const sol of solicitudes_becario || []) {
        const estado_sol = String(sol.estado || '').trim().toLowerCase();
        if (estado_sol === EstadoSolicitud.RECHAZADO) continue;
        const coincide_periodo_sol = variantes_periodo.has(
          normalizarTextoPeriodo(sol.periodo),
        );
        for (const rec of sol.recorridos || []) {
          const fecha_r = extraerFechaIsoSinDesfase(rec.fecha);
          const en_rango = Boolean(
            fecha_r && fecha_r >= fecha_inicio && fecha_r <= fecha_fin,
          );
          if (coincide_periodo_sol || en_rango) {
            filtrados_por_solicitud.push({
              ...rec,
              solicitud: rec.solicitud || sol,
            } as Recorrido);
          }
        }
      }
      recorridos_db = filtrados_por_solicitud;
    }

    const ids_recorridos_vistos = new Set<number>();
    const recorridos_filtrados = recorridos_db.filter((r) => {
      const estado_sol = String(r.solicitud?.estado || '').trim().toLowerCase();
      if (estado_sol === EstadoSolicitud.RECHAZADO) {
        return false;
      }
      const fecha_r = extraerFechaIsoSinDesfase(r.fecha);
      const en_rango = Boolean(
        fecha_r && fecha_r >= fecha_inicio && fecha_r <= fecha_fin,
      );
      const coincide_periodo_sol = Boolean(
        r.solicitud?.periodo &&
          variantes_periodo.has(normalizarTextoPeriodo(r.solicitud.periodo)),
      );
      if (!opciones.solicitud_id && !en_rango && !coincide_periodo_sol) {
        return false;
      }
      if (r.id) {
        if (ids_recorridos_vistos.has(r.id)) return false;
        ids_recorridos_vistos.add(r.id);
      }
      return esActividadReembolsablePasaje(
        r.tipo_actividad || (r as { tipoActividad?: string }).tipoActividad,
      );
    });

    recorridos_filtrados.sort((a, b) => {
      const fa = extraerFechaIsoSinDesfase(a.fecha) || '';
      const fb = extraerFechaIsoSinDesfase(b.fecha) || '';
      if (fa !== fb) return fa.localeCompare(fb);
      return Number(a.id || 0) - Number(b.id || 0);
    });

    const recorridos_reembolsables = recorridos_filtrados;

    const nombres_dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    const items_render = recorridos_reembolsables.map((r, idx) => {
      const fecha_fmt = extraerFechaIsoSinDesfase(r.fecha) || fecha_inicio;
      const [anio_r, mes_r, dia_r] = fecha_fmt.split('-').map(Number);
      const fecha_utc = new Date(Date.UTC(anio_r, mes_r - 1, dia_r, 12, 0, 0));
      const dia_str = nombres_dias[fecha_utc.getUTCDay()];
      const tarifa_num = Number(r.tarifa) || 0;
      const tramo_str =
        r.tramo === Tramo.VUELTA || String(r.tramo).toLowerCase() === 'vuelta' ? 'VUELTA' : 'IDA';
      const calles = String(
        r.calles_declaradas || (r as any).callesDeclaradas || 'RUTA TRONCAL DIRECTA',
      )
        .trim()
        .toUpperCase();
      const medio = String(
        r.medio_transporte || (r as any).medioTransporte || 'MINIBÚS',
      )
        .trim()
        .toUpperCase();
      const actividad = formatearActividadPasajeMayusculas(
        r.tipo_actividad || (r as any).tipoActividad,
      );
      const apoyo = String(
        r.apoyo_realizado || (r as any).apoyoRealizado || 'APOYO ADMINISTRATIVO Y OPERATIVO',
      )
        .trim()
        .toUpperCase();

      return {
        numero: idx + 1,
        fecha: fecha_fmt,
        dia_semana: dia_str,
        tramo: tramo_str,
        origen: String(r.origen || '').trim().toUpperCase(),
        destino: String(r.destino || '').trim().toUpperCase(),
        calles_declaradas: calles,
        medio_transporte: medio,
        tipo_actividad: actividad,
        apoyo_realizado: apoyo,
        tarifa: tarifa_num,
      };
    });

    const total_centavos = items_render.reduce((acc, i) => acc + Math.round(i.tarifa * 100), 0);
    const devolucion_centavos = Math.round((total_centavos * 80) / 100);
    const total_bruto = total_centavos / 100;
    const total_devolucion = devolucion_centavos / 100;
    const total_tramos = items_render.length;
    const tramos_ida = items_render.filter((i) => i.tramo === 'IDA').length;
    const tramos_vuelta = items_render.filter((i) => i.tramo === 'VUELTA').length;
    const dias_unicos = new Set(items_render.map((i) => i.fecha)).size;

    const html = this.generarExpedienteRecorridosEstudianteHtml({
      nombre_estudiante,
      ci_estudiante,
      carrera_estudiante,
      universidad_estudiante,
      sede_estudiante,
      supervisor_nombre,
      mes_nombre,
      items: items_render,
      total_bruto,
      total_devolucion,
      total_tramos,
      tramos_ida,
      tramos_vuelta,
      dias_unicos,
    });

    const fecha_bo_pasajes = obtenerFechaHoraBolivia();
    const datos_nativo_pasajes: DatosPdfExpedientePasajes = {
      nombre_estudiante,
      ci_estudiante,
      carrera_estudiante,
      universidad_estudiante,
      sede_estudiante,
      supervisor_nombre,
      mes_nombre,
      fecha_emision: `${String(fecha_bo_pasajes.dia).padStart(2, '0')}/${String(fecha_bo_pasajes.mes).padStart(2, '0')}/${fecha_bo_pasajes.anio}`,
      items: items_render,
      total_bruto,
      total_devolucion,
      total_tramos,
    };

    const bufer = await this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
      },
      () => generarPdfExpedientePasajesNativo(datos_nativo_pasajes),
    );

    const nombre_estudiante_limpio = nombre_estudiante.replace(/[^a-zA-Z0-9_-]/g, '_');
    const mes_limpio = mes_nombre.replace(/[^a-zA-Z0-9_-]/g, '_');
    const nombre_archivo = `Formulario_Contabilidad_Recorridos_${nombre_estudiante_limpio}_${mes_limpio}.pdf`;

    return {
      bufer,
      nombre_archivo,
      nombre_estudiante,
      mes_nombre,
    };
  }

  /**
   * Genera el HTML institucional para el Expediente de Recorridos Mensual de un Estudiante
   */
  generarExpedienteRecorridosEstudianteHtml(datos: {
    nombre_estudiante: string;
    ci_estudiante: string;
    carrera_estudiante: string;
    universidad_estudiante: string;
    sede_estudiante: string;
    supervisor_nombre: string;
    mes_nombre: string;
    items: Array<{
      numero: number;
      fecha: string;
      dia_semana: string;
      tramo: string;
      origen: string;
      destino: string;
      calles_declaradas: string;
      medio_transporte: string;
      tipo_actividad: string;
      apoyo_realizado: string;
      tarifa: number;
    }>;
    total_bruto: number;
    total_devolucion: number;
    total_tramos: number;
    tramos_ida: number;
    tramos_vuelta: number;
    dias_unicos: number;
  }): string {
    const fecha_actual = new Date();
    const fecha_emision_bo = formatearFechaBolivia(fecha_actual);

    const filas_html = datos.items
      .map((it) => {
        const tramo_norm =
          String(it.tramo || '').trim().toUpperCase() === 'VUELTA' ? 'VUELTA' : 'IDA';
        const medio_norm = String(it.medio_transporte || 'MINIBÚS').trim().toUpperCase();
        const origen_norm = String(it.origen || '').trim().toUpperCase();
        const destino_norm = String(it.destino || '').trim().toUpperCase();
        const calles_norm = String(it.calles_declaradas || '').trim().toUpperCase();
        const actividad_norm = formatearActividadPasajeMayusculas(it.tipo_actividad);
        const apoyo_norm = String(it.apoyo_realizado || '').trim().toUpperCase();

        return `
        <tr>
          <td style="text-align: center; font-weight: bold; font-family: monospace;">${it.numero}</td>
          <td style="text-align: center; font-family: monospace; white-space: nowrap;">
            <strong>${it.fecha}</strong><br/>
            <small style="color: #64748B; font-size: 6.8px;">${it.dia_semana}</small>
          </td>
          <td style="text-align: center;">
            <span class="badge ${tramo_norm === 'IDA' ? 'badge-ida' : 'badge-vuelta'}">${tramo_norm}</span>
          </td>
          <td style="text-align: center;">
            <span class="badge badge-transporte">${medio_norm}</span>
          </td>
          <td>
            <strong>${origen_norm}</strong> <span style="color: #94A3B8;">&rarr;</span> <strong>${destino_norm}</strong><br/>
            <span style="color: #0284C7; font-size: 7.2px; font-weight: 500;">${calles_norm}</span>
          </td>
          <td>
            <span class="badge badge-actividad">${actividad_norm}</span><br/>
            <small style="color: #64748B; font-size: 6.8px;">${apoyo_norm}</small>
          </td>
          <td style="text-align: right; font-family: monospace; font-weight: bold; color: #063A6B; white-space: nowrap;">
            Bs ${it.tarifa.toFixed(2)}
          </td>
        </tr>
      `;
      })
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Expediente Mensual de Recorridos - ${datos.nombre_estudiante}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #1E293B;
              margin: 0;
              padding: 0;
              font-size: 8.5px;
              line-height: 1.25;
            }
            .header-table {
              width: 100%;
              border-collapse: collapse;
              border-bottom: 2px solid #063A6B;
              padding-bottom: 4px;
              margin-bottom: 6px;
            }
            .header-title {
              font-size: 12.5px;
              font-weight: 800;
              color: #063A6B;
              letter-spacing: 0.3px;
              text-transform: uppercase;
            }
            .header-subtitle {
              font-size: 8.5px;
              color: #5B6D77;
              font-weight: 600;
            }
            .meta-box {
              background: #F8FAFC;
              border: 1px solid #E2E8F0;
              border-radius: 5px;
              padding: 5px 10px;
              margin-bottom: 6px;
              display: table;
              width: 100%;
              box-sizing: border-box;
            }
            .meta-col {
              display: table-cell;
              width: 50%;
              vertical-align: top;
            }
            .meta-item {
              margin-bottom: 2px;
              font-size: 8.2px;
            }
            .meta-label {
              color: #64748B;
              font-weight: bold;
              text-transform: uppercase;
              font-size: 7.2px;
              display: inline-block;
              width: 96px;
            }
            .meta-val {
              color: #063A6B;
              font-weight: 700;
            }
            .kpi-row {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-bottom: 6px;
            }
            .kpi-col {
              display: table-cell;
              padding: 0 2.5px;
            }
            .kpi-col:first-child {
              padding-left: 0;
            }
            .kpi-col:last-child {
              padding-right: 0;
            }
            .kpi-card {
              border: 1px solid #CBD5E1;
              border-radius: 5px;
              padding: 4px 5px;
              background: #FFFFFF;
              text-align: center;
            }
            .kpi-title {
              font-size: 6.5px;
              font-weight: bold;
              text-transform: uppercase;
              color: #64748B;
              margin-bottom: 1px;
            }
            .kpi-value {
              font-size: 10.5px;
              font-weight: 900;
              color: #063A6B;
            }
            .tabla-datos {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              font-size: 8px;
            }
            .tabla-datos th {
              background-color: #063A6B;
              color: #FFFFFF;
              padding: 4px 3px;
              text-transform: uppercase;
              font-size: 7.2px;
              letter-spacing: 0.2px;
              border: 1px solid #063A6B;
              word-break: break-word;
            }
            .tabla-datos td {
              padding: 2.5px 3.5px;
              border: 1px solid #E2E8F0;
              vertical-align: middle;
              line-height: 1.18;
              word-break: break-word;
              overflow-wrap: break-word;
            }
            .tabla-datos tr:nth-child(even) {
              background-color: #F8FAFC;
            }
            .tabla-totales {
              background-color: #EFF6FF !important;
              font-weight: bold;
            }
            .badge {
              display: inline-block;
              padding: 1px 4px;
              border-radius: 3px;
              font-size: 6.8px;
              font-weight: 700;
            }
            .badge-ida {
              background: #EFF6FF;
              color: #1D4ED8;
              border: 1px solid #BFDBFE;
              white-space: nowrap;
            }
            .badge-vuelta {
              background: #FDF2F8;
              color: #BE185D;
              border: 1px solid #FBCFE8;
              white-space: nowrap;
            }
            .badge-transporte {
              background: #F1F5F9;
              color: #334155;
              border: 1px solid #CBD5E1;
            }
            .badge-actividad {
              background: #E0F2FE;
              color: #0369A1;
              border: 1px solid #BAE6FD;
            }
            .declaracion-jurada {
              background: #FFFBEB;
              border: 1px solid #FDE68A;
              border-radius: 5px;
              padding: 5px 9px;
              margin-top: 6px;
              margin-bottom: 6px;
              font-size: 7.5px;
              color: #92400E;
              line-height: 1.28;
              page-break-inside: avoid;
            }
            .firmas-row {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-top: 48px;
              page-break-inside: avoid;
            }
            .firma-col {
              display: table-cell;
              text-align: center;
              padding: 0 28px;
            }
            .firma-linea {
              border-top: 1px solid #475569;
              padding-top: 4px;
              font-weight: 700;
              font-size: 8.5px;
              color: #1E293B;
            }
            .footer-nota {
              font-size: 7px;
              color: #94A3B8;
              text-align: right;
              margin-top: 8px;
              border-top: 1px solid #E2E8F0;
              padding-top: 3px;
            }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">FORMULARIO PARA CONTABILIDAD — PROGRAMA BUMAND</div>
                <div class="header-subtitle">Diaconía FRIF-IFD · Expediente Mensual de Recorridos y Liquidación de Pasajes (80%)</div>
              </td>
              <td style="text-align: right; vertical-align: middle; white-space: nowrap;">
                <span style="background: #063A6B; color: #F8C766; font-size: 8.2px; font-weight: bold; padding: 3px 7px; border-radius: 4px; font-family: monospace;">
                  MES: ${datos.mes_nombre.toUpperCase()}
                </span>
                <div style="margin-top: 3px; font-size: 7.5px; color: #475569;">
                  <strong>Fecha de emisión:</strong> ${fecha_emision_bo}
                </div>
              </td>
            </tr>
          </table>

          <div class="meta-box">
            <div class="meta-col">
              <div class="meta-item"><span class="meta-label">Estudiante Becario:</span> <span class="meta-val">${datos.nombre_estudiante}</span></div>
              <div class="meta-item"><span class="meta-label">Cédula de Identidad:</span> <span class="meta-val font-mono">${datos.ci_estudiante}</span></div>
              <div class="meta-item"><span class="meta-label">Carrera / Univ.:</span> <span class="meta-val">${datos.carrera_estudiante} (${datos.universidad_estudiante})</span></div>
            </div>
            <div class="meta-col">
              <div class="meta-item"><span class="meta-label">Sede de Prácticas:</span> <span class="meta-val">${datos.sede_estudiante}</span></div>
              <div class="meta-item"><span class="meta-label">Mentor Asignado:</span> <span class="meta-val">${datos.supervisor_nombre}</span></div>
              <div class="meta-item"><span class="meta-label">Periodo Contable:</span> <span class="meta-val">${datos.mes_nombre}</span></div>
            </div>
          </div>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Tramos</div>
                <div class="kpi-value">${datos.total_tramos}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Días Activos</div>
                <div class="kpi-value">${datos.dias_unicos}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Desglose</div>
                <div class="kpi-value" style="font-size: 9px;">${datos.tramos_ida} IDA · ${datos.tramos_vuelta} VUELTA</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Gasto Declarado</div>
                <div class="kpi-value" style="color: #475569;">Bs ${datos.total_bruto.toFixed(2)}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FDE68A; background: #FFFBEB;">
                <div class="kpi-title" style="color: #92400E;">Devolución 80%</div>
                <div class="kpi-value" style="color: #B45309;">Bs ${datos.total_devolucion.toFixed(2)}</div>
              </div>
            </div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 22px;">N°</th>
                <th style="width: 60px;">Fecha</th>
                <th style="width: 42px;">Tramo</th>
                <th style="width: 66px;">Transporte</th>
                <th>Ruta (Origen &rarr; Destino) y Calles Declaradas</th>
                <th style="width: 112px;">Actividad / Apoyo</th>
                <th style="width: 52px; text-align: right;">Tarifa</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr class="tabla-totales">
                <td colspan="6" style="text-align: right; padding: 4px 8px; font-size: 8.2px;">
                  <strong>TOTAL GASTO DECLARADO: Bs ${datos.total_bruto.toFixed(2)} &nbsp;|&nbsp; MONTO REEMBOLSO OFICIAL BUMAND (80%):</strong>
                </td>
                <td style="text-align: right; font-family: monospace; font-size: 9.5px; font-weight: 900; color: #B45309; padding: 4px 5px; white-space: nowrap;">
                  Bs ${datos.total_devolucion.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>

          <div class="declaracion-jurada">
            <strong>Declaración Jurada y Certificación Institucional:</strong> El suscrito estudiante becario declara bajo fe de juramento que la información de tramos, medios de locomoción, tarifas y calles consignada en el presente expediente corresponde fehacientemente a los desplazamientos efectuados para el cumplimiento estricto de sus actividades y servicio institucional.
          </div>

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Firma del Estudiante</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Firma y sello del Mentor</div>
            </div>
          </div>

          <div class="footer-nota">
            Expediente oficial generado por el Sistema BUMAND · Fecha: ${fecha_emision_bo}
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el kárdex oficial de asistencia y puntualidad mensual de un solo estudiante en PDF con Puppeteer
   */
  async generarAsistenciaMensualEstudiantePdf(opciones: {
    becario_id: number;
    mes?: string;
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string; nombre_estudiante: string; mes_nombre: string }> {
    const parseado = this.parsearMes(opciones.mes);
    const { anio, mes_num } = parseado;
    const fecha_inicio = opciones.fecha_inicio || parseado.fecha_inicio;
    const fecha_fin = opciones.fecha_fin || parseado.fecha_fin;
    const mes_nombre = opciones.fecha_inicio && opciones.fecha_fin
      ? `${opciones.fecha_inicio} al ${opciones.fecha_fin}`
      : parseado.mes_nombre;

    let becario: Becario | null = null;
    if (this.becario_repo) {
      becario = await this.becario_repo.findOne({
        where: [{ id: opciones.becario_id }, { usuario_id: opciones.becario_id }],
        relations: {
          usuario: true,
          supervisor: true,
          lugar_practica: true,
          iglesia: true,
          horarios_apoyo: true,
        },
      });
    }

    const nombre_estudiante =
      becario?.usuario?.nombre || becario?.nombre || `Estudiante BUMAND #${opciones.becario_id}`;
    const ci_estudiante = becario?.ci || 'S/N';
    const carrera_estudiante = becario?.carrera || 'Sin especificar';
    const universidad_estudiante = becario?.universidad || 'Sin especificar';
    const sede_estudiante =
      becario?.lugar_practica?.nombre || becario?.ubicacion || 'Oficina Central Bloque A';
    const supervisor_nombre =
      becario?.supervisor?.nombre?.trim() || 'Mentor / Supervisor Asignado';
    const horario_practica = formatearHorarioPracticaBecario(
      becario?.horario_semanal,
      becario?.horarios_apoyo,
    );

    let asistencias_db: RegistroAsistencia[] = [];
    if (this.registro_asistencia_repo) {
      const qb = this.registro_asistencia_repo
        .createQueryBuilder('asistencia')
        .leftJoinAndSelect('asistencia.becario', 'becario')
        .where(
          becario
            ? 'asistencia.becario_id = :bId'
            : '(asistencia.becario_id = :bId OR becario.usuario_id = :uId)',
          {
            bId: becario ? becario.id : opciones.becario_id,
            uId: becario?.usuario_id || opciones.becario_id,
          },
        )
        .andWhere('asistencia.fecha >= :inicio AND asistencia.fecha <= :fin', {
          inicio: fecha_inicio,
          fin: fecha_fin,
        })
        .andWhere('asistencia.tipo = :tipoPracticas', {
          tipoPracticas: TipoAsistencia.PRACTICAS,
        })
        .orderBy('asistencia.fecha', 'ASC')
        .addOrderBy('asistencia.hora_ingreso', 'ASC')
        .addOrderBy('asistencia.id', 'ASC');

      const asistencias_practicas = (await qb.getMany()).filter((a) =>
        esRegistroAsistenciaPracticas(a.tipo),
      );
      asistencias_db = deduplicarRegistrosAsistencia(asistencias_practicas);
    }

    const nombres_dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    const items_render = asistencias_db.map((a, idx) => {
      const fecha_fmt = extraerFechaIsoSinDesfase(a.fecha) || fecha_inicio;
      const [anio_a, mes_a, dia_a] = fecha_fmt.split('-').map(Number);
      const fecha_utc = new Date(Date.UTC(anio_a, mes_a - 1, dia_a, 12, 0, 0));
      const dia_str = nombres_dias[fecha_utc.getUTCDay()];
      const tipo_str =
        a.tipo === TipoAsistencia.PRACTICAS
          ? 'Prácticas'
          : a.tipo === TipoAsistencia.ESCUELA_LIDERES
          ? 'Escuela de Líderes'
          : 'Acciones de Servicio';
      const previsto =
        a.hora_prevista || (a.tipo === TipoAsistencia.ESCUELA_LIDERES ? '14:30:00' : '—');
      const ingreso_limpio = String(a.hora_ingreso || '').trim();
      const salida_limpia = String(a.hora_salida || '').trim();
      const ingreso = ingreso_limpio || '—';
      const salida = salida_limpia || '—';
      const retraso_m = a.minutos_retraso || 0;
      const segundos_item = calcularSegundosAsistenciaExactos(a);
      const horas = Number((segundos_item / 3600).toFixed(4));
      const horas_hms = formatearSegundosAHhmmss(segundos_item);
      const dist_gps = a.dentro_de_radio ? 'Conforme (<50m)' : 'Fuera Geocerca';
      const estado =
        !salida_limpia && ingreso_limpio && a.tipo !== TipoAsistencia.ESCUELA_LIDERES
          ? 'Sin salida'
          : retraso_m > 0
          ? `Tardanza (+${retraso_m}m)`
          : a.confirmado_organizador
          ? 'Conforme (Confirmado)'
          : 'Puntual Conforme';

      return {
        numero: idx + 1,
        fecha: fecha_fmt,
        dia_semana: dia_str,
        tipo: tipo_str,
        sede: a.bloque || sede_estudiante,
        hora_prevista: previsto,
        hora_ingreso: ingreso,
        hora_salida: salida,
        retraso_m,
        horas,
        segundos_item,
        horas_hms,
        geocerca: dist_gps,
        estado,
        es_retraso: retraso_m > 0,
      };
    });

    const total_dias = items_render.length;
    const total_segundos = items_render.reduce((acc, i) => acc + i.segundos_item, 0);
    const horas_totales = Number((total_segundos / 3600).toFixed(4));
    const horas_totales_hms = formatearSegundosAHhmmss(total_segundos);
    const meta_horas = 36.0;
    const meta_segundos = 36 * 3600;
    const meta_horas_hms = formatearSegundosAHhmmss(meta_segundos);
    const exceso_meta_hms =
      total_segundos > meta_segundos
        ? formatearSegundosAHhmmss(total_segundos - meta_segundos)
        : undefined;
    const pct_avance = Math.round((total_segundos / meta_segundos) * 100);
    const retrasos = items_render.filter((i) => i.es_retraso);
    const asistencias_conformes = total_dias - retrasos.length;
    const pct_puntualidad =
      total_dias > 0 ? ((asistencias_conformes / total_dias) * 100).toFixed(1) : '0.0';
    const minutos_totales_retraso = retrasos.reduce((acc, i) => acc + i.retraso_m, 0);

    const horas_practicas = horas_totales_hms;
    const horas_lideres = '00:00:00';
    const horas_servicio = '00:00:00';

    const html = this.generarAsistenciaMensualEstudianteHtml({
      nombre_estudiante,
      ci_estudiante,
      carrera_estudiante,
      universidad_estudiante,
      sede_estudiante,
      supervisor_nombre,
      horario_practica,
      mes_nombre,
      items: items_render,
      total_dias,
      horas_totales,
      horas_totales_hms,
      meta_horas,
      meta_horas_hms,
      exceso_meta_hms,
      pct_avance,
      asistencias_conformes,
      pct_puntualidad,
      total_retrasos: retrasos.length,
      minutos_totales_retraso,
      horas_practicas,
      horas_lideres,
      horas_servicio,
    });

    const fecha_bo_asist = obtenerFechaHoraBolivia();
    const datos_nativo_asistencia: DatosPdfAsistenciaMensual = {
      nombre_estudiante,
      ci_estudiante,
      carrera_estudiante,
      universidad_estudiante,
      sede_estudiante,
      supervisor_nombre,
      horario_practica,
      mes_nombre,
      fecha_emision: `${String(fecha_bo_asist.dia).padStart(2, '0')}-${String(fecha_bo_asist.mes).padStart(2, '0')}-${fecha_bo_asist.anio}`,
      items: items_render.map((it) => ({
        numero: it.numero,
        fecha: it.fecha,
        tipo: it.tipo,
        hora_ingreso: it.hora_ingreso,
        hora_salida: it.hora_salida,
        horas_hms: it.horas_hms,
        estado: it.estado,
      })),
      horas_totales_hms,
      horas_practicas,
      meta_horas_hms,
      pct_avance,
    };

    const bufer = await this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '12mm', right: '14mm', bottom: '12mm', left: '14mm' },
      },
      () => generarPdfAsistenciaMensualNativo(datos_nativo_asistencia),
    );

    const nombre_estudiante_limpio = nombre_estudiante.replace(/[^a-zA-Z0-9_-]/g, '_');
    const mes_limpio = mes_nombre.replace(/[^a-zA-Z0-9_-]/g, '_');
    const nombre_archivo = `Asistencia_Mensual_${nombre_estudiante_limpio}_${mes_limpio}.pdf`;

    return {
      bufer,
      nombre_archivo,
      nombre_estudiante,
      mes_nombre,
    };
  }

  /**
   * Genera el HTML institucional para el Kárdex de Asistencia Mensual de un Estudiante
   */
  generarAsistenciaMensualEstudianteHtml(datos: {
    nombre_estudiante: string;
    ci_estudiante: string;
    carrera_estudiante: string;
    universidad_estudiante: string;
    sede_estudiante: string;
    supervisor_nombre: string;
    horario_practica?: string;
    mes_nombre: string;
    items: Array<{
      numero: number;
      fecha: string;
      dia_semana: string;
      tipo: string;
      sede: string;
      hora_prevista: string;
      hora_ingreso: string;
      hora_salida: string;
      retraso_m: number;
      horas: number;
      horas_hms?: string;
      geocerca: string;
      estado: string;
      es_retraso: boolean;
    }>;
    total_dias: number;
    horas_totales: number;
    horas_totales_hms?: string;
    meta_horas: number;
    meta_horas_hms?: string;
    exceso_meta_hms?: string;
    pct_avance: number;
    asistencias_conformes: number;
    pct_puntualidad: string;
    total_retrasos: number;
    minutos_totales_retraso: number;
    horas_practicas: string;
    horas_lideres: string;
    horas_servicio: string;
  }): string {
    const fecha_actual = new Date();
    const fecha_bo = obtenerFechaHoraBolivia(fecha_actual);
    const fecha_la_paz = `${String(fecha_bo.dia).padStart(2, '0')}-${String(fecha_bo.mes).padStart(2, '0')}-${fecha_bo.anio}`;
    const fecha_emision_bo = formatearFechaHoraBolivia(fecha_actual);
    const items_practicas = (datos.items || [])
      .filter((it) => !it.tipo || esRegistroAsistenciaPracticas(it.tipo))
      .map((it, idx) => ({ ...it, numero: idx + 1 }));
    const horas_totales_hms =
      datos.horas_totales_hms || formatearHorasDecimalAHhmmss(datos.horas_totales);
    const horas_practicas_hms = datos.horas_practicas?.includes(':')
      ? datos.horas_practicas
      : horas_totales_hms;
    const meta_horas_hms =
      datos.meta_horas_hms || formatearHorasDecimalAHhmmss(datos.meta_horas);
    const horario_practica_texto =
      datos.horario_practica || 'Horario flexible de prácticas (Meta: 9h/sem · 36h/mes)';

    const filas_html =
      items_practicas.length > 0
        ? items_practicas
            .map((it) => {
              const es_sin_salida =
                !it.hora_salida ||
                it.hora_salida === '—' ||
                it.hora_salida.toLowerCase().includes('sin salida');
              const salida_mostrar = es_sin_salida
                ? 'Sin salida'
                : it.hora_salida || '—';
              return `
        <tr style="background-color: ${it.es_retraso ? '#FEFCE8' : '#FFFFFF'};">
          <td style="text-align: center; font-weight: 700; font-family: monospace;">${it.numero}</td>
          <td style="text-align: center; font-family: monospace;">
            <strong>${it.fecha}</strong><br/>
            <small style="color: #64748B;">${it.dia_semana}</small>
          </td>
          <td style="text-align: center; font-family: monospace;">
            <strong>${it.hora_ingreso || '—'}</strong>
          </td>
          <td style="text-align: center; font-family: monospace; color: ${
            es_sin_salida ? '#B45309' : '#0F172A'
          };">
            <strong>${salida_mostrar}</strong>
          </td>
          <td style="text-align: center; font-family: monospace; font-weight: 700; color: #035683;">
            ${it.horas_hms || formatearHorasDecimalAHhmmss(it.horas)}
          </td>
        </tr>
      `;
            })
            .join('')
        : `
        <tr>
          <td colspan="5" style="text-align: center; padding: 14px; color: #64748B;">
            Sin marcaciones de prácticas registradas en el periodo seleccionado.
          </td>
        </tr>
      `;

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Informe Mensual de Asistencia - ${datos.nombre_estudiante}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 12mm 14mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #1A1A1A;
              margin: 0;
              padding: 0;
              font-size: 9.5px;
            }
            .header-table {
              width: 100%;
              border-collapse: collapse;
              border-bottom: 2.5px solid #035683;
              padding-bottom: 8px;
              margin-bottom: 12px;
            }
            .marca-diaconia {
              font-size: 18px;
              font-weight: 900;
              color: #035683;
              letter-spacing: 0.4px;
            }
            .marca-sub {
              font-size: 8.5px;
              color: #007BBE;
              font-weight: 600;
            }
            .titulo-informe {
              text-align: center;
              font-size: 11px;
              font-weight: 800;
              color: #035683;
              text-transform: uppercase;
              margin: 8px 0 12px;
              line-height: 1.35;
            }
            .seccion-datos-titulo {
              font-size: 12px;
              font-weight: 700;
              color: #035683;
              border-bottom: 1.5px solid #CBD5E1;
              padding-bottom: 4px;
              margin-bottom: 8px;
            }
            .datos-personales {
              background: #F8FAFC;
              border: 1px solid #E2E8F0;
              border-radius: 8px;
              padding: 10px 14px;
              margin-bottom: 12px;
            }
            .dato-fila {
              margin-bottom: 4px;
              font-size: 9.5px;
            }
            .dato-etiqueta {
              display: inline-block;
              width: 155px;
              font-weight: 700;
              color: #334155;
            }
            .dato-valor {
              color: #035683;
              font-weight: 700;
            }
            .tabla-datos {
              width: 100%;
              border-collapse: collapse;
              font-size: 9px;
            }
            .tabla-datos th {
              background-color: #035683;
              color: #FFFFFF;
              padding: 7px 6px;
              text-transform: uppercase;
              font-size: 8.2px;
              letter-spacing: 0.3px;
              border: 1px solid #035683;
            }
            .tabla-datos td {
              padding: 6px;
              border: 1px solid #E2E8F0;
              vertical-align: middle;
            }
            .tabla-totales {
              background-color: #EFF6FF !important;
              font-weight: bold;
            }
            .badge {
              display: inline-block;
              padding: 2px 6px;
              border-radius: 999px;
              font-size: 7.5px;
              font-weight: 700;
            }
            .badge-practicas {
              background: #E0F2FE;
              color: #035683;
              border: 1px solid #BAE6FD;
            }
            .badge-lideres {
              background: #FEF3C7;
              color: #92400E;
              border: 1px solid #FDE68A;
            }
            .badge-servicio {
              background: #D1FAE5;
              color: #065F46;
              border: 1px solid #A7F3D0;
            }
            .desglose-actividades {
              margin-top: 10px;
              display: table;
              width: 100%;
              background: #F8FAFC;
              border: 1px solid #E2E8F0;
              border-radius: 8px;
              padding: 6px 10px;
              font-size: 8.5px;
            }
            .desglose-item {
              display: table-cell;
              text-align: center;
              padding: 2px 6px;
            }
            .firmas-row {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-top: 64px;
              page-break-inside: avoid;
            }
            .firma-col {
              display: table-cell;
              text-align: center;
              padding: 0 24px;
            }
            .firma-linea {
              border-top: 1.2px solid #1A1A1A;
              padding-top: 6px;
              font-weight: 700;
              font-size: 9px;
              color: #1A1A1A;
            }
            .footer-nota {
              font-size: 7.5px;
              color: #94A3B8;
              text-align: center;
              margin-top: 16px;
              border-top: 1px solid #E2E8F0;
              padding-top: 6px;
            }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="marca-diaconia">Diaconía FRIF-IFD</div>
                <div class="marca-sub">Institución Financiera de Desarrollo · Programa de Becas</div>
              </td>
              <td style="text-align: right; font-size: 8.5px; color: #334155; font-weight: 700; line-height: 1.4;">
                DIACONÍA<br/>
                BUMAN-D<br/>
                La Paz, ${fecha_la_paz}
              </td>
            </tr>
          </table>

          <div class="titulo-informe">
            INFORME MENSUAL DEL BECARIO UNIVERSITARIO BUMAN-D DEL APOYO AL TRABAJO DE DIACONÍA IFD<br/>
            <span style="font-size: 9px; font-weight: 600; color: #475569;">PERIODO: ${datos.mes_nombre.toUpperCase()}</span>
          </div>

          <div class="seccion-datos-titulo">Datos personales</div>
          <div class="datos-personales">
            <div class="dato-fila"><span class="dato-etiqueta">Nombre:</span> <span class="dato-valor">${datos.nombre_estudiante}</span> <span style="color:#64748B;">(C.I.: ${datos.ci_estudiante})</span></div>
            <div class="dato-fila"><span class="dato-etiqueta">Lugar de apoyo:</span> <span class="dato-valor">${datos.sede_estudiante}</span></div>
            <div class="dato-fila"><span class="dato-etiqueta">Área / Carrera:</span> <span class="dato-valor">${datos.carrera_estudiante}</span> <span style="color:#64748B;">(${datos.universidad_estudiante})</span></div>
            <div class="dato-fila"><span class="dato-etiqueta">Nombre de Encargado(a):</span> <span class="dato-valor">${datos.supervisor_nombre}</span></div>
            <div class="dato-fila"><span class="dato-etiqueta">Horario de Práctica:</span> <span class="dato-valor">${horario_practica_texto}</span></div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 48px;">NRO.</th>
                <th style="width: 120px;">FECHA</th>
                <th style="width: 112px;">HORA INGRESO</th>
                <th style="width: 112px;">HORA SALIDA</th>
                <th style="width: 112px;">TOTAL HORAS</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr class="tabla-totales">
                <td colspan="4" style="text-align: right; padding: 7px 10px; font-size: 9.5px; color: #035683;">
                  <strong>TOTAL HORAS ACUMULADAS</strong>
                </td>
                <td style="text-align: center; font-family: monospace; font-size: 11px; font-weight: 900; color: #035683; padding: 7px 5px;">
                  ${horas_totales_hms}
                </td>
              </tr>
            </tfoot>
          </table>

          <div class="desglose-actividades">
            <div class="desglose-item">
              <span style="color: #64748B;">Total Horas de Prácticas:</span> <strong>${horas_practicas_hms}</strong>
            </div>
            <div class="desglose-item">
              <span style="color: #64748B;">Meta Mensual:</span> <strong>${meta_horas_hms} (${datos.pct_avance}%)</strong>
            </div>
          </div>

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Firma del Estudiante</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Firma y sello del Mentor</div>
            </div>
          </div>

          <div class="footer-nota">
            Informe Mensual de Asistencia BUMAN-D · Horas de prácticas calculadas al segundo desde Hora Ingreso y Hora Salida · Emisión: ${fecha_emision_bo}.
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el HTML oficial de la Planilla de Rendición y Reembolso al 100% de Refrigerios (TAREA-07, TAREA-15)
   */
  generarReporteRefrigerioHtml(refrigerio: Refrigerio): string {
    const fecha_actual = new Date();
    const fecha_refrigerio = refrigerio.fecha ? new Date(refrigerio.fecha) : new Date();
    const fecha_formato = fecha_refrigerio.toLocaleDateString('es-BO', {
      timeZone: ZONA_HORARIA_BOLIVIA,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const modalidad_texto =
      refrigerio.modalidad_preparacion === 'cocina_diaconia'
        ? 'Preparado en Cocina de Diaconía'
        : refrigerio.modalidad_preparacion === 'traido_de_casa'
        ? 'Elaborado en Casa por la Dupla'
        : 'Compra Directa / Listo para Servir';

    const codigo_formulario = `REP-REF-${refrigerio.id.toString().padStart(5, '0')}`;
    const codigo_auditoria = `CONT-REF-${refrigerio.id}-${Date.now().toString().slice(-4)}`;

    const encargado_1 = refrigerio.becario_encargado_1_nombre || refrigerio.becario_nombre || 'Becario 1';
    const encargado_2 = refrigerio.becario_encargado_2_nombre || 'Becario 2';

    const raciones = Number(refrigerio.cantidad_raciones) || 23;
    const costo_total = Number(refrigerio.costo_total_bs) || 0;
    const costo_unitario = Number(refrigerio.costo_unitario_bs) || (raciones > 0 ? Number((costo_total / raciones).toFixed(2)) : 5.0);
    const presupuesto_ref = Number(refrigerio.presupuesto_referencial_bs) || 115.0;
    const porcentaje_dev = Number(refrigerio.porcentaje_devolucion) || 100.0;
    const monto_dev = Number(refrigerio.monto_devolucion_bs) || costo_total;

    const receptor_nombre = refrigerio.becario_receptor_devolucion_nombre || 'Pendiente de Designación';
    const fecha_entrega_dev = refrigerio.fecha_entrega_devolucion
      ? formatearFechaHoraBolivia(new Date(refrigerio.fecha_entrega_devolucion))
      : 'Pendiente de Desembolso';

    const ingredientes = Array.isArray(refrigerio.detalle_ingredientes) && refrigerio.detalle_ingredientes.length > 0
      ? refrigerio.detalle_ingredientes
      : [
          {
            insumo: refrigerio.descripcion || 'Insumos y alimentos para el refrigerio',
            cantidad: `${raciones} raciones`,
            costo_bs: costo_total,
            pagado_por_nombre: encargado_1,
          },
        ];

    const filas_ingredientes_html = ingredientes
      .map((ing, idx) => `
        <tr>
          <td style="text-align: center; font-weight: bold; width: 30px;">${idx + 1}</td>
          <td><strong>${ing.insumo}</strong></td>
          <td style="text-align: center; width: 120px;">${ing.cantidad || 'S/C'}</td>
          <td style="text-align: center; width: 180px; color: #035683;">${ing.pagado_por_nombre || 'Dupla'}</td>
          <td style="text-align: right; width: 90px; font-weight: bold; font-family: monospace;">Bs ${Number(ing.costo_bs).toFixed(2)}</td>
        </tr>
      `)
      .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8">
          <title>Reporte Oficial de Refrigerios - BUMAND</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 12mm 15mm;
            }
            body {
              font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
              color: #1E293B;
              font-size: 10px;
              line-height: 1.4;
              margin: 0;
              padding: 0;
            }
            .header-table {
              width: 100%;
              border-bottom: 2px solid #007BBE;
              padding-bottom: 8px;
              margin-bottom: 12px;
            }
            .header-title {
              font-size: 15px;
              font-weight: 800;
              color: #007BBE;
              text-transform: uppercase;
              letter-spacing: 0.5px;
            }
            .header-subtitle {
              font-size: 10.5px;
              color: #035683;
              font-weight: 600;
              margin-top: 2px;
            }
            .badge-codigo {
              background: #007BBE;
              color: #FFFFFF;
              font-size: 10px;
              font-weight: bold;
              padding: 4px 10px;
              border-radius: 6px;
              font-family: monospace;
              display: inline-block;
            }
            .auditoria-bar {
              background: #F1F5F9;
              border: 1px solid #CBD5E1;
              border-radius: 6px;
              padding: 6px 12px;
              margin-bottom: 14px;
              display: flex;
              justify-content: space-between;
              font-size: 8.5px;
              color: #475569;
            }
            .seccion-card {
              border: 1px solid #E2E8F0;
              border-radius: 8px;
              padding: 10px 14px;
              margin-bottom: 12px;
              background: #FFFFFF;
            }
            .seccion-titulo {
              font-size: 11px;
              font-weight: bold;
              color: #007BBE;
              margin-bottom: 8px;
              text-transform: uppercase;
              border-bottom: 1px solid #E2E8F0;
              padding-bottom: 4px;
            }
            .dupla-grid {
              display: table;
              width: 100%;
              margin-top: 4px;
            }
            .dupla-col {
              display: table-cell;
              width: 50%;
              vertical-align: top;
            }
            .item-label {
              font-size: 8.5px;
              color: #64748B;
              font-weight: 600;
              text-transform: uppercase;
            }
            .item-val {
              font-size: 10.5px;
              font-weight: bold;
              color: #0F172A;
              margin-bottom: 6px;
            }
            .tabla-insumos {
              width: 100%;
              border-collapse: collapse;
              margin-top: 6px;
            }
            .tabla-insumos th {
              background: #F8FAFC;
              color: #334155;
              border: 1px solid #CBD5E1;
              padding: 6px 8px;
              font-size: 8.5px;
              text-transform: uppercase;
              text-align: left;
            }
            .tabla-insumos td {
              border: 1px solid #E2E8F0;
              padding: 6px 8px;
              font-size: 9px;
            }
            .devolucion-box {
              background: #ECFEFF;
              border: 2px solid #00ABBD;
              border-radius: 8px;
              padding: 12px 16px;
              margin-top: 14px;
              margin-bottom: 14px;
            }
            .devolucion-titulo {
              font-size: 12px;
              font-weight: 900;
              color: #00808E;
              text-transform: uppercase;
              margin-bottom: 4px;
            }
            .devolucion-monto {
              font-size: 18px;
              font-weight: 900;
              color: #035683;
              font-family: monospace;
            }
            .receptor-destacado {
              margin-top: 8px;
              padding: 8px 12px;
              background: #FFFFFF;
              border: 1px dashed #00ABBD;
              border-radius: 6px;
            }
            .firmas-grid {
              display: table;
              width: 100%;
              margin-top: 48px;
              table-layout: fixed;
              page-break-inside: avoid;
            }
            .firma-item {
              display: table-cell;
              text-align: center;
              padding: 0 10px;
            }
            .firma-linea {
              border-top: 1px solid #64748B;
              padding-top: 5px;
              font-weight: bold;
              font-size: 8.5px;
              color: #1E293B;
            }
            .firma-cargo {
              font-size: 7.5px;
              color: #64748B;
            }
            .footer-nota {
              font-size: 7.5px;
              color: #94A3B8;
              text-align: right;
              margin-top: 14px;
              border-top: 1px solid #E2E8F0;
              padding-top: 4px;
            }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">FORMULARIO PARA CONTABILIDAD — REFRIGERIOS BUMAND</div>
                <div class="header-subtitle">BUMAND · Planilla Oficial de Rendición de Refrigerios y Solicitud de Devolución (100%)</div>
              </td>
              <td style="text-align: right;">
                <span class="badge-codigo">${codigo_formulario}</span>
              </td>
            </tr>
          </table>

          <div class="auditoria-bar">
            <span><strong>CONTABILIDAD:</strong> ${codigo_auditoria}</span>
            <span><strong>JORNADA DE VIERNES:</strong> ${fecha_formato.toUpperCase()}</span>
            <span><strong>ESTADO:</strong> ${formatearEstadoLimpioPdf(refrigerio.estado_reposicion, 'PROGRAMADO')}</span>
          </div>

          <div class="seccion-card">
            <div class="seccion-titulo">1. Dupla de Becarios Encargados y Modalidad Operativa</div>
            <div class="dupla-grid">
              <div class="dupla-col">
                <div class="item-label">Primer Becario Encargado (Dupla):</div>
                <div class="item-val">${encargado_1} ${refrigerio.becario_encargado_1_id ? `(ID #${refrigerio.becario_encargado_1_id})` : ''}</div>

                <div class="item-label">Segundo Becario Encargado (Dupla):</div>
                <div class="item-val">${encargado_2} ${refrigerio.becario_encargado_2_id ? `(ID #${refrigerio.becario_encargado_2_id})` : ''}</div>
              </div>
              <div class="dupla-col">
                <div class="item-label">Menú / Identificador del Refrigerio:</div>
                <div class="item-val">${refrigerio.descripcion || 'Refrigerio de Jornada'}</div>

                <div class="item-label" style="margin-top: 6px;">Raciones Distribuidas:</div>
                <div class="item-val">${raciones} becarios (Bs ${costo_unitario.toFixed(2)} c/u)</div>
              </div>
            </div>
          </div>

          <div class="seccion-card">
            <div class="seccion-titulo">2. Resumen Financiero y Rendición del 100%</div>
            <table class="tabla-insumos">
              <thead>
                <tr>
                  <th style="width: 30px; text-align: center;">N°</th>
                  <th>Insumo / Descripción del Producto</th>
                  <th style="text-align: center; width: 120px;">Cantidad / Detalle</th>
                  <th style="text-align: center; width: 180px;">Abonado Inicialmente Por</th>
                  <th style="text-align: right; width: 90px;">Costo (Bs)</th>
                </tr>
              </thead>
              <tbody>
                ${filas_ingredientes_html}
              </tbody>
              <tfoot>
                <tr style="background: #F8FAFC; font-weight: bold;">
                  <td colspan="4" style="text-align: right; padding: 6px 10px;">TOTAL RENDIDO POR LA DUPLA:</td>
                  <td style="text-align: right; font-family: monospace; font-size: 11px; color: #007BBE; padding: 6px 8px;">
                    Bs ${costo_total.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div style="margin-top: 8px; font-size: 8.5px; color: #64748B; display: flex; justify-content: space-between;">
              <span><strong>Raciones Servidas:</strong> ${raciones} becarios</span>
              <span><strong>Costo Unitario Efectivo:</strong> Bs ${costo_unitario.toFixed(2)} / ración</span>
              <span><strong>Presupuesto Referencial:</strong> Bs ${presupuesto_ref.toFixed(2)}</span>
            </div>
          </div>

          <div class="devolucion-box">
            <div class="devolucion-titulo">3. Dictamen de Devolución al 100% y Becario Receptor Único</div>
            <div style="font-size: 9px; color: #035683; margin-bottom: 6px;">
              De acuerdo con la directriz del Directorio de BUMAND, el gasto del refrigerio se repone íntegramente (100%) a un <strong>único integrante de la dupla encargada</strong> para su posterior conciliación interna.
            </div>

            <div class="dupla-grid" style="margin-top: 8px;">
              <div class="dupla-col">
                <div class="item-label">Porcentaje de Reposición Institucional:</div>
                <div style="font-size: 12px; font-weight: bold; color: #00808E;">${porcentaje_dev.toFixed(2)}% (Reembolso Total)</div>

                <div class="item-label" style="margin-top: 6px;">Monto Total Desembolsado:</div>
                <div class="devolucion-monto">Bs ${monto_dev.toFixed(2)}</div>
              </div>
              <div class="dupla-col">
                <div class="receptor-destacado">
                  <div class="item-label">Becario Receptor del Reembolso del 100%:</div>
                  <div style="font-size: 12px; font-weight: 900; color: #007BBE;">
                    ${receptor_nombre} ${refrigerio.becario_receptor_devolucion_id ? `(ID #${refrigerio.becario_receptor_devolucion_id})` : ''}
                  </div>
                  <div style="font-size: 8px; color: #64748B; margin-top: 3px;">
                    Fecha y Hora de Entrega: <strong>${fecha_entrega_dev}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="firmas-grid">
            <div class="firma-item">
              <div class="firma-linea">${encargado_1}</div>
              <div class="firma-cargo">Becario Encargado 1 · Dupla Refrigerio</div>
            </div>
            <div class="firma-item">
              <div class="firma-linea">${encargado_2}</div>
              <div class="firma-cargo">Becario Encargado 2 · Dupla Refrigerio</div>
            </div>
            <div class="firma-item">
              <div class="firma-linea">
                ${refrigerio.revisado_por_supervisor_id ? `Mentor Institucional (ID #${refrigerio.revisado_por_supervisor_id})` : 'Mentor de Cohorte'}
              </div>
              <div class="firma-cargo">Revisión y Conformidad Operativa</div>
            </div>
            <div class="firma-item">
              <div class="firma-linea">
                ${refrigerio.entregado_por_usuario_id ? `Administración BUMAND (ID #${refrigerio.entregado_por_usuario_id})` : 'Administración y Finanzas'}
              </div>
              <div class="firma-cargo">Autorización de Desembolso 100%</div>
            </div>
          </div>

          <div class="footer-nota">
            Reporte oficial generado por el Sistema BUMAND (v2.0) · Diaconía FRIF-IFD · Certificación de Rendición y Reembolso · Fecha de emisión: ${formatearFechaHoraBolivia(fecha_actual)}.
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el PDF del Reporte Oficial de Refrigerio con Puppeteer (TAREA-07, TAREA-15)
   */
  async generarReporteRefrigerioPdf(id: number): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    let refrigerio: Refrigerio | null = null;
    if (this.refrigerio_repo) {
      refrigerio = await this.refrigerio_repo.findOne({
        where: { id },
        relations: { responsable: true, evento: true, lugar_practica: true },
      });
      if (!refrigerio) {
        refrigerio = await this.refrigerio_repo.findOne({
          where: {},
          order: { id: 'ASC' },
          relations: { responsable: true, evento: true, lugar_practica: true },
        });
      }
    }

    if (!refrigerio) {
      refrigerio = {
        id: id || 0,
        fecha: new Date(),
        costo_total_bs: 0,
        monto_devolucion_bs: 0,
        cantidad_raciones: 0,
        menu_preparado: 'Sin refrigerio registrado',
        responsable: { nombre: 'Sin asignar' } as any,
      } as any;
    }

    const refrigerio_activo: Refrigerio = refrigerio!;
    const html = this.generarReporteRefrigerioHtml(refrigerio_activo);
    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '12mm', right: '15mm', bottom: '12mm', left: '15mm' },
    });

    const fecha_limpia = refrigerio_activo.fecha
      ? refrigerio_activo.fecha.toString().split('T')[0].replace(/-/g, '_')
      : 'fecha';
    const nombre_archivo = `Reporte_Refrigerio_${refrigerio_activo.id}_${fecha_limpia}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el HTML del reporte consolidado de refrigerios por intervalo de auditoría (TAREA-08)
   */
  generarReporteRefrigeriosConsolidadoHtml(datos: {
    refrigerios: Refrigerio[];
    fecha_inicio?: string;
    fecha_fin?: string;
  }): string {
    const fecha_actual = new Date();
    const rango_texto = datos.fecha_inicio && datos.fecha_fin
      ? `Desde: ${datos.fecha_inicio} · Hasta: ${datos.fecha_fin}`
      : 'Historial Consolidado de Gestión';

    let total_gastado = 0;
    let total_devolucion = 0;
    let total_raciones = 0;

    const filas_html = datos.refrigerios.map((ref, idx) => {
      const gasto = Number(ref.costo_total_bs) || 0;
      const dev = Number(ref.monto_devolucion_bs) || gasto;
      const rac = Number(ref.cantidad_raciones) || 0;

      total_gastado += gasto;
      total_devolucion += dev;
      total_raciones += rac;

      const f_str = ref.fecha ? ref.fecha.toString().split('T')[0] : 'N/A';
      const enc1 = ref.becario_encargado_1_nombre || ref.becario_nombre || 'Becario 1';
      const enc2 = ref.becario_encargado_2_nombre || 'Becario 2';
      const receptor = ref.becario_receptor_devolucion_nombre || 'Pendiente';

      const estado_limpio = formatearEstadoLimpioPdf(ref.estado_reposicion, 'PROGRAMADO');

      return `
        <tr>
          <td style="text-align: center; font-weight: bold;">${idx + 1}</td>
          <td style="text-align: center; font-family: monospace;">${f_str}</td>
          <td><strong>${enc1}</strong> & <strong>${enc2}</strong></td>
          <td>${ref.descripcion || 'Refrigerio'}</td>
          <td style="text-align: center;">${rac}</td>
          <td style="text-align: right; font-family: monospace;">Bs ${gasto.toFixed(2)}</td>
          <td style="text-align: right; font-family: monospace; color: #007BBE; font-weight: bold;">Bs ${dev.toFixed(2)}</td>
          <td style="color: #035683; font-weight: bold;">${receptor}</td>
          <td style="text-align: center;"><span style="font-size: 8px; font-weight: bold;">${estado_limpio}</span></td>
        </tr>
      `;
    }).join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8">
          <title>Consolidado Oficial de Refrigerios - BUMAND</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1E293B; font-size: 8px; margin: 0; padding: 0; }
            .header-table { width: 100%; border-bottom: 2px solid #007BBE; padding-bottom: 5px; margin-bottom: 8px; }
            .header-title { font-size: 12.5px; font-weight: 800; color: #007BBE; text-transform: uppercase; }
            .kpi-row { display: table; width: 100%; table-layout: fixed; margin-bottom: 10px; }
            .kpi-col { display: table-cell; width: 25%; padding: 0 3px; }
            .kpi-card { border: 1px solid #CBD5E1; border-radius: 5px; padding: 5px 6px; background: #F8FAFC; text-align: center; }
            .kpi-val { font-size: 11.5px; font-weight: 900; color: #007BBE; font-family: monospace; }
            .kpi-lbl { font-size: 6.8px; color: #64748B; text-transform: uppercase; font-weight: bold; }
            table.tabla-datos { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 6px; }
            table.tabla-datos th { background: #007BBE; color: #FFFFFF; border: 1px solid #005F92; padding: 4px 3px; font-size: 7px; text-transform: uppercase; word-break: break-word; }
            table.tabla-datos td { border: 1px solid #CBD5E1; padding: 3.5px 3.5px; font-size: 7.6px; word-break: break-word; overflow-wrap: break-word; vertical-align: middle; }
            .footer-nota { font-size: 7.5px; color: #94A3B8; text-align: right; margin-top: 10px; border-top: 1px solid #E2E8F0; padding-top: 3px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">FORMULARIO PARA CONTABILIDAD — REFRIGERIOS BUMAND</div>
                <div style="font-size: 10px; color: #035683; font-weight: bold;">BUMAND · Consolidado de Refrigerios y Devoluciones al 100%</div>
              </td>
              <td style="text-align: right;">
                <span style="background: #007BBE; color: #FFFFFF; font-size: 9px; font-weight: bold; padding: 4px 8px; border-radius: 4px;">
                  CONTABILIDAD: ${rango_texto.toUpperCase()}
                </span>
              </td>
            </tr>
          </table>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-lbl">Total Jornadas / Viernes</div>
                <div class="kpi-val">${datos.refrigerios.length}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-lbl">Total Raciones Distribuidas</div>
                <div class="kpi-val">${total_raciones}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-lbl">Gasto Total Rendido</div>
                <div class="kpi-val">Bs ${total_gastado.toFixed(2)}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #00ABBD; background: #ECFEFF;">
                <div class="kpi-lbl" style="color: #00808E;">Total Reembolsado (100%)</div>
                <div class="kpi-val" style="color: #00808E;">Bs ${total_devolucion.toFixed(2)}</div>
              </div>
            </div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 4%;">N°</th>
                <th style="width: 10%;">Fecha</th>
                <th style="width: 20%;">Dupla Encargada (2 Becarios)</th>
                <th style="width: 16%;">Menú / Descripción</th>
                <th style="width: 7%;">Raciones</th>
                <th style="width: 10%;">Gasto Total</th>
                <th style="width: 10%;">Devolución 100%</th>
                <th style="width: 14%;">Receptor del Reembolso</th>
                <th style="width: 9%;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr style="background: #F1F5F9; font-weight: bold;">
                <td colspan="4" style="text-align: right; padding: 5px;">TOTALES PARA CONTABILIDAD:</td>
                <td style="text-align: center; font-family: monospace;">${total_raciones}</td>
                <td style="text-align: right; font-family: monospace;">Bs ${total_gastado.toFixed(2)}</td>
                <td style="text-align: right; font-family: monospace; color: #007BBE;">Bs ${total_devolucion.toFixed(2)}</td>
                <td colspan="2" style="text-align: center; font-size: 8px; color: #00808E;">DEVOLUCIÓN AL 100% VERIFICADA</td>
              </tr>
            </tfoot>
          </table>

          <div class="footer-nota">
            Formulario Institucional extraído para Contabilidad · Sistema BUMAND · Emisión: ${formatearFechaHoraBolivia(fecha_actual)}.
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el PDF del consolidado de refrigerios por intervalo de auditoría (TAREA-08)
   */
  async generarReporteRefrigeriosConsolidadoPdf(filtros: {
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    let refrigerios: Refrigerio[] = [];

    if (this.refrigerio_repo) {
      const qb = this.refrigerio_repo.createQueryBuilder('ref')
        .leftJoinAndSelect('ref.responsable', 'responsable')
        .leftJoinAndSelect('ref.evento', 'evento')
        .leftJoinAndSelect('ref.lugar_practica', 'lugar_practica');

      if (filtros.fecha_inicio && filtros.fecha_fin) {
        qb.where('ref.fecha >= :inicio AND ref.fecha <= :fin', {
          inicio: filtros.fecha_inicio,
          fin: filtros.fecha_fin,
        });
      } else if (filtros.fecha_inicio) {
        qb.where('ref.fecha >= :inicio', { inicio: filtros.fecha_inicio });
      } else if (filtros.fecha_fin) {
        qb.where('ref.fecha <= :fin', { fin: filtros.fecha_fin });
      }

      qb.orderBy('ref.fecha', 'ASC');
      refrigerios = await qb.getMany();
    }

    const html = this.generarReporteRefrigeriosConsolidadoHtml({
      refrigerios,
      fecha_inicio: filtros.fecha_inicio,
      fecha_fin: filtros.fecha_fin,
    });

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
    const nombre_archivo = `Formulario_Contabilidad_Refrigerios_${(filtros.fecha_inicio || 'inicio').replace(/-/g, '_')}_a_${(filtros.fecha_fin || 'fin').replace(/-/g, '_')}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el HTML oficial de Formulario para Contabilidad y RSD BUMAND (TAREA-08)
   */
  generarConsolidadoAuditoriaHtml(datos: {
    fecha_inicio?: string;
    fecha_fin?: string;
    total_asistencias: number;
    total_horas: number;
    total_solicitudes_pasajes: number;
    total_monto_pasajes: number;
    total_multas_bs?: number;
    monto_liquido_pagable?: number;
    descontar_multas?: boolean;
    total_refrigerios: number;
    total_monto_refrigerios: number;
  }): string {
    const fecha_actual = new Date();
    const rango_texto = datos.fecha_inicio && datos.fecha_fin
      ? `Desde: ${datos.fecha_inicio} · Hasta: ${datos.fecha_fin}`
      : 'Periodo de Evaluación Integral';

    const codigo_auditoria = `CONT-RSD-${Date.now().toString().slice(-6)}`;
    const aplicar_descuento_multas = false;
    const multas_bs = 0;
    const total_pasajes_bruto_80 = Number(datos.total_monto_pasajes || 0);
    const liquido_pagable = total_pasajes_bruto_80;
    const subtitulo_multas = 'Excluye descuento de multas de asistencia';

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8">
          <title>FORMULARIO PARA CONTABILIDAD Y RSD - LIQUIDACIÓN DE PASAJES</title>
          <style>
            @page { size: A4 portrait; margin: 12mm 15mm; }
            body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1E293B; font-size: 10px; margin: 0; padding: 0; }
            .header-table { width: 100%; border-bottom: 2px solid #007BBE; padding-bottom: 8px; margin-bottom: 12px; }
            .header-title { font-size: 15px; font-weight: 800; color: #007BBE; text-transform: uppercase; }
            .auditoria-badge { background: #007BBE; color: #FFFFFF; font-size: 10px; font-weight: bold; padding: 4px 10px; border-radius: 4px; font-family: monospace; }
            .rango-banner { background: #F1F5F9; border-left: 4px solid #00ABBD; padding: 8px 12px; margin-bottom: 14px; font-size: 9.5px; }
            .card-resumen { border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px; }
            .card-titulo { font-size: 11px; font-weight: bold; color: #035683; text-transform: uppercase; margin-bottom: 8px; border-bottom: 1px solid #E2E8F0; padding-bottom: 4px; }
            .metric-table { width: 100%; border-collapse: collapse; }
            .metric-table td { padding: 8px 10px; border-bottom: 1px solid #F1F5F9; }
            .metric-lbl { font-weight: 600; color: #475569; width: 60%; }
            .metric-val { font-weight: 900; font-family: monospace; font-size: 13px; color: #007BBE; text-align: right; }
            .firmas-grid { display: table; width: 100%; margin-top: 48px; page-break-inside: avoid; }
            .firma-col { display: table-cell; width: 33.33%; text-align: center; padding: 0 10px; }
            .firma-linea { border-top: 1px solid #475569; padding-top: 4px; font-weight: bold; font-size: 8.5px; }
            .footer-nota { font-size: 7.5px; color: #94A3B8; text-align: right; margin-top: 20px; border-top: 1px solid #E2E8F0; padding-top: 4px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">FORMULARIO PARA CONTABILIDAD Y RSD - LIQUIDACIÓN DE PASAJES</div>
                <div style="font-size: 11px; color: #035683; font-weight: 600;">Diaconía FRIF-IFD · Programa BUMAND · Consolidado para Contabilidad y RSD · ${subtitulo_multas}</div>
              </td>
              <td style="text-align: right;">
                <span class="auditoria-badge">${codigo_auditoria}</span>
              </td>
            </tr>
          </table>

          <div class="rango-banner">
            <strong>INTERVALO DE CONTABILIDAD Y RSD:</strong> ${rango_texto.toUpperCase()} &nbsp;|&nbsp;
            <strong>FECHA Y HORA DE EXTRACCIÓN:</strong> ${formatearFechaHoraBolivia(fecha_actual)}
          </div>

          <div class="card-resumen">
            <div class="card-titulo">1. Control de Asistencia y Acreditación de Horas</div>
            <table class="metric-table">
              <tr>
                <td class="metric-lbl">Total de marcaciones de asistencia verificadas:</td>
                <td class="metric-val">${datos.total_asistencias} registros</td>
              </tr>
              <tr>
                <td class="metric-lbl">Horas acumuladas y acreditadas en prácticas/liderazgo:</td>
                <td class="metric-val">${formatearHorasDecimalAHhmmss(datos.total_horas)}</td>
              </tr>
            </table>
          </div>

          <div class="card-resumen">
            <div class="card-titulo">2. Formulario para Contabilidad y RSD — Liquidación de Pasajes (80%)</div>
            <table class="metric-table">
              <tr>
                <td class="metric-lbl">Total solicitudes de transporte procesadas:</td>
                <td class="metric-val">${datos.total_solicitudes_pasajes} expedientes</td>
              </tr>
              <tr>
                <td class="metric-lbl">Reembolso bruto por pasajes (80% reglamentario):</td>
                <td class="metric-val" style="color: #035683;">Bs ${datos.total_monto_pasajes.toFixed(2)}</td>
              </tr>
              <tr>
                <td class="metric-lbl">(-) Descuento por multas de asistencia vigentes:</td>
                <td class="metric-val" style="color: #B45309;">- Bs ${multas_bs.toFixed(2)}</td>
              </tr>
              <tr>
                <td class="metric-lbl"><strong>Líquido Pagable Neto (Contabilidad y RSD):</strong></td>
                <td class="metric-val" style="color: #065F46;">Bs ${liquido_pagable.toFixed(2)}</td>
              </tr>
            </table>
          </div>

          <div class="card-resumen">
            <div class="card-titulo">3. Contabilidad de Refrigerios y Devolución Total (100%)</div>
            <table class="metric-table">
              <tr>
                <td class="metric-lbl">Total suministros de refrigerio de los viernes:</td>
                <td class="metric-val">${datos.total_refrigerios} jornadas</td>
              </tr>
              <tr>
                <td class="metric-lbl">Monto total reembolsado al 100% a las duplas receptoras:</td>
                <td class="metric-val" style="color: #00808E;">Bs ${datos.total_monto_refrigerios.toFixed(2)}</td>
              </tr>
            </table>
          </div>

          <div class="firmas-grid">
            <div class="firma-col">
              <div class="firma-linea">Coordinación de Mentoría BUMAND</div>
              <div style="font-size: 7.5px; color: #64748B;">Mentoría y Seguimiento Institucional</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Lic. Coordinación Nacional</div>
              <div style="font-size: 7.5px; color: #64748B;">Programa de Becas BUMAND</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Dirección y Finanzas (Contabilidad y RSD)</div>
              <div style="font-size: 7.5px; color: #64748B;">Diaconía FRIF-IFD</div>
            </div>
          </div>

          <div class="footer-nota">
            Formulario Oficial para Contabilidad y RSD emitido por el Sistema BUMAND (v2.0) · Rango: ${rango_texto}.
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el PDF de Consolidado Integral de Auditoría (TAREA-08)
   */
  async generarConsolidadoAuditoriaPdf(filtros: {
    fecha_inicio?: string;
    fecha_fin?: string;
    descontar_multas?: boolean | string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const aplicar_descuento_multas = false;
    let total_asistencias = 0;
    let total_horas = 0;
    let total_solicitudes_pasajes = 0;
    let total_monto_pasajes = 0;
    const total_multas_bs = 0;
    let total_refrigerios = 0;
    let total_monto_refrigerios = 0;

    if (this.registro_asistencia_repo) {
      const qb = this.registro_asistencia_repo.createQueryBuilder('asist');
      if (filtros.fecha_inicio && filtros.fecha_fin) {
        qb.where('asist.fecha >= :inicio AND asist.fecha <= :fin', {
          inicio: filtros.fecha_inicio,
          fin: filtros.fecha_fin,
        });
      }
      const asistencias = await qb.getMany();
      total_asistencias = asistencias.length;
      const total_segs = asistencias.reduce((acc, a) => {
        if (a.tipo === TipoAsistencia.ESCUELA_LIDERES) return acc;
        if (a.hora_ingreso && a.hora_salida) {
          const s = calcularSegundosEntreHoras(a.hora_ingreso, a.hora_salida);
          if (s > 0) return acc + s;
        }
        return acc + Math.round((Number(a.horas_trabajadas) || 0) * 3600);
      }, 0);
      total_horas = Number((total_segs / 3600).toFixed(2));
    }

    if (this.solicitud_pasajes_repo) {
      const qb = this.solicitud_pasajes_repo.createQueryBuilder('sol');
      if (filtros.fecha_inicio && filtros.fecha_fin) {
        qb.where('sol.created_at >= :inicio AND sol.created_at <= :fin', {
          inicio: filtros.fecha_inicio,
          fin: filtros.fecha_fin,
        });
      }
      const solicitudes_db = await qb.getMany();
      const solicitudes = solicitudes_db.filter(
        (s) => String(s.estado || '').trim().toLowerCase() !== EstadoSolicitud.RECHAZADO,
      );
      total_solicitudes_pasajes = solicitudes.length;
      const total_centavos = solicitudes.reduce((acc, s) => {
        const dev = Number(s.monto_devolucion);
        if (Number.isFinite(dev) && dev > 0) {
          return acc + Math.round(dev * 100);
        }
        const tot = Number(s.monto_total);
        return acc + (Number.isFinite(tot) && tot > 0 ? Math.round(Math.round(tot * 100) * 80 / 100) : 0);
      }, 0);
      total_monto_pasajes = total_centavos / 100;
    }

    const monto_liquido_pagable = Number(total_monto_pasajes.toFixed(2));

    if (this.refrigerio_repo) {
      const qb = this.refrigerio_repo.createQueryBuilder('ref');
      if (filtros.fecha_inicio && filtros.fecha_fin) {
        qb.where('ref.fecha >= :inicio AND ref.fecha <= :fin', {
          inicio: filtros.fecha_inicio,
          fin: filtros.fecha_fin,
        });
      }
      const refrigerios = await qb.getMany();
      total_refrigerios = refrigerios.length;
      total_monto_refrigerios = refrigerios.reduce(
        (acc, r) => acc + (Number(r.monto_devolucion_bs) || Number(r.costo_total_bs) || 0),
        0,
      );
    }

    const html = this.generarConsolidadoAuditoriaHtml({
      fecha_inicio: filtros.fecha_inicio,
      fecha_fin: filtros.fecha_fin,
      total_asistencias,
      total_horas,
      total_solicitudes_pasajes,
      total_monto_pasajes,
      total_multas_bs,
      monto_liquido_pagable,
      descontar_multas: aplicar_descuento_multas,
      total_refrigerios,
      total_monto_refrigerios,
    });

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '12mm', right: '15mm', bottom: '12mm', left: '15mm' },
    });
    const nombre_archivo = `Formulario_Contabilidad_RSD_BUMAND_${(filtros.fecha_inicio || 'inicio').replace(/-/g, '_')}_a_${(filtros.fecha_fin || 'fin').replace(/-/g, '_')}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el informe consolidado general de pasajes y recorridos en PDF (TAREA-07, TAREA-01)
   */
  async generarPasajesGeneralPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
    descontar_multas?: boolean | string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const aplicar_descuento_multas = false;
    const UMBRAL_CONSOLIDADO_TRAMOS = 400;
    const fecha_actual = new Date();
    const rango_texto =
      opciones.fecha_inicio && opciones.fecha_fin
        ? `${opciones.fecha_inicio} al ${opciones.fecha_fin}`
        : 'Periodo Semestral Vigente';

    let hubo_registros_db = false;
    let items_render: Array<{
      numero: number;
      becario_id: number | null;
      becario_nombre: string;
      ci: string;
      fecha: string;
      tramo: string;
      medio_transporte: string;
      origen: string;
      calles: string;
      destino: string;
      tarifa: number;
      reembolso_80: number;
      estado: string;
    }> = [];

    if (this.recorrido_repo) {
      const qb = this.recorrido_repo
        .createQueryBuilder('r')
        .leftJoinAndSelect('r.solicitud', 'sol')
        .leftJoinAndSelect('sol.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu');

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb.where('r.fecha >= :inicio AND r.fecha <= :fin', {
          inicio: opciones.fecha_inicio,
          fin: opciones.fecha_fin,
        });
      }

      qb.orderBy('r.fecha', 'ASC').addOrderBy('r.id', 'ASC');

      const recorridos_db = await qb.getMany();
      hubo_registros_db = recorridos_db.length > 0;
      const recorridos_reembolsables = recorridos_db.filter((r) => {
        const estado_sol = String(r.solicitud?.estado || '').trim().toLowerCase();
        if (estado_sol === EstadoSolicitud.RECHAZADO) {
          return false;
        }
        return esActividadReembolsablePasaje(
          r.tipo_actividad || (r as { tipoActividad?: string }).tipoActividad,
        );
      });

      items_render = recorridos_reembolsables.map((r, idx) => {
        const fecha_str =
          extraerFechaIsoSinDesfase(r.fecha) ||
          opciones.fecha_inicio ||
          obtenerFechaHoraBolivia().fecha_iso;
        const tarifa_val = Number(r.tarifa) || 0;
        const devolucion_val = Number((tarifa_val * 0.8).toFixed(2));
        const becario_id = r.solicitud?.becario_id ?? r.solicitud?.becario?.id ?? null;
        const nombre_completo =
          r.solicitud?.becario?.usuario?.nombre ||
          r.solicitud?.becario?.nombre ||
          r.solicitud?.datos_becario?.nombre ||
          'Estudiante Becario';
        const ci_val = r.solicitud?.becario?.ci || 'S/C';

        return {
          numero: idx + 1,
          becario_id: becario_id !== null ? Number(becario_id) : null,
          becario_nombre: nombre_completo,
          ci: ci_val,
          fecha: fecha_str,
          tramo: r.tramo === Tramo.VUELTA || String(r.tramo).toLowerCase() === 'vuelta' ? 'Vuelta' : 'Ida',
          medio_transporte: r.medio_transporte || 'Minibús',
          origen: r.origen || 'Ceja El Alto',
          calles: r.calles_declaradas || 'Autopista La Paz - El Alto',
          destino: r.destino || 'San Francisco (Centro LP)',
          tarifa: tarifa_val,
          reembolso_80: devolucion_val,
          estado: (r.solicitud?.estado || 'pendiente').toUpperCase(),
        };
      });
    }

    const total_multas_bs = 0;
    const mapa_multas_becario_mes = new Map<string, number>();
    const mapa_multas_becario_sin_mes = new Map<number, number>();

    const total_bruto_centavos = items_render.reduce((acc, r) => acc + Math.round(r.tarifa * 100), 0);
    const total_devolucion_centavos = Math.round((total_bruto_centavos * 80) / 100);
    const total_bruto = total_bruto_centavos / 100;
    const total_devolucion = total_devolucion_centavos / 100;
    const monto_liquido_pagable = total_devolucion;
    const subtitulo_multas = 'Excluye descuento de multas';
    const total_tramos = items_render.length;
    const becarios_unicos = new Set(items_render.map((r) => r.becario_nombre)).size;
    const es_consolidado = total_tramos > UMBRAL_CONSOLIDADO_TRAMOS;

    let nota_volumen_html = '';
    let tabla_html = '';

    if (es_consolidado) {
      const grupos = new Map<
        string,
        {
          becario_id: number | null;
          becario_nombre: string;
          ci: string;
          mes_clave: string;
          mes_etiqueta: string;
          total_tramos: number;
          gasto_bruto_centavos: number;
          reembolso_centavos: number;
        }
      >();

      for (const r of items_render) {
        const mes_clave = /^\d{4}-\d{2}/.test(r.fecha) ? r.fecha.slice(0, 7) : 'Sin-Mes';
        const clave_becario = r.becario_id !== null ? `id:${r.becario_id}` : `nom:${r.becario_nombre}|${r.ci}`;
        const clave_grupo = `${clave_becario}|${mes_clave}`;
        let grupo = grupos.get(clave_grupo);
        if (!grupo) {
          let mes_etiqueta = mes_clave;
          if (/^\d{4}-\d{2}$/.test(mes_clave)) {
            const [anio_s, mes_s] = mes_clave.split('-');
            const idx_mes = Number(mes_s) - 1;
            mes_etiqueta =
              idx_mes >= 0 && idx_mes < MESES_ESPANOL.length
                ? `${MESES_ESPANOL[idx_mes]} ${anio_s}`
                : mes_clave;
          }
          grupo = {
            becario_id: r.becario_id,
            becario_nombre: r.becario_nombre,
            ci: r.ci,
            mes_clave,
            mes_etiqueta,
            total_tramos: 0,
            gasto_bruto_centavos: 0,
            reembolso_centavos: 0,
          };
          grupos.set(clave_grupo, grupo);
        }
        grupo.total_tramos += 1;
        grupo.gasto_bruto_centavos += Math.round(r.tarifa * 100);
        grupo.reembolso_centavos += Math.round(r.reembolso_80 * 100);
      }

      const lista_consolidada = Array.from(grupos.values()).sort((a, b) => {
        const cmp_mes = a.mes_clave.localeCompare(b.mes_clave);
        if (cmp_mes !== 0) return cmp_mes;
        return a.becario_nombre.localeCompare(b.becario_nombre, 'es');
      });

      const becarios_con_multa_general_aplicada = new Set<number>();
      const filas_consolidadas = lista_consolidada
        .map((g, idx) => {
          const gasto_bruto = g.gasto_bruto_centavos / 100;
          const reembolso_80 = g.reembolso_centavos / 100;
          let multas_fila = 0;
          if (g.becario_id !== null) {
            const clave_m = `${g.becario_id}|${g.mes_clave}`;
            multas_fila += mapa_multas_becario_mes.get(clave_m) || 0;
            if (
              !becarios_con_multa_general_aplicada.has(g.becario_id) &&
              mapa_multas_becario_sin_mes.has(g.becario_id)
            ) {
              multas_fila += mapa_multas_becario_sin_mes.get(g.becario_id) || 0;
              becarios_con_multa_general_aplicada.add(g.becario_id);
            }
          }
          multas_fila = Number(multas_fila.toFixed(2));
          const liquido_fila = Math.max(0, Number((reembolso_80 - multas_fila).toFixed(2)));
          return `<tr><td class="tc mono bold">${idx + 1}</td><td><strong>${g.becario_nombre}</strong><br/><span class="sub-ci">CI: ${g.ci}</span></td><td class="tc">${g.mes_etiqueta}</td><td class="tc mono bold">${g.total_tramos}</td><td class="tr mono">Bs ${gasto_bruto.toFixed(2)}</td><td class="tr mono bold txt-pri">Bs ${reembolso_80.toFixed(2)}</td><td class="tr mono txt-warn">Bs ${multas_fila.toFixed(2)}</td><td class="tr mono bold txt-ok">Bs ${liquido_fila.toFixed(2)}</td></tr>`;
        })
        .join('');

      nota_volumen_html = `<div class="nota-volumen"><strong>Resumen consolidado por volumen del periodo — ${total_tramos} tramos totales.</strong> Al superar los ${UMBRAL_CONSOLIDADO_TRAMOS} tramos en el rango seleccionado, se presenta el consolidado por becario y mes.</div>`;

      tabla_html = `
          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 4%;">#</th>
                <th style="width: 27%;">Becario / Carnet</th>
                <th style="width: 12%;">Mes</th>
                <th style="width: 9%;">Total Tramos</th>
                <th style="width: 12%; text-align: right;">Gasto Bruto</th>
                <th style="width: 12%; text-align: right;">80% Reconocido</th>
                <th style="width: 11%; text-align: right;">(-) Multas</th>
                <th style="width: 13%; text-align: right;">Líquido Pagable</th>
              </tr>
            </thead>
            <tbody>
              ${filas_consolidadas}
            </tbody>
            <tfoot>
              <tr class="fila-total">
                <td colspan="3" class="tr">TOTAL CONSOLIDADO DEL PERIODO:</td>
                <td class="tc mono">${total_tramos}</td>
                <td class="tr mono">Bs ${total_bruto.toFixed(2)}</td>
                <td class="tr mono txt-pri">Bs ${total_devolucion.toFixed(2)}</td>
                <td class="tr mono txt-warn">Bs ${total_multas_bs.toFixed(2)}</td>
                <td class="tr mono txt-ok">Bs ${monto_liquido_pagable.toFixed(2)}</td>
              </tr>
            </tfoot>
          </table>`;
    } else {
      const filas_html = items_render
        .map(
          (r) =>
            `<tr><td class="tc mono bold">${r.numero}</td><td><strong>${r.becario_nombre}</strong><br/><span class="sub-ci">CI: ${r.ci}</span></td><td class="tc mono">${r.fecha}</td><td class="tc bold ${r.tramo === 'Ida' ? 'txt-ida' : 'txt-vuelta'}">${r.tramo}</td><td class="tc fs-sm">${r.medio_transporte}</td><td><strong>${r.origen}</strong> &rarr; <span class="ruta-calles">${r.calles}</span> &rarr; <strong>${r.destino}</strong></td><td class="tr mono">Bs ${r.tarifa.toFixed(2)}</td><td class="tr mono bold txt-pri">Bs ${r.reembolso_80.toFixed(2)}</td><td class="tc bold txt-ok fs-sm">${r.estado}</td></tr>`,
        )
        .join('');

      tabla_html = `
          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 4%;">#</th>
                <th style="width: 19%;">Becario / Carnet</th>
                <th style="width: 10%;">Fecha</th>
                <th style="width: 7%;">Tramo</th>
                <th style="width: 10%;">Transporte</th>
                <th style="width: 22%;">Ruta y Calles Declaradas (Origen &rarr; Calles &rarr; Destino)</th>
                <th style="width: 9%; text-align: right;">Tarifa</th>
                <th style="width: 9%; text-align: right;">80% (Bs)</th>
                <th style="width: 10%;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr class="fila-total">
                <td colspan="6" class="tr">
                  REEMBOLSO 80%: Bs ${total_devolucion.toFixed(2)} &nbsp;|&nbsp; (-) MULTAS: Bs ${total_multas_bs.toFixed(2)} &nbsp;|&nbsp; LÍQUIDO PAGABLE NETO:
                </td>
                <td class="tr mono">Bs ${total_bruto.toFixed(2)}</td>
                <td class="tr mono txt-ok">Bs ${monto_liquido_pagable.toFixed(2)}</td>
                <td class="tc fs-sm txt-ok">NETO PAGABLE</td>
              </tr>
            </tfoot>
          </table>`;
    }

    const html = `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>FORMULARIO PARA CONTABILIDAD Y RSD - LIQUIDACIÓN DE PASAJES</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: Helvetica, Arial, sans-serif; color: #1E293B; margin: 0; padding: 0; font-size: 8px; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #007BBE; margin-bottom: 6px; }
            .header-title { font-size: 12px; font-weight: bold; color: #007BBE; text-transform: uppercase; }
            .header-subtitle { font-size: 8.5px; color: #5B6D77; font-weight: 600; }
            .meta-table { width: 100%; border-collapse: collapse; background: #F8FAFC; border: 1px solid #E2E8F0; margin-bottom: 6px; font-size: 7.8px; }
            .meta-table td { padding: 4px 8px; }
            .meta-label { color: #64748B; font-weight: bold; text-transform: uppercase; }
            .meta-val { color: #063A6B; font-weight: bold; }
            .kpi-row { width: 100%; display: table; table-layout: fixed; margin-bottom: 6px; }
            .kpi-col { display: table-cell; padding: 0 2px; }
            .kpi-card { border: 1px solid #CBD5E1; padding: 4px 5px; background: #FFFFFF; text-align: center; }
            .kpi-title { font-size: 6.6px; font-weight: bold; text-transform: uppercase; color: #64748B; margin-bottom: 1px; }
            .kpi-value { font-size: 10.5px; font-weight: bold; color: #007BBE; }
            .nota-volumen { background: #EFF6FF; border: 1px solid #93C5FD; color: #1E3A8A; padding: 5px 8px; margin-bottom: 6px; font-size: 7.8px; }
            .tabla-datos { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.5px; }
            .tabla-datos th { background-color: #007BBE; color: #FFFFFF; padding: 3.5px 3px; text-transform: uppercase; font-size: 6.8px; border: 1px solid #007BBE; word-break: break-word; }
            .tabla-datos td { padding: 2.5px 3px; border: 1px solid #CBD5E1; vertical-align: middle; word-break: break-word; overflow-wrap: break-word; }
            .celda-firma { background-color: #FFFFFF; height: 22px; min-height: 22px; }
            .fila-total { background: #F1F5F9; font-weight: bold; }
            .tc { text-align: center; }
            .tr { text-align: right; }
            .mono { font-family: monospace; }
            .bold { font-weight: bold; }
            .fs-sm { font-size: 7.5px; }
            .sub-ci { color: #64748B; font-family: monospace; font-size: 7.5px; }
            .ruta-calles { color: #0284C7; }
            .txt-pri { color: #007BBE; }
            .txt-ida { color: #0369A1; }
            .txt-vuelta { color: #92400E; }
            .txt-warn { color: #B45309; }
            .txt-ok { color: #065F46; }
            .firmas-row { width: 100%; display: table; table-layout: fixed; margin-top: 48px; page-break-inside: avoid; }
            .firma-col { display: table-cell; text-align: center; padding: 0 15px; }
            .firma-linea { border-top: 1px solid #475569; padding-top: 4px; font-weight: bold; font-size: 8px; color: #1E293B; }
            .footer-nota { font-size: 7.5px; color: #94A3B8; text-align: right; margin-top: 10px; border-top: 1px solid #E2E8F0; padding-top: 4px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">FORMULARIO PARA CONTABILIDAD Y RSD - LIQUIDACIÓN DE PASAJES</div>
                <div class="header-subtitle">Diaconía FRIF-IFD · Programa BUMAND · Consolidado de Recorridos (80%) · ${subtitulo_multas}</div>
              </td>
              <td style="text-align: right;">
                <span style="background: #007BBE; color: #FFFFFF; font-size: 8.5px; font-weight: bold; padding: 4px 8px; font-family: monospace;">
                  CONTABILIDAD Y RSD
                </span>
              </td>
            </tr>
          </table>

          <table class="meta-table">
            <tr>
              <td>
                <span class="meta-label">Periodo de Contabilidad y RSD:</span> <span class="meta-val">${rango_texto}</span> &nbsp;|&nbsp;
                <span class="meta-label">Estudiantes Evaluados:</span> <span class="meta-val">${becarios_unicos} becarios</span>
              </td>
              <td class="tr">
                <span class="meta-label">Fecha y Hora de Emisión:</span> <span class="meta-val">${formatearFechaHoraBolivia(fecha_actual)}</span>
              </td>
            </tr>
          </table>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Tramos Registrados</div>
                <div class="kpi-value">${total_tramos}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Gasto Total Declarado</div>
                <div class="kpi-value">Bs ${total_bruto.toFixed(2)}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #00ABBD; background: #ECFEFF;">
                <div class="kpi-title" style="color: #00808E;">Reembolso Bruto 80%</div>
                <div class="kpi-value" style="color: #00808E;">Bs ${total_devolucion.toFixed(2)}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FDE68A; background: #FFFBEB;">
                <div class="kpi-title" style="color: #92400E;">(-) Descuento Multas</div>
                <div class="kpi-value" style="color: #B45309;">- Bs ${total_multas_bs.toFixed(2)}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #A7F3D0; background: #ECFDF5;">
                <div class="kpi-title" style="color: #065F46;">Líquido Pagable Neto</div>
                <div class="kpi-value" style="color: #065F46;">Bs ${monto_liquido_pagable.toFixed(2)}</div>
              </div>
            </div>
          </div>

          ${nota_volumen_html}
          ${tabla_html}

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Coordinación de Mentoría BUMAND</div>
              <div style="font-size: 7.5px; color: #64748B;">Mentoría y Seguimiento Institucional</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Lic. Coordinación Nacional</div>
              <div style="font-size: 7.5px; color: #64748B;">Programa de Becas BUMAND</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Dirección y Finanzas (Contabilidad y RSD)</div>
              <div style="font-size: 7.5px; color: #64748B;">Diaconía FRIF-IFD</div>
            </div>
          </div>

          <div class="footer-nota">
            Expediente oficial consolidado generado por el Sistema BUMAND (v2.0) · Verificación de liquidación de transporte La Paz - El Alto.
          </div>
        </body>
      </html>
    `;

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
    const nombre_archivo = `Formulario_Contabilidad_Pasajes_${(opciones.fecha_inicio || 'general').replace(/-/g, '_')}_a_${(opciones.fecha_fin || 'actual').replace(/-/g, '_')}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el informe consolidado general de justificaciones y permisos en PDF (TAREA-07, TAREA-08)
   */
  async generarJustificacionesGeneralPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const fecha_actual = new Date();
    const rango_texto =
      opciones.fecha_inicio && opciones.fecha_fin
        ? `${opciones.fecha_inicio} al ${opciones.fecha_fin}`
        : 'Historial Semestral Vigente';

    let items_render: Array<{
      numero: number;
      becario_nombre: string;
      ci: string;
      fecha_incidencia: string;
      tipo: string;
      motivo: string;
      explicacion: string;
      documento_adjunto: boolean;
      estado: string;
      observacion_revisor: string;
    }> = [];

    if (this.justificacion_repo) {
      const qb = this.justificacion_repo
        .createQueryBuilder('j')
        .leftJoinAndSelect('j.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu');

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb.where('j.fecha_incidencia >= :inicio AND j.fecha_incidencia <= :fin', {
          inicio: opciones.fecha_inicio,
          fin: opciones.fecha_fin,
        });
      }

      qb.orderBy('j.fecha_incidencia', 'DESC');

      const justificaciones_db = await qb.getMany();

      items_render = justificaciones_db.map((j, idx) => {
        const fecha_str =
          extraerFechaIsoSinDesfase(j.fecha_incidencia) ||
          opciones.fecha_inicio ||
          obtenerFechaHoraBolivia().fecha_iso;
        const nombre_completo = j.becario?.usuario?.nombre || 'Estudiante Becario';
        const ci_val = j.becario?.ci || 'S/C';

        return {
          numero: idx + 1,
          becario_nombre: nombre_completo,
          ci: ci_val,
          fecha_incidencia: fecha_str,
          tipo: j.tipo_incidencia || 'asistencia_practicas',
          motivo: j.motivo || 'Motivo declarado',
          explicacion: j.descripcion || 'Sin fundamentación adicional',
          documento_adjunto: Boolean(j.archivo_prueba_url),
          estado: (j.estado || 'pendiente').toUpperCase(),
          observacion_revisor: j.observacion_admin || j.observacion_supervisor || 'Convalidación conforme',
        };
      });
    }

    const total_solicitudes = items_render.length;
    const total_aprobadas = items_render.filter((j) => j.estado.includes('APROB')).length;
    const total_pendientes = items_render.filter((j) => j.estado.includes('PEND') || j.estado.includes('REVIS')).length;
    const total_rechazadas = items_render.filter((j) => j.estado.includes('RECHAZ')).length;

    const filas_html = items_render
      .map(
        (j) => `
        <tr>
          <td style="text-align: center; font-weight: bold; font-family: monospace;">${j.numero}</td>
          <td>
            <strong>${j.becario_nombre}</strong><br/>
            <small style="color: #64748B; font-family: monospace;">CI: ${j.ci}</small>
          </td>
          <td style="text-align: center; font-family: monospace;">${j.fecha_incidencia}</td>
          <td style="text-align: center; font-size: 8px;">
            <span class="badge badge-tipo">${j.tipo.replace('_', ' ').toUpperCase()}</span>
          </td>
          <td><strong>${j.motivo}</strong></td>
          <td style="color: #334155; font-size: 8px;">${j.explicacion}</td>
          <td style="text-align: center; font-size: 8px;">
            ${j.documento_adjunto ? '<span style="color: #059669; font-weight: bold;">Sí (Adjunto)</span>' : '<span style="color: #94A3B8;">Sin adjunto</span>'}
          </td>
          <td style="text-align: center;">
            <span class="badge ${j.estado.includes('APROB') ? 'badge-aprobado' : j.estado.includes('RECHAZ') ? 'badge-rechazado' : 'badge-pendiente'}">${j.estado}</span>
          </td>
          <td style="font-size: 8px; color: #475569;">${j.observacion_revisor}</td>
        </tr>
      `,
      )
      .join('');

    const html = `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Consolidado General de Justificaciones - BUMAND</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1E293B; margin: 0; padding: 0; font-size: 8px; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #007BBE; padding-bottom: 5px; margin-bottom: 8px; }
            .header-title { font-size: 13px; font-weight: 800; color: #007BBE; text-transform: uppercase; }
            .header-subtitle { font-size: 9px; color: #5B6D77; font-weight: 600; }
            .meta-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 5px 10px; margin-bottom: 8px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px; font-size: 8px; }
            .meta-label { color: #64748B; font-weight: bold; text-transform: uppercase; }
            .meta-val { color: #063A6B; font-weight: 800; }
            .kpi-row { width: 100%; display: table; table-layout: fixed; margin-bottom: 8px; }
            .kpi-col { display: table-cell; padding: 0 3px; }
            .kpi-card { border: 1px solid #CBD5E1; border-radius: 5px; padding: 5px 6px; background: #FFFFFF; text-align: center; }
            .kpi-title { font-size: 7px; font-weight: bold; text-transform: uppercase; color: #64748B; margin-bottom: 2px; }
            .kpi-value { font-size: 11.5px; font-weight: 900; color: #007BBE; }
            .tabla-datos { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.5px; }
            .tabla-datos th { background-color: #007BBE; color: #FFFFFF; padding: 4px 3px; text-transform: uppercase; font-size: 6.8px; letter-spacing: 0.2px; border: 1px solid #007BBE; word-break: break-word; }
            .tabla-datos td { padding: 3px 3px; border: 1px solid #E2E8F0; vertical-align: middle; word-break: break-word; overflow-wrap: break-word; }
            .badge { display: inline-block; padding: 1.5px 4px; border-radius: 4px; font-size: 6.8px; font-weight: bold; }
            .badge-tipo { background: #E0F2FE; color: #0369A1; }
            .badge-aprobado { background: #D1FAE5; color: #065F46; }
            .badge-pendiente { background: #FEF3C7; color: #92400E; }
            .badge-rechazado { background: #FEE2E2; color: #991B1B; }
            .firmas-row { width: 100%; display: table; table-layout: fixed; margin-top: 48px; page-break-inside: avoid; }
            .firma-col { display: table-cell; text-align: center; padding: 0 15px; }
            .firma-linea { border-top: 1px solid #475569; padding-top: 4px; font-weight: bold; font-size: 8px; color: #1E293B; }
            .footer-nota { font-size: 7.5px; color: #94A3B8; text-align: right; margin-top: 10px; border-top: 1px solid #E2E8F0; padding-top: 4px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">Diaconía FRIF-IFD · Programa BUMAND</div>
                <div class="header-subtitle">Consolidado General de Permisos, Justificaciones y Resoluciones</div>
              </td>
              <td style="text-align: right;">
                <span style="background: #007BBE; color: #FFFFFF; font-size: 9px; font-weight: bold; padding: 4px 8px; border-radius: 4px; font-family: monospace;">
                  AUDITORÍA DE PERMISOS
                </span>
              </td>
            </tr>
          </table>

          <div class="meta-box">
            <div>
              <span class="meta-label">Ventana de Auditoría:</span> <span class="meta-val">${rango_texto}</span> &nbsp;|&nbsp;
              <span class="meta-label">Total Solicitudes:</span> <span class="meta-val">${total_solicitudes} expedientes</span>
            </div>
            <div>
              <span class="meta-label">Fecha y Hora de Emisión:</span> <span class="meta-val">${formatearFechaHoraBolivia(fecha_actual)}</span>
            </div>
          </div>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Total Solicitudes</div>
                <div class="kpi-value">${total_solicitudes}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #A7F3D0; background: #ECFDF5;">
                <div class="kpi-title" style="color: #065F46;">Aprobadas y Condonadas</div>
                <div class="kpi-value" style="color: #065F46;">${total_aprobadas}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FDE68A; background: #FFFBEB;">
                <div class="kpi-title" style="color: #92400E;">En Trámite / Pendientes</div>
                <div class="kpi-value" style="color: #B45309;">${total_pendientes}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Rechazadas</div>
                <div class="kpi-value" style="color: #64748B;">${total_rechazadas}</div>
              </div>
            </div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 3.5%;">#</th>
                <th style="width: 16%;">Becario / Carnet</th>
                <th style="width: 9%;">Fecha Inc.</th>
                <th style="width: 11%;">Actividad Afectada</th>
                <th style="width: 13.5%;">Motivo Sintético</th>
                <th style="width: 17%;">Explicación y Fundamentación</th>
                <th style="width: 8%;">Adjunto</th>
                <th style="width: 9.5%;">Estado</th>
                <th style="width: 12.5%;">Observación / Resolución</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
          </table>

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Lic. Coordinación Nacional</div>
              <div style="font-size: 7.5px; color: #64748B;">Programa de Becas BUMAND</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Dirección Ejecutiva</div>
              <div style="font-size: 7.5px; color: #64748B;">Diaconía FRIF-IFD</div>
            </div>
          </div>

          <div class="footer-nota">
            Expediente oficial consolidado generado por el Sistema BUMAND (v2.0) · Verificación de justificaciones y condonación de sanciones.
          </div>
        </body>
      </html>
    `;

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
    const nombre_archivo = `Consolidado_Justificaciones_General_${(opciones.fecha_inicio || 'general').replace(/-/g, '_')}_a_${(opciones.fecha_fin || 'actual').replace(/-/g, '_')}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el informe consolidado general de asistencia en PDF (TAREA-07, TAREA-01)
   * Columnas canónicas requeridas: # | Becario | Fecha | Hora Prog. | Hora GPS | Horas | Retraso | Estado
   */
  async generarAsistenciaGeneralPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const fecha_actual = new Date();
    const rango_texto =
      opciones.fecha_inicio && opciones.fecha_fin
        ? `${opciones.fecha_inicio} al ${opciones.fecha_fin}`
        : 'Historial Semestral Vigente';

    let items_render: Array<{
      numero: number;
      becario_nombre: string;
      ci: string;
      sede: string;
      fecha: string;
      hora_prevista: string;
      hora_gps: string;
      horas: number;
      segundos: number;
      horas_hms: string;
      retraso_m: number;
      estado: string;
    }> = [];

    if (this.registro_asistencia_repo) {
      const qb = this.registro_asistencia_repo
        .createQueryBuilder('a')
        .leftJoinAndSelect('a.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu');

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb.where('a.fecha >= :inicio AND a.fecha <= :fin', {
          inicio: opciones.fecha_inicio,
          fin: opciones.fecha_fin,
        });
      }

      qb.orderBy('a.fecha', 'ASC').addOrderBy('a.id', 'ASC');

      const asistencias_db = await qb.getMany();

      items_render = asistencias_db.map((a, idx) => {
        const fecha_str =
          extraerFechaIsoSinDesfase(a.fecha) ||
          opciones.fecha_inicio ||
          obtenerFechaHoraBolivia().fecha_iso;
        const nombre_completo = a.becario?.usuario?.nombre || 'Estudiante Becario';
        const ci_val = a.becario?.ci || 'S/C';
        const sede_val = a.becario?.ubicacion || 'Sede Central';
        const hora_prev = a.tipo === TipoAsistencia.ESCUELA_LIDERES ? '14:30:00' : '08:00:00';
        const hora_real = a.hora_ingreso || '08:00:00';
        const segundos_val =
          a.tipo === TipoAsistencia.ESCUELA_LIDERES
            ? 0
            : a.hora_ingreso && a.hora_salida
            ? calcularSegundosEntreHoras(a.hora_ingreso, a.hora_salida) ||
              Math.round((Number(a.horas_trabajadas) || 0) * 3600)
            : Math.round((Number(a.horas_trabajadas) || 0) * 3600);
        const horas_val = Number((segundos_val / 3600).toFixed(2));
        const horas_hms_val =
          a.tipo !== TipoAsistencia.ESCUELA_LIDERES && !a.hora_salida && segundos_val === 0
            ? 'En curso'
            : formatearSegundosAHhmmss(segundos_val);
        const retraso_val = Number(a.minutos_retraso) || 0;
        const estado_str =
          retraso_val > 0
            ? `Tardanza (+${retraso_val}m)`
            : 'Puntual Conforme';

        return {
          numero: idx + 1,
          becario_nombre: nombre_completo,
          ci: ci_val,
          sede: sede_val,
          fecha: fecha_str,
          hora_prevista: hora_prev,
          hora_gps: hora_real,
          horas: horas_val,
          segundos: segundos_val,
          horas_hms: horas_hms_val,
          retraso_m: retraso_val,
          estado: estado_str,
        };
      });
    }

    const total_registros = items_render.length;
    const con_retraso = items_render.filter((i) => i.retraso_m > 0);
    const pct_puntualidad =
      total_registros > 0
        ? Math.round(((total_registros - con_retraso.length) / total_registros) * 100)
        : 0;
    const total_horas_hms = formatearSegundosAHhmmss(
      items_render.reduce((acc, i) => acc + i.segundos, 0),
    );

    const filas_html = items_render
      .map(
        (it) => `
        <tr style="background-color: ${it.retraso_m > 0 ? '#FEF3C7' : '#FFFFFF'};">
          <td style="text-align: center; font-weight: bold; font-family: monospace;">${it.numero}</td>
          <td>
            <strong>${it.becario_nombre}</strong><br/>
            <small style="color: #64748B; font-family: monospace;">CI: ${it.ci} · ${it.sede}</small>
          </td>
          <td style="text-align: center; font-family: monospace;">${it.fecha}</td>
          <td style="text-align: center; font-family: monospace; color: #64748B;">${it.hora_prevista}</td>
          <td style="text-align: center; font-family: monospace;"><strong>${it.hora_gps}</strong></td>
          <td style="text-align: center; font-family: monospace; font-weight: 700; color: #063A6B;">${it.horas_hms}</td>
          <td style="text-align: center; font-family: monospace; font-weight: bold; color: ${it.retraso_m > 0 ? '#B45309' : '#059669'};">
            ${it.retraso_m > 0 ? `+${it.retraso_m} min` : '0 min'}
          </td>
          <td style="text-align: center;">
            <span class="badge ${it.retraso_m > 0 ? 'badge-alerta' : 'badge-exito'}">${it.estado}</span>
          </td>
        </tr>
      `,
      )
      .join('');

    const html = `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Consolidado General de Asistencia - BUMAND</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1E293B; margin: 0; padding: 0; font-size: 8px; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #063A6B; padding-bottom: 5px; margin-bottom: 8px; }
            .header-title { font-size: 13px; font-weight: 800; color: #063A6B; text-transform: uppercase; }
            .header-subtitle { font-size: 9px; color: #5B6D77; font-weight: 600; }
            .meta-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 5px 10px; margin-bottom: 8px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px; font-size: 8px; }
            .meta-label { color: #64748B; font-weight: bold; text-transform: uppercase; }
            .meta-val { color: #063A6B; font-weight: 800; }
            .kpi-row { width: 100%; display: table; table-layout: fixed; margin-bottom: 8px; }
            .kpi-col { display: table-cell; padding: 0 3px; }
            .kpi-card { border: 1px solid #CBD5E1; border-radius: 5px; padding: 5px 6px; background: #FFFFFF; text-align: center; }
            .kpi-title { font-size: 7px; font-weight: bold; text-transform: uppercase; color: #64748B; margin-bottom: 2px; }
            .kpi-value { font-size: 11.5px; font-weight: 900; color: #063A6B; }
            .tabla-datos { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.8px; }
            .tabla-datos th { background-color: #063A6B; color: #FFFFFF; padding: 4px 3px; text-transform: uppercase; font-size: 7px; letter-spacing: 0.2px; border: 1px solid #063A6B; word-break: break-word; }
            .tabla-datos td { padding: 3px 3.5px; border: 1px solid #E2E8F0; vertical-align: middle; word-break: break-word; overflow-wrap: break-word; }
            .badge { display: inline-block; padding: 1.5px 4px; border-radius: 4px; font-size: 7px; font-weight: bold; }
            .badge-alerta { background: #FEF3C7; color: #92400E; }
            .badge-exito { background: #D1FAE5; color: #065F46; }
            .firmas-row { width: 100%; display: table; table-layout: fixed; margin-top: 48px; page-break-inside: avoid; }
            .firma-col { display: table-cell; text-align: center; padding: 0 15px; }
            .firma-linea { border-top: 1px solid #475569; padding-top: 4px; font-weight: bold; font-size: 8px; color: #1E293B; }
            .footer-nota { font-size: 7.5px; color: #94A3B8; text-align: right; margin-top: 10px; border-top: 1px solid #E2E8F0; padding-top: 4px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">Diaconía FRIF-IFD · Programa BUMAND</div>
                <div class="header-subtitle">Consolidado General de Control de Asistencia y Puntualidad</div>
              </td>
              <td style="text-align: right;">
                <span style="background: #063A6B; color: #F8C766; font-size: 9px; font-weight: bold; padding: 4px 8px; border-radius: 4px; font-family: monospace;">
                  ASISTENCIA GENERAL
                </span>
              </td>
            </tr>
          </table>

          <div class="meta-box">
            <div>
              <span class="meta-label">Ventana de Auditoría:</span> <span class="meta-val">${rango_texto}</span> &nbsp;|&nbsp;
              <span class="meta-label">Puntualidad Global:</span> <span class="meta-val">${pct_puntualidad}%</span>
            </div>
            <div>
              <span class="meta-label">Fecha y Hora de Emisión:</span> <span class="meta-val">${formatearFechaHoraBolivia(fecha_actual)}</span>
            </div>
          </div>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Registros Verificados</div>
                <div class="kpi-value">${total_registros}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #A7F3D0; background: #ECFDF5;">
                <div class="kpi-title" style="color: #065F46;">Puntualidad Global</div>
                <div class="kpi-value" style="color: #065F46;">${pct_puntualidad}%</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FDE68A; background: #FFFBEB;">
                <div class="kpi-title" style="color: #92400E;">Incidencias Retraso</div>
                <div class="kpi-value" style="color: #B45309;">${con_retraso.length}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Horas Acreditadas</div>
                <div class="kpi-value">${total_horas_hms}</div>
              </div>
            </div>
          </div>

          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 4%;">#</th>
                <th style="width: 28%;">Becario / Carnet</th>
                <th style="width: 11%;">Fecha</th>
                <th style="width: 9.5%;">Hora Prog.</th>
                <th style="width: 10.5%;">Hora GPS</th>
                <th style="width: 10%;">Horas</th>
                <th style="width: 10%;">Retraso</th>
                <th style="width: 17%;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr style="background: #F1F5F9; font-weight: bold;">
                <td colspan="5" style="text-align: right; padding: 6px;">TOTAL HORAS ACREDITADAS EN AUDITORÍA:</td>
                <td style="text-align: center; font-family: monospace; color: #063A6B;">${total_horas_hms}</td>
                <td colspan="2" style="text-align: center; font-size: 7.5px; color: #065F46;">ACREDITACIÓN AUDITADA</td>
              </tr>
            </tfoot>
          </table>

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Coordinación de Mentoría BUMAND</div>
              <div style="font-size: 7.5px; color: #64748B;">Mentoría y Seguimiento Institucional</div>
            </div>
            <div class="firma-col">
              <div class="firma-linea">Lic. Coordinación Nacional</div>
              <div style="font-size: 7.5px; color: #64748B;">Programa de Becas BUMAND</div>
            </div>
          </div>

          <div class="footer-nota">
            Expediente oficial consolidado generado por el Sistema BUMAND (v2.0) · Verificación de geocercas y marcaciones.
          </div>
        </body>
      </html>
    `;

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
    const nombre_archivo = `Consolidado_Asistencia_General_${(opciones.fecha_inicio || 'general').replace(/-/g, '_')}_a_${(opciones.fecha_fin || 'actual').replace(/-/g, '_')}.pdf`;

    return { bufer, nombre_archivo };
  }

  separarNombresYApellidos(nombre_completo: string): {
    nombres: string;
    apellidos: string;
  } {
    return separarNombresYApellidos(nombre_completo);
  }

  ordenarBecariosPorApellido<T extends { nombres: string; apellidos: string }>(
    lista: T[],
  ): T[] {
    return [...lista].sort((a, b) => {
      const cmp_apellidos = (a.apellidos || '').localeCompare(
        b.apellidos || '',
        'es',
        { sensitivity: 'base' },
      );
      if (cmp_apellidos !== 0) {
        return cmp_apellidos;
      }
      return (a.nombres || '').localeCompare(b.nombres || '', 'es', {
        sensitivity: 'base',
      });
    });
  }

  formatearMontoBoliviano(monto: number): string {
    const valor_seguro = Number.isFinite(Number(monto)) ? Number(monto) : 0;
    const redondeado = Math.round((valor_seguro + Number.EPSILON) * 100) / 100;
    const es_negativo = redondeado < 0;
    const [parte_entera, parte_decimal] = Math.abs(redondeado)
      .toFixed(2)
      .split('.');
    const entero_con_puntos = parte_entera.replace(
      /\B(?=(\d{3})+(?!\d))/g,
      '.',
    );
    return `${es_negativo ? '-' : ''}${entero_con_puntos},${parte_decimal}`;
  }

  resolverFirmantesInstitucionales(
    firmante_1?: string,
    firmante_2?: string,
  ): [FirmanteInstitucional, FirmanteInstitucional] {
    const clave_1 = String(firmante_1 || 'pamela')
      .trim()
      .toLowerCase() as ClaveFirmanteInstitucional;
    const clave_2 = String(firmante_2 || 'samuel')
      .trim()
      .toLowerCase() as ClaveFirmanteInstitucional;

    const resuelto_1 =
      CATALOGO_FIRMANTES_INSTITUCIONALES[clave_1] ||
      CATALOGO_FIRMANTES_INSTITUCIONALES.pamela;
    const resuelto_2 =
      CATALOGO_FIRMANTES_INSTITUCIONALES[clave_2] ||
      CATALOGO_FIRMANTES_INSTITUCIONALES.samuel;

    return [resuelto_1, resuelto_2];
  }

  resolverNombreMesPlanilla(opciones: {
    mes?: string;
    fecha_inicio?: string;
    fecha_fin?: string;
  }): string {
    const mes_bruto = (opciones.mes || '').trim();
    if (mes_bruto) {
      const coincidencia_anio_mes = mes_bruto.match(/^\d{4}-(\d{1,2})$/);
      if (coincidencia_anio_mes) {
        const indice = Number(coincidencia_anio_mes[1]);
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }

      const coincidencia_num = mes_bruto.match(/^(\d{1,2})$/);
      if (coincidencia_num) {
        const indice = Number(coincidencia_num[1]);
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }

      const encontrado = MESES_ESPANOL.find(
        (m) => m.toLowerCase() === mes_bruto.toLowerCase(),
      );
      if (encontrado) {
        return encontrado;
      }

      return (
        mes_bruto.charAt(0).toUpperCase() + mes_bruto.slice(1).toLowerCase()
      );
    }

    const fecha_fin_limpia = (opciones.fecha_fin || '').trim();
    const fecha_inicio_limpia = (opciones.fecha_inicio || '').trim();

    if (fecha_inicio_limpia && !fecha_fin_limpia) {
      const periodo_corte = obtenerPeriodoCorteDesdeFechaIso(fecha_inicio_limpia);
      if (periodo_corte) {
        const indice = Number(periodo_corte.slice(5, 7));
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }
    }

    if (fecha_fin_limpia && !fecha_inicio_limpia) {
      const periodo_corte = obtenerPeriodoCorteDesdeFechaIso(fecha_fin_limpia);
      if (periodo_corte) {
        const indice = Number(periodo_corte.slice(5, 7));
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }
    }

    if (fecha_inicio_limpia && fecha_fin_limpia) {
      const periodo_ini = obtenerPeriodoCorteDesdeFechaIso(fecha_inicio_limpia);
      const periodo_fin = obtenerPeriodoCorteDesdeFechaIso(fecha_fin_limpia);
      if (periodo_ini && periodo_fin && periodo_ini === periodo_fin) {
        const indice = Number(periodo_fin.slice(5, 7));
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }
    }

    const fecha_referencia = fecha_fin_limpia || fecha_inicio_limpia;
    if (fecha_referencia) {
      const coincidencia_fecha = fecha_referencia.match(/^\d{4}-(\d{1,2})/);
      if (coincidencia_fecha) {
        const indice = Number(coincidencia_fecha[1]);
        if (indice >= 1 && indice <= 12) {
          return MESES_ESPANOL[indice - 1];
        }
      }
    }

    const mes_corte =
      Number(obtenerPeriodoActualBolivia().split('-')[1]) ||
      obtenerFechaHoraBolivia().mes;
    return MESES_ESPANOL[mes_corte - 1];
  }

  resolverRangoFechasPlanilla(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
  }): { fecha_inicio?: string; fecha_fin?: string } {
    if (opciones.fecha_inicio || opciones.fecha_fin) {
      return {
        fecha_inicio: opciones.fecha_inicio,
        fecha_fin: opciones.fecha_fin,
      };
    }

    const mes_bruto = (opciones.mes || '').trim();
    if (mes_bruto) {
      const coincidencia = mes_bruto.match(/^(\d{4})-(\d{1,2})$/);
      if (coincidencia) {
        const anio = Number(coincidencia[1]);
        const mes_num = Number(coincidencia[2]);
        if (mes_num >= 1 && mes_num <= 12) {
          return obtenerRangoMesBolivia(anio, mes_num);
        }
      }

      const mes_norm = normalizarTextoPeriodo(mes_bruto);
      const idx_mes = MESES_ESPANOL.findIndex((m) =>
        mes_norm.includes(normalizarTextoPeriodo(m)),
      );
      if (idx_mes >= 0) {
        const match_anio = mes_bruto.match(/\b(20\d{2})\b/);
        const anio = match_anio
          ? Number(match_anio[1])
          : obtenerFechaHoraBolivia().anio;
        return obtenerRangoMesBolivia(anio, idx_mes + 1);
      }
    }

    return {};
  }

  generarDonacionRefrigerioHtml(opciones: {
    refrigerios?: Partial<Refrigerio>[];
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
    con_firma?: boolean | string;
    firmante_1?: string;
    firmante_2?: string;
  }): string {
    const incluir_firma =
      opciones.con_firma === true ||
      String(opciones.con_firma).toLowerCase() === 'true';
    const [firma_1, firma_2] = this.resolverFirmantesInstitucionales(
      opciones.firmante_1,
      opciones.firmante_2,
    );
    const mes_titulo = this.resolverNombreMesPlanilla(opciones);

    const mapa_responsables = new Map<
      string,
      { responsable: string; total_bs: number }
    >();

    for (const ref of opciones.refrigerios || []) {
      const estado_norm = String(ref.estado_reposicion || '').toLowerCase();
      if (estado_norm.includes('rechaz') || estado_norm.includes('anulad')) {
        continue;
      }

      const nombre_responsable = (
        ref.becario_receptor_devolucion_nombre ||
        ref.becario_encargado_1_nombre ||
        ref.becario_nombre ||
        (ref.responsable as { nombre?: string } | undefined)?.nombre ||
        ''
      ).trim();

      if (!nombre_responsable) {
        continue;
      }

      const monto_dev = Number(ref.monto_devolucion_bs);
      const costo_tot = Number(ref.costo_total_bs);
      const monto_fila =
        Number.isFinite(monto_dev) && monto_dev > 0
          ? monto_dev
          : Number.isFinite(costo_tot)
            ? costo_tot
            : 0;

      const clave = nombre_responsable.toLowerCase();
      const existente = mapa_responsables.get(clave);
      if (existente) {
        existente.total_bs = Number(
          (existente.total_bs + monto_fila).toFixed(2),
        );
      } else {
        mapa_responsables.set(clave, {
          responsable: nombre_responsable,
          total_bs: Number(monto_fila.toFixed(2)),
        });
      }
    }

    const filas = Array.from(mapa_responsables.values());
    const total_gasto = Number(
      filas.reduce((acc, f) => acc + f.total_bs, 0).toFixed(2),
    );

    const filas_html =
      filas.length > 0
        ? filas
            .map(
              (f, idx) => `
              <tr>
                <td class="col-num">${idx + 1}</td>
                <td class="col-responsable">${f.responsable}</td>
                <td class="col-monto">${this.formatearMontoBoliviano(f.total_bs)}</td>
                ${incluir_firma ? '<td class="col-firma"></td>' : ''}
              </tr>
            `,
            )
            .join('')
        : `
          <tr>
            <td class="col-num">-</td>
            <td class="col-responsable">Sin registros en el periodo</td>
            <td class="col-monto">${this.formatearMontoBoliviano(0)}</td>
            ${incluir_firma ? '<td class="col-firma"></td>' : ''}
          </tr>
        `;

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Donación para refrigerio BUMAN-D - ${mes_titulo}</title>
          <style>
            @page { size: A4 portrait; margin: 15mm 18mm; }
            body {
              font-family: Arial, Helvetica, sans-serif;
              color: #0F172A;
              margin: 0;
              padding: 0;
              font-size: 11px;
            }
            .encabezado {
              text-align: center;
              margin-bottom: 18px;
            }
            .titulo-principal {
              font-size: 15px;
              font-weight: bold;
              margin: 0 0 4px 0;
            }
            .subtitulo {
              font-size: 13px;
              font-weight: bold;
              margin: 0 0 4px 0;
            }
            .mes-titulo {
              font-size: 13px;
              font-weight: bold;
              margin: 0;
            }
            table.tabla-planilla {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              margin-top: 10px;
              margin-bottom: 16px;
            }
            table.tabla-planilla th {
              background-color: #D6E4EA;
              color: #0F172A;
              border: 1px solid #334155;
              padding: 8px 10px;
              font-size: 11px;
              font-weight: bold;
              text-align: center;
              word-break: break-word;
            }
            table.tabla-planilla td {
              border: 1px solid #334155;
              padding: ${incluir_firma ? '12px 10px' : '8px 10px'};
              font-size: 11px;
              vertical-align: middle;
              word-break: break-word;
              overflow-wrap: break-word;
            }
            .col-num {
              width: 45px;
              text-align: center;
            }
            .col-responsable {
              text-align: left;
            }
            .col-monto {
              width: 115px;
              text-align: right;
              font-variant-numeric: tabular-nums;
            }
            .col-firma {
              width: 160px;
            }
            tr.fila-total td {
              background-color: #D6E4EA;
              font-weight: bold;
              padding: 8px 10px;
            }
            .total-etiqueta {
              text-align: center;
              font-weight: bold;
            }
            .leyenda-pie {
              margin-top: 14px;
              margin-bottom: 58px;
              font-size: 11px;
              color: #0F172A;
            }
            .firmas-contenedor {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-top: 48px;
            }
            .firma-bloque {
              display: table-cell;
              width: 50%;
              text-align: center;
              padding: 0 22px;
              vertical-align: top;
            }
            .firma-linea {
              border-top: 1px solid #0F172A;
              padding-top: 6px;
              margin: 0 auto;
              width: 88%;
            }
            .firma-nombre {
              font-size: 10.5px;
              font-weight: bold;
              color: #0F172A;
              margin-bottom: 2px;
            }
            .firma-cargo {
              font-size: 9px;
              font-weight: bold;
              color: #1E293B;
              text-transform: uppercase;
              line-height: 1.25;
            }
          </style>
        </head>
        <body>
          <div class="encabezado">
            <div class="titulo-principal">Donación para refrigerio BUMAN-D</div>
            <div class="subtitulo">Reuniones Escuela de Líderes</div>
            <div class="mes-titulo">${mes_titulo}</div>
          </div>

          <table class="tabla-planilla">
            <thead>
              <tr>
                <th class="col-num">N°</th>
                <th>RESPONSABLE</th>
                <th class="col-monto" style="text-align: center;">TOTAL Bs.</th>
                ${incluir_firma ? '<th class="col-firma">FIRMA</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr class="fila-total">
                <td colspan="2" class="total-etiqueta">TOTAL GASTO POR REFRIGERIO</td>
                <td class="col-monto">${this.formatearMontoBoliviano(total_gasto)}</td>
                ${incluir_firma ? '<td class="col-firma"></td>' : ''}
              </tr>
            </tfoot>
          </table>

          <div class="leyenda-pie">
            El presente detalle consolida los gastos de refrigerio de las reuniones BUMAN-D.
          </div>

          <div class="firmas-contenedor">
            <div class="firma-bloque">
              <div class="firma-linea">
                <div class="firma-nombre">${firma_1.nombre}</div>
                <div class="firma-cargo">${firma_1.cargo}</div>
              </div>
            </div>
            <div class="firma-bloque">
              <div class="firma-linea">
                <div class="firma-nombre">${firma_2.nombre}</div>
                <div class="firma-cargo">${firma_2.cargo}</div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  async generarDonacionRefrigerioPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
    con_firma?: boolean | string;
    firmante_1?: string;
    firmante_2?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const rango = this.resolverRangoFechasPlanilla(opciones);
    let refrigerios: Refrigerio[] = [];

    if (
      this.refrigerio_repo &&
      typeof this.refrigerio_repo.createQueryBuilder === 'function'
    ) {
      const qb = this.refrigerio_repo
        .createQueryBuilder('ref')
        .leftJoinAndSelect('ref.responsable', 'responsable');

      if (rango.fecha_inicio && rango.fecha_fin) {
        qb.where('ref.fecha >= :inicio AND ref.fecha <= :fin', {
          inicio: rango.fecha_inicio,
          fin: rango.fecha_fin,
        });
      } else if (rango.fecha_inicio) {
        qb.where('ref.fecha >= :inicio', { inicio: rango.fecha_inicio });
      } else if (rango.fecha_fin) {
        qb.where('ref.fecha <= :fin', { fin: rango.fecha_fin });
      }

      qb.orderBy('ref.fecha', 'ASC').addOrderBy('ref.id', 'ASC');
      refrigerios = await qb.getMany();
    }

    const html = this.generarDonacionRefrigerioHtml({
      ...opciones,
      refrigerios,
    });
    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '15mm', right: '18mm', bottom: '15mm', left: '18mm' },
    });

    const mes_limpio = this.resolverNombreMesPlanilla(opciones).replace(
      /[^a-zA-Z0-9_-]/g,
      '',
    );
    const incluir_firma =
      opciones.con_firma === true ||
      String(opciones.con_firma).toLowerCase() === 'true';
    const sufijo_firma = incluir_firma ? 'ConFirma' : 'SinFirma';
    const nombre_archivo = `Donacion_Refrigerio_BUMAND_${mes_limpio}_${sufijo_firma}.pdf`;

    return { bufer, nombre_archivo };
  }

  private calcularConsolidadoDonacionTransporte(opciones: {
    becarios?: Partial<Becario>[];
    recorridos?: Partial<Recorrido>[];
    solicitudes?: Partial<SolicitudPasajes>[];
    multas?: Partial<Multa>[];
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
    con_firma?: boolean | string;
    descontar_multas?: boolean | string;
    firmante_1?: string;
    firmante_2?: string;
  }) {
    const incluir_firma =
      opciones.con_firma === true ||
      String(opciones.con_firma).toLowerCase() === 'true';
    const aplicar_descuento_multas = false;
    const [firma_1, firma_2] = this.resolverFirmantesInstitucionales(
      opciones.firmante_1,
      opciones.firmante_2,
    );
    const mes_titulo = this.resolverNombreMesPlanilla(opciones);

    const tarifa_centavos_por_id = new Map<number, number>();
    const tarifa_centavos_por_nombre = new Map<string, number>();
    const devolucion_centavos_sol_por_id = new Map<number, number>();
    const devolucion_centavos_sol_por_nombre = new Map<string, number>();

    const recorridos_lista = opciones.recorridos || [];
    const solicitudes_lista = opciones.solicitudes || [];

    if (recorridos_lista.length > 0) {
      const ids_recorridos_vistos = new Set<number>();
      for (const rec of recorridos_lista) {
        if (rec.id !== undefined && rec.id !== null) {
          const rec_id_num = Number(rec.id);
          if (Number.isFinite(rec_id_num) && rec_id_num > 0) {
            if (ids_recorridos_vistos.has(rec_id_num)) continue;
            ids_recorridos_vistos.add(rec_id_num);
          }
        }

        const tipo_actividad =
          rec.tipo_actividad ?? (rec as { tipoActividad?: string }).tipoActividad;
        if (!esActividadReembolsablePasaje(tipo_actividad)) {
          continue;
        }

        const estado_sol = String(
          rec.solicitud?.estado ||
            (rec as { estado?: string }).estado ||
            'aprobado',
        )
          .trim()
          .toLowerCase();
        if (estado_sol === EstadoSolicitud.RECHAZADO) {
          continue;
        }

        const tarifa_centavos = Math.round((Number(rec.tarifa) || 0) * 100);
        if (tarifa_centavos <= 0) {
          continue;
        }

        const becario_id =
          rec.solicitud?.becario_id ??
          rec.solicitud?.becario?.id ??
          (rec as { becario_id?: number }).becario_id;

        if (becario_id !== undefined && becario_id !== null) {
          const id_num = Number(becario_id);
          tarifa_centavos_por_id.set(
            id_num,
            (tarifa_centavos_por_id.get(id_num) || 0) + tarifa_centavos,
          );
        } else {
          const nombre_bec = (
            rec.solicitud?.becario?.nombre ||
            rec.solicitud?.becario?.usuario?.nombre ||
            (rec.solicitud?.datos_becario as { nombre?: string } | undefined)
              ?.nombre ||
            (rec as { becario_nombre?: string }).becario_nombre ||
            ''
          )
            .trim()
            .toLowerCase();
          if (nombre_bec) {
            tarifa_centavos_por_nombre.set(
              nombre_bec,
              (tarifa_centavos_por_nombre.get(nombre_bec) || 0) + tarifa_centavos,
            );
          }
        }
      }
    } else if (solicitudes_lista.length > 0) {
      for (const sol of solicitudes_lista) {
        const estado_sol = String(sol.estado || 'aprobado').trim().toLowerCase();
        if (estado_sol === EstadoSolicitud.RECHAZADO) {
          continue;
        }

        const recorridos_sol = Array.isArray(sol.recorridos) ? sol.recorridos : [];
        const tiene_recorridos_cargados = recorridos_sol.length > 0;
        let monto_80_centavos = 0;

        if (tiene_recorridos_cargados) {
          const tarifa_reemb_centavos = recorridos_sol
            .filter((r) =>
              esActividadReembolsablePasaje(
                r.tipo_actividad ?? (r as { tipoActividad?: string }).tipoActividad,
              ),
            )
            .reduce((acc, r) => acc + Math.round((Number(r.tarifa) || 0) * 100), 0);
          monto_80_centavos = Math.round((tarifa_reemb_centavos * 80) / 100);
        } else {
          const monto_dev = Number(sol.monto_devolucion);
          const monto_tot = Number(sol.monto_total);
          if (Number.isFinite(monto_dev) && monto_dev > 0) {
            monto_80_centavos = Math.round(monto_dev * 100);
          } else if (Number.isFinite(monto_tot) && monto_tot > 0) {
            monto_80_centavos = Math.round((Math.round(monto_tot * 100) * 80) / 100);
          }
        }

        if (monto_80_centavos <= 0) continue;

        const becario_id = sol.becario_id ?? sol.becario?.id;
        if (becario_id !== undefined && becario_id !== null) {
          const id_num = Number(becario_id);
          devolucion_centavos_sol_por_id.set(
            id_num,
            (devolucion_centavos_sol_por_id.get(id_num) || 0) + monto_80_centavos,
          );
        } else {
          const nombre_bec = (
            sol.becario?.nombre ||
            sol.becario?.usuario?.nombre ||
            (sol.datos_becario as { nombre?: string } | undefined)?.nombre ||
            ''
          )
            .trim()
            .toLowerCase();
          if (nombre_bec) {
            devolucion_centavos_sol_por_nombre.set(
              nombre_bec,
              (devolucion_centavos_sol_por_nombre.get(nombre_bec) || 0) + monto_80_centavos,
            );
          }
        }
      }
    }

    const multas_centavos_por_id = new Map<number, number>();
    if (aplicar_descuento_multas) {
      for (const multa of opciones.multas || []) {
        const monto_m = Math.max(0, Number(multa.monto_bs || 0));
        if (monto_m <= 0) continue;
        const id_bec =
          multa.becario_id ??
          (multa.becario as { id?: number } | undefined)?.id;
        if (id_bec !== undefined && id_bec !== null) {
          const id_num = Number(id_bec);
          multas_centavos_por_id.set(
            id_num,
            (multas_centavos_por_id.get(id_num) || 0) + Math.round(monto_m * 100),
          );
        }
      }
    }

    const filas_becarios = (opciones.becarios || []).map((bec) => {
      const nombre_completo = (
        bec.nombre ||
        bec.usuario?.nombre ||
        ''
      ).trim();
      const { nombres, apellidos } =
        this.separarNombresYApellidos(nombre_completo);
      const tarifa_id =
        bec.id !== undefined && bec.id !== null
          ? tarifa_centavos_por_id.get(Number(bec.id)) || 0
          : 0;
      const tarifa_nombre = nombre_completo
        ? tarifa_centavos_por_nombre.get(nombre_completo.toLowerCase()) || 0
        : 0;
      const dev_sol_id =
        bec.id !== undefined && bec.id !== null
          ? devolucion_centavos_sol_por_id.get(Number(bec.id)) || 0
          : 0;
      const dev_sol_nombre = nombre_completo
        ? devolucion_centavos_sol_por_nombre.get(nombre_completo.toLowerCase()) || 0
        : 0;

      const monto_80_centavos =
        Math.round(((tarifa_id + tarifa_nombre) * 80) / 100) +
        dev_sol_id +
        dev_sol_nombre;
      const monto_80_bs = monto_80_centavos / 100;
      const multas_centavos =
        aplicar_descuento_multas && bec.id !== undefined && bec.id !== null
          ? multas_centavos_por_id.get(Number(bec.id)) || 0
          : 0;
      const multas_bs = multas_centavos / 100;
      const liquido_pagable_centavos = aplicar_descuento_multas
        ? Math.max(0, monto_80_centavos - multas_centavos)
        : monto_80_centavos;
      const liquido_pagable_bs = liquido_pagable_centavos / 100;

      return {
        id: bec.id,
        nombres,
        apellidos,
        total_bs: monto_80_bs,
        monto_80_bs,
        monto_80_centavos,
        multas_bs,
        multas_centavos,
        liquido_pagable_bs,
        liquido_pagable_centavos,
      };
    });

    const filas_ordenadas = this.ordenarBecariosPorApellido(filas_becarios);
    const total_80_centavos = filas_ordenadas.reduce(
      (acc, f) => acc + f.monto_80_centavos,
      0,
    );
    const total_multas_centavos = filas_ordenadas.reduce(
      (acc, f) => acc + f.multas_centavos,
      0,
    );
    const total_liquido_centavos = filas_ordenadas.reduce(
      (acc, f) => acc + f.liquido_pagable_centavos,
      0,
    );
    const total_general = total_80_centavos / 100;
    const total_multas_general = total_multas_centavos / 100;
    const total_liquido_general = total_liquido_centavos / 100;
    const leyenda_pie_texto = aplicar_descuento_multas
      ? 'El presente detalle consolida los gastos de transporte de los BUMAN-D para el cumplimiento de sus Prácticas Pre Profesionales, aplicando el descuento reglamentario por multas de asistencia vigentes sobre el 80% reconocido.'
      : 'El presente detalle consolida los gastos de transporte de los BUMAN-D para el cumplimiento de sus Prácticas Pre Profesionales.';

    return {
      incluir_firma,
      aplicar_descuento_multas,
      firma_1,
      firma_2,
      mes_titulo,
      filas_ordenadas,
      total_general,
      total_multas_general,
      total_liquido_general,
      leyenda_pie_texto,
    };
  }

  generarDonacionTransporteHtml(opciones: {
    becarios?: Partial<Becario>[];
    recorridos?: Partial<Recorrido>[];
    solicitudes?: Partial<SolicitudPasajes>[];
    multas?: Partial<Multa>[];
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
    con_firma?: boolean | string;
    descontar_multas?: boolean | string;
    firmante_1?: string;
    firmante_2?: string;
  }): string {
    const {
      incluir_firma,
      aplicar_descuento_multas,
      firma_1,
      firma_2,
      mes_titulo,
      filas_ordenadas,
      total_general,
      total_multas_general,
      total_liquido_general,
      leyenda_pie_texto,
    } = this.calcularConsolidadoDonacionTransporte(opciones);

    const filas_html = filas_ordenadas
      .map((f, idx) =>
        aplicar_descuento_multas
          ? `
        <tr>
          <td class="col-num">${idx + 1}</td>
          <td class="col-nombres">${f.nombres}</td>
          <td class="col-apellidos">${f.apellidos}</td>
          <td class="col-monto">${this.formatearMontoBoliviano(f.monto_80_bs)}</td>
          <td class="col-monto col-multa">${this.formatearMontoBoliviano(f.multas_bs)}</td>
          <td class="col-monto col-liquido">${this.formatearMontoBoliviano(f.liquido_pagable_bs)}</td>
          ${incluir_firma ? '<td class="col-firma"></td>' : ''}
        </tr>
      `
          : `
        <tr>
          <td class="col-num">${idx + 1}</td>
          <td class="col-nombres">${f.nombres}</td>
          <td class="col-apellidos">${f.apellidos}</td>
          <td class="col-monto">${this.formatearMontoBoliviano(f.total_bs)}</td>
          ${incluir_firma ? '<td class="col-firma"></td>' : ''}
        </tr>
      `,
      )
      .join('');

    const columnas_encabezado_html = aplicar_descuento_multas
      ? `
                <th class="col-monto" style="text-align: center;">80% Reconocido Bs.</th>
                <th class="col-monto" style="text-align: center;">(-) Multas Bs.</th>
                <th class="col-monto" style="text-align: center;">Líquido Pagable Bs.</th>`
      : `
                <th class="col-monto" style="text-align: center;">Total Gral por c/u Bs.</th>`;

    const celdas_totales_html = aplicar_descuento_multas
      ? `
                <td class="col-monto">${this.formatearMontoBoliviano(total_general)}</td>
                <td class="col-monto col-multa">${this.formatearMontoBoliviano(total_multas_general)}</td>
                <td class="col-monto col-liquido">${this.formatearMontoBoliviano(total_liquido_general)}</td>`
      : `
                <td class="col-monto">${this.formatearMontoBoliviano(total_general)}</td>`;

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Donación para transporte BUMAN-D - ${mes_titulo}</title>
          <style>
            @page { size: A4 portrait; margin: 10mm 14mm; }
            body {
              font-family: Arial, Helvetica, sans-serif;
              color: #0F172A;
              margin: 0;
              padding: 0;
              font-size: 9.5px;
            }
            .encabezado {
              text-align: center;
              margin-bottom: 10px;
            }
            .titulo-principal {
              font-size: 14px;
              font-weight: bold;
              margin: 0 0 3px 0;
            }
            .mes-titulo {
              font-size: 12.5px;
              font-weight: bold;
              margin: 0;
            }
            table.tabla-planilla {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              margin-top: 6px;
              margin-bottom: 10px;
            }
            table.tabla-planilla th {
              background-color: #D6E4EA;
              color: #0F172A;
              border: 1px solid #334155;
              padding: 5px 6px;
              font-size: 9px;
              font-weight: bold;
              text-align: center;
              word-break: break-word;
            }
            table.tabla-planilla td {
              border: 1px solid #334155;
              padding: ${incluir_firma ? '4.5px 6px' : '3.5px 6px'};
              height: ${incluir_firma ? '17px' : '14px'};
              font-size: 9px;
              vertical-align: middle;
              word-break: break-word;
              overflow-wrap: break-word;
            }
            .col-num {
              width: 32px;
              text-align: center;
            }
            .col-nombres {
              text-align: left;
            }
            .col-apellidos {
              text-align: left;
            }
            .col-monto {
              width: ${aplicar_descuento_multas ? '88px' : '115px'};
              text-align: right;
              font-variant-numeric: tabular-nums;
            }
            .col-multa {
              color: #B45309;
            }
            .col-liquido {
              color: #065F46;
              font-weight: bold;
            }
            .col-firma {
              width: 135px;
            }
            tr.fila-total td {
              background-color: #D6E4EA;
              font-weight: bold;
              padding: 5px 6px;
            }
            .total-etiqueta {
              text-align: center;
              font-weight: bold;
            }
            .leyenda-pie {
              margin-top: 8px;
              margin-bottom: 38px;
              font-size: 9.5px;
              color: #0F172A;
            }
            .firmas-contenedor {
              width: 100%;
              display: table;
              table-layout: fixed;
              margin-top: 48px;
              page-break-inside: avoid;
            }
            .firma-bloque {
              display: table-cell;
              width: 50%;
              text-align: center;
              padding: 0 20px;
              vertical-align: top;
            }
            .firma-linea {
              border-top: 1px solid #0F172A;
              padding-top: 5px;
              margin: 0 auto;
              width: 88%;
            }
            .firma-nombre {
              font-size: 10px;
              font-weight: bold;
              color: #0F172A;
              margin-bottom: 2px;
            }
            .firma-cargo {
              font-size: 8.5px;
              font-weight: bold;
              color: #1E293B;
              text-transform: uppercase;
              line-height: 1.2;
            }
          </style>
        </head>
        <body>
          <div class="encabezado">
            <div class="titulo-principal">Donación para transporte BUMAN-D</div>
            <div class="mes-titulo">${mes_titulo}</div>
          </div>

          <table class="tabla-planilla">
            <thead>
              <tr>
                <th class="col-num">N°</th>
                <th>NOMBRES</th>
                <th>APELLIDOS</th>
                ${columnas_encabezado_html}
                ${incluir_firma ? '<th class="col-firma">FIRMA</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${filas_html}
            </tbody>
            <tfoot>
              <tr class="fila-total">
                <td colspan="3" class="total-etiqueta">Total General Bs.</td>
                ${celdas_totales_html}
                ${incluir_firma ? '<td class="col-firma"></td>' : ''}
              </tr>
            </tfoot>
          </table>

          <div class="leyenda-pie">
            ${leyenda_pie_texto}
          </div>

          <div class="firmas-contenedor">
            <div class="firma-bloque">
              <div class="firma-linea">
                <div class="firma-nombre">${firma_1.nombre}</div>
                <div class="firma-cargo">${firma_1.cargo}</div>
              </div>
            </div>
            <div class="firma-bloque">
              <div class="firma-linea">
                <div class="firma-nombre">${firma_2.nombre}</div>
                <div class="firma-cargo">${firma_2.cargo}</div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  async generarDonacionTransportePdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
    mes?: string;
    con_firma?: boolean | string;
    descontar_multas?: boolean | string;
    firmante_1?: string;
    firmante_2?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    const rango = this.resolverRangoFechasPlanilla(opciones);
    const aplicar_descuento_multas = false;
    const parseado_mes = opciones.mes ? this.parsearMes(opciones.mes) : null;
    const variantes_periodo = parseado_mes
      ? construirVariantesPeriodo(parseado_mes.anio, parseado_mes.mes_num)
      : null;

    let becarios: Becario[] = [];
    if (this.becario_repo && typeof this.becario_repo.find === 'function') {
      becarios = await this.becario_repo.find({
        relations: { usuario: true },
      });
    }

    let recorridos: Recorrido[] = [];
    let hubo_recorridos_db = false;
    if (
      this.recorrido_repo &&
      typeof this.recorrido_repo.createQueryBuilder === 'function'
    ) {
      const qb = this.recorrido_repo
        .createQueryBuilder('r')
        .leftJoinAndSelect('r.solicitud', 'sol')
        .leftJoinAndSelect('sol.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu');

      if (rango.fecha_inicio && rango.fecha_fin) {
        if (variantes_periodo && variantes_periodo.size > 0) {
          qb.where(
            "((r.fecha >= :inicio AND r.fecha <= :fin) OR LOWER(TRIM(COALESCE(sol.periodo, ''))) IN (:...periodos))",
            {
              inicio: rango.fecha_inicio,
              fin: rango.fecha_fin,
              periodos: Array.from(variantes_periodo),
            },
          );
        } else {
          qb.where('r.fecha >= :inicio AND r.fecha <= :fin', {
            inicio: rango.fecha_inicio,
            fin: rango.fecha_fin,
          });
        }
      } else if (rango.fecha_inicio) {
        qb.where('r.fecha >= :inicio', { inicio: rango.fecha_inicio });
      } else if (rango.fecha_fin) {
        qb.where('r.fecha <= :fin', { fin: rango.fecha_fin });
      }

      qb.andWhere(
        "COALESCE(LOWER(CAST(sol.estado AS TEXT)), '') <> :estadoRechazado",
        { estadoRechazado: EstadoSolicitud.RECHAZADO },
      );

      qb.orderBy('r.fecha', 'ASC').addOrderBy('r.id', 'ASC');
      const recorridos_db = await qb.getMany();
      hubo_recorridos_db = recorridos_db.length > 0;
      recorridos = recorridos_db.filter((r) => {
        const estado_sol = String(r.solicitud?.estado || '').trim().toLowerCase();
        if (estado_sol === EstadoSolicitud.RECHAZADO) {
          return false;
        }
        return esActividadReembolsablePasaje(
          r.tipo_actividad || (r as { tipoActividad?: string }).tipoActividad,
        );
      });
    }

    let solicitudes: SolicitudPasajes[] = [];
    if (
      !hubo_recorridos_db &&
      recorridos.length === 0 &&
      this.solicitud_pasajes_repo &&
      typeof this.solicitud_pasajes_repo.createQueryBuilder === 'function'
    ) {
      const qb_sol = this.solicitud_pasajes_repo
        .createQueryBuilder('sol')
        .leftJoinAndSelect('sol.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu')
        .leftJoinAndSelect('sol.recorridos', 'rec');

      if (variantes_periodo && variantes_periodo.size > 0 && rango.fecha_inicio && rango.fecha_fin) {
        qb_sol.where(
          "(LOWER(TRIM(COALESCE(sol.periodo, ''))) IN (:...periodos) OR (sol.created_at >= :inicio AND sol.created_at <= :fin))",
          {
            periodos: Array.from(variantes_periodo),
            inicio: rango.fecha_inicio,
            fin: rango.fecha_fin,
          },
        );
      } else if (rango.fecha_inicio && rango.fecha_fin) {
        qb_sol.where('sol.created_at >= :inicio AND sol.created_at <= :fin', {
          inicio: rango.fecha_inicio,
          fin: rango.fecha_fin,
        });
      } else if (variantes_periodo && variantes_periodo.size > 0) {
        qb_sol.where("LOWER(TRIM(COALESCE(sol.periodo, ''))) IN (:...periodos)", {
          periodos: Array.from(variantes_periodo),
        });
      } else if (opciones.mes) {
        qb_sol.where('sol.periodo = :periodo', { periodo: opciones.mes });
      }

      qb_sol.andWhere(
        "COALESCE(LOWER(CAST(sol.estado AS TEXT)), '') <> :estadoRechazado",
        { estadoRechazado: EstadoSolicitud.RECHAZADO },
      );

      solicitudes = await qb_sol.getMany();
    }

    const multas: Multa[] = [];
    const opciones_consolidado = {
      ...opciones,
      descontar_multas: aplicar_descuento_multas,
      becarios,
      recorridos,
      solicitudes,
      multas,
    };

    const consolidado = this.calcularConsolidadoDonacionTransporte(opciones_consolidado);
    const html = this.generarDonacionTransporteHtml(opciones_consolidado);

    const fecha_bo = obtenerFechaHoraBolivia();
    const datos_nativo_transporte: DatosPdfDonacionTransporte = {
      mes_titulo: consolidado.mes_titulo,
      incluir_firma: consolidado.incluir_firma,
      filas: consolidado.filas_ordenadas.map((f, idx) => ({
        numero: idx + 1,
        nombres: f.nombres,
        apellidos: f.apellidos,
        total_bs_formateado: this.formatearMontoBoliviano(f.total_bs),
      })),
      total_general_formateado: this.formatearMontoBoliviano(consolidado.total_general),
      leyenda_pie: consolidado.leyenda_pie_texto,
      firmante_1_nombre: consolidado.firma_1.nombre,
      firmante_1_cargo: consolidado.firma_1.cargo,
      firmante_2_nombre: consolidado.firma_2.nombre,
      firmante_2_cargo: consolidado.firma_2.cargo,
      fecha_emision: `${String(fecha_bo.dia).padStart(2, '0')}/${String(fecha_bo.mes).padStart(2, '0')}/${fecha_bo.anio}`,
    };

    const bufer = await this.generarPdf(
      html,
      {
        format: 'A4',
        landscape: false,
        margin: { top: '10mm', right: '14mm', bottom: '10mm', left: '14mm' },
      },
      () => generarPdfDonacionTransporteNativo(datos_nativo_transporte),
    );

    const mes_limpio = this.resolverNombreMesPlanilla(opciones).replace(
      /[^a-zA-Z0-9_-]/g,
      '',
    );
    const incluir_firma =
      opciones.con_firma === true ||
      String(opciones.con_firma).toLowerCase() === 'true';
    const sufijo_firma = incluir_firma ? 'ConFirma' : 'SinFirma';
    const sufijo_multas = aplicar_descuento_multas ? '_ConDescuentoMultas' : '';
    const nombre_archivo = `Donacion_Transporte_BUMAND_${mes_limpio}_${sufijo_firma}${sufijo_multas}.pdf`;

    return { bufer, nombre_archivo };
  }

  /**
   * Genera el HTML del Reporte de Asistencia de Escuela de Líderes para TODOS los becarios,
   * enlazado con Multas y Permisos (hora oficial de entrada: 14:30 en todo campo)
   */
  generarAsistenciaEscuelaLideresHtml(datos: {
    fecha_inicio?: string;
    fecha_fin?: string;
    becarios?: Becario[];
    registros: RegistroAsistencia[];
    multas: Multa[];
    justificaciones: Justificacion[];
  }): string {
    const fecha_actual = new Date();
    const HORA_OFICIAL_LIDERES = '14:30';
    const rango_texto =
      datos.fecha_inicio && datos.fecha_fin
        ? `${datos.fecha_inicio} al ${datos.fecha_fin}`
        : datos.fecha_inicio
          ? `Desde ${datos.fecha_inicio}`
          : datos.fecha_fin
            ? `Hasta ${datos.fecha_fin}`
            : 'Historial Semestral Vigente';

    const escapar = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const normalizarFecha = (f: Date | string | null | undefined): string => {
      if (!f) return '';
      if (f instanceof Date) return f.toISOString().split('T')[0];
      return String(f).split('T')[0];
    };

    const formatearBs = (valor: number): string =>
      Number(valor || 0).toLocaleString('es-BO', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

    // Indexar multas por asistencia_id y por (becario_id + fecha)
    const multas_por_asistencia = new Map<number, Multa[]>();
    const multas_por_becario_fecha = new Map<string, Multa[]>();
    const multas_usadas = new Set<number>();

    for (const m of datos.multas || []) {
      if (m.asistencia_id) {
        const lista = multas_por_asistencia.get(m.asistencia_id) || [];
        lista.push(m);
        multas_por_asistencia.set(m.asistencia_id, lista);
      }
      const clave_bf = `${m.becario_id}|${normalizarFecha(m.fecha_aplicacion)}`;
      const lista_bf = multas_por_becario_fecha.get(clave_bf) || [];
      lista_bf.push(m);
      multas_por_becario_fecha.set(clave_bf, lista_bf);
    }

    // Indexar justificaciones (permisos) por referencia_id y por (becario_id + fecha_incidencia)
    const just_por_ref = new Map<number, Justificacion[]>();
    const just_por_becario_fecha = new Map<string, Justificacion[]>();
    const just_usadas = new Set<string>();

    const claveUnicaJustificacion = (j: Justificacion, idx: number): string =>
      j.id
        ? `id:${j.id}`
        : `alt:${j.becario_id}|${normalizarFecha(j.fecha_incidencia)}|${j.motivo || ''}|${j.estado || ''}|${idx}`;

    (datos.justificaciones || []).forEach((j, idx) => {
      if (j.referencia_id) {
        const lista_ref = just_por_ref.get(j.referencia_id) || [];
        lista_ref.push(j);
        just_por_ref.set(j.referencia_id, lista_ref);
      }
      const clave_jf = `${j.becario_id}|${normalizarFecha(j.fecha_incidencia)}`;
      const lista_jf = just_por_becario_fecha.get(clave_jf) || [];
      lista_jf.push(j);
      just_por_becario_fecha.set(clave_jf, lista_jf);
      void idx;
    });

    interface PermisoConsolidadoLideres {
      fecha: string;
      estado: string;
      motivo: string;
      aprobado: boolean;
      rechazado: boolean;
    }

    interface MarcacionConsolidadaLideres {
      fecha: string;
      hora_gps: string;
      hubo_marcacion: boolean;
    }

    interface FilaConsolidadaBecarioLideres {
      numero: number;
      becario_id: number;
      becario_nombre: string;
      ci: string;
      fechas: string[];
      marcaciones: MarcacionConsolidadaLideres[];
      sesiones_marcadas: number;
      puntuales: number;
      retraso_total_m: number;
      permisos: PermisoConsolidadoLideres[];
      multas_cantidad: number;
      multa_bs: number;
      multas_motivos: string[];
      estado_final: string;
      clase_estado: string;
    }

    const filas_por_becario = new Map<number, FilaConsolidadaBecarioLideres>();

    const obtenerOCrearFilaBecario = (
      becario_id: number,
      becario_nombre: string,
      ci: string,
    ): FilaConsolidadaBecarioLideres => {
      const existente = filas_por_becario.get(becario_id);
      if (existente) {
        if (
          (!existente.ci || existente.ci === 'S/C') &&
          ci &&
          ci !== 'S/C'
        ) {
          existente.ci = ci;
        }
        return existente;
      }
      const nueva: FilaConsolidadaBecarioLideres = {
        numero: 0,
        becario_id,
        becario_nombre,
        ci: ci || 'S/C',
        fechas: [],
        marcaciones: [],
        sesiones_marcadas: 0,
        puntuales: 0,
        retraso_total_m: 0,
        permisos: [],
        multas_cantidad: 0,
        multa_bs: 0,
        multas_motivos: [],
        estado_final: 'Puntual Conforme',
        clase_estado: 'badge-exito',
      };
      filas_por_becario.set(becario_id, nueva);
      return nueva;
    };

    const agregarFechaUnica = (fila: FilaConsolidadaBecarioLideres, fecha: string): void => {
      if (fecha && fecha !== '—' && !fila.fechas.includes(fecha)) {
        fila.fechas.push(fecha);
      }
    };

    const agregarPermisoConsolidado = (
      fila: FilaConsolidadaBecarioLideres,
      fecha: string,
      estado_raw: string | null | undefined,
      motivo_raw: string | null | undefined,
    ): void => {
      const estado_norm = String(estado_raw || '').toLowerCase();
      const aprobado =
        estado_norm === 'aprobada' ||
        estado_norm === 'aprobado' ||
        estado_norm === 'aprobado_administracion' ||
        estado_norm === 'aprobada_administracion';
      const rechazado = estado_norm === 'rechazada' || estado_norm === 'rechazado';
      const estado_limpio = formatearEstadoLimpioPdf(estado_raw, 'PENDIENTE');
      const motivo_limpio = String(motivo_raw || 'Permiso solicitado').trim() || 'Permiso solicitado';
      const ya_existe = fila.permisos.some(
        (p) =>
          p.fecha === fecha &&
          p.estado === estado_limpio &&
          p.motivo.toLowerCase() === motivo_limpio.toLowerCase(),
      );
      if (!ya_existe) {
        fila.permisos.push({
          fecha,
          estado: estado_limpio,
          motivo: motivo_limpio,
          aprobado,
          rechazado,
        });
      }
    };

    const indices_just = new Map<Justificacion, number>();
    (datos.justificaciones || []).forEach((j, idx) => indices_just.set(j, idx));

    for (const r of datos.registros || []) {
      const fecha_str =
        normalizarFecha(r.fecha) ||
        datos.fecha_inicio ||
        obtenerFechaHoraBolivia().fecha_iso;
      const nombre = r.becario?.usuario?.nombre || `Becario #${r.becario_id}`;
      const ci = r.becario?.ci || 'S/C';
      const clave_bf = `${r.becario_id}|${fecha_str}`;

      const permisos_asoc = [
        ...(just_por_ref.get(r.id) || []),
        ...(just_por_becario_fecha.get(clave_bf) || []),
      ].filter((j, idx, arr) => {
        const clave = claveUnicaJustificacion(j, indices_just.get(j) ?? idx);
        return (
          arr.findIndex(
            (x, i) => claveUnicaJustificacion(x, indices_just.get(x) ?? i) === clave,
          ) === idx
        );
      });
      for (const j of permisos_asoc) {
        just_usadas.add(claveUnicaJustificacion(j, indices_just.get(j) ?? 0));
      }

      const multas_asoc = [
        ...(multas_por_asistencia.get(r.id) || []),
        ...(multas_por_becario_fecha.get(clave_bf) || []),
      ].filter((m, idx, arr) => arr.findIndex((x) => x.id === m.id) === idx);
      for (const m of multas_asoc) {
        if (m.id) multas_usadas.add(m.id);
      }

      const multa_total = multas_asoc.reduce((acc, m) => acc + (Number(m.monto_bs) || 0), 0);
      const retraso_m = Number(r.minutos_retraso) || 0;

      const fila = obtenerOCrearFilaBecario(r.becario_id, nombre, ci);
      agregarFechaUnica(fila, fecha_str);
      fila.marcaciones.push({
        fecha: fecha_str,
        hora_gps: r.hora_ingreso || '—',
        hubo_marcacion: true,
      });
      fila.sesiones_marcadas += 1;
      if (retraso_m === 0 && multa_total === 0) {
        fila.puntuales += 1;
      }
      fila.retraso_total_m += retraso_m;

      for (const j of permisos_asoc) {
        agregarPermisoConsolidado(fila, fecha_str, j.estado, j.motivo);
      }
      for (const m of multas_asoc) {
        const monto = Number(m.monto_bs) || 0;
        if (monto > 0) {
          fila.multas_cantidad += 1;
          fila.multa_bs = Number((fila.multa_bs + monto).toFixed(2));
          if (m.motivo && !fila.multas_motivos.includes(m.motivo)) {
            fila.multas_motivos.push(m.motivo);
          }
        }
      }
    }

    // Consolidar permisos de Escuela de Líderes sin marcación de asistencia en esa fecha en la misma fila del becario
    (datos.justificaciones || []).forEach((j, idx) => {
      const clave_j = claveUnicaJustificacion(j, idx);
      if (just_usadas.has(clave_j)) return;
      just_usadas.add(clave_j);

      const fecha_str = normalizarFecha(j.fecha_incidencia) || '—';
      const nombre = j.becario?.usuario?.nombre || `Becario #${j.becario_id}`;
      const ci = j.becario?.ci || 'S/C';
      const clave_bf = `${j.becario_id}|${fecha_str}`;
      const multas_asoc = (multas_por_becario_fecha.get(clave_bf) || []).filter(
        (m) => !m.id || !multas_usadas.has(m.id),
      );
      for (const m of multas_asoc) {
        if (m.id) multas_usadas.add(m.id);
      }

      const fila = obtenerOCrearFilaBecario(j.becario_id, nombre, ci);
      agregarFechaUnica(fila, fecha_str);
      fila.marcaciones.push({
        fecha: fecha_str,
        hora_gps: 'Sin marcación',
        hubo_marcacion: false,
      });
      agregarPermisoConsolidado(fila, fecha_str, j.estado, j.motivo);

      for (const m of multas_asoc) {
        const monto = Number(m.monto_bs) || 0;
        if (monto > 0) {
          fila.multas_cantidad += 1;
          fila.multa_bs = Number((fila.multa_bs + monto).toFixed(2));
          if (m.motivo && !fila.multas_motivos.includes(m.motivo)) {
            fila.multas_motivos.push(m.motivo);
          }
        }
      }
    });

    // Consolidar multas de Escuela de Líderes sin marcación asociada (ej. inasistencia) en la misma fila del becario
    for (const m of datos.multas || []) {
      if (m.id && multas_usadas.has(m.id)) continue;
      const monto = Number(m.monto_bs) || 0;
      if (monto <= 0) continue;
      const fecha_str = normalizarFecha(m.fecha_aplicacion) || '—';
      const nombre = m.becario?.usuario?.nombre || `Becario #${m.becario_id}`;
      const ci = m.becario?.ci || 'S/C';

      const fila = obtenerOCrearFilaBecario(m.becario_id, nombre, ci);
      agregarFechaUnica(fila, fecha_str);
      fila.marcaciones.push({
        fecha: fecha_str,
        hora_gps: 'Inasistencia / Sanción',
        hubo_marcacion: false,
      });
      fila.retraso_total_m += Number(m.minutos_retraso) || 0;
      fila.multas_cantidad += 1;
      fila.multa_bs = Number((fila.multa_bs + monto).toFixed(2));
      const motivo_multa = m.motivo || 'Multa de asistencia';
      if (!fila.multas_motivos.includes(motivo_multa)) {
        fila.multas_motivos.push(motivo_multa);
      }
    }

    const filas_consolidadas = Array.from(filas_por_becario.values())
      .map((fila) => {
        fila.fechas.sort((a, b) => a.localeCompare(b));
        fila.marcaciones.sort((a, b) => a.fecha.localeCompare(b.fecha));
        fila.permisos.sort((a, b) => a.fecha.localeCompare(b.fecha));

        const tiene_permiso_aprobado = fila.permisos.some((p) => p.aprobado);
        const tiene_permiso_rechazado = fila.permisos.some((p) => p.rechazado);
        const tiene_permiso = fila.permisos.length > 0;

        if (fila.multa_bs > 0) {
          fila.estado_final = `Multa Aplicada (Bs ${formatearBs(fila.multa_bs)})`;
          fila.clase_estado = 'badge-error';
        } else if (tiene_permiso_rechazado && !tiene_permiso_aprobado) {
          fila.estado_final = 'Permiso Rechazado';
          fila.clase_estado = 'badge-error';
        } else if (tiene_permiso_aprobado) {
          if (fila.retraso_total_m > 0) {
            fila.estado_final = 'Tardanza Justificada';
          } else if (fila.sesiones_marcadas > 0) {
            fila.estado_final = 'Con Permiso Aprobado';
          } else {
            fila.estado_final = 'Permiso Aprobado';
          }
          fila.clase_estado = 'badge-info';
        } else if (tiene_permiso) {
          fila.estado_final = 'Permiso En Revisión';
          fila.clase_estado = 'badge-alerta';
        } else if (fila.retraso_total_m > 0) {
          fila.estado_final = `Tardanza (+${fila.retraso_total_m}m)`;
          fila.clase_estado = 'badge-alerta';
        } else {
          fila.estado_final = 'Puntual Conforme';
          fila.clase_estado = 'badge-exito';
        }

        return fila;
      })
      .sort((a, b) =>
        a.becario_nombre.localeCompare(b.becario_nombre, 'es', {
          sensitivity: 'base',
        }),
      );

    filas_consolidadas.forEach((f, idx) => {
      f.numero = idx + 1;
    });

    const ids_nomina = new Set<number>();
    for (const b of datos.becarios || []) {
      const nombre = b.usuario?.nombre?.trim() || (b as { nombre?: string }).nombre?.trim();
      if (!nombre) continue;
      ids_nomina.add(b.id);
    }
    for (const f of filas_consolidadas) {
      ids_nomina.add(f.becario_id);
    }

    const total_becarios = ids_nomina.size;
    const total_sesiones = filas_consolidadas.reduce((acc, r) => acc + r.sesiones_marcadas, 0);
    const total_puntuales = filas_consolidadas.reduce((acc, r) => acc + r.puntuales, 0);
    const pct_puntualidad =
      total_sesiones > 0 ? Math.round((total_puntuales / total_sesiones) * 100) : 100;
    const total_permisos = filas_consolidadas.reduce((acc, r) => acc + r.permisos.length, 0);
    const total_permisos_aprobados = filas_consolidadas.reduce(
      (acc, r) => acc + r.permisos.filter((p) => p.aprobado).length,
      0,
    );
    const total_multas_bs = Number(
      filas_consolidadas.reduce((acc, r) => acc + r.multa_bs, 0).toFixed(2),
    );
    const total_multas_cant = filas_consolidadas.reduce(
      (acc, r) => acc + r.multas_cantidad,
      0,
    );

    const filas_detalle_html =
      filas_consolidadas.length === 0
        ? `<tr><td colspan="10" style="text-align: center; padding: 12px; color: #64748B;">No existen marcaciones individuales, permisos ni multas de Escuela de Líderes registrados en el rango (${escapar(rango_texto)}).</td></tr>`
        : filas_consolidadas
            .map((f, idx_det) => {
              const fechas_html =
                f.fechas.length > 0
                  ? f.fechas.map((fe) => escapar(fe)).join('<br/>')
                  : '—';

              const marcaciones_html =
                f.marcaciones.length <= 1
                  ? `<strong>${escapar(f.marcaciones[0]?.hora_gps || '—')}</strong>`
                  : f.marcaciones
                      .map((m) =>
                        m.hubo_marcacion
                          ? `<strong>${escapar(m.hora_gps)}</strong>`
                          : `<span style="color:#64748B;font-size:6.8px;">${escapar(m.hora_gps)}</span>`,
                      )
                      .join('<br/>');

              const permisos_html =
                f.permisos.length === 0
                  ? `<span style="color: #94A3B8; font-size: 7px;">Sin permiso</span>`
                  : f.permisos.length === 1
                    ? `<span class="badge ${f.permisos[0].rechazado ? 'badge-error' : f.permisos[0].aprobado ? 'badge-info' : 'badge-alerta'}">${escapar(f.permisos[0].estado)}</span><br/><small style="color: #334155;">${escapar(f.permisos[0].motivo)}</small>`
                    : f.permisos
                        .map(
                          (p) =>
                            `<div style="margin-bottom:2px;"><span class="badge ${p.rechazado ? 'badge-error' : p.aprobado ? 'badge-info' : 'badge-alerta'}">${escapar(p.estado)}</span> <small style="color:#475569;font-family:monospace;">(${escapar(p.fecha)})</small> <small style="color: #334155;">${escapar(p.motivo)}</small></div>`,
                        )
                        .join('');

              const multa_motivo_texto = f.multas_motivos.join('; ');

              return `
          <tr style="background-color: ${f.multa_bs > 0 ? '#FEF2F2' : f.permisos.length > 0 ? '#EFF6FF' : f.retraso_total_m > 0 ? '#FFFBEB' : '#FFFFFF'};">
            <td style="text-align: center; font-weight: bold; font-family: monospace;">${idx_det + 1}</td>
            <td>
              <strong>${escapar(f.becario_nombre)}</strong><br/>
              <small style="color: #64748B; font-family: monospace;">CI: ${escapar(f.ci)}</small>
            </td>
            <td style="text-align: center; font-family: monospace;">${fechas_html}</td>
            <td style="text-align: center; font-family: monospace; color: #035683; font-weight: bold;">${HORA_OFICIAL_LIDERES}</td>
            <td style="text-align: center; font-family: monospace;">${marcaciones_html}</td>
            <td style="text-align: center; font-family: monospace; font-weight: bold; color: ${f.retraso_total_m > 0 ? '#B45309' : '#059669'};">
              ${f.retraso_total_m > 0 ? `+${f.retraso_total_m} min` : '0 min'}
            </td>
            <td>${permisos_html}</td>
            <td style="text-align: right; font-family: monospace; font-weight: bold; color: ${f.multa_bs > 0 ? '#DC2626' : '#64748B'};">
              ${f.multa_bs > 0 ? `Bs ${formatearBs(f.multa_bs)}` : 'Bs 0,00'}
              ${f.multa_bs > 0 && multa_motivo_texto ? `<br/><small style="font-family: Helvetica, Arial, sans-serif; font-weight: normal; color: #7F1D1D;">${escapar(multa_motivo_texto)}</small>` : ''}
            </td>
            <td style="text-align: center;">
              <span class="badge ${f.clase_estado}">${escapar(f.estado_final)}</span>
            </td>
            <td class="celda-firma">&nbsp;</td>
          </tr>`;
            })
            .join('');

    return `
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="UTF-8" />
          <title>Asistencia de Escuela de Líderes (Enlazado con Multas y Permisos) - BUMAND</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: Helvetica, Arial, sans-serif; color: #1E293B; margin: 0; padding: 0; font-size: 7.8px; line-height: 1.2; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #035683; padding-bottom: 4px; margin-bottom: 6px; }
            .header-title { font-size: 11.5px; font-weight: 800; color: #035683; text-transform: uppercase; }
            .header-subtitle { font-size: 8px; color: #475569; font-weight: 600; }
            .meta-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 5px; padding: 4px 8px; margin-bottom: 6px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px; font-size: 7.6px; }
            .meta-label { color: #64748B; font-weight: bold; text-transform: uppercase; }
            .meta-val { color: #035683; font-weight: 800; }
            .kpi-row { width: 100%; display: table; table-layout: fixed; margin-bottom: 6px; }
            .kpi-col { display: table-cell; padding: 0 2px; }
            .kpi-card { border: 1px solid #CBD5E1; border-radius: 5px; padding: 4px 5px; background: #FFFFFF; text-align: center; }
            .kpi-title { font-size: 6.4px; font-weight: bold; text-transform: uppercase; color: #64748B; margin-bottom: 1px; }
            .kpi-value { font-size: 10px; font-weight: 900; color: #035683; }
            .sec-titulo { font-size: 8.4px; font-weight: 800; color: #035683; text-transform: uppercase; margin: 6px 0 4px 0; border-bottom: 1px solid #CBD5E1; padding-bottom: 2px; }
            .tabla-datos { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.4px; }
            .tabla-datos tfoot { display: table-row-group; }
            .tabla-datos th { background-color: #035683; color: #FFFFFF; padding: 3.5px 2.5px; text-transform: uppercase; font-size: 6.6px; border: 1px solid #035683; word-break: break-word; }
            .tabla-datos td { padding: 2.5px 3px; border: 1px solid #CBD5E1; vertical-align: middle; word-break: break-word; overflow-wrap: break-word; }
            .celda-firma { background-color: #FFFFFF; height: 22px; min-height: 22px; }
            .badge { display: inline-block; padding: 1.5px 4px; border-radius: 3px; font-size: 6.4px; font-weight: bold; }
            .badge-exito { background: #D1FAE5; color: #065F46; }
            .badge-alerta { background: #FEF3C7; color: #92400E; }
            .badge-error { background: #FEE2E2; color: #991B1B; }
            .badge-info { background: #DBEAFE; color: #1E40AF; }
            .badge-neutro { background: #F1F5F9; color: #475569; }
            .firmas-row { width: 100%; display: flex; justify-content: center; margin-top: 56px; page-break-inside: avoid; }
            .firma-col { width: 220px; text-align: center; }
            .firma-linea { border-top: 1px solid #475569; padding-top: 5px; font-weight: bold; font-size: 8.2px; color: #1E293B; }
            .footer-nota { font-size: 7px; color: #94A3B8; text-align: right; margin-top: 6px; border-top: 1px solid #E2E8F0; padding-top: 3px; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td>
                <div class="header-title">ASISTENCIA DE ESCUELA DE LÍDERES · ENLAZADO CON MULTAS Y PERMISOS</div>
                <div class="header-subtitle">Diaconía FRIF-IFD · Programa BUMAND · Control de Asistencia, Permisos y Multas (Hora Oficial de Entrada: 14:30)</div>
              </td>
              <td style="text-align: right; white-space: nowrap;">
                <span style="background: #035683; color: #FFB600; font-size: 7.5px; font-weight: bold; padding: 3px 6px; border-radius: 4px; font-family: monospace;">
                  ESCUELA DE LÍDERES · 14:30
                </span>
              </td>
            </tr>
          </table>

          <div class="meta-box">
            <div>
              <span class="meta-label">Periodo Consultado:</span> <span class="meta-val">${escapar(rango_texto)}</span> &nbsp;|&nbsp;
              <span class="meta-label">Hora de Entrada Oficial:</span> <span class="meta-val">${HORA_OFICIAL_LIDERES}</span> &nbsp;|&nbsp;
              <span class="meta-label">Becarios en Nómina:</span> <span class="meta-val">${total_becarios}</span>
            </div>
            <div>
              <span class="meta-label">Emisión:</span> <span class="meta-val">${formatearFechaHoraBolivia(fecha_actual)}</span>
            </div>
          </div>

          <div class="kpi-row">
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Becarios en Nómina</div>
                <div class="kpi-value">${total_becarios}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card">
                <div class="kpi-title">Sesiones Marcadas</div>
                <div class="kpi-value">${total_sesiones}</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #A7F3D0; background: #ECFDF5;">
                <div class="kpi-title" style="color: #065F46;">Puntualidad (14:30)</div>
                <div class="kpi-value" style="color: #065F46;">${pct_puntualidad}%</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #BFDBFE; background: #EFF6FF;">
                <div class="kpi-title" style="color: #1E40AF;">Permisos Enlazados</div>
                <div class="kpi-value" style="color: #1E40AF;">${total_permisos} (${total_permisos_aprobados} aprob.)</div>
              </div>
            </div>
            <div class="kpi-col">
              <div class="kpi-card" style="border-color: #FECACA; background: #FEF2F2;">
                <div class="kpi-title" style="color: #991B1B;">Multas Vinculadas (${total_multas_cant})</div>
                <div class="kpi-value" style="color: #DC2626;">Bs ${formatearBs(total_multas_bs)}</div>
              </div>
            </div>
          </div>

          <div class="sec-titulo">DETALLE CRONOLÓGICO DE ASISTENCIAS, PERMISOS Y MULTAS EN ESCUELA DE LÍDERES</div>
          <table class="tabla-datos">
            <thead>
              <tr>
                <th style="width: 3%;">#</th>
                <th style="width: 19%;">Becario / C.I.</th>
                <th style="width: 9.5%;">Fecha</th>
                <th style="width: 5%;">Prog.</th>
                <th style="width: 9%;">Ingreso GPS</th>
                <th style="width: 6.5%;">Retraso</th>
                <th style="width: 15.5%;">Permiso / Justificación</th>
                <th style="width: 9.5%; text-align: right;">Multa (Bs)</th>
                <th style="width: 10.5%;">Estado Final</th>
                <th style="width: 12.5%;">Firma</th>
              </tr>
            </thead>
            <tbody>
              ${filas_detalle_html}
            </tbody>
          </table>

          <div class="firmas-row">
            <div class="firma-col">
              <div class="firma-linea">Tesorero Bumand</div>
            </div>
          </div>

          <div class="footer-nota">
            Reporte oficial de Asistencia de Escuela de Líderes (entrada 14:30, enlazado con permisos y multas) · Sistema BUMAND (v2.0).
          </div>
        </body>
      </html>
    `;
  }

  /**
   * Genera el PDF del Reporte de Asistencia de Escuela de Líderes para TODOS los becarios enlazado con Multas y Permisos
   */
  async generarAsistenciaEscuelaLideresPdf(opciones: {
    fecha_inicio?: string;
    fecha_fin?: string;
  }): Promise<{ bufer: Buffer; nombre_archivo: string }> {
    let becarios: Becario[] = [];
    let registros: RegistroAsistencia[] = [];
    let justificaciones: Justificacion[] = [];
    let multas: Multa[] = [];

    if (this.becario_repo && typeof this.becario_repo.find === 'function') {
      becarios = await this.becario_repo.find({ relations: { usuario: true } });
    }

    if (
      this.registro_asistencia_repo &&
      typeof this.registro_asistencia_repo.createQueryBuilder === 'function'
    ) {
      const qb = this.registro_asistencia_repo
        .createQueryBuilder('a')
        .leftJoinAndSelect('a.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu')
        .where('a.tipo = :tipo', { tipo: TipoAsistencia.ESCUELA_LIDERES });

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb.andWhere('a.fecha >= :inicio AND a.fecha <= :fin', {
          inicio: opciones.fecha_inicio,
          fin: opciones.fecha_fin,
        });
      } else if (opciones.fecha_inicio) {
        qb.andWhere('a.fecha >= :inicio', { inicio: opciones.fecha_inicio });
      } else if (opciones.fecha_fin) {
        qb.andWhere('a.fecha <= :fin', { fin: opciones.fecha_fin });
      }

      qb.orderBy('a.fecha', 'ASC').addOrderBy('a.id', 'ASC');
      registros = await qb.getMany();
    }

    if (
      this.justificacion_repo &&
      typeof this.justificacion_repo.createQueryBuilder === 'function'
    ) {
      const qb_j = this.justificacion_repo
        .createQueryBuilder('j')
        .leftJoinAndSelect('j.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu')
        .where('j.tipo_incidencia = :tipo', { tipo: 'escuela_lideres' });

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb_j.andWhere('j.fecha_incidencia >= :inicio AND j.fecha_incidencia <= :fin', {
          inicio: opciones.fecha_inicio,
          fin: opciones.fecha_fin,
        });
      } else if (opciones.fecha_inicio) {
        qb_j.andWhere('j.fecha_incidencia >= :inicio', { inicio: opciones.fecha_inicio });
      } else if (opciones.fecha_fin) {
        qb_j.andWhere('j.fecha_incidencia <= :fin', { fin: opciones.fecha_fin });
      }

      qb_j.orderBy('j.fecha_incidencia', 'ASC').addOrderBy('j.id', 'ASC');
      justificaciones = await qb_j.getMany();
    }

    if (
      this.multa_repo &&
      typeof this.multa_repo.createQueryBuilder === 'function'
    ) {
      const qb_m = this.multa_repo
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.becario', 'bec')
        .leftJoinAndSelect('bec.usuario', 'usu')
        .leftJoinAndSelect('m.asistencia', 'asis');

      if (opciones.fecha_inicio && opciones.fecha_fin) {
        qb_m.where(
          'm.fecha_aplicacion >= :inicio AND m.fecha_aplicacion <= :fin',
          {
            inicio: `${opciones.fecha_inicio} 00:00:00`,
            fin: `${opciones.fecha_fin} 23:59:59`,
          },
        );
      }

      const todas_multas = await qb_m.orderBy('m.fecha_aplicacion', 'ASC').getMany();
      const ids_asistencia = new Set(registros.map((r) => r.id));
      multas = todas_multas.filter((m) => {
        if (m.asistencia_id && ids_asistencia.has(m.asistencia_id)) return true;
        if (m.asistencia?.tipo === TipoAsistencia.ESCUELA_LIDERES) return true;
        const motivo = String(m.motivo || '').toLowerCase();
        return (
          motivo.includes('escuela') ||
          motivo.includes('lider') ||
          motivo.includes('líder') ||
          motivo.includes('viernes')
        );
      });
    }

    const html = this.generarAsistenciaEscuelaLideresHtml({
      fecha_inicio: opciones.fecha_inicio,
      fecha_fin: opciones.fecha_fin,
      becarios,
      registros,
      multas,
      justificaciones,
    });

    const bufer = await this.generarPdf(html, {
      format: 'A4',
      landscape: false,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });
    const sufijo = `${(opciones.fecha_inicio || 'general').replace(/-/g, '_')}_a_${(opciones.fecha_fin || 'actual').replace(/-/g, '_')}`;
    const nombre_archivo = `Asistencia_Escuela_Lideres_Multas_Permisos_${sufijo}.pdf`;

    return { bufer, nombre_archivo };
  }
}
