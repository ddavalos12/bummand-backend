import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Patch,
  ParseIntPipe,
  UseGuards,
  Query,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AnyFilesInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { EvaluacionesServicio } from './evaluaciones.servicio';
import { AlmacenamientoServicio } from '../almacenamiento/almacenamiento.servicio';
import { CrearEvaluacionDto } from './dtos/crear-evaluacion.dto';
import { GuardarFormularioF03Dto } from './dtos/guardar-formulario-f03.dto';
import { SubirDocumentoFirmadoF03Dto } from './dtos/subir-documento-firmado-f03.dto';
import { CrearPeriodoEvaluacionDto } from './dtos/crear-periodo-evaluacion.dto';
import { ActualizarPeriodoEvaluacionDto } from './dtos/actualizar-periodo-evaluacion.dto';
import { CambiarEstadoPeriodoDto } from './dtos/cambiar-estado-periodo.dto';
import { CrearCuestionarioDto } from './dtos/crear-cuestionario.dto';
import { ActualizarCuestionarioDto } from './dtos/actualizar-cuestionario.dto';
import { CrearPreguntaCuestionarioDto } from './dtos/crear-pregunta-cuestionario.dto';
import { ActualizarPreguntaCuestionarioDto } from './dtos/actualizar-pregunta-cuestionario.dto';
import { EstadoEvaluacion, Evaluacion } from './entidades/evaluacion.entidad';
import { ModuloEvaluacion } from './entidades/modulo-evaluacion.entidad';
import { PeriodoEvaluacion, EstadoPeriodo } from './entidades/periodo-evaluacion.entidad';
import { Evaluador } from './entidades/evaluador.entidad';
import { EvaluacionPastor } from './entidades/evaluacion-pastor.entidad';
import { PreguntaBienestar } from './entidades/pregunta-bienestar.entidad';
import { Cuestionario } from './entidades/cuestionario.entidad';
import { PreguntaCuestionario } from './entidades/pregunta-cuestionario.entidad';
import { ReceptorAcademicaDto } from './dtos/receptor-academica.dto';
import { GuardarNotasEstudianteDto, SubirDocumentoAcademicoDto } from './dtos/guardar-notas-estudiante.dto';
import { PreEvaluarSupervisorDto } from './dtos/pre-evaluar-supervisor.dto';
import { ConvalidarAdministracionDto } from './dtos/convalidar-administracion.dto';
import { ReceptorMentorQrDto } from './dtos/receptor-mentor-qr.dto';
import { ReceptorSocioeconomicaDto, RevisarSocioeconomicaDto } from './dtos/receptor-socioeconomica.dto';
import { SolicitarCodigoTutorDto, VerificarCodigoTutorDto } from './dtos/verificacion-tutor.dto';
import {
  EntregarTareaLideresDto,
  GuardarTareaCatalogoLideresDto,
  RevisarEntregaLideresDto,
} from './dtos/escuela-lideres.dto';
import { EntregaTareaLideres } from './entidades/entrega-tarea-lideres.entidad';
import { JwtGuardia } from '../autenticacion/jwt.guardia';
import { RolesGuardia } from '../autenticacion/roles.guardia';
import { Roles } from '../autenticacion/roles.decorador';
import { Public } from '../autenticacion/publico.decorador';
import { UsuarioActual } from '../autenticacion/usuario-actual.decorador';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';

const LIMITE_TAMANO_ARCHIVO_EVALUACION_BYTES = 25 * 1024 * 1024;

const opciones_subida_evaluaciones = {
  storage: memoryStorage(),
  limits: { fileSize: LIMITE_TAMANO_ARCHIVO_EVALUACION_BYTES },
};

