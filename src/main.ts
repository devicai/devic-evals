import { json } from 'express';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { CONFIG } from './config/config.loader';
import { ModuleConfig } from './config/config.types';
export async function makeApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['warn', 'error'],
  });
  const config = app.get<ModuleConfig>(CONFIG);
  const prefix = config.server.basePath ?? '/api/v1';
  app.setGlobalPrefix(prefix, { exclude: ['health', 'health/ready'] });
  app.use([prefix + '/datasets', prefix + '/mcp'], json({ limit: '12mb' }));
  app.useBodyParser('json', { limit: '2mb' });
  if (config.server.cors?.enabled) app.enableCors({ origin: config.server.cors.origins });
  const spec = new DocumentBuilder()
    .setTitle('Devic Evals')
    .setDescription(
      'Standalone evaluation service. See API.md for payloads and supervision protocol.',
    )
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'apiKey')
    .build();
  const docs = SwaggerModule.createDocument(app, spec);
  for (const path of Object.values(docs.paths)) {
    if (!config.extensions.properties.length) break;
    path.parameters = config.extensions.properties.map((ext) => ({
      name: ext.headerName,
      in: 'header',
      required: false,
      schema: { type: 'string' },
      description: ext.name + ' from the trusted adapter. Omit for pinned keys.',
    }));
  }
  SwaggerModule.setup(prefix + '/docs', app, docs);
  return app;
}
async function bootstrap() {
  const app = await makeApp();
  const { server } = app.get<ModuleConfig>(CONFIG);
  app.enableShutdownHooks();
  await app.listen(server.port, server.host ?? '127.0.0.1');
}
if (require.main === module) void bootstrap();
