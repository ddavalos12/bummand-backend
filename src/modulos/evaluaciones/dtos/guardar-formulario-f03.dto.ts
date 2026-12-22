import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, IsString, IsNumber, IsObject, IsBoolean } from 'class-validator';

export class GuardarFormularioF03Dto {
  @ApiPropertyOptional({
    example: 1,
    description: 'ID de la evaluación asociada (opcional si se envía en la URL)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  evaluacion_id?: number;

  @ApiPropertyOptional({
    example: 1,
    description: 'ID del becario evaluado (permite auto-crear o vincular la evaluación F-03)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  becario_id?: number;

  @ApiPropertyOptional({
    example: 'Noemi Callisaya Alvarez',
    description: 'Nombre completo del becario evaluado (respaldo de vinculación)',
  })
  @IsOptional()
  @IsString()
  becario_nombre?: string;

  @ApiPropertyOptional({
    example: '7093658',
    description: 'Carnet de identidad del becario evaluado (respaldo de vinculación)',
  })
  @IsOptional()
  @IsString()
  becario_ci?: string;

  @ApiPropertyOptional({
    example: 'Pr. Juan Carlos Quispe',
    description: 'Nombre completo del pastor que evalúa',
    maxLength: 150,
  })
  @IsOptional()
  @IsString()
  pastor_nombre?: string;

  @ApiPropertyOptional({
    example: 'pastor.quispe@iglesia.bo',
    description: 'Correo electrónico de contacto del pastor',
    maxLength: 150,
  })
  @IsOptional()
  @IsString()
  pastor_correo?: string;

  @ApiPropertyOptional({
    example: '71234567',
    description: 'Número de celular o WhatsApp del pastor',
    maxLength: 30,
  })
  @IsOptional()
  @IsString()
  pastor_celular?: string;

  @ApiPropertyOptional({
    example: 'Iglesia Cristiana Central',
    description: 'Nombre de la congregación local donde asiste el becario',
    maxLength: 150,
  })
  @IsOptional()
  @IsString()
  iglesia_nombre?: string;

  @ApiPropertyOptional({
    example: 'Av. Las Américas N° 450, El Alto',
    description: 'Dirección física de la iglesia local',
    maxLength: 255,
  })
  @IsOptional()
  @IsString()
  iglesia_direccion?: string;

  @ApiPropertyOptional({
    description: 'Respuestas detalladas a las preguntas del Formulario F-03 pastoral',
    example: {
      lider_nombre: 'Hermano Pedro Choque',
      lider_cargo: 'Diácono Principal',
      frecuencia_asistencia: 'Es miembro en plena comunión',
      demuestra_compromiso: 'Sí',
      ocupa_cargo: 'Sí',
      cargo_2025: 'Líder de Jóvenes',
      cumplimiento_cargos: 'Muy bien',
      conviccion_llamado: 'Firme vocación pastoral y de servicio a la comunidad',
      ejemplo_congregacion: 'Puntualidad, integridad y devoción',
      compromiso_capacitaciones: 'Asistencia 100% en talleres bíblicos',
      testimonio_cristiano: 'Intachable y respetado',
      relacion_miembros: 'Empático y colaborativo',
      desarrollo_nuevos_lideres: 'Discipulando a 3 universitarios',
      fortalezas: 'Liderazgo, empatía, organización',
      debilidades: 'A veces sobrecarga sus horarios',
      opinion_general: 'Altamente recomendado para continuar en el programa BUMAND',
      declara_nombre: 'Pr. Juan Carlos Quispe',
      declara_ci: '4567891 LP',
      declara_conforme: true,
    },
  })
  @IsOptional()
  @IsObject()
  campos_formulario?: Record<string, unknown>;

  @ApiPropertyOptional({
    example: 95.0,
    description: 'Puntaje asignado al becario en escala 0-100 (actualiza la evaluación)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  puntaje?: number;

  @ApiPropertyOptional({
    example: 'Excelente desempeño pastoral y comunitario',
    description: 'Observaciones o retroalimentación general',
  })
  @IsOptional()
  @IsString()
  observaciones?: string;

  @IsOptional()
  @IsString()
  periodo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  periodo_id?: number;

  @IsOptional()
  @IsString()
  frecuencia?: string;

  @IsOptional()
  @IsString()
  frecuencia_asistencia?: string;

  @IsOptional()
  @IsString()
  compromiso?: string;

  @IsOptional()
  @IsString()
  demuestra_compromiso?: string;

  @IsOptional()
  @IsString()
  ocupa_cargo?: string;

  @IsOptional()
  @IsString()
  cargo_iglesia?: string;

  @IsOptional()
  @IsString()
  cargo_2025?: string;

  @IsOptional()
  @IsString()
  cargo_actual?: string;

  @IsOptional()
  @IsString()
  cumplimiento?: string;

  @IsOptional()
  @IsString()
  cumplimiento_cargos?: string;

  @IsOptional()
  @IsString()
  conviccion_llamado?: string;

  @IsOptional()
  @IsString()
  ejemplo_congregacion?: string;

  @IsOptional()
  @IsString()
  compromiso_capacitaciones?: string;

  @IsOptional()
  @IsString()
  testimonio_cristiano?: string;

  @IsOptional()
  @IsString()
  relacion_miembros?: string;

  @IsOptional()
  @IsString()
  desarrollo_nuevos_lideres?: string;

  @IsOptional()
  @IsString()
  fortalezas?: string;

  @IsOptional()
  @IsString()
  debilidades?: string;

  @IsOptional()
  @IsString()
  opinion_general?: string;

  @IsOptional()
  @IsString()
  lider_nombre?: string;

  @IsOptional()
  @IsString()
  lider_cargo?: string;

  @IsOptional()
  @IsString()
  declara_nombre?: string;

  @IsOptional()
  @IsString()
  declara_ci?: string;

  @IsOptional()
  @IsString()
  declaracion_ci?: string;

  @IsOptional()
  @IsBoolean()
  declara_conforme?: boolean;

  @IsOptional()
  @IsBoolean()
  declara_aceptada?: boolean;

  @IsOptional()
  @IsString()
  fecha_recepcion?: string;

  @IsOptional()
  @IsString()
  estado?: string;

  @ApiPropertyOptional({
    example: 'observar',
    description: 'Acción explícita de revisión administrativa (aprobar, revisar, observar)',
  })
  @IsOptional()
  @IsString()
  accion?: string;

  @ApiPropertyOptional({
    example: 'El PDF firmado del F-03 no incluye sello legible de la iglesia.',
    description: 'Observaciones de administración al devolver o revisar el F-03',
  })
  @IsOptional()
  @IsString()
  observaciones_administracion?: string;

  @ApiPropertyOptional({
    description: 'Indica si la evaluación F-03 fue aprobada y convalidada (true) o guardada solo como revisión (false)',
  })
  @IsOptional()
  @IsBoolean()
  convalidado?: boolean;

  @IsOptional()
  @IsObject()
  respuestas?: Record<string, unknown>;
}
