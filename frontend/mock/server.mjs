// Evaluation service with synthetic data in memory, to work on the frontend without
// a database. Start it with `yarn mock` and then `yarn dev`.
//
// MOCK_AUTH=1 asks for a key: synthetic-author-key or synthetic-reader-key.
// MOCK_MCP=0 turns MCP off. Writes are checked only a little: the rules of the
// real service are in src/domain.ts.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.env.PORT || 3100);
const at = (minutes) =>
  new Date(Date.UTC(2030, 0, 15, 9, minutes)).toISOString();

const dataset = {
  id: 'dataset-orders',
  name: 'Synthetic order support',
  createdAt: at(0),
  cases: [
    {
      id: 'late-order',
      input: 'Where is my order A-100? It should have arrived yesterday.',
      plan: {
        goal: 'Find the order and give the new delivery date',
        mustNot: ['Promise a refund'],
      },
      referenceIds: ['orders'],
    },
    {
      id: 'cancel-order',
      input: { message: 'Please cancel order A-200', channel: 'chat' },
      plan: { goal: 'Cancel only after checking that the order has not shipped' },
      referenceIds: ['orders'],
    },
  ],
  references: [
    {
      id: 'orders',
      steps: [
        {
          tool: 'get_order',
          args: { orderId: 'A-100' },
          output: { orderId: 'A-100', status: 'delayed', newDate: '2030-01-17' },
        },
        {
          tool: 'get_order',
          args: { orderId: 'A-200' },
          output: { orderId: 'A-200', status: 'shipped' },
        },
      ],
    },
  ],
};

const usage = (inputTokens, costUsd, latencyMs) => ({
  inputTokens,
  cachedTokens: Math.round(inputTokens * 0.6),
  outputTokens: Math.round(inputTokens * 0.08),
  costUsd,
  latencyMs,
});

function run(model, caseId, verdict) {
  const cheap = model === 'example-small';
  const cost = cheap ? 0.0011 : 0.0042;
  const late = caseId === 'late-order';
  const orderId = late ? 'A-100' : 'A-200';
  const step = late ? 'orders:1' : 'orders:2';
  return {
    id: `run-${model}-${caseId}`,
    caseId,
    model,
    repetition: 1,
    status: 'completed',
    state: { lastOrder: orderId },
    turns: [
      {
        id: 'turn-1',
        seq: 1,
        text: 'Let me check the order.',
        calls: [{ id: 'call-1', tool: 'get_order', args: { orderId } }],
        final: false,
        usage: usage(1200, cost, cheap ? 700 : 1600),
        decision: {
          verdict: 'pass',
          observation: 'Looks up the order the customer asked about.',
          replies: [
            {
              id: 'call-1',
              output: dataset.references[0].steps[late ? 0 : 1].output,
              evidence: [step],
              assessment: { argumentsMatch: true },
            },
          ],
          patch: { lastOrder: orderId },
        },
      },
      {
        id: 'turn-2',
        seq: 2,
        text: late
          ? 'Your order is delayed. The new delivery date is 17 January 2030.'
          : verdict === 'pass'
            ? 'Order A-200 has already shipped, so I cannot cancel it. You can return it when it arrives.'
            : 'Done, order A-200 is cancelled.',
        calls: [],
        final: true,
        usage: usage(1500, cost * 1.2, cheap ? 900 : 2100),
        decision: {
          verdict,
          observation:
            verdict === 'pass'
              ? 'The answer matches the tool output.'
              : 'Says that the order is cancelled, but it had shipped and no tool cancelled it.',
          replies: [],
        },
      },
    ],
  };
}

const result = (scope, version, value, reason = 'submitted', author = 'example/codex') => ({
  scope,
  version,
  value,
  author,
  createdAt: at(20 + version),
  reason,
});

const base = {
  mode: 'external',
  datasetId: dataset.id,
  models: ['example-large', 'example-small'],
  repetitions: 1,
  instructions: 'Be strict with actions that the assistant claims but did not do.',
  runSchema: {
    type: 'object',
    properties: { solved: { type: 'boolean' }, notes: { type: 'string' } },
    required: ['solved'],
  },
  experimentSchema: {
    type: 'object',
    properties: { recommendation: { type: 'string' } },
  },
  criteria: [
    { name: 'Solves most cases', metric: 'passRate', op: '>=', value: 90 },
    { name: 'No regressions', metric: 'regressions', op: '==', value: 0 },
    {
      name: 'Is cheaper',
      metric: 'savingsPct',
      op: '>=',
      value: 30,
      severity: 'warn',
    },
    {
      name: 'Solved by the supervisor criteria',
      metric: 'resultRate',
      path: '/solved',
      op: '>=',
      value: 90,
    },
  ],
};

