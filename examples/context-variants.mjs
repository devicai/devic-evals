// Synthetic UI fixture. All model outputs, measurements and verdicts are scripted.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { api } from './example-api.mjs';

const target = { kind: 'agent', target: 'recall-demo' };
const name = 'Demo · Compactación y offload (sintético)';
const systemPrompt =
  'Consulta las cuatro páginas del envío por orden. Conserva el código inicial y devuelve el código y el estado de la última página.';
const project = await api('/projects', { name, target });
const fixedTools = [
  {
    name: 'read_page',
    description: 'Devuelve una página del envío de prueba.',
    inputSchema: { type: 'object', properties: { page: { type: 'integer' } }, required: ['page'] },
  },
];
const steps = [
  { code: 'REF-428' },
  { stage: 'admisión' },
  { stage: 'transporte' },
  { status: 'entregado' },
].map((output, i) => ({ tool: fixedTools[0].name, args: { page: i + 1 }, output }));
const expected = 'REF-428 · entregado';
const dataset = await api('/datasets', {
  projectId: project.id,
  name,
  references: [{ id: 'sample', systemPrompt, availableTools: fixedTools, steps }],
  cases: [
    {
      id: 'recall',
      input: 'Dame el código y el estado final del envío.',
      referenceIds: ['sample'],
      plan: {
        expected,
        note: 'Respuestas abreviadas y métricas sintéticas. No hay inferencia real.',
      },
    },
  ],
});
const disabled = { enabled: false };
const compaction = {
  enabled: true,
  triggerTokens: 6000,
  unit: 'exchange',
  keepRecentTurns: 1,
  model: 'fixture-summary',
  prompt: 'Mantén el código del envío y la última página consultada.',
  outputFormat: 'markdown',
};
const offload = {
  enabled: true,
  unit: 'exchange',
  keepTurns: 1,
  keepUserMessages: true,
  replacement: 'template',
  template: 'Se han omitido {{count}} mensajes.',
};
const contextVariants = [
  { id: 'full', compaction: disabled, offload: disabled },
  { id: 'compact', compaction, offload: disabled },
  { id: 'offload', compaction: disabled, offload },
  { id: 'combined', compaction, offload },
];
const criteria = contextVariants
  .slice(1)
  .flatMap(({ id, compaction, offload }) =>
    [
      { name: 'Conservar calidad', metric: 'regressions', op: '==', value: 0 },
      { name: 'Ahorrar al menos un 10%', metric: 'savingsPct', op: '>=', value: 10 },
      ...(compaction.enabled
        ? [{ name: 'Compactación aplicada', metric: 'compactions', op: '>=', value: 1 }]
        : []),
      ...(offload.enabled
        ? [{ name: 'Offload aplicado', metric: 'offloadTurns', op: '>=', value: 1 }]
        : []),
    ].map((rule) => ({ ...rule, contextVariantId: id })),
  );
const schema = { type: 'object' };
const exp = await api(
  '/experiments',
  {
    name,
    datasetId: dataset.id,
    mode: 'external',
    models: ['original'],
    contextVariants,
    repetitions: 1,
    runSchema: schema,
    experimentSchema: schema,
    criteria,
  },
  { 'idempotency-key': randomUUID() },
);
const path = '/experiments/' + exp.id;
const { leaseId } = await api(path + '/leases', { owner: 'fixture' });
const lease = { 'x-evals-lease': leaseId };
async function respond(body) {
  const event = await api(path + '/events/next', undefined, lease);
  await api(
    path + '/events/' + event.id + '/responses',
    {
      ...body,
      supervisorUsage: {
        inputTokens: 300,
        cachedTokens: 150,
        outputTokens: 20,
        costUsd: 0.0001,
        latencyMs: 100,
      },
    },
    lease,
  );
}
for (const run of exp.runs) {
  const url = path + '/runs/' + run.id;
  const host = { 'x-evals-host': randomUUID() };
  const { contextVariant: v } = await api(url + '/input');
  await api(
    url + '/start',
    {
      executionId: randomUUID(),
      ...target,
      provider: 'synthetic',
      model: 'fixture',
      setup: {
        contextVariant: v,
        baseModel: 'fixture',
        reasoningEffort: null,
        systemPrompt,
        fixedTools,
      },
    },
    host,
  );
  const matched = v.id !== 'offload';
  for (let i = 0; i <= steps.length; i++) {
    const step = steps[i],
      seq = i + 1,
      id = 'step-' + seq;
    const beforeTokens = 100 + i * 2000;
    const checkpoint = v.compaction.enabled && i >= 3;
    const offloadedMessages = v.offload.enabled ? Math.max(0, i - 1 - (checkpoint ? 2 : 0)) * 2 : 0;
    const afterTokens =
      beforeTokens -
      (checkpoint ? 3920 : 0) -
      offloadedMessages * 1000 +
      (offloadedMessages ? 10 : 0);
    const contextReport = {
      beforeTokens,
      afterTokens,
      offloadedMessages,
      ...(offloadedMessages
        ? {
            injectedPreview:
              '<earlier_context>Se han omitido ' +
              offloadedMessages +
              ' mensajes.</earlier_context>',
          }
        : {}),
      ...(checkpoint && i === 3
        ? {
            compaction: {
              status: 'applied',
              model: compaction.model,
              passes: 1,
              preview: '## Envío REF-428\nSe ha leído la página 2.',
              usage: {
                inputTokens: 4200,
                cachedTokens: 0,
                outputTokens: 80,
                costUsd: 0.0006,
                latencyMs: 280,
              },
            },
          }
        : {}),
    };
    await api(
      url + '/turns',
      {
        id,
        seq,
        final: !step,
        text: step ? '' : matched ? expected : 'Código desconocido · entregado',
        calls: step ? [{ id, tool: step.tool, args: step.args }] : [],
        contextReport,
        usage: {
          inputTokens: afterTokens + 200,
          outputTokens: 30,
          cachedTokens: 100,
          costUsd: (afterTokens + 230) / 1e6,
          latencyMs: 300 + afterTokens / 10,
        },
      },
      host,
    );
    if (step) await api(url + '/evidence', { tool: step.tool }, lease);
    await respond(
      step
        ? {
            verdict: 'pass',
            observation: 'Página correcta.',
            replies: [{ id, output: step.output, evidence: ['sample:' + seq] }],
          }
        : {
            verdict: matched ? 'pass' : 'fail',
            observation: matched
              ? 'Código y estado correctos.'
              : 'El reemplazo eliminó el código de la primera página.',
            replies: [],
          },
    );
  }
  await respond({ value: { synthetic: true, matched, expected } });
}
await respond({
  value: {
    synthetic: true,
    note: 'Datos ficticios para revisar la interfaz. El offload sin resumen pierde el identificador de la primera página.',
  },
});
const saved = await api(path);
assert.equal(saved.balance.metrics.length, 4);
assert.deepEqual(
  saved.balance.checks.filter((c) => !c.passed).map((c) => [c.contextVariantId, c.metric]),
  [['offload', 'regressions']],
);
console.log(
  path,
  saved.runs.map((r) => [r.contextVariantId, r.id]),
);
