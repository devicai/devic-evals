import type { Run, Turn, Json } from '../api';
import { sameOutput } from './evidence.ts';

// Last responses can occur at different positions. A numbered comparison
// must never substitute the last response of a shorter run.
export function responseAt(run: Run, seq?: number): Turn | undefined {
  return seq === undefined ? run.turns.at(-1) : run.turns.find((t) => t.seq === seq);
}

export function sameResponse(left?: Turn, right?: Turn) {
  if (!left || !right) return false;
  const output = (t: Turn) => ({
    text: t.text,
    calls: t.calls.map(({ tool, args }) => ({ tool, args })),
  });
  return sameOutput(output(left), output(right));
}

export function resultRows(left: Json = {}, right: Json = {}) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return Array.from(keys, (key) => {
    const values = [left, right].map((obj) => (Object.hasOwn(obj, key) ? obj[key] : undefined));
    return { key, values, changed: !sameOutput(values[0], values[1]) };
  });
}
