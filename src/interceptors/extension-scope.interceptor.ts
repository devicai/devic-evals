import { HealthController } from '../health/health.controller';
import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { ExtensionProperty } from '../config/config.types';
import { EXTENSIONS_TOKEN } from '../providers/extensions.provider';

/**
 * Intercepts every request and resolves extension property values from headers.
 *
 * The resolved scope is attached to `req.extensionScope` and automatically
 * used by Store to filter queries and enrich create operations.
 *
 * If a required extension header is missing, responds with 400.
 */
@Injectable()
export class ExtensionScopeInterceptor implements NestInterceptor {
  constructor(
    @Inject(EXTENSIONS_TOKEN)
    private readonly extensions: ExtensionProperty[],
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getClass() === HealthController) return next.handle();
    const req = context.switchToHttp().getRequest();
    const scope: Record<string, string> = {};

    for (const ext of this.extensions) {
      const headerValue = req.pinnedScope?.[ext.name] ?? req.headers[ext.headerName.toLowerCase()];

      if (
        (ext.required && !headerValue) ||
        (headerValue !== undefined &&
          (typeof headerValue !== 'string' ||
            !headerValue.trim() ||
            headerValue.length > 256 ||
            headerValue.includes(',')))
      ) {
        throw new BadRequestException('Missing or invalid scope header ' + ext.headerName);
      }

      if (headerValue) {
        scope[ext.name] = headerValue;
      }
    }

    req.extensionScope = scope;
    return next.handle();
  }
}