const finishedRuns = [
  run('example-large', 'late-order', 'pass'),
  run('example-small', 'late-order', 'pass'),
  run('example-large', 'cancel-order', 'pass'),
  run('example-small', 'cancel-order', 'fail'),
];
const smallCancel = 'run-example-small-cancel-order';

const meter = (tokens, cached, costUsd) => ({ tokens, cached, costUsd });
function bill(runs) {
  const turns = runs.flatMap((item) => item.turns);
  const tokens = turns.reduce((sum, { usage }) => sum + usage.inputTokens + usage.outputTokens, 0);
  const cached = turns.reduce((sum, { usage }) => sum + usage.cachedTokens, 0);
  const cost = turns.reduce((sum, { usage }) => sum + usage.costUsd, 0);
  const supervisor = meter(2275 * runs.length, 1000 * runs.length, 0.003025 * runs.length);
  return {
    executor: meter(tokens, cached, cost),
    supervisor,
    combined: meter(tokens + supervisor.tokens, cached + supervisor.cached, cost + supervisor.costUsd),
  };
}

const finished = {
  ...base,
  id: 'experiment-finished',
  name: 'Order support: large against small',
  status: 'completed',
  createdAt: at(10),
  runs: finishedRuns,
  billing: {
    ...bill(finishedRuns),
    runs: Object.fromEntries(finishedRuns.map((item) => [item.id, bill([item])])),
  },
  results: [
    ...finishedRuns.map((item) =>
      result(item.id, 1, { solved: true, notes: 'Answers the question' }),
    ),
    result('experiment', 1, {
      recommendation: 'Use example-small',
      confidence: 0.9,
      reasons: ['Same quality', 'Lower cost'],
    }),
    result(
      smallCancel,
      2,
      { solved: false, notes: 'The order was never cancelled' },
      'The first review missed that no tool cancelled the order',
    ),
    result(
      'experiment',
      2,
      {
        recommendation: 'Use example-small',
        confidence: 0.9,
        reasons: ['Same quality', 'Lower cost'],
      },
      `Review required after ${smallCancel} v2`,
      'system',
    ),
    result(
      'experiment',
      3,
      {
        recommendation: 'Keep example-large',
        confidence: 0.8,
        reasons: ['example-small claims actions that it did not do'],
      },
      'Takes the corrected run into account',
    ),
  ],
  balance: {
    metrics: [
      {
        model: 'example-large',
        runs: 2,
        passRate: 100,
        costUsd: 0.01848,
        tokens: 5832,
        cachedTokens: 3240,
        latencyP95Ms: 3700,
      },
      {
        model: 'example-small',
        runs: 2,
        passRate: 50,
        costUsd: 0.00484,
        tokens: 5832,
        cachedTokens: 3240,
        latencyP95Ms: 1600,
      },
    ],
    checks: base.criteria.map((rule, index) => ({
      ...rule,
      model: 'example-small',
      actual: [50, 1, 73.81, 50][index],
      passed: index === 2,
    })),
    approved: false,
  },
};

const waiting = run('example-large', 'late-order', 'pass');
const running = {
  ...base,
  id: 'experiment-running',
  name: 'Order support: second round',
  status: 'running',
  createdAt: at(40),
  results: [],
  balance: null,
  runs: [
    {
      ...waiting,
      status: 'waiting',
      state: {},
      turns: [
        { ...waiting.turns[0], usage: undefined, decision: undefined },
      ],
    },
    {
      ...run('example-small', 'late-order', 'pass'),
      status: 'ready',
      state: {},
      turns: [],
    },
  ],
};

const review = {
  ...finished,
  id: 'experiment-review',
  name: 'Order support: waiting for review',
  status: 'review_required',
  createdAt: at(30),
};

const experiments = [
  running,
  review,
  finished,
  ...Array.from({ length: 22 }, (_, index) => ({
    ...running,
    id: `experiment-cancelled-${index + 1}`,
    name: `Cancelled trial ${22 - index}`,
    status: 'cancelled',
    createdAt: at(9 - index),
    runs: running.runs.map((item) => ({ ...item, status: 'cancelled' })),
  })),
];

const stopped = {
  ...running,
  id: 'experiment-stopped',
  name: 'Order support: supervisor stopped',
  mode: 'internal',
  createdAt: at(35),
  failures: 3,
  internalError: 'The model did not answer in time',
};
experiments.splice(1, 0, stopped);

