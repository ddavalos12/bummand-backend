import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Usuario, Rol, EstadoUsuario } from './entidades/usuario.entidad';
import { CorreoUsuario } from './entidades/correo-usuario.entidad';
import { Becario } from '../becarios/entidades/becario.entidad';
import { normalizarBloquesLugarPractica } from '../lugares-practica/normalizar-bloques.utilidad';
import { CrearUsuarioDto } from './dtos/crear-usuario.dto';
import { ActualizarPerfilUsuarioDto } from './dtos/actualizar-perfil-usuario.dto';
import { CambiarContrasenaDto } from './dtos/cambiar-contrasena.dto';
import { ActualizarUsuarioAdminDto } from './dtos/actualizar-usuario-admin.dto';
import { hashearContrasena, verificarContrasena } from '../../utilidades/hash.utilidad';

@Injectable()
export class UsuariosServicio {
  constructor(
    @InjectRepository(Usuario)
    private readonly usuarioRepositorio: Repository<Usuario>,
    @Optional()
    @InjectRepository(CorreoUsuario)
    private readonly correoUsuarioRepositorio?: Repository<CorreoUsuario>,
    @Optional()
    @InjectRepository(Becario)
    private readonly becarioRepositorio?: Repository<Becario>,
  ) {}

  async verificarCorreoDisponible(
    correo: string,
    excluir_usuario_id?: number,
  ): Promise<string> {
    const correo_limpio = (correo || '').trim().toLowerCase();
    if (!correo_limpio || !correo_limpio.includes('@')) {
      throw new BadRequestException('Debe proporcionar un correo electrónico válido.');
    }

    const existente_principal = await this.usuarioRepositorio.findOne({
      where: [
        { correo: correo_limpio },
        { correo_alternativo: correo_limpio },
      ],
    });

    if (
      existente_principal &&
      (excluir_usuario_id === undefined ||
        existente_principal.id !== excluir_usuario_id)
    ) {
      throw new ConflictException(
        'Ya existe un usuario con este correo registrado en el sistema.',
      );
    }

    if (this.correoUsuarioRepositorio) {
      const existente_adicional = await this.correoUsuarioRepositorio.findOne({
        where: { correo: correo_limpio },
      });
      if (
        existente_adicional &&
        (excluir_usuario_id === undefined ||
          existente_adicional.usuario_id !== excluir_usuario_id)
      ) {
        throw new ConflictException(
          'Este correo electrónico ya está vinculado a otra cuenta de usuario.',
        );
      }
    }

    return correo_limpio;
  }

  async crear(dto: CrearUsuarioDto): Promise<Usuario> {
    if (dto.rol === Rol.BECARIO) {
      throw new ConflictException('Los becarios deben crearse desde el módulo de becarios.');
    }

    const correo_limpio = await this.verificarCorreoDisponible(dto.correo);

    const nuevo_usuario = this.usuarioRepositorio.create({
      ...dto,
      correo: correo_limpio,
      contrasena_hash: await hashearContrasena(dto.contrasena),
    });

    return this.usuarioRepositorio.save(nuevo_usuario);
  }

  async listar(rol_filtro?: Rol): Promise<Usuario[]> {
    const condicion_where = rol_filtro ? { rol: rol_filtro } : {};
    return this.usuarioRepositorio.find({
      where: condicion_where,
      select: {
        id: true,
        nombre: true,
        correo: true,
        correo_alternativo: true,
        rol: true,
        estado: true,
        correo_confirmado: true,
        created_at: true,
      },
      relations: {
        correos_adicionales: true,
        becario: true,
      },
      order: { id: 'ASC' },
    });
  }

