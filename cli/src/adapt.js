import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { usageError } from './client.js';
import { check, fromReplies, toDataset, toTurn, transcript } from './adapters.js';

export const ADAPT_HELP = `Convert local JSON without a server or credentials.

  devic-evals adapt dataset --from langchain|opentraces|custom [--name NAME] [--jsonl] [--map FILE]
  devic-evals adapt turn --from langchain|opentraces|custom --seq N [--final] [--map FILE]
  devic-evals adapt replies --to langchain|opentraces|custom [--map FILE]
  devic-evals adapt transcript --to langchain|opentraces

Read stdin and write JSON to stdout. Review cases and references before freeze.
For custom data, --map names a JSON file of JSON Pointers. For live turns it
can map message, usage, visibleTools and contextReport including compaction.
The host applies the policy and measures it. A trace cannot run a model.
See cli/README.md for examples and the supported subsets.
`;

function parse(raw, where) {
  try {
    return JSON.parse(raw);
  } catch {
    throw usageError('Invalid JSON in ' + where);
  }
}
export async function adapt(args, stdin) {
  const [op, ...rest] = args;
  if (!op || args.some((a) => ['help', '--help', '-h'].includes(a))) return ADAPT_HELP;
  const str = { type: 'string' },
    flag = { type: 'boolean' };
  const modes = {
    dataset: { from: str, name: str, jsonl: flag, map: str },
    turn: { from: str, seq: str, final: flag, map: str },
    replies: { to: str, map: str },
    transcript: { to: str },
  };
  check(Object.hasOwn(modes, op), 'Run devic-evals adapt --help');
  let v;
  try {
    v = parseArgs({ args: rest, options: modes[op] }).values;
  } catch {
    throw usageError('Invalid options. Run devic-evals adapt --help');
  }
  if (v.map !== undefined) {
    let raw;
    try {
      raw = await readFile(v.map, 'utf8');
    } catch {
      throw usageError('Cannot read mapping file');
    }
    v.map = parse(raw, 'mapping file');
    check(v.map && typeof v.map === 'object' && !Array.isArray(v.map), 'Expected a mapping object');
    check(op !== 'dataset' || v.from === 'custom', 'Dataset mappings require --from custom');
  }
  check(!stdin.isTTY, 'Pipe JSON into adapt');
  const chunks = [];
  for await (const part of stdin) chunks.push(Buffer.from(part));
  const raw = Buffer.concat(chunks).toString('utf8');
  const input = v.jsonl
    ? raw.split(/\r?\n/).flatMap((line, i) => (line.trim() ? [parse(line, 'line ' + (i + 1))] : []))
    : parse(raw, 'stdin');
  let result;
  if (op === 'dataset') result = toDataset(input, v);
  if (op === 'turn') result = toTurn(input, { ...v, seq: Number(v.seq) });
  if (op === 'replies') result = fromReplies(input, v.to, v.map);
  if (op === 'transcript') result = transcript(input, v.to);
  return JSON.stringify(result, null, 2) + '\n';
}
