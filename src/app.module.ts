import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { loadConfig, CONFIG } from './config/config.loader';
import { EXTENSIONS_TOKEN, applyExtensions } from './providers/extensions.provider';
import { ExtensionScopeInterceptor } from './interceptors/extension-scope.interceptor';
import { HealthController } from './health/health.controller';
import { ApiGuard } from './access';
import { ApiController } from './api.controller';
import { EntrySchema, Store } from './store';
import { InternalSupervisor } from './internal';
const config = loadConfig(process.env.EVALS_CONFIG);
applyExtensions(EntrySchema, 'Entry', config.extensions.properties);
@Module({
  imports: [
    MongooseModule.forRoot(config.database.uri, { retryAttempts: 2 }),
    MongooseModule.forFeature([{ name: 'Entry', schema: EntrySchema }]),
  ],
  controllers: [HealthController, ApiController],
  providers: [
    { provide: CONFIG, useValue: config },
    { provide: EXTENSIONS_TOKEN, useValue: config.extensions.properties },
    { provide: APP_INTERCEPTOR, useClass: ExtensionScopeInterceptor },
    { provide: APP_GUARD, useClass: ApiGuard },
    Store,
    InternalSupervisor,
  ],
})
export class AppModule {}