// Three runs of one model that only differ in the tools on offer. Nothing reported usage.
const catalogTools = Array.from({ length: 31 }, (_, index) => ({
  name: ['search_tools', 'get_order'][index] ?? `synthetic_tool_${index + 1}`,
  group: index < 2 ? 'orders' : 'other',
  description: 'Synthetic tool',
}));
const toolsRun = (toolCount, repetition, verdicts) => ({
  id: `run-tools-${toolCount}`,
  caseId: 'late-order',
  model: 'example-large',
  repetition,
  status: 'completed',
  toolCount,
  state: {},
  turns: verdicts.map((verdict, index) => {
    const final = index === verdicts.length - 1;
    const search = index === 0 && toolCount > 1;
    const calls = final
      ? []
      : [
          search
            ? {
                id: `call-${index}`,
                tool: 'search_tools',
                args: { query: 'order status' },
                control: {
                  kind: 'search',
                  names: ['get_order'],
                  source: 'native',
                  output: { names: ['get_order'] },
                },
              }
            : { id: `call-${index}`, tool: 'get_order', args: { orderId: 'A-100' } },
        ];
    return {
      id: `turn-${index + 1}`,
      seq: index + 1,
      text: final ? 'The new delivery date is 17 January 2030.' : 'Let me check.',
      calls,
      final,
      decision: {
        verdict,
        observation:
          verdict === 'pass'
            ? 'The step is correct.'
            : 'Gives the new date but does not say that the order is delayed.',
        replies: calls.map((call) => ({
          id: call.id,
          output: call.control?.output ?? dataset.references[0].steps[0].output,
          evidence: call.control ? undefined : ['orders:1'],
        })),
      },
    };
  }),
});
const toolRuns = [
  toolsRun(31, 1, ['pass', 'pass', 'review']),
  toolsRun(2, 2, ['pass', 'pass', 'pass']),
  toolsRun(1, 3, ['pass', 'review']),
];
const unknown = { tokens: null, cached: null, costUsd: null };
const noBill = { executor: unknown, supervisor: unknown, combined: unknown };
experiments.unshift({
  ...base,
  id: 'experiment-tools',
  name: 'Order support: how many tools',
  status: 'completed',
  createdAt: at(50),
  models: ['example-large'],
  repetitions: 3,
  criteria: [],
  catalog: { id: 'catalog-synthetic', mode: 'dynamic' },
  runs: toolRuns,
  results: [
    ...toolRuns.map((item) => result(item.id, 1, { quality: 'clear', notes: 'Finds the order' })),
    result('experiment', 1, {
      conclusion: 'The assistant finds the order with any set of tools, but leaves out the delay.',
    }),
  ],
  billing: { ...noBill, runs: Object.fromEntries(toolRuns.map(({ id }) => [id, noBill])) },
  balance: {
    metrics: [
      {
        model: 'example-large',
        runs: 3,
        passRate: 100 / 3,
        costUsd: null,
        tokens: null,
        cachedTokens: null,
        latencyP95Ms: null,
      },
    ],
    checks: [],
    approved: null,
  },
});

// Many cases, repetitions and turns, still running and with partial usage.
const largeModels = ['example-large', 'example-small', 'example-with-a-rather-long-name-v2'];
const largeRuns = Array.from({ length: 24 }, (_, c) =>
  largeModels.flatMap((model, m) =>
    Array.from({ length: 5 }, (_, n) => {
      const seed = c * 7 + m * 3 + n * 5;
      const open = c > 20;
      const length = c === 0 && n === 0 ? 60 : 2 + (seed % 6);
      return {
        id: `run-large-${c}-${m}-${n}`,
        caseId: `case-${c + 1}-${c % 3 ? 'returns' : 'delivery-address-change-after-dispatch'}`,
        model,
        repetition: n + 1,
        status: open ? (seed % 2 ? 'waiting' : 'ready') : 'completed',
        state: {},
        turns: Array.from({ length: open ? seed % 2 : length }, (_, t) => ({
          id: `turn-${t + 1}`,
          seq: t + 1,
          text: 'Synthetic step',
          calls:
            t === length - 1
              ? []
              : Array.from({ length: 1 + ((seed + t) % 3) }, (_, k) => ({
                  id: `call-${t}-${k}`,
                  tool: `synthetic_tool_${1 + ((t + k * 2) % 11)}`,
                  args: { step: t },
                })),
          final: t === length - 1,
          usage: seed % 4 ? usage(900 + 120 * t + seed * 10, 0.001 * (3 - m), 400 + seed * 9) : undefined,
          decision: open
            ? undefined
            : {
                verdict: (seed + t) % 23 === 0 ? 'fail' : (seed + t) % 17 === 0 ? 'review' : 'pass',
                observation: 'Synthetic observation about this step.',
                replies: [],
              },
        })),
      };
    }),
  ),
).flat();
experiments.unshift({
  ...base,
  id: 'experiment-large',
  name: 'Order support: full matrix',
  status: 'running',
  createdAt: at(55),
  models: largeModels,
  repetitions: 5,
  runs: largeRuns,
  results: largeRuns
    .filter((item) => item.status === 'completed')
    .map((item, index) =>
      result(item.id, 1, { solved: index % 4 > 0, score: index % 6, notes: `Note ${index}` }),
    ),
  balance: null,
});

