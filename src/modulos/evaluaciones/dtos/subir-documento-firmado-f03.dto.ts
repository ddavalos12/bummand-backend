import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional } from 'class-validator';

export class SubirDocumentoFirmadoF03Dto {
  @ApiPropertyOptional({
    example: 1,
    description: 'ID del becario (opcional para rol BECARIO; se resuelve desde el token)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  becario_id?: number;

  @ApiPropertyOptional({
    example: 2,
    description: 'ID del periodo de evaluación (opcional; por defecto el periodo activo)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  periodo_id?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'ID de la evaluación F-03 si ya existe',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  evaluacion_id?: number;
}
