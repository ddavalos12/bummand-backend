import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Tramo } from '../entidades/recorrido.entidad';

export const TARIFA_MAXIMA_RECORRIDO_BS = 200;

export class AgregarRecorridoDto {
  @ApiPropertyOptional({
    example: 1,
    description: 'Identificador del becario (inyectado desde el token JWT)',
  })
  @IsOptional()
  @IsNumber()
  becario_id?: number;

  @ApiProperty({
    example: '2026-09-15',
    description: 'Fecha en la que se realizó el traslado (formato YYYY-MM-DD)',
  })
  @IsString()
  @IsNotEmpty()
  fecha: string;

  @ApiProperty({
    enum: Tramo,
    example: Tramo.IDA,
    description: 'Sentido del tramo de transporte (ida o vuelta)',
  })
  @IsEnum(Tramo)
  tramo: Tramo;

  @ApiProperty({
    example: 'Ceja El Alto',
    description: 'Punto de origen del trayecto',
    maxLength: 150,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  origen: string;

  @ApiProperty({
    example: 'Agencia Central Diaconía',
    description: 'Punto de destino del trayecto',
    maxLength: 150,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  destino: string;

  @ApiPropertyOptional({
    example: 3.50,
    description:
      'Tarifa total del recorrido en Bolivianos (entre Bs 0.01 y 200.00). Si se envía detalle_tramos_json con montos por tramo, debe coincidir con su suma (o puede omitirse para calcularla automáticamente).',
    minimum: 0.01,
    maximum: TARIFA_MAXIMA_RECORRIDO_BS,
  })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(TARIFA_MAXIMA_RECORRIDO_BS)
  tarifa?: number;

  @ApiPropertyOptional({
    example: 'Apoyo en digitalización de expedientes de cartera en Agencia Central',
    description: 'Detalle o justificación de las actividades formativas realizadas',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  apoyo_realizado?: string;

  @ApiPropertyOptional({
    example: 'Apoyo en digitalización de expedientes',
    description: 'Alias en camelCase del apoyo realizado',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  apoyoRealizado?: string;

  @ApiPropertyOptional({
    example: 'practicas',
    description: 'Tipo de actividad reembolsable del recorrido (practicas, acciones_servicio)',
    default: 'practicas',
  })
  @IsOptional()
  @IsString()
  tipo_actividad?: string;

  @ApiPropertyOptional({
    example: 'practicas',
    description: 'Alias en camelCase del tipo de actividad',
  })
  @IsOptional()
  @IsString()
  tipoActividad?: string;

  @ApiPropertyOptional({
    example: -16.505200,
    description: 'Latitud GPS del punto de origen capturada mediante botón PIN',
  })
  @IsOptional()
  @IsNumber()
  lat_origen?: number;

  @ApiPropertyOptional({
    example: -16.505200,
    description: 'Alias camelCase de latitud de origen',
  })
  @IsOptional()
  @IsNumber()
  latOrigen?: number;

  @ApiPropertyOptional({
    example: -68.163200,
    description: 'Longitud GPS del punto de origen',
  })
  @IsOptional()
  @IsNumber()
  lng_origen?: number;

  @ApiPropertyOptional({
    example: -68.163200,
    description: 'Alias camelCase de longitud de origen',
  })
  @IsOptional()
  @IsNumber()
  lngOrigen?: number;

  @ApiPropertyOptional({
    example: -16.501500,
    description: 'Latitud GPS del punto de destino',
  })
  @IsOptional()
  @IsNumber()
  lat_destino?: number;

  @ApiPropertyOptional({
    example: -16.501500,
    description: 'Alias camelCase de latitud de destino',
  })
  @IsOptional()
  @IsNumber()
  latDestino?: number;

  @ApiPropertyOptional({
    example: -68.158900,
    description: 'Longitud GPS del punto de destino',
  })
  @IsOptional()
  @IsNumber()
  lng_destino?: number;

  @ApiPropertyOptional({
    example: -68.158900,
    description: 'Alias camelCase de longitud de destino',
  })
  @IsOptional()
  @IsNumber()
  lngDestino?: number;

  @ApiPropertyOptional({
    example: 'Av. 6 de Marzo, Calle 2, Av. Franco Valle',
    description: 'Calles, avenidas o paradas intermedias declaradas durante el recorrido',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  calles_declaradas?: string;

  @ApiPropertyOptional({
    example: 'Av. 6 de Marzo, Calle 2, Av. Franco Valle',
    description: 'Alias en camelCase de calles declaradas',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  callesDeclaradas?: string;

  @ApiPropertyOptional({
    example: 'Minibús',
    description: 'Medio de transporte utilizado (Minibús, Mi Teleférico, Micro, Trufi)',
  })
  @IsOptional()
  @IsString()
  medio_transporte?: string;

  @ApiPropertyOptional({
    example: 'Minibús',
    description: 'Alias en camelCase del medio de transporte',
  })
  @IsOptional()
  @IsString()
  medioTransporte?: string;

  @ApiPropertyOptional({
    example:
      '[{"tramo":"salida","calle":"Av. 6 de Marzo","nombre":"Ceja","monto":2.5},{"tramo":"intermedio","calle":"Estación Central","nombre":"Mi Teleférico","monto":3.0},{"tramo":"llegada","calle":"Av. Montes","nombre":"Oficina Central","monto":0}]',
    description:
      'Detalle estructurado en formato JSON (cadena o arreglo/objeto serializable) con tramos individuales, calles, combinaciones, líneas de teleférico y montos por tramo',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
      : value !== undefined && value !== null
        ? JSON.stringify(value)
        : value,
  )
  @IsString()
  detalle_tramos_json?: string;

  @ApiPropertyOptional({
    example: '[{"tramo":"salida","calle":"Av. 6 de Marzo","nombre":"Ceja","monto":2.5}]',
    description: 'Alias en camelCase de detalle de tramos en JSON',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
      : value !== undefined && value !== null
        ? JSON.stringify(value)
        : value,
  )
  @IsString()
  detalleTramosJson?: string;
}

export class ItemRecorridoDto extends AgregarRecorridoDto {}