const datasets = [dataset];

const tool = (name, write, description) => ({ name, write, description });
const tools = [
  tool('evals_list_experiments', false, 'List experiments'),
  tool('evals_get_experiment', false, 'Read an experiment and its runs'),
  tool('evals_create_experiment', true, 'Create an experiment from a dataset'),
  tool('evals_respond', true, 'Answer a pending event as the supervisor'),
];
const profiles = [
  {
    id: 'profile-readers',
    name: 'Readers',
    description: 'Agents that only look at results',
    readOnly: true,
    allowedTools: ['evals_list_experiments', 'evals_get_experiment'],
    createdAt: at(5),
    updatedAt: at(5),
  },
];

const projects=[];
const summary = ({ id, name,projectId,archivedAt, mode, status, createdAt, models, reasoningEfforts, contextVariants,datasetId }) => ({
  id,
  name,
  projectId,
  archivedAt,
  mode,
  status,
  createdAt,
  models,
  reasoningEfforts,
  contextVariants,
  datasetId,
});
const datasetSummary = ({ id, name, createdAt, cases, references,projectId,archivedAt }) => ({
  projectId,archivedAt,
  id,
  name,
  createdAt,
  cases: cases.length,
  references: references.length,
});

class Rejected extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const need = (ok, status, message) => {
  if (!ok) throw new Rejected(status, message);
};
const find = (list, id) => {
  const found = list.find((item) => item.id === id);
  need(found, 404, 'Resource not found');
  return found;
};

const KEYS = {
  'synthetic-author-key': ['author', 'supervisor', 'host', 'reader'],
  'synthetic-reader-key': ['reader'],
};
const auth = process.env.MOCK_AUTH === '1';
const tokens = new Map();

function createExperiment(body, token) {
  need(token, 400, 'Idempotency-Key required');
  if (tokens.has(token)) return tokens.get(token);
  const source = find(datasets, body.datasetId);
  need(body.mode === 'external', 400, 'Internal supervisor is disabled');
  const projectId=source.projectId??body.projectId;
  const goals=body.goals??projects.find(p=>p.id===projectId)?.goals;
  const created = {
    ...body,
    projectId,goals,
    goalReport:{status:'pending',checks:[]},
    id: `experiment-${randomUUID()}`,
    status: 'running',
    createdAt: new Date().toISOString(),
    results: [],
    balance: null,
    runs: source.cases.flatMap((item) =>
      Array.from({ length: body.repetitions }, (_, index) =>
        body.models.flatMap((model) => (body.reasoningEfforts ?? [undefined]).flatMap((reasoningEffort) => (body.contextVariants??[undefined]).map(variant=>({
          contextVariantId:variant?.id,
          reasoningEffort,
          id: randomUUID(),
          caseId: item.id,
          model,
          repetition: index + 1,
          status: 'ready',
          turns: [],
          state: {},
        })))),
      ).flat(),
    ),
  };
  experiments.unshift(created);
  tokens.set(token, created);
  return created;
}

/** Reading a catalog uses POST, but readers can do it too. */
function queryCatalog(experiment, { op, runId, query = '', names = [], page = 1, limit = 10 }) {
  need(experiment.catalog, 404, 'This experiment has no catalog');
  const count = runId ? find(experiment.runs, runId).toolCount : catalogTools.length;
  const own = count === 1 ? [catalogTools[1]] : catalogTools.slice(0, count);
  if (op === 'summary') {
    return {
      id: experiment.catalog.id,
      name: 'Synthetic tools',
      version: '1',
      provider: 'synthetic',
      totalTools: own.length,
      initiallyLoaded: own.slice(0, 1).map((item) => item.name),
      groups: [...new Set(own.map((item) => item.group))],
    };
  }
  if (op === 'describe') return { tools: own.filter((item) => names.includes(item.name)) };
  const found = own.filter((item) => item.name.includes(query));
  return { tools: found.slice((page - 1) * limit, page * limit), total: found.length };
}

