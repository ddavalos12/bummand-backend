import { Controller, Get, Put, Body, UseGuards, HttpStatus, Optional } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CODIGOS_ERROR } from '../../nucleo/errores/codigos-error.constante';
import { ExcepcionBumand } from '../../nucleo/errores/excepcion-bumand';
import { JwtGuardia } from '../autenticacion/jwt.guardia';
import { UsuarioActual } from '../autenticacion/usuario-actual.decorador';
import { Usuario, Rol } from './entidades/usuario.entidad';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Becario } from '../becarios/entidades/becario.entidad';
import { UsuariosServicio } from './usuarios.servicio';
import { normalizarBloquesLugarPractica } from '../lugares-practica/normalizar-bloques.utilidad';

@ApiTags('Perfil')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtGuardia)
@Controller()
export class PerfilControlador {
  constructor(
    @InjectRepository(Becario)
    private readonly becarioRepositorio: Repository<Becario>,
    @InjectRepository(Usuario)
    private readonly usuarioRepositorio: Repository<Usuario>,
    @Optional()
    private readonly usuariosServicio?: UsuariosServicio,
  ) {}

  @Get(['perfil', 'api/perfil'])
  @ApiOperation({ summary: 'Obtener perfil del usuario autenticado' })
  async obtenerPerfil(@UsuarioActual() usuarioAutenticado: Usuario) {
    const usuario_db = await this.usuarioRepositorio.findOne({
      where: { id: usuarioAutenticado.id },
      relations: { correos_adicionales: true },
    });
    const correo_alternativo =
      usuario_db?.correo_alternativo ?? usuarioAutenticado.correo_alternativo ?? null;
    const correos_adicionales =
      usuario_db?.correos_adicionales ?? usuarioAutenticado.correos_adicionales ?? [];

    if (usuarioAutenticado.rol === Rol.BECARIO) {
      const becario = await this.becarioRepositorio.findOne({
        where: { usuario: { id: usuarioAutenticado.id } },
        relations: {
          usuario: true,
          supervisor: true,
          lugar_practica: true,
          iglesia: true,
          horarios_apoyo: true,
        },
      });
      if (becario) {
        const lugar_normalizado = becario.lugar_practica
          ? {
              id: becario.lugar_practica.id,
              nombre: becario.lugar_practica.nombre,
              direccion: becario.lugar_practica.direccion ?? null,
              latitud: Number(becario.lugar_practica.latitud),
              longitud: Number(becario.lugar_practica.longitud),
              radio_tolerancia_m: Number(becario.lugar_practica.radio_tolerancia_m),
              bloques: normalizarBloquesLugarPractica(becario.lugar_practica.bloques) ?? [],
            }
          : null;
        return {
          id: becario.id,
          becario_id: becario.id,
          usuario_id: usuarioAutenticado.id,
          ci: becario.ci,
          nombre: usuario_db?.nombre || becario.nombre || usuarioAutenticado.nombre,
          correo: usuario_db?.correo || usuarioAutenticado.correo,
          correo_alternativo,
          correos_adicionales,
          rol: usuarioAutenticado.rol,
          telefono: becario.celular ?? null,
          celular: becario.celular ?? null,
          direccion: becario.direccion ?? null,
          lugar_expedicion: becario.lugar_expedicion ?? null,
          modalidad_carrera: becario.modalidad_carrera ?? null,
          semestre: becario.modalidad_carrera ?? null,
          carrera: becario.carrera,
          universidad: becario.universidad,
          institucion: becario.institucion,
          unidad: becario.unidad,
          ubicacion: becario.ubicacion,
          horario_semanal: becario.horario_semanal ?? null,
          horarios_apoyo: becario.horarios_apoyo ?? [],
          datos_confirmados: Boolean(becario.datos_confirmados),
          ultimo_mes_datos_confirmados: becario.ultimo_mes_datos_confirmados ?? null,
          url_carnet: becario.url_carnet ?? null,
          url_kardex: becario.url_kardex ?? null,
          iglesia_nombre: becario.iglesia?.nombre ?? null,
          lugar_practica_id: becario.lugar_practica_id ?? lugar_normalizado?.id ?? null,
          lugarPractica: lugar_normalizado,
          lugar_practica: lugar_normalizado,
          iglesia: becario.iglesia,
          supervisor: becario.supervisor,
        };
      }
    }

    return {
      id: usuarioAutenticado.id,
      usuario_id: usuarioAutenticado.id,
      nombre: usuario_db?.nombre || usuarioAutenticado.nombre,
      correo: usuario_db?.correo || usuarioAutenticado.correo,
      correo_alternativo,
      correos_adicionales,
      rol: usuarioAutenticado.rol,
      lugarPractica: null,
      lugar_practica: null,
    };
  }

  @Put(['perfil', 'api/perfil'])
  @ApiOperation({ summary: 'Actualizar perfil del usuario autenticado' })
  async actualizarPerfil(
    @UsuarioActual() usuarioAutenticado: Usuario,
    @Body() datos: Record<string, unknown>,
  ) {
    if (usuarioAutenticado.rol === Rol.BECARIO) {
      const campos_protegidos = ['universidad', 'carrera', 'iglesia_id', 'lugar_practica_id', 'supervisor_id'];
      const contiene_protegido = campos_protegidos.some(
        (campo) => datos[campo] !== undefined && datos[campo] !== null,
      );

      if (contiene_protegido) {
        throw new ExcepcionBumand(
          CODIGOS_ERROR.ERR_AUTORIZACION_0001,
          'No está autorizado para modificar campos protegidos de becario: universidad, carrera, iglesia, lugar de práctica o supervisor',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    if (typeof datos.nombre === 'string' && datos.nombre.trim() !== '') {
      usuarioAutenticado.nombre = datos.nombre.trim();
      await this.usuarioRepositorio.save(usuarioAutenticado);
    }

    if (usuarioAutenticado.rol === Rol.BECARIO) {
      const becario = await this.becarioRepositorio.findOne({
        where: { usuario: { id: usuarioAutenticado.id } },
      });
      if (becario) {
        let modificado = false;
        const tel = datos.celular ?? datos.telefono;
        if (typeof tel === 'string' && tel.trim() !== '') {
          becario.celular = tel.trim();
          modificado = true;
        }
        if (typeof datos.direccion === 'string' && datos.direccion.trim() !== '') {
          becario.direccion = datos.direccion.trim();
          modificado = true;
        }
        if (typeof datos.nombre === 'string' && datos.nombre.trim() !== '') {
          becario.nombre = datos.nombre.trim();
          modificado = true;
        }
        if (modificado) {
          await this.becarioRepositorio.save(becario);
        }
      }
    }

    if (datos.correo_alternativo !== undefined) {
      const nuevo_correo_alt =
        typeof datos.correo_alternativo === 'string' && datos.correo_alternativo.trim() !== ''
          ? datos.correo_alternativo.trim().toLowerCase()
          : null;

      if (this.usuariosServicio) {
        await this.usuariosServicio.actualizarCorreoAlternativo(
          usuarioAutenticado.id,
          nuevo_correo_alt,
        );
      } else {
        usuarioAutenticado.correo_alternativo = nuevo_correo_alt;
        await this.usuarioRepositorio.save(usuarioAutenticado);
      }
    }

    return this.obtenerPerfil(usuarioAutenticado);
  }
}