  async cambiarEstado(id: number, estado: EstadoUsuario): Promise<Usuario> {
    const usuario = await this.usuarioRepositorio.findOne({ where: { id } });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }
    usuario.estado = estado;
    return this.usuarioRepositorio.save(usuario);
  }

  async obtenerTodos(): Promise<Usuario[]> {
    return this.usuarioRepositorio.find();
  }

  async obtenerPorId(id: number): Promise<Usuario | null> {
    return this.usuarioRepositorio.findOne({ where: { id } });
  }

  async obtenerPorIdConRelaciones(id: number): Promise<Usuario | null> {
    return this.usuarioRepositorio.findOne({
      where: { id },
      relations: {
        becario: { horarios_apoyo: true, lugar_practica: true },
        correos_adicionales: true,
      },
    });
  }

  async obtenerPorCorreo(correo: string): Promise<Usuario | null> {
    return this.obtenerPorCorreoConRelaciones(correo);
  }

  async obtenerPorCorreoConRelaciones(correo: string): Promise<Usuario | null> {
    const correo_limpio = (correo || '').trim().toLowerCase();
    if (!correo_limpio) return null;

    let usuario = await this.usuarioRepositorio.findOne({
      where: [
        { correo: correo_limpio },
        { correo_alternativo: correo_limpio },
      ],
      relations: {
        becario: { horarios_apoyo: true, lugar_practica: true },
        correos_adicionales: true,
      },
    });

    if (!usuario) {
      usuario = await this.usuarioRepositorio.findOne({
        where: { correo },
        relations: { becario: { horarios_apoyo: true, lugar_practica: true } },
      });
    }

    if (!usuario && this.correoUsuarioRepositorio) {
      const registro_correo = await this.correoUsuarioRepositorio.findOne({
        where: { correo: correo_limpio },
      });
      if (registro_correo) {
        usuario = await this.obtenerPorIdConRelaciones(registro_correo.usuario_id);
      }
    }

    return usuario;
  }

  async listarCorreosUsuario(usuario_id: number) {
    const usuario = await this.obtenerPorIdConRelaciones(usuario_id);
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const adicionales = this.correoUsuarioRepositorio
      ? await this.correoUsuarioRepositorio.find({
          where: { usuario_id },
          order: { id: 'ASC' },
        })
      : usuario.correos_adicionales || [];

    return {
      usuario_id: usuario.id,
      correo_principal: usuario.correo,
      correo_alternativo: usuario.correo_alternativo || null,
      correos_adicionales: adicionales,
    };
  }

  async agregarCorreoAlternativo(
    usuario_id: number,
    correo: string,
    etiqueta?: string,
  ) {
    const usuario = await this.obtenerPorIdConRelaciones(usuario_id);
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const correo_limpio = await this.verificarCorreoDisponible(correo, usuario_id);

    if (usuario.correo.trim().toLowerCase() === correo_limpio) {
      throw new ConflictException(
        'Este correo ya está registrado como tu correo principal.',
      );
    }

    if (this.correoUsuarioRepositorio) {
      const ya_vinculado = await this.correoUsuarioRepositorio.findOne({
        where: { usuario_id, correo: correo_limpio },
      });
      if (ya_vinculado) {
        throw new ConflictException(
          'Este correo alternativo ya se encuentra vinculado a tu cuenta.',
        );
      }

      const nuevo_correo = this.correoUsuarioRepositorio.create({
        usuario_id,
        correo: correo_limpio,
        etiqueta: etiqueta?.trim() || 'Alternativo',
      });
      await this.correoUsuarioRepositorio.save(nuevo_correo);
    }

    if (!usuario.correo_alternativo) {
      usuario.correo_alternativo = correo_limpio;
      await this.usuarioRepositorio.save(usuario);
    }

    return this.listarCorreosUsuario(usuario_id);
  }

  async eliminarCorreoAlternativo(usuario_id: number, correo_id: number) {
    const usuario = await this.obtenerPorIdConRelaciones(usuario_id);
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (!this.correoUsuarioRepositorio) {
      throw new BadRequestException('Repositorio de correos adicionales no disponible');
    }

    const registro = await this.correoUsuarioRepositorio.findOne({
      where: { id: correo_id, usuario_id },
    });

    if (!registro) {
      throw new NotFoundException('Correo alternativo no encontrado en tu cuenta');
    }

    const correo_eliminado = registro.correo;
    await this.correoUsuarioRepositorio.remove(registro);

    if (usuario.correo_alternativo === correo_eliminado) {
      const restantes = await this.correoUsuarioRepositorio.find({
        where: { usuario_id },
        order: { id: 'ASC' },
      });
      usuario.correo_alternativo = restantes.length > 0 ? restantes[0].correo : null;
      await this.usuarioRepositorio.save(usuario);
    }

    return this.listarCorreosUsuario(usuario_id);
  }

  async actualizarCorreoAlternativo(
    usuario_id: number,
    correo_alternativo: string | null,
  ) {
    const usuario = await this.obtenerPorIdConRelaciones(usuario_id);
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (!correo_alternativo || correo_alternativo.trim() === '') {
      const anterior = usuario.correo_alternativo;
      usuario.correo_alternativo = null;
      await this.usuarioRepositorio.save(usuario);

      if (anterior && this.correoUsuarioRepositorio) {
        const reg_anterior = await this.correoUsuarioRepositorio.findOne({
          where: { usuario_id, correo: anterior },
        });
        if (reg_anterior) {
          await this.correoUsuarioRepositorio.remove(reg_anterior);
        }
      }
      return this.listarCorreosUsuario(usuario_id);
    }

    const correo_limpio = await this.verificarCorreoDisponible(
      correo_alternativo,
      usuario_id,
    );

    if (usuario.correo.trim().toLowerCase() === correo_limpio) {
      throw new ConflictException(
        'El correo alternativo no puede ser idéntico al correo principal.',
      );
    }

    usuario.correo_alternativo = correo_limpio;
    await this.usuarioRepositorio.save(usuario);

    if (this.correoUsuarioRepositorio) {
      const existente = await this.correoUsuarioRepositorio.findOne({
        where: { usuario_id, correo: correo_limpio },
      });
      if (!existente) {
        const nuevo = this.correoUsuarioRepositorio.create({
          usuario_id,
          correo: correo_limpio,
          etiqueta: 'Alternativo',
        });
        await this.correoUsuarioRepositorio.save(nuevo);
      }
    }

    return this.listarCorreosUsuario(usuario_id);
  }

  async confirmarCorreo(token: string, correo?: string): Promise<Usuario> {
    const condicion: Record<string, unknown> = { token_confirmacion: token };
    if (correo) {
      condicion.correo = correo;
    }
    const usuario = await this.usuarioRepositorio.findOne({ where: condicion });
    if (!usuario) {
      throw new BadRequestException('Token de confirmación de correo inválido o no encontrado');
    }
    usuario.correo_confirmado = true;
    usuario.token_confirmacion = null;
    return this.usuarioRepositorio.save(usuario);
  }

  async obtenerMiPerfilCompleto(usuario_id: number) {
    const usuario = await this.usuarioRepositorio.findOne({
      where: { id: usuario_id },
      relations: {
        correos_adicionales: true,
        becario: { horarios_apoyo: true, lugar_practica: true },
      },
    });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    let becario = usuario.becario;
    if (!becario && this.becarioRepositorio) {
      becario = (await this.becarioRepositorio.findOne({
        where: { usuario_id },
        relations: { horarios_apoyo: true, lugar_practica: true },
      })) as any;
    }

    const horarios_apoyo_activos = Array.isArray(becario?.horarios_apoyo)
      ? becario.horarios_apoyo
          .filter((h) => h.activo !== false)
          .map((h) => ({
            id: h.id,
            dia_semana: h.dia_semana,
            hora_inicio: h.hora_inicio,
            hora_fin: h.hora_fin,
            turno: h.turno ?? null,
            activo: h.activo !== false,
          }))
      : [];

    const lugar_practica_normalizado = becario?.lugar_practica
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

    const becario_datos = becario
      ? {
          id: becario.id,
          ci: becario.ci ?? null,
          telefono: becario.celular ?? (becario as any).telefono ?? null,
          celular: becario.celular ?? null,
          direccion: becario.direccion ?? null,
          universidad: becario.universidad ?? null,
          carrera: becario.carrera ?? null,
          semestre: becario.modalidad_carrera ?? (becario as any).semestre ?? null,
          modalidad_pasajes: becario.modalidad_pasajes ?? null,
          configuracion_pasajes_actividades: becario.configuracion_pasajes_actividades ?? null,
          horario_semanal: becario.horario_semanal ?? null,
          horarios_apoyo: horarios_apoyo_activos,
          horas_meta_mes: (becario as any).horas_meta_mes ?? 80,
          supervisor_id: becario.supervisor_id ?? null,
          lugar_practica_id: becario.lugar_practica_id ?? lugar_practica_normalizado?.id ?? null,
          lugar_practica: lugar_practica_normalizado,
          lugarPractica: lugar_practica_normalizado,
        }
      : null;

    return {
      id: usuario.id,
      nombre: usuario.nombre,
      correo: usuario.correo,
      correo_alternativo: usuario.correo_alternativo ?? null,
      rol: usuario.rol,
      estado: usuario.estado,
      correo_confirmado: usuario.correo_confirmado,
      created_at: usuario.created_at,
      correos_adicionales: usuario.correos_adicionales ?? [],
      becario_id: becario_datos?.id ?? null,
      becario: becario_datos,
      ci: becario_datos?.ci ?? null,
      telefono: becario_datos?.telefono ?? null,
      celular: becario_datos?.celular ?? null,
      direccion: becario_datos?.direccion ?? null,
      universidad: becario_datos?.universidad ?? null,
      carrera: becario_datos?.carrera ?? null,
      semestre: becario_datos?.semestre ?? null,
      modalidad_pasajes: becario_datos?.modalidad_pasajes ?? null,
      configuracion_pasajes_actividades: becario_datos?.configuracion_pasajes_actividades ?? null,
      horario_semanal: becario_datos?.horario_semanal ?? null,
      horarios_apoyo: becario_datos?.horarios_apoyo ?? [],
      horas_meta_mes: becario_datos?.horas_meta_mes ?? (becario_datos ? 80 : null),
      supervisor_id: becario_datos?.supervisor_id ?? null,
      lugar_practica_id: becario_datos?.lugar_practica_id ?? null,
      lugar_practica: becario_datos?.lugar_practica ?? null,
      lugarPractica: becario_datos?.lugarPractica ?? null,
    };
  }

  async actualizarMiPerfil(usuario_id: number, dto: ActualizarPerfilUsuarioDto) {
    const usuario = await this.usuarioRepositorio.findOne({
      where: { id: usuario_id },
      relations: { becario: true },
    });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (dto.nombre !== undefined && dto.nombre.trim() !== '') {
      usuario.nombre = dto.nombre.trim();
    }

    if (dto.correo !== undefined && dto.correo.trim() !== '') {
      const correo_limpio = dto.correo.trim().toLowerCase();
      if (correo_limpio !== usuario.correo.toLowerCase()) {
        await this.verificarCorreoDisponible(correo_limpio, usuario_id);
        usuario.correo = correo_limpio;
      }
    }

    await this.usuarioRepositorio.save(usuario);

    if (dto.correo_alternativo !== undefined) {
      await this.actualizarCorreoAlternativo(usuario_id, dto.correo_alternativo);
    }

    if (this.becarioRepositorio) {
      let becario = usuario.becario;
      if (!becario) {
        becario = (await this.becarioRepositorio.findOne({
          where: { usuario_id },
        })) as any;
      }

      if (becario) {
        let modificado = false;

        if (dto.nombre !== undefined && dto.nombre.trim() !== '') {
          if ('nombre' in becario) {
            becario.nombre = dto.nombre.trim();
            modificado = true;
          }
          if ('nombre_completo' in becario) {
            (becario as any).nombre_completo = dto.nombre.trim();
            modificado = true;
          }
        }

        if (dto.telefono !== undefined) {
          becario.celular = dto.telefono.trim();
          if ('telefono' in becario) {
            (becario as any).telefono = dto.telefono.trim();
          }
          modificado = true;
        }

        if (dto.direccion !== undefined) {
          becario.direccion = dto.direccion.trim();
          modificado = true;
        }

        if (dto.carrera !== undefined) {
          becario.carrera = dto.carrera.trim();
          modificado = true;
        }

        if (dto.semestre !== undefined) {
          const semestre_limpio = dto.semestre.trim();
          if ('modalidad_carrera' in becario) {
            (becario as any).modalidad_carrera = semestre_limpio;
          }
          if ('semestre' in becario) {
            (becario as any).semestre = semestre_limpio;
          }
          modificado = true;
        }

        if (modificado) {
          await this.becarioRepositorio.save(becario);
        }
      }
    }

    return this.obtenerMiPerfilCompleto(usuario_id);
  }

  async cambiarContrasenaPropia(
    usuario_id: number,
    dto: CambiarContrasenaDto,
    correo_usuario?: string,
  ) {
    return this.cambiarMiContrasena(usuario_id, dto, correo_usuario);
  }

  async cambiarMiContrasena(
    usuario_id: number,
    dto: CambiarContrasenaDto,
    correo_usuario?: string,
  ) {
    let usuario = await this.usuarioRepositorio.findOne({
      where: { id: usuario_id },
      select: {
        id: true,
        correo: true,
        contrasena_hash: true,
      },
    });

    if (!usuario) {
      const correo_busqueda = (correo_usuario || dto.correo || '').trim().toLowerCase();
      if (correo_busqueda) {
        usuario = await this.usuarioRepositorio.findOne({
          where: [
            { correo: correo_busqueda },
            { correo_alternativo: correo_busqueda },
          ],
          select: {
            id: true,
            correo: true,
            contrasena_hash: true,
          },
        });
      }
    }

    if (!usuario) {
      throw new NotFoundException('No se encontró la cuenta de usuario en el sistema.');
    }

    if (
      dto.confirmar_contrasena !== undefined &&
      dto.confirmar_contrasena.trim() !== '' &&
      dto.confirmar_contrasena.trim() !== (dto.nueva_contrasena || '').trim()
    ) {
      throw new BadRequestException('La confirmación de contraseña no coincide con la nueva contraseña.');
    }

    if (dto.contrasena_actual && dto.contrasena_actual.trim() !== '') {
      const coincide = await verificarContrasena(dto.contrasena_actual, usuario.contrasena_hash);
      if (!coincide) {
        throw new BadRequestException('La contraseña actual ingresada es incorrecta.');
      }
    }

    if (!dto.nueva_contrasena || dto.nueva_contrasena.trim().length < 6) {
      throw new BadRequestException('La nueva contraseña debe tener al menos 6 caracteres.');
    }

    usuario.contrasena_hash = await hashearContrasena(dto.nueva_contrasena.trim());
    await this.usuarioRepositorio.save(usuario);

    return {
      exito: true,
      mensaje: 'Contraseña actualizada exitosamente.',
      actualizado: true,
    };
  }

  async actualizarUsuarioPorAdmin(id: number, dto: ActualizarUsuarioAdminDto) {
    const usuario = await this.usuarioRepositorio.findOne({
      where: { id },
      relations: { correos_adicionales: true, becario: true },
    });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (dto.nombre !== undefined && dto.nombre.trim() !== '') {
      usuario.nombre = dto.nombre.trim();
    }

    if (dto.correo !== undefined && dto.correo.trim() !== '') {
      const correo_limpio = dto.correo.trim().toLowerCase();
      if (correo_limpio !== usuario.correo.toLowerCase()) {
        await this.verificarCorreoDisponible(correo_limpio, id);
        usuario.correo = correo_limpio;
      }
    }

    if (dto.rol !== undefined) {
      usuario.rol = dto.rol;
    }

    if (dto.estado !== undefined) {
      usuario.estado = dto.estado;
    }

    if (dto.nueva_contrasena !== undefined && dto.nueva_contrasena.trim() !== '') {
      if (dto.nueva_contrasena.trim().length < 6) {
        throw new BadRequestException('La nueva contraseña debe tener al menos 6 caracteres.');
      }
      usuario.contrasena_hash = await hashearContrasena(dto.nueva_contrasena.trim());
    }

    await this.usuarioRepositorio.save(usuario);

    if (dto.correo_alternativo !== undefined) {
      await this.actualizarCorreoAlternativo(id, dto.correo_alternativo);
    }

    const { contrasena_hash, ...usuario_seguro } = usuario;
    return usuario_seguro;
  }

  async restablecerContrasenaPorAdmin(id: number, nueva_contrasena: string) {
    if (!nueva_contrasena || typeof nueva_contrasena !== 'string' || nueva_contrasena.trim().length < 6) {
      throw new BadRequestException('La nueva contraseña debe tener al menos 6 caracteres.');
    }

    const usuario = await this.usuarioRepositorio.findOne({ where: { id } });
    if (!usuario) {
      throw new NotFoundException('Usuario no encontrado');
    }

    usuario.contrasena_hash = await hashearContrasena(nueva_contrasena.trim());
    await this.usuarioRepositorio.save(usuario);

    return {
      mensaje: 'Contraseña restablecida exitosamente por administración.',
      usuario_id: id,
    };
  }
}
