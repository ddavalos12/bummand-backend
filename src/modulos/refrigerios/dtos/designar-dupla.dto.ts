import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class DesignarDuplaDto {
  @ApiProperty({
    example: '2026-10-16',
    description: 'Fecha del viernes asignado para el refrigerio (YYYY-MM-DD)',
  })
  @IsNotEmpty()
  @IsDateString()
  fecha: string;

  @ApiProperty({
    example: 1,
    description: 'Identificador del primer becario integrante de la dupla encargada',
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  becario_encargado_1_id: number;

  @ApiProperty({
    example: 2,
    description: 'Identificador del segundo becario integrante de la dupla encargada',
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  becario_encargado_2_id: number;

  @ApiPropertyOptional({
    example: 'Turno de refrigerio de viernes asignado a la dupla',
    description: 'Concepto o actividad de referencia (el menú definitivo lo registra la dupla)',
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiPropertyOptional({
    example: 'Oficina Central El Alto',
    description: 'Sede o bloque donde se entregará el refrigerio',
  })
  @IsOptional()
  @IsString()
  sede?: string;

  @ApiPropertyOptional({
    example: 'Recordar guardar facturas y detalle de insumos para el reembolso del 100%',
    description: 'Indicaciones iniciales para la dupla designada',
  })
  @IsOptional()
  @IsString()
  observaciones?: string;

  @ApiPropertyOptional({
    example: 23,
    description: 'Cantidad estimada de raciones de referencia',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cantidad_raciones?: number;

  @ApiPropertyOptional({
    example: 'Coordinación General BUMAND',
    description: 'Área que supervisa la designación (no atribuye la compra al administrador)',
  })
  @IsOptional()
  @IsString()
  responsable_entrega?: string;
}
