import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { DetalleIngredienteRefrigerio } from '../entidades/refrigerio.entidad';

export class RendirRefrigerioDto {
  @ApiPropertyOptional({
    example: 'Sándwich de huevo con refresco de linaza',
    description: 'Menú o descripción detallada de lo preparado por la dupla',
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiPropertyOptional({
    example: 'Sándwich de huevo con refresco de linaza',
    description: 'Alias de menú detallado enviado desde la aplicación móvil',
  })
  @IsOptional()
  @IsString()
  menu_detalle?: string;

  @ApiPropertyOptional({ example: 'Oficina Central El Alto', description: 'Sede de entrega del refrigerio' })
  @IsOptional()
  @IsString()
  sede?: string;

  @ApiPropertyOptional({ example: 'Oficina Central El Alto', description: 'Nombre de la sede de entrega' })
  @IsOptional()
  @IsString()
  sede_nombre?: string;

  @ApiPropertyOptional({ example: 'Bloque B (Auditorio)', description: 'Bloque o salón de entrega' })
  @IsOptional()
  @IsString()
  bloque?: string;

  @ApiPropertyOptional({
    example: 'general',
    description: 'Modalidad de preparación (opcional, en reserva de la dupla)',
  })
  @IsOptional()
  @IsString()
  modalidad_preparacion?: string;

  @ApiPropertyOptional({
    description: 'Lista de insumos/ingredientes adquiridos, costos y quién pagó cada uno (opcional, preparación en reserva)',
    example: [],
  })
  @IsOptional()
  @IsArray()
  detalle_ingredientes?: DetalleIngredienteRefrigerio[];

  @ApiProperty({
    example: 135.0,
    description: 'Costo total efectivamente gastado y a ser reembolsado al 100%',
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  costo_total_bs: number;

  @ApiPropertyOptional({
    example: 23,
    description: 'Cantidad real de raciones distribuidas a los becarios',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cantidad_raciones?: number;

  @ApiPropertyOptional({ example: 'Coordinación General BUMAND', description: 'Supervisor o responsable de la entrega' })
  @IsOptional()
  @IsString()
  responsable_entrega?: string;

  @ApiPropertyOptional({ example: 'Detalle de los alimentos entregados a los becarios...', description: 'Observaciones o menú detallado' })
  @IsOptional()
  @IsString()
  observaciones?: string;
}
