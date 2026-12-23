import { adapt } from './adapt.js';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { CliError, readConfig, request, usageError } from './client.js';

export const HELP = `devic-evals: supervise a Devic Evals experiment from any coding agent

Usage
  devic-evals adapt --help                       Local dataset, turn, replies and transcript adapters
  devic-evals draft <idempotencyKey>             < draft.json
  devic-evals catalog summary <experimentId> [--run <id>]
  devic-evals catalog search <experimentId> --query <text> [--page 1] [--limit 5] [--run <id>]
  devic-evals catalog describe <experimentId> <name> [more names...] [--run <id>]
  devic-evals catalog state <experimentId> --run <id> --turn <n> [--reference <id>]
  devic-evals catalog replay <experimentId> --run <id> --turn <n> [--reference <id>]
  devic-evals generate-input                   < instructions.json
  devic-evals freeze                            < dataset.json
  devic-evals list <projects|datasets|experiments> [--project <id>] [--include-archived] [--offset N] [--limit N]
  devic-evals list runs --experiment <id> [--include-archived] [--offset N] [--limit N]
  devic-evals create-project                   < project.json
  devic-evals project <projectId>
  devic-evals set-goals <projectId>            < goals.json
  devic-evals assign <datasets|experiments> <id> <projectId|none>
  devic-evals archive <kind> <id> [--experiment <id>]
  devic-evals restore <kind> <id> [--experiment <id>]
  devic-evals launch <idempotencyKey>           < experiment.json
  devic-evals inspect <experimentId>
  devic-evals dataset <datasetId>
  devic-evals source <experimentId> <runId> <evidenceId> [--full]
  devic-evals claim <experimentId> --owner <name> [--format json|env]
  devic-evals renew <experimentId>
  devic-evals release <experimentId>
  devic-evals next <experimentId> [--wait 0-25]
  devic-evals context <experimentId> <runId>
  devic-evals evidence <experimentId> <runId>    < query.json
  devic-evals respond <experimentId> <eventId>   < response.json
  devic-evals results <experimentId>
  devic-evals revise <experimentId> <scope>      < revision.json

Environment
  EVALS_API_URL             Default http://127.0.0.1:3100/api/v1
  EVALS_API_KEY             Sent as x-api-key when present
  EVALS_LEASE_ID            Lease returned by claim. Required during external supervision
  EVALS_EXTENSION_HEADERS   JSON object with extra headers, such as x-client-uid

Options
  --timeout <seconds>       Time limit for the request. Default 30

Input and output
  draft      Prepare {name,catalog} before choosing a dataset. Launch with the
             same key and draftId. Alternatively supply catalog at launch.
  catalog    Each experiment owns one catalog. Pass --run to inspect its subset.
             A supervisor-only key needs --run and EVALS_LEASE_ID.
  generate-input  Ask the internal supervisor for {input,inputSource,usage,costUsd}
             using {instructions,examples?}. One paid inference. Review before freezing.
  freeze     Keep case.input complete. For a verbatim copy set inputSource to
             {"kind":"reference","referenceId":"r1"} with r1 in referenceIds.
             For a new or edited prompt use {"kind":"synthetic","generator":"Claude Code"}.
             Optional case title and expectations [{id,text}] describe the checks.
             To grade each ID, include assessments in runSchema with status met,
             not_met or unclear and optional note and evidence [{turn,call?}].
             A display-only inputPreview is optional. Each reference can include systemPrompt and availableTools
             (name, optional description and inputSchema). Omit unknown fields.
  archive    Kinds: projects, datasets, experiments or runs (include --experiment).
  set-goals  Replace project defaults for future experiments. Optional limits:
             maxTotalCostUsd, minPassRate (%), maxMeanMessageLatencyMs,
             maxMeanRunDurationMs, maxMeanTokensPerRun. Override in launch.goals.
  launch     Optional reasoningEfforts: ["inherit","low"] runs each model at
             both settings. Compare against the first model and effort pair.
             Optional contextVariants: [{"id":"control"},{"id":"short","offload":
             {"enabled":true,"unit":"exchange","keepTurns":2,"replacement":"summary"}}].
             Scope checks with contextVariantId. See API.md for compaction options.
  inspect    Resolve runs[].host.setupId in agentSetups for the initial prompt,
             fixed tools and base/effective settings. Use catalog for Smart Tools.
  context    agentSetup describes the first inference when captured.
             referenceContexts describes historical runs, separately.
  source     Follow a reply.evidence ID (referenceId:step, starting at 1) to the
             recorded dataset call and output. --full includes all steps of that
             reference run. Requires reader or author access, without a lease.
  evidence   {"referenceId"?, "tool"?, "query"?}
  respond    {"verdict", "observation", "replies": [{"id", "output", "source"?, "evidence"?,
             "assessment"?}], "patch"?} for a turn, or {"value": {...}} for a result
  revise     {"version", "value": {...}, "reason"}
  Answers are JSON on stdout. Errors are JSON on stderr.
  Exit codes: 0 done, 1 rejected by the API, 2 wrong usage, 3 no usable answer.
`;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readInput(stdin) {
  if (stdin.isTTY) throw usageError('This command reads a JSON object from stdin');
  const chunks = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw usageError('stdin is not valid JSON');
  }
  if (!isObject(value)) throw usageError('stdin must contain a JSON object');
  return value;
}

