import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Evento, EstadoEvento } from './entidades/evento.entidad';
import { AsistenciaEvento, EstadoAsistenciaEvento } from './entidades/asistencia-evento.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { EstadoUsuario } from '../usuarios/entidades/usuario.entidad';
import { CrearEventoDto } from './dtos/crear-evento.dto';
import { ActualizarEventoDto } from './dtos/actualizar-evento.dto';
import { CambiarLugarEventoDto } from './dtos/cambiar-lugar-evento.dto';
import { MarcarAsistenciaEventoDto } from './dtos/marcar-asistencia-evento.dto';
import { calcularDistanciaMetros } from '../../utilidades/geo.utilidad';
import { obtenerFechaHoraBolivia } from '../../utilidades/fecha-bolivia.utilidad';
import { Optional } from '@nestjs/common';
import { TiempoRealGateway } from '../tiempo-real/tiempo-real.gateway';

@Injectable()
export class EventosServicio {
  constructor(
    @InjectRepository(Evento)
    private readonly evento_repo: Repository<Evento>,
    @InjectRepository(AsistenciaEvento)
    private readonly asistencia_repo: Repository<AsistenciaEvento>,
    @InjectRepository(Becario)
    private readonly becario_repo: Repository<Becario>,
    @Optional()
    private readonly tiempoRealGateway?: TiempoRealGateway,
  ) {}

  private normalizarTipoEvento(tipo_evento?: string): string {
    const limpio = String(tipo_evento ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!limpio) {
      throw new BadRequestException('El tipo de evento es obligatorio');
    }
    return limpio.slice(0, 50);
  }

  async crear(dto: CrearEventoDto, creador_id?: number): Promise<Evento> {
    const tipo_normalizado = this.normalizarTipoEvento(dto.tipo_evento);
    const nuevo_evento = this.evento_repo.create({
      ...dto,
      tipo_evento: tipo_normalizado,
      creador_id: creador_id || undefined,
      radio_tolerancia_m: dto.radio_tolerancia_m || 100,
      estado: dto.estado || EstadoEvento.PROGRAMADO,
    });
    const guardado = await this.evento_repo.save(nuevo_evento);
    this.tiempoRealGateway?.notificarEvento({ accion: 'crear', evento: guardado });
    return guardado;
  }

  async actualizar(id: number, dto: ActualizarEventoDto): Promise<Evento> {
    const evento = await this.obtenerPorId(id);
    const datos_actualizados: ActualizarEventoDto = { ...dto };
    if (dto.tipo_evento !== undefined) {
      datos_actualizados.tipo_evento = this.normalizarTipoEvento(dto.tipo_evento);
    }
    Object.assign(evento, datos_actualizados);
    const guardado = await this.evento_repo.save(evento);
    this.tiempoRealGateway?.notificarEvento({ accion: 'actualizar', evento: guardado });
    return guardado;
  }

  async cambiarLugar(id: number, dto: CambiarLugarEventoDto): Promise<Evento> {
    const evento = await this.obtenerPorId(id);
    evento.latitud = dto.latitud;
    evento.longitud = dto.longitud;
    evento.direccion_referencia = dto.direccion_referencia;
    if (dto.radio_tolerancia_m !== undefined && dto.radio_tolerancia_m !== null) {
      evento.radio_tolerancia_m = dto.radio_tolerancia_m;
    }
    const guardado = await this.evento_repo.save(evento);

    this.tiempoRealGateway?.notificarEvento({
      accion: 'cambiar_lugar',
      evento: guardado,
      motivo_cambio: dto.motivo_cambio,
    });

    if (this.tiempoRealGateway?.servidor) {
      this.tiempoRealGateway.servidor.emit('cambiar_lugar', {
        evento_id: guardado.id,
        latitud: guardado.latitud,
        longitud: guardado.longitud,
        direccion_referencia: guardado.direccion_referencia,
        radio_tolerancia_m: guardado.radio_tolerancia_m,
        motivo_cambio: dto.motivo_cambio,
      });
    }

    return guardado;
  }

