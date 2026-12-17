import { ProfileBody } from '../openapi';
import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Model, Schema } from 'mongoose';
import { Access, Actor, Caller } from '../access';
import { assert, fields, now, string } from '../domain';
import { key, Scope } from '../store';
import { catalog } from './tools';

interface Profile {
  name: string;
  description: string;
  readOnly: boolean;
  allowedTools: string[];
}
interface Stored extends Profile {
  _id: string;
  scope: string;
  createdAt: string;
  updatedAt: string;
}
export const ProfileSchema = new Schema<Stored>(
  {
    _id: String,
    scope: String,
    name: String,
    description: String,
    readOnly: Boolean,
    allowedTools: [String],
    createdAt: String,
    updatedAt: String,
  },
  { versionKey: false },
);
ProfileSchema.index({ scope: 1, createdAt: -1 });

function parse(body: unknown, partial: boolean) {
  fields(body, 'name description readOnly allowedTools');
  const changes: Partial<Profile> = {};
  if (!partial || 'name' in body) {
    assert(string(body.name), 'A profile name is required');
    changes.name = body.name.trim();
  }
  if ('description' in body) {
    assert(
      typeof body.description === 'string' && body.description.length <= 2048,
      'Invalid description',
    );
    changes.description = body.description;
  }
  if (!partial || 'readOnly' in body) {
    assert(typeof body.readOnly === 'boolean', 'readOnly must be boolean');
    changes.readOnly = body.readOnly;
  }
  if (!partial || 'allowedTools' in body) {
    const list = body.allowedTools;
    assert(
      Array.isArray(list) &&
        list.length === new Set(list).size &&
        list.every((name) => catalog.some((t) => t.name === name)),
      'Expected unique known tools',
    );
    changes.allowedTools = list;
  }
  assert(Object.keys(changes).length, 'No changes');
  return changes;
}
function dto(row: Stored | null) {
  if (!row) throw new NotFoundException('MCP profile not found');
  const { _id, name, description, readOnly, allowedTools, createdAt, updatedAt } = row;
  return { id: _id, name, description, readOnly, allowedTools, createdAt, updatedAt };
}
@Injectable()
export class Profiles {
  constructor(@InjectModel('McpProfile') private rows: Model<Stored>) {}
  async list(scope: Scope) {
    return (
      await this.rows
        .find({ scope: key(scope) })
        .sort({ createdAt: -1 })
        .lean()
    ).map(dto);
  }
  async get(scope: Scope, id: string) {
    return dto(await this.rows.findOne({ _id: id, scope: key(scope) }).lean());
  }
  async create(scope: Scope, body: unknown) {
    const time = now();
    return dto(
      await this.rows.create({
        ...scope,
        _id: randomUUID(),
        scope: key(scope),
        description: '',
        ...parse(body, false),
        createdAt: time,
        updatedAt: time,
      }),
    );
  }
  async patch(scope: Scope, id: string, body: unknown) {
    return dto(
      await this.rows
        .findOneAndUpdate(
          { _id: id, scope: key(scope) },
          { $set: { ...parse(body, true), updatedAt: now() } },
          { new: true },
        )
        .lean(),
    );
  }
  async remove(scope: Scope, id: string) {
    if (!(await this.rows.deleteOne({ _id: id, scope: key(scope) })).deletedCount)
      throw new NotFoundException('MCP profile not found');
  }
}
@ApiSecurity('apiKey')
@ApiTags('MCP profiles')
@Controller('mcp-profiles')
export class ProfilesController {
  constructor(private profiles: Profiles) {}
  @Access('author', 'reader')
  @Get('available-tools')
  tools() {
    return catalog;
  }
  @Access('author', 'reader')
  @Get()
  list(@Caller() a: Actor) {
    return this.profiles.list(a.scope);
  }
  @Access('author', 'reader')
  @Get(':id')
  get(@Caller() a: Actor, @Param('id') id: string) {
    return this.profiles.get(a.scope, id);
  }
  @Access('author')
  @ProfileBody()
  @Post()
  create(@Caller() a: Actor, @Body() body: unknown) {
    return this.profiles.create(a.scope, body);
  }
  @Access('author')
  @ProfileBody(true)
  @Patch(':id')
  patch(@Caller() a: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.profiles.patch(a.scope, id, body);
  }
  @Access('author')
  @Delete(':id')
  @HttpCode(204)
  remove(@Caller() a: Actor, @Param('id') id: string) {
    return this.profiles.remove(a.scope, id);
  }
}