@ApiTags('Evaluaciones')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtGuardia, RolesGuardia)
@Controller(['evaluaciones', 'api/evaluaciones'])
export class EvaluacionesControlador {
  constructor(
    private readonly evaluaciones_servicio: EvaluacionesServicio,
    @Optional()
    private readonly almacenamiento_servicio: AlmacenamientoServicio = new AlmacenamientoServicio(),
  ) {}

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('tutor/solicitar-codigo')
  @ApiOperation({
    summary: 'Solicitar código OTP de 6 dígitos para autorización del supervisor específico',
    description: 'Genera un código temporal de 6 dígitos y lo envía inmediatamente como notificación a la pantalla del supervisor específico asignado al becario.',
  })
  @ApiResponse({ status: 201, description: 'Código generado y notificado a la pantalla del supervisor específico.' })
  solicitarCodigoTutor(
    @Body() dto: SolicitarCodigoTutorDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.evaluaciones_servicio.solicitarCodigoTutor(dto, usuario);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('tutor/verificar-codigo')
  @ApiOperation({
    summary: 'Verificar código de autorización del supervisor específico',
    description: 'Valida el código de 6 dígitos enviado a la pantalla del supervisor específico para desbloquear el formulario de evaluación.',
  })
  @ApiResponse({ status: 200, description: 'Código de autorización del supervisor verificado con éxito.' })
  verificarCodigoTutor(@Body() dto: VerificarCodigoTutorDto) {
    return this.evaluaciones_servicio.verificarCodigoTutor(dto);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('receptor/academica')
  @ApiOperation({
    summary: 'Receptor de autoevaluación académica (Módulo 2)',
    description: 'Recibe promedio académico, materias reprobadas, récord/historial académico y respuestas del becario.',
  })
  @ApiResponse({ status: 201, description: 'Autoevaluación académica procesada con éxito.', type: Evaluacion })
  procesarReceptorAcademica(
    @Body() dto: ReceptorAcademicaDto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<Evaluacion> {
    return usuario
      ? this.evaluaciones_servicio.procesarReceptorAcademica(dto, usuario)
      : this.evaluaciones_servicio.procesarReceptorAcademica(dto);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('academica/registrar-notas')
  @ApiOperation({
    summary: 'Registrar o actualizar promedio semestral académico del becario',
    description: 'Alias del receptor académico que permite enviar promedio y materias reprobadas tras subir documentos sin bloquear con 409.',
  })
  @ApiResponse({ status: 201, description: 'Promedio académico registrado con éxito.', type: Evaluacion })
  registrarPromedioAcademico(
    @Body() dto: ReceptorAcademicaDto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<Evaluacion> {
    return usuario
      ? this.evaluaciones_servicio.procesarReceptorAcademica(dto, usuario)
      : this.evaluaciones_servicio.procesarReceptorAcademica(dto);
  }

  @Roles(Rol.BECARIO, Rol.ADMINISTRADOR)
  @Post('academica/estudiante')
  @ApiOperation({
    summary: 'Registro semestral de asignaturas, notas y documentos por el estudiante',
    description: 'Permite al becario ingresar manualmente sus materias, notas, kárdex, programación y carnet para pre-evaluación.',
  })
  @ApiResponse({ status: 201, description: 'Calificaciones registradas y enviadas a pre-evaluación.', type: Evaluacion })
  registrarNotasEstudiante(
    @Body() dto: GuardarNotasEstudianteDto,
    @UsuarioActual() usuario: Usuario,
  ): Promise<Evaluacion> {
    return this.evaluaciones_servicio.registrarNotasEstudiante(dto, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put('academica/:id/pre-evaluacion')
  @ApiOperation({
    summary: 'Pre-evaluación y edición de calificaciones por el supervisor',
    description: 'Permite al supervisor revisar, editar o ratificar notas antes de aprobar la pre-evaluación hacia administración.',
  })
  @ApiResponse({ status: 200, description: 'Pre-evaluación procesada con éxito.', type: Evaluacion })
  preEvaluarSupervisor(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PreEvaluarSupervisorDto,
    @UsuarioActual() usuario: Usuario,
  ): Promise<Evaluacion> {
    return this.evaluaciones_servicio.preEvaluarSupervisor(id, dto, usuario);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Put('academica/:id/convalidar')
  @ApiOperation({
    summary: 'Convalidación definitiva de calificaciones por administración',
    description: 'Administración convalida oficialmente el récord académico y se asienta en la sábana semestral.',
  })
  @ApiResponse({ status: 200, description: 'Calificaciones convalidadas con éxito.', type: Evaluacion })
  convalidarEvaluacionAcademica(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConvalidarAdministracionDto,
    @UsuarioActual() usuario: Usuario,
  ): Promise<Evaluacion> {
    return this.evaluaciones_servicio.convalidarEvaluacionAcademica(id, dto, usuario);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('academica/becario/:becarioId/periodo/:periodoId')
  @ApiOperation({
    summary: 'Consultar registro académico y documentos de un becario por periodo',
  })
  obtenerEvaluacionAcademicaBecario(
    @Param('becarioId', ParseIntPipe) becarioId: number,
    @Param('periodoId', ParseIntPipe) periodoId: number,
  ) {
    return this.evaluaciones_servicio.obtenerEvaluacionAcademicaBecario(becarioId, periodoId);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('academica/pendientes-supervisor')
  @ApiOperation({
    summary: 'Listar evaluaciones académicas asignadas al mentor para pre-evaluación',
  })
  obtenerPendientesSupervisor(
    @UsuarioActual() usuario: Usuario,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerPendientesSupervisor(
      usuario.id,
      periodo_id ? Number(periodo_id) : undefined,
      usuario,
    );
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('academica/pendientes-administracion')
  @ApiOperation({
    summary: 'Listar evaluaciones académicas en proceso para administración (o mentor)',
  })
  obtenerPendientesAdministracion(
    @Query('periodo_id') periodo_id?: number,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return this.evaluaciones_servicio.obtenerPendientesAdministracion(
      periodo_id ? Number(periodo_id) : undefined,
      usuario,
    );
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('academica/resumen')
  @ApiOperation({
    summary: 'Resumen cuantitativo y bandeja oficial de documentos académicos recibidos',
    description:
      'Retorna el conteo real de expedientes con Récord y/o Historial Académico recibidos en el periodo vigente y los registros enriquecidos.',
  })
  obtenerResumenDocumentosAcademicos(
    @Query('periodo_id') periodo_id?: number,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return this.evaluaciones_servicio.obtenerResumenDocumentosAcademicos(
      periodo_id ? Number(periodo_id) : undefined,
      usuario,
    );
  }

  @Roles(Rol.BECARIO, Rol.ADMINISTRADOR)
  @Post('academica/subir-documento')
  @UseInterceptors(FileInterceptor('archivo', opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir Récord Académico o Historial Académico por semestre',
    description: 'Permite al estudiante o administración subir el archivo probatorio y pasa directamente a revisión de Administración.',
  })
  @ApiResponse({ status: 201, description: 'Documento académico subido y remitido a revisión directa de Administración.', type: Evaluacion })
  async subirDocumentoAcademico(
    @Body() dto: SubirDocumentoAcademicoDto,
    @UploadedFile() archivo: any,
    @UsuarioActual() usuario: Usuario,
  ): Promise<Evaluacion> {
    if (!archivo) {
      throw new BadRequestException('Se requiere adjuntar el documento académico');
    }
    if (archivo.filename && !archivo.buffer && !archivo.path) {
      return this.evaluaciones_servicio.subirDocumentoAcademico(
        dto,
        archivo,
        usuario,
      );
    }
    if (typeof this.evaluaciones_servicio.validarSubidaDocumentoAcademico === 'function') {
      await this.evaluaciones_servicio.validarSubidaDocumentoAcademico(dto, usuario);
    }
    const resultado = await this.almacenamiento_servicio.guardarArchivo(
      archivo,
      'academicos',
      'academico',
    );
    return this.evaluaciones_servicio.subirDocumentoAcademico(
      dto,
      {
        ...archivo,
        filename: resultado.nombre_archivo,
        url: resultado.url,
      },
      usuario,
    );
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('academica/documento/:documentoId')
  @ApiOperation({
    summary: 'Eliminar un documento académico puntual y su archivo en R2/local',
    description:
      'Elimina el registro de documentos_semestrales_becarios y su archivo físico en Cloudflare R2 o disco local, limpiando las referencias en la evaluación Módulo 2 para permitir nueva subida.',
  })
  @ApiParam({ name: 'documentoId', description: 'ID del documento semestral', type: Number })
  @ApiResponse({ status: 200, description: 'Documento académico eliminado correctamente.' })
  @ApiResponse({ status: 404, description: 'Documento académico no encontrado.' })
  eliminarDocumentoAcademico(
    @Param('documentoId', ParseIntPipe) documento_id: number,
  ) {
    return this.evaluaciones_servicio.eliminarDocumentoAcademico(documento_id);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('academica/becario/:becarioId')
  @ApiOperation({
    summary: 'Reiniciar por completo la Evaluación Académica (Módulo 2) de un becario',
    description:
      'Elimina todos los documentos académicos en R2/local, sus filas en documentos_semestrales_becarios y la evaluación del Módulo 2 en el periodo indicado (o activo).',
  })
  @ApiParam({ name: 'becarioId', description: 'ID del becario o usuario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Evaluación académica reiniciada correctamente.' })
  reiniciarEvaluacionAcademicaBecario(
    @Param('becarioId', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: string,
  ) {
    const periodo_numerico =
      periodo_id !== undefined && periodo_id !== '' && Number.isFinite(Number(periodo_id))
        ? Number(periodo_id)
        : undefined;
    return this.evaluaciones_servicio.reiniciarEvaluacionAcademicaBecario(
      becario_id,
      periodo_numerico,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('modulo-3/mi-qr')
  @ApiOperation({
    summary: 'Obtener QR identificador del becario para Evaluación del Mentor (Módulo 3)',
    description: 'Retorna la URL firmada del QR identificador del becario y el estado sin exponer preguntas ni códigos OTP.',
  })
  obtenerMiQrModulo3(@UsuarioActual() usuario: Usuario) {
    return this.evaluaciones_servicio.obtenerMiQrModulo3(usuario);
  }

  @Public()
  @Get('modulo-3/validar-qr')
  @ApiOperation({
    summary: 'Validar QR del becario y abrir evaluación del Mentor (Módulo 3)',
    description:
      'Verifica la firma HMAC-SHA256 y expiración del token QR. Funciona sin sesión (escaneo directo del mentor desde el celular) o con sesión autenticada de Mentor/Administrador, retornando los datos del becario, periodo y cuestionario del Módulo 3.',
  })
  validarQrMentor(
    @Query('becario_id', ParseIntPipe) becarioId: number,
    @UsuarioActual() usuario?: Usuario,
    @Query('token') token?: string,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.validarQrMentor(
      becarioId,
      token,
      usuario,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('modulo-3/becarios-asignados')
  @ApiOperation({
    summary: 'Listar becarios asignados al supervisor con estado de evaluación del Módulo 3',
    description: 'Retorna los becarios asignados al supervisor autenticado (o todos si es administrador) y el estado de su evaluación de prácticas/mentor.',
  })
  @ApiResponse({ status: 200, description: 'Lista de becarios asignados y estado de evaluación del Módulo 3.' })
  obtenerBecariosAsignadosModulo3(
    @UsuarioActual() usuario: Usuario,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerBecariosAsignadosModulo3(usuario, periodo_id ? Number(periodo_id) : undefined);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR, Rol.BECARIO)
  @Get('modulo-3/becario/:becarioId')
  @ApiOperation({
    summary: 'Obtener evaluación y respuestas del Módulo 3 de un becario',
    description: 'Retorna la evaluación previa del Módulo 3 al Mentor/Admin (al becario solo se le devuelve su estado).',
  })
  @ApiParam({ name: 'becarioId', description: 'ID del becario', type: Number })
  @ApiResponse({ status: 200, description: 'Evaluación y formulario del Módulo 3.' })
  obtenerEvaluacionModulo3Becario(
    @Param('becarioId', ParseIntPipe) becarioId: number,
    @Query('periodo_id') periodo_id?: number,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return usuario
      ? this.evaluaciones_servicio.obtenerEvaluacionModulo3Becario(
          becarioId,
          periodo_id ? Number(periodo_id) : undefined,
          usuario,
        )
      : this.evaluaciones_servicio.obtenerEvaluacionModulo3Becario(
          becarioId,
          periodo_id ? Number(periodo_id) : undefined,
        );
  }

  @Public()
  @Post('receptor/mentor-qr')
  @ApiOperation({
    summary: 'Receptor de evaluación del Mentor/Supervisor (Módulo 3) por QR público o sesión',
    description:
      'Registra la evaluación de prácticas/mentor validando estrictamente el token HMAC-SHA256 del QR (permite envío directo sin inicio de sesión tras escanear el QR o desde sesión de Mentor/Administrador, bloqueando duplicados en el mismo periodo).',
  })
  @ApiResponse({ status: 201, description: 'Evaluación del mentor procesada con éxito.', type: Evaluacion })
  @ApiResponse({ status: 403, description: 'Prohibido: token QR inválido/expirado o intento de envío desde cuenta de becario.' })
  @ApiResponse({ status: 409, description: 'Conflicto: la evaluación del Módulo 3 ya fue registrada en este periodo.' })
  procesarReceptorMentorQr(
    @Body() dto: ReceptorMentorQrDto,
    @UsuarioActual() usuario?: Usuario,
    @Query('token') token_query?: string,
  ): Promise<Evaluacion> {
    const dto_con_token =
      !dto.token && token_query ? { ...dto, token: token_query } : dto;
    return usuario
      ? this.evaluaciones_servicio.procesarReceptorMentorQr(dto_con_token, usuario)
      : this.evaluaciones_servicio.procesarReceptorMentorQr(dto_con_token);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('receptor/socioeconomica')
  @ApiOperation({
    summary: 'Receptor de evaluación socioeconómica (Módulo 5)',
    description: 'Procesa datos del formulario socioeconómico y asigna el semáforo de vulnerabilidad.',
  })
  @ApiResponse({ status: 201, description: 'Evaluación socioeconómica procesada con éxito.', type: Evaluacion })
  procesarReceptorSocioeconomica(@Body() dto: ReceptorSocioeconomicaDto): Promise<Evaluacion> {
    return this.evaluaciones_servicio.procesarReceptorSocioeconomica(dto);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('cuestionario-bienestar')
  @ApiOperation({
    summary: 'Obtener cuestionario de bienestar universitario (dinámico)',
    description: 'Retorna las preguntas oficiales ordenadas del instrumento socioeconómico. Si la tabla está vacía, se inicializa automáticamente con las 26 preguntas base.',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de preguntas de bienestar.', type: [PreguntaBienestar] })
  obtenerCuestionarioBienestar(): Promise<PreguntaBienestar[]> {
    return this.evaluaciones_servicio.obtenerCuestionarioBienestar();
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Put('cuestionario-bienestar')
  @ApiOperation({
    summary: 'Actualizar o personalizar cuestionario de bienestar universitario',
    description: 'Permite a la institución modificar enunciados, incisos (A..Z, AA, AB... sin límite), puntajes o añadir/eliminar preguntas.',
  })
  @ApiResponse({ status: 200, description: 'Cuestionario actualizado con éxito.', type: [PreguntaBienestar] })
  actualizarCuestionarioBienestar(@Body() payload: any): Promise<PreguntaBienestar[]> {
    return this.evaluaciones_servicio.actualizarCuestionarioBienestar(payload);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('consolidado-semestral')
  @ApiOperation({
    summary: 'Obtener consolidado y matriz semestral de evaluaciones',
    description: 'Retorna los criterios oficiales, rangos de aprobación y la nómina de becarios con notas y comentarios (filtrada por mentor si aplica).',
  })
  @ApiResponse({ status: 200, description: 'Consolidado semestral obtenido con éxito.' })
  obtenerConsolidadoSemestral(
    @Query('periodo') periodo?: string,
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerConsolidadoSemestral(
      periodo,
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('estructura-calificacion')
  @ApiOperation({
    summary: 'Obtener configuración de puntajes de los 5 módulos y sub-escalas',
    description: 'Retorna la estructura de calificación semestral (100 pts) y las escalas de cada módulo.',
  })
  obtenerEstructuraCalificacion() {
    return this.evaluaciones_servicio.obtenerEstructuraCalificacion();
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put('estructura-calificacion')
  @ApiOperation({
    summary: 'Guardar configuración de puntajes de los 5 módulos y sub-escalas',
    description: 'Actualiza los pesos de los 5 módulos (suma = 100 pts) y sus sub-escalas, sincronizando el periodo activo.',
  })
  guardarEstructuraCalificacion(@Body() payload: any) {
    return this.evaluaciones_servicio.guardarEstructuraCalificacion(payload);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('estructura-calificacion')
  @ApiOperation({
    summary: 'Alias POST para guardar configuración de puntajes de los 5 módulos y sub-escalas',
  })
  guardarEstructuraCalificacionPost(@Body() payload: any) {
    return this.evaluaciones_servicio.guardarEstructuraCalificacion(payload);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('socioeconomica/nomina')
  @ApiOperation({
    summary: 'Obtener nómina de becarios para Evaluación Socioeconómica (Módulo 5)',
    description: 'Retorna los becarios con su puntaje sobre 20 y 100, semáforo, estado, respuestas detalladas y convalidación (filtrada por mentor si aplica).',
  })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  obtenerNominaSocioeconomica(
    @Query('periodo_id') periodo_id?: number,
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerNominaSocioeconomica(
      periodo_id ? Number(periodo_id) : undefined,
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('socioeconomica/:becario_id/revisar')
  @ApiOperation({
    summary: 'Revisar o calificar evaluación socioeconómica de un becario',
  })
  revisarSocioeconomica(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: RevisarSocioeconomicaDto,
  ) {
    return this.evaluaciones_servicio.revisarEvaluacionSocioeconomica(becario_id, dto, false);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('socioeconomica/:becario_id/revisar')
  @ApiOperation({
    summary: 'Alias POST para revisar o calificar evaluación socioeconómica de un becario',
  })
  revisarSocioeconomicaPost(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: RevisarSocioeconomicaDto,
  ) {
    return this.evaluaciones_servicio.revisarEvaluacionSocioeconomica(becario_id, dto, false);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('socioeconomica/:becario_id/aprobar')
  @ApiOperation({
    summary: 'Aprobar y convalidar evaluación socioeconómica de un becario',
  })
  aprobarSocioeconomica(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: RevisarSocioeconomicaDto,
  ) {
    return this.evaluaciones_servicio.aprobarEvaluacionSocioeconomica(becario_id, dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('socioeconomica/:becario_id/aprobar')
  @ApiOperation({
    summary: 'Alias POST para aprobar y convalidar evaluación socioeconómica de un becario',
  })
  aprobarSocioeconomicaPost(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: RevisarSocioeconomicaDto,
  ) {
    return this.evaluaciones_servicio.aprobarEvaluacionSocioeconomica(becario_id, dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Delete('socioeconomica/:becario_id')
  @ApiOperation({
    summary: 'Eliminar evaluación socioeconómica de un becario para habilitar nuevo llenado',
    description: 'Elimina el registro de evaluación socioeconómica (Módulo 5) del becario en el periodo indicado (o vigente) para que pueda volver a realizar el cuestionario.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  eliminarSocioeconomica(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.eliminarEvaluacionSocioeconomica(
      becario_id,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post()
  @ApiOperation({
    summary: 'Registrar evaluación de módulo',
    description: 'Registra la calificación y observaciones cualitativas para uno de los 5 módulos formativos.',
  })
  @ApiResponse({ status: 201, description: 'Evaluación registrada con éxito.', type: Evaluacion })
  crear(@Body() crear_dto: CrearEvaluacionDto) {
    return this.evaluaciones_servicio.crear(crear_dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get()
  @ApiOperation({
    summary: 'Listar todas las evaluaciones',
    description: 'Retorna las evaluaciones semestrales registradas en el sistema (filtradas por mentor si aplica).',
  })
  @ApiResponse({ status: 200, description: 'Listado de evaluaciones.', type: [Evaluacion] })
  obtenerTodas(
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerTodas(
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('becario/:becario_id')
  @ApiOperation({
    summary: 'Listar evaluaciones de un becario',
    description: 'Retorna las calificaciones por módulo asociadas a un becario específico.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Evaluaciones del becario.', type: [Evaluacion] })
  obtenerPorBecario(@Param('becario_id', ParseIntPipe) becario_id: number) {
    return this.evaluaciones_servicio.obtenerPorBecario(becario_id);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('becario/:becario_id/periodo/:periodo_id/calificacion-total')
  @ApiOperation({
    summary: 'Calcular Calificación Total Ponderada 360°',
    description: 'Calcula la nota global ponderada sobre 100 puntos y su escala vigesimal (0-20 pts) según los pesos de los 5 módulos canónicos.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiParam({ name: 'periodo_id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Calificación ponderada consolidada.',
    schema: {
      example: {
        becario_id: 1,
        periodo_id: 1,
        total_porcentual: 88.5,
        total_vigesimal: 17.7,
        desglose_modulos: [],
      },
    },
  })
  calcularCalificacionTotal(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Param('periodo_id', ParseIntPipe) periodo_id: number,
  ) {
    return this.evaluaciones_servicio.calcularCalificacionTotal(becario_id, periodo_id);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('becario/:becario_id/periodo/:periodo_id/seguimiento')
  @ApiOperation({
    summary: 'Obtener seguimiento evaluativo y cita bíblica inspiracional',
    description: 'Devuelve la calificación ponderada dinámica semestral, desglose de notas y pasaje bíblico diario.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiParam({ name: 'periodo_id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Seguimiento con cita bíblica obtenido con éxito.' })
  obtenerSeguimiento(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Param('periodo_id', ParseIntPipe) periodo_id: number,
  ) {
    return this.evaluaciones_servicio.obtenerSeguimiento(becario_id, periodo_id);
  }

  // ==============================================================
  // GESTIÓN DE CASOS DE SEGUIMIENTO PASTORAL Y MENTORÍA
  // ==============================================================

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('casos-pastorales')
  @ApiOperation({
    summary: 'Listar casos de seguimiento pastoral y mentoría',
    description: 'Devuelve los casos de becarios que requieren tutoría pastoral, con estados (PENDIENTE, EN_TUTORIA, RESUELTO).',
  })
  @ApiQuery({ name: 'estado', required: false, description: 'Filtrar por estado (todos, PENDIENTE, EN_TUTORIA, RESUELTO)' })
  @ApiQuery({ name: 'becario_id', required: false, description: 'Filtrar por ID de becario' })
  obtenerCasosPastorales(
    @Query('estado') estado?: string,
    @Query('becario_id') becario_id?: number,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return this.evaluaciones_servicio.obtenerCasosPastorales({
      estado,
      becario_id: becario_id ? Number(becario_id) : undefined,
      usuario,
    });
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('casos-pastorales')
  @ApiOperation({
    summary: 'Registrar un nuevo caso de seguimiento pastoral',
    description: 'Permite a la coordinación o tutor crear un expediente de acompañamiento pastoral o derivado de F-03.',
  })
  crearCasoPastoral(
    @Body()
    dto: {
      becario_id: number;
      observacion_pastoral: string;
      origen?: string;
      prioridad?: any;
      plan_accion?: string;
      responsable_nombre?: string;
    },
  ) {
    return this.evaluaciones_servicio.crearCasoPastoral(dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put('casos-pastorales/:id/gestionar')
  @ApiOperation({
    summary: 'Actualizar plan de acción, estado o registrar avance en caso pastoral',
  })
  gestionarCasoPastoral(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    dto: {
      plan_accion?: string;
      estado?: any;
      prioridad?: any;
      responsable_nombre?: string;
      nueva_nota?: { autor: string; rol_autor: string; contenido: string; acuerdos?: string };
    },
  ) {
    return this.evaluaciones_servicio.gestionarCasoPastoral(id, dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('casos-pastorales/:id/resolver')
  @ApiOperation({
    summary: 'Dar por superado y resolver caso de seguimiento pastoral',
  })
  resolverCasoPastoral(
    @Param('id', ParseIntPipe) id: number,
    @Body('conclusion') conclusion: string,
  ) {
    return this.evaluaciones_servicio.resolverCasoPastoral(id, conclusion);
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR, Rol.BECARIO)
  @Get('f03/nomina')
  @ApiOperation({
    summary: 'Nómina de becarios y estado de su evaluación F-03',
    description: 'Devuelve la lista de becarios activos junto con los datos de su evaluación F-03 (filtrada por mentor si aplica).',
  })
  @ApiResponse({ status: 200, description: 'Nómina F-03 de becarios.' })
  obtenerNominaF03(
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerNominaF03(
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR, Rol.BECARIO)
  @Get('f03')
  @ApiOperation({
    summary: 'Listado general de evaluaciones pastorales F-03',
    description: 'Retorna la nómina de becarios con sus formularios F-03 y 13 respuestas (filtrada por mentor si aplica).',
  })
  @ApiResponse({ status: 200, description: 'Nómina F-03 de becarios.' })
  obtenerF03General(
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerNominaF03(
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('f03/subir-documento-firmado')
  @UseInterceptors(FileInterceptor('archivo', opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir Formulario F-03 firmado por el pastor y sellado por la iglesia (PDF o imagen)',
    description:
      'Recibe el archivo escaneado o fotografiado (.pdf, .jpg, .jpeg, .png) del Formulario F-03 firmado y sellado por la iglesia local y lo vincula a la evaluación del Módulo 01 sin alterar el esquema de base de datos.',
  })
  @ApiResponse({ status: 201, description: 'Documento firmado y sellado F-03 almacenado correctamente.' })
  async subirDocumentoFirmadoF03(
    @Body() dto: SubirDocumentoFirmadoF03Dto,
    @UploadedFile() archivo: any,
    @UsuarioActual() usuario: Usuario,
  ) {
    if (!archivo) {
      throw new BadRequestException(
        'Se requiere adjuntar el archivo del Formulario F-03 firmado y sellado (.pdf, .jpg, .jpeg o .png)',
      );
    }

    const nombre_original = String(archivo.originalname || archivo.filename || '').toLowerCase();
    const mime_tipo = String(archivo.mimetype || '').toLowerCase();
    const extension_valida = /\.(pdf|jpg|jpeg|png)$/i.test(nombre_original);
    const mime_valido =
      mime_tipo === 'application/pdf' ||
      mime_tipo === 'image/jpeg' ||
      mime_tipo === 'image/jpg' ||
      mime_tipo === 'image/png';

    if (!extension_valida && !mime_valido) {
      throw new BadRequestException(
        'Formato de archivo no permitido. Solo se aceptan documentos PDF o imágenes JPG/PNG.',
      );
    }

    if (archivo.filename && !archivo.buffer && !archivo.path) {
      return this.evaluaciones_servicio.subirDocumentoFirmadoF03(
        dto,
        archivo,
        usuario,
      );
    }

    if (typeof this.evaluaciones_servicio.validarSubidaDocumentoFirmadoF03 === 'function') {
      await this.evaluaciones_servicio.validarSubidaDocumentoFirmadoF03(dto, usuario);
    }

    const resultado = await this.almacenamiento_servicio.guardarArchivo(
      archivo,
      'f03',
      'f03-firmado',
    );

    return this.evaluaciones_servicio.subirDocumentoFirmadoF03(
      dto,
      {
        ...archivo,
        filename: resultado.nombre_archivo,
        url: resultado.url,
      },
      usuario,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('f03/becario/:becario_id/documento-firmado')
  @ApiOperation({
    summary: 'Consultar el documento F-03 firmado y sellado adjunto de un becario',
    description:
      'Retorna los metadatos y URL de descarga del Formulario F-03 firmado y sellado por la iglesia para el periodo vigente.',
  })
  @ApiParam({ name: 'becario_id', description: 'ID del becario o usuario', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Metadatos del documento F-03 firmado y sellado.' })
  obtenerDocumentoFirmadoF03(
    @Param('becario_id', ParseIntPipe) becario_id: number,
  ) {
    return this.evaluaciones_servicio.obtenerDocumentoFirmadoF03(becario_id);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('f03/becario/:becario_id')
  @ApiOperation({
    summary: 'Obtener Formulario F-03 por ID de becario',
    description: 'Consulta los datos del pastor y las 13 respuestas ministeriales para un becario específico.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle de la evaluación F-03 del becario.', type: EvaluacionPastor })
  obtenerFormularioF03PorBecario(
    @Param('becario_id', ParseIntPipe) becario_id: number,
  ) {
    return this.evaluaciones_servicio.obtenerFormularioF03PorBecario(becario_id);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('receptor/f03')
  @ApiOperation({
    summary: 'Receptor de evaluación pastoral Formulario F-03 (Módulo 1)',
    description: 'Recibe y procesa respuestas del Formulario F-03 pastoral.',
  })
  @ApiResponse({ status: 201, description: 'Formulario F-03 procesado con éxito.', type: EvaluacionPastor })
  procesarReceptorF03(
    @Body() dto: GuardarFormularioF03Dto,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return this.evaluaciones_servicio.procesarReceptorF03(dto, usuario);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('f03/becario/:becario_id')
  @ApiOperation({
    summary: 'Registrar o actualizar el Formulario F-03 por ID de becario',
    description: 'Guarda las respuestas cualitativas, datos del pastor e iglesia local para un becario específico, o permite aprobar/observar desde administración.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiResponse({ status: 201, description: 'Formulario F-03 guardado con éxito.', type: EvaluacionPastor })
  registrarFormularioF03PorBecario(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: GuardarFormularioF03Dto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    return this.evaluaciones_servicio.registrarFormularioF03(becario_id, { ...dto, becario_id }, true, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put('f03/becario/:becario_id')
  @ApiOperation({
    summary: 'Revisar, aprobar u observar el Formulario F-03 por ID de becario',
    description: 'Permite a administración o supervisor revisar, convalidar u observar el Formulario F-03 devolviéndolo al becario.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Formulario F-03 revisado con éxito.', type: EvaluacionPastor })
  revisarFormularioF03PorBecario(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Body() dto: GuardarFormularioF03Dto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    return this.evaluaciones_servicio.registrarFormularioF03(becario_id, { ...dto, becario_id }, true, usuario);
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Patch('f03/becario/:becario_id/revertir-aprobacion')
  @ApiOperation({
    summary: 'Revertir la aprobación/convalidación de un Formulario F-03 sin borrar respuestas ni PDF',
    description: 'Devuelve una evaluación F-03 aprobada por error a estado en revisión de administración, limpiando el puntaje y la marca de convalidado, pero conservando las 13 respuestas y el documento firmado.',
  })
  @ApiParam({ name: 'becario_id', description: 'Identificador del becario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  revertirAprobacionF03(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.revertirAprobacionF03(
      becario_id,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Post('f03/becario/:becario_id/revertir-aprobacion')
  @ApiOperation({
    summary: 'Alias POST para revertir la aprobación de un Formulario F-03',
  })
  revertirAprobacionF03Post(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.revertirAprobacionF03(
      becario_id,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('f03/becario/:becarioId/documento-firmado')
  @ApiOperation({
    summary: 'Eliminar únicamente el documento F-03 firmado y sellado (PDF/foto) en R2/local',
    description:
      'Borra el archivo firmado de Cloudflare R2/local y limpia las referencias en evaluaciones y evaluaciones_pastor, dejando al becario habilitado para volver a subirlo o editar.',
  })
  @ApiParam({ name: 'becarioId', description: 'ID del becario o usuario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Documento firmado F-03 eliminado correctamente.' })
  eliminarDocumentoFirmadoF03(
    @Param('becarioId', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: string,
  ) {
    const periodo_numerico =
      periodo_id !== undefined && periodo_id !== '' && Number.isFinite(Number(periodo_id))
        ? Number(periodo_id)
        : undefined;
    return this.evaluaciones_servicio.eliminarDocumentoFirmadoF03(
      becario_id,
      periodo_numerico,
    );
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('f03/becario/:becarioId')
  @ApiOperation({
    summary: 'Reiniciar por completo la Evaluación de Iglesia F-03 (Módulo 1) de un becario',
    description:
      'Elimina el documento firmado en R2/local, la fila en evaluaciones_pastor y la evaluación del Módulo 1 en el periodo indicado (o activo) para permitir envío desde cero.',
  })
  @ApiParam({ name: 'becarioId', description: 'ID del becario o usuario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Evaluación F-03 reiniciada correctamente.' })
  reiniciarEvaluacionF03Becario(
    @Param('becarioId', ParseIntPipe) becario_id: number,
    @Query('periodo_id') periodo_id?: string,
  ) {
    const periodo_numerico =
      periodo_id !== undefined && periodo_id !== '' && Number.isFinite(Number(periodo_id))
        ? Number(periodo_id)
        : undefined;
    return this.evaluaciones_servicio.reiniciarEvaluacionF03Becario(
      becario_id,
      periodo_numerico,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get(':id')
  @ApiOperation({
    summary: 'Obtener evaluación por ID',
    description: 'Consulta los datos detallados de una evaluación específica y su formulario anexo.',
  })
  @ApiParam({ name: 'id', description: 'Identificador de la evaluación', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle de la evaluación.', type: Evaluacion })
  @ApiResponse({ status: 404, description: 'Evaluación no encontrada.' })
  obtenerPorId(@Param('id', ParseIntPipe) id: number) {
    return this.evaluaciones_servicio.obtenerPorId(id);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch(':id/estado')
  @ApiOperation({
    summary: 'Cambiar estado de una evaluación',
    description: 'Actualiza el estado de la evaluación (pendiente, completada, observada).',
  })
  @ApiParam({ name: 'id', description: 'Identificador de la evaluación', type: Number, example: 1 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        estado: {
          type: 'string',
          enum: Object.values(EstadoEvaluacion),
          example: 'completada',
        },
      },
      required: ['estado'],
    },
  })
  @ApiResponse({ status: 200, description: 'Estado actualizado.', type: Evaluacion })
  cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body('estado') estado: EstadoEvaluacion,
    @Body('observaciones') observaciones?: string,
  ) {
    return this.evaluaciones_servicio.cambiarEstado(id, estado, observaciones);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post(':id/formulario-f03')
  @ApiOperation({
    summary: 'Registrar o actualizar el Formulario F-03 Pastoral',
    description: 'Guarda las respuestas cualitativas, datos del pastor e iglesia local, y opcionalmente califica u observa la evaluación pastoral.',
  })
  @ApiParam({ name: 'id', description: 'Identificador de la evaluación principal (Módulo 1)', type: Number, example: 1 })
  @ApiResponse({ status: 201, description: 'Formulario F-03 guardado con éxito.', type: EvaluacionPastor })
  registrarFormularioF03(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GuardarFormularioF03Dto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    return this.evaluaciones_servicio.registrarFormularioF03(id, dto, false, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put(':id/formulario-f03')
  @ApiOperation({
    summary: 'Revisar, aprobar u observar el Formulario F-03 Pastoral por ID de evaluación',
    description: 'Permite a administración o supervisor actualizar, convalidar u observar el Formulario F-03.',
  })
  @ApiParam({ name: 'id', description: 'Identificador de la evaluación principal (Módulo 1)', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Formulario F-03 actualizado con éxito.', type: EvaluacionPastor })
  actualizarFormularioF03(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GuardarFormularioF03Dto,
    @UsuarioActual() usuario?: Usuario,
  ): Promise<EvaluacionPastor> {
    return this.evaluaciones_servicio.registrarFormularioF03(id, dto, false, usuario);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get(':id/formulario-f03')
  @ApiOperation({
    summary: 'Obtener Formulario F-03 Pastoral por ID de evaluación',
    description: 'Recupera el formulario de evaluación ministerial eclesial anexo al becario.',
  })
  @ApiParam({ name: 'id', description: 'Identificador de la evaluación', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Detalle del Formulario F-03.', type: EvaluacionPastor })
  obtenerFormularioF03(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<EvaluacionPastor> {
    return this.evaluaciones_servicio.obtenerFormularioF03(id);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Post('periodos')
  @ApiOperation({
    summary: 'Crear nuevo periodo semestral de evaluación',
    description: 'Crea un nuevo semestre con ponderaciones porcentuales dinámicas para los 5 módulos (suma debe ser 100).',
  })
  @ApiResponse({ status: 201, description: 'Periodo creado exitosamente.', type: PeriodoEvaluacion })
  @ApiResponse({ status: 400, description: 'La suma de pesos porcentuales no equivale al 100%.' })
  crearPeriodo(@Body() dto: CrearPeriodoEvaluacionDto): Promise<PeriodoEvaluacion> {
    return this.evaluaciones_servicio.crearPeriodo(dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Put('periodos/:id')
  @ApiOperation({
    summary: 'Actualizar configuración o pesos de un periodo semestral',
    description: 'Modifica los porcentajes o fechas del periodo asegurando que la suma sea 100%.',
  })
  @ApiParam({ name: 'id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Periodo actualizado exitosamente.', type: PeriodoEvaluacion })
  actualizarPeriodo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPeriodoEvaluacionDto,
  ): Promise<PeriodoEvaluacion> {
    return this.evaluaciones_servicio.actualizarPeriodo(id, dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Put('periodos/:id/estado')
  @ApiOperation({
    summary: 'Aperturar o cerrar semestre de evaluación (PUT)',
    description: 'Permite al administrador abrir o cerrar un periodo semestral de evaluaciones (abierto / cerrado).',
  })
  @ApiParam({ name: 'id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Estado del periodo actualizado.', type: PeriodoEvaluacion })
  actualizarEstadoPeriodo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoPeriodoDto,
  ): Promise<PeriodoEvaluacion> {
    return this.evaluaciones_servicio.cambiarEstadoPeriodo(id, dto.estado);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('periodos/:id/estado')
  @ApiOperation({
    summary: 'Cambiar estado de un periodo de evaluación (Patch)',
    description: 'Permite abrir o cerrar un periodo semestral de evaluaciones (abierto / cerrado).',
  })
  @ApiParam({ name: 'id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        estado: {
          type: 'string',
          enum: Object.values(EstadoPeriodo),
          example: 'cerrado',
        },
      },
      required: ['estado'],
    },
  })
  @ApiResponse({ status: 200, description: 'Estado del periodo actualizado.', type: PeriodoEvaluacion })
  cambiarEstadoPeriodo(
    @Param('id', ParseIntPipe) id: number,
    @Body('estado') estado: EstadoPeriodo,
  ): Promise<PeriodoEvaluacion> {
    return this.evaluaciones_servicio.cambiarEstadoPeriodo(id, estado);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('catalogos/periodos/:id/estado')
  @ApiOperation({
    summary: 'Cambiar estado de un periodo (alias catálogo)',
    description: 'Ruta alternativa para compatibilidad con paneles de administración.',
  })
  @ApiParam({ name: 'id', description: 'Identificador del periodo académico', type: Number, example: 1 })
  cambiarEstadoPeriodoCatalogo(
    @Param('id', ParseIntPipe) id: number,
    @Body('estado') estado: EstadoPeriodo,
  ): Promise<PeriodoEvaluacion> {
    return this.evaluaciones_servicio.cambiarEstadoPeriodo(id, estado);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('catalogos/modulos')
  @ApiOperation({
    summary: 'Listar catálogo de módulos evaluativos',
    description: 'Retorna los 5 módulos oficiales: Liderazgo F-03, Académica, Mentor, Escuela de Líderes y Socioeconómica.',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de módulos.', type: [ModuloEvaluacion] })
  listarModulos() {
    return this.evaluaciones_servicio.listarModulos();
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('catalogos/periodos')
  @ApiOperation({
    summary: 'Listar periodos académicos',
    description: 'Retorna los semestres académicos vigentes (ej. 2026-I, 2026-II).',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de periodos.', type: [PeriodoEvaluacion] })
  listarPeriodos() {
    return this.evaluaciones_servicio.listarPeriodos();
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('catalogos/evaluadores')
  @ApiOperation({
    summary: 'Listar tipos de evaluadores',
    description: 'Retorna el catálogo de evaluadores habilitados (pastor, supervisor, facilitador, etc.).',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de evaluadores.', type: [Evaluador] })
  listarEvaluadores() {
    return this.evaluaciones_servicio.listarEvaluadores();
  }

  // ==============================================================
  // GESTIÓN DINÁMICA DE CUESTIONARIOS Y EVALUACIONES
  // ==============================================================

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('cuestionarios')
  @ApiOperation({
    summary: 'Listar todos los cuestionarios e instrumentos evaluativos',
    description: 'Retorna los cuestionarios registrados con sus preguntas y metadatos.',
  })
  @ApiResponse({ status: 200, description: 'Lista de cuestionarios.', type: [Cuestionario] })
  listarCuestionarios(): Promise<Cuestionario[]> {
    return this.evaluaciones_servicio.listarCuestionarios();
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('cuestionarios/:id')
  @ApiOperation({
    summary: 'Obtener cuestionario por ID con sus preguntas ordenadas',
    description: 'Retorna la configuración completa del cuestionario y sus reactivos ordenados.',
  })
  @ApiParam({ name: 'id', description: 'ID del cuestionario', type: Number })
  @ApiResponse({ status: 200, description: 'Detalle del cuestionario.', type: Cuestionario })
  obtenerCuestionario(@Param('id', ParseIntPipe) id: number): Promise<Cuestionario> {
    return this.evaluaciones_servicio.obtenerCuestionarioPorId(id);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Post('cuestionarios')
  @ApiOperation({
    summary: 'Crear un nuevo cuestionario o instrumento evaluativo',
    description: 'Permite al administrador dar de alta un nuevo formulario o rúbrica de evaluación.',
  })
  @ApiResponse({ status: 201, description: 'Cuestionario creado exitosamente.', type: Cuestionario })
  crearCuestionario(@Body() dto: CrearCuestionarioDto): Promise<Cuestionario> {
    return this.evaluaciones_servicio.crearCuestionario(dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Put('cuestionarios/:id')
  @ApiOperation({
    summary: 'Actualizar metadatos de un cuestionario',
    description: 'Modifica título, código, descripción o módulo asociado.',
  })
  @ApiParam({ name: 'id', description: 'ID del cuestionario', type: Number })
  @ApiResponse({ status: 200, description: 'Cuestionario actualizado.', type: Cuestionario })
  actualizarCuestionario(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarCuestionarioDto,
  ): Promise<Cuestionario> {
    return this.evaluaciones_servicio.actualizarCuestionario(id, dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('cuestionarios/:id')
  @ApiOperation({
    summary: 'Eliminar un cuestionario',
    description: 'Remueve un cuestionario y en cascada todas sus preguntas asociadas.',
  })
  @ApiParam({ name: 'id', description: 'ID del cuestionario', type: Number })
  eliminarCuestionario(@Param('id', ParseIntPipe) id: number): Promise<{ mensaje: string }> {
    return this.evaluaciones_servicio.eliminarCuestionario(id);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Post('cuestionarios/:id/preguntas')
  @ApiOperation({
    summary: 'Agregar pregunta o criterio a un cuestionario',
    description: 'Añade un nuevo reactivo o criterio al cuestionario especificado.',
  })
  @ApiParam({ name: 'id', description: 'ID del cuestionario', type: Number })
  @ApiResponse({ status: 201, description: 'Pregunta agregada con éxito.', type: PreguntaCuestionario })
  agregarPregunta(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CrearPreguntaCuestionarioDto,
  ): Promise<PreguntaCuestionario> {
    return this.evaluaciones_servicio.agregarPreguntaCuestionario(id, dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Put('preguntas/:id')
  @ApiOperation({
    summary: 'Actualizar una pregunta existente',
    description: 'Modifica enunciado, tipo, opciones jsonb o peso de una pregunta.',
  })
  @ApiParam({ name: 'id', description: 'ID de la pregunta', type: Number })
  @ApiResponse({ status: 200, description: 'Pregunta actualizada.', type: PreguntaCuestionario })
  actualizarPregunta(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPreguntaCuestionarioDto,
  ): Promise<PreguntaCuestionario> {
    return this.evaluaciones_servicio.actualizarPreguntaCuestionario(id, dto);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Delete('preguntas/:id')
  @ApiOperation({
    summary: 'Eliminar una pregunta de un cuestionario',
    description: 'Remueve un reactivo o criterio específico.',
  })
  @ApiParam({ name: 'id', description: 'ID de la pregunta', type: Number })
  eliminarPregunta(@Param('id', ParseIntPipe) id: number): Promise<{ mensaje: string }> {
    return this.evaluaciones_servicio.eliminarPreguntaCuestionario(id);
  }

  @Roles(Rol.ADMINISTRADOR)
  @Post('cuestionarios/sembrar')
  @ApiOperation({
    summary: 'Sembrar cuestionarios base del sistema',
    description: 'Inicializa los cuestionarios reglamentarios (Bienestar, F-03, Mentor) si faltan en la base de datos.',
  })
  async sembrarCuestionarios(): Promise<{ mensaje: string }> {
    await this.evaluaciones_servicio.sembrarCuestionariosBase();
    return { mensaje: 'Cuestionarios e instrumentos base sembrados exitosamente.' };
  }

  // ==============================================================
  // ESCUELA DE LÍDERES CETI (MÓDULO 4) - PATRÓN CLASSROOM
  // ==============================================================

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('escuela-lideres/catalogo-tareas')
  @ApiOperation({
    summary: 'Obtener catálogo global de tareas de Escuela de Líderes CETI',
    description: 'Retorna el catálogo dinámico de tareas configuradas para todos los becarios.',
  })
  obtenerCatalogoTareasLideres() {
    return this.evaluaciones_servicio.obtenerCatalogoTareasEscuelaLideres();
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas/subir-lectura')
  @UseInterceptors(AnyFilesInterceptor(opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir uno o múltiples archivos de lectura/material para una tarea del catálogo de Escuela de Líderes',
  })
  async subirLecturaCatalogoLideres(@UploadedFiles() archivos: any[]) {
    const lista_archivos = Array.isArray(archivos) ? archivos.filter(Boolean) : [];
    if (lista_archivos.length === 0) {
      throw new BadRequestException('Se requiere adjuntar al menos un archivo de material de lectura');
    }

    const normalizarNombre = (nombre_crudo?: string): string => {
      const base = String(nombre_crudo || 'Material_Lectura.pdf').trim();
      if (/[ÃÂ]/.test(base)) {
        try {
          const decodificado = Buffer.from(base, 'latin1').toString('utf8');
          if (!decodificado.includes('\ufffd')) return decodificado;
        } catch {
          // conservar original
        }
      }
      return base;
    };

    const ahora_iso = new Date().toISOString();
    const subidos: Array<{
      url: string;
      nombre: string;
      tamano: number;
      tamano_legible: string;
      fecha_subida: string;
    }> = [];

    for (const archivo of lista_archivos) {
      const resultado = await this.almacenamiento_servicio.guardarArchivo(
        archivo,
        'escuela-lideres',
        'ceti',
      );
      const tamano_legible =
        archivo.size >= 1024 * 1024
          ? `${(archivo.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(archivo.size / 1024))} KB`;
      subidos.push({
        url: resultado.url,
        nombre: normalizarNombre(archivo.originalname),
        tamano: archivo.size,
        tamano_legible,
        fecha_subida: ahora_iso,
      });
    }

    const primero = subidos[0];
    return {
      exito: true,
      url: primero.url,
      nombre: primero.nombre,
      tamano: primero.tamano,
      tamano_legible: primero.tamano_legible,
      fecha_subida: primero.fecha_subida,
      archivos: subidos,
    };
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas/lectura-fragmento')
  @UseInterceptors(AnyFilesInterceptor(opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir un fragmento (< 3.5 MB) de un archivo grande de material de lectura',
  })
  async subirFragmentoLecturaCatalogoLideres(
    @UploadedFiles() archivos: any[],
    @Body() body: any,
  ) {
    const fragmento = Array.isArray(archivos) ? archivos.find(Boolean) : null;
    if (!fragmento || !Buffer.isBuffer(fragmento.buffer)) {
      throw new BadRequestException('Se requiere adjuntar el fragmento binario.');
    }
    const upload_id = String(body?.upload_id || '').trim();
    const indice = Number(body?.indice);
    const resultado = await this.almacenamiento_servicio.guardarFragmentoTemporal(
      upload_id,
      indice,
      fragmento.buffer,
    );
    return { exito: true, upload_id, indice, bytes: resultado.bytes };
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas/lectura-fragmento-b64')
  @ApiOperation({
    summary: 'Subir un fragmento codificado en base64 de un archivo de lectura (sin multipart)',
  })
  async subirFragmentoLecturaBase64(@Body() body: any) {
    const upload_id = String(body?.upload_id || '').trim();
    const indice = Number(body?.indice);
    const datos_base64 = typeof body?.datos_base64 === 'string' ? body.datos_base64.trim() : '';
    if (!datos_base64) {
      throw new BadRequestException('Se requiere el campo datos_base64 del fragmento.');
    }
    const buffer = Buffer.from(datos_base64, 'base64');
    const resultado = await this.almacenamiento_servicio.guardarFragmentoTemporal(
      upload_id,
      indice,
      buffer,
    );
    return { exito: true, upload_id, indice, bytes: resultado.bytes };
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas/lectura-completar')
  @ApiOperation({
    summary: 'Ensamblar fragmentos de un archivo de material de lectura y guardarlo en R2',
  })
  async completarFragmentoLecturaCatalogoLideres(@Body() body: any) {
    const upload_id = String(body?.upload_id || '').trim();
    const total_fragmentos = Number(body?.total_fragmentos);
    const nombre_crudo = String(body?.nombre_archivo || 'Material_Lectura.pdf').trim();
    const nombre_limpio = /[ÃÂ]/.test(nombre_crudo)
      ? (() => {
          try {
            const dec = Buffer.from(nombre_crudo, 'latin1').toString('utf8');
            return dec.includes('\ufffd') ? nombre_crudo : dec;
          } catch {
            return nombre_crudo;
          }
        })()
      : nombre_crudo;

    const resultado = await this.almacenamiento_servicio.ensamblarFragmentosYGuardar({
      upload_id,
      total_fragmentos,
      nombre_original: nombre_limpio,
      tipo_mime: body?.tipo_mime ? String(body.tipo_mime) : undefined,
      carpeta: 'escuela-lideres',
      prefijo: 'ceti',
      max_bytes: LIMITE_TAMANO_ARCHIVO_EVALUACION_BYTES,
    });
    const tamano_legible =
      resultado.tamano_bytes >= 1024 * 1024
        ? `${(resultado.tamano_bytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(resultado.tamano_bytes / 1024))} KB`;
    const fecha_subida = new Date().toISOString();
    const item = {
      url: resultado.url,
      nombre: nombre_limpio,
      tamano: resultado.tamano_bytes,
      tamano_legible,
      fecha_subida,
    };
    return {
      exito: true,
      ...item,
      archivos: [item],
    };
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Delete('escuela-lideres/catalogo-tareas/archivo')
  @ApiOperation({
    summary: 'Eliminar un archivo de material de lectura subido en R2 del catálogo de Escuela de Líderes',
  })
  @ApiQuery({ name: 'url', required: true, description: 'URL del archivo a eliminar del almacenamiento' })
  async eliminarArchivoLecturaCatalogoLideres(@Query('url') url: string) {
    if (!url || !url.trim()) {
      throw new BadRequestException('Debe especificar la URL del archivo a eliminar.');
    }
    const eliminado_storage = await this.almacenamiento_servicio.eliminarArchivoPorUrl(url.trim());
    return {
      eliminado: true,
      eliminado_storage,
      url: url.trim(),
    };
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas')
  @ApiOperation({
    summary: 'Crear o publicar una nueva tarea en el catálogo de Escuela de Líderes para todos los becarios',
  })
  crearTareaCatalogoLideres(@Body() dto: GuardarTareaCatalogoLideresDto) {
    return this.evaluaciones_servicio.guardarTareaCatalogoEscuelaLideres(dto);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Put('escuela-lideres/catalogo-tareas/:numero')
  @ApiOperation({
    summary: 'Editar una tarea existente del catálogo de Escuela de Líderes para todos los becarios',
  })
  actualizarTareaCatalogoLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: GuardarTareaCatalogoLideresDto,
  ) {
    return this.evaluaciones_servicio.guardarTareaCatalogoEscuelaLideres(dto, numero);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/catalogo-tareas/:numero')
  @ApiOperation({
    summary: 'Alias POST para editar una tarea existente del catálogo de Escuela de Líderes',
  })
  actualizarTareaCatalogoLideresPost(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: GuardarTareaCatalogoLideresDto,
  ) {
    return this.evaluaciones_servicio.guardarTareaCatalogoEscuelaLideres(dto, numero);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Get('escuela-lideres/tareas')
  @ApiOperation({
    summary: 'Listar las tareas CETI y estado de entrega del becario',
    description: 'Retorna las tareas formativas del semestre y el estado de entrega y calificación del becario.',
  })
  @ApiQuery({ name: 'becario_id', required: false, description: 'ID del becario (opcional para supervisor/admin)' })
  @ApiQuery({ name: 'periodo_id', required: false, description: 'ID del periodo académico' })
  obtenerTareasEscuelaLideres(
    @UsuarioActual() usuario: Usuario,
    @Query('becario_id') becario_id?: number,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerTareasEscuelaLideres(
      usuario,
      becario_id ? Number(becario_id) : undefined,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tareas/subir-evidencia')
  @UseInterceptors(AnyFilesInterceptor(opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir evidencia documental de tarea de Escuela de Líderes',
    description: 'Almacena el archivo en almacenamiento institucional (R2 o local) y retorna la URL.',
  })
  async subirEvidenciaLideres(@UploadedFiles() archivos: any[]) {
    const archivo = Array.isArray(archivos) && archivos.length > 0 ? archivos[0] : null;
    if (!archivo) {
      throw new BadRequestException('Se requiere adjuntar un archivo de evidencia');
    }
    const resultado = await this.almacenamiento_servicio.guardarArchivo(
      archivo,
      'escuela-lideres',
      'ceti',
    );
    return {
      url: resultado.url,
      archivo_evidencia_url: resultado.url,
      nombre_archivo: archivo.originalname,
      tamano_archivo: `${(archivo.size / 1024).toFixed(1)} KB`,
    };
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Get('escuela-lideres/tarea/:numero/entregas')
  @ApiOperation({
    summary: 'Listar entregas de todos los becarios activos para una tarea específica de Escuela de Líderes',
    description: 'Devuelve la nómina completa de becarios activos con su entrega actual (o estado pendiente) para evitar peticiones individuales.',
  })
  @ApiParam({ name: 'numero', description: 'Número de tarea CETI', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, description: 'ID del periodo académico' })
  obtenerEntregasPorTareaEscuelaLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @UsuarioActual() usuario: Usuario,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.obtenerEntregasPorTareaEscuelaLideres(
      numero,
      usuario,
      periodo_id ? Number(periodo_id) : undefined,
    );
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/evidencia')
  @UseInterceptors(AnyFilesInterceptor(opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Alias APK/Web: Subir uno o múltiples archivos de evidencia documental de una tarea específica de Escuela de Líderes',
  })
  async subirEvidenciaTareaPorNumeroLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @UploadedFiles() archivos: any[],
    @Body() body: any,
    @UsuarioActual() usuario: Usuario,
  ) {
    const lista_archivos = Array.isArray(archivos) ? archivos.filter(Boolean) : [];
    if (lista_archivos.length === 0) {
      throw new BadRequestException('Se requiere adjuntar al menos un archivo de evidencia');
    }
    const becario_id_body = body?.becario_id ? Number(body.becario_id) : undefined;
    if (
      usuario?.rol !== Rol.BECARIO &&
      (!becario_id_body || !Number.isFinite(becario_id_body) || becario_id_body <= 0)
    ) {
      throw new BadRequestException(
        'Se requiere especificar becario_id para subir la evidencia en nombre del becario.',
      );
    }

    const normalizarNombreArchivo = (nombre_crudo?: string): string => {
      const base = String(nombre_crudo || `Entrega_Tarea_${numero}.pdf`).trim();
      if (/[ÃÂ]/.test(base)) {
        try {
          const decodificado = Buffer.from(base, 'latin1').toString('utf8');
          if (!decodificado.includes('\ufffd')) return decodificado;
        } catch {
          // conservar original
        }
      }
      return base;
    };

    const ahora_iso = new Date().toISOString();
    const archivos_subidos: Array<{
      id: string;
      url: string;
      nombre: string;
      tamano: string;
      fecha_subida: string;
    }> = [];

    for (let idx = 0; idx < lista_archivos.length; idx++) {
      const archivo = lista_archivos[idx];
      const resultado = await this.almacenamiento_servicio.guardarArchivo(
        archivo,
        'escuela-lideres',
        'ceti',
      );
      const tamano_archivo =
        archivo.size >= 1024 * 1024
          ? `${(archivo.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(archivo.size / 1024))} KB`;
      archivos_subidos.push({
        id: `ev-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        url: resultado.url,
        nombre: normalizarNombreArchivo(archivo.originalname),
        tamano: tamano_archivo,
        fecha_subida: ahora_iso,
      });
    }

    const primero = archivos_subidos[0];
    const reemplazar_archivos =
      body?.reemplazar === true ||
      body?.reemplazar === 'true' ||
      body?.reemplazar_archivos === true ||
      body?.reemplazar_archivos === 'true';

    const entrega = await this.evaluaciones_servicio.entregarTareaEscuelaLideres(
      {
        tarea_numero: numero,
        becario_id: becario_id_body,
        periodo_id: body?.periodo_id ? Number(body.periodo_id) : undefined,
        archivo_evidencia_url: primero.url,
        nombre_archivo: primero.nombre,
        tamano_archivo: primero.tamano,
        archivos_evidencia: archivos_subidos,
        reemplazar_archivos,
        comentario_becario: body?.comentario_becario || body?.comentario,
      },
      usuario,
    );
    return {
      url: primero.url,
      archivo_evidencia_url: primero.url,
      nombre_archivo: primero.nombre,
      tamano_archivo: primero.tamano,
      fecha_subida: primero.fecha_subida,
      archivos_subidos,
      archivos_evidencia: entrega.archivos_evidencia || archivos_subidos,
      entrega,
    };
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/evidencia/fragmento')
  @UseInterceptors(AnyFilesInterceptor(opciones_subida_evaluaciones))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir un fragmento (< 3.5 MB) de una evidencia grande para evitar límites de payload en servidor',
  })
  async subirFragmentoEvidenciaTareaLideres(
    @Param('numero', ParseIntPipe) _numero: number,
    @UploadedFiles() archivos: any[],
    @Body() body: any,
  ) {
    const fragmento = Array.isArray(archivos) ? archivos.find(Boolean) : null;
    if (!fragmento || !Buffer.isBuffer(fragmento.buffer)) {
      throw new BadRequestException('Se requiere adjuntar el fragmento del archivo.');
    }
    const upload_id = String(body?.upload_id || '').trim();
    const indice = Number(body?.indice);
    const resultado = await this.almacenamiento_servicio.guardarFragmentoTemporal(
      upload_id,
      indice,
      fragmento.buffer,
    );
    return {
      exito: true,
      upload_id,
      indice,
      bytes: resultado.bytes,
    };
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/evidencia/fragmento-b64')
  @ApiOperation({
    summary: 'Subir un fragmento codificado en base64 de una evidencia (evita bloqueos multipart/WAF)',
  })
  async subirFragmentoEvidenciaBase64TareaLideres(
    @Param('numero', ParseIntPipe) _numero: number,
    @Body() body: any,
  ) {
    const upload_id = String(body?.upload_id || '').trim();
    const indice = Number(body?.indice);
    const datos_base64 = typeof body?.datos_base64 === 'string' ? body.datos_base64.trim() : '';
    if (!datos_base64) {
      throw new BadRequestException('Se requiere el campo datos_base64 del fragmento.');
    }
    const buffer = Buffer.from(datos_base64, 'base64');
    const resultado = await this.almacenamiento_servicio.guardarFragmentoTemporal(
      upload_id,
      indice,
      buffer,
    );
    return {
      exito: true,
      upload_id,
      indice,
      bytes: resultado.bytes,
    };
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/evidencia/completar')
  @ApiOperation({
    summary: 'Ensamblar fragmentos subidos de una evidencia de Escuela de Líderes y asociarla a la entrega',
  })
  async completarEvidenciaFragmentadaTareaLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() body: any,
    @UsuarioActual() usuario: Usuario,
  ) {
    const becario_id_body = body?.becario_id ? Number(body.becario_id) : undefined;
    if (
      usuario?.rol !== Rol.BECARIO &&
      (!becario_id_body || !Number.isFinite(becario_id_body) || becario_id_body <= 0)
    ) {
      throw new BadRequestException(
        'Se requiere especificar becario_id para subir la evidencia en nombre del becario.',
      );
    }

    const upload_id = String(body?.upload_id || '').trim();
    const total_fragmentos = Number(body?.total_fragmentos);
    const nombre_crudo = String(body?.nombre_archivo || `Entrega_Tarea_${numero}.pdf`).trim();
    const nombre_limpio = /[ÃÂ]/.test(nombre_crudo)
      ? (() => {
          try {
            const dec = Buffer.from(nombre_crudo, 'latin1').toString('utf8');
            return dec.includes('\ufffd') ? nombre_crudo : dec;
          } catch {
            return nombre_crudo;
          }
        })()
      : nombre_crudo;

    const resultado = await this.almacenamiento_servicio.ensamblarFragmentosYGuardar({
      upload_id,
      total_fragmentos,
      nombre_original: nombre_limpio,
      tipo_mime: body?.tipo_mime ? String(body.tipo_mime) : undefined,
      carpeta: 'escuela-lideres',
      prefijo: 'ceti',
      max_bytes: LIMITE_TAMANO_ARCHIVO_EVALUACION_BYTES,
    });

    const tamano_archivo =
      resultado.tamano_bytes >= 1024 * 1024
        ? `${(resultado.tamano_bytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(resultado.tamano_bytes / 1024))} KB`;
    const ahora_iso = new Date().toISOString();
    const archivo_subido = {
      id: `ev-${Date.now()}-0-${Math.random().toString(36).slice(2, 7)}`,
      url: resultado.url,
      nombre: nombre_limpio,
      tamano: tamano_archivo,
      fecha_subida: ahora_iso,
    };

    const reemplazar_archivos =
      body?.reemplazar === true ||
      body?.reemplazar === 'true' ||
      body?.reemplazar_archivos === true ||
      body?.reemplazar_archivos === 'true';

    const entrega = await this.evaluaciones_servicio.entregarTareaEscuelaLideres(
      {
        tarea_numero: numero,
        becario_id: becario_id_body,
        periodo_id: body?.periodo_id ? Number(body.periodo_id) : undefined,
        archivo_evidencia_url: archivo_subido.url,
        nombre_archivo: archivo_subido.nombre,
        tamano_archivo: archivo_subido.tamano,
        archivos_evidencia: [archivo_subido],
        reemplazar_archivos,
        comentario_becario: body?.comentario_becario || body?.comentario,
      },
      usuario,
    );

    return {
      url: archivo_subido.url,
      archivo_evidencia_url: archivo_subido.url,
      nombre_archivo: archivo_subido.nombre,
      tamano_archivo: archivo_subido.tamano,
      fecha_subida: archivo_subido.fecha_subida,
      archivos_subidos: [archivo_subido],
      archivos_evidencia: entrega.archivos_evidencia || [archivo_subido],
      entrega,
    };
  }

  @Roles(Rol.BECARIO, Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Delete('escuela-lideres/tarea/:numero/becario/:becarioId/archivo')
  @ApiOperation({
    summary: 'Eliminar un PDF específico de la entrega de Escuela de Líderes de un becario',
    description: 'Elimina el archivo indicado de la entrega y del almacenamiento R2; si era el último archivo, la tarea vuelve a estado pendiente.',
  })
  @ApiParam({ name: 'numero', description: 'Número de tarea CETI', type: Number })
  @ApiParam({ name: 'becarioId', description: 'ID del becario', type: Number })
  @ApiQuery({ name: 'archivo_id', required: false, description: 'ID del archivo dentro de archivos_evidencia' })
  @ApiQuery({ name: 'url', required: false, description: 'URL del archivo a eliminar' })
  @ApiQuery({ name: 'periodo_id', required: false, description: 'ID del periodo académico' })
  eliminarArchivoEvidenciaTareaLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @Param('becarioId', ParseIntPipe) becario_id: number,
    @UsuarioActual() usuario: Usuario,
    @Query('archivo_id') archivo_id?: string,
    @Query('url') url?: string,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.eliminarArchivoEvidenciaTareaEscuelaLideres({
      tarea_numero: numero,
      becario_id,
      periodo_id: periodo_id ? Number(periodo_id) : undefined,
      archivo_id,
      url,
      usuario,
    });
  }

  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @Delete('escuela-lideres/tarea/:numero/becario/:becarioId/archivos')
  @ApiOperation({
    summary: 'Eliminar todos los PDFs subidos de una tarea de Escuela de Líderes para un becario',
    description: 'Elimina todos los archivos de evidencia de la tarea del becario en BD y R2 y la deja pendiente para volver a subir.',
  })
  @ApiParam({ name: 'numero', description: 'Número de tarea CETI', type: Number })
  @ApiParam({ name: 'becarioId', description: 'ID del becario', type: Number })
  @ApiQuery({ name: 'periodo_id', required: false, description: 'ID del periodo académico' })
  eliminarTodosArchivosEvidenciaTareaLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @Param('becarioId', ParseIntPipe) becario_id: number,
    @UsuarioActual() usuario: Usuario,
    @Query('periodo_id') periodo_id?: number,
  ) {
    return this.evaluaciones_servicio.eliminarTodosArchivosEvidenciaTareaEscuelaLideres({
      tarea_numero: numero,
      becario_id,
      periodo_id: periodo_id ? Number(periodo_id) : undefined,
      usuario,
    });
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tareas/entregar')
  @ApiOperation({
    summary: 'Entregar tarea de Escuela de Líderes CETI',
    description: 'Registra la entrega de informe práctico con evidencia adjunta y comentario del becario.',
  })
  @ApiResponse({ status: 201, description: 'Tarea entregada con éxito.', type: EntregaTareaLideres })
  entregarTareaLideres(
    @Body() dto: EntregarTareaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ): Promise<EntregaTareaLideres> {
    return this.evaluaciones_servicio.entregarTareaEscuelaLideres(dto, usuario);
  }

  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/entregar')
  @ApiOperation({
    summary: 'Alias APK: Entregar tarea por número de Escuela de Líderes CETI',
  })
  entregarTareaPorNumeroLideres(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: EntregarTareaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ): Promise<EntregaTareaLideres> {
    return this.evaluaciones_servicio.entregarTareaEscuelaLideres(
      { ...dto, tarea_numero: numero },
      usuario,
    );
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('escuela-lideres/entregas/:id/revisar')
  @ApiOperation({
    summary: 'Revisar y calificar entrega de tarea CETI',
    description: 'El supervisor o facilitador califica la tarea (revisado/observado) y se recalcula automáticamente la nota del Módulo 4.',
  })
  @ApiParam({ name: 'id', description: 'ID de la entrega a calificar', type: Number })
  revisarEntregaLideres(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RevisarEntregaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.evaluaciones_servicio.revisarEntregaEscuelaLideres(id, dto, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/entregas/:id/revisar')
  @ApiOperation({
    summary: 'Alias POST para revisar y calificar entrega de tarea CETI por ID',
  })
  revisarEntregaLideresPost(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RevisarEntregaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.evaluaciones_servicio.revisarEntregaEscuelaLideres(id, dto, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Post('escuela-lideres/tarea/:numero/revisar')
  @ApiOperation({
    summary: 'Alias APK/Web: Revisar y calificar tarea de Escuela de Líderes por número de tarea y becario',
  })
  revisarTareaPorNumeroLideresPost(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: RevisarEntregaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.evaluaciones_servicio.revisarTareaPorNumeroEscuelaLideres(numero, dto, usuario);
  }

  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @Patch('escuela-lideres/tarea/:numero/revisar')
  @ApiOperation({
    summary: 'Alias PATCH: Revisar y calificar tarea de Escuela de Líderes por número de tarea y becario',
  })
  revisarTareaPorNumeroLideresPatch(
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: RevisarEntregaLideresDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.evaluaciones_servicio.revisarTareaPorNumeroEscuelaLideres(numero, dto, usuario);
  }
}