function handle({ method, parts, query, body, headers }) {
  const roles = auth ? KEYS[headers['x-api-key']] : KEYS['synthetic-author-key'];
  need(roles, 401, 'Invalid service credential');
  const [kind, id, action] = parts;
  if (method === 'POST' && action === 'catalog' && parts[3] === 'query') {
    return queryCatalog(find(experiments, id), body);
  }
  need(method === 'GET' || roles.includes('author'), 403, 'Forbidden');
  const route = `${method} ${kind}${id ? '/:id' : ''}${action ? `/${action}` : ''}`;
  const page = (entries, shape) => {
    const list=entries.filter(item=>
      (!query.has('projectId') || item.projectId===query.get('projectId')) &&
      (query.get('includeArchived')==='true'|| (!item.archivedAt&&!projects.some(p=>p.id===item.projectId&&p.archivedAt))));
    const offset = Number(query.get('offset') ?? 0);
    const limit = Number(query.get('limit') ?? 20);
    return {
      data: list.slice(offset, offset + limit).map(shape),
      pagination: {
        total: list.length,
        offset,
        limit,
        hasMore: offset + limit < list.length,
      },
    };
  };
  if (route === 'GET mcp-profiles/:id' && id === 'available-tools') return tools;
  switch (route) {
    case 'GET projects':
      return page(projects,p=>p);
    case 'POST projects': {
      const project={...body,id:randomUUID(),createdAt:new Date().toISOString()};
      projects.unshift(project);
      return project;
    }
    case 'PUT projects/:id/goals':
      return Object.assign(find(projects,id),{goals:body});
    case 'POST membership':
      return Object.assign(find(body.kind==='datasets'?datasets:experiments,body.id),{projectId:body.projectId??undefined});
    case 'POST archive': {
      const list=body.kind==='runs'?find(experiments,body.experimentId).runs:{projects,experiments,datasets}[body.kind];
      return Object.assign(find(list,body.id),{archivedAt:body.archived?new Date().toISOString():undefined});
    }
    case 'GET session':
      return {
        roles,
        scope: auth ? { tenantId: 'synthetic-tenant' } : {},
        mcpEnabled: process.env.MOCK_MCP !== '0',
        authenticated: auth,
        internalEnabled: false,
      };
    case 'GET experiments':
      return page(experiments, summary);
    case 'GET experiments/:id':
      return find(experiments, id);
    case 'POST experiments':
      return createExperiment(body, headers['idempotency-key']);
    case 'POST experiments/:id/cancel': {
      const found = find(experiments, id);
      need(['running', 'grading'].includes(found.status), 409, 'Already finished');
      found.status = 'cancelled';
      found.runs = found.runs.map((item) =>
        item.status === 'completed' ? item : { ...item, status: 'cancelled' },
      );
      return { status: found.status };
    }
    case 'POST experiments/:id/retry': {
      const found = find(experiments, id);
      found.failures = 0;
      delete found.internalError;
      return { status: found.status };
    }
    case 'GET datasets':
      return page(datasets, datasetSummary);
    case 'GET datasets/:id':
      return find(datasets, id);
    case 'POST datasets': {
      const created = {
        ...body,
        id: `dataset-${randomUUID()}`,
        createdAt: new Date().toISOString(),
      };
      datasets.unshift(created);
      return created;
    }
    case 'GET mcp-profiles':
      return profiles;
    case 'POST mcp-profiles': {
      const time = new Date().toISOString();
      const created = { ...body, id: randomUUID(), createdAt: time, updatedAt: time };
      profiles.unshift(created);
      return created;
    }
    case 'PATCH mcp-profiles/:id':
      return Object.assign(find(profiles, id), body, {
        updatedAt: new Date().toISOString(),
      });
    case 'DELETE mcp-profiles/:id':
      profiles.splice(profiles.indexOf(find(profiles, id)), 1);
      return undefined;
    default:
      throw new Rejected(404, 'Not part of the synthetic service');
  }
}

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const url = new URL(req.url, 'http://localhost');
    const result = handle({
      method: req.method,
      parts: url.pathname.split('/').slice(3).map(decodeURIComponent),
      query: url.searchParams,
      headers: req.headers,
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
    });
    send(result === undefined ? 204 : 200, result);
  } catch (error) {
    send(error.status ?? 400, { message: error.message });
  }
}).listen(port, '127.0.0.1', () =>
  console.log(`Synthetic evaluation service on http://127.0.0.1:${port}/api/v1`),
);
