import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export enum AccionConvalidacion {
  CONVALIDAR = 'convalidar',
  OBSERVAR = 'observar',
}

export class ConvalidarAdministracionDto {
  @ApiPropertyOptional({ example: 1, description: 'ID de la evaluación' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  evaluacion_id?: number;

  @ApiPropertyOptional({
    enum: AccionConvalidacion,
    example: AccionConvalidacion.CONVALIDAR,
    description: 'Acción administrativa: convalidar u observar',
  })
  @IsOptional()
  @IsEnum(AccionConvalidacion)
  accion?: AccionConvalidacion;

  @ApiPropertyOptional({
    example: 82.5,
    description: 'Promedio académico oficial verificado por administración (0 a 100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  promedio_academico?: number;

  @ApiPropertyOptional({
    example: 0,
    description: 'Cantidad de materias reprobadas en el semestre (0 a 20)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(20)
  materias_reprobadas?: number;

  @ApiPropertyOptional({ example: 'Convalidación oficial de calificaciones y Kárdex institucional' })
  @IsOptional()
  @IsString()
  observaciones_administracion?: string;

  @ApiPropertyOptional({ example: 'Motivo de observación o convalidación' })
  @IsOptional()
  @IsString()
  observaciones?: string;
}
