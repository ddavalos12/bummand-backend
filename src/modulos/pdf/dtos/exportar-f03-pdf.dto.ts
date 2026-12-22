import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsObject, IsOptional, IsString } from 'class-validator';

export class ExportarF03PdfDto {
  @ApiPropertyOptional({ example: 1, description: 'ID de la evaluación si ya existe en BD' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  evaluacion_id?: number;

  @ApiPropertyOptional({ example: 1, description: 'ID del becario o usuario asociado' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  becario_id?: number;

  @ApiPropertyOptional({ example: 'Daniel Davalos Quiñonez' })
  @IsOptional()
  @IsString()
  becario_nombre?: string;

  @ApiPropertyOptional({ example: '9107373 LP' })
  @IsOptional()
  @IsString()
  becario_ci?: string;

  @ApiPropertyOptional({ example: 'Gestión II-2026' })
  @IsOptional()
  @IsString()
  periodo?: string;

  @ApiPropertyOptional({ example: 2, description: 'ID del periodo de evaluación' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  periodo_id?: number;

  @ApiPropertyOptional({ example: 'Pr. Juan Carlos Quispe' })
  @IsOptional()
  @IsString()
  pastor_nombre?: string;

  @ApiPropertyOptional({ example: 'pastor@iglesia.bo' })
  @IsOptional()
  @IsString()
  pastor_correo?: string;

  @ApiPropertyOptional({ example: '71234567' })
  @IsOptional()
  @IsString()
  pastor_celular?: string;

  @ApiPropertyOptional({ example: 'Iglesia Cristiana Central' })
  @IsOptional()
  @IsString()
  iglesia_nombre?: string;

  @ApiPropertyOptional({ example: 'Av. Las Américas N° 450, El Alto' })
  @IsOptional()
  @IsString()
  iglesia_direccion?: string;

  @ApiPropertyOptional({ example: 'Hermano Pedro Choque' })
  @IsOptional()
  @IsString()
  lider_nombre?: string;

  @ApiPropertyOptional({ example: 'Diácono Principal' })
  @IsOptional()
  @IsString()
  lider_cargo?: string;

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  puntaje?: number;

  @ApiPropertyOptional({ example: 'pendiente' })
  @IsOptional()
  @IsString()
  estado?: string;

  @ApiPropertyOptional({
    example: false,
    description: 'Indica si la evaluación F-03 fue convalidada (true) o está en revisión/borrador (false)',
  })
  @IsOptional()
  @IsBoolean()
  convalidado?: boolean;

  @ApiPropertyOptional({ example: 'Excelente testimonio y compromiso.' })
  @IsOptional()
  @IsString()
  observaciones?: string;

  @ApiPropertyOptional({ description: 'Mapa completo de respuestas del formulario F-03' })
  @IsOptional()
  @IsObject()
  campos_formulario?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Alias de respuestas del formulario F-03' })
  @IsOptional()
  @IsObject()
  respuestas?: Record<string, unknown>;

  @ApiPropertyOptional({ example: 'Pr. Juan Carlos Quispe' })
  @IsOptional()
  @IsString()
  declara_nombre?: string;

  @ApiPropertyOptional({ example: '4567891 LP' })
  @IsOptional()
  @IsString()
  declara_ci?: string;

  @ApiPropertyOptional({ example: '4567891 LP' })
  @IsOptional()
  @IsString()
  declaracion_ci?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  declara_conforme?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  declara_aceptada?: boolean;

  @ApiPropertyOptional({ example: '2026-12-22T03:00:00.000Z' })
  @IsOptional()
  @IsString()
  fecha_recepcion?: string;
}
