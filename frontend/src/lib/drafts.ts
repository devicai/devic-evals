import type { Criterion, DatasetInput, Json } from '../api';

/** The service rejects bigger requests. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_DATASET_BYTES = 12 * 1024 * 1024;
export const MAX_RUNS = 500;
const MAX_NAME = 256;

/** A value that people write either as plain text or as JSON. */
export interface ValueDraft {
  format: 'text' | 'json';
  text: string;
}

export interface DatasetDraft {
  name: string;
  cases: {
    id: string;
    input: ValueDraft;
    inputSource?: DatasetInput['cases'][number]['inputSource'];
    inputPreview?: string;
    title?: string;
    expectations?: DatasetInput['cases'][number]['expectations'];
    plan: ValueDraft;
    referenceIds: string[];
  }[];
  references: {
    id: string;
    systemPrompt?: string;
    availableTools?: string;
    steps: { tool: string; control?: string; args: ValueDraft; output: ValueDraft }[];
  }[];
}

export const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_NAME;

const repeated = (values: unknown[]) =>
  values.find((value, index) => values.indexOf(value) !== index);

export const bodySize = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Why a value cannot be sent, or undefined when it is right. */
export function valueProblem(draft?: ValueDraft): string | undefined {
  if (!draft?.text?.trim()) return 'Enter a value';
  if (draft.format === 'text') return undefined;
  try {
    JSON.parse(draft.text);
    return undefined;
  } catch (error) {
    return `This is not valid JSON: ${(error as Error).message}`;
  }
}

export const readValue = ({ format, text }: ValueDraft): unknown =>
  format === 'json' ? JSON.parse(text) : text;

const writeValue = (value: unknown): ValueDraft =>
  // An empty text would look like a missing value, so it stays as JSON.
  typeof value === 'string' && value.trim()
    ? { format: 'text', text: value }
    : { format: 'json', text: JSON.stringify(value, null, 2) };

export const toDataset = (draft: DatasetDraft): DatasetInput => ({
  name: draft.name,
  cases: draft.cases.map((item) => ({
    id: item.id,
    input: readValue(item.input),
    ...(item.inputSource && { inputSource: item.inputSource }),
    ...(item.title?.trim() && { title: item.title }),
    ...(item.expectations && { expectations: item.expectations }),
    ...(item.inputPreview?.trim() && { inputPreview: item.inputPreview }),
    plan: readValue(item.plan),
    referenceIds: item.referenceIds ?? [],
  })),
  references: (draft.references ?? []).map((reference) => ({
    id: reference.id,
    ...(reference.systemPrompt !== undefined ? { systemPrompt: reference.systemPrompt } : {}),
    ...(reference.availableTools?.trim()
      ? { availableTools: JSON.parse(reference.availableTools) }
      : {}),
    steps: (reference.steps ?? []).map((step) => ({
      tool: step.tool,
      ...(step.control?.trim() ? { control: JSON.parse(step.control) } : {}),
      args: readValue(step.args),
      output: readValue(step.output),
    })),
  })),
});

export const fromDataset = (dataset: DatasetInput): DatasetDraft => ({
  name: dataset.name,
  cases: dataset.cases.map((item) => ({
    id: item.id,
    input: writeValue(item.input),
    ...(item.inputSource && { inputSource: item.inputSource }),
    ...(item.title?.trim() && { title: item.title }),
    ...(item.expectations && { expectations: item.expectations }),
    ...(item.inputPreview?.trim() && { inputPreview: item.inputPreview }),
    plan: writeValue(item.plan),
    referenceIds: item.referenceIds,
  })),
  references: dataset.references.map((reference) => ({
    id: reference.id,
    ...(reference.systemPrompt !== undefined ? { systemPrompt: reference.systemPrompt } : {}),
    ...(reference.availableTools
      ? { availableTools: JSON.stringify(reference.availableTools, null, 2) }
      : {}),
    steps: reference.steps.map((step) => ({
      tool: step.tool,
      ...(step.control ? { control: JSON.stringify(step.control, null, 2) } : {}),
      args: writeValue(step.args),
      output: writeValue(step.output),
    })),
  })),
});

const unknownFields = (value: Json, allowed: string[]) =>
  Object.keys(value).filter((key) => !allowed.includes(key));