  async eliminar(id: number): Promise<void> {
    const evento = await this.obtenerPorId(id);
    await this.evento_repo.remove(evento);
    this.tiempoRealGateway?.notificarEvento({ accion: 'eliminar', evento_id: id });
  }

  private parsearSegundosHora(hora?: string | null): number | null {
    if (!hora) return null;
    const match = String(hora).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    const s = Number(match[3] || 0);
    if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
    return h * 3600 + m * 60 + s;
  }

  calcularMinutosRetrasoEvento(
    hora_inicio?: string | null,
    hora_marcacion?: string | null,
  ): number {
    const seg_inicio = this.parsearSegundosHora(hora_inicio);
    const seg_marcacion = this.parsearSegundosHora(hora_marcacion);
    if (seg_inicio === null || seg_marcacion === null) return 0;
    const diff = seg_marcacion - seg_inicio;
    if (diff <= 0) return 0;
    return Math.floor(diff / 60);
  }

  private async obtenerTotalConvocadosActivos(): Promise<number> {
    if (!this.becario_repo || typeof this.becario_repo.find !== 'function') {
      return 0;
    }
    try {
      const becarios = await this.becario_repo.find({
        relations: { usuario: true },
      });
      if (!Array.isArray(becarios)) return 0;
      return becarios.filter(
        (b) => !b.usuario || b.usuario.estado !== EstadoUsuario.INACTIVO,
      ).length;
    } catch {
      return 0;
    }
  }

  private enriquecerAsistencia(
    asistencia: AsistenciaEvento,
    hora_inicio?: string | null,
  ): AsistenciaEvento & { minutos_retraso: number } {
    const minutos_retraso = this.calcularMinutosRetrasoEvento(
      hora_inicio,
      asistencia.hora_marcacion,
    );
    const estado_efectivo =
      asistencia.estado === EstadoAsistenciaEvento.PRESENTE && minutos_retraso > 0
        ? EstadoAsistenciaEvento.RETRASO
        : asistencia.estado;
    return {
      ...asistencia,
      estado: estado_efectivo,
      minutos_retraso,
    };
  }

  private enriquecerEvento(
    evento: Evento,
    total_convocados_activos: number,
  ): Evento & { total_convocados: number } {
    const asistencias_ordenadas = Array.isArray(evento.asistencias)
      ? [...evento.asistencias]
          .sort((a, b) =>
            String(a.hora_marcacion || '').localeCompare(String(b.hora_marcacion || '')),
          )
          .map((a) => this.enriquecerAsistencia(a, evento.hora_inicio))
      : [];

    return {
      ...evento,
      asistencias: asistencias_ordenadas,
      total_convocados:
        total_convocados_activos > 0
          ? total_convocados_activos
          : asistencias_ordenadas.length,
    };
  }

  async obtenerTodos(): Promise<Evento[]> {
    const [eventos, total_convocados] = await Promise.all([
      this.evento_repo.find({
        order: { fecha: 'ASC', hora_inicio: 'ASC' },
        relations: { creador: true, asistencias: { becario: { usuario: true } } },
      }),
      this.obtenerTotalConvocadosActivos(),
    ]);
    return eventos.map((ev) => this.enriquecerEvento(ev, total_convocados));
  }

  async obtenerPorId(id: number): Promise<Evento> {
    const evento = await this.evento_repo.findOne({
      where: { id },
      relations: { creador: true, asistencias: { becario: { usuario: true } } },
    });
    if (!evento) {
      throw new NotFoundException(`Evento con ID ${id} no encontrado`);
    }
    const total_convocados = await this.obtenerTotalConvocadosActivos();
    return this.enriquecerEvento(evento, total_convocados);
  }

