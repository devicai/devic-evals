import { createHash } from 'node:crypto';
// Local conversions only. Never copy a complete trace or a supervisor decision into a turn.
import { usageError } from './client.js';

export function check(ok, message) {
  if (!ok) throw usageError(message);
}
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const identifier = (v) => typeof v === 'string' && v.trim().length > 0;
const unique = (values) => values.every(identifier) && new Set(values).size === values.length;

// A mapping is data, never executable code. Every specified path is required.
function project(value, mapping) {
  if (object(mapping)) {
    return Object.fromEntries(
      Object.entries(mapping).map(([key, path]) => [key, project(value, path)]),
    );
  }
  check(
    typeof mapping === 'string' &&
      (mapping === '' || mapping.startsWith('/')) &&
      !/~(?![01])/.test(mapping),
    'Expected a JSON Pointer in the mapping',
  );
  if (mapping === '') return value;
  for (const raw of mapping.slice(1).split('/')) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    check(
      (object(value) || Array.isArray(value)) && Object.hasOwn(value, key),
      'Mapping points to a missing field',
    );
    value = value[key];
  }
  return value;
}

function tools(list) {
  if (list === undefined) return undefined;
  check(Array.isArray(list), 'Expected a tool catalog');
  const result = list.map((t) => {
    const f = t?.function ?? t;
    const inputSchema = f?.inputSchema ?? f?.input_schema ?? f?.parameters;
    check(
      identifier(f?.name) &&
        (inputSchema === undefined || object(inputSchema)) &&
        (f.description == null || typeof f.description === 'string'),
      'Invalid tool definition',
    );
    return {
      name: f.name,
      ...(f.description != null ? { description: f.description } : {}),
      ...(inputSchema ? { inputSchema } : {}),
    };
  });
  check(unique(result.map((t) => t.name)), 'Duplicate tool definition');
  return result;
}

function langMessage(item) {
  check(object(item), 'Invalid LangChain message');
  const data = object(item.data) && item.type ? item.data : item;
  const role = item.role ?? item.type;
  check(
    !data.invalid_tool_calls?.length && !data.tool_call_chunks?.length,
    'Unparsed LangChain tool calls',
  );
  const content = data.content;
  check(content != null || role === 'ai' || role === 'assistant', 'Missing message content');
  if (role === 'tool') return { role, results: [{ id: data.tool_call_id, output: content }] };
  const text = Array.isArray(content)
    ? content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (part?.type === 'text' && typeof part.text === 'string') return part.text;
          if (['reasoning', 'thinking', 'tool_use', 'tool_call'].includes(part?.type)) return '';
          throw usageError('Unsupported content block. Map the run explicitly');
        })
        .join('')
    : content;
  if (role === 'human' || role === 'user' || role === 'system')
    return { role: role === 'system' ? 'system' : 'user', text };
  check(role === 'ai' || role === 'assistant', 'Unsupported LangChain message type');
  check(data.tool_calls == null || Array.isArray(data.tool_calls), 'Invalid LangChain tool_calls');
  const calls = data.tool_calls?.length
    ? data.tool_calls
    : (data.additional_kwargs?.tool_calls ?? data.tool_calls ?? []);
  check(
    Array.isArray(calls) &&
      !data.additional_kwargs?.function_call &&
      !(
        Array.isArray(content) &&
        content.some((p) => ['tool_use', 'tool_call'].includes(p?.type)) &&
        !calls.length
      ),
    'Expected parsed tool_calls with IDs',
  );
  return {
    role: 'agent',
    text: text ?? '',
    calls: calls.map((c) => {
      if (c?.function) {
        let args;
        try {
          args = JSON.parse(c.function.arguments);
        } catch {
          throw usageError('Invalid JSON in function arguments');
        }
        return { id: c.id, tool: c.function.name, args };
      }
      return { id: c?.id, tool: c?.name, args: c?.args };
    }),
  };
}

function openStep(step) {
  check(
    object(step) && ['user', 'system', 'agent'].includes(step.role),
    'Invalid OpenTraces step role',
  );
  check(
    !step.call_type || step.call_type === 'main',
    'Separate subagent or warmup steps before conversion',
  );
  const calls = step.tool_calls ?? [],
    results = step.observations ?? [];
  check(Array.isArray(calls) && Array.isArray(results), 'Invalid tool calls or observations');
  check(step.role === 'agent' || !calls.length, 'Unexpected calls outside agent step');
  return {
    role: step.role,
    text: step.content ?? '',
    calls: calls.map((c) => ({ id: c?.tool_call_id, tool: c?.tool_name, args: c?.input })),
    results: results.map((r) => ({
      id: r?.source_call_id,
      output: r?.error ? { error: r.error, content: r.content } : (r?.content ?? undefined),
    })),
  };
}

