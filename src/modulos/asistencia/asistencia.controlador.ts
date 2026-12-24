import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseIntPipe, UseGuards, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags, ApiParam, ApiQuery } from '@nestjs/swagger';
import { AsistenciaServicio, RespuestaAsistenciaPaginada } from './asistencia.servicio';
import { RegistroAsistencia } from './entidades/registro-asistencia.entidad';
import { Multa } from './entidades/multa.entidad';
import { CoordenadasDto } from './dtos/coordenadas.dto';
import { ConfirmarOrganizadorDto } from './dtos/confirmar-organizador.dto';
import { RegistrarAsistenciaManualDto } from './dtos/registrar-asistencia-manual.dto';
import { RectificarAsistenciaDto } from './dtos/rectificar-asistencia.dto';
import { RevisarSupervisorAsistenciaDto, AprobarAdminAsistenciaDto } from './dtos/revisar-asistencia.dto';
import { JwtGuardia } from '../autenticacion/jwt.guardia';
import { RolesGuardia } from '../autenticacion/roles.guardia';
import { Roles } from '../autenticacion/roles.decorador';
import { UsuarioActual } from '../autenticacion/usuario-actual.decorador';
import { Rol, Usuario } from '../usuarios/entidades/usuario.entidad';

@ApiTags('Asistencia')
@ApiBearerAuth('JWT-auth')
@Controller(['asistencia', 'api/asistencia'])
@UseGuards(JwtGuardia, RolesGuardia)
export class AsistenciaControlador {
  constructor(private readonly asistenciaServicio: AsistenciaServicio) {}