  async marcarAsistencia(
    evento_id: number,
    dto: MarcarAsistenciaEventoDto,
    usuario_id?: number,
  ): Promise<AsistenciaEvento> {
    const evento = await this.evento_repo.findOne({ where: { id: evento_id } });
    if (!evento) {
      throw new NotFoundException(`Evento con ID ${evento_id} no encontrado`);
    }

    if (evento.estado === EstadoEvento.CANCELADO) {
      throw new BadRequestException('No se puede registrar asistencia en un evento cancelado');
    }

    // Identificar al becario por id explícito o por usuario_id del token
    let becario: Becario | null = null;
    if (dto.becario_id) {
      becario = await this.becario_repo.findOne({
        where: [{ id: dto.becario_id }, { usuario_id: dto.becario_id }],
      });
    } else if (usuario_id) {
      becario = await this.becario_repo.findOne({
        where: { usuario_id },
      });
    }

    if (!becario) {
      throw new NotFoundException('Perfil de becario no encontrado para registrar asistencia');
    }

    const marcacion_existente = await this.asistencia_repo.findOne({
      where: { evento_id: evento.id, becario_id: becario.id },
    });

    if (marcacion_existente) {
      throw new ConflictException('Ya existe una marcación de asistencia registrada para este evento');
    }

    // Geodesia Haversine
    const distancia_m = calcularDistanciaMetros(
      Number(dto.latitud),
      Number(dto.longitud),
      Number(evento.latitud),
      Number(evento.longitud),
    );

    const radio_tolerancia = evento.radio_tolerancia_m || 100;
    const dentro_de_radio = distancia_m <= radio_tolerancia;

    const hora_marcacion = obtenerFechaHoraBolivia().hora_hhmmss;
    const minutos_retraso = this.calcularMinutosRetrasoEvento(
      evento.hora_inicio,
      hora_marcacion,
    );

    const estado: EstadoAsistenciaEvento = !dentro_de_radio
      ? EstadoAsistenciaEvento.FUERA_DE_RADIO
      : minutos_retraso > 0
        ? EstadoAsistenciaEvento.RETRASO
        : EstadoAsistenciaEvento.PRESENTE;

    const sufijo_retraso =
      minutos_retraso > 0 ? ` (${minutos_retraso} min de retraso)` : '';

    const observacion_automatica = !dentro_de_radio
      ? dto.observaciones
        ? `${dto.observaciones} (Marcación fuera de radio: ${Math.round(distancia_m)}m${minutos_retraso > 0 ? `, ${minutos_retraso} min de retraso` : ''})`
        : `Marcación fuera del radio perimetral autorizado (${Math.round(distancia_m)}m de distancia)${sufijo_retraso}`
      : minutos_retraso > 0
        ? dto.observaciones
          ? `${dto.observaciones}${sufijo_retraso}`
          : `Marcación con retraso dentro de geocerca${sufijo_retraso}`
        : dto.observaciones || 'Marcación puntual dentro de geocerca';

    const nueva_asistencia = this.asistencia_repo.create({
      evento_id: evento.id,
      becario_id: becario.id,
      hora_marcacion,
      latitud: dto.latitud,
      longitud: dto.longitud,
      distancia_m: parseFloat(distancia_m.toFixed(2)),
      dentro_de_radio,
      estado,
      observaciones: observacion_automatica,
    });

    const guardada = await this.asistencia_repo.save(nueva_asistencia);
    this.tiempoRealGateway?.notificarEvento({ accion: 'asistencia_marcada', asistencia: guardada });
    return guardada;
  }

  async obtenerAsistenciasEvento(evento_id: number): Promise<AsistenciaEvento[]> {
    const evento = await this.obtenerPorId(evento_id);
    const asistencias = await this.asistencia_repo.find({
      where: { evento_id },
      relations: { becario: { usuario: true } },
      order: { hora_marcacion: 'ASC' },
    });
    return asistencias.map((a) => this.enriquecerAsistencia(a, evento.hora_inicio));
  }
}