function checkCall(c) {
  check(
    identifier(c?.id) && identifier(c.tool) && object(c.args),
    'Expected call ID, tool name and argument object',
  );
}

function historical(row, from) {
  const open = from === 'opentraces';
  const items = open ? row.steps : row.messages;
  check(Array.isArray(items) && items.length, 'Expected a non-empty history');
  const calls = new Map(),
    pending = new Set(),
    prompts = [],
    turns = [];
  let input;
  let previous = -1;
  for (const [i, item] of items.entries()) {
    if (open) {
      check(
        Number.isSafeInteger(item?.step_index) && item.step_index > previous,
        'Expected increasing OpenTraces step_index',
      );
      previous = item.step_index;
    }
    const m = open ? openStep(item) : langMessage(item);
    const index = open ? item.step_index : i;
    if (m.role === 'system') {
      check(typeof m.text === 'string', 'Invalid system prompt');
      prompts.push(m.text);
    }
    if (m.role === 'user') {
      check(!turns.length, 'User input after assistant actions. Split the session first');
      check(
        input === undefined,
        'Multiple user inputs. Split the run into cases or use a custom mapping',
      );
      check(identifier(m.text), 'Missing user text');
      input = m.text;
    }
    if (m.role === 'agent') {
      check(typeof m.text === 'string', 'Expected assistant text');
      if (open && item.system_prompt_hash) {
        const promptsById = row.system_prompts;
        check(
          object(promptsById) &&
            Object.hasOwn(promptsById, item.system_prompt_hash) &&
            typeof promptsById[item.system_prompt_hash] === 'string',
          'Missing system prompt for step',
        );
        prompts.push(promptsById[item.system_prompt_hash]);
      }
      turns.push({ index, text: m.text, callIds: m.calls.map((c) => c.id) });
      for (const call of m.calls) {
        checkCall(call);
        check(!calls.has(call.id), 'Duplicate tool call ID in run');
        calls.set(call.id, { tool: call.tool, args: call.args });
        pending.add(call.id);
      }
    }
    for (const result of m.results ?? []) {
      check(pending.delete(result.id), 'Unknown or duplicate tool result ID');
      check(result.output !== undefined, 'Missing recorded tool output. A preview is insufficient');
      calls.get(result.id).output = result.output;
    }
  }
  check(!pending.size, 'Missing tool result for a recorded call');
  check(turns.length, 'Missing assistant steps');
  if (open && input === undefined) input = row.task?.description;
  check(identifier(input), 'Missing initial user input');
  if (open && !prompts.length && object(row.system_prompts)) {
    const values = Object.values(row.system_prompts);
    check(values.length <= 1, 'Ambiguous system prompts');
    prompts.push(...values);
  }
  check(
    new Set(prompts).size <= 1,
    'Changing system prompts. Split the run or map the initial prompt explicitly',
  );
  return {
    id: open ? row.trace_id : row.id,
    input,
    systemPrompt: prompts[0],
    availableTools: open ? row.tool_definitions : row.tools,
    steps: [...calls.values()],
    turns,
  };
}

function mappedRun(row, map) {
  check(
    object(map) && map.input !== undefined && map.steps !== undefined && object(map.step),
    'Mapping requires input, steps and step',
  );
  fields(
    map,
    ['id', 'input', 'steps', 'step', 'systemPrompt', 'availableTools'],
    'dataset mapping',
  );
  fields(map.step, ['tool', 'args', 'output'], 'step mapping');
  const steps = project(row, map.steps);
  check(Array.isArray(steps), 'Expected mapped steps array');
  const run = { input: project(row, map.input), steps: steps.map((s) => project(s, map.step)) };
  for (const key of ['id', 'systemPrompt', 'availableTools'])
    if (Object.hasOwn(map, key)) run[key] = project(row, map[key]);
  return run;
}

