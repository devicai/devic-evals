import {
  Controller,
  Post,
  Get,
  Delete,
  Req,
  Res,
  Param,
  Inject,
  NotFoundException,
  ForbiddenException,
  HttpException,
  MethodNotAllowedException,
  Header,
} from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { ZodError } from 'zod/v4';
import { Access, Actor, Caller, McpTransport } from '../access';
import { CONFIG } from '../config/config.loader';
import { ModuleConfig } from '../config/config.types';
import { Evaluations } from '../evaluations';
import { Profiles } from './profiles';
import { tools } from './tools';

@ApiSecurity('apiKey')
@ApiTags('MCP')
@Controller('mcp')
export class McpController {
  constructor(
    @Inject(CONFIG) private cfg: ModuleConfig,
    private service: Evaluations,
    private profiles: Profiles,
  ) {}
  private available() {
    if (!this.cfg.mcp?.enabled) throw new NotFoundException('MCP disabled');
  }
  @Access('author', 'reader', 'supervisor', 'host')
  @McpTransport()
  @Get(['', ':profileId'])
  @Header('Allow', 'POST')
  get() {
    this.available();
    throw new MethodNotAllowedException('Stateless MCP accepts POST');
  }
  @Access('author', 'reader', 'supervisor', 'host')
  @McpTransport()
  @Delete(['', ':profileId'])
  @Header('Allow', 'POST')
  delete() {
    this.get();
  }
  @Access('author', 'reader', 'supervisor', 'host')
  @McpTransport()
  @Post(['', ':profileId'])
  async handle(
    @Caller() actor: Actor,
    @Param('profileId') path: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.available();
    if (req.headers.origin && !this.cfg.server.cors?.origins?.includes(req.headers.origin))
      throw new ForbiddenException('Invalid origin');
    if (actor.mcpProfileId && path && actor.mcpProfileId !== path)
      throw new ForbiddenException('Profile mismatch');
    const id = actor.mcpProfileId ?? path;
    const profile = id ? await this.profiles.get(actor.scope, id) : undefined;
    const allowed = tools.filter(
      (t) =>
        t.permitted(actor) &&
        (!profile ||
          (profile.allowedTools.includes(t.spec.name) && !(profile.readOnly && t.write))),
    );
    // A new server per request prevents session or tenant identity leaking between clients.
    const server = new Server(
      { name: 'devic-evals', version: '0.1.0' },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: allowed.map((t) => t.spec),
    }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const tool = allowed.find((t) => t.spec.name === params.name);
      try {
        if (!tool) throw new ForbiddenException('Tool unavailable');
        const output = await tool.invoke(this.service, actor, params.arguments ?? {});
        return { content: [{ type: 'text', text: JSON.stringify(output) }] };
      } catch (error) {
        const problem =
          error instanceof HttpException
            ? { status: error.getStatus(), error: error.getResponse() }
            : error instanceof ZodError
              ? { status: 400, error: error.issues.map((i) => ({ path: i.path, code: i.code })) }
              : { status: 500, error: 'Tool failed' };
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(problem) }] };
      }
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once('close', () => void server.close().catch(() => undefined));
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }
}
