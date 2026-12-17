// Read-only evaluation service with synthetic data, to work on the frontend
// without a database. Start it with `yarn mock` and then `yarn dev`.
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

const finished = {
  ...base,
  id: 'experiment-finished',
  name: 'Order support: large against small',
  status: 'completed',
  createdAt: at(10),
  runs: finishedRuns,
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

const summary = ({ id, name, mode, status, createdAt, models, datasetId }) => ({
  id,
  name,
  mode,
  status,
  createdAt,
  models,
  datasetId,
});

createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const url = new URL(req.url, 'http://localhost');
  const [, , , kind, id, ...rest] = url.pathname.split('/');
  if (req.method !== 'GET' || rest.length) {
    return send(404, { message: 'Not part of the synthetic service' });
  }
  if (kind === 'experiments' && !id) {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 20);
    const total = experiments.length;
    return send(200, {
      data: experiments.slice(offset, offset + limit).map(summary),
      pagination: { total, offset, limit, hasMore: offset + limit < total },
    });
  }
  const found = (kind === 'datasets' ? [dataset] : experiments).find(
    (item) => item.id === decodeURIComponent(id ?? ''),
  );
  return found ? send(200, found) : send(404, { message: 'Resource not found' });
}).listen(port, '127.0.0.1', () =>
  console.log(`Synthetic evaluation service on http://127.0.0.1:${port}/api/v1`),
);