export function toDataset(data, { from, name = 'Imported traces', map }) {
  check(
    ['langchain', 'opentraces', 'custom'].includes(from) && identifier(name),
    'Expected dataset format langchain, opentraces or custom and a non-empty name',
  );
  if (
    from === 'langchain' &&
    Array.isArray(data) &&
    !data[0]?.messages &&
    (data[0]?.type || data[0]?.role)
  )
    data = { messages: data };
  const rows = Array.isArray(data) ? data : [data];
  check(rows.length, 'No runs in input');
  const cases = [],
    references = [],
    ids = new Set();
  for (let [index, row] of rows.entries()) {
    try {
      if (from === 'langchain' && Array.isArray(row)) row = { messages: row };
      check(object(row), 'Expected a run object');
      const simulated =
        from === 'opentraces'
          ? row.metadata?.simulated === true
          : from === 'langchain' &&
            Array.isArray(row.messages) &&
            row.messages.some((m) => (m?.data ?? m)?.response_metadata?.evals_simulated === true);
      const run = from === 'custom' ? mappedRun(row, map) : historical(row, from);
      const id = run.id === undefined && from !== 'opentraces' ? 'run-' + (index + 1) : run.id;
      check(identifier(id) && !ids.has(id), 'Missing or duplicate run ID');
      ids.add(id);
      check(run.input !== undefined && run.input !== null, 'Missing case input');
      check(
        run.systemPrompt === undefined || typeof run.systemPrompt === 'string',
        'Invalid system prompt',
      );
      const steps = run.steps.map((s) => {
        check(
          identifier(s?.tool) && s.args !== undefined && s.output !== undefined,
          'Step requires tool, args and output',
        );
        return { tool: s.tool, args: s.args, output: s.output };
      });
      const availableTools = tools(run.availableTools);
      references.push({
        id,
        steps,
        ...(run.systemPrompt !== undefined ? { systemPrompt: run.systemPrompt } : {}),
        ...(availableTools ? { availableTools } : {}),
      });
      const source = {
        format: from,
        ...(simulated ? { simulated: true } : {}),
        ...(run.turns ? { turns: run.turns } : {}),
      };
      // Reimported simulations do not establish original user authorship.
      const sha256 = createHash('sha256')
        .update(typeof run.input === 'string' ? run.input : JSON.stringify(run.input))
        .digest('hex');
      cases.push({ id, input: run.input,
        ...(!simulated && { inputSource: { kind: 'reference', referenceId: id, sha256 } }),
        referenceIds: [id], plan: { source, needsReview: true } });
    } catch (error) {
      throw usageError('Run ' + (index + 1) + ': ' + error.message);
    }
  }
  return { name, cases, references };
}

function fields(data, names, label) {
  check(
    object(data) && Object.keys(data).every((key) => names.includes(key)),
    'Invalid ' + label + ' fields',
  );
}
const count = (n) => Number.isSafeInteger(n) && n >= 0;
function usage(u) {
  fields(u, ['inputTokens', 'outputTokens', 'cachedTokens', 'costUsd', 'latencyMs'], 'usage');
  check(
    [u.inputTokens, u.outputTokens, u.cachedTokens].every(count) &&
      u.inputTokens >= u.cachedTokens &&
      [u.costUsd, u.latencyMs].every((n) => Number.isFinite(n) && n >= 0),
    'Incomplete usage. Omit unknown measurements',
  );
}

function validateContext(r) {
  fields(
    r,
    ['beforeTokens', 'afterTokens', 'offloadedMessages', 'injectedPreview', 'skip', 'compaction'],
    'contextReport',
  );
  check(
    [r.beforeTokens, r.afterTokens, r.offloadedMessages].every(count),
    'Report history tokens before and after, and offloadedMessages',
  );
  const short = (value, max) =>
    value === undefined || (typeof value === 'string' && value.length <= max);
  check(
    short(r.injectedPreview, 2000) && short(r.skip, 100),
    'Invalid context preview or skip reason',
  );
  const c = r.compaction;
  if (c === undefined) return;
  fields(c, ['status', 'passes', 'model', 'preview', 'usage'], 'compaction');
  check(
    ['applied', 'failed', 'degraded'].includes(c.status) &&
      short(c.model, 256) &&
      short(c.preview, 2000) &&
      (c.passes === undefined || count(c.passes)),
    'Invalid compaction report',
  );
  if (c.usage !== undefined) usage(c.usage);
}