function onlyKeys(value, allowed, where) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw usageError(`${where} has unknown fields: ${unknown.join(', ')}`);
  }
}

function checkEvidenceQuery(input) {
  onlyKeys(input, ['referenceId', 'tool', 'query'], 'The evidence query');
}

/** Only shape is checked here. The service knows the pending calls and schemas. */
function checkResponse(input) {
  if ('value' in input) {
    onlyKeys(input, ['value', 'supervisorUsage'], 'A result');
    if (!isObject(input.value)) throw usageError('value must be an object');
    return;
  }
  onlyKeys(input, ['verdict', 'observation', 'replies', 'patch', 'supervisorUsage'], 'A decision');
  if (!['pass', 'fail', 'review'].includes(input.verdict)) {
    throw usageError('verdict must be pass, fail or review');
  }
  if (typeof input.observation !== 'string' || !input.observation.trim()) {
    throw usageError('observation must explain the verdict');
  }
  if (!Array.isArray(input.replies)) {
    throw usageError('replies must be an array. Use [] when the turn has no calls');
  }
  const ids = new Set();
  for (const reply of input.replies) {
    if (!isObject(reply) || typeof reply.id !== 'string' || !('output' in reply)) {
      throw usageError('Every reply needs the call id and an output');
    }
    onlyKeys(reply, ['id', 'output', 'source', 'evidence', 'assessment'], 'A reply');
    if (ids.has(reply.id)) throw usageError(`Reply ${reply.id} is repeated`);
    ids.add(reply.id);
    if (
      reply.evidence !== undefined &&
      !(Array.isArray(reply.evidence) && reply.evidence.every((id) => typeof id === 'string'))
    ) {
      throw usageError('evidence must be an array of step IDs');
    }
    if (reply.source !== undefined && reply.source !== (reply.evidence?.length ? 'reference' : 'synthetic')) {
      throw usageError('Use source reference with cited steps or synthetic without steps');
    }
    if (reply.assessment !== undefined && !isObject(reply.assessment)) {
      throw usageError('assessment must be an object');
    }
  }
  if (input.patch !== undefined && !isObject(input.patch)) {
    throw usageError('patch must be an object');
  }
  if (input.patch !== undefined && !input.replies.length) {
    throw usageError('patch is only valid when the turn has calls');
  }
}

function checkRevision(input) {
  onlyKeys(input, ['version', 'value', 'reason'], 'A revision');
  if (!Number.isInteger(input.version)) {
    throw usageError('version must be the current integer version');
  }
  if (!isObject(input.value)) throw usageError('value must be an object');
  if (typeof input.reason !== 'string' || !input.reason.trim()) {
    throw usageError('reason must explain the change');
  }
}

function seconds(raw, name, { min, max, integer }) {
  const value = raw.trim() === '' ? NaN : Number(raw);
  if (
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  ) {
    throw usageError(`--${name} must be a number from ${min} to ${max}`);
  }
  return value;
}

const experiment = (id, ...rest) => ['experiments', id, ...rest];