  @Post('ingreso')
  @Roles(Rol.BECARIO, Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Registrar marcación de ingreso',
    description: 'Valida mediante la fórmula de Haversine que el becario se encuentre dentro del radio de tolerancia de su sede asignada y registra la hora de entrada.',
  })
  @ApiResponse({
    status: 201,
    description: 'Ingreso registrado satisfactoriamente dentro de la geocerca.',
    type: RegistroAsistencia,
  })
  @ApiResponse({
    status: 400,
    description: 'Fuera del radio de tolerancia geodésica, ubicación simulada detectada o ya existe marcación previa.',
  })
  registrarIngreso(@Body() coordenadasDto: CoordenadasDto, @UsuarioActual() usuario: Usuario) {
    coordenadasDto.becario_id = usuario.id;
    return this.asistenciaServicio.registrarIngreso(coordenadasDto);
  }

  @Post('salida')
  @Roles(Rol.BECARIO, Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Registrar marcación de salida',
    description: 'Verifica la ubicación satelital actual del becario, calcula las horas cronológicas efectivas trabajadas y cierra la jornada.',
  })
  @ApiResponse({
    status: 201,
    description: 'Salida registrada satisfactoriamente y horas computadas.',
    type: RegistroAsistencia,
  })
  @ApiResponse({
    status: 400,
    description: 'No existe ingreso previo para hoy o la posición se encuentra fuera de rango.',
  })
  registrarSalida(@Body() coordenadasDto: CoordenadasDto, @UsuarioActual() usuario: Usuario) {
    coordenadasDto.becario_id = usuario.id;
    return this.asistenciaServicio.registrarSalida(coordenadasDto);
  }

  @Post('confirmar-organizador')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Llamar lista o confirmar presencia física en lote',
    description: 'Permite al organizador o supervisor confirmar formalmente la asistencia presencial de los becarios.',
  })
  @ApiResponse({ status: 200, description: 'Asistencia(s) confirmada(s) con éxito.' })
  confirmarOrganizador(@Body() dto: ConfirmarOrganizadorDto) {
    return this.asistenciaServicio.confirmarOrganizador(dto);
  }

  @Post('manual')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Registrar marcación manual por contingencia',
    description: 'Permite al administrador o supervisor asentar una asistencia cuando el becario no dispuso de megas o no pudo marcar.',
  })
  @ApiResponse({
    status: 201,
    description: 'Asistencia manual registrada satisfactoriamente.',
    type: RegistroAsistencia,
  })
  registrarManual(@Body() dto: RegistrarAsistenciaManualDto) {
    return this.asistenciaServicio.registrarAsistenciaManual(dto);
  }

  @Patch(':id/rectificar-hora')
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Rectificar hora de llegada y justificar retraso (Solo Administrador)',
    description: 'Permite exclusivamente al Administrador corregir la hora de llegada, anular minutos de retraso y multas, y registrar automáticamente la justificación institucional aprobada.',
  })
  @ApiParam({ name: 'id', description: 'ID del registro de asistencia', type: Number, example: 1 })
  @ApiResponse({
    status: 200,
    description: 'Asistencia rectificada y justificada satisfactoriamente.',
    type: RegistroAsistencia,
  })
  rectificarHora(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RectificarAsistenciaDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.asistenciaServicio.rectificarHoraYJustificar(id, dto, usuario?.id);
  }

  @Patch(':id/revisar-supervisor')
  @Roles(Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Revisión y validación de asistencia por el supervisor',
    description: 'Permite al supervisor revisar la marcación de asistencia del becario y emitir observaciones.',
  })
  @ApiParam({ name: 'id', description: 'ID del registro de asistencia', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Asistencia revisada por el supervisor.', type: RegistroAsistencia })
  revisarSupervisor(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RevisarSupervisorAsistenciaDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.asistenciaServicio.revisarSupervisor(id, dto, usuario.id);
  }

  @Patch([':id/aprobar-administracion', ':id/convalidar'])
  @Roles(Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Aprobación definitiva de asistencia por administración',
    description: 'Dictamina la aprobación formal o convalidación final de la marcación de asistencia.',
  })
  @ApiParam({ name: 'id', description: 'ID del registro de asistencia', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Asistencia aprobada por administración.', type: RegistroAsistencia })
  aprobarAdministracion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AprobarAdminAsistenciaDto,
    @UsuarioActual() usuario: Usuario,
  ) {
    return this.asistenciaServicio.aprobarAdministracion(id, dto, usuario.id);
  }

  @Get('multas')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Listar multas institucionales por retraso',
    description: 'Retorna todas las multas acumuladas por retrasos en Escuela de Líderes u otros eventos (filtradas por mentor si aplica).',
  })
  @ApiResponse({ status: 200, description: 'Catálogo de multas aplicadas.', type: [Multa] })
  obtenerMultas(
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
  ): Promise<Multa[]> {
    return this.asistenciaServicio.obtenerMultas(
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
    );
  }

  @Get('multas/mis-multas')
  @Roles(Rol.BECARIO)
  @ApiOperation({
    summary: 'Consultar multas del becario autenticado',
    description: 'Retorna las multas institucionales registradas en el expediente del becario en sesión.',
  })
  @ApiResponse({ status: 200, description: 'Listado personal de multas.', type: [Multa] })
  obtenerMisMultas(@UsuarioActual() usuario: Usuario): Promise<Multa[]> {
    return this.asistenciaServicio.obtenerMisMultas(usuario.id);
  }

  @Get('extracto-mensual')
  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Consultar extracto mensual de asistencia estilo bancario del usuario en sesión',
    description: 'Devuelve el extracto mensual con desglose cronológico diario de entradas, salidas, horas y saldo acumulado para el becario autenticado.',
  })
  @ApiQuery({
    name: 'mes',
    required: false,
    description: 'Filtro opcional por periodo (ej. 2026-05) o nombre de mes (ej. mayo)',
  })
  @ApiResponse({
    status: 200,
    description: 'Extracto mensual de asistencia estructurado en formato bancario.',
  })
  obtenerMiExtractoMensual(
    @UsuarioActual() usuario: Usuario,
    @Req() req: any,
    @Query('mes') mes?: string,
  ) {
    const usuario_id = req?.user?.id || req?.user?.sub || usuario?.id;
    return this.asistenciaServicio.obtenerExtractoMensual(usuario_id, mes, true, usuario);
  }

  @Get('extracto-mensual/:becario_id')
  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Consultar extracto mensual de asistencia estilo bancario por ID de becario',
    description: 'Devuelve el extracto mensual con desglose diario, horas del día y saldo acumulado para un becario específico.',
  })
  @ApiParam({
    name: 'becario_id',
    type: Number,
    description: 'ID del becario a consultar',
    example: 1,
  })
  @ApiQuery({
    name: 'mes',
    required: false,
    description: 'Filtro opcional por periodo o nombre de mes',
  })
  @ApiResponse({
    status: 200,
    description: 'Extracto mensual de asistencia estructurado en formato bancario.',
  })
  obtenerExtractoMensualPorBecario(
    @Param('becario_id', ParseIntPipe) becario_id: number,
    @Query('mes') mes?: string,
    @UsuarioActual() usuario?: Usuario,
  ) {
    return this.asistenciaServicio.obtenerExtractoMensual(becario_id, mes, false, usuario);
  }

  @Get('mis-asistencias')
  @Roles(Rol.BECARIO, Rol.SUPERVISOR, Rol.ADMINISTRADOR)
  @ApiOperation({
    summary: 'Consultar asistencias del becario autenticado',
    description: 'Retorna el historial de marcaciones del becario en sesión (o de los becarios designados si es mentor).',
  })
  @ApiResponse({ status: 200, description: 'Listado personal de asistencias.', type: [RegistroAsistencia] })
  obtenerMisAsistencias(
    @UsuarioActual() usuario: Usuario,
    @Query('becario_id') becario_id?: number,
  ): Promise<RegistroAsistencia[]> {
    return this.asistenciaServicio.obtenerPorUsuario(usuario.id, becario_id, usuario);
  }

  @Get('horas-mensuales')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR, Rol.BECARIO)
  @ApiOperation({
    summary: 'Resumen de horas mensuales trabajadas por becario',
    description: 'Devuelve el resumen de horas acumuladas por mes (corte día 25, ciclo 25 al 24) para cada becario y el total acumulado en el periodo.',
  })
  @ApiQuery({ name: 'mes', required: false, description: 'Periodo de corte (ej. 2026-12)' })
  @ApiResponse({
    status: 200,
    description: 'Resumen consolidado de horas trabajadas por mes.',
  })
  obtenerHorasMensuales(
    @UsuarioActual() usuario?: Usuario,
    @Query('supervisor_id') supervisor_id?: number,
    @Query('mes') mes?: string,
  ) {
    return this.asistenciaServicio.obtenerHorasMensuales(
      usuario,
      supervisor_id ? Number(supervisor_id) : undefined,
      mes,
    );
  }

  @Get('paginado')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR, Rol.BECARIO)
  @ApiOperation({
    summary: 'Listar registros de asistencia con paginación y filtros históricos',
    description:
      'Retorna los registros de asistencia paginados con total real, resumen KPI y soporte de filtros por fecha, actividad, estado, sede y búsqueda sin tope artificial.',
  })
  @ApiQuery({ name: 'pagina', required: false, description: 'Número de página (base 1)', example: 1 })
  @ApiQuery({ name: 'limite', required: false, description: 'Registros por página (1 a 200)', example: 50 })
  @ApiQuery({ name: 'desplazamiento', required: false, description: 'Desplazamiento opcional (offset)' })
  @ApiQuery({ name: 'fecha_inicio', required: false, description: 'Fecha inicial YYYY-MM-DD' })
  @ApiQuery({ name: 'fecha_fin', required: false, description: 'Fecha final YYYY-MM-DD' })
  @ApiQuery({ name: 'tipo', required: false, description: 'Tipo de actividad' })
  @ApiQuery({ name: 'estado', required: false, description: 'Estado calculado de auditoría' })
  @ApiQuery({ name: 'sede', required: false, description: 'Nombre exacto de sede' })
  @ApiQuery({ name: 'busqueda', required: false, description: 'Texto libre (becario, CI, carrera, sede o fecha)' })
  @ApiResponse({
    status: 200,
    description: 'Página de registros de asistencia con metadatos de paginación y resumen.',
  })
  obtenerPaginado(
    @UsuarioActual() usuario: Usuario,
    @Query('becario_id') becario_id?: number,
    @Query('tipo') tipo?: string,
    @Query('estado') estado?: string,
    @Query('sede') sede?: string,
    @Query('busqueda') busqueda?: string,
    @Query('fecha_inicio') fecha_inicio?: string,
    @Query('fecha_fin') fecha_fin?: string,
    @Query('supervisor_id') supervisor_id?: number,
    @Query('pagina') pagina?: number,
    @Query('limite') limite?: number,
    @Query('desplazamiento') desplazamiento?: number,
  ): Promise<RespuestaAsistenciaPaginada> {
    return this.asistenciaServicio.obtenerPaginado({
      tipo,
      estado,
      sede,
      busqueda,
      fecha_inicio,
      fecha_fin,
      becario_id: becario_id ? Number(becario_id) : undefined,
      usuario,
      supervisor_id: supervisor_id ? Number(supervisor_id) : undefined,
      pagina: pagina !== undefined ? Number(pagina) : undefined,
      limite: limite !== undefined ? Number(limite) : undefined,
      desplazamiento: desplazamiento !== undefined ? Number(desplazamiento) : undefined,
    });
  }

  @Get()
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR, Rol.BECARIO)
  @ApiOperation({
    summary: 'Listar registros de asistencia',
    description: 'Retorna el historial consolidado de marcaciones de asistencia. Si el usuario autenticado es becario o mentor, filtra automáticamente sus registros.',
  })
  @ApiResponse({
    status: 200,
    description: 'Historial de registros de asistencia.',
    type: [RegistroAsistencia],
  })
  obtenerTodos(
    @UsuarioActual() usuario: Usuario,
    @Query('becario_id') becario_id?: number,
    @Query('tipo') tipo?: string,
    @Query('estado') estado?: string,
    @Query('sede') sede?: string,
    @Query('busqueda') busqueda?: string,
    @Query('fecha_inicio') fecha_inicio?: string,
    @Query('fecha_fin') fecha_fin?: string,
    @Query('supervisor_id') supervisor_id?: number,
    @Query('limite') limite?: number,
    @Query('pagina') pagina?: number,
    @Query('desplazamiento') desplazamiento?: number,
  ): Promise<RegistroAsistencia[]> {
    if (
      usuario &&
      usuario.rol === Rol.BECARIO &&
      !fecha_inicio &&
      !fecha_fin &&
      !pagina &&
      desplazamiento === undefined &&
      !busqueda &&
      !estado &&
      !sede
    ) {
      return this.asistenciaServicio.obtenerPorUsuario(usuario.id, becario_id, usuario);
    }
    return this.asistenciaServicio.obtenerTodos({
      tipo,
      estado,
      sede,
      busqueda,
      fecha_inicio,
      fecha_fin,
      becario_id: becario_id ? Number(becario_id) : undefined,
      usuario,
      supervisor_id: supervisor_id ? Number(supervisor_id) : undefined,
      limite: limite !== undefined ? Number(limite) : undefined,
      pagina: pagina !== undefined ? Number(pagina) : undefined,
      desplazamiento: desplazamiento !== undefined ? Number(desplazamiento) : undefined,
    });
  }

  @Delete(':id')
  @Roles(Rol.ADMINISTRADOR, Rol.SUPERVISOR)
  @ApiOperation({
    summary: 'Eliminar registro de asistencia',
    description:
      'Permite a Administración o Supervisores autorizados eliminar registros de asistencia erróneos o de prueba.',
  })
  @ApiParam({ name: 'id', description: 'Identificador del registro de asistencia', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Registro de asistencia eliminado correctamente.' })
  @ApiResponse({ status: 403, description: 'No autorizado para eliminar registros de este becario.' })
  @ApiResponse({ status: 404, description: 'Registro de asistencia no encontrado.' })
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: Usuario,
  ): Promise<{ mensaje: string; id: number }> {
    return this.asistenciaServicio.eliminar(id, usuario);
  }
}
