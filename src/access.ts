import {
  Injectable,
  CanActivate,
  ExecutionContext,
  Inject,
  UnauthorizedException,
  ForbiddenException,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { CONFIG } from './config/config.loader';
import { ModuleConfig } from './config/config.types';
import { Scope } from './store';

export type Role = 'host' | 'supervisor' | 'reader' | 'author';
export type Actor = { roles: Role[]; scope: Scope; name: string; lease?: string };
export const Access = (...roles: Role[]) => SetMetadata('roles', roles);
export const Caller = createParamDecorator((_, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest();
  return {
    roles: req.roles,
    scope: req.extensionScope,
    name: req.principal,
    lease: req.headers['x-evals-lease'],
  };
});
@Injectable()
export class ApiGuard implements CanActivate {
  constructor(
    @Inject(CONFIG) private config: ModuleConfig,
    private reflector: Reflector,
  ) {}
  canActivate(context: ExecutionContext) {
    const roles = this.reflector.get<Role[]>('roles', context.getHandler());
    if (!roles) return true;
    const req = context.switchToHttp().getRequest();
    req.principal = 'local';
    req.roles = roles;
    if (!this.config.auth.enabled) return true;
    const key = Buffer.from(req.headers['x-api-key'] ?? '');
    const caller = this.config.auth.apiKeys?.find(
      (item) =>
        item.key &&
        Buffer.byteLength(item.key) === key.length &&
        timingSafeEqual(Buffer.from(item.key), key),
    );
    if (!caller) throw new UnauthorizedException('Invalid service credential');
    if (!caller.roles.some((r) => roles.includes(r as Role))) throw new ForbiddenException();
    for (const [field, value] of Object.entries(caller.scope ?? {})) {
      const ext = this.config.extensions.properties.find((x) => x.name === field);
      if (!ext || req.headers[ext.headerName.toLowerCase()] !== value)
        throw new ForbiddenException('Wrong scope');
    }
    req.principal = caller.name;
    req.roles = caller.roles;
    return true;
  }
}
