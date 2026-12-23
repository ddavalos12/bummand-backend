import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LugarPractica } from './entidades/lugar-practica.entidad';
import { CrearLugarPracticaDto } from './dtos/crear-lugar-practica.dto';
import { ActualizarLugarPracticaDto } from './dtos/actualizar-lugar-practica.dto';
import { normalizarBloquesLugarPractica } from './normalizar-bloques.utilidad';

@Injectable()
export class LugaresPracticaServicio {
  constructor(
    @InjectRepository(LugarPractica)
    private readonly repositorio: Repository<LugarPractica>,
  ) {}

  private normalizarEntidad(lugar: LugarPractica): LugarPractica {
    lugar.bloques = normalizarBloquesLugarPractica(lugar.bloques);
    return lugar;
  }

  async crear(dto: CrearLugarPracticaDto): Promise<LugarPractica> {
    const payload: Partial<LugarPractica> = {
      ...dto,
      radio_tolerancia_m: dto.radio_tolerancia_m ?? dto.radioToleranciaM ?? 80,
    };
    if (dto.bloques !== undefined) {
      payload.bloques = normalizarBloquesLugarPractica(dto.bloques);
    }
    const nuevo = this.repositorio.create(payload);
    const guardado = await this.repositorio.save(nuevo);
    return this.normalizarEntidad(guardado);
  }

  async listar(): Promise<LugarPractica[]> {
    const lugares = await this.repositorio.find({ order: { id: 'ASC' } });
    return lugares.map((lugar) => this.normalizarEntidad(lugar));
  }

  async obtener(id: number): Promise<LugarPractica> {
    const lugar = await this.repositorio.findOne({ where: { id } });
    if (!lugar) throw new NotFoundException('Lugar de práctica no encontrado');
    return this.normalizarEntidad(lugar);
  }

  async actualizar(id: number, dto: ActualizarLugarPracticaDto): Promise<LugarPractica> {
    const lugar = await this.obtener(id);
    const cambios: Partial<LugarPractica> = { ...dto };
    if (dto.radio_tolerancia_m === undefined && dto.radioToleranciaM !== undefined) {
      cambios.radio_tolerancia_m = dto.radioToleranciaM;
    }
    if (dto.bloques !== undefined) {
      cambios.bloques = normalizarBloquesLugarPractica(dto.bloques);
    }
    Object.assign(lugar, cambios);
    const guardado = await this.repositorio.save(lugar);
    return this.normalizarEntidad(guardado);
  }

  async eliminar(id: number): Promise<{ mensaje: string }> {
    const lugar = await this.obtener(id);
    await this.repositorio.remove(lugar);
    return { mensaje: 'Lugar de práctica eliminado correctamente' };
  }
}