export function toTurn(data, { from, seq, final = false, map }) {
  check(
    Number.isSafeInteger(seq) && seq >= 1 && typeof final === 'boolean',
    'Supply a positive integer --seq',
  );
  check(object(data), 'Expected one complete assistant message');
  if (map) {
    fields(
      map,
      [
        'message',
        'usage',
        'contextReport',
        'visibleTools',
        ...(from === 'custom' ? ['text', 'calls', 'call'] : []),
      ],
      'turn mapping',
    );
    if (from === 'custom') fields(map.call, ['id', 'tool', 'args'], 'call mapping');
  }
  const item = map?.message !== undefined ? project(data, map.message) : data;
  let message;
  if (from === 'langchain') message = langMessage(item);
  else if (from === 'opentraces') {
    message = openStep(item);
    check(!message.results.length, 'Live steps must precede tool execution');
  } else {
    check(
      from === 'custom' && map?.text !== undefined && map.calls !== undefined && object(map.call),
      'Custom turn requires text, calls and call mappings',
    );
    const calls = project(item, map.calls);
    check(Array.isArray(calls), 'Expected a calls array');
    message = {
      role: 'agent',
      text: project(item, map.text),
      calls: calls.map((c) => project(c, map.call)),
    };
  }
  check(
    message.role === 'agent' && typeof message.text === 'string',
    'Expected an assistant message',
  );
  const calls = message.calls.map((c) => {
    checkCall(c);
    return { id: c.id, tool: c.tool, args: c.args };
  });
  check(unique(calls.map((c) => c.id)), 'Duplicate call ID');
  check(!final || !calls.length, 'Only mark a text answer final');
  const turn = { id: 'turn-' + seq, seq, text: message.text, calls, final };
  for (const key of ['usage', 'contextReport', 'visibleTools']) {
    const value = map?.[key] !== undefined ? project(data, map[key]) : data[key];
    if (value === undefined) continue;
    if (key === 'usage') usage(value);
    if (key === 'contextReport') validateContext(value);
    if (key === 'visibleTools')
      check(Array.isArray(value) && unique(value), 'Invalid visibleTools');
    turn[key] = value;
  }
  return turn;
}

export function fromReplies(data, to, map) {
  check(
    map === undefined || (to === 'custom' && object(map.reply)),
    'Reply mapping requires --to custom and a reply object',
  );
  check(
    ['langchain', 'opentraces', 'custom'].includes(to),
    'Expected reply format langchain, opentraces or custom',
  );
  const replies = Array.isArray(data) ? data : data?.ready === true ? data.replies : undefined;
  check(
    Array.isArray(replies) && unique(replies.map((r) => r?.id)),
    'Expected ready replies with unique call IDs',
  );
  return replies.map(({ id, output }) => {
    check(output !== undefined, 'Missing simulated output');
    if (to === 'custom') return map ? project({ id, output }, map.reply) : { id, output };
    const content = typeof output === 'string' ? output : JSON.stringify(output);
    return to === 'langchain'
      ? { type: 'tool', data: { content, tool_call_id: id } }
      : { source_call_id: id, content };
  });
}

// Export just the model conversation. Never export assessments, evidence or supervisor state.
export function transcript(context, to) {
  const { run, input, agentSetup } = context ?? {};
  check(
    ['langchain', 'opentraces'].includes(to) &&
      Array.isArray(run?.turns) &&
      identifier(run.id) &&
      input !== undefined,
    'Expected an Evals run context and a transcript format',
  );
  const open = to === 'opentraces';
  const messages = [];
  function append(role, content, extra = {}) {
    messages.push(
      open
        ? { step_index: messages.length, role, content, ...extra }
        : {
            type: role === 'agent' ? 'ai' : role === 'user' ? 'human' : role,
            data: { content, response_metadata: { evals_simulated: true }, ...extra },
          },
    );
  }
  if (agentSetup?.systemPrompt !== undefined) append('system', agentSetup.systemPrompt);
  append('user', typeof input === 'string' ? input : JSON.stringify(input));
  for (const t of run.turns) {
    check(Array.isArray(t?.calls) && typeof t.text === 'string', 'Invalid Evals turn');
    const raw = t.decision?.replies ?? [];
    check(
      Array.isArray(raw) &&
        raw.length === t.calls.length &&
        unique(raw.map((r) => r?.id)) &&
        unique(t.calls.map((c) => c?.id)),
      'Missing or duplicate replies',
    );
    const byId = new Map(raw.map((r) => [r.id, r]));
    const replies = fromReplies(
      t.calls.map((c) => byId.get(c.id)),
      to,
    );
    const tool_calls = t.calls.map((c) => {
      checkCall(c);
      return open
        ? { tool_call_id: c.id, tool_name: c.tool, input: c.args }
        : { type: 'tool_call', id: c.id, name: c.tool, args: c.args };
    });
    append('agent', t.text, open ? { tool_calls, observations: replies } : { tool_calls });
    if (!open) messages.push(...replies);
  }
  if (!open) return messages;
  return {
    schema_version: '0.9.0',
    trace_id: run.id,
    session_id: run.host?.executionId ?? run.id,
    agent: { name: run.host?.target ?? 'evals', model: run.host?.model ?? run.model },
    steps: messages,
    metadata: { simulated: true },
    ...(agentSetup?.fixedTools ? { tool_definitions: agentSetup.fixedTools } : {}),
  };
}