export function toolsProblem(tools: unknown): string | undefined {
  if (!Array.isArray(tools)) return 'Available tools must be a JSON array.';
  const names = new Set<string>();
  for (const [index, tool] of tools.entries()) {
    if (
      !isObject(tool) ||
      !isName(tool.name) ||
      unknownFields(tool, ['name', 'description', 'inputSchema']).length ||
      ('description' in tool && typeof tool.description !== 'string') ||
      ('inputSchema' in tool && !isObject(tool.inputSchema))
    ) {
      return `Tool ${index + 1} needs a name and may include a description and inputSchema object.`;
    }
    if (names.has(tool.name)) return `Repeated tool name "${tool.name}".`;
    names.add(tool.name);
  }
}

/** Problems of a dataset written as JSON. The service has the last word. */
export function datasetProblems(value: unknown): string[] {
  if (!isObject(value)) return ['The dataset must be a JSON object.'];
  const problems: string[] = [];
  const check = (item: Json, where: string, allowed: string[], optional: string[] = []) => {
    const extra = unknownFields(item, [...allowed, ...optional]);
    if (extra.length) {
      problems.push(`${where} has unknown fields: ${extra.join(', ')}.`);
    }
    for (const key of allowed) {
      if (!(key in item)) problems.push(`${where} needs "${key}".`);
    }
  };
  check(value, 'The dataset', ['name', 'cases', 'references']);
  if ('name' in value && !isName(value.name)) {
    problems.push(`"name" must be a text of 1 to ${MAX_NAME} characters.`);
  }

  const references = Array.isArray(value.references) ? value.references : [];
  if ('references' in value && !Array.isArray(value.references)) {
    problems.push('"references" must be a list. It can be empty.');
  }
  references.forEach((reference: unknown, index) => {
    const where = `Reference ${index + 1}`;
    if (!isObject(reference)) return problems.push(`${where} must be an object.`);
    check(reference, where, ['id', 'steps'], ['systemPrompt', 'availableTools']);
    if ('systemPrompt' in reference && typeof reference.systemPrompt !== 'string') {
      problems.push(`${where} needs a system prompt in plain text.`);
    }
    if ('availableTools' in reference) {
      const problem = toolsProblem(reference.availableTools);
      if (problem) problems.push(`${where} · ${problem}`);
    }
    if ('id' in reference && !isName(reference.id)) {
      problems.push(`${where} needs an ID of 1 to ${MAX_NAME} characters.`);
    }
    if (!('steps' in reference)) return undefined;
    if (!Array.isArray(reference.steps)) {
      return problems.push(`${where} needs a list of steps.`);
    }
    reference.steps.forEach((step: unknown, position) => {
      const place = `${where}, step ${position + 1}`;
      if (!isObject(step)) return problems.push(`${place} must be an object.`);
      check(step, place, ['tool', 'args', 'output'], ['control']);
      if (
        'control' in step &&
        (!isObject(step.control) ||
          !Array.isArray(step.control.names) ||
          !step.control.names.every(isName) ||
          !['search', 'load', 'remove'].includes(String(step.control.kind)) ||
          !['native', 'recorded', 'recomputed'].includes(String(step.control.source)))
      )
        problems.push(place + ' has invalid discovery metadata.');
      if ('tool' in step && !isName(step.tool)) {
        problems.push(`${place} needs a tool name.`);
      }
      return undefined;
    });
    return undefined;
  });

  const referenceIds = references.filter(isObject).map(({ id }) => id);
  const twice = repeated(referenceIds);
  if (twice !== undefined) problems.push(`Reference ID "${twice}" is repeated.`);

  if ('cases' in value) {
    if (!Array.isArray(value.cases) || !value.cases.length) {
      problems.push('"cases" must be a list with at least one case.');
    } else {
      value.cases.forEach((item: unknown, index) => {
        const where = `Case ${index + 1}`;
        if (!isObject(item)) return problems.push(`${where} must be an object.`);
        check(
          item,
          where,
          ['id', 'input', 'plan', 'referenceIds'],
          ['inputSource', 'inputPreview', 'title', 'expectations'],
        );
        if (
          'inputPreview' in item &&
          (typeof item.inputPreview !== 'string' ||
            !item.inputPreview.trim() ||
            item.inputPreview.length > 32000)
        )
          problems.push(where + ' needs a preview of 1 to 32000 characters.');
        if ('title' in item && !isName(item.title)) problems.push(where + ' needs a valid title.');
        if ('expectations' in item) {
          const points = item.expectations;
          if (!Array.isArray(points)) problems.push(where + ' needs a list of expectations.');
          else {
            const ids = new Set<string>();
            for (const point of points) {
              if (
                !isObject(point) ||
                !isName(point.id) ||
                ids.has(point.id) ||
                typeof point.text !== 'string' ||
                !point.text.trim() ||
                point.text.length > 32000
              ) {
                problems.push(where + ' needs expectations with unique IDs and non-empty text.');
                break;
              }
              ids.add(point.id);
              check(point, where + ' expectation', ['id', 'text'], []);
            }
          }
        }
        if ('inputSource' in item) {
          const s = item.inputSource;
          if (!isObject(s) || (s.kind !== 'reference' && s.kind !== 'synthetic'))
            problems.push(where + ' has an invalid input source.');
          else if (s.kind === 'reference') {
            check(s, where + ' input source', ['kind', 'referenceId'], ['sha256']);
            if (
              !isName(s.referenceId) ||
              !Array.isArray(item.referenceIds) ||
              !item.referenceIds.includes(s.referenceId)
            )
              problems.push(where + ' must include the source reference in References.');
            if ('sha256' in s && (typeof s.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(s.sha256)))
              problems.push(where + ' has an invalid SHA-256.');
          } else {
            check(s, where + ' input source', ['kind'], ['generator']);
            if (s.generator !== undefined && !isName(s.generator))
              problems.push(where + ' needs a supervisor name.');
          }
        }
        if ('id' in item && !isName(item.id)) {
          problems.push(`${where} needs an ID of 1 to ${MAX_NAME} characters.`);
        }
        if (!('referenceIds' in item)) return undefined;
        if (!Array.isArray(item.referenceIds)) {
          return problems.push(`${where} needs a list in "referenceIds".`);
        }
        const missing = item.referenceIds.filter((id) => !referenceIds.includes(id));
        if (missing.length) {
          problems.push(`${where} uses unknown references: ${missing.join(', ')}.`);
        }
        if (repeated(item.referenceIds) !== undefined) {
          problems.push(`${where} repeats a reference.`);
        }
        return undefined;
      });
      const copy = repeated(value.cases.filter(isObject).map(({ id }) => id));
      if (copy !== undefined) problems.push(`Case ID "${copy}" is repeated.`);
    }
  }
  if (bodySize(value) > MAX_DATASET_BYTES) {
    problems.push('The dataset is larger than 12 MiB. Split it.');
  }
  return problems;
}