const archiveCommand = (archived) => ({
  args: ['kind', 'id'],
  options: { experiment: { type: 'string' } },
  build: ([kind, id], options) => {
    if (
      !['projects', 'datasets', 'experiments', 'runs'].includes(kind) ||
      (kind === 'runs') !== !!options.experiment
    )
      throw usageError(
        'Choose projects, datasets, experiments or runs. Only runs require --experiment.',
      );
    return {
      path: ['archive'],
      method: 'POST',
      lease: false,
      body: { kind, id, archived, experimentId: options.experiment },
    };
  },
});
const COMMANDS = {
  list: {
    args: ['kind'],
    options: {
      experiment: { type: 'string' },
      project: { type: 'string' },
      'include-archived': { type: 'boolean' },
      limit: { type: 'string' },
      offset: { type: 'string' },
    },
    build: ([kind], o) => {
      if (
        !['projects', 'datasets', 'experiments', 'runs'].includes(kind) ||
        (o.project && !['datasets', 'experiments'].includes(kind)) ||
        (kind === 'runs') !== !!o.experiment
      )
        throw usageError(
          'Filter datasets or experiments with --project. Only runs require --experiment.',
        );
      return {
        path: kind === 'runs' ? experiment(o.experiment, 'runs') : [kind],
        lease: false,
        query: {
          ...(o.project && { projectId: o.project }),
          ...(o['include-archived'] && { includeArchived: true }),
          ...(o.limit && { limit: o.limit }),
          ...(o.offset && { offset: o.offset }),
        },
      };
    },
  },
  'create-project': {
    args: [],
    check: (v) => onlyKeys(v, ['name', 'target', 'goals'], 'Project'),
    build: (_, o, body) => ({ method: 'POST', path: ['projects'], lease: false, body }),
  },
  project: { args: ['id'], build: ([id]) => ({ path: ['projects', id], lease: false }) },
  'set-goals': {
    args: ['id'],
    check: (v) =>
      onlyKeys(
        v,
        [
          'maxTotalCostUsd',
          'minPassRate',
          'maxMeanMessageLatencyMs',
          'maxMeanRunDurationMs',
          'maxMeanTokensPerRun',
        ],
        'Goals',
      ),
    build: ([id], o, body) => ({
      method: 'PUT',
      path: ['projects', id, 'goals'],
      lease: false,
      body,
    }),
  },
  assign: {
    args: ['kind', 'id', 'projectId'],
    build: ([kind, id, projectId]) => ({
      path: ['membership'],
      method: 'POST',
      lease: false,
      body: { kind, id, projectId: projectId === 'none' ? null : projectId },
    }),
  },
  archive: archiveCommand(true),
  restore: archiveCommand(false),
  draft: {
    args: ['idempotencyKey'],
    check: (body) => onlyKeys(body, ['name', 'catalog'], 'A draft'),
    build: ([idempotencyKey], _options, body) => ({
      method: 'POST',
      path: ['experiments', 'drafts'],
      lease: false,
      idempotencyKey,
      body,
    }),
  },
  'generate-input': {
    args: [],
    check: (body) => onlyKeys(body, ['instructions', 'examples'], 'An input request'),
    build: (_args, _options, body) => ({ method: 'POST', path: ['inputs','generate'], minimumTimeout: 65, lease: false, body }),
  },
  freeze: {
    args: [],
    check: (body) => onlyKeys(body, ['name', 'cases', 'references', 'projectId'], 'A dataset'),
    build: (_args, _options, body) => ({ method: 'POST', path: ['datasets'], lease: false, body }),
  },
  launch: {
    args: ['idempotencyKey'],
    check: (body) => {
      if (!body.datasetId) throw usageError('datasetId required');
    },
    build: ([idempotencyKey], _options, body) => ({
      method: 'POST',
      path: ['experiments'],
      lease: false,
      idempotencyKey,
      body,
    }),
  },
  inspect: {
    args: ['experimentId'],
    build: ([id]) => ({ path: experiment(id), lease: false }),
  },
  source: {
    args: ['experimentId', 'runId', 'evidenceId'],
    options: { full: { type: 'boolean' } },
    build: ([id]) => ({ path: experiment(id), lease: false }),
  },
  dataset: {
    args: ['datasetId'],
    build: ([id]) => ({ path: ['datasets', id], lease: false }),
  },
  claim: {
    args: ['experimentId'],
    options: { owner: { type: 'string' }, format: { type: 'string' } },
    build([id], { owner, format }) {
      if (!owner?.trim()) throw usageError('claim needs --owner');
      if (format !== undefined && !['json', 'env'].includes(format)) {
        throw usageError('--format must be json or env');
      }
      return {
        method: 'POST',
        path: experiment(id, 'leases'),
        body: { owner },
        lease: false,
      };
    },
  },
  renew: {
    args: ['experimentId'],
    build: ([id]) => ({ method: 'POST', path: experiment(id, 'leases', 'renew') }),
  },
  release: {
    args: ['experimentId'],
    build: ([id]) => ({
      method: 'POST',
      path: experiment(id, 'leases', 'release'),
    }),
  },
  next: {
    args: ['experimentId'],
    options: { wait: { type: 'string' } },
    build([id], options) {
      const wait = seconds(options.wait ?? '10', 'wait', {
        min: 0,
        max: 25,
        integer: true,
      });
      return {
        path: experiment(id, 'events', 'next'),
        query: { wait },
        minimumTimeout: wait + 5,
      };
    },
  },
  context: {
    args: ['experimentId', 'runId'],
    build: ([id, runId]) => ({ path: experiment(id, 'runs', runId, 'context') }),
  },
  evidence: {
    args: ['experimentId', 'runId'],
    check: checkEvidenceQuery,
    build: ([id, runId], _options, body) => ({
      method: 'POST',
      path: experiment(id, 'runs', runId, 'evidence'),
      body,
    }),
  },
  respond: {
    args: ['experimentId', 'eventId'],
    check: checkResponse,
    build: ([id, eventId], _options, body) => ({
      method: 'POST',
      path: experiment(id, 'events', eventId, 'responses'),
      body,
    }),
  },
  results: {
    args: ['experimentId'],
    // Reading results is also open to callers that do not hold the lease.
    build: ([id]) => ({ path: experiment(id, 'results'), lease: 'optional' }),
  },
  revise: {
    args: ['experimentId', 'scope'],
    check: checkRevision,
    build: ([id, scope], _options, body) => ({
      method: 'PUT',
      path: experiment(id, 'results', scope),
      body,
    }),
  },
};

