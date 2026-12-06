import { Injectable, ExecutionContext, UnauthorizedException, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';
import { ES_PUBLICO_KEY } from './publico.decorador';

@Injectable()
export class JwtGuardia extends AuthGuard('jwt') {
  constructor(@Optional() private readonly reflector?: Reflector) {
    super();
  }

  private esRutaPublica(context: ExecutionContext): boolean {
    if (!this.reflector) return false;
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(ES_PUBLICO_KEY, [
        context.getHandler(),
        context.getClass(),
      ]),
    );
  }

  getRequest(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    return req;
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> | Observable<boolean> {
    if (this.esRutaPublica(context)) {
      const req = context.switchToHttp().getRequest();
      const cabecera_auth = req?.headers?.authorization;
      if (!cabecera_auth || typeof cabecera_auth !== 'string' || !cabecera_auth.trim()) {
        return true;
      }
      const resultado = super.canActivate(context);
      if (resultado instanceof Promise) {
        return resultado.catch(() => true);
      }
      return resultado;
    }
    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext, status?: any) {
    if (this.esRutaPublica(context)) {
      if (user && !err) {
        const req = context.switchToHttp().getRequest();
        req.usuario = user;
        return user;
      }
      return undefined;
    }

    if (err || !user) {
      throw err || new UnauthorizedException('Token inválido o expirado');
    }
    // Para mapearlo a español req.usuario en vez de req.user
    const req = context.switchToHttp().getRequest();
    req.usuario = user;
    return user;
  }
}