/** Why a JSON Schema cannot describe a result, or undefined when it looks right. */
export function schemaProblem(text?: string): string | undefined {
  let schema: unknown;
  try {
    schema = JSON.parse(text ?? '');
  } catch (error) {
    return `This is not valid JSON: ${(error as Error).message}`;
  }
  if (!isObject(schema) || schema.type !== 'object') {
    return 'The schema must be an object with "type": "object"';
  }
  return '$async' in schema ? 'Asynchronous schemas are not supported' : undefined;
}

/** JSON Pointers of the yes/no fields of a schema, to measure them in criteria. */
export function booleanPaths(text?: string): string[] {
  const visit = (schema: unknown, path: string): string[] => {
    if (!isObject(schema)) return [];
    if (schema.type === 'boolean') return [path];
    return isObject(schema.properties)
      ? Object.entries(schema.properties).flatMap(([key, child]) =>
          visit(child, `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`),
        )
      : [];
  };
  try {
    return visit(JSON.parse(text ?? ''), '').filter(Boolean);
  } catch {
    return [];
  }
}

/** The service takes the first model as the baseline. */
export const orderModels = (models: string[], baseline?: string) =>
  baseline && models.includes(baseline)
    ? [baseline, ...models.filter((model) => model !== baseline)]
    : models;

export const comparesModels = (metric?: string) =>
  metric === 'regressions' || metric === 'savingsPct';

/** Drops the fields that the form leaves empty, which the service would reject. */
export function toCriterion(draft: Criterion): Criterion {
  const { name, metric, op, value, severity, model, caseId, path } = draft;
  return {
    name,
    metric,
    op,
    value,
    ...(severity === 'warn' ? { severity } : {}),
    ...(model ? { model } : {}),
    ...(caseId ? { caseId } : {}),
    ...(metric === 'resultRate' ? { path } : {}),
  };
}

/** Works also over plain HTTP, where crypto.randomUUID does not exist. */
export const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