const shellQuote = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;

function formatLease(lease) {
  if (typeof lease?.leaseId !== 'string') {
    throw new CliError(3, 'invalid_response', 'The API did not return a leaseId');
  }
  return (
    `EVALS_LEASE_ID=${shellQuote(lease.leaseId)}\n` +
    `EVALS_LEASE_EXPIRES_AT=${shellQuote(lease.expiresAt ?? '')}\n`
  );
}

// Inspect citations after a run without claiming it or changing its read history.
async function resolveSource(config, snapshot, [, runId, evidenceId], full, timeoutMs) {
  const run = snapshot.runs.find((r) => r.id === runId);
  if (!run) throw usageError('Run not found in this experiment');
  const end = evidenceId.lastIndexOf(':');
  const referenceId = evidenceId.slice(0, end);
  const position = Number(evidenceId.slice(end + 1));
  if (end < 1 || !Number.isSafeInteger(position) || position < 1 ||
      String(position) !== evidenceId.slice(end + 1)) {
    throw usageError('Expected referenceId:step with a one-based step number');
  }
  const citations = run.turns.flatMap((turn) =>
    (turn.decision?.replies ?? [])
      .filter((reply) => reply.evidence?.includes(evidenceId))
      .map((reply) => ({ turn: turn.seq, callId: reply.id, simulatedOutput: reply.output })),
  );
  if (!citations.length) throw usageError('Evidence was not cited in this run');
  const dataset = await request(config, {
    path: ['datasets', snapshot.datasetId], lease: false, timeoutMs,
  });
  const item = dataset.cases.find((c) => c.id === run.caseId);
  const reference = dataset.references.find((r) => r.id === referenceId);
  const recordedStep = reference?.steps[position - 1];
  if (!item?.referenceIds.includes(referenceId) || !recordedStep) {
    throw new CliError(3, 'missing_evidence', 'No matching step in the case references');
  }
  return {
    experimentId: snapshot.id, runId, caseId: run.caseId, evidenceId,
    datasetId: dataset.id, datasetName: dataset.name, referenceId,
    position, stepCount: reference.steps.length,
    datasetPath: `/datasets/${encodeURIComponent(dataset.id)}?${new URLSearchParams({ evidence: evidenceId })}`,
    referenceContext: {

      id: reference.id,
      systemPrompt: reference.systemPrompt,
      availableTools: reference.availableTools,
    },
    recordedStep,
    citations: citations.map((citation) => ({
      ...citation, sameOutput: isDeepStrictEqual(citation.simulatedOutput, recordedStep.output),
    })),
    ...(full ? { reference } : {}),
  };
}

async function catalogCommand(rest, env) {
  const [op, ...argv] = rest;
  if (!op || rest.includes('--help') || op === 'help') return HELP;
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: Object.fromEntries(
        ['query', 'limit', 'page', 'run', 'reference', 'turn', 'timeout'].map((k) => [
          k,
          { type: 'string' },
        ]),
      ),
    });
  } catch {
    throw usageError('Invalid catalog options. Run devic-evals help');
  }
  const {
    values: v,
    positionals: [id, ...names],
  } = parsed;
  const cfg = readConfig(env);
  const timeoutMs = seconds(v.timeout ?? '30', 'timeout', { min: 1, max: 300 }) * 1000;
  const page = (key, max = Number.MAX_SAFE_INTEGER) =>
    v[key] === undefined ? undefined : seconds(v[key], key, { min: 1, max, integer: true });
  if (
    !['summary', 'search', 'describe', 'state', 'replay'].includes(op) ||
    !id ||
    id === '.' ||
    id === '..' ||
    (op === 'describe' ? !names.length || names.length > 10 : names.length)
  )
    throw usageError('Invalid catalog operation, ID or tool names');
  const body = {
    op,
    query: v.query,
    names: names.length ? names : undefined,
    limit: page('limit', 25),
    page: page('page'),
    runId: v.run,
    turn: page('turn'),
    referenceId: v.reference,
  };
  const opts = {
    path: experiment(id, 'catalog', 'query'),
    method: 'POST',
    body,
    lease: v.run ? 'optional' : false,
  };
  return JSON.stringify(await request(cfg, { ...opts, timeoutMs }), null, 2) + '\n';
}

async function run({ argv, env, stdin }) {
  const [name, ...rest] = argv;
  if (!name || ['help', '--help', '-h'].includes(name)) return HELP;
  if (name === 'adapt') return adapt(rest, stdin);
  if (name === 'catalog') return catalogCommand(rest, env);
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  // Arguments are never echoed: one of them could be a misplaced secret.
  if (!command) throw usageError('Unknown command. Run devic-evals help');

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        timeout: { type: 'string' },
        ...command.options,
      },
    });
  } catch {
    throw usageError(`Wrong options for ${name}. Secrets are read only from the environment`);
  }
  const { values, positionals } = parsed;
  if (values.help) return HELP;
  if (
    positionals.length !== command.args.length ||
    // "." and ".." survive encoding and would change the request path.
    positionals.some((value) => ['', '.', '..'].includes(value))
  ) {
    throw usageError(`${name} needs ${command.args.map((arg) => `<${arg}>`).join(' ')}`);
  }
  const timeout = seconds(values.timeout ?? '30', 'timeout', { min: 1, max: 300 });

  const config = readConfig(env);
  let body;
  if (command.check) {
    body = await readInput(stdin);
    command.check(body);
  }
  const { minimumTimeout = 0, ...options } = command.build(positionals, values, body);
  let answer = await request(config, {
    ...options,
    timeoutMs: Math.max(timeout, minimumTimeout) * 1000,
  });
  if (name === 'source') {
    answer = await resolveSource(config, answer, positionals, values.full, timeout * 1000);
  }
  if (name === 'claim' && values.format === 'env') return formatLease(answer);
  return `${JSON.stringify(answer, null, 2)}\n`;
}

function redact(text, env) {
  return [env.EVALS_API_KEY, env.EVALS_LEASE_ID]
    .filter(Boolean)
    .reduce((result, secret) => result.replaceAll(secret, '[redacted]'), text);
}

export async function main({ argv, env, stdin, stdout, stderr }) {
  try {
    stdout.write(await run({ argv, env, stdin }));
    return 0;
  } catch (error) {
    const known = error instanceof CliError;
    const payload = {
      error: {
        code: known ? error.code : 'unexpected',
        ...(known && error.status ? { status: error.status } : {}),
        message: redact(error?.message ?? 'Unexpected error', env),
      },
    };
    stderr.write(`${JSON.stringify(payload)}\n`);
    return known ? error.exitCode : 3;
  }
}
